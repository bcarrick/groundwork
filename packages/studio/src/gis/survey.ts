// Survey elevation import from CSV / TSV files into TerrainPointObj constraints.
import type { TerrainPointObj, Units } from '../model/types';
import { newTerrainPoint } from '../model/defaults';
import { FT } from '../lib/units';

export interface SurveyImportResult {
  points: TerrainPointObj[];
  skipped: number;
}

/**
 * Parse CSV or TSV survey points.
 * Accepts columns: (x, y, z/elevation) or (id/label, x, y, z/elevation).
 * Optional header row is detected automatically.
 */
export function parseSurveyPoints(text: string, units: Units = 'imperial', radius = 10 * FT): SurveyImportResult {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  const scale = units === 'metric' ? 1 : FT;
  const points: TerrainPointObj[] = [];
  let skipped = 0;

  let xCol = 0;
  let yCol = 1;
  let zCol = 2;
  let startIdx = 0;

  if (lines.length > 0) {
    const delim = lines[0].includes('\t') ? '\t' : ',';
    const header = lines[0].split(delim).map((c) => c.trim().toLowerCase().replace(/^["']|["']$/g, ''));
    const hasAlpha = header.some((h) => /[a-z]/.test(h));
    if (hasAlpha) {
      startIdx = 1;
      const findCol = (names: string[], fallback: number) => {
        const idx = header.findIndex((h) => names.some((n) => h === n || h.includes(n)));
        return idx >= 0 ? idx : fallback;
      };
      xCol = findCol(['easting', 'east', 'x', 'lon'], 0);
      yCol = findCol(['northing', 'north', 'y', 'lat'], 1);
      zCol = findCol(['elevation', 'elev', 'height', 'z', 'alt'], 2);
    }
  }

  for (let i = startIdx; i < lines.length; i++) {
    const delim = lines[i].includes('\t') ? '\t' : ',';
    const cols = lines[i].split(delim).map((c) => c.trim().replace(/^["']|["']$/g, ''));
    let x = Number(cols[xCol]);
    let y = Number(cols[yCol]);
    let z = Number(cols[zCol]);
    // Fallback for PENZ format (point_id, north, east, elev) when no header was provided
    if (startIdx === 0 && cols.length >= 4 && (!Number.isFinite(x) || !Number.isFinite(z))) {
      x = Number(cols[1]);
      y = Number(cols[2]);
      z = Number(cols[3]);
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      skipped++;
      continue;
    }
    const tp = newTerrainPoint(x * scale, y * scale, z * scale);
    tp.radius = radius;
    points.push(tp);
  }

  return { points, skipped };
}
