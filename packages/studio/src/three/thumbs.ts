// Offscreen thumbnail renderer for the library (3/4 view) and plan icons (top view).
import * as THREE from 'three';
import { getItemDef } from '../items/catalog';
import { buildItem } from '../items/builders';
import { getPlantDef } from '../plants/catalog';
import { buildPlant } from '../plants/models';

type Kind = 'item' | 'plant';
type ViewKind = 'persp' | 'top';

interface Job {
  key: string;
  kind: Kind;
  id: string;
  view: ViewKind;
  colors?: Record<string, string>;
  size: number;
}

// A timer (not requestAnimationFrame) so thumbnails keep rendering in background or hidden tabs,
// for example while Claude drives the app.
const nextTick = (fn: () => void) => setTimeout(fn, 4);

class Thumbnailer {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private cache = new Map<string, HTMLCanvasElement | 'pending'>();
  private queue: Job[] = [];
  private running = false;
  private listeners = new Set<() => void>();
  private failed = false;

  /** Resolves when no thumbnails are queued (or after maxMs). */
  idle(maxMs = 3000): Promise<void> {
    const start = performance.now();
    return new Promise((res) => {
      const check = () => (this.queue.length === 0 && !this.running) || performance.now() - start > maxMs ? res() : setTimeout(check, 60);
      check();
    });
  }

  onReady(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private init(): boolean {
    if (this.renderer) return true;
    if (this.failed) return false;
    try {
      const canvas = document.createElement('canvas');
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      this.renderer.setPixelRatio(1);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.05;
      const hemi = new THREE.HemisphereLight('#ffffff', '#8a8f7a', 1.6);
      const dir = new THREE.DirectionalLight('#ffffff', 2.2);
      dir.position.set(3, 6, 4);
      this.scene.add(hemi, dir);
      return true;
    } catch (e) {
      this.failed = true;
      return false;
    }
  }

  /** Returns a cached canvas or null (and schedules rendering). */
  get(kind: Kind, id: string, view: ViewKind, size = 128, colors?: Record<string, string>): HTMLCanvasElement | null {
    const key = `${kind}|${id}|${view}|${size}|${colors ? JSON.stringify(colors) : ''}`;
    const c = this.cache.get(key);
    if (c && c !== 'pending') return c;
    if (!c) {
      this.cache.set(key, 'pending');
      this.queue.push({ key, kind, id, view, colors, size });
      this.pump();
    }
    return null;
  }

  private pump() {
    if (this.running) return;
    this.running = true;
    const step = () => {
      const start = performance.now();
      let did = false;
      while (this.queue.length && performance.now() - start < 30) {
        const job = this.queue.shift()!;
        const canvas = this.render(job);
        if (canvas) this.cache.set(job.key, canvas);
        else this.cache.delete(job.key);
        did = true;
      }
      if (did) for (const l of this.listeners) l();
      if (this.queue.length) nextTick(step);
      else this.running = false;
    };
    nextTick(step);
  }

  private render(job: Job): HTMLCanvasElement | null {
    if (!this.init() || !this.renderer) return null;
    let obj: THREE.Object3D | null = null;
    try {
      if (job.kind === 'item') {
        const def = getItemDef(job.id);
        if (!def) return null;
        const colors: Record<string, string> = {};
        for (const s of def.colorSlots ?? []) colors[s.key] = job.colors?.[s.key] ?? s.default;
        obj = buildItem(def, colors);
      } else {
        const def = getPlantDef(job.id);
        if (!def) return null;
        obj = buildPlant(def, { seed: 13, season: 'summer', quality: 'low' });
      }
    } catch (e) {
      return null;
    }
    if (!obj) return null;
    this.scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const r = this.renderer;
    const px = job.size;
    r.setSize(px, px, false);
    let cam: THREE.Camera;
    if (job.view === 'top') {
      const half = Math.max(size.x, size.z) / 2;
      const o = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, 100);
      o.position.set(center.x, box.max.y + 5, center.z);
      o.up.set(0, 0, -1);
      o.lookAt(center.x, 0, center.z);
      cam = o;
    } else {
      const maxDim = Math.max(size.x, size.y, size.z);
      const p = new THREE.PerspectiveCamera(30, 1, 0.01, 200);
      const dist = (maxDim * 1.15) / Math.tan((30 * Math.PI) / 360) / 1.6;
      p.position.set(center.x + dist * 0.62, center.y + dist * 0.5, center.z + dist * 0.75);
      p.lookAt(center);
      cam = p;
    }
    r.setClearColor(0x000000, 0);
    r.render(this.scene, cam);
    this.scene.remove(obj);
    const out = document.createElement('canvas');
    out.width = out.height = px;
    out.getContext('2d')!.drawImage(r.domElement, 0, 0);
    // Builders may share cached geometry with the main scene, so nothing is disposed here.
    return out;
  }
}

export const thumbs = new Thumbnailer();
