// Unit formatting and parsing. Internal units are always meters.
import type { Units } from '../model/types';

export const FT = 0.3048;
export const IN = 0.0254;
export const YD3 = 0.764554858; // cubic yard in m^3
export const FT2 = FT * FT;

let currentUnits: Units = 'imperial';
export function setUnits(u: Units) {
  currentUnits = u;
}
export function getUnits(): Units {
  return currentUnits;
}

function trimZeros(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Format a length. Imperial => 12' 6", metric => 3.81 m */
export function fmtLen(m: number, opts: { units?: Units; precision?: number; short?: boolean } = {}): string {
  const u = opts.units ?? currentUnits;
  if (!isFinite(m)) return '–';
  if (u === 'metric') {
    const abs = Math.abs(m);
    if (abs < 1 && !opts.short) return trimZeros((m * 100).toFixed(opts.precision ?? 1)) + ' cm';
    return trimZeros(m.toFixed(opts.precision ?? 2)) + ' m';
  }
  const neg = m < 0;
  const totalIn = Math.abs(m) / IN;
  const step = opts.precision === undefined ? 0.5 : Math.pow(10, -opts.precision);
  let inches = Math.round(totalIn / step) * step;
  let feet = Math.floor(inches / 12 + 1e-9);
  inches = inches - feet * 12;
  if (inches >= 12 - 1e-9) {
    feet += 1;
    inches = 0;
  }
  const inStr = trimZeros(inches.toFixed(2));
  let s: string;
  if (feet === 0) s = `${inStr}"`;
  else if (inches < 1e-9) s = `${feet}'`;
  else s = `${feet}' ${inStr}"`;
  return (neg ? '-' : '') + s;
}

/** Format a small length preferring inches / centimeters (e.g. joint widths, heights) */
export function fmtSmall(m: number, units: Units = currentUnits): string {
  if (units === 'metric') return trimZeros((m * 100).toFixed(1)) + ' cm';
  const inches = m / IN;
  if (Math.abs(inches) >= 24) return fmtLen(m, { units });
  return trimZeros(inches.toFixed(1)) + '"';
}

export function fmtArea(m2: number, units: Units = currentUnits): string {
  if (units === 'metric') return trimZeros(m2.toFixed(m2 < 10 ? 2 : 1)) + ' m²';
  const ft2 = m2 / FT2;
  return Math.round(ft2).toLocaleString() + ' sq ft';
}

export function fmtVolume(m3: number, units: Units = currentUnits): string {
  if (units === 'metric') return trimZeros(m3.toFixed(2)) + ' m³';
  const yd = m3 / YD3;
  return trimZeros(yd.toFixed(yd < 10 ? 2 : 1)) + ' cu yd';
}

export function fmtLinear(m: number, units: Units = currentUnits): string {
  if (units === 'metric') return trimZeros(m.toFixed(1)) + ' m';
  return trimZeros((m / FT).toFixed(1)) + ' lin ft';
}

export function lenToDisplay(m: number, units: Units = currentUnits): number {
  return units === 'metric' ? m : m / FT;
}
export function areaToDisplay(m2: number, units: Units = currentUnits): number {
  return units === 'metric' ? m2 : m2 / FT2;
}
export function areaUnitLabel(units: Units = currentUnits) {
  return units === 'metric' ? 'm²' : 'sq ft';
}
export function lenUnitLabel(units: Units = currentUnits) {
  return units === 'metric' ? 'm' : 'ft';
}
export function volUnitLabel(units: Units = currentUnits) {
  return units === 'metric' ? 'm³' : 'cu yd';
}
export function volToDisplay(m3: number, units: Units = currentUnits) {
  return units === 'metric' ? m3 : m3 / YD3;
}

/**
 * Parse a user-typed length into meters. Accepts: 12' 6", 12'6, 12.5', 150", 12ft 6in, 3.5m, 350cm,
 * 3500mm, "12 6" (feet inches), or a bare number in the default unit.
 * Returns null when the text cannot be parsed.
 */
export function parseLength(text: string, units: Units = currentUnits, bareUnit?: 'ft' | 'in' | 'm' | 'cm'): number | null {
  let s = text.trim().toLowerCase().replace(/,/g, '');
  if (!s) return null;
  s = s.replace(/feet|foot/g, "'").replace(/ft/g, "'").replace(/inches|inch|in\b/g, '"').replace(/''/g, '"').replace(/[″”]/g, '"').replace(/[′’]/g, "'");
  let m: RegExpMatchArray | null;
  const num = '(-?\\d*\\.?\\d+(?:\\s+\\d+/\\d+)?|-?\\d+/\\d+)';
  const toNum = (v: string) => {
    v = v.trim();
    const parts = v.split(/\s+/);
    let total = 0;
    for (const p of parts) {
      if (p.includes('/')) {
        const [a, b] = p.split('/').map(Number);
        total += (Math.sign(total) || 1) * (a / b);
      } else total += Number(p);
    }
    return total;
  };
  if ((m = s.match(new RegExp(`^${num}\\s*mm$`)))) return toNum(m[1]) / 1000;
  if ((m = s.match(new RegExp(`^${num}\\s*cm$`)))) return toNum(m[1]) / 100;
  if ((m = s.match(new RegExp(`^${num}\\s*m$`)))) return toNum(m[1]);
  if ((m = s.match(new RegExp(`^${num}\\s*'\\s*(?:${num}\\s*"?)?$`)))) {
    const ft = toNum(m[1]);
    const inch = m[2] ? toNum(m[2]) : 0;
    return (Math.abs(ft) * FT + inch * IN) * (ft < 0 || s.startsWith('-') ? -1 : 1);
  }
  if ((m = s.match(new RegExp(`^${num}\\s*"$`)))) return toNum(m[1]) * IN;
  if ((m = s.match(/^(-?\d+)\s+(\d*\.?\d+)$/)) && units === 'imperial') {
    return Number(m[1]) * FT + Number(m[2]) * IN * (Number(m[1]) < 0 ? -1 : 1);
  }
  if ((m = s.match(new RegExp(`^${num}$`)))) {
    const v = toNum(m[1]);
    const unit = bareUnit ?? (units === 'metric' ? 'm' : 'ft');
    return unit === 'ft' ? v * FT : unit === 'in' ? v * IN : unit === 'cm' ? v / 100 : v;
  }
  return null;
}

export function fmtAngle(deg: number): string {
  return trimZeros(deg.toFixed(1)) + '°';
}

/** Surveyor bearing, e.g. N 45°30'12" E, for a plan direction vector. northDeg = plan north rotation. */
export function fmtBearing(dx: number, dy: number, northDeg = 0): string {
  // azimuth clockwise from north
  let az = (Math.atan2(dx, dy) * 180) / Math.PI - northDeg;
  az = ((az % 360) + 360) % 360;
  let ns = 'N',
    ew = 'E',
    ang = az;
  if (az <= 90) {
    ns = 'N';
    ew = 'E';
    ang = az;
  } else if (az <= 180) {
    ns = 'S';
    ew = 'E';
    ang = 180 - az;
  } else if (az <= 270) {
    ns = 'S';
    ew = 'W';
    ang = az - 180;
  } else {
    ns = 'N';
    ew = 'W';
    ang = 360 - az;
  }
  const d = Math.floor(ang);
  const mFloat = (ang - d) * 60;
  const mi = Math.floor(mFloat);
  const sec = Math.round((mFloat - mi) * 60);
  return `${ns} ${d}°${String(mi).padStart(2, '0')}'${String(sec).padStart(2, '0')}" ${ew}`;
}

export function fmtMoney(v: number): string {
  return v.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}
