// AR / VR & 3D export: model export (GLB, OBJ, USDZ) and WebXR sessions.
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import { viewport } from '../three/Viewport3D';
import { store } from '../app/store';
import { downloadBlob, safeName } from '../app/persistence';

/** A copy of the 3D design centered on the site (x east, z = -north, y up), ready for an exporter. */
export function exportRoot(includeTerrain: boolean): THREE.Object3D {
  const root = viewport!.sync.root.clone(true);
  root.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      const m = c as THREE.Mesh;
      const mat = m.material as THREE.Material;
      if ((mat as THREE.ShaderMaterial).isShaderMaterial) m.visible = false;
    }
    if (c.name === 'fire' || (c as THREE.Points).isPoints || (c as THREE.Sprite).isSprite) c.visible = false;
    if (!includeTerrain && c.userData.terrain) c.visible = false;
    if ((c as THREE.Mesh).isMesh) {
      const m = c as THREE.Mesh;
      m.material = Array.isArray(m.material) ? m.material.map(exportSafeMaterial) : exportSafeMaterial(m.material);
    }
  });
  // center on the site
  const s = store.get().project.site;
  root.position.set(-(s.x + s.width / 2), 0, s.y + s.depth / 2);
  const g = new THREE.Group();
  g.add(root);
  return g;
}

const TEX_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap'] as const;
const safeMatCache = new WeakMap<THREE.Material, THREE.Material>();
/** Exporters read texture pixels through a 2D canvas, which can't take the procedural DataTextures many
 *  materials use. Swap those for canvas copies (cached, so shared materials stay shared in the file). */
function exportSafeMaterial(mat: THREE.Material): THREE.Material {
  const hit = safeMatCache.get(mat);
  if (hit) return hit;
  const anyMat = mat as unknown as Record<string, THREE.Texture | null | undefined>;
  const bad = TEX_SLOTS.filter((k) => {
    const img: any = anyMat[k]?.image;
    return img && !(img instanceof HTMLCanvasElement || img instanceof HTMLImageElement || (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) || (typeof OffscreenCanvas !== 'undefined' && img instanceof OffscreenCanvas));
  });
  let out = mat;
  if (bad.length) {
    out = mat.clone();
    const o = out as unknown as Record<string, THREE.Texture | null | undefined>;
    for (const k of bad) o[k] = usdzSafe(anyMat[k] ?? null);
  }
  safeMatCache.set(mat, out);
  return out;
}

export async function exportGLB(includeTerrain = true) {
  if (!viewport) return;
  const exporter = new GLTFExporter();
  const res = await exporter.parseAsync(exportRoot(includeTerrain), { binary: true, onlyVisible: true });
  downloadBlob(new Blob([res as ArrayBuffer], { type: 'model/gltf-binary' }), `${safeName(store.get().project.name)}.glb`);
}

export function exportOBJ(includeTerrain = true) {
  if (!viewport) return;
  const exporter = new OBJExporter();
  const objText = exporter.parse(exportRoot(includeTerrain));
  downloadBlob(new Blob([objText], { type: 'text/plain' }), `${safeName(store.get().project.name)}.obj`);
}

const texCanvasCache = new Map<THREE.Texture, THREE.Texture | null>();
/** USDZ needs image-backed textures: convert DataTextures to canvas textures, drop unsupported maps. */
function usdzSafe(tex: THREE.Texture | null): THREE.Texture | null {
  if (!tex) return null;
  if (texCanvasCache.has(tex)) return texCanvasCache.get(tex)!;
  const img: any = tex.image;
  let out: THREE.Texture | null = null;
  if (img && (img instanceof HTMLCanvasElement || img instanceof HTMLImageElement || (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap))) out = tex;
  else if (img && img.data && img.width && img.height) {
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    const id = ctx.createImageData(img.width, img.height);
    const src = img.data as ArrayLike<number>;
    const ch = src.length / (img.width * img.height);
    for (let i = 0; i < img.width * img.height; i++) {
      id.data[i * 4] = src[i * ch];
      id.data[i * 4 + 1] = src[i * ch + (ch > 1 ? 1 : 0)];
      id.data[i * 4 + 2] = src[i * ch + (ch > 2 ? 2 : 0)];
      id.data[i * 4 + 3] = ch > 3 ? src[i * ch + 3] : 255;
    }
    ctx.putImageData(id, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = tex.wrapS;
    t.wrapT = tex.wrapT;
    t.repeat.copy(tex.repeat);
    t.colorSpace = tex.colorSpace;
    t.flipY = tex.flipY;
    out = t;
  }
  texCanvasCache.set(tex, out);
  return out;
}

export async function exportUSDZ(includeTerrain = false) {
  if (!viewport) return;
  const exporter = new USDZExporter();
  const anyEx = exporter as any;
  const root = exportRoot(includeTerrain);
  const hidden: THREE.Object3D[] = [];
  root.traverse((c) => {
    if (!c.visible || (c as any).isLine || (c as any).isPoints || (c as any).isSprite || (c as any).isInstancedMesh) hidden.push(c);
  });
  for (const h of hidden) h.parent?.remove(h);
  root.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((mm) => {
      const std = mm as THREE.MeshStandardMaterial;
      const n = new THREE.MeshStandardMaterial({ color: std.color ?? new THREE.Color('#999'), roughness: std.roughness ?? 0.8, metalness: std.metalness ?? 0, transparent: std.transparent, opacity: std.opacity, alphaTest: std.alphaTest, side: std.side });
      n.map = usdzSafe(std.map ?? null);
      return n;
    });
    m.material = Array.isArray(m.material) ? mats : mats[0];
  });
  const data: ArrayBuffer = anyEx.parseAsync ? await anyEx.parseAsync(root) : await anyEx.parse(root);
  downloadBlob(new Blob([data], { type: 'model/vnd.usdz+zip' }), `${safeName(store.get().project.name)}.usdz`);
}

export async function xrSupported(mode: 'immersive-vr' | 'immersive-ar'): Promise<boolean> {
  const xr = (navigator as any).xr;
  if (!xr) return false;
  try {
    return await xr.isSessionSupported(mode);
  } catch {
    return false;
  }
}

/** Start a WebXR session showing the design at full scale. */
export async function startXR(mode: 'immersive-vr' | 'immersive-ar') {
  const vp = viewport;
  if (!vp) return;
  const xr = (navigator as any).xr;
  const session = await xr.requestSession(mode, { optionalFeatures: ['local-floor', 'bounded-floor'] });
  const r = vp.renderer;
  r.xr.enabled = true;
  r.xr.setReferenceSpaceType('local-floor');
  await r.xr.setSession(session);
  const s = store.get().project.site;
  const root = vp.sync.root;
  const prev = root.position.clone();
  // put the user near the middle of the yard (VR) or the site 2 m in front (AR)
  const c = new THREE.Vector3(s.x + s.width / 2, store.site().terrain.heightAt(s.x + s.width / 2, s.y + s.depth / 2), -(s.y + s.depth / 2));
  root.position.set(-c.x, -c.y, -c.z + (mode === 'immersive-ar' ? -2 : 0));
  if (mode === 'immersive-ar') vp.scene.background = null;
  r.setAnimationLoop(() => r.render(vp.scene, vp.camera));
  session.addEventListener('end', () => {
    r.setAnimationLoop(null);
    r.xr.enabled = false;
    root.position.copy(prev);
    vp.resize();
  });
}
