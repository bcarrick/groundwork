// Checks the shape and size of what the web Studio sends for a design request, before anything reaches Gemini.
import { HttpsError } from 'firebase-functions/v2/https';
import { DESIGN_MODELS } from './model.js';

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
export interface Content {
  role: 'user' | 'model';
  parts: Part[];
}

export interface DesignRequest {
  model: string;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
  thinking: boolean;
  contents: Content[];
}

/** Total request size the function accepts (text plus base64 images). A 1024 px plan image is about 1-2 MB. */
export const MAX_REQUEST_BYTES = 8_000_000;
export const MAX_TURNS = 40;
export const MAX_SYSTEM_BYTES = 40_000;
export const MAX_SCHEMA_BYTES = 20_000;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const bad = (why: string) => new HttpsError('invalid-argument', why);

export function validateDesignRequest(data: unknown): DesignRequest {
  if (!data || typeof data !== 'object') throw bad('Missing request.');
  const d = data as Record<string, unknown>;
  const model = typeof d.model === 'string' ? d.model : '';
  if (!DESIGN_MODELS.includes(model)) throw bad(`The model "${model}" is not available here.`);
  const systemInstruction = typeof d.systemInstruction === 'string' ? d.systemInstruction : '';
  if (!systemInstruction || Buffer.byteLength(systemInstruction) > MAX_SYSTEM_BYTES) throw bad('Missing or oversized instructions.');
  const responseSchema = d.responseSchema;
  if (!responseSchema || typeof responseSchema !== 'object' || Array.isArray(responseSchema)) throw bad('Missing response schema.');
  if (Buffer.byteLength(JSON.stringify(responseSchema)) > MAX_SCHEMA_BYTES) throw bad('Response schema is too large.');
  if (!Array.isArray(d.contents) || !d.contents.length) throw bad('Nothing to send.');
  if (d.contents.length > MAX_TURNS) throw bad('This conversation is too long.');
  let bytes = Buffer.byteLength(systemInstruction);
  const contents: Content[] = d.contents.map((c: unknown) => {
    const turn = c as Record<string, unknown>;
    if (turn?.role !== 'user' && turn?.role !== 'model') throw bad('Each turn needs role user or model.');
    if (!Array.isArray(turn.parts) || !turn.parts.length) throw bad('Each turn needs parts.');
    const parts: Part[] = turn.parts.map((p: unknown) => {
      const part = p as Record<string, unknown>;
      if (typeof part?.text === 'string') {
        bytes += Buffer.byteLength(part.text);
        return { text: part.text };
      }
      const inline = part?.inlineData as Record<string, unknown> | undefined;
      if (inline && typeof inline.mimeType === 'string' && typeof inline.data === 'string' && IMAGE_TYPES.includes(inline.mimeType)) {
        bytes += inline.data.length;
        return { inlineData: { mimeType: inline.mimeType, data: inline.data } };
      }
      throw bad('Only text and PNG, JPEG or WebP image parts are accepted.');
    });
    return { role: turn.role, parts };
  });
  if (contents[contents.length - 1].role !== 'user') throw bad('The last turn must be the user.');
  if (bytes > MAX_REQUEST_BYTES) throw bad('This request is too large.');
  return { model, systemInstruction, responseSchema: responseSchema as Record<string, unknown>, thinking: d.thinking === true, contents };
}
