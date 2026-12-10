// Site compliance metrics: HOA/City Impervious Coverage % and Property Setback Violation Checker.
import type { AnyObject, Project, Vec2 } from '../model/types';
import type { SetbackConfig } from '../crm/types';
import { DEFAULT_SETBACKS } from '../crm/types';
import { pathArea, tessellate, pointInPolygon, ensureCCWPath } from '../geom/path';
import { offsetShape } from '../geom/clip';
import { getMaterialDef } from '../materials/catalog';
import { objectDisplayName } from '../app/hittest';

export interface SetbackViolation {
  id: string;
  label: string;
  type: AnyObject['type'];
}

export interface SiteComplianceReport {
  lotArea: number;
  lotSource: 'propertyLine' | 'siteBounds';
  imperviousArea: number;
  semiPerviousArea: number;
  perviousArea: number;
  /** Impervious + 50% semi-pervious credit (standard municipal formula) */
  effectiveImperviousArea: number;
  imperviousPct: number;
  maxImperviousPct: number;
  overImpervious: boolean;
  remainingImperviousArea: number;
  /** Breakdown by category (m^2) */
  breakdown: { label: string; area: number; kind: 'impervious' | 'semi' }[];
  /** Setback buildable envelope polygon (plan coords), or null if setbacks collapse lot */
  setbackRing: Vec2[] | null;
  violations: SetbackViolation[];
}

function lotPolygon(project: Project): { ring: Vec2[]; source: 'propertyLine' | 'siteBounds' } {
  const pl = project.objects.find((o) => !o.hidden && o.type === 'propertyLine' && o.closed && o.points.length >= 3);
  if (pl && pl.type === 'propertyLine') {
    const ccw = ensureCCWPath(pl.points);
    return { ring: tessellate(ccw, true), source: 'propertyLine' };
  }
  const s = project.site;
  return {
    ring: [
      { x: s.x, y: s.y },
      { x: s.x + s.width, y: s.y },
      { x: s.x + s.width, y: s.y + s.depth },
      { x: s.x, y: s.y + s.depth },
    ],
    source: 'siteBounds',
  };
}

function computeSetbackRing(
  lot: { ring: Vec2[]; source: 'propertyLine' | 'siteBounds' },
  sb: SetbackConfig,
  site: Project['site'],
): Vec2[] | null {
  if (lot.source === 'siteBounds') {
    // South (y = site.y) = front street, North (y = site.y + depth) = rear, East/West = sides
    const minX = site.x + Math.max(0, sb.side);
    const maxX = site.x + site.width - Math.max(0, sb.side);
    const minY = site.y + Math.max(0, sb.front);
    const maxY = site.y + site.depth - Math.max(0, sb.rear);
    if (maxX - minX < 0.5 || maxY - minY < 0.5) return null;
    return [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
  }
  // Irregular closed property line: offset inward by weighted side/front/rear per edge normal!
  // Compute average inset via Clipper if edges are complex, or exact directional inset on axis-aligned segments.
  const n = lot.ring.length;
  if (n < 3) return null;
  // Use Clipper with side setback as base, then clamp front/rear along Y if rectangular-ish
  const avg = Math.max(0.1, sb.side);
  const res = offsetShape(lot.ring, [], -avg);
  if (!res.length || res[0].outer.length < 3) return null;
  let ring = res[0].outer;
  // Refine south (front) and north (rear) edges if front/rear differ from side
  let minY = Infinity,
    maxY = -Infinity;
  for (const p of lot.ring) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const frontClamp = minY + sb.front;
  const rearClamp = maxY - sb.rear;
  if (rearClamp > frontClamp + 0.5) {
    ring = ring.map((p) => ({
      x: p.x,
      y: Math.max(frontClamp, Math.min(rearClamp, p.y)),
    }));
  }
  return ring;
}

/** Compute municipal impervious lot coverage & setback compliance across the project. */
export function computeSiteCompliance(project: Project): SiteComplianceReport {
  const sb: SetbackConfig = { ...DEFAULT_SETBACKS, ...(project.crm?.setbacks ?? {}) };
  const lot = lotPolygon(project);
  const lotArea = Math.max(1, pathArea(lot.ring.map((p) => ({ x: p.x, y: p.y }))));

  let houseArea = 0;
  let hardscapeImp = 0;
  let waterArea = 0;
  let structuresImp = 0;
  let semiArea = 0;

  for (const o of project.objects) {
    if (o.hidden) continue;
    if (o.type === 'house') {
      houseArea += pathArea(o.points);
    } else if (o.type === 'hardscape') {
      const a = pathArea(o.points, o.holes);
      if (o.water || o.kind === 'pool' || o.kind === 'spa' || o.kind === 'pond' || o.kind === 'stream') {
        waterArea += a;
      } else if (o.kind === 'lawn' || o.kind === 'bed') {
        // Pervious turf / mulch
      } else if (o.kind === 'gravel') {
        semiArea += a;
      } else {
        const matCat = getMaterialDef(o.surface.id)?.category;
        if (matCat === 'gravel' || matCat === 'mulch' || matCat === 'grass' || matCat === 'soil' || matCat === 'sand') {
          semiArea += a;
        } else {
          hardscapeImp += a;
        }
      }
    } else if (o.type === 'deck') {
      // Spaced wood/composite decking is typically credited as semi-pervious (50%)
      semiArea += pathArea(o.points, o.holes);
    } else if (o.type === 'planter' || o.type === 'custom') {
      structuresImp += pathArea(o.points, o.holes);
    } else if (o.type === 'pergola' && o.cover.kind === 'solid') {
      structuresImp += pathArea(o.points);
    }
  }

  const imperviousArea = houseArea + hardscapeImp + waterArea + structuresImp;
  const effectiveImperviousArea = imperviousArea + semiArea * 0.5;
  const imperviousPct = Math.min(100, (effectiveImperviousArea / lotArea) * 100);
  const maxImperviousPct = Math.max(5, Math.min(100, sb.maxImperviousPct || 45));
  const maxAllowedArea = (lotArea * maxImperviousPct) / 100;
  const remainingImperviousArea = maxAllowedArea - effectiveImperviousArea;
  const perviousArea = Math.max(0, lotArea - imperviousArea - semiArea);

  const breakdown: SiteComplianceReport['breakdown'] = [];
  if (houseArea > 0.1) breakdown.push({ label: 'House footprint', area: houseArea, kind: 'impervious' });
  if (hardscapeImp > 0.1) breakdown.push({ label: 'Patios, walks & driveway', area: hardscapeImp, kind: 'impervious' });
  if (waterArea > 0.1) breakdown.push({ label: 'Pools, spas & water', area: waterArea, kind: 'impervious' });
  if (structuresImp > 0.1) breakdown.push({ label: 'Planters & solid structures', area: structuresImp, kind: 'impervious' });
  if (semiArea > 0.1) breakdown.push({ label: 'Decks & gravel (50% credit)', area: semiArea, kind: 'semi' });

  const setbackRing = computeSetbackRing(lot, sb, project.site);
  const violations: SetbackViolation[] = [];
  if (setbackRing) {
    const checkTypes = new Set<AnyObject['type']>(['house', 'deck', 'pergola', 'kitchen', 'planter', 'custom']);
    for (const o of project.objects) {
      if (o.hidden) continue;
      const isPoolOrPatio = o.type === 'hardscape' && (o.water || o.kind === 'pool' || o.kind === 'spa' || o.kind === 'patio');
      if (!checkTypes.has(o.type) && !isPoolOrPatio) continue;
      if (!('points' in o) || !Array.isArray((o as any).points)) continue;
      const pts = tessellate((o as any).points, true);
      const outside = pts.some((p) => !pointInPolygon(p, setbackRing));
      if (outside) {
        violations.push({ id: o.id, label: objectDisplayName(o), type: o.type });
      }
    }
  }

  return {
    lotArea,
    lotSource: lot.source,
    imperviousArea,
    semiPerviousArea: semiArea,
    perviousArea,
    effectiveImperviousArea,
    imperviousPct,
    maxImperviousPct,
    overImpervious: imperviousPct > maxImperviousPct,
    remainingImperviousArea,
    breakdown,
    setbackRing,
    violations,
  };
}
