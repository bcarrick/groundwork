// In-app design assistant: Gemini through Firebase AI Logic (the Gemini Developer API backend, so no API
// key lives in the app; Firebase App Check protects it). Two jobs:
//   1. planProposals(): read the customer's wishes plus the captured "before" design and write a brief and
//      several proposal options (structured JSON).
//   2. runDesignAgent(): carry out one option, or an edit request, by calling the same design tools the
//      MCP connector uses (runAgentTool), live in the editor. Every change is one undo step.
import { getAI, getGenerativeModel, GoogleAIBackend, type FunctionCall, type FunctionResponsePart, type GenerativeModel, type Part } from 'firebase/ai';
import { app } from '../cloud/firebase';
import { runAgentTool } from '../agent/agentTools';
import { store } from '../app/store';
import { DESIGN_TOOL_DECLARATIONS, DESIGN_TOOL_NAMES } from './toolDeclarations';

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

/** Turn Firebase AI errors into something a designer can act on. */
export function explainAiError(e: unknown): string {
  const msg = (e as Error)?.message ?? String(e);
  if (/app.?check|attestation|appCheck/i.test(msg)) return 'Firebase App Check rejected the request. Register this browser’s debug token (see the browser console) or set APP_CHECK_SITE_KEY in src/cloud/firebase.ts.';
  if (/api.*not.*(enabled|been used)|SERVICE_DISABLED|firebasevertexai|firebaseml/i.test(msg)) return 'Firebase AI Logic is not set up for this project. In the Firebase console open AI Services → AI Logic and click Get started (choose the Gemini Developer API).';
  if (/not found|404|is not supported/i.test(msg) && /model/i.test(msg)) return `The model "${modelName()}" is not available. Set a different one with localStorage['${MODEL_KEY}'] and reload.`;
  if (/quota|429|RESOURCE_EXHAUSTED/i.test(msg)) return 'Gemini quota reached. Wait a minute and try again, or upgrade the Firebase project to the Blaze plan.';
  return msg;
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
1. Call get_design first. Optionally render_plan to see the aerial and where the house, driveway and yard are.
2. Look up every plant, item and material id with search_catalog before using it. Prefer plants hardy in the site's USDA zone.
3. Add hardscape (patios, walks), then structures (pergolas, walls, kitchens, fire features), then planting beds and plants, then furniture and lighting.
4. Check your work with render_plan once or twice and fix overlaps or misplacements with update_object or delete_objects.
5. Finish with get_quantities and a short plain-language summary (what you added, where, approximate cost). Do not ask questions; make sensible professional choices.`;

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
  const model = getGenerativeModel(service(), {
    model: modelName(),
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
  const res = await model.generateContent(parts);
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

function designModel(): GenerativeModel {
  return getGenerativeModel(service(), {
    model: modelName(),
    systemInstruction: DESIGN_RULES,
    tools: [{ functionDeclarations: DESIGN_TOOL_DECLARATIONS }],
  });
}

async function runCall(call: FunctionCall, onEvent: AgentRun['onEvent'], withImages: boolean): Promise<FunctionResponsePart> {
  onEvent?.({ kind: 'tool', name: call.name, args: call.args });
  try {
    if (!DESIGN_TOOL_NAMES.includes(call.name)) throw new Error(`Unknown tool ${call.name}`);
    const r = await runAgentTool(call.name, call.args ?? {});
    onEvent?.({ kind: 'tool-result', name: call.name, ok: true, text: r.text });
    return {
      type: 'functionResponse',
      functionResponse: {
        id: call.id,
        name: call.name,
        response: { result: r.text },
        ...(withImages && r.image ? { parts: [{ type: 'inlineData', inlineData: { mimeType: r.image.mimeType, data: r.image.data } }] } : {}),
      },
    };
  } catch (e) {
    const text = (e as Error).message;
    onEvent?.({ kind: 'tool-result', name: call.name, ok: false, text });
    return { type: 'functionResponse', functionResponse: { id: call.id, name: call.name, response: { error: text } } };
  }
}

/** Let Gemini edit the open design with the design tools until it stops calling them. Returns its summary. */
export async function runDesignAgent(run: AgentRun): Promise<string> {
  if (store.get().screen !== 'editor') throw new Error('Open a project first.');
  const chat = designModel().startChat();
  const maxTurns = run.maxTurns ?? 40;
  let withImages = true;
  let res = await chat.sendMessage(run.instructions);
  for (let turn = 0; turn < maxTurns; turn++) {
    if (run.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const said = res.response.text?.() ?? '';
    const calls = res.response.functionCalls() ?? [];
    if (said.trim() && calls.length) run.onEvent?.({ kind: 'text', text: said.trim() });
    if (!calls.length) return said.trim() || 'Done.';
    const replies: FunctionResponsePart[] = [];
    for (const c of calls) {
      if (run.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      replies.push(await runCall(c, run.onEvent, withImages));
    }
    try {
      res = await chat.sendMessage(replies);
    } catch (e) {
      // Older models reject images inside function responses; continue without them.
      if (!withImages || !replies.some((r) => r.functionResponse.parts)) throw e;
      withImages = false;
      res = await chat.sendMessage(replies.map((r) => ({ ...r, functionResponse: { ...r.functionResponse, parts: undefined } })));
    }
  }
  return 'Stopped after the step limit. Review the design and ask for any remaining changes.';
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
