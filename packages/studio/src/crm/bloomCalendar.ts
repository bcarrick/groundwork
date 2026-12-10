// 4-Season Bloom Calendar & Homeowner Plant Care Guide analyzer.
// Computes 12-month bloom, fall-foliage, and evergreen interest from placed plants.
import type { Project } from '../model/types';
import { getPlantDef } from '../plants/catalog';
import type { PlantDef } from '../plants/types';

export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export type MonthCellKind = 'bloom' | 'fall' | 'evergreen' | 'foliage' | 'dormant';

export interface BloomRow {
  speciesId: string;
  def: PlantDef;
  count: number;
  /** 12 entries (index 0 = Jan, 11 = Dec) */
  months: { kind: MonthCellKind; color: string }[];
  careTip: string;
}

export interface SeasonCoverage {
  spring: number; // % of active visual interest (bloom/evergreen)
  summer: number;
  fall: number;
  winter: number;
  overallScore: number; // 0..100
}

export interface BloomCalendarData {
  rows: BloomRow[];
  totalPlants: number;
  evergreenPct: number;
  waterBreakdown: { low: number; medium: number; high: number };
  /** Count of distinct blooming species per month (0..11) */
  bloomingByMonth: number[];
  seasons: SeasonCoverage;
  careTips: string[];
}

function speciesCareTip(def: PlantDef): string {
  const waterStr =
    def.water === 'low'
      ? 'Drought-tolerant once established; water deeply 1×/week in summer.'
      : def.water === 'high'
        ? 'Keep soil evenly moist; benefits from drip irrigation.'
        : 'Moderate water (2×/week in summer; reduce in cool months).';
  const sunStr =
    def.sun === 'full'
      ? 'Full sun (6+ hrs)'
      : def.sun === 'shade'
        ? 'Shade (<3 hrs)'
        : def.sun === 'part-shade'
          ? 'Part shade (2–4 hrs)'
          : 'Part–full sun';
  const pruneStr =
    def.category === 'grass'
      ? 'Cut back to 4–6" in late winter before new shoots.'
      : def.category === 'rose' || def.category === 'flowering-shrub'
        ? 'Prune lightly after peak bloom.'
        : def.evergreen
          ? 'Minimal pruning; shape in late spring.'
          : 'Mulch 2–3" annually to retain moisture.';
  return `${sunStr}. ${waterStr} ${pruneStr}`;
}

export function computeBloomCalendar(project: Project): BloomCalendarData {
  const counts = new Map<string, number>();
  let totalPlants = 0;
  let evergreenCount = 0;
  const waterBreakdown = { low: 0, medium: 0, high: 0 };

  for (const o of project.objects) {
    if (o.hidden || o.type !== 'plant') continue;
    const def = getPlantDef(o.species);
    if (!def) continue;
    counts.set(o.species, (counts.get(o.species) ?? 0) + 1);
    totalPlants++;
    if (def.evergreen) evergreenCount++;
    waterBreakdown[def.water]++;
  }

  const rows: BloomRow[] = [];
  const bloomingByMonth = new Array<number>(12).fill(0);

  for (const [speciesId, count] of counts) {
    const def = getPlantDef(speciesId);
    if (!def) continue;
    const bloomSet = new Set(def.bloom ?? []);
    const months: BloomRow['months'] = [];

    for (let m = 1; m <= 12; m++) {
      if (bloomSet.has(m) && def.flower) {
        months.push({ kind: 'bloom', color: def.flower });
        bloomingByMonth[m - 1]++;
      } else if (def.fall && (m === 10 || m === 11)) {
        months.push({ kind: 'fall', color: def.fall });
      } else if (def.evergreen) {
        months.push({ kind: 'evergreen', color: def.foliage });
      } else if (m >= 4 && m <= 9) {
        months.push({ kind: 'foliage', color: def.foliage });
      } else {
        months.push({ kind: 'dormant', color: '#39414a' });
      }
    }

    rows.push({
      speciesId,
      def,
      count,
      months,
      careTip: speciesCareTip(def),
    });
  }

  // Sort by earliest bloom month, then evergreen, then count desc
  rows.sort((a, b) => {
    const ab = a.def.bloom?.[0] ?? (a.def.evergreen ? 14 : 13);
    const bb = b.def.bloom?.[0] ?? (b.def.evergreen ? 14 : 13);
    if (ab !== bb) return ab - bb;
    return b.count - a.count;
  });

  const seasonScore = (idxs: number[]): number => {
    if (!rows.length) return 0;
    let hits = 0;
    for (const r of rows) {
      const hasShow = idxs.some((m) => r.months[m].kind === 'bloom' || r.months[m].kind === 'fall');
      const hasEver = idxs.some((m) => r.months[m].kind === 'evergreen');
      if (hasShow) hits += 1.0;
      else if (hasEver) hits += 0.55;
    }
    return Math.min(100, Math.round((hits / Math.max(1, Math.min(rows.length, 6))) * 100));
  };

  const spring = seasonScore([2, 3, 4]);
  const summer = seasonScore([5, 6, 7]);
  const fall = seasonScore([8, 9, 10]);
  const winter = seasonScore([11, 0, 1]);
  const overallScore = Math.round((spring + summer + fall + winter) / 4);

  const evergreenPct = totalPlants ? Math.round((evergreenCount / totalPlants) * 100) : 0;
  const careTips: string[] = [];
  if (totalPlants > 0) {
    if (evergreenPct >= 30) {
      careTips.push(`Strong winter architecture: ${evergreenPct}% evergreen backbone holds structure year-round.`);
    } else {
      careTips.push(`Winter note: Only ${evergreenPct}% evergreen — consider adding boxwoods, conifers, or evergreen shrubs for winter structure.`);
    }
    if (waterBreakdown.low >= totalPlants * 0.6) {
      careTips.push('Water-wise planting palette: majority low-water species suited for drip zones.');
    } else if (waterBreakdown.high > 0 && waterBreakdown.low > 0) {
      careTips.push('Hydrozoning tip: group high-water plants on a separate irrigation zone from drought-tolerant plantings.');
    }
    careTips.push('Establishment period: water newly installed trees & shrubs deeply 2–3× per week during the first growing season.');
    careTips.push('Maintain 2–3" shredded hardwood or pine bark mulch over planting beds, keeping mulch 2" clear of tree trunks.');
  }

  return {
    rows,
    totalPlants,
    evergreenPct,
    waterBreakdown,
    bloomingByMonth,
    seasons: { spring, summer, fall, winter, overallScore },
    careTips,
  };
}
