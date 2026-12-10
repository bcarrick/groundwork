// Small builders: property lines, terrain lines, labels, 3D measurements, 3D images, string lights.
import * as THREE from 'three';
import type { Image3DObj, LabelObj, MeasureObj, PropertyLineObj, StringLightsObj, TerrainLineObj } from '../../model/types';
import type { SiteModel } from '../../model/site';
import { tessellate } from '../../geom/path';
import { colorMat } from '../materials';
import { fmtLen } from '../../lib/units';

function drape(site: SiteModel, pts: { x: number; y: number }[], lift = 0.04, step = 0.5): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i],
      b = pts[i + 1];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n,
        y = a.y + ((b.y - a.y) * k) / n;
      out.push(new THREE.Vector3(x, site.surfaceAt(x, y).h + lift, -y));
    }
  }
  const l = pts[pts.length - 1];
  if (l) out.push(new THREE.Vector3(l.x, site.surfaceAt(l.x, l.y).h + lift, -l.y));
  return out;
}

function ribbon(points: THREE.Vector3[], width: number, mat: THREE.Material): THREE.Mesh {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const a = points[Math.max(0, i - 1)],
      b = points[Math.min(points.length - 1, i + 1)];
    const dx = b.x - a.x,
      dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * width * 0.5,
      nz = (dx / l) * width * 0.5;
    pos.push(p.x - nx, p.y, p.z - nz, p.x + nx, p.y, p.z + nz);
    if (i > 0) {
      const k = i * 2;
      idx.push(k - 2, k - 1, k + 1, k - 2, k + 1, k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = 2;
  return m;
}

export function buildPropertyLine(o: PropertyLineObj, site: SiteModel): THREE.Group {
  const g = new THREE.Group();
  const pts = tessellate(o.points, o.closed);
  if (pts.length < 2) return g;
  const ring = o.closed ? [...pts, pts[0]] : pts;
  const mat = colorMat('#d9480f', 0.6, 0, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  g.add(ribbon(drape(site, ring, 0.03), 0.08, mat));
  const stake = colorMat('#f08c00', 0.5);
  for (const p of o.points) {
    const h = site.terrain.heightAt(p.x, p.y);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.05), stake);
    m.position.set(p.x, h + 0.25, -p.y);
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

export function buildTerrainLine(o: TerrainLineObj, site: SiteModel): THREE.Group {
  const g = new THREE.Group();
  const pts = tessellate(o.points, o.closed);
  if (pts.length < 2) return g;
  const ring = o.closed ? [...pts, pts[0]] : pts;
  const mat = colorMat('#8a5a2b', 0.8, 0, { side: THREE.DoubleSide, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -2 });
  g.add(ribbon(drape(site, ring, 0.05), 0.07, mat));
  g.userData.editorOnly = true;
  return g;
}

export function textSprite(text: string, opts: { color?: string; bg?: string; size?: number; font?: string } = {}): THREE.Sprite {
  const fontPx = 64;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = `600 ${fontPx}px ${opts.font ?? 'Inter, system-ui, sans-serif'}`;
  ctx.font = font;
  const lines = text.split('\n');
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 40;
  const h = lines.length * fontPx * 1.2 + 24;
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  ctx.font = font;
  if (opts.bg) {
    ctx.fillStyle = opts.bg;
    const r = 18;
    ctx.beginPath();
    ctx.roundRect(0, 0, c.width, c.height, r);
    ctx.fill();
  }
  ctx.fillStyle = opts.color ?? '#111';
  ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, 20, 12 + i * fontPx * 1.2));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const s = new THREE.Sprite(mat);
  const worldH = opts.size ?? 0.3;
  s.scale.set((worldH * c.width) / c.height, worldH, 1);
  s.renderOrder = 10;
  return s;
}

export function buildLabel(o: LabelObj, site: SiteModel): THREE.Group {
  const g = new THREE.Group();
  if (!o.show3d) return g;
  const s = textSprite(o.text, { color: o.color, bg: 'rgba(255,255,255,0.85)', size: o.size * 1.4 });
  s.position.set(o.x, site.surfaceAt(o.x, o.y).h + 1.2, -o.y);
  g.add(s);
  return g;
}

export function buildMeasure(o: MeasureObj): THREE.Group {
  const g = new THREE.Group();
  if (!o.show3d) return g;
  const a = new THREE.Vector3(o.a.x, o.a.z, -o.a.y),
    b = new THREE.Vector3(o.b.x, o.b.z, -o.b.y);
  const mat = new THREE.LineBasicMaterial({ color: '#e8590c', depthTest: false });
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), mat);
  line.renderOrder = 9;
  g.add(line);
  // vertical / horizontal legs
  const c = new THREE.Vector3(b.x, a.y, b.z);
  const legMat = new THREE.LineDashedMaterial({ color: '#1c7ed6', dashSize: 0.1, gapSize: 0.06, depthTest: false });
  const legs = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, c, b]), legMat);
  legs.computeLineDistances();
  legs.renderOrder = 9;
  g.add(legs);
  const dot = new THREE.MeshBasicMaterial({ color: '#e8590c', depthTest: false });
  for (const p of [a, b]) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), dot);
    s.position.copy(p);
    s.renderOrder = 9;
    g.add(s);
  }
  const d = a.distanceTo(b);
  const dv = Math.abs(b.y - a.y);
  const dh = Math.hypot(b.x - a.x, b.z - a.z);
  const label = textSprite(`${fmtLen(d)}\n↕ ${fmtLen(dv)}  ↔ ${fmtLen(dh)}`, { color: '#fff', bg: 'rgba(20,30,40,0.85)', size: 0.35 });
  label.position.copy(a.clone().add(b).multiplyScalar(0.5)).add(new THREE.Vector3(0, 0.3, 0));
  g.add(label);
  return g;
}

const imageTexCache = new Map<string, THREE.Texture>();
export function buildImage3D(o: Image3DObj, site: SiteModel): THREE.Group {
  const g = new THREE.Group();
  let tex = imageTexCache.get(o.image);
  if (!tex) {
    tex = new THREE.TextureLoader().load(o.image);
    tex.colorSpace = THREE.SRGBColorSpace;
    imageTexCache.set(o.image, tex);
  }
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true, alphaTest: 0.05 });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(o.width, o.height), mat);
  const base = site.surfaceAt(o.x, o.y).h + o.elevation;
  plane.position.set(o.x, base + o.height / 2, -o.y);
  plane.rotation.y = o.rotation;
  if (o.billboard) plane.userData.billboard = true;
  g.add(plane);
  return g;
}

export const bulbMaterial = new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: new THREE.Color('#000000'), roughness: 0.3 });
bulbMaterial.userData.bulb = true;

export function buildStringLights(o: StringLightsObj, site: SiteModel): THREE.Group {
  const g = new THREE.Group();
  const pts = o.points;
  if (pts.length < 2) return g;
  const wire: THREE.Vector3[] = [];
  const bulbs: THREE.Vector3[] = [];
  const pole = colorMat('#3a3a3a', 0.6, 0.3);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const ground = site.surfaceAt(p.x, p.y).h;
    const h = ground + (o.heights[i] ?? 2.4);
    // poles where the attach point is free-standing (more than 1 m above anything)
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, h - ground, 8), pole);
    m.position.set(p.x, (h + ground) / 2, -p.y);
    m.castShadow = true;
    m.userData.pole = true;
    g.add(m);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i],
      b = pts[i + 1];
    const ha = site.surfaceAt(a.x, a.y).h + (o.heights[i] ?? 2.4);
    const hb = site.surfaceAt(b.x, b.y).h + (o.heights[i + 1] ?? 2.4);
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(4, Math.ceil(L / 0.25));
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const sag = 4 * o.sag * f * (1 - f);
      wire.push(new THREE.Vector3(a.x + (b.x - a.x) * f, ha + (hb - ha) * f - sag, -(a.y + (b.y - a.y) * f)));
    }
    const nb = Math.max(1, Math.floor(L / o.spacing));
    for (let k = 0; k <= nb; k++) {
      const f = (k + 0.5) / (nb + 1);
      const sag = 4 * o.sag * f * (1 - f);
      bulbs.push(new THREE.Vector3(a.x + (b.x - a.x) * f, ha + (hb - ha) * f - sag - 0.08, -(a.y + (b.y - a.y) * f)));
    }
  }
  const wireMat = new THREE.LineBasicMaterial({ color: '#222' });
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(wire), wireMat));
  const r = o.bulb === 'fairy' ? 0.02 : o.bulb === 'edison' ? 0.035 : 0.045;
  const bulbGeo = o.bulb === 'edison' ? new THREE.CapsuleGeometry(r * 0.7, r * 1.2, 4, 8) : new THREE.SphereGeometry(r, 10, 8);
  const mat = bulbMaterial.clone();
  mat.color.set(o.color);
  mat.userData.bulb = true;
  mat.userData.bulbColor = o.color;
  const inst = new THREE.InstancedMesh(bulbGeo, mat, bulbs.length);
  const m4 = new THREE.Matrix4();
  bulbs.forEach((p, i) => {
    m4.makeTranslation(p.x, p.y, p.z);
    inst.setMatrixAt(i, m4);
  });
  inst.userData.bulbs = bulbs;
  inst.userData.bulbColor = o.color;
  g.add(inst);
  g.userData.stringLights = { bulbs, color: o.color };
  return g;
}
