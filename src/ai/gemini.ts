// In-app design assistant: Gemini through Firebase AI Logic (the Gemini Developer API backend, so no API
// key lives in the app; Firebase App Check protects it). Two jobs:
//   1. planProposals(): read the customer's wishes plus the captured "before" design and write a brief and
//      several proposal options (structured JSON).
//   2. runDesignAgent(): carry out one option, or an edit request, by calling the same design tools the
//      MCP connector uses (runAgentTool), live in the editor. Every change is one undo step.
import { getAI, getGenerativeModel, GoogleAIBackend, type ChatSession, type Part } from 'firebase/ai';
import { app } from '../cloud/firebase';
import { runAgentTool } from '../agent/agentTools';
import { store } from '../app/store';
import { DESIGN_TOOL_DECLARATIONS } from './toolDeclarations';

/** Default model. Override per browser with localStorage['groundwork.aiModel'] (or move it to Remote Config). */
export const DEFAULT_MODEL = 'gemini-4-hydrogen';
const MODEL_KEY = 'groundwork.aiModel';

export function modelName(): string {
  try {
    return localStorage.getItem(MODEL_KEY)?.trim() || DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}

let ai: ReturnType<typeof getAI> | null = null;
function service() {
  ai ??= getAI(app, { backend: new GoogleAIBackend() });
  return ai;
}

// ------------------------------------------------------------------ model fallback
// Each model has its own free daily request pool (in this project: gemini-4-hydrogen 20, gemini-3.8-flash 20,
// gemini-3.5-flash-lite 500). When one runs out, requests move to the next model instead of failing.

/** Tried in this order after the preferred model. Cheapest (and largest free pool) last. */
export const FALLBACK_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const EXHAUSTED_KEY = 'groundwork.aiExhausted';

/** model -> epoch ms when its daily pool resets (remembered across reloads so used-up models are skipped). */
function exhaustedUntil(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(EXHAUSTED_KEY) || '{}') as Record<string, number>;
    return Object.fromEntries(Object.entries(all).filter(([, t]) => t > Date.now()));
  } catch {
    return {};
  }
}

function markExhausted(model: string, err: unknown) {
  const secs = retrySeconds((err as Error)?.message ?? '') ?? 6 * 3600;
  try {
    localStorage.setItem(EXHAUSTED_KEY, JSON.stringify({ ...exhaustedUntil(), [model]: Date.now() + secs * 1000 }));
  } catch {
    /* ignore */
  }
}

/** Models to try, preferred first, skipping those whose daily pool is used up. */
export function modelOrder(): string[] {
  const first = modelName();
  const all = [first, ...FALLBACK_MODELS.filter((m) => m !== first)];
  const out = exhaustedUntil();
  const ready = all.filter((m) => !out[m]);
  // Everything used up: try the one that resets first, so the error shows a real retry time.
  return ready.length ? ready : [...all].sort((a, b) => out[a] - out[b]).slice(0, 1);
}

function isDailyQuota(e: unknown): boolean {
  const msg = (e as Error)?.message ?? '';
  return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(msg) && /per ?day|PerDay/i.test(msg);
}

let lastModel: string | null = null;
/** The model that answered the most recent request. */
export function lastModelUsed(): string {
  return lastModel ?? modelName();
}

/**
 * Run a request on the first model with quota left. On a daily-limit error the model is remembered as used up
 * and the request is retried on the next one. Other errors (including per-minute limits) are thrown as-is.
 */
async function withFallback<T>(call: (model: string, previous: string | null) => Promise<T>, onSwitch?: (from: string, to: string) => void): Promise<T> {
  let lastErr: unknown;
  let previous: string | null = null;
  for (const model of modelOrder()) {
    if (previous) onSwitch?.(previous, model);
    try {
      const r = await call(model, previous);
      lastModel = model;
      return r;
    } catch (e) {
      if (!isDailyQuota(e)) throw e;
      markExhausted(model, e);
      lastErr = e;
      previous = model;
    }
  }
  throw lastErr;
}

/** Turn Firebase AI errors into something a designer can act on. */
export function explainAiError(e: unknown): string {
  const msg = (e as Error)?.message ?? String(e);
  // Every Firebase AI error names its service host, so match on the error status/reason, never the URL.
  const detail = ` (${msg.slice(0, 400)})`;
  if (/appCheck\/|App attestation failed|app check token/i.test(msg)) return 'Firebase App Check rejected the request. Register this browser’s debug token (see the browser console) or set APP_CHECK_SITE_KEY in src/cloud/firebase.ts.' + detail;
  if (/SERVICE_DISABLED|has not been used in project|API has not been enabled/i.test(msg)) return 'Firebase AI Logic is not set up for this project. In the Firebase console open AI Services → AI Logic and click Get started (choose the Gemini Developer API).' + detail;
  if (/\b404\b|NOT_FOUND|is not supported/i.test(msg) && /model/i.test(msg)) return `The model "${modelName()}" is not available. Set a different one with localStorage['${MODEL_KEY}'] and reload.` + detail;
  if (/\b429\b|RESOURCE_EXHAUSTED|quota/i.test(msg)) return quotaMessage(msg);
  return msg;
}

/** Seconds until Gemini accepts requests again, from "Please retry in 3h15m13.06s" or "retryDelay": "11713s". */
function retrySeconds(msg: string): number | null {
  const m = /retry in\s+((?:\d+h)?(?:\d+m(?!s))?(?:[\d.]+s)?)/i.exec(msg);
  if (m && m[1]) {
    const part = (re: RegExp) => Number(re.exec(m[1])?.[1] ?? 0);
    const s = part(/(\d+)h/) * 3600 + part(/(\d+)m(?!s)/) * 60 + part(/([\d.]+)s/);
    if (s > 0) return s;
  }
  const d = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(msg);
  return d ? Number(d[1]) : null;
}

function quotaMessage(msg: string): string {
  const daily = /per ?day|PerDay/i.test(msg);
  const limit = /limit:\s*(\d+)/.exec(msg)?.[1];
  const secs = retrySeconds(msg);
  const perMinute = /per ?minute|PerMinute/i.test(msg);
  const what = daily
    ? `Gemini's daily free limit${limit ? ` (${limit} requests a day)` : ''} is used up.`
    : perMinute
      ? `Gemini's per-minute limit${limit ? ` (${limit} requests a minute)` : ''} was reached.`
      : `Gemini's request limit${limit ? ` (${limit})` : ''} was reached.`;
  let when = daily ? ' Try again tomorrow.' : ' Wait a minute and try again.';
  if (secs) {
    const at = new Date(Date.now() + secs * 1000);
    const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const sameDay = at.toDateString() === new Date().toDateString();
    const wait = secs >= 3600 ? `${Math.floor(secs / 3600)} h ${Math.round((secs % 3600) / 60)} min` : secs >= 90 ? `${Math.round(secs / 60)} min` : `${Math.ceil(secs)} s`;
    when = ` Try again ${secs < 90 ? `in ${wait}` : `after ${time}${sameDay ? '' : ' tomorrow'} (in ${wait})`}.`;
  }
  return `${what}${when}${daily ? ' The Blaze plan removes the daily limit.' : ''}`;
}

// ------------------------------------------------------------------ shared context

const DESIGN_RULES = `You are the design assistant inside Groundwork, a 3D landscape and outdoor living design app used by a landscape company to design for and sell to homeowners.

Coordinates and units
- Plan coordinates use the project's units (feet for imperial, meters for metric). Origin = site center. x = east, y = north. get_design reports the site's x_range and y_range and every object's center and size.
- Points are [x, y]; an optional third number in a path is an arc bulge (0.41 ≈ quarter circle).
- Shapes: {"rect": {"x","y","width","depth"}} centered on x,y, {"circle": {"x","y","radius"}}, or {"points": [[x,y], ...]}.
- Hardscape height is the top surface above grade (patios 0 to 0.15 ft). Object rotation 0 faces south; rotation_deg turns counter-clockwise.

The "before"
- The open design was usually made by Property Capture from the real property: aerial photo, terrain, the house from its footprint, neighbors, and existing trees (marked estimatedExisting). Treat all of that as existing conditions.
- Keep the house, neighbors, property lines and existing trees unless the plan explicitly removes them. Build around them; keep new work inside the lot and off the house footprint and neighbors.

How to work
1. Start from the design summary and the plan image (aerial, house, driveway, yard).
2. Use only catalog ids you were given. Prefer plants hardy in the site's USDA zone.
3. Add hardscape (patios, walks), then structures (pergolas, walls, kitchens, fire features), then planting beds and plants, then furniture and lighting.
4. Check your work against the plan image and fix overlaps or misplacements with update_object or delete_objects.
5. Finish with a short plain-language summary (what you added, where, approximate cost). Do not ask questions; make sensible professional choices.`;

// ------------------------------------------------------------------ 1. proposal planning

export type Tier = 'good' | 'better' | 'best' | 'custom';

export interface ProposalOption {
  tier: Tier;
  name: string;
  summary: string;
  scope: string[];
  budget: number;
}

export interface ProposalPlan {
  brief: string;
  options: ProposalOption[];
}

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    brief: { type: 'string', description: "2-4 sentence design brief restating the client's goals, constraints, style and budget." },
    options: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tier: { type: 'string', enum: ['good', 'better', 'best', 'custom'] },
          name: { type: 'string', description: 'short option name, e.g. "Patio Retreat"' },
          summary: { type: 'string', description: 'one sentence for the client' },
          scope: { type: 'array', items: { type: 'string' }, description: '4-10 concrete build items with sizes, materials and locations relative to the house' },
          budget: { type: 'number', description: 'target installed cost in USD' },
        },
        required: ['tier', 'name', 'summary', 'scope', 'budget'],
      },
    },
  },
  required: ['brief', 'options'],
} as const;

export interface PlanInput {
  customerInput: string;
  tiers: Tier[];
  budget?: string;
  zone?: number;
}

/** Ask Gemini for a brief and one option per requested tier, using the design summary and plan image. */
export async function planProposals(input: PlanInput): Promise<ProposalPlan> {
  const planModel = (model: string) =>
    getGenerativeModel(service(), {
      model,
      systemInstruction: DESIGN_RULES,
      generationConfig: { responseMimeType: 'application/json', responseSchema: PLAN_SCHEMA as any },
    });
  const design = await runAgentTool('get_design', {});
  const parts: Part[] = [
    {
      type: 'text',
      text: [
        'Write proposal options for this property. Do not edit anything yet; another step will build each option.',
        `Options wanted (one each, in this order): ${input.tiers.join(', ')}. Good is the essential scope, Better adds comfort and features, Best is the full vision. Custom follows the client's request exactly.`,
        input.budget ? `Client budget: ${input.budget}. Keep "better" near the budget, "good" below it, "best" may go above.` : '',
        input.zone ? `USDA zone: ${input.zone}.` : '',
        `Customer input (from the site visit / client conversation):\n"""${input.customerInput.trim() || '(none given: propose a balanced backyard upgrade)'}"""`,
        `Current design (the "before"):\n${design.text}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ];
  try {
    const plan = await runAgentTool('render_plan', { width: 1024, height: 1024 });
    if (plan.image) parts.push({ type: 'text', text: 'Site plan with the aerial photo:' }, { type: 'inlineData', inlineData: { mimeType: plan.image.mimeType, data: plan.image.data } });
  } catch {
    /* the plan image is helpful, not required */
  }
  const res = await withFallback((model) => planModel(model).generateContent(parts));
  const text = res.response.text();
  const parsed = JSON.parse(text) as ProposalPlan;
  if (!parsed?.options?.length) throw new Error('Gemini returned no options. Try adding more detail to the customer input.');
  return parsed;
}

// ------------------------------------------------------------------ 2. design agent (function calling)

export type AgentEvent =
  | { kind: 'tool'; name: string; args: unknown }
  | { kind: 'tool-result'; name: string; ok: boolean; text: string }
  | { kind: 'text'; text: string };

export interface AgentRun {
  instructions: string;
  onEvent?: (e: AgentEvent) => void;
  signal?: AbortSignal;
  /** model turns before stopping (each turn may call several tools) */
  maxTurns?: number;
}

// Request-efficient builds. The free tier counts requests, not tokens, so instead of one request per tool
// round trip (20-40 per option) Gemini gets everything up front (design, plan image, catalog digest, tool
// reference) and answers with the whole ordered list of edits. The app runs them, then sends one review
// (errors, quantities, fresh plan image) for corrections. About 2-3 requests per option.

/** Tools Gemini may put in a batch. Read-only tools are run by the app and their results sent along. */
const EDIT_TOOLS = ['add_object', 'add_opening', 'place_plants', 'place_items', 'update_object', 'delete_objects', 'set_terrain', 'set_environment'];

const BATCH_SCHEMA = {
  type: 'object',
  properties: {
    actions: {
      type: 'array',
      description: 'Edits to run in order.',
      items: {
        type: 'object',
        properties: {
          tool: { type: 'string', enum: EDIT_TOOLS },
          args_json: { type: 'string', description: 'The tool arguments as a JSON object string, following the tool reference.' },
        },
        required: ['tool', 'args_json'],
      },
    },
    done: { type: 'boolean', description: 'true when the design is complete and needs no more edits' },
    summary: { type: 'string', description: 'plain-language summary for the designer: what was added, where, approximate cost' },
  },
  required: ['actions', 'done', 'summary'],
} as const;

/** Tool reference for the prompt, generated from the same declarations the MCP-equivalent tools use. */
function toolReference(): string {
  return DESIGN_TOOL_DECLARATIONS.filter((d) => EDIT_TOOLS.includes(d.name))
    .map((d) => `${d.name}: ${d.description}\n  args: ${JSON.stringify((d.parameters as any)?.properties ?? {})}`)
    .join('\n');
}

/** Compact catalog so Gemini never spends a request searching for ids. Plants are filtered to the site's zone. */
async function catalogDigest(zone?: number | null): Promise<string> {
  const [{ PLANTS }, { MATERIALS }, { ITEMS }] = await Promise.all([import('../plants/catalog'), import('../materials/catalog'), import('../items/catalog')]);
  const plants = PLANTS.filter((p) => !zone || (zone >= p.zones[0] && zone <= p.zones[1]));
  const group = <T,>(list: T[], cat: (t: T) => string, line: (t: T) => string) => {
    const m = new Map<string, string[]>();
    for (const t of list) m.set(cat(t), [...(m.get(cat(t)) ?? []), line(t)]);
    return [...m].map(([c, l]) => `[${c}] ${l.join('; ')}`).join('\n');
  };
  return [
    `PLANTS${zone ? ` (hardy in zone ${zone})` : ''} — id=common name:`,
    group(plants, (p) => p.category, (p) => `${p.id}=${p.common}`),
    'MATERIALS — id=name:',
    group(MATERIALS, (m) => m.category, (m) => `${m.id}=${m.name}`),
    'ITEMS — id=name:',
    group(ITEMS, (i) => i.category, (i) => `${i.id}=${i.name}`),
  ].join('\n');
}

function imagePart(img?: { data: string; mimeType: string }): Part[] {
  return img ? [{ type: 'inlineData', inlineData: { mimeType: img.mimeType, data: img.data } }] : [];
}

async function planImage(): Promise<Part[]> {
  try {
    return imagePart((await runAgentTool('render_plan', { width: 1024, height: 1024 })).image);
  } catch {
    return [];
  }
}

/** Build or edit the open design with Gemini in a few batched requests. Returns its summary. */
export async function runDesignAgent(run: AgentRun): Promise<string> {
  if (store.get().screen !== 'editor') throw new Error('Open a project first.');
  const startChat = (model: string, history: Awaited<ReturnType<ChatSession['getHistory']>> = []) =>
    getGenerativeModel(service(), {
      model,
      systemInstruction: DESIGN_RULES,
      generationConfig: { responseMimeType: 'application/json', responseSchema: BATCH_SCHEMA as any },
    }).startChat({ history });
  let chat: ChatSession | null = null;
  let chatModel = '';
  // History as of the last successful reply. A ChatSession whose last send failed rethrows that error from
  // getHistory(), so the conversation is carried to the next model from this copy, never from the failed chat.
  let history: Awaited<ReturnType<ChatSession['getHistory']>> = [];
  // Send on the current model; if its daily pool runs out, continue the same conversation on the next model.
  const send = (parts: Part[]) =>
    withFallback(
      async (model) => {
        if (!chat || chatModel !== model) {
          chat = startChat(model, history);
          chatModel = model;
        }
        const res = await chat.sendMessage(parts);
        history = await chat.getHistory();
        return res;
      },
      (from, to) => run.onEvent?.({ kind: 'text', text: `${from} reached its daily limit; continuing with ${to}.` }),
    );
  const reviews = run.maxTurns ?? 2;
  const stop = () => {
    if (run.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
  };

  run.onEvent?.({ kind: 'tool', name: 'get_design', args: {} });
  const design = await runAgentTool('get_design', {});
  run.onEvent?.({ kind: 'tool', name: 'render_plan', args: {} });
  let msg: Part[] = [
    {
      type: 'text',
      text: [
        'Return the complete list of edits for this task in one reply, in build order (hardscape, structures, beds, plants, furniture, lighting). Use only ids from the catalog below. Prefer few, larger actions (one place_plants with many positions, not one per plant). New objects get ids you cannot know yet, so do not reference them; you will get a review step with the new ids. Set done=true only if nothing else is needed.',
        `TASK:\n${run.instructions}`,
        `CURRENT DESIGN:\n${design.text}`,
        `TOOL REFERENCE (args_json must match these):\n${toolReference()}`,
        await catalogDigest(store.get().project.site.zone),
        'The site plan image with the aerial photo follows.',
      ].join('\n\n'),
    },
    ...(await planImage()),
  ];

  let summary = '';
  for (let round = 0; round <= reviews; round++) {
    stop();
    run.onEvent?.({ kind: 'text', text: round === 0 ? 'Planning the full build…' : `Reviewing the result (pass ${round})…` });
    const res = await send(msg);
    const out = JSON.parse(res.response.text()) as { actions: { tool: string; args_json: string }[]; done: boolean; summary: string };
    summary = out.summary || summary;
    const errors: string[] = [];
    for (const [i, a] of (out.actions ?? []).entries()) {
      stop();
      let args: unknown = {};
      try {
        args = JSON.parse(a.args_json || '{}');
      } catch {
        errors.push(`#${i + 1} ${a.tool}: args_json is not valid JSON`);
        continue;
      }
      run.onEvent?.({ kind: 'tool', name: a.tool, args });
      try {
        if (!EDIT_TOOLS.includes(a.tool)) throw new Error(`${a.tool} is not allowed in a batch`);
        await runAgentTool(a.tool, args);
      } catch (e) {
        const text = (e as Error).message;
        errors.push(`#${i + 1} ${a.tool}: ${text}`);
        run.onEvent?.({ kind: 'tool-result', name: a.tool, ok: false, text });
      }
    }
    if ((out.done && !errors.length) || round === reviews || !out.actions?.length) break;
    run.onEvent?.({ kind: 'tool', name: 'get_quantities', args: {} });
    const [now, qty] = [await runAgentTool('get_design', {}), await runAgentTool('get_quantities', {})];
    msg = [
      {
        type: 'text',
        text: [
          `Ran ${out.actions.length} edits.${errors.length ? ` These failed:\n${errors.join('\n')}` : ' All succeeded.'}`,
          `DESIGN NOW (with the new ids):\n${now.text}`,
          `QUANTITIES AND COST:\n${qty.text}`,
          'Check the plan image below for overlaps, misplacements, things off the lot or on the house, and the budget. Return only the corrective edits (update_object / delete_objects / additions), or done=true with an empty list and the final summary.',
        ].join('\n\n'),
      },
      ...(await planImage()),
    ];
  }
  return summary || 'Done.';
}

/** Instructions for building one proposal option on a copy of the "before". */
export function optionInstructions(plan: ProposalPlan, opt: ProposalOption, customerInput: string): string {
  return [
    `Build this proposal option on the open design (a copy of the client's "before").`,
    `Design brief: ${plan.brief}`,
    `Customer input:\n"""${customerInput.trim()}"""`,
    `Option: ${opt.name} (${opt.tier}). ${opt.summary}`,
    `Target installed cost: about $${Math.round(opt.budget).toLocaleString()}.`,
    `Scope:\n${opt.scope.map((s) => `- ${s}`).join('\n')}`,
  ].join('\n\n');
}
