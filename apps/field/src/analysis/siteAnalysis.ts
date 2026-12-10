// Real-time Site Analysis:
// 1) Sun-Hours Shade Map (ray-cast against houses, fences, pergolas & mature trees) + Plant Sunlight Validator
// 2) Stormwater Drainage Flow Arrows, Ponding Low-Spot Detector & House Foundation Slope Warnings
import * as SunCalc from 'suncalc';
import type { HouseObj, Project, Vec2, PlantObj } from '../model/types';
import type { SiteModel } from '../model/site';
import { prepared } from '../model/site';
import { boundsOf, pointInPolygon, closestOnSegment, tessellate } from '../geom/path';
import { getPlantDef } from '../plants/catalog';
import { objectDisplayName } from '../app/hittest';

// =========================================================================
// 1. SUN-HOURS SHADE MAP & PLANT SUNLIGHT VALIDATOR
// =========================================================================

export type SunMapSeason = 'summer' | 'equinox' | 'winter';

export interface PlantSunConflict {
  id: string;
  label: string;
  x: number;
  y: number;
  actualHours: number;
  needed: string;
  reason: 'too-shady' | 'too-sunny';
}

export interface SunMapResult {
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
  hours: Float32Array;
  maxHours: number;
  canvas: HTMLCanvasElement;
  conflicts: PlantSunConflict[];
  season: SunMapSeason;
  hoursAt: (x: number, y: number) => number;
  categoryAt: (x: number, y: number) => 'full' | 'part' | 'shade';
}

interface ShadowPoly {
  outer: Vec2[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  topZ: number;
  opacity: number;
}

interface ShadowWall {
  pts: Vec2[];
  topZ: number;
}

interface ShadowTree {
  x: number;
  y: number;
  r: number;
  topZ: number;
  baseZ: number;
  opacity: number;
}

const SEASON_DATES: Record<SunMapSeason, string> = {
  summer: '2026-06-21',
  equinox: '2026-03-21',
  winter: '2026-12-21',
};

const sunCache = new WeakMap<Project, Map<string, SunMapResult>>();

function sunVecPlan(lat: number, lon: number, dateStr: string, hour: number, northDeg: number): { dx: number; dy: number; tanElev: number; elev: number } | null {
  const d = new Date(dateStr + 'T00:00:00');
  const h = Math.floor(hour);
  const mi = Math.round((hour - h) * 60);
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), h, mi) - (lon / 15) * 3600 * 1000);
  const pos = SunCalc.getPosition(utc, lat, lon);
  if (pos.altitude <= 0.08) return null; // below ~4.5 degrees
  const az = pos.azimuth + Math.PI + (northDeg * Math.PI) / 180;
  // Plan coordinates: +x = east, +y = north; azimuth clockwise from north
  return {
    dx: Math.sin(az),
    dy: Math.cos(az),
    tanElev: Math.tan(pos.altitude),
    elev: pos.altitude,
  };
}

export function computeSunMap(project: Project, site: SiteModel, season: SunMapSeason = 'summer'): SunMapResult {
  let byKey = sunCache.get(project);
  const cacheKey = `${season}|${project.site.north}|${project.site.lat}|${project.site.lon}|${project.env.plantGrowthYears ?? 0}`;
  const cached = byKey?.get(cacheKey);
  if (cached) return cached;

  const s = project.site;
  const lat = s.lat ?? 38;
  const lon = s.lon ?? -96;
  const dateStr = SEASON_DATES[season];

  // Extract 3D shadow-casting obstacles
  const polys: ShadowPoly[] = [];
  const walls: ShadowWall[] = [];
  const trees: ShadowTree[] = [];

  for (const o of project.objects) {
    if (o.hidden) continue;
    if (o.type === 'house') {
      const pr = prepared(o);
      if (pr.outer.length < 3) continue;
      const b = boundsOf(pr.outer);
      const base = site.houseGround(o) + o.floorHeight;
      const span = Math.min(b.maxX - b.minX, b.maxY - b.minY);
      const roofH = o.roof.style === 'flat' || o.roof.style === 'none' ? 0.25 : (span / 2) * o.roof.pitch * 0.72;
      polys.push({ outer: pr.outer, minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY, topZ: base + o.wallHeight + roofH, opacity: 1.0 });
    } else if (o.type === 'pergola') {
      const pr = prepared(o);
      if (pr.outer.length < 3) continue;
      const b = boundsOf(pr.outer);
      const topZ = site.pergolaBase(o) + o.height + 0.25;
      const op = o.cover.kind === 'solid' ? 1.0 : o.cover.kind === 'shade-cloth' ? 0.75 : o.cover.kind === 'louvers' ? 0.65 : 0.45;
      polys.push({ outer: pr.outer, minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY, topZ, opacity: op });
    } else if (o.type === 'wall' && o.height >= 0.9) {
      const pts = tessellate(o.points, o.closed);
      if (pts.length >= 2) {
        const z0 = site.terrain.heightAt(pts[0].x, pts[0].y);
        walls.push({ pts, topZ: z0 + o.height });
      }
    } else if (o.type === 'plant') {
      const def = getPlantDef(o.species);
      if (!def || def.height * o.scale < 2.1) continue;
      const h = def.height * o.scale;
      const r = (def.spread * o.scale * (o.crownScale ?? 1)) / 2;
      const g = site.terrain.heightAt(o.x, o.y) + o.elevation;
      // Deciduous trees cast lighter filtered shade in winter
      const op = !def.evergreen && season === 'winter' ? 0.22 : 0.78;
      trees.push({ x: o.x, y: o.y, r, topZ: g + h, baseZ: g + h * 0.28, opacity: op });
    }
  }

  // Compute hourly solar vectors (6am to 8pm)
  const samples: { dx: number; dy: number; tanElev: number }[] = [];
  for (let hr = 6.5; hr <= 19.5; hr += 1.0) {
    const sv = sunVecPlan(lat, lon, dateStr, hr, s.north);
    if (sv) samples.push(sv);
  }
  const maxHours = Math.max(1, samples.length);

  const nx = 52;
  const ny = 52;
  const hours = new Float32Array(nx * ny);
  const stepX = s.width / (nx - 1);
  const stepY = s.depth / (ny - 1);
  const rayDists = [0.8, 2.2, 4.2, 7.0, 10.8, 15.5, 22.0];

  for (let j = 0; j < ny; j++) {
    const y = s.y + j * stepY;
    for (let i = 0; i < nx; i++) {
      const x = s.x + i * stepX;
      const z0 = site.terrain.heightAt(x, y) + 0.35; // sample at shrub/groundcover foliage height
      let lit = 0;

      for (let si = 0; si < samples.length; si++) {
        const sv = samples[si];
        let trans = 1.0;

        for (let ri = 0; ri < rayDists.length && trans > 0.08; ri++) {
          const dist = rayDists[ri];
          const rx = x + sv.dx * dist;
          const ry = y + sv.dy * dist;
          const rz = z0 + dist * sv.tanElev;

          // Check houses & pergolas
          for (let pi = 0; pi < polys.length; pi++) {
            const p = polys[pi];
            if (rz > p.topZ) continue;
            if (rx < p.minX || rx > p.maxX || ry < p.minY || ry > p.maxY) continue;
            if (pointInPolygon({ x: rx, y: ry }, p.outer)) {
              trans *= 1 - p.opacity;
              if (trans <= 0.08) break;
            }
          }
          if (trans <= 0.08) break;

          // Check tree canopies
          for (let ti = 0; ti < trees.length; ti++) {
            const tr = trees[ti];
            if (rz > tr.topZ || rz < tr.baseZ) continue;
            const ddx = rx - tr.x;
            const ddy = ry - tr.y;
            if (ddx * ddx + ddy * ddy <= tr.r * tr.r) {
              trans *= 1 - tr.opacity;
              if (trans <= 0.08) break;
            }
          }
          if (trans <= 0.08) break;

          // Check tall walls/fences (only near ground)
          if (ri <= 3) {
            for (let wi = 0; wi < walls.length; wi++) {
              const wl = walls[wi];
              if (rz > wl.topZ) continue;
              for (let k = 0; k < wl.pts.length - 1; k++) {
                const seg = closestOnSegment({ x: rx, y: ry }, wl.pts[k], wl.pts[k + 1]);
                if (seg.d < 0.75) {
                  trans = 0;
                  break;
                }
              }
              if (trans <= 0.08) break;
            }
          }
        }
        lit += trans;
      }
      hours[j * nx + i] = lit;
    }
  }

  // Render translucent heatmap canvas (row 0 = top = maxY)
  const canvas = document.createElement('canvas');
  canvas.width = nx;
  canvas.height = ny;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(nx, ny);

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const hrs = hours[j * nx + i];
      let r = 0,
        g = 0,
        b = 0,
        a = 122;
      if (hrs < 3.0) {
        // Deep shade: cool indigo-blue
        const t = hrs / 3.0;
        r = Math.round(35 + t * 22);
        g = Math.round(62 + t * 65);
        b = Math.round(168 + t * 24);
        a = 135;
      } else if (hrs < 6.0) {
        // Part sun / part shade: teal -> warm chartreuse
        const t = (hrs - 3.0) / 3.0;
        r = Math.round(57 + t * 145);
        g = Math.round(158 + t * 44);
        b = Math.round(168 - t * 112);
        a = 110;
      } else {
        // Full sun: warm amber -> radiant golden sun
        const t = Math.min(1, (hrs - 6.0) / 5.0);
        r = Math.round(238 + t * 17);
        g = Math.round(196 - t * 52);
        b = Math.round(64 - t * 34);
        a = 115;
      }
      const k = ((ny - 1 - j) * nx + i) * 4;
      img.data[k] = r;
      img.data[k + 1] = g;
      img.data[k + 2] = b;
      img.data[k + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);

  const hoursAt = (x: number, y: number): number => {
    const u = Math.max(0, Math.min(nx - 1.001, ((x - s.x) / s.width) * (nx - 1)));
    const v = Math.max(0, Math.min(ny - 1.001, ((y - s.y) / s.depth) * (ny - 1)));
    const i0 = Math.floor(u),
      j0 = Math.floor(v);
    const fx = u - i0,
      fy = v - j0;
    const k = j0 * nx + i0;
    const h00 = hours[k],
      h10 = hours[k + 1],
      h01 = hours[k + nx],
      h11 = hours[k + nx + 1];
    return h00 + (h10 - h00) * fx + (h01 - h00) * fy + (h00 - h10 - h01 + h11) * fx * fy;
  };

  const categoryAt = (x: number, y: number): 'full' | 'part' | 'shade' => {
    const h = hoursAt(x, y);
    return h >= 6 ? 'full' : h >= 3 ? 'part' : 'shade';
  };

  // Validate all placed plants against their sun exposure requirements
  const conflicts: PlantSunConflict[] = [];
  for (const o of project.objects) {
    if (o.hidden || o.type !== 'plant') continue;
    const p = o as PlantObj;
    const def = getPlantDef(p.species);
    if (!def) continue;
    // Skip checking large canopy trees against their own shadow
    if (def.height * p.scale >= 3.5) continue;
    const hrs = hoursAt(p.x, p.y);
    if (def.sun === 'full' && hrs < 5.0) {
      conflicts.push({ id: p.id, label: objectDisplayName(p), x: p.x, y: p.y, actualHours: hrs, needed: 'Full Sun (6+ hrs)', reason: 'too-shady' });
    } else if (def.sun === 'full-part' && hrs < 3.0) {
      conflicts.push({ id: p.id, label: objectDisplayName(p), x: p.x, y: p.y, actualHours: hrs, needed: 'Part–Full Sun (4+ hrs)', reason: 'too-shady' });
    } else if (def.sun === 'shade' && hrs > 7.2) {
      conflicts.push({ id: p.id, label: objectDisplayName(p), x: p.x, y: p.y, actualHours: hrs, needed: 'Shade (<4 hrs)', reason: 'too-sunny' });
    }
  }

  const res: SunMapResult = {
    nx,
    ny,
    x0: s.x,
    y0: s.y,
    w: s.width,
    h: s.depth,
    hours,
    maxHours,
    canvas,
    conflicts,
    season,
    hoursAt,
    categoryAt,
  };
  if (!byKey) {
    byKey = new Map();
    sunCache.set(project, byKey);
  }
  byKey.set(cacheKey, res);
  return res;
}

// =========================================================================
// 2. STORMWATER DRAINAGE FLOW ARROWS & LOW-SPOT / FOUNDATION WARNINGS
// =========================================================================

export interface DrainageArrow {
  pts: Vec2[];
  /** average slope fraction (e.g. 0.05 = 5%) */
  slope: number;
}

export interface PondingSpot {
  x: number;
  y: number;
  depth: number;
}

export interface FoundationWarning {
  x: number;
  y: number;
  slopePct: number;
  houseId: string;
}

export interface DrainageAnalysis {
  arrows: DrainageArrow[];
  lowSpots: PondingSpot[];
  foundationWarnings: FoundationWarning[];
  maxSlopePct: number;
}

const drainCache = new WeakMap<Project, DrainageAnalysis>();

export function computeDrainage(project: Project, site: SiteModel): DrainageAnalysis {
  const cached = drainCache.get(project);
  if (cached) return cached;

  const f = site.terrain;
  const s = project.site;
  const eps = Math.max(0.35, f.grid.step);

  const gradAt = (x: number, y: number): { gx: number; gy: number; mag: number } => {
    const hl = f.heightAt(x - eps, y);
    const hr = f.heightAt(x + eps, y);
    const hd = f.heightAt(x, y - eps);
    const hu = f.heightAt(x, y + eps);
    // Downhill flow direction = negative gradient
    const gx = -(hr - hl) / (2 * eps);
    const gy = -(hu - hd) / (2 * eps);
    return { gx, gy, mag: Math.hypot(gx, gy) };
  };

  // Precompute house footprints so we don't draw runoff lines through interior roofs
  const houses = project.objects
    .filter((o): o is HouseObj => !o.hidden && o.type === 'house')
    .map((o) => ({ id: o.id, outer: prepared(o).outer }));

  const insideAnyHouse = (p: Vec2) => houses.some((h) => pointInPolygon(p, h.outer));

  const arrows: DrainageArrow[] = [];
  const rawSinks: { x: number; y: number; h: number }[] = [];
  let maxSlopePct = 0;

  const spacing = Math.max(2.6, Math.min(5.2, Math.max(s.width, s.depth) / 11));
  const cols = Math.max(4, Math.floor(s.width / spacing));
  const rows = Math.max(4, Math.floor(s.depth / spacing));

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let x = s.x + ((i + 0.5) / cols) * s.width;
      let y = s.y + ((j + 0.5) / rows) * s.depth;
      if (insideAnyHouse({ x, y })) continue;

      const g0 = gradAt(x, y);
      if (g0.mag * 100 > maxSlopePct) maxSlopePct = g0.mag * 100;
      if (g0.mag < 0.008) continue; // virtually flat (<0.8%)

      const pts: Vec2[] = [{ x, y }];
      let slopeAcc = g0.mag;
      let steps = 0;
      const stepLen = spacing * 0.24;

      for (let k = 0; k < 6; k++) {
        const g1 = gradAt(x, y);
        if (g1.mag < 0.006) {
          rawSinks.push({ x, y, h: f.heightAt(x, y) });
          break;
        }
        const mx = x + (g1.gx / g1.mag) * stepLen * 0.5;
        const my = y + (g1.gy / g1.mag) * stepLen * 0.5;
        const g2 = gradAt(mx, my);
        if (g2.mag < 0.006) break;
        const nx = x + (g2.gx / g2.mag) * stepLen;
        const ny = y + (g2.gy / g2.mag) * stepLen;
        if (nx < s.x || nx > s.x + s.width || ny < s.y || ny > s.y + s.depth) break;
        if (insideAnyHouse({ x: nx, y: ny })) break;
        if (f.heightAt(nx, ny) > f.heightAt(x, y) + 0.004) {
          rawSinks.push({ x, y, h: f.heightAt(x, y) });
          break;
        }
        x = nx;
        y = ny;
        pts.push({ x, y });
        slopeAcc += g2.mag;
        steps++;
      }

      if (pts.length >= 2) {
        arrows.push({ pts, slope: slopeAcc / (steps + 1) });
      }
    }
  }

  // Detect true local depression basins on the terrain grid
  const lowSpots: PondingSpot[] = [];
  const g = f.grid;
  for (let j = 2; j < g.ny - 2; j += 2) {
    for (let i = 2; i < g.nx - 2; i += 2) {
      const x = g.x0 + i * g.step;
      const y = g.y0 + j * g.step;
      if (x < s.x + 1 || x > s.x + s.width - 1 || y < s.y + 1 || y > s.y + s.depth - 1) continue;
      if (insideAnyHouse({ x, y })) continue;
      const hc = f.h[j * g.nx + i];
      let minRing = Infinity;
      for (const [di, dj] of [
        [-2, 0],
        [2, 0],
        [0, -2],
        [0, 2],
        [-2, -2],
        [2, -2],
        [-2, 2],
        [2, 2],
      ]) {
        const hn = f.h[(j + dj) * g.nx + (i + di)];
        if (hn < minRing) minRing = hn;
      }
      const depth = minRing - hc;
      if (depth > 0.03) {
        // Cluster nearby low spots
        const near = lowSpots.find((ls) => Math.hypot(ls.x - x, ls.y - y) < 3.5);
        if (!near) lowSpots.push({ x, y, depth });
        else if (depth > near.depth) {
          near.x = x;
          near.y = y;
          near.depth = depth;
        }
      }
    }
  }
  void rawSinks;

  // Detect terrain sloping downhill TOWARD house foundations (within 1.5m outside wall)
  const foundationWarnings: FoundationWarning[] = [];
  for (const h of houses) {
    const ring = h.outer;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1.0) continue;
      // Outward normal for CCW ring: right of travel
      const ox = (b.y - a.y) / L;
      const oy = -(b.x - a.x) / L;
      const samplesEdge = Math.max(1, Math.floor(L / 4));
      for (let k = 0; k < samplesEdge; k++) {
        const t = (k + 0.5) / samplesEdge;
        const mx = a.x + (b.x - a.x) * t;
        const my = a.y + (b.y - a.y) * t;
        const hNear = f.heightAt(mx + ox * 0.5, my + oy * 0.5);
        const hFar = f.heightAt(mx + ox * 2.5, my + oy * 2.5);
        const slopeToward = (hFar - hNear) / 2.0; // positive => ground is higher away from wall => flows toward house!
        if (slopeToward >= 0.025) {
          foundationWarnings.push({
            x: mx + ox * 0.75,
            y: my + oy * 0.75,
            slopePct: Math.round(slopeToward * 1000) / 10,
            houseId: h.id,
          });
        }
      }
    }
  }

  const res: DrainageAnalysis = {
    arrows,
    lowSpots: lowSpots.slice(0, 12),
    foundationWarnings: foundationWarnings.slice(0, 16),
    maxSlopePct,
  };
  drainCache.set(project, res);
  return res;
}
