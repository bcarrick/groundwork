// OpenStreetMap Overpass client shared by Property Capture and Load Lot.
//
// Overpass servers do not always answer a failed query with an error status. When busy, rate limited
// or timed out they often send HTTP 200 with an XML (or HTML) page holding a <remark> - even for an
// [out:json] query - and a mirror that drops the POST body answers with an empty XML result. Parsing
// those as JSON gave "Unexpected token '<'" and hid the real reason. This client checks what came back,
// turns server remarks into readable errors, retries busy servers, and tries several mirrors.
import { nativeFetchText } from '@landscapelogics/platform';

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export type OverpassElement = Record<string, any>;

type Fetcher = (
  url: string,
  opts: { method: string; body: string; contentType: string },
) => Promise<{ status: number; text: string }>;

/** Thrown for a reply that a retry (here or at another mirror) may fix. */
class RetryableError extends Error {}

const decodeEntities = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The human-readable part of an Overpass XML/HTML reply: its <remark>, or the error paragraphs of its HTML page. */
export function overpassRemark(text: string): string {
  const remark = /<remark>([\s\S]*?)<\/remark>/i.exec(text);
  if (remark) return decodeEntities(remark[1]).replace(/\s+/g, ' ').trim();
  const strongs = [...text.matchAll(/<p>\s*<strong[^>]*>([\s\S]*?)<\/strong>\s*:?([\s\S]*?)<\/p>/gi)]
    .map((m) => `${m[1]} ${m[2]}`.replace(/<[^>]+>/g, ''))
    .map((s) => decodeEntities(s).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (strongs.length) return strongs.join(' ');
  const title = /<title>([\s\S]*?)<\/title>/i.exec(text);
  if (title) return decodeEntities(title[1]).trim();
  return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
}

const RETRYABLE_REMARK = /timed out|time ?out|rate_limited|too many|too busy|out of memory|try again|dispatcher|load/i;

/** Parse one Overpass reply into elements, or throw a readable error. */
export function parseOverpassReply(status: number, text: string): OverpassElement[] {
  const body = text.trim();
  if (status === 429 || status === 503 || status === 504) {
    throw new RetryableError(`server busy (HTTP ${status})${body.startsWith('<') ? ': ' + overpassRemark(body) : ''}`);
  }
  if (status < 200 || status >= 300) {
    const why = body.startsWith('<') ? overpassRemark(body) : body.slice(0, 160);
    // 400 = the server rejected the query itself; every mirror would say the same.
    if (status === 400) throw new Error(`query rejected (HTTP 400): ${why}`);
    throw new RetryableError(`HTTP ${status}${why ? ': ' + why : ''}`);
  }
  if (body.startsWith('{')) {
    let parsed: { elements?: OverpassElement[]; remark?: string };
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new RetryableError('reply was cut off (incomplete JSON)');
    }
    // A runtime error after the output started arrives as a remark next to partial (or no) elements.
    if (parsed.remark && /error/i.test(parsed.remark)) {
      throw new RetryableError(parsed.remark.replace(/\s+/g, ' ').trim());
    }
    return parsed.elements ?? [];
  }
  if (body.startsWith('<')) {
    const remark = overpassRemark(body);
    if (/<osm[\s>]/i.test(body) && !/<remark>/i.test(body)) {
      throw new RetryableError('server sent XML instead of JSON (it may have dropped the query)');
    }
    throw new (RETRYABLE_REMARK.test(remark) ? RetryableError : Error)(remark || 'server sent an XML/HTML page instead of JSON');
  }
  throw new RetryableError(body ? `unexpected reply: ${body.slice(0, 80)}` : 'empty reply');
}

const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export interface OverpassOptions {
  endpoints?: string[];
  /** Attempts per endpoint for busy / timed-out replies. */
  attempts?: number;
  /** Waits between attempts, ms (index = attempt - 1). */
  backoffMs?: number[];
  fetcher?: Fetcher;
  sleep?: (ms: number) => Promise<void>;
}

/** Run an Overpass QL query ([out:json]) and return its elements. Errors name every server tried and why it failed. */
export async function queryOverpass(query: string, opts: OverpassOptions = {}): Promise<OverpassElement[]> {
  const endpoints = opts.endpoints ?? OVERPASS_ENDPOINTS;
  const attempts = opts.attempts ?? 2;
  const backoff = opts.backoffMs ?? [2500, 6000];
  const fetcher: Fetcher = opts.fetcher ?? ((url, o) => nativeFetchText(url, o));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const failures: string[] = [];
  for (const ep of endpoints) {
    for (let a = 1; a <= attempts; a++) {
      try {
        const res = await fetcher(ep, {
          method: 'POST',
          body: `data=${encodeURIComponent(query)}`,
          contentType: 'application/x-www-form-urlencoded; charset=UTF-8',
        });
        return parseOverpassReply(res.status, res.text);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const retry = e instanceof RetryableError;
        if (msg.startsWith('query rejected')) throw new Error(`OpenStreetMap ${msg}`);
        if (retry && a < attempts) {
          await sleep(backoff[Math.min(a - 1, backoff.length - 1)]);
          continue;
        }
        failures.push(`${host(ep)}: ${msg}`);
        break;
      }
    }
  }
  throw new Error(`no OpenStreetMap server answered (${failures.join('; ')})`);
}
