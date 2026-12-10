// The assistant tool lists against the connector (mcp/server.mjs), which is what Claude, ChatGPT and Gemini
// (Antigravity) see. The in-app Gemini assistant (src/ai/toolDeclarations.ts) mirrors it with simpler types, and
// every tool call runs through src/agent/agentTools.ts. These tests fail when the lists drift apart or a tool
// offers an option its code never reads. Needs `npm install` in mcp/ (skipped otherwise).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DESIGN_TOOL_DECLARATIONS } from '../../src/ai/toolDeclarations';

type Schema = { type?: string | string[]; enum?: string[]; properties?: Record<string, Schema>; items?: Schema; required?: string[] };
type Tool = { name: string; inputSchema: Schema };

const root = new URL('../../', import.meta.url);
const skip = existsSync(new URL('../../mcp/node_modules/', root)) ? false : 'run npm install in mcp/ first';
const connector = skip ? null : import('../../../../mcp/list-tools.mjs').then((m: any) => m.listConnectorTools() as Promise<{ tools: Tool[] }>);

// Tools the in-app assistant leaves out. The header of toolDeclarations.ts explains all but set_site.
const NOT_IN_APP = ['new_project', 'set_site', 'load_lot_from_address', 'save_project', 'export_ar', 'undo'];

const types = (s: Schema) => (Array.isArray(s.type) ? s.type : s.type ? [s.type] : []);

/** Problems with a Gemini schema `g` that mirrors the connector schema `c` at `at`. */
function compare(g: Schema, c: Schema, at: string, problems: string[]) {
  const gt = types(g)[0];
  if (gt && !types(c).includes(gt)) problems.push(`${at}: Gemini says ${gt}, the connector says ${types(c).join('|') || 'nothing'}`);
  if (g.enum && !g.enum.every((v) => c.enum?.includes(v))) problems.push(`${at}: Gemini allows ${g.enum.filter((v) => !c.enum?.includes(v)).join(', ')}, the connector doesn't`);
  if (g.items && c.items) compare(g.items, c.items, `${at}[]`, problems);
  for (const [k, v] of Object.entries(g.properties ?? {})) {
    if (!c.properties?.[k]) problems.push(`${at}.${k}: not a connector option`);
    else compare(v, c.properties[k], `${at}.${k}`, problems);
  }
}

test('the in-app Gemini tools mirror the connector', { skip }, async () => {
  const tools = new Map((await connector!).tools.map((t) => [t.name, t]));
  const declared = DESIGN_TOOL_DECLARATIONS.map((d) => d.name);
  assert.deepEqual([...tools.keys()].filter((n) => !declared.includes(n)), NOT_IN_APP, 'tools left out of the in-app assistant');
  const problems: string[] = [];
  for (const d of DESIGN_TOOL_DECLARATIONS) {
    const tool = tools.get(d.name);
    if (!tool) {
      problems.push(`${d.name}: not a connector tool`);
      continue;
    }
    const params = (d.parameters ?? {}) as Schema;
    compare(params, tool.inputSchema, d.name, problems);
    for (const r of tool.inputSchema.required ?? []) if (!params.required?.includes(r)) problems.push(`${d.name}: the connector requires ${r}; Gemini doesn't`);
  }
  assert.deepEqual(problems, []);
});

test('every tool and option the connector offers is handled by agentTools.ts', { skip }, async () => {
  const code = readFileSync(new URL('src/agent/agentTools.ts', root), 'utf8');
  const options = (s: Schema): string[] => Object.entries(s.properties ?? {}).flatMap(([k, v]) => [k, ...options(v)]);
  const problems: string[] = [];
  for (const tool of (await connector!).tools) {
    if (!new RegExp(`\\n  ${tool.name}: (async )?\\(`).test(code)) problems.push(`${tool.name}: no handler`);
    for (const o of options(tool.inputSchema)) if (!new RegExp(`\\b${o}\\b`).test(code)) problems.push(`${tool.name}.${o}: never read`);
  }
  assert.deepEqual(problems, []);
});
