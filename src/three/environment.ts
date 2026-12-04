// Sky, sun/moon lighting, stars, fog, and procedural surroundings.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import * as SunCalc from 'suncalc';
import type { Environment, Project, Site } from '../model/types';
import { Rng } from '../lib/random';

export interface SunState {
  /** elevation in radians */
  elevation: number;
  /** azimuth: radians clockwise from north */
  azimuth: number;
  /** 0 = full day, 1 = full night */
  night: number;
  /** 0..1 dusk warmth */
  dusk: number;
  moonElevation: number;
  moonAzimuth: number;
  moonPhase: number;
}

export function computeSun(env: Environment, site: Site): SunState {
  let elevation: number, azimuth: number;
  let moonElevation = 0.6,
    moonAzimuth = Math.PI * 0.8,
    moonPhase = 0.5;
  if (env.realSun && site.lat !== null && site.lon !== null) {
    const d = new Date(env.date + 'T00:00:00');
    const h = Math.floor(env.time),
      mi = Math.round((env.time - h) * 60);
    // local solar-ish time: approximate the site's time zone by longitude
    const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), h, mi) - (site.lon / 15) * 3600 * 1000);
    const p = SunCalc.getPosition(utc, site.lat, site.lon);
    elevation = p.altitude;
    azimuth = p.azimuth + Math.PI; // suncalc: 0 = south, positive west -> convert to clockwise from north
    const mp = SunCalc.getMoonPosition(utc, site.lat, site.lon);
    moonElevation = mp.altitude;
    moonAzimuth = mp.azimuth + Math.PI;
    moonPhase = SunCalc.getMoonIllumination(utc).phase;
  } else {
    // simple model: sunrise 6:00, sunset 20:00, peak 62°
    const t = env.time;
    const dayFrac = (t - 6) / 14;
    elevation = Math.sin(Math.PI * dayFrac) * (62 * Math.PI) / 180;
    if (t < 6 || t > 20) {
      const nt = t < 6 ? (t + 24 - 20) / 10 : (t - 20) / 10;
      elevation = -Math.sin(Math.PI * nt) * 0.6;
    }
    azimuth = (Math.PI / 2) * 0.9 + Math.PI * 1.05 * Math.max(0, Math.min(1, dayFrac));
    const mt = (t + 12) % 24;
    moonElevation = Math.max(0.15, Math.sin(Math.PI * ((mt - 6) / 14)) * 0.9);
    moonAzimuth = Math.PI / 2 + Math.PI * ((mt - 6) / 14);
  }
  const deg = (elevation * 180) / Math.PI;
  const night = Math.max(0, Math.min(1, (2 - deg) / 10));
  const dusk = Math.max(0, 1 - Math.abs(deg - 2) / 12) * (1 - night * 0.6);
  return { elevation, azimuth, night, dusk, moonElevation, moonAzimuth, moonPhase };
}

/** Direction vector (world) toward a body at elevation/azimuth, accounting site north rotation. */
function dirFrom(elev: number, az: number, northDeg: number): THREE.Vector3 {
  const a = az + (northDeg * Math.PI) / 180;
  // azimuth clockwise from north; plan north = +y => world -z
  const x = Math.sin(a) * Math.cos(elev);
  const yPlan = Math.cos(a) * Math.cos(elev);
  const up = Math.sin(elev);
  return new THREE.Vector3(x, up, -yPlan).normalize();
}

export class EnvironmentRig {
  readonly group = new THREE.Group();
  readonly sky: Sky;
  readonly sun: THREE.DirectionalLight;
  readonly moon: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly stars: THREE.Points;
  private surroundings = new THREE.Group();
  private surroundKey = '';
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private skyScene = new THREE.Scene();
  private lastEnvKey = '';
  private lastImportedSky = '';
  private importedSkyTex: THREE.Texture | null = null;
  state: SunState = { elevation: 0.8, azimuth: Math.PI, night: 0, dusk: 0, moonElevation: 0.5, moonAzimuth: 2, moonPhase: 0.5 };
  center = new THREE.Vector3();
  radius = 30;

  constructor() {
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    const u = this.sky.material.uniforms;
    u['turbidity'].value = 6;
    u['rayleigh'].value = 1.6;
    u['mieCoefficient'].value = 0.004;
    u['mieDirectionalG'].value = 0.8;
    this.group.add(this.sky);

    this.sun = new THREE.DirectionalLight('#fff4e5', 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.group.add(this.sun, this.sun.target);

    this.moon = new THREE.DirectionalLight('#9fb6ff', 0.0);
    this.moon.castShadow = false;
    this.group.add(this.moon, this.moon.target);

    this.hemi = new THREE.HemisphereLight('#cfe3ff', '#5b6b45', 0.8);
    this.group.add(this.hemi);

    // stars
    const rng = new Rng(9);
    const pos: number[] = [];
    for (let i = 0; i < 2500; i++) {
      const th = rng.range(0, Math.PI * 2);
      const ph = Math.acos(rng.range(0.02, 1));
      const r = 3000;
      pos.push(Math.sin(ph) * Math.cos(th) * r, Math.cos(ph) * r, Math.sin(ph) * Math.sin(th) * r);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.group.add(this.stars);
    this.group.add(this.surroundings);
  }

  groundY = -0.25;
  groundInner = 10;
  setBounds(site: Site, groundY?: number, inner?: number) {
    if (groundY !== undefined && (Math.abs(groundY - this.groundY) > 0.01 || inner !== this.groundInner)) {
      this.groundY = groundY;
      this.groundInner = inner ?? this.groundInner;
      this.surroundKey = '';
    }
    this.center.set(site.x + site.width / 2, 0, -(site.y + site.depth / 2));
    this.radius = Math.max(site.width, site.depth) * 0.75 + 10;
    const s = this.sun.shadow.camera as THREE.OrthographicCamera;
    const r = this.radius;
    s.left = -r;
    s.right = r;
    s.top = r;
    s.bottom = -r;
    s.near = 1;
    s.far = r * 6;
    s.updateProjectionMatrix();
  }

  update(env: Environment, project: Project, renderer: THREE.WebGLRenderer, scene: THREE.Scene, fastEdit: boolean) {
    const st = computeSun(env, project.site);
    this.state = st;
    const sunDir = dirFrom(Math.max(st.elevation, -0.3), st.azimuth, project.site.north);
    const u = this.sky.material.uniforms;
    const skyDir = sunDir.clone();
    u['sunPosition'].value.copy(skyDir);
    const cloudy = env.sky === 'overcast' ? 1 : env.sky === 'partly-cloudy' ? 0.45 : 0;
    u['turbidity'].value = 4 + cloudy * 12;
    u['rayleigh'].value = 1.2 + st.dusk * 1.5 - cloudy * 0.6;
    const day = 1 - st.night;
    this.sun.position.copy(this.center).addScaledVector(sunDir, this.radius * 3);
    this.sun.target.position.copy(this.center);
    const warm = new THREE.Color('#fff2df').lerp(new THREE.Color('#ff9a4a'), Math.min(1, st.dusk * 1.2));
    this.sun.color.copy(warm);
    this.sun.intensity = Math.max(0, Math.sin(Math.max(0, st.elevation))) * 3.4 * day * (1 - cloudy * 0.65) + (st.elevation > 0 ? 0.25 : 0);
    this.sun.castShadow = !fastEdit && st.elevation > 0.01;
    const moonDir = dirFrom(Math.max(0.2, st.moonElevation), st.moonAzimuth, project.site.north);
    this.moon.position.copy(this.center).addScaledVector(moonDir, this.radius * 3);
    this.moon.target.position.copy(this.center);
    this.moon.intensity = st.night * 0.45;
    this.hemi.intensity = 0.25 + day * (0.65 + cloudy * 0.5) + st.night * 0.35;
    this.hemi.color.set(st.night > 0.5 ? '#3a4a72' : '#cfe3ff');
    this.hemi.groundColor.set(st.night > 0.5 ? '#1a1f18' : '#5b6b45');
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, st.night - 0.2) * (1 - cloudy);
    this.sky.visible = !env.importedSky && st.night < 0.97;
    const skyFade = 1 - Math.min(1, st.night * 1.05);
    const nightColor = new THREE.Color('#0b1020');
    if (env.importedSky && env.importedSky.startsWith('data:')) {
      if (env.importedSky !== this.lastImportedSky) {
        this.lastImportedSky = env.importedSky;
        this.importedSkyTex?.dispose();
        const loader = new THREE.TextureLoader();
        this.importedSkyTex = loader.load(env.importedSky, (tex) => {
          tex.mapping = THREE.EquirectangularReflectionMapping;
          tex.colorSpace = THREE.SRGBColorSpace;
          scene.background = tex;
          if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(renderer);
          const rt = this.pmrem.fromEquirectangular(tex);
          this.envRT?.dispose();
          this.envRT = rt;
          scene.environment = rt.texture;
        });
      }
      if (this.importedSkyTex) scene.background = this.importedSkyTex;
    } else {
      if (this.lastImportedSky) {
        this.lastImportedSky = '';
        this.importedSkyTex?.dispose();
        this.importedSkyTex = null;
        this.lastEnvKey = '';
      }
      scene.background = st.night > 0.97 ? nightColor : null;
    }
    // fog
    const fogColor = new THREE.Color('#c9d8e6').lerp(new THREE.Color('#f2b47e'), st.dusk * 0.6).lerp(nightColor, st.night);
    const fogDensity = (0.0012 + env.fog * 0.0045 + cloudy * 0.002) * (40 / Math.max(25, this.radius));
    if (!scene.fog) scene.fog = new THREE.FogExp2(fogColor, fogDensity);
    (scene.fog as THREE.FogExp2).color.copy(fogColor);
    (scene.fog as THREE.FogExp2).density = fogDensity;
    renderer.toneMappingExposure = env.exposure * (0.62 + skyFade * 0.18) * (st.night > 0.5 ? 1.25 : 1);
    // environment reflections from the sky (throttled by key)
    if (!env.importedSky) {
      const key = `${Math.round(st.elevation * 40)}|${Math.round(st.azimuth * 20)}|${env.sky}|${Math.round(st.night * 10)}`;
      if (key !== this.lastEnvKey) {
        this.lastEnvKey = key;
        this.updateEnvMap(renderer, scene, st.night);
      }
    }
    this.updateSurroundings(env.surroundings, project.site);
  }

  private updateEnvMap(renderer: THREE.WebGLRenderer, scene: THREE.Scene, night: number) {
    if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(renderer);
    const skyClone = new Sky();
    skyClone.scale.setScalar(1000);
    const src = this.sky.material.uniforms;
    const dst = skyClone.material.uniforms;
    for (const k of Object.keys(src)) {
      const v = src[k].value;
      dst[k].value = v && v.clone ? v.clone() : v;
    }
    this.skyScene.clear();
    this.skyScene.add(skyClone);
    if (night > 0.6) this.skyScene.background = new THREE.Color('#0b1020');
    else this.skyScene.background = null;
    const rt = this.pmrem.fromScene(this.skyScene, 0.02, 0.1, 2000);
    this.envRT?.dispose();
    this.envRT = rt;
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.55 * (1 - night * 0.85);
    skyClone.geometry.dispose();
    (skyClone.material as THREE.Material).dispose();
  }

  private updateSurroundings(kind: Environment['surroundings'], site: Site) {
    const key = `${kind}|${site.x}|${site.y}|${site.width}|${site.depth}`;
    if (key === this.surroundKey) return;
    this.surroundKey = key;
    this.surroundings.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.surroundings.clear();
    const cx = site.x + site.width / 2,
      cy = site.y + site.depth / 2;
    const R = Math.max(site.width, site.depth) * 0.85 + 14;
    // outer ground ring beyond the terrain mesh
    const groundColor = kind === 'desert' ? '#cdb48a' : kind === 'ocean' ? '#d8c9a3' : kind === 'none' ? '#8d9a7a' : '#6f8f4e';
    const ground = new THREE.Mesh(new THREE.RingGeometry(this.groundInner, 3500, 64, 1), new THREE.MeshStandardMaterial({ color: groundColor, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, this.groundY, -cy);
    ground.receiveShadow = true;
    this.surroundings.add(ground);
    const rng = new Rng(kind + site.width);
    if (kind === 'ocean') {
      const water = new THREE.Mesh(new THREE.CircleGeometry(3500, 64), new THREE.MeshStandardMaterial({ color: '#1f5f7a', roughness: 0.08, metalness: 0.5 }));
      water.rotation.x = -Math.PI / 2;
      water.position.set(cx, -1.2, -cy - R * 1.8);
      water.scale.set(1, 1, 1);
      // half-plane: place far side
      this.surroundings.add(water);
    }
    if (kind === 'suburban' || kind === 'forest' || kind === 'meadow') {
      const treeMat = new THREE.MeshStandardMaterial({ color: '#3d6131', roughness: 0.95 });
      const treeMat2 = new THREE.MeshStandardMaterial({ color: '#4f7a3a', roughness: 0.95 });
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 1 });
      const count = kind === 'forest' ? 260 : kind === 'suburban' ? 90 : 30;
      const blobGeo = new THREE.IcosahedronGeometry(1, 1);
      const trunkGeo = new THREE.CylinderGeometry(0.15, 0.22, 1, 6);
      const blobs = new THREE.InstancedMesh(blobGeo, treeMat, count);
      const blobs2 = new THREE.InstancedMesh(blobGeo, treeMat2, count);
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
      const m = new THREE.Matrix4();
      for (let i = 0; i < count; i++) {
        const a = rng.range(0, Math.PI * 2);
        const r = R * rng.range(1.0, kind === 'forest' ? 2.2 : 2.6);
        const x = cx + Math.cos(a) * r,
          y = cy + Math.sin(a) * r;
        const h = rng.range(6, kind === 'forest' ? 16 : 12);
        const w = h * rng.range(0.3, 0.45);
        m.compose(new THREE.Vector3(x, h * 0.62, -y), new THREE.Quaternion(), new THREE.Vector3(w, h * 0.42, w));
        blobs.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(x + w * 0.3, h * 0.8, -y + w * 0.2), new THREE.Quaternion(), new THREE.Vector3(w * 0.7, h * 0.3, w * 0.7));
        blobs2.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(x, h * 0.2, -y), new THREE.Quaternion(), new THREE.Vector3(1, h * 0.4, 1));
        trunks.setMatrixAt(i, m);
      }
      for (const im of [blobs, blobs2, trunks]) {
        im.castShadow = false;
        im.receiveShadow = true;
        this.surroundings.add(im);
      }
    }
    if (kind === 'suburban') {
      const houseCount = 10;
      const wallMats = ['#e9e2d4', '#d6d9dc', '#c9b49a', '#eef0f2', '#b7c4cc'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
      const roofMat = new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.85 });
      for (let i = 0; i < houseCount; i++) {
        const a = (i / houseCount) * Math.PI * 2 + rng.range(-0.15, 0.15);
        const r = R * rng.range(1.25, 1.6);
        const x = cx + Math.cos(a) * r,
          y = cy + Math.sin(a) * r;
        const w = rng.range(10, 15),
          d = rng.range(9, 12),
          h = rng.range(3, 6);
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMats[i % wallMats.length]);
        body.position.set(x, h / 2, -y);
        body.rotation.y = -a + Math.PI / 2;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, d) * 0.55, 3, 4), roofMat);
        roof.position.set(x, h + 1.5, -y);
        roof.rotation.y = -a + Math.PI / 4 + Math.PI / 2;
        roof.scale.set(1, 1, d / w);
        body.receiveShadow = roof.receiveShadow = true;
        this.surroundings.add(body, roof);
      }
    }
    if (kind === 'mountains' || kind === 'desert') {
      const mat = new THREE.MeshStandardMaterial({ color: kind === 'desert' ? '#b9936b' : '#6d7a86', roughness: 1, flatShading: true });
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const r = rng.range(700, 1100);
        const h = rng.range(120, kind === 'desert' ? 220 : 420);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(rng.range(250, 420), h, 7, 1), mat);
        cone.position.set(cx + Math.cos(a) * r, h / 2 - 10, -(cy + Math.sin(a) * r));
        this.surroundings.add(cone);
      }
    }
  }
}
