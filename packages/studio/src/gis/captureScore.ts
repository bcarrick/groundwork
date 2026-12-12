// Scores a Landscape Logics design built from a Property Capture against the property's known ground truth, so a
// change to the capture prompt or context.md can be judged by numbers instead of by eye. Used by
// scripts/score-capture.ts and tests/unit/referenceCapture.test.ts with the 335 Allenboro reference capture
// in tests/fixtures/capture-335-allenboro.
//
// All positions are meters in the design's plan space (x = east, y = north, centered on the house), which is
// also the capture's own frame, so no conversion is needed. Designs shown in feet are still stored in meters.

import type { HouseObj, OpeningKind, PlantObj, Project } from '../model/types';
import { getPlantDef } from '../plants/catalog';

export interface TruthPlant {
  id: string;
  x: number;
  y: number;
  heightM: number;
  /** Trees: crown radius. */
  crownRadiusM?: number;
  /** Shrubs: covered area. */
  areaM2?: number;
  onLot?: boolean;
  /** Catalog species id (like "red-maple"), or null when nobody has confirmed it yet. */
  species?: string | null;
  /** Other catalog ids that count as right (same genus look-alikes the catalog can't tell apart). */
  speciesAlso?: string[];
  note?: string;
}

export interface TruthWall {
  /** E0, E1…: the capture's wall numbers (edge k of the footprint, from points[k] to points[k+1]). */
  id: string;
  windows?: number | null;
  doors?: number | null;
  garageDoors?: number | null;
}

export interface CaptureGroundTruth {
  address: string;
  /** What each part is based on and whether a person has checked it on site or in photos. */
  provenance: Record<string, { source: string; verified: boolean }>;
  house: {
    footprint: [number, number][];
    /** Eave above the ground at the house (where walls meet the roof). */
    eaveM?: number | null;
    ridgeM?: number | null;
    roofStyle?: HouseObj['roof']['style'] | null;
    walls?: TruthWall[];
  };
  trees: TruthPlant[];
  shrubs: TruthPlant[];
  /** Only trees and shrubs inside this radius of the house are scored (the capture's photos reach about this far). */
  scoreRadiusM?: number;
}

export interface PlantMatch {
  truth: string;
  design?: string;
  distanceM?: number;
  heightErrorM?: number;
  crownErrorM?: number;
  species?: 'right' | 'wrong' | 'unknown';
  designSpecies?: string;
}

export interface CaptureScore {
  /** 0-100, weighted from the parts below. Parts with nothing to check drop out of the weighting. */
  total: number;
  parts: Record<string, { score: number; weight: number; detail: string }>;
  trees: PlantMatch[];
  shrubs: PlantMatch[];
  extraTrees: string[];
  extraShrubs: string[];
  house: {
    found: boolean;
    footprintIoU?: number;
    areaErrorPct?: number;
    eaveErrorM?: number;
    roofStyle?: { truth?: string | null; design?: string };
    walls?: Array<{ id: string; windows?: [number | null | undefined, number]; doors?: [number | null | undefined, number] }>;
  };
}

export const SCORE_WEIGHTS = {
  trees: 30,
  treeSize: 10,
  treeSpecies: 15,
  shrubs: 10,
  footprint: 15,
  eave: 10,
  roof: 5,
  openings: 5,
} as const;

/** How far a design plant may be from its true spot and still count as that plant. */
export const MATCH_RADIUS = { tree: 4, shrub: 2.5 };

const TREE_CATEGORIES = new Set(['shade-tree', 'ornamental-tree', 'evergreen-tree', 'conifer', 'palm', 'fruit-tree']);

/** A design plant's size, from its catalog entry and scales. */
export function plantSize(p: PlantObj): { heightM: number; crownRadiusM: number; isTree: boolean } {
  const def = getPlantDef(p.species);
  const h = (def?.height ?? 3) * (p.scale ?? 1);
  const spread = (def?.spread ?? 2) * (p.scale ?? 1) * (p.crownScale ?? 1);
  const isTree = def ? TREE_CATEGORIES.has(def.category) || h >= 4 : h >= 4;
  return { heightM: h, crownRadiusM: spread / 2, isTree };
}

/** "T3 (species to confirm)", "T3 – Red maple" -> "T3". */
function labelOf(name: string | undefined): string | undefined {
  const m = /^\s*([TS]\d+)\b/i.exec(name ?? '');
  return m ? m[1].toUpperCase() : undefined;
}

function genus(id: string): string {
  return getPlantDef(id)?.botanical.split(/\s+/)[0]?.toLowerCase() ?? id;
}

/** Each true plant gets the design plant with its label (T1…) if one is close enough, else the nearest free one. */
function matchPlants(truth: TruthPlant[], design: PlantObj[], radius: number): { matches: PlantMatch[]; extra: PlantObj[] } {
  const free = new Set(design);
  const matches: PlantMatch[] = [];
  const pick = (t: TruthPlant, d: PlantObj) => {
    free.delete(d);
    const size = plantSize(d);
    let species: PlantMatch['species'] = 'unknown';
    if (t.species) {
      const ok = [t.species, ...(t.speciesAlso ?? [])];
      species = ok.includes(d.species) ? 'right' : genus(d.species) === genus(t.species) ? 'right' : 'wrong';
    }
    matches.push({
      truth: t.id,
      design: d.name || d.id,
      distanceM: round(Math.hypot(d.x - t.x, d.y - t.y)),
      heightErrorM: round(size.heightM - t.heightM),
      crownErrorM: t.crownRadiusM != null ? round(size.crownRadiusM - t.crownRadiusM) : undefined,
      species,
      designSpecies: d.species,
    });
  };
  // Labeled first, so T4 can't steal T3's plant just by standing nearer.
  const pending: TruthPlant[] = [];
  for (const t of truth) {
    const d = design.find((p) => free.has(p) && labelOf(p.name) === t.id.toUpperCase() && Math.hypot(p.x - t.x, p.y - t.y) <= radius);
    if (d) pick(t, d);
    else pending.push(t);
  }
  // Then the closest pairs overall.
  const pairs: Array<[number, TruthPlant, PlantObj]> = [];
  for (const t of pending) for (const d of free) {
    const dist = Math.hypot(d.x - t.x, d.y - t.y);
    if (dist <= radius) pairs.push([dist, t, d]);
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const done = new Set<TruthPlant>();
  for (const [, t, d] of pairs) {
    if (done.has(t) || !free.has(d)) continue;
    done.add(t);
    pick(t, d);
  }
  for (const t of pending) if (!done.has(t)) matches.push({ truth: t.id });
  const order = new Map(truth.map((t, i) => [t.id, i]));
  matches.sort((a, b) => (order.get(a.truth) ?? 0) - (order.get(b.truth) ?? 0));
  return { matches, extra: [...free] };
}

/** Overlap / union of two polygons, by sampling a 10 cm grid (exact enough for a house). */
export function polygonIoU(a: [number, number][], b: [number, number][], cell = 0.1): number {
  const xs = [...a, ...b].map((p) => p[0]);
  const ys = [...a, ...b].map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let both = 0;
  let either = 0;
  for (let y = y0 + cell / 2; y < y1; y += cell) {
    for (let x = x0 + cell / 2; x < x1; x += cell) {
      const ia = inPolygon(x, y, a);
      const ib = inPolygon(x, y, b);
      if (ia && ib) both++;
      if (ia || ib) either++;
    }
  }
  return either ? both / either : 0;
}

export function polygonArea(pts: [number, number][]): number {
  let s = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    s += p[0] * q[1] - q[0] * p[1];
  });
  return Math.abs(s) / 2;
}

function inPolygon(x: number, y: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const DOOR_KINDS = new Set<OpeningKind>(['door', 'french', 'slider']);

/** The house the truth describes: the design house overlapping its footprint most. */
function findHouse(p: Project, truth: CaptureGroundTruth): { house: HouseObj; iou: number } | undefined {
  let best: { house: HouseObj; iou: number } | undefined;
  for (const o of p.objects) {
    if (o.type !== 'house' || o.points.length < 3) continue;
    const iou = polygonIoU(o.points.map((q) => [q.x, q.y]), truth.house.footprint);
    if (!best || iou > best.iou) best = { house: o, iou };
  }
  return best && best.iou > 0.05 ? best : undefined;
}

export function scoreCaptureDesign(project: Project, truth: CaptureGroundTruth): CaptureScore {
  const radius = truth.scoreRadiusM ?? Infinity;
  const near = (p: { x: number; y: number }) => Math.hypot(p.x, p.y) <= radius;
  const plants = project.objects.filter((o): o is PlantObj => o.type === 'plant' && near(o));
  const designTrees = plants.filter((p) => plantSize(p).isTree);
  const designShrubs = plants.filter((p) => !plantSize(p).isTree);
  const truthTrees = truth.trees.filter(near);
  const truthShrubs = truth.shrubs.filter(near);

  const t = matchPlants(truthTrees, designTrees, MATCH_RADIUS.tree);
  const s = matchPlants(truthShrubs, designShrubs, MATCH_RADIUS.shrub);
  const parts: CaptureScore['parts'] = {};

  if (truthTrees.length) {
    const found = t.matches.filter((m) => m.design);
    // Each found tree scores by how close it stands (full marks within 1 m); extra trees cost half a tree each.
    const placed = found.reduce((acc, m) => acc + clamp01(1 - Math.max(0, (m.distanceM ?? 0) - 1) / (MATCH_RADIUS.tree - 1)), 0);
    parts.trees = {
      score: clamp01((placed - 0.5 * t.extra.length) / truthTrees.length),
      weight: SCORE_WEIGHTS.trees,
      detail: `${found.length}/${truthTrees.length} trees found, ${t.extra.length} extra, mean miss ${mean(found.map((m) => m.distanceM!))} m`,
    };
    if (found.length) {
      const errs = found.map((m) => {
        const tr = truthTrees.find((x) => x.id === m.truth)!;
        const h = Math.abs(m.heightErrorM!) / Math.max(1, tr.heightM);
        const c = m.crownErrorM != null && tr.crownRadiusM ? Math.abs(m.crownErrorM) / tr.crownRadiusM : h;
        return clamp01(1 - (h + c) / 2 / 0.5);
      });
      parts.treeSize = {
        score: mean(errs, 4),
        weight: SCORE_WEIGHTS.treeSize,
        detail: `mean height error ${mean(found.map((m) => Math.abs(m.heightErrorM!)))} m, crown ${mean(found.filter((m) => m.crownErrorM != null).map((m) => Math.abs(m.crownErrorM!)))} m`,
      };
    }
    const known = [...t.matches, ...s.matches].filter((m) => truthTrees.concat(truthShrubs).find((x) => x.id === m.truth)?.species);
    if (known.length) {
      const right = known.filter((m) => m.species === 'right').length;
      parts.treeSpecies = {
        score: right / known.length,
        weight: SCORE_WEIGHTS.treeSpecies,
        detail: `${right}/${known.length} confirmed species right (missing plants count as wrong)`,
      };
    }
  }
  if (truthShrubs.length) {
    const found = s.matches.filter((m) => m.design).length;
    parts.shrubs = {
      score: clamp01((found - 0.25 * s.extra.length) / truthShrubs.length),
      weight: SCORE_WEIGHTS.shrubs,
      detail: `${found}/${truthShrubs.length} shrub groups found, ${s.extra.length} extra`,
    };
  }

  const house: CaptureScore['house'] = { found: false };
  const hit = findHouse(project, truth);
  if (hit) {
    const h = hit.house;
    const pts = h.points.map((q) => [q.x, q.y] as [number, number]);
    house.found = true;
    house.footprintIoU = round(hit.iou, 3);
    house.areaErrorPct = round((polygonArea(pts) / polygonArea(truth.house.footprint) - 1) * 100, 1);
    parts.footprint = { score: clamp01((hit.iou - 0.5) / 0.45), weight: SCORE_WEIGHTS.footprint, detail: `IoU ${house.footprintIoU}, area ${house.areaErrorPct}%` };
    if (truth.house.eaveM) {
      // The design's floor sits floorHeight above the ground at the house's center; walls rise from there.
      const eave = (h.roofOnly ? 0 : h.floorHeight) + h.wallHeight;
      house.eaveErrorM = round(eave - truth.house.eaveM);
      parts.eave = { score: clamp01(1 - Math.abs(house.eaveErrorM) / 1.5), weight: SCORE_WEIGHTS.eave, detail: `eave ${round(eave)} m vs ${truth.house.eaveM} m` };
    }
    if (truth.house.roofStyle) {
      house.roofStyle = { truth: truth.house.roofStyle, design: h.roof.style };
      parts.roof = { score: h.roof.style === truth.house.roofStyle ? 1 : 0, weight: SCORE_WEIGHTS.roof, detail: `${h.roof.style} vs ${truth.house.roofStyle}` };
    }
    const walls = (truth.house.walls ?? []).filter((w) => w.windows != null || w.doors != null);
    if (walls.length) {
      // Wall k of the truth is the design edge nearest the truth's edge k (the AI may re-trace the outline).
      const tp = truth.house.footprint;
      house.walls = [];
      let ok = 0;
      let n = 0;
      for (const w of walls) {
        const k = Number(w.id.replace(/\D/g, ''));
        const a = tp[k];
        const b = tp[(k + 1) % tp.length];
        if (!a || !b) continue;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        let edge = 0;
        let bestD = Infinity;
        pts.forEach((p, i) => {
          const q = pts[(i + 1) % pts.length];
          const d = Math.hypot((p[0] + q[0]) / 2 - mid[0], (p[1] + q[1]) / 2 - mid[1]);
          if (d < bestD) [bestD, edge] = [d, i];
        });
        const ops = h.openings.filter((o) => o.edge === edge);
        const win = ops.filter((o) => o.kind === 'window' || o.kind === 'picture').length;
        const door = ops.filter((o) => DOOR_KINDS.has(o.kind)).length;
        house.walls.push({ id: w.id, windows: [w.windows, win], doors: [w.doors, door] });
        if (w.windows != null) { n++; if (win === w.windows) ok++; }
        if (w.doors != null) { n++; if (door === w.doors) ok++; }
      }
      if (n) parts.openings = { score: ok / n, weight: SCORE_WEIGHTS.openings, detail: `${ok}/${n} wall window/door counts exact` };
    }
  } else {
    parts.footprint = { score: 0, weight: SCORE_WEIGHTS.footprint, detail: 'no house over the true footprint' };
  }

  const weight = Object.values(parts).reduce((acc, p) => acc + p.weight, 0);
  const total = weight ? (Object.values(parts).reduce((acc, p) => acc + p.score * p.weight, 0) / weight) * 100 : 0;
  for (const p of Object.values(parts)) p.score = round(p.score, 3);
  return {
    total: round(total, 1),
    parts,
    trees: t.matches,
    shrubs: s.matches,
    extraTrees: t.extra.map((p) => p.name || `${p.species} at (${round(p.x, 1)}, ${round(p.y, 1)})`),
    extraShrubs: s.extra.map((p) => p.name || `${p.species} at (${round(p.x, 1)}, ${round(p.y, 1)})`),
    house,
  };
}

function mean(v: number[], d = 2): number {
  return v.length ? round(v.reduce((a, b) => a + b, 0) / v.length, d) : 0;
}

/** A short Markdown report card. */
export function scoreMarkdown(score: CaptureScore, label = 'Design'): string {
  const out = [`## ${label}: ${score.total} / 100`, '', '| Part | Score | Weight | Detail |', '|---|---|---|---|'];
  for (const [k, p] of Object.entries(score.parts)) out.push(`| ${k} | ${Math.round(p.score * 100)}% | ${p.weight} | ${p.detail} |`);
  const missing = [...score.trees, ...score.shrubs].filter((m) => !m.design).map((m) => m.truth);
  if (missing.length) out.push('', `Missing: ${missing.join(', ')}`);
  const wrong = [...score.trees, ...score.shrubs].filter((m) => m.species === 'wrong');
  if (wrong.length) out.push('', `Wrong species: ${wrong.map((m) => `${m.truth} (${m.designSpecies})`).join(', ')}`);
  if (score.extraTrees.length) out.push('', `Extra trees: ${score.extraTrees.join(', ')}`);
  return out.join('\n');
}

/** Ground truth seeded from the capture's own measurements (house outline, LiDAR heights, trees and shrubs).
 *  Species start unknown and every part unverified until someone checks it. */
export function groundTruthFromReport(r: {
  resolvedAddress: string;
  footprint?: [number, number][];
  lidar?: { building?: { eaveM?: number | null; ridgeM: number } | null; trees: Array<{ id?: string; x: number; y: number; heightM: number; crownRadiusM: number; onLot?: boolean }>; shrubs?: Array<{ id?: string; x: number; y: number; heightM: number; areaM2: number }> };
}): CaptureGroundTruth {
  const r2 = (v: number) => round(v, 2);
  return {
    address: r.resolvedAddress,
    provenance: {
      footprint: { source: 'capture (building outline)', verified: false },
      heights: { source: 'capture (USGS 3DEP LiDAR)', verified: false },
      trees: { source: 'capture (USGS 3DEP LiDAR)', verified: false },
      species: { source: 'none yet', verified: false },
      openings: { source: 'none yet', verified: false },
    },
    house: {
      footprint: (r.footprint ?? []).map(([x, y]) => [r2(x), r2(y)]),
      eaveM: r.lidar?.building?.eaveM != null ? r2(r.lidar.building.eaveM) : null,
      ridgeM: r.lidar?.building ? r2(r.lidar.building.ridgeM) : null,
      roofStyle: null,
      walls: (r.footprint ?? []).map((_, k) => ({ id: `E${k}`, windows: null, doors: null })),
    },
    trees: (r.lidar?.trees ?? []).map((t, i) => ({
      id: t.id ?? `T${i + 1}`, x: r2(t.x), y: r2(t.y), heightM: r2(t.heightM), crownRadiusM: r2(t.crownRadiusM), onLot: t.onLot, species: null,
    })),
    shrubs: (r.lidar?.shrubs ?? []).map((s, i) => ({
      id: s.id ?? `S${i + 1}`, x: r2(s.x), y: r2(s.y), heightM: r2(s.heightM), areaM2: r2(s.areaM2), species: null,
    })),
    scoreRadiusM: 40,
  };
}
