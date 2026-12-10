// Material manager: turns MatRefs into cached three.js materials. Procedural textures are generated
// lazily in idle time so the UI never blocks; materials start with their average color.
import * as THREE from 'three';
import type { CustomMaterial, MatRef } from '../model/types';
import { getMaterialDef } from '../materials/catalog';
import { generateMaterialTextures } from '../materials/textures';

export interface TexSet {
  map: THREE.Texture;
  normal?: THREE.Texture;
  rough?: THREE.Texture;
}

type Job = () => void;

class MaterialManager {
  private cache = new Map<string, THREE.MeshStandardMaterial>();
  private texCache = new Map<string, TexSet | 'pending'>();
  private waiting = new Map<string, THREE.MeshStandardMaterial[]>();
  private custom = new Map<string, CustomMaterial>();
  private queue: Job[] = [];
  private scheduled = false;
  texSize = 512;
  anisotropy = 4;
  onTextureReady: (() => void) | null = null;
  private canvasCache = new Map<string, HTMLCanvasElement>();

  /** Resolves once queued texture generation has finished (or after maxMs). */
  idle(maxMs = 4000): Promise<void> {
    const start = performance.now();
    return new Promise((res) => {
      const check = () => {
        const pending = this.queue.length > 0 || [...this.texCache.values()].some((v) => v === 'pending');
        if (!pending || performance.now() - start > maxMs) res();
        else setTimeout(check, 50);
      };
      check();
    });
  }

  setCustomMaterials(list: CustomMaterial[]) {
    for (const c of list) {
      const prev = this.custom.get(c.id);
      if (prev && prev.image !== c.image) {
        this.texCache.delete(c.id);
        for (const [k, m] of this.cache) if (k.startsWith(c.id + '|')) this.cache.delete(k), m.dispose();
      }
      this.custom.set(c.id, c);
    }
  }

  /** Real-world tile size of a material in meters. */
  sizeOf(id: string): number {
    const c = this.custom.get(id);
    if (c) return c.size;
    return getMaterialDef(id)?.size ?? 1;
  }

  colorOf(id: string): string {
    const c = this.custom.get(id);
    if (c) return c.color;
    return getMaterialDef(id)?.color ?? '#9a9a9a';
  }

  /** Material for a MatRef. Geometry UVs must already be in "texture tiles" (see uvScale). */
  get(ref: MatRef | undefined, opts: { side?: THREE.Side; transparent?: boolean } = {}): THREE.MeshStandardMaterial {
    const id = ref?.id ?? 'concrete-smooth';
    const key = `${id}|${ref?.tint ?? ''}|${opts.side ?? 0}`;
    let mat = this.cache.get(key);
    if (mat) return mat;
    const def = getMaterialDef(id);
    const cm = this.custom.get(id);
    const envBoost =
      def?.category === 'countertop' || def?.category === 'tile' || def?.category === 'metal' || def?.category === 'glass'
        ? 1.35
        : def?.category === 'wood-decking' || def?.category === 'composite-decking' || def?.category === 'pavers' || def?.category === 'natural-stone'
          ? 0.95
          : 0.78;
    mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cm ? '#ffffff' : (def?.color ?? '#9a9a9a')),
      roughness: cm ? cm.roughness : (def?.roughness ?? 0.85),
      metalness: def?.metalness ?? 0,
      envMapIntensity: envBoost,
      side: opts.side ?? THREE.FrontSide,
    });
    if (def?.transparent) {
      mat.transparent = true;
      mat.opacity = def.opacity ?? 0.35;
      mat.depthWrite = false;
    }
    mat.userData.matId = id;
    mat.userData.tint = ref?.tint;
    this.cache.set(key, mat);
    this.requestTextures(id, mat);
    return mat;
  }

  private requestTextures(id: string, mat: THREE.MeshStandardMaterial) {
    const t = this.texCache.get(id);
    if (t && t !== 'pending') {
      this.applyTex(mat, t, id);
      return;
    }
    const list = this.waiting.get(id) ?? [];
    list.push(mat);
    this.waiting.set(id, list);
    if (t === 'pending') return;
    this.texCache.set(id, 'pending');
    this.enqueue(() => this.generate(id));
  }

  private enqueue(job: Job) {
    this.queue.push(job);
    if (!this.scheduled) {
      this.scheduled = true;
      const run = () => {
        const start = performance.now();
        while (this.queue.length && performance.now() - start < 24) {
          const j = this.queue.shift()!;
          try {
            j();
          } catch (e) {
            console.warn('material job failed', e);
          }
        }
        if (this.queue.length) setTimeout(run, 0);
        else {
          this.scheduled = false;
          this.onTextureReady?.();
        }
      };
      setTimeout(run, 0);
    }
  }

  private makeTex(c: HTMLCanvasElement | HTMLImageElement, srgb: boolean): THREE.Texture {
    const t = new THREE.Texture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = this.anisotropy;
    t.needsUpdate = true;
    return t;
  }

  private generate(id: string) {
    const cm = this.custom.get(id);
    if (cm) {
      const img = new Image();
      img.onload = () => {
        const set: TexSet = { map: this.makeTex(img, true) };
        this.texCache.set(id, set);
        this.flush(id, set);
        this.onTextureReady?.();
      };
      img.src = cm.image;
      return;
    }
    const tx = generateMaterialTextures(id, this.texSize);
    this.canvasCache.set(id, tx.map);
    const set: TexSet = {
      map: this.makeTex(tx.map, true),
      normal: tx.normal ? this.makeTex(tx.normal, false) : undefined,
      rough: tx.rough ? this.makeTex(tx.rough, false) : undefined,
    };
    this.texCache.set(id, set);
    this.flush(id, set);
  }

  private flush(id: string, set: TexSet) {
    const list = this.waiting.get(id) ?? [];
    this.waiting.delete(id);
    for (const m of list) this.applyTex(m, set, id);
  }

  private applyTex(mat: THREE.MeshStandardMaterial, set: TexSet, id: string) {
    const def = getMaterialDef(id);
    mat.map = set.map;
    mat.color.set(mat.userData.tint ?? '#ffffff');
    if (set.normal) {
      mat.normalMap = set.normal;
      const reliefBoost =
        def?.category === 'pavers' ||
        def?.category === 'brick' ||
        def?.category === 'wall-stone' ||
        def?.category === 'natural-stone' ||
        def?.category === 'wood-decking' ||
        def?.category === 'roofing' ||
        def?.category === 'siding'
          ? 1.18
          : 1.0;
      const ns = (def?.normalScale ?? 1) * reliefBoost;
      mat.normalScale.set(ns, ns);
    }
    if (set.rough) mat.roughnessMap = set.rough;
    mat.needsUpdate = true;
  }

  /** Synchronous texture canvas for 2D pattern fills (generated at a small size on demand). */
  canvasFor(id: string, size = 256): HTMLCanvasElement | null {
    const key = id + '@' + size;
    let c = this.canvasCache.get(key);
    if (c) return c;
    const cm = this.custom.get(id);
    if (cm) return null;
    try {
      const made = generateMaterialTextures(id, size).map;
      this.canvasCache.set(key, made);
      return made;
    } catch {
      return null;
    }
  }

  /** Texture set (sync generation if needed) for special shaders such as terrain splatting. */
  texturesNow(id: string): TexSet | null {
    const t = this.texCache.get(id);
    if (t && t !== 'pending') return t;
    if (this.custom.has(id)) return null;
    try {
      const tx = generateMaterialTextures(id, this.texSize);
      const set: TexSet = {
        map: this.makeTex(tx.map, true),
        normal: tx.normal ? this.makeTex(tx.normal, false) : undefined,
        rough: tx.rough ? this.makeTex(tx.rough, false) : undefined,
      };
      this.texCache.set(id, set);
      this.flush(id, set);
      return set;
    } catch {
      return null;
    }
  }

  setQuality(size: number, anisotropy: number) {
    if (size === this.texSize && anisotropy === this.anisotropy) return;
    this.texSize = size;
    this.anisotropy = anisotropy;
    // regenerate lazily
    for (const [id, set] of this.texCache) {
      if (set === 'pending') continue;
      this.texCache.delete(id);
    }
    for (const [, mat] of this.cache) {
      const id = mat.userData.matId as string;
      this.requestTextures(id, mat);
    }
  }
}

export const materials = new MaterialManager();

/** UV mapper for a MatRef: maps plan meters to texture tile coordinates with rotation/scale. */
export function uvMapper(ref: MatRef | undefined): (x: number, y: number) => [number, number] {
  const id = ref?.id ?? 'concrete-smooth';
  const size = materials.sizeOf(id) * (ref?.scale ?? 1);
  const rot = ((ref?.rot ?? 0) * Math.PI) / 180;
  const c = Math.cos(rot),
    s = Math.sin(rot);
  return (x: number, y: number) => [(x * c - y * s) / size, (x * s + y * c) / size];
}

/** Scale factor for side faces (u along edge in meters, v height in meters). */
export function uvScale(ref: MatRef | undefined): number {
  const id = ref?.id ?? 'concrete-smooth';
  return 1 / (materials.sizeOf(id) * (ref?.scale ?? 1));
}

// Shared simple materials
const simpleCache = new Map<string, THREE.MeshStandardMaterial>();
export function colorMat(color: string, roughness = 0.7, metalness = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}|${metalness}|${JSON.stringify(extra)}`;
  let m = simpleCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    simpleCache.set(key, m);
  }
  return m;
}
