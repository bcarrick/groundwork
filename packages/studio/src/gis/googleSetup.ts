// Clear fix hints for Google API failures that need the person to change their Google Cloud setup
// (an API not enabled, billing off, a key restricted to other APIs or to websites). Property Capture
// puts them in its notes, which the capture window lists when it finishes and context.md repeats.

import { inlineText } from './captureReport';

export type GoogleApi = 'Map Tiles API' | 'Maps Static API' | 'Street View Static API';

/** Google's own reason from an error reply: JSON `error.message` / `error_message`, or the plain text. */
export function googleReason(body: string): string {
  const text = body.trim();
  if (!text) return '';
  try {
    const j = JSON.parse(text) as { error?: { message?: string } | string; error_message?: string };
    const m = typeof j.error === 'string' ? j.error : (j.error?.message ?? j.error_message ?? '');
    return inlineText(m, 400);
  } catch {
    return inlineText(text, 400);
  }
}

/** The steps that fix a refused key for one API, as one sentence. */
export function googleSetupSteps(api: GoogleApi): string {
  return (
    `To fix it, open the Google Cloud console for your key's project: under APIs & Services → Library, enable ${api} (billing must be on for the project); ` +
    `then under APIs & Services → Credentials, open your key and, if it has API restrictions, add ${api}, and if it has website (HTTP referrer) restrictions, set Application restrictions to None or IP addresses, because Landscape Logics calls Google from the app, not a web page. Capture again after that.`
  );
}

/**
 * A capture note for a failed Google request. 401 and 403 (and Street View's REQUEST_DENIED) are setup
 * problems and start with "Setup needed:" and the fix; 429 is the quota; anything else is the status.
 */
export function googleFailureNote(what: string, api: GoogleApi, status: number | string | undefined, body = ''): string {
  const reason = googleReason(body);
  const detail = [status, reason].filter((x) => x !== undefined && x !== '').join(': ');
  const paren = detail ? ` (${detail})` : '';
  if (status === 401 || status === 403 || status === 'REQUEST_DENIED') {
    return `Setup needed: Google refused ${what}${paren}. ${googleSetupSteps(api)}`;
  }
  if (status === 429 || status === 'OVER_QUERY_LIMIT') {
    return `Google's ${api} quota is used up for now, so ${what} could not be downloaded${paren}. Try again later, or raise the quota in the Google Cloud console.`;
  }
  if (status === undefined) return `${what[0].toUpperCase()}${what.slice(1)} could not be downloaded (network error).`;
  return `${what[0].toUpperCase()}${what.slice(1)} failed${paren}.`;
}

/** The text of a `data:` URL reply (an error page from Google), or "" when it holds an image. */
export function dataUrlText(dataUrl: string): string {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m || m[1].startsWith('image/')) return '';
  try {
    if (!m[2]) return decodeURIComponent(m[3]);
    const bin = atob(m[3]);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}
