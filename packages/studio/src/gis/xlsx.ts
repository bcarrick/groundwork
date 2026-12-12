// Survey points from an Excel workbook (.xlsx), as Landscape Logics for Mac reads them (SurveyWorkbook.swift there): the
// first visible worksheet's cells, with formulas read from their saved results. The rows then go through the same
// survey parser as CSV and TSV files. Pure: no DOM, so it runs in the browser, Tauri and the unit tests.
import { unzipSync, strFromU8 } from 'fflate';

const MAX_PART = 60_000_000;

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k === 'apos') return "'";
    const code = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : '';
  });
}

/** An element's attributes, ignoring namespace prefixes. */
function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    const name = m[1].includes(':') ? m[1].split(':').pop()! : m[1];
    out[name] = decode(m[3] ?? m[4] ?? '');
  }
  return out;
}

/** Text of <t> runs in a string item, leaving out phonetic (<rPh>) runs, as Excel shows it. */
function richText(xml: string): string {
  const visible = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
  let out = '';
  for (const m of visible.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)) out += decode(m[1]);
  return out;
}

/** "AB12" → 27 (zero-based column), or null. */
function column(ref: string): number | null {
  const letters = /^[A-Z]{1,3}/.exec(ref)?.[0];
  if (!letters) return null;
  let v = 0;
  for (const ch of letters) v = v * 26 + ch.charCodeAt(0) - 64;
  return v - 1;
}

function safePath(name: string): boolean {
  return name.split('/').every((part) => part !== '' && part !== '.' && part !== '..' && /^[A-Za-z0-9._-]+$/.test(part));
}

/** The first visible worksheet's rows (blank rows left out), each a list of cell texts. */
export function xlsxRows(bytes: Uint8Array): string[][] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name.startsWith('xl/') && f.originalSize <= MAX_PART });
  } catch {
    throw new Error('That isn’t a readable Excel workbook (.xlsx).');
  }
  const part = (name: string) => {
    if (!safePath(name)) throw new Error('The workbook contains an invalid worksheet path.');
    const f = files[name];
    if (!f) throw new Error(`Couldn’t read ${name} in the workbook.`);
    return strFromU8(f);
  };
  const book = part('xl/workbook.xml');
  const rels = part('xl/_rels/workbook.xml.rels');
  const sheet = [...book.matchAll(/<(?:\w+:)?sheet\b[^>]*\/?>/g)].map((m) => attrs(m[0])).find((a) => !a.state || a.state === 'visible');
  if (!sheet?.id) throw new Error('The workbook has no visible worksheet.');
  const rel = [...rels.matchAll(/<(?:\w+:)?Relationship\b[^>]*\/?>/g)].map((m) => attrs(m[0])).find((a) => a.Id === sheet.id);
  if (!rel?.Target || rel.TargetMode === 'External') throw new Error('Couldn’t locate the workbook’s first worksheet.');
  const path = rel.Target.startsWith('/') ? rel.Target.slice(1) : 'xl/' + rel.Target;
  const shared = files['xl/sharedStrings.xml'] ? [...part('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => richText(m[1])) : [];
  const data = /<(?:\w+:)?sheetData\b[^>]*>([\s\S]*?)<\/(?:\w+:)?sheetData>/.exec(part(path))?.[1] ?? '';

  const rows: string[][] = [];
  for (const row of data.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const values: string[] = [];
    for (const cell of row[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const a = attrs(cell[1]);
      const body = cell[2] ?? '';
      const index = (a.r ? column(a.r) : null) ?? values.length;
      if (index >= 16384) throw new Error('Invalid worksheet column reference.');
      const cached = decode(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1] ?? '');
      let value: string;
      if (a.t === 's') {
        const i = Number(cached);
        if (!Number.isInteger(i) || i < 0 || i >= shared.length) throw new Error('The workbook contains an invalid shared string.');
        value = shared[i];
      } else if (a.t === 'inlineStr') value = richText(body);
      else value = cached;
      while (values.length <= index) values.push('');
      values[index] = value;
    }
    if (values.some((v) => v !== '')) rows.push(values);
  }
  return rows;
}

/** The rows as tab-separated text, for the survey parser. */
export const xlsxSurveyText = (bytes: Uint8Array) => xlsxRows(bytes).map((r) => r.join('\t')).join('\n');
