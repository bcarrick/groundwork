// Instanced 3D lawn grass field for lush VizTerra / Idea Spectrum foreground turf realism.
// Single GPU InstancedMesh draw call with wind sway, root-to-tip AO, sun-backlit tips, and smooth distance fade.
import * as THREE from 'three';
import type { Project, Vec2 } from '../../model/types';
import type { SiteModel } from '../../model/site';
import { prepared } from '../../model/site';
import { pointInPolygon, boundsOf } from '../../geom/path';
import { Rng } from '../../lib/random';
import { effectUniforms } from '../effects';

interface PolyBounds {
  outer: Vec2[];
  holes: Vec2[][];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function makePolyBounds(outer: Vec2[], holes: Vec2[][] = []): PolyBounds {
  const b = boundsOf(outer);
  return { outer, holes, minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY };
}

function insidePoly(pb: PolyBounds, x: number, y: number): boolean {
  if (x < pb.minX || x > pb.maxX || y < pb.minY || y > pb.maxY) return false;
  if (!pointInPolygon({ x, y }, pb.outer)) return false;
  for (const h of pb.holes) if (pointInPolygon({ x, y }, h)) return false;
  return true;
}

/** Build a compact 3-blade crossed grass tuft geometry (9 triangles, height ~0.11m). */
function createTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const bladeAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
  const bladeOffsets: [number, number][] = [
    [0.0, 0.0],
    [0.032, -0.02],
    [-0.028, 0.025],
  ];
  let vIdx = 0;

  for (let b = 0; b < 3; b++) {
    const a = bladeAngles[b] + 0.35;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const [ox, oz] = bladeOffsets[b];
    const w0 = 0.024;
    const w1 = 0.015;
    const h1 = 0.055;
    const h2 = 0.115 + (b % 2) * 0.018;
    const lean = 0.025;

    // 5 vertices per blade (2 base, 2 mid, 1 tip) -> 3 triangles
    const pts: [number, number, number, number][] = [
      [ox - ca * w0, 0, oz - sa * w0, 0],
      [ox + ca * w0, 0, oz + sa * w0, 0],
      [ox - ca * w1 - sa * lean * 0.35, h1, oz - sa * w1 + ca * lean * 0.35, 0.5],
      [ox + ca * w1 - sa * lean * 0.35, h1, oz + sa * w1 + ca * lean * 0.35, 0.5],
      [ox - sa * lean, h2, oz + ca * lean, 1.0],
    ];
    for (const [px, py, pz, v] of pts) {
      positions.push(px, py, pz);
      // Upward-biased normal so tufts blend softly into the terrain lighting like real blades
      normals.push(-sa * 0.25, 0.94, ca * 0.25);
      uvs.push(0.5, v);
    }
    indices.push(vIdx, vIdx + 1, vIdx + 2, vIdx + 1, vIdx + 3, vIdx + 2, vIdx + 2, vIdx + 3, vIdx + 4);
    vIdx += 5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createGrassMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.78,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassTime = effectUniforms.time;
    shader.uniforms.uGrassSunDir = effectUniforms.sunDir;
    shader.uniforms.uGrassNight = effectUniforms.night;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uGrassTime;
        varying float vBladeH;
        varying float vCamDist;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBladeH = uv.y;
        #ifdef USE_INSTANCING
          vec4 iWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #else
          vec4 iWorld = modelMatrix * vec4(transformed, 1.0);
        #endif
        float bend = uv.y * uv.y;
        float gust = sin(uGrassTime * 1.7 + iWorld.x * 0.45 + iWorld.z * 0.35) * 0.032
                   + sin(uGrassTime * 3.1 + iWorld.x * 1.15 - iWorld.z * 0.9) * 0.012;
        transformed.x += gust * bend;
        transformed.z += gust * 0.55 * bend;
        vCamDist = length(cameraPosition - iWorld.xyz);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uGrassSunDir;
        uniform float uGrassNight;
        varying float vBladeH;
        varying float vCamDist;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Smooth distance fade into the terrain texture (zero pop-in seam)
        float distFade = 1.0 - smoothstep(32.0, 52.0, vCamDist);
        if (distFade < 0.06) discard;
        // Root-to-tip ambient occlusion + sunlit golden-green tip translucency
        float ao = mix(0.46, 1.18, pow(vBladeH, 0.78));
        vec3 tipWarm = vec3(1.06, 1.08, 0.86);
        diffuseColor.rgb *= mix(vec3(0.84, 0.92, 0.78), tipWarm, vBladeH) * ao;
        float backlit = max(0.0, uGrassSunDir.y) * (1.0 - uGrassNight) * vBladeH * 0.14;
        diffuseColor.rgb += vec3(0.28, 0.36, 0.08) * backlit;`,
      );
  };
  return mat;
}

export class GrassField {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private tuftGeo: THREE.BufferGeometry | null = null;
  private tuftMat: THREE.MeshStandardMaterial | null = null;
  private lastKey = '';

  constructor() {
    this.group.name = 'grass-field';
  }

  update(project: Project, site: SiteModel, quality: string) {
    const enabled = (quality === 'high' || quality === 'ultra') && (project.env.snowCover ?? 0) < 0.6;
    if (!enabled) {
      this.group.visible = false;
      return;
    }

    const baseIsGrass = project.terrain.material.id.startsWith('grass');
    const lawns = project.objects.filter((o) => !o.hidden && o.type === 'hardscape' && o.kind === 'lawn' && !o.water);
    if (!baseIsGrass && lawns.length === 0) {
      this.group.visible = false;
      return;
    }

    // Build a fast cache key based on site, quality, season, terrain material, paint count, and blocking footprints
    const keyParts: string[] = [
      quality,
      project.env.season,
      project.terrain.material.id,
      `${project.site.x}:${project.site.y}:${project.site.width}:${project.site.depth}`,
      String(project.terrain.paint.length),
      project.terrain.sculpt ? project.terrain.sculpt.data.slice(0, 24) : '',
    ];
    for (const o of project.objects) {
      if (o.hidden) continue;
      if (o.type === 'house' || o.type === 'hardscape' || o.type === 'deck' || o.type === 'planter' || o.type === 'custom') {
        keyParts.push(`${o.id}:${o.type}:${'kind' in o ? o.kind : ''}:${o.points.length}:${o.points[0]?.x.toFixed(2)},${o.points[0]?.y.toFixed(2)}`);
      }
    }
    const key = keyParts.join('|');
    if (key === this.lastKey && this.mesh) {
      this.group.visible = true;
      return;
    }
    this.lastKey = key;
    this.rebuild(project, site, quality, baseIsGrass);
  }

  private rebuild(project: Project, site: SiteModel, quality: string, baseIsGrass: boolean) {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = null;
    }
    if (!this.tuftGeo) this.tuftGeo = createTuftGeometry();
    if (!this.tuftMat) this.tuftMat = createGrassMaterial();

    const blockers: PolyBounds[] = [];
    const lawnPolys: { pb: PolyBounds; obj: any }[] = [];

    for (const o of project.objects) {
      if (o.hidden) continue;
      if (o.type === 'house' || o.type === 'deck' || o.type === 'planter' || o.type === 'custom') {
        const pr = prepared(o);
        if (pr.outer.length >= 3) blockers.push(makePolyBounds(pr.outer, pr.holes));
      } else if (o.type === 'hardscape') {
        const pr = prepared(o);
        if (pr.outer.length < 3) continue;
        if (o.kind === 'lawn' && !o.water) {
          lawnPolys.push({ pb: makePolyBounds(pr.outer, pr.holes), obj: o });
        } else {
          blockers.push(makePolyBounds(pr.outer, pr.holes));
        }
      }
    }

    // Also skip painted non-grass ground cover strokes (mulch, gravel, soil, etc.)
    const nonGrassPaint = project.terrain.paint.filter((st) => st.material !== '__erase__' && !st.material.startsWith('grass'));

    const s = project.site;
    const area = Math.max(1, s.width * s.depth);
    const maxCount = quality === 'ultra' ? 22000 : 12000;
    const targetDensity = quality === 'ultra' ? 18 : 11; // tufts per sq meter, capped at maxCount
    const attempts = Math.min(maxCount * 2, Math.round(area * targetDensity * 1.35));

    const rng = new Rng('grass-' + project.id + '-' + quality);
    const transforms: { x: number; y: number; z: number; rot: number; sx: number; sy: number; c: THREE.Color }[] = [];

    // Season-aware lush turf palette
    const season = project.env.season;
    const baseHex =
      season === 'fall'
        ? '#6c8740'
        : season === 'winter'
          ? '#6f7e50'
          : season === 'spring'
            ? '#5d983c'
            : '#558b38';
    const baseCol = new THREE.Color(baseHex);
    const warmCol = new THREE.Color(season === 'fall' ? '#8c9448' : '#73a642');
    const deepCol = new THREE.Color('#3f6e2d');

    for (let i = 0; i < attempts && transforms.length < maxCount; i++) {
      const x = s.x + rng.float() * s.width;
      const y = s.y + rng.float() * s.depth;

      // Check blockers (houses, patios, walkways, driveways, beds, pools, decks, planters)
      let blocked = false;
      for (const b of blockers) {
        if (insidePoly(b, x, y)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      let h = 0;
      let onLawnObj = false;
      for (const lp of lawnPolys) {
        if (insidePoly(lp.pb, x, y)) {
          h = site.hardscapeTopAt(lp.obj, x, y);
          onLawnObj = true;
          break;
        }
      }

      if (!onLawnObj) {
        if (!baseIsGrass) continue;
        // Skip painted mulch/gravel areas
        let paintedOut = false;
        for (const st of nonGrassPaint) {
          const r2 = (st.radius * 0.88) * (st.radius * 0.88);
          for (const pt of st.points) {
            const dx = x - pt[0];
            const dy = y - pt[1];
            if (dx * dx + dy * dy < r2) {
              paintedOut = true;
              break;
            }
          }
          if (paintedOut) break;
        }
        if (paintedOut) continue;
        h = site.terrain.heightAt(x, y);
      }

      const rot = rng.float() * Math.PI * 2;
      const sx = rng.range(0.85, 1.45);
      const sy = rng.range(0.7, 1.32);
      const tone = rng.float();
      const c = baseCol.clone().lerp(tone > 0.5 ? warmCol : deepCol, Math.abs(tone - 0.5) * 0.65);
      // Slight subtle mowing stripe modulation along X
      const stripe = Math.sin(x * 1.65) > 0 ? 1.04 : 0.96;
      c.multiplyScalar(stripe * rng.range(0.92, 1.08));
      transforms.push({ x, y: h - 0.008, z: -y, rot, sx, sy, c });
    }

    if (transforms.length === 0) {
      this.group.visible = false;
      return;
    }

    const im = new THREE.InstancedMesh(this.tuftGeo, this.tuftMat, transforms.length);
    im.castShadow = false;
    im.receiveShadow = true;
    im.frustumCulled = false;
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      pos.set(t.x, t.y, t.z);
      quat.setFromAxisAngle(up, t.rot);
      scl.set(t.sx, t.sy, t.sx);
      mat4.compose(pos, quat, scl);
      im.setMatrixAt(i, mat4);
      im.setColorAt(i, t.c);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;

    this.mesh = im;
    this.group.add(im);
    this.group.visible = true;
  }

  dispose() {
    if (this.mesh) this.mesh.dispose();
    if (this.tuftGeo) this.tuftGeo.dispose();
    if (this.tuftMat) this.tuftMat.dispose();
  }
}
