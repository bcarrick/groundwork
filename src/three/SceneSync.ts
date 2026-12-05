// Reconciles the project document with the three.js scene graph.
import * as THREE from 'three';
import type { AnyObject, ItemObj, PlantObj, Project, StageId } from '../model/types';
import type { SiteModel } from '../model/site';
import type { TerrainField } from '../terrain/terrain';
import { TerrainMesh } from './builders/terrainMesh';
import { GrassField } from './builders/grassField';
import { buildHardscape, buildPlanter, buildCustom, buildKitchen } from './builders/slabs';
import { buildWall } from './builders/wall';
import { buildDeck } from './builders/deck';
import { buildHouse, windowGlass } from './builders/house';
import { buildPergola, buildStairs } from './builders/structures';
import { buildPropertyLine, buildTerrainLine, buildLabel, buildMeasure, buildImage3D, buildStringLights } from './builders/misc';
import { disposeObject } from './builders/geo';
import { createFire, updateFire } from './effects';
import { getPlantDef } from '../plants/catalog';
import { buildPlant } from '../plants/models';
import { getItemDef } from '../items/catalog';
import { buildItem } from '../items/builders';
import { materials } from './materials';

interface NodeRec {
  obj: AnyObject;
  node: THREE.Object3D;
  terrain: TerrainField | null;
  key: string;
}

export interface LightSource {
  id: string;
  kind: 'point' | 'spot';
  pos: THREE.Vector3;
  target?: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  distance: number;
  angle: number;
  penumbra: number;
  flicker: boolean;
  /** ground decal radius (0 = none) */
  pool: number;
  poolPos?: THREE.Vector3;
  upCone?: boolean;
}

const TERRAIN_DEPENDENT = new Set(['house', 'wall', 'hardscape', 'deck', 'planter', 'custom', 'pergola', 'stairs', 'kitchen', 'propertyLine', 'terrainLine', 'label', 'image3d', 'stringLights']);

let poolTex: THREE.Texture | null = null;
function poolTexture(): THREE.Texture {
  if (poolTex) return poolTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  poolTex = new THREE.CanvasTexture(c);
  return poolTex;
}

export class SceneSync {
  readonly root = new THREE.Group();
  readonly terrainMesh = new TerrainMesh();
  readonly grassField = new GrassField();
  readonly nodes = new Map<string, NodeRec>();
  private plantTemplates = new Map<string, THREE.Group>();
  private itemTemplates = new Map<string, THREE.Group>();
  private fires: THREE.Group[] = [];
  private fireLayer = new THREE.Group();
  private decalLayer = new THREE.Group();
  lights: LightSource[] = [];
  private glowMats = new Set<THREE.MeshStandardMaterial>();
  private lastSeason = '';
  private lastQuality = '';
  private lastGrowthYears = 0;
  night = 0;
  private lightsOn = false;
  private firesOn = true;
  version = 0;

  constructor() {
    this.root.name = 'design';
    this.root.add(this.terrainMesh.mesh, this.grassField.group);
    this.root.add(this.fireLayer, this.decalLayer);
  }

  sync(project: Project, site: SiteModel, opts: { stage: StageId; season: string; presentation: boolean; hiddenTypes: string[]; quality: string }) {
    materials.setCustomMaterials(project.customMaterials);
    try {
      this.terrainMesh.update(site.terrain, project);
    } catch (e) {
      console.warn('terrainMesh update failed', e);
    }
    try {
      this.grassField.update(project, site, opts.quality);
    } catch (e) {
      console.warn('grassField update failed', e);
    }
    if (opts.season !== this.lastSeason || opts.quality !== this.lastQuality) {
      this.lastSeason = opts.season;
      this.lastQuality = opts.quality;
      this.plantTemplates.clear();
      for (const [id, rec] of this.nodes) if (rec.obj.type === 'plant') this.remove(id);
    }
    const growthYears = project.env.plantGrowthYears ?? 0;
    const growthChanged = growthYears !== this.lastGrowthYears;
    this.lastGrowthYears = growthYears;
    const seen = new Set<string>();
    for (const o of project.objects) {
      seen.add(o.id);
      const rec = this.nodes.get(o.id);
      const terrainDep = TERRAIN_DEPENDENT.has(o.type);
      const needs = !rec || rec.obj !== o || (terrainDep && rec.terrain !== site.terrain);
      if (needs) {
        if (rec && (o.type === 'plant' || o.type === 'item') && rec.obj.type === o.type && this.sameTemplate(rec.obj, o)) {
          rec.obj = o;
          this.place(rec.node, o, site, growthYears);
          rec.terrain = site.terrain;
          continue;
        }
        if (rec) this.remove(o.id);
        let node: THREE.Object3D | null = null;
        try {
          node = this.build(o, site, opts.season, growthYears);
        } catch (e) {
          console.warn('build failed for', o.type, o.id, e);
        }
        if (!node) continue;
        node.userData.objId = o.id;
        node.traverse((c) => {
          c.userData.objId = o.id;
        });
        this.root.add(node);
        this.nodes.set(o.id, { obj: o, node, terrain: site.terrain, key: '' });
      } else if (rec && (o.type === 'plant' || o.type === 'item')) {
        // keep elevation and plant growth preview in sync
        if (growthChanged || o.type === 'plant' || o.type === 'item') {
          this.place(rec.node, o, site, growthYears);
        }
      }
    }
    for (const id of [...this.nodes.keys()]) if (!seen.has(id)) this.remove(id);
    // visibility
    const hidden = new Set(opts.hiddenTypes);
    for (const [, rec] of this.nodes) {
      const o = rec.obj;
      let vis = !o.hidden && !hidden.has(o.type);
      if ((o.type === 'terrainLine' || o.type === 'terrainPoint') && (opts.stage !== 'terrain' || opts.presentation)) vis = false;
      if (o.type === 'propertyLine' && opts.presentation) vis = false;
      rec.node.visible = vis;
    }
    this.collectLights(project, site);
    this.version++;
  }

  private sameTemplate(a: AnyObject, b: AnyObject): boolean {
    if (a.type === 'plant' && b.type === 'plant') return a.species === b.species && a.seed === b.seed && a.tint === b.tint;
    if (a.type === 'item' && b.type === 'item') return a.item === b.item && JSON.stringify(a.colors) === JSON.stringify(b.colors) && JSON.stringify(a.light) === JSON.stringify(b.light);
    return false;
  }

  private remove(id: string) {
    const rec = this.nodes.get(id);
    if (!rec) return;
    this.root.remove(rec.node);
    if (rec.obj.type !== 'plant' && rec.obj.type !== 'item') disposeObject(rec.node);
    this.nodes.delete(id);
  }

  private place(node: THREE.Object3D, o: PlantObj | ItemObj, site: SiteModel, growthYears = 0) {
    let z: number;
    if (o.type === 'item') {
      const def = getItemDef(o.item);
      z = o.autoElevate ? site.surfaceAt(o.x, o.y, o.id, !!def?.small || def?.category === 'kitchen').h + o.elevation : o.elevation;
      node.position.set(o.x, z, -o.y);
      node.rotation.set(0, o.rotation, 0);
      node.scale.setScalar(o.scale);
      return;
    }
    z = site.surfaceAt(o.x, o.y, o.id, false).h + o.elevation;
    node.position.set(o.x, z, -o.y);
    node.rotation.set(0, o.rotation, 0);
    // Growth preview: 0 = nominal scale; >0 smoothly scales newly planted stock toward mature canopy
    const growthFactor = growthYears > 0 && !o.estimatedExisting ? 0.45 + 0.55 * (1 - Math.exp(-growthYears / 6)) : 1;
    const sy = o.scale * growthFactor;
    const crown = o.crownScale ?? 1;
    node.scale.set(sy * crown, sy, sy * crown);
  }

  private build(o: AnyObject, site: SiteModel, season: string, growthYears = 0): THREE.Object3D | null {
    switch (o.type) {
      case 'house':
        return buildHouse(o, site);
      case 'wall':
        return buildWall(o, site);
      case 'hardscape':
        return buildHardscape(o, site);
      case 'deck':
        return buildDeck(o, site);
      case 'planter':
        return buildPlanter(o, site);
      case 'custom':
        return buildCustom(o, site);
      case 'pergola':
        return buildPergola(o, site);
      case 'stairs':
        return buildStairs(o, site);
      case 'kitchen':
        return buildKitchen(o, site);
      case 'propertyLine':
        return buildPropertyLine(o, site);
      case 'terrainLine':
        return buildTerrainLine(o, site);
      case 'terrainPoint': {
        const g = new THREE.Group();
        const m = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.4, 12), new THREE.MeshBasicMaterial({ color: '#8a5a2b' }));
        m.rotation.x = Math.PI;
        m.position.set(o.x, site.terrain.heightAt(o.x, o.y) + 0.25, -o.y);
        g.add(m);
        return g;
      }
      case 'label':
        return buildLabel(o, site);
      case 'measure':
        return buildMeasure(o);
      case 'image3d':
        return buildImage3D(o, site);
      case 'stringLights':
        return buildStringLights(o, site);
      case 'plant': {
        const node = this.plantNode(o, season);
        this.place(node, o, site, growthYears);
        return node;
      }
      case 'item': {
        const node = this.itemNode(o);
        this.place(node, o, site, growthYears);
        return node;
      }
      default:
        return null;
    }
  }

  plantNode(o: PlantObj, season: string): THREE.Object3D {
    const def = getPlantDef(o.species);
    const variant = Math.abs(o.seed) % 4;
    const key = `${o.species}|${variant}|${season}|${o.tint ?? ''}`;
    let t = this.plantTemplates.get(key);
    if (!t) {
      if (def) {
        try {
          t = buildPlant(def, { seed: variant * 7919 + 13, season: season as any, quality: this.lastQuality === 'low' ? 'low' : 'high' });
        } catch (e) {
          console.warn('plant build failed', o.species, e);
        }
      }
      if (!t) t = placeholderPlant();
      if (o.tint) {
        t.traverse((c) => {
          const m = c as THREE.Mesh;
          if (m.isMesh && m.name === 'foliage') {
            m.material = (m.material as THREE.MeshStandardMaterial).clone();
            (m.material as THREE.MeshStandardMaterial).color.set(o.tint!);
          }
        });
      }
      this.plantTemplates.set(key, t);
    }
    const node = t.clone();
    node.userData.sharedGeometry = true;
    node.traverse((c) => (c.userData.sharedGeometry = true));
    return node;
  }

  itemNode(o: ItemObj): THREE.Object3D {
    const def = getItemDef(o.item);
    const key = `${o.item}|${JSON.stringify(o.colors)}`;
    let t = this.itemTemplates.get(key);
    if (!t) {
      if (def) {
        const colors: Record<string, string> = {};
        for (const s of def.colorSlots ?? []) colors[s.key] = o.colors[s.key] ?? s.default;
        try {
          t = buildItem(def, colors);
        } catch (e) {
          console.warn('item build failed', o.item, e);
        }
      }
      if (!t) t = placeholderBox();
      this.itemTemplates.set(key, t);
    }
    const node = t.clone();
    node.traverse((c) => {
      c.userData.sharedGeometry = true;
      const m = c as THREE.Mesh;
      if (m.isMesh && m.userData.glow) {
        m.material = (m.material as THREE.MeshStandardMaterial).clone();
        (m.material as THREE.MeshStandardMaterial).userData.glowColor = o.light?.color ?? def?.light?.color ?? '#ffd8a8';
        (m.material as THREE.MeshStandardMaterial).userData.itemLightOn = o.light?.on !== false;
      }
    });
    return node;
  }

  private collectLights(project: Project, site: SiteModel) {
    const lights: LightSource[] = [];
    const fireSpots: { pos: THREE.Vector3; r: number; h: number; id: string }[] = [];
    this.glowMats.clear();
    for (const [id, rec] of this.nodes) {
      if (!rec.node.visible) continue;
      const o = rec.obj;
      rec.node.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.isMesh && m.userData.glow) this.glowMats.add(m.material as THREE.MeshStandardMaterial);
        if (m.isMesh && (m.material as THREE.MeshStandardMaterial)?.userData?.bulb) this.glowMats.add(m.material as THREE.MeshStandardMaterial);
      });
      if (o.type === 'item') {
        const def = getItemDef(o.item);
        if (!def) continue;
        rec.node.updateMatrixWorld(true);
        if (def.light && o.light?.on !== false) {
          const L = def.light;
          const pos = new THREE.Vector3(...L.pos).applyMatrix4(rec.node.matrixWorld);
          const color = new THREE.Color(o.light?.color ?? L.color);
          const intensity = (o.light?.intensity ?? 1) * L.intensity;
          if (L.kind === 'glow') continue;
          let target: THREE.Vector3 | undefined;
          let pool = 0;
          let poolPos: THREE.Vector3 | undefined;
          let upCone = false;
          if (L.kind === 'spot') {
            const d = new THREE.Vector3(...(L.dir ?? [0, -1, 0])).normalize();
            const tilt = o.light?.tilt;
            if (tilt !== undefined && d.y > 0) {
              const tr = (tilt * Math.PI) / 180;
              d.set(0, Math.cos(tr), Math.sin(tr));
            }
            d.transformDirection(rec.node.matrixWorld);
            target = pos.clone().addScaledVector(d, 3);
            if (d.y < -0.3) {
              const g = site.surfaceAt(o.x, o.y).h;
              const drop = Math.max(0.2, pos.y - g);
              pool = Math.min(4, drop * Math.tan(L.angle ?? 0.8) * 1.2 + 0.4);
              poolPos = new THREE.Vector3(pos.x + d.x * drop, g + 0.03, pos.z + d.z * drop);
            } else if (d.y > 0.3) upCone = true;
          } else {
            const g = site.surfaceAt(o.x, o.y).h;
            pool = Math.min(5, Math.max(0.8, (pos.y - g) * 1.6 + 0.8));
            poolPos = new THREE.Vector3(pos.x, g + 0.03, pos.z);
          }
          lights.push({ id, kind: L.kind === 'spot' ? 'spot' : 'point', pos, target, color, intensity, distance: L.distance, angle: L.angle ?? 0.7, penumbra: L.penumbra ?? 0.6, flicker: false, pool, poolPos, upCone });
        }
        if (def.fire) {
          const pos = new THREE.Vector3(...def.fire.pos).applyMatrix4(rec.node.matrixWorld);
          fireSpots.push({ pos, r: def.fire.radius * o.scale, h: def.fire.height * o.scale, id });
        }
      } else if (o.type === 'custom' && o.fire) {
        rec.node.updateMatrixWorld(true);
        let fpos: THREE.Vector3 | null = null;
        rec.node.traverse((c) => {
          if (c.userData.fire && !fpos) fpos = new THREE.Vector3(...(c.userData.fire.pos as [number, number, number])).applyMatrix4(c.matrixWorld);
        });
        if (fpos) fireSpots.push({ pos: fpos, r: 0.35, h: 0.5, id });
      } else if (o.type === 'stringLights') {
        const sl = rec.node.userData.stringLights as { bulbs: THREE.Vector3[]; color: string } | undefined;
        if (sl) {
          const stepN = Math.max(1, Math.floor(sl.bulbs.length / 6));
          for (let i = 0; i < sl.bulbs.length; i += stepN) {
            const p = sl.bulbs[i];
            lights.push({ id: id + ':' + i, kind: 'point', pos: p.clone(), color: new THREE.Color(sl.color), intensity: 2.2, distance: 6, angle: 0, penumbra: 0, flicker: false, pool: 2.2, poolPos: new THREE.Vector3(p.x, site.surfaceAt(p.x, -p.z).h + 0.03, p.z) });
          }
        }
      } else if (o.type === 'wall' && o.pillars.enabled && o.pillars.cap === 'light') {
        rec.node.traverse((c) => {
          const m = c as THREE.Mesh;
          if (m.isMesh && m.userData.glow) {
            m.geometry.computeBoundingBox();
            const bb = m.geometry.boundingBox!;
            // single merged mesh: approximate one light per lamp is not available; add one at center
            const center = bb.getCenter(new THREE.Vector3());
            lights.push({ id: id + ':pl', kind: 'point', pos: center, color: new THREE.Color('#ffd8a8'), intensity: 4, distance: 8, angle: 0, penumbra: 0, flicker: false, pool: 0 });
          }
        });
      } else if (o.type === 'hardscape' && rec.node.userData.underwaterLights) {
        const uw = rec.node.userData.underwaterLights as { pos: THREE.Vector3; color: string }[];
        uw.slice(0, 4).forEach((l, idx) => {
          lights.push({
            id: `${id}:uw${idx}`,
            kind: 'point',
            pos: l.pos.clone(),
            color: new THREE.Color(l.color),
            intensity: 5.5,
            distance: 9,
            angle: 0,
            penumbra: 0,
            flicker: false,
            pool: 0,
          });
        });
      }
    }
    for (const f of fireSpots) {
      lights.push({ id: f.id + ':fire', kind: 'point', pos: f.pos.clone().add(new THREE.Vector3(0, f.h * 0.5, 0)), color: new THREE.Color('#ff8a3d'), intensity: 9 * Math.max(0.5, f.r * 2), distance: 9, angle: 0, penumbra: 0, flicker: true, pool: 0 });
    }
    this.lights = lights;
    // fires
    for (const f of this.fires) {
      this.fireLayer.remove(f);
      f.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    }
    this.fires = [];
    if (project.env.fireOn) {
      for (const f of fireSpots) {
        const fire = createFire(Math.max(0.12, f.r), Math.max(0.2, f.h));
        fire.position.copy(f.pos);
        this.fireLayer.add(fire);
        this.fires.push(fire);
      }
    }
    this.rebuildDecals();
    void windowGlass;
  }

  private rebuildDecals() {
    for (const c of [...this.decalLayer.children]) {
      this.decalLayer.remove(c);
      (c as THREE.Mesh).geometry?.dispose();
    }
    const tex = poolTexture();
    for (const l of this.lights) {
      if (l.pool > 0 && l.poolPos) {
        const mat = new THREE.MeshBasicMaterial({ map: tex, color: l.color, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
        const m = new THREE.Mesh(new THREE.CircleGeometry(l.pool, 24), mat);
        m.rotation.x = -Math.PI / 2;
        m.position.copy(l.poolPos);
        m.renderOrder = 3;
        m.userData.decalFor = l.id;
        m.userData.baseOpacity = Math.min(0.9, 0.25 + l.intensity / 40);
        this.decalLayer.add(m);
      }
      if (l.upCone && l.target) {
        const h = 3.2;
        const r = Math.tan(l.angle) * h;
        const geo = new THREE.ConeGeometry(r, h, 20, 1, true);
        geo.translate(0, -h / 2, 0);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({ color: l.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
        const m = new THREE.Mesh(geo, mat);
        m.position.copy(l.pos);
        m.lookAt(l.target);
        m.userData.baseOpacity = 0.03;
        this.decalLayer.add(m);
      }
    }
  }

  /** Per-frame update for night state, fires, and light pool assignment. */
  frame(t: number, night: number, lightsOn: boolean, interiorGlow: boolean) {
    this.night = night;
    this.lightsOn = lightsOn;
    for (const f of this.fires) updateFire(f, t);
    const on = lightsOn ? 1 : 0;
    for (const m of this.glowMats) {
      const isBulb = m.userData.bulb;
      const itemOn = m.userData.itemLightOn !== false;
      const c = new THREE.Color(isBulb ? (m.userData.bulbColor ?? m.color.getHexString()) : (m.userData.glowColor ?? '#ffd8a8'));
      m.emissive.copy(c);
      m.emissiveIntensity = on * (itemOn ? 1 : 0) * (isBulb ? 2.5 : 3.0) + (isBulb ? 0 : 0);
    }
    windowGlass.emissive.set('#ffcf8a');
    windowGlass.emissiveIntensity = interiorGlow ? night * 0.9 : 0;
    for (const c of this.decalLayer.children) {
      const m = c as THREE.Mesh;
      (m.material as THREE.MeshBasicMaterial).opacity = (m.userData.baseOpacity ?? 0.5) * on * Math.min(1, night * 1.2);
    }
  }

  objectNode(id: string): THREE.Object3D | null {
    return this.nodes.get(id)?.node ?? null;
  }
}

function placeholderPlant(): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.2, 6), new THREE.MeshStandardMaterial({ color: '#6b4f3a' }));
  trunk.position.y = 0.6;
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), new THREE.MeshStandardMaterial({ color: '#4c7a36', roughness: 0.9 }));
  crown.position.y = 1.7;
  trunk.castShadow = crown.castShadow = true;
  g.add(trunk, crown);
  return g;
}

function placeholderBox(): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: '#888' }));
  m.position.y = 0.3;
  m.castShadow = true;
  g.add(m);
  return g;
}
