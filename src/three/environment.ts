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

function createCloudMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
      uCoverage: { value: 0.34 },
      uSunColor: { value: new THREE.Color('#fff5e4') },
      uShadowColor: { value: new THREE.Color('#8ea5bf') },
      uNight: { value: 0 },
      uDusk: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uCoverage;
      uniform vec3 uSunColor;
      uniform vec3 uShadowColor;
      uniform float uNight;
      uniform float uDusk;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.04 + vec2(17.3, 9.1);
          a *= 0.5;
        }
        return v;
      }

      float cloudDensity(vec2 uv) {
        vec2 drift = vec2(uTime * 0.0045, uTime * 0.0018);
        vec2 warp = vec2(fbm(uv * 0.65 + drift * 0.7), fbm(uv * 0.65 - drift * 0.5 + vec2(5.2, 1.3)));
        float base = fbm(uv * 1.15 + drift + (warp - 0.5) * 0.55);
        float detail = fbm(uv * 3.1 + drift * 1.6);
        float n = base * 0.78 + detail * 0.22;
        float thresh = mix(0.68, 0.34, clamp(uCoverage, 0.0, 1.0));
        return smoothstep(thresh, thresh + 0.26, n);
      }

      void main() {
        vec3 d = normalize(vDir);
        if (d.y < 0.01) discard;
        vec2 uv = d.xz / (d.y + 0.16) * 1.45;
        float dens = cloudDensity(uv);
        float horizonFade = smoothstep(0.015, 0.24, d.y);
        float alpha = dens * horizonFade * mix(0.92, 0.45, uNight);
        if (alpha < 0.005) discard;

        // Directional self-shadow sample toward the sun for sculpted 3D cumulus puffs
        vec2 sunStep = normalize(uSunDir.xz + vec2(0.0001)) * 0.14;
        float towardSun = cloudDensity(uv + sunStep);
        float lit = clamp(0.68 + (dens - towardSun) * 1.25, 0.15, 1.0);
        float sunDot = max(0.0, dot(d, normalize(uSunDir)));
        float silverLining = pow(sunDot, 10.0) * (1.0 - dens * 0.55) * (1.0 - uNight);

        vec3 brightCol = mix(vec3(0.99, 0.99, 1.0), uSunColor, 0.45 + uDusk * 0.5);
        vec3 darkCol = mix(uShadowColor, vec3(0.46, 0.34, 0.42), uDusk * 0.85);
        darkCol = mix(darkCol, vec3(0.08, 0.11, 0.18), uNight);
        brightCol = mix(brightCol, vec3(0.18, 0.23, 0.35), uNight);

        vec3 col = mix(darkCol, brightCol, lit) + uSunColor * silverLining * 0.55;
        gl_FragColor = vec4(col, alpha * (1.0 - uNight * 0.55));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
  });
}

export class EnvironmentRig {
  readonly group = new THREE.Group();
  readonly sky: Sky;
  readonly clouds: THREE.Mesh;
  readonly sun: THREE.DirectionalLight;
  readonly fill: THREE.DirectionalLight;
  readonly moon: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly stars: THREE.Points;
  private cloudMat: THREE.ShaderMaterial;
  private surroundings = new THREE.Group();
  private surroundKey = '';
  private neighborWindowMat = new THREE.MeshStandardMaterial({ color: '#273545', roughness: 0.08, metalness: 0.65, emissive: new THREE.Color('#ffcf86'), emissiveIntensity: 0 });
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
    u['turbidity'].value = 4.5;
    u['rayleigh'].value = 1.8;
    u['mieCoefficient'].value = 0.0038;
    u['mieDirectionalG'].value = 0.82;
    this.group.add(this.sky);

    this.cloudMat = createCloudMaterial();
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(3200, 48, 24), this.cloudMat);
    this.clouds.renderOrder = -1;
    this.group.add(this.clouds);

    this.sun = new THREE.DirectionalLight('#fff5e6', 3.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.022;
    this.sun.shadow.radius = 2.4;
    this.group.add(this.sun, this.sun.target);

    // Opposite-azimuth atmospheric bounce fill light so shaded facades & under-canopy areas show rich form
    this.fill = new THREE.DirectionalLight('#b7d5ff', 0.55);
    this.fill.castShadow = false;
    this.group.add(this.fill, this.fill.target);

    this.moon = new THREE.DirectionalLight('#9fb6ff', 0.0);
    this.moon.castShadow = false;
    this.group.add(this.moon, this.moon.target);

    this.hemi = new THREE.HemisphereLight('#bfd9ff', '#62734d', 0.85);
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
  setBounds(site: Site, groundY?: number, inner?: number, shadowBox?: { cx: number; cz: number; radius: number }) {
    if (groundY !== undefined && (Math.abs(groundY - this.groundY) > 0.01 || inner !== this.groundInner)) {
      this.groundY = groundY;
      this.groundInner = inner ?? this.groundInner;
      this.surroundKey = '';
    }
    const cx = shadowBox ? shadowBox.cx : site.x + site.width / 2;
    const cz = shadowBox ? shadowBox.cz : -(site.y + site.depth / 2);
    this.center.set(cx, 0, cz);
    const siteR = Math.max(site.width, site.depth) * 0.62 + 6;
    this.radius = shadowBox ? Math.max(14, Math.min(siteR, shadowBox.radius)) : siteR;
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

  update(env: Environment, project: Project, renderer: THREE.WebGLRenderer, scene: THREE.Scene, fastEdit: boolean, elapsed = 0) {
    const st = computeSun(env, project.site);
    this.state = st;
    const sunDir = dirFrom(Math.max(st.elevation, -0.3), st.azimuth, project.site.north);
    const u = this.sky.material.uniforms;
    const skyDir = sunDir.clone();
    u['sunPosition'].value.copy(skyDir);
    const cloudy = env.sky === 'overcast' ? 1 : env.sky === 'partly-cloudy' ? 0.48 : 0;
    u['turbidity'].value = 3.6 + cloudy * 10 + st.dusk * 3.5;
    u['rayleigh'].value = 1.65 + st.dusk * 1.4 - cloudy * 0.85;
    u['mieCoefficient'].value = 0.0032 + st.dusk * 0.006 + cloudy * 0.004;
    const day = 1 - st.night;
    this.sun.position.copy(this.center).addScaledVector(sunDir, this.radius * 3);
    this.sun.target.position.copy(this.center);
    const warm = new THREE.Color('#fff6ea').lerp(new THREE.Color('#ff9442'), Math.min(1, st.dusk * 1.25));
    this.sun.color.copy(warm);
    this.sun.intensity = Math.max(0, Math.sin(Math.max(0, st.elevation))) * 3.7 * day * (1 - cloudy * 0.62) + (st.elevation > 0 ? 0.35 : 0);
    this.sun.castShadow = !fastEdit && st.elevation > 0.01;

    // Sky/ground bounce fill light opposite the sun for soft architectural global illumination feel
    const fillDir = dirFrom(0.58, st.azimuth + Math.PI * 0.88, project.site.north);
    this.fill.position.copy(this.center).addScaledVector(fillDir, this.radius * 2.5);
    this.fill.target.position.copy(this.center);
    this.fill.color.set('#b7d5ff').lerp(new THREE.Color('#f7c094'), st.dusk * 0.55);
    this.fill.intensity = day * (0.48 + cloudy * 0.25) * (1 - st.dusk * 0.25);

    const moonDir = dirFrom(Math.max(0.2, st.moonElevation), st.moonAzimuth, project.site.north);
    this.moon.position.copy(this.center).addScaledVector(moonDir, this.radius * 3);
    this.moon.target.position.copy(this.center);
    this.moon.intensity = st.night * 0.52;
    this.hemi.intensity = 0.28 + day * (0.72 + cloudy * 0.45) + st.night * 0.35;
    this.hemi.color.set(st.night > 0.5 ? '#3e527f' : '#c6deff').lerp(new THREE.Color('#ffd3a8'), st.dusk * 0.35);
    this.hemi.groundColor.set(st.night > 0.5 ? '#18201a' : '#657550').lerp(new THREE.Color('#6b5342'), st.dusk * 0.4);
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, st.night - 0.2) * (1 - cloudy);
    this.sky.visible = !env.importedSky && st.night < 0.97;

    // Update procedural volumetric-look clouds
    this.clouds.visible = !env.importedSky;
    this.clouds.position.set(this.center.x, 0, this.center.z);
    this.cloudMat.uniforms.uTime.value = elapsed;
    this.cloudMat.uniforms.uSunDir.value.copy(sunDir);
    this.cloudMat.uniforms.uCoverage.value = env.sky === 'overcast' ? 0.86 : env.sky === 'partly-cloudy' ? 0.56 : 0.28;
    this.cloudMat.uniforms.uSunColor.value.copy(warm);
    this.cloudMat.uniforms.uShadowColor.value.set(cloudy > 0.7 ? '#7f8fa1' : '#8aa5c4');
    this.cloudMat.uniforms.uNight.value = st.night;
    this.cloudMat.uniforms.uDusk.value = st.dusk;

    const skyFade = 1 - Math.min(1, st.night * 1.05);
    const nightColor = new THREE.Color('#0a1020');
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
          scene.environmentIntensity = 0.85;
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
    // Atmospheric aerial perspective fog
    const fogColor = new THREE.Color('#cfe0f0').lerp(new THREE.Color('#f4b482'), st.dusk * 0.65).lerp(nightColor, st.night);
    const fogDensity = (0.00085 + env.fog * 0.0042 + cloudy * 0.0014) * (40 / Math.max(25, this.radius));
    if (!scene.fog) scene.fog = new THREE.FogExp2(fogColor, fogDensity);
    (scene.fog as THREE.FogExp2).color.copy(fogColor);
    (scene.fog as THREE.FogExp2).density = fogDensity;
    renderer.toneMappingExposure = env.exposure * (0.76 + skyFade * 0.24) * (st.night > 0.5 ? 1.2 : 1);
    // Environment reflections from sky + clouds + ground hemisphere (throttled by key)
    if (!env.importedSky) {
      const key = `${Math.round(st.elevation * 40)}|${Math.round(st.azimuth * 20)}|${env.sky}|${Math.round(st.night * 10)}`;
      if (key !== this.lastEnvKey) {
        this.lastEnvKey = key;
        this.updateEnvMap(renderer, scene, st.night, st.dusk);
      }
    }
    this.updateSurroundings(env.surroundings, project.site);
    this.neighborWindowMat.emissiveIntensity = st.night * 0.85 + st.dusk * 0.35;
  }

  private updateEnvMap(renderer: THREE.WebGLRenderer, scene: THREE.Scene, night: number, dusk: number) {
    if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(renderer);
    const skyClone = new Sky();
    skyClone.scale.setScalar(1000);
    const src = this.sky.material.uniforms;
    const dst = skyClone.material.uniforms;
    for (const k of Object.keys(src)) {
      const v = src[k].value;
      dst[k].value = v && v.clone ? v.clone() : v;
    }
    // Include procedural clouds and a soft ground bounce disk so water & glass reflect a complete outdoor environment
    const cloudCloneMat = createCloudMaterial();
    for (const k of Object.keys(this.cloudMat.uniforms)) {
      const v = this.cloudMat.uniforms[k].value;
      cloudCloneMat.uniforms[k].value = v && v.clone ? v.clone() : v;
    }
    const cloudClone = new THREE.Mesh(new THREE.SphereGeometry(850, 24, 14), cloudCloneMat);
    const groundCol = new THREE.Color('#5a6e46').lerp(new THREE.Color('#4a3c30'), dusk * 0.5).lerp(new THREE.Color('#0c121b'), night);
    const groundHem = new THREE.Mesh(
      new THREE.SphereGeometry(900, 16, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
      new THREE.MeshBasicMaterial({ color: groundCol, side: THREE.BackSide }),
    );
    this.skyScene.clear();
    this.skyScene.add(skyClone, cloudClone, groundHem);
    if (night > 0.6) this.skyScene.background = new THREE.Color('#0a1020');
    else this.skyScene.background = null;
    const rt = this.pmrem.fromScene(this.skyScene, 0.025, 0.1, 2000);
    this.envRT?.dispose();
    this.envRT = rt;
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.85 * (1 - night * 0.78);
    skyClone.geometry.dispose();
    (skyClone.material as THREE.Material).dispose();
    cloudClone.geometry.dispose();
    cloudCloneMat.dispose();
    groundHem.geometry.dispose();
    (groundHem.material as THREE.Material).dispose();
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
    // Seamless textured outer ground beyond the terrain mesh
    const groundColor = kind === 'desert' ? '#c8ad82' : kind === 'ocean' ? '#d4c39c' : kind === 'none' ? '#7a8a68' : '#5f7e44';
    const gTex = makeHorizonGroundTex(groundColor);
    const groundMat = new THREE.MeshStandardMaterial({ map: gTex, roughness: 0.96, metalness: 0 });
    const ground = new THREE.Mesh(new THREE.RingGeometry(Math.max(1, this.groundInner - 0.5), 3500, 72, 1), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, this.groundY, -cy);
    ground.receiveShadow = true;
    this.surroundings.add(ground);
    const rng = new Rng(kind + site.width);

    // Soft rolling distant hills on the horizon (breaks up the flat horizon line)
    if (kind === 'suburban' || kind === 'forest' || kind === 'meadow') {
      const hillMat = new THREE.MeshStandardMaterial({ color: kind === 'forest' ? '#49663c' : '#5e7a48', roughness: 1 });
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2 + rng.range(-0.12, 0.12);
        const r = rng.range(380, 680);
        const h = rng.range(18, kind === 'forest' ? 52 : 34);
        const rad = rng.range(160, 290);
        const hill = new THREE.Mesh(new THREE.SphereGeometry(rad, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), hillMat);
        hill.scale.set(1.2, h / rad, 0.9);
        hill.position.set(cx + Math.cos(a) * r, this.groundY - 2, -(cy + Math.sin(a) * r));
        this.surroundings.add(hill);
      }
    }

    if (kind === 'ocean') {
      const water = new THREE.Mesh(new THREE.CircleGeometry(3500, 64), new THREE.MeshPhysicalMaterial({ color: '#1b5d7a', roughness: 0.08, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.5 }));
      water.rotation.x = -Math.PI / 2;
      water.position.set(cx, -1.2, -cy - R * 1.8);
      this.surroundings.add(water);
    }

    if (kind === 'suburban' || kind === 'forest' || kind === 'meadow') {
      const treeMat1 = new THREE.MeshStandardMaterial({ color: '#395c2d', roughness: 0.9 });
      const treeMat2 = new THREE.MeshStandardMaterial({ color: '#4d7739', roughness: 0.9 });
      const treeMat3 = new THREE.MeshStandardMaterial({ color: '#5d8441', roughness: 0.9 });
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#524032', roughness: 1 });
      const count = kind === 'forest' ? 280 : kind === 'suburban' ? 110 : 42;
      const blobGeo = new THREE.IcosahedronGeometry(1, 2);
      const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 1, 6);
      const blobs = new THREE.InstancedMesh(blobGeo, treeMat1, count);
      const blobs2 = new THREE.InstancedMesh(blobGeo, treeMat2, count);
      const blobs3 = new THREE.InstancedMesh(blobGeo, treeMat3, count);
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < count; i++) {
        const a = rng.range(0, Math.PI * 2);
        const r = R * rng.range(1.04, kind === 'forest' ? 2.4 : 2.8);
        const x = cx + Math.cos(a) * r,
          y = cy + Math.sin(a) * r;
        const h = rng.range(6.5, kind === 'forest' ? 18 : 13.5);
        const w = h * rng.range(0.28, 0.44);
        q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
        m.compose(new THREE.Vector3(x, this.groundY + h * 0.56, -y), q, new THREE.Vector3(w, h * 0.36, w * rng.range(0.85, 1.15)));
        blobs.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(x + w * 0.32, this.groundY + h * 0.72, -y + w * 0.22), q, new THREE.Vector3(w * 0.74, h * 0.28, w * 0.72));
        blobs2.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(x - w * 0.28, this.groundY + h * 0.66, -y - w * 0.2), q, new THREE.Vector3(w * 0.66, h * 0.25, w * 0.68));
        blobs3.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(x, this.groundY + h * 0.22, -y), new THREE.Quaternion(), new THREE.Vector3(1, h * 0.44, 1));
        trunks.setMatrixAt(i, m);
      }
      for (const im of [blobs, blobs2, blobs3, trunks]) {
        im.castShadow = false;
        im.receiveShadow = true;
        this.surroundings.add(im);
      }
    }

    if (kind === 'suburban') {
      const houseCount = 10;
      const wallMats = ['#e8e0d2', '#d7dade', '#cab69c', '#eceee9', '#b8c3c9', '#dfd5c6'].map(
        (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 }),
      );
      const roofMats = ['#3f434a', '#4f463e', '#343a40'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
      const trimMat = new THREE.MeshStandardMaterial({ color: '#f4f2ec', roughness: 0.6 });
      const doorMat = new THREE.MeshStandardMaterial({ color: '#4d3528', roughness: 0.65 });
      for (let i = 0; i < houseCount; i++) {
        const a = (i / houseCount) * Math.PI * 2 + rng.range(-0.14, 0.14);
        const r = R * rng.range(1.28, 1.65);
        const x = cx + Math.cos(a) * r,
          y = cy + Math.sin(a) * r;
        const w = rng.range(10.5, 15.5),
          d = rng.range(9, 12),
          h = rng.range(3.2, 6.2);
        const hg = new THREE.Group();
        hg.position.set(x, this.groundY, -y);
        hg.rotation.y = -a + Math.PI / 2;

        const wMat = wallMats[i % wallMats.length];
        const rMat = roofMats[i % roofMats.length];
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wMat);
        body.position.y = h / 2;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w + 0.9, d + 0.9) * 0.52, 2.8, 4), rMat);
        roof.position.y = h + 1.38;
        roof.rotation.y = Math.PI / 4;
        roof.scale.set(1, 1, (d + 0.9) / (w + 0.9));
        // Eave trim fascia band
        const fascia = new THREE.Mesh(new THREE.BoxGeometry(w + 0.85, 0.18, d + 0.85), trimMat);
        fascia.position.y = h - 0.04;
        hg.add(body, roof, fascia);

        // Windows on front and back faces (facing the site) with warm dusk/night glow
        const stories = h > 4.8 ? 2 : 1;
        const cols = Math.max(2, Math.floor(w / 3.4));
        for (const zSign of [-1, 1]) {
          for (let st = 0; st < stories; st++) {
            const wy = st === 0 ? 1.55 : h - 1.35;
            for (let c = 0; c < cols; c++) {
              if (st === 0 && zSign === 1 && c === Math.floor(cols / 2)) {
                const door = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.1, 0.08), doorMat);
                door.position.set(-w / 2 + ((c + 0.5) * w) / cols, 1.05, zSign * (d / 2 + 0.02));
                hg.add(door);
                continue;
              }
              const wx = -w / 2 + ((c + 0.5) * w) / cols;
              const winTrim = new THREE.Mesh(new THREE.BoxGeometry(1.38, 1.5, 0.05), trimMat);
              winTrim.position.set(wx, wy, zSign * (d / 2 + 0.01));
              const win = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.32, 0.08), this.neighborWindowMat);
              win.position.set(wx, wy, zSign * (d / 2 + 0.02));
              hg.add(winTrim, win);
            }
          }
        }
        hg.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).receiveShadow = true;
        });
        this.surroundings.add(hg);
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

const horizonTexCache = new Map<string, THREE.CanvasTexture>();
function makeHorizonGroundTex(baseHex: string): THREE.CanvasTexture {
  const hit = horizonTexCache.get(baseHex);
  if (hit) return hit;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const col = new THREE.Color(baseHex);
  const r0 = Math.round(col.r * 255);
  const g0 = Math.round(col.g * 255);
  const b0 = Math.round(col.b * 255);
  const img = ctx.createImageData(s, s);
  const rng = new Rng('hground-' + baseHex);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const k = (y * s + x) * 4;
      const wave = Math.sin((x / s) * Math.PI * 4) * Math.cos((y / s) * Math.PI * 4) * 0.06;
      const grain = (rng.float() - 0.5) * 0.12;
      const f = 1 + wave + grain;
      img.data[k] = Math.max(0, Math.min(255, Math.round(r0 * f)));
      img.data[k + 1] = Math.max(0, Math.min(255, Math.round(g0 * f)));
      img.data[k + 2] = Math.max(0, Math.min(255, Math.round(b0 * f)));
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(90, 90);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  horizonTexCache.set(baseHex, tex);
  return tex;
}
