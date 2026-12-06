// AI Design dialog (Gemini via Firebase AI Logic).
//   Proposals: customer input → Gemini drafts a brief and Good / Better / Best options → you edit them → each
//              option is built on its own copy of the "before" (the captured design stays untouched), live in
//              the editor, saved as a linked design option for the same client.
//   Edit:      a plain request ("move the patio 4 ft east, add a fire pit") applied to the open design.
import { useEffect, useRef, useState } from 'react';
import { Sparkles, Square, Check, AlertTriangle, Wrench, FolderOpen } from 'lucide-react';
import { store, useStore } from '../app/store';
import { flushSave, duplicateProjectAsOption, loadProject } from '../app/persistence';
import { getClient } from '../crm/clients';
import { uid } from '../lib/random';
import { Modal } from '../ui/Dialogs';
import { Markdown } from './Markdown';
import { Button, Segmented, TextInput, Toggle } from '../ui/kit';
import { planProposals, runDesignAgent, optionInstructions, explainAiError, isBillingError, lastModelUsed, modelOrder, BUILD_MODEL, type ProposalPlan, type Tier, type AgentEvent } from './gemini';
import { captureBriefForProject } from './captureBrief';

type Mode = 'proposals' | 'edit';
type Phase = 'input' | 'planning' | 'review' | 'building' | 'done';

const TIER_LABEL: Record<Tier, string> = { good: 'Good', better: 'Better', best: 'Best', custom: 'Custom' };
const TOOL_LABEL: Record<string, string> = {
  get_design: 'Reading the design',
  search_catalog: 'Searching the catalog',
  add_object: 'Adding',
  add_opening: 'Adding a door/window',
  place_plants: 'Planting',
  place_items: 'Placing objects',
  update_object: 'Adjusting',
  delete_objects: 'Removing',
  set_terrain: 'Shaping terrain',
  set_environment: 'Setting the scene',
  render_plan: 'Checking the plan',
  render_3d: 'Checking in 3D',
  get_quantities: 'Pricing it out',
};

function describeCall(name: string, args: any): string {
  const base = TOOL_LABEL[name] ?? name;
  if (name === 'add_object') return `${base} ${args?.name || args?.kind || args?.type || ''}`.trim();
  if (name === 'place_plants') return `${base} ${args?.species ?? ''}`.trim();
  if (name === 'place_items') return `${base}: ${args?.item ?? ''}`.trim();
  if (name === 'search_catalog') return `${base} (${args?.catalog}${args?.query ? `: ${args.query}` : ''})`;
  return base;
}

interface LogLine {
  id: number;
  text: string;
  tone: 'info' | 'ok' | 'err' | 'say';
}
interface BuiltOption {
  id: string;
  name: string;
  summary: string;
  error?: string;
}

export function AiDesignDialog({ onClose, initialMode }: { onClose: () => void; initialMode?: Mode }) {
  const project = useStore((s) => s.project);
  const [mode, setMode] = useState<Mode>(initialMode ?? 'proposals');
  const [phase, setPhase] = useState<Phase>('input');
  const [input, setInput] = useState('');
  const [tiers, setTiers] = useState<Record<Tier, boolean>>({ good: true, better: true, best: true, custom: false });
  const [plan, setPlan] = useState<ProposalPlan | null>(null);
  const [include, setInclude] = useState<boolean[]>([]);
  const [log, setLog] = useState<LogLine[]>([]);
  const [built, setBuilt] = useState<BuiltOption[]>([]);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const abort = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  const beforeName = useRef(project.name);

  // Start from what the CRM already knows about the client.
  useEffect(() => {
    let live = true;
    void (async () => {
      const crm = project.crm;
      const cli = crm?.clientId ? await getClient(crm.clientId) : null;
      const lines = [
        project.info.notes?.trim(),
        cli?.notes?.trim() && cli.notes.trim() !== project.info.notes?.trim() ? cli.notes.trim() : '',
        (crm?.revisions ?? []).filter((r) => !r.done).map((r) => `- ${r.text}`).join('\n'),
      ].filter(Boolean);
      if (live && lines.length) setInput((v) => v || lines.join('\n\n'));
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log]);

  const budget = project.crm?.budgetRange || (project.crm?.budgetTarget ? `$${project.crm.budgetTarget.toLocaleString()}` : '');
  const pickedTiers = (Object.keys(tiers) as Tier[]).filter((t) => tiers[t]);
  const busy = phase === 'planning' || phase === 'building';

  const push = (text: string, tone: LogLine['tone'] = 'info') => setLog((l) => [...l.slice(-300), { id: nextId.current++, text, tone }]);
  const onEvent = (e: AgentEvent) => {
    if (e.kind === 'tool') push(describeCall(e.name, e.args));
    else if (e.kind === 'tool-result' && !e.ok) push(`${e.name}: ${e.text}`, 'err');
    else if (e.kind === 'text') push(e.text, 'say');
  };

  const fail = (e: unknown, back: Phase) => {
    if ((e as Error)?.name === 'AbortError') {
      push('Stopped.', 'err');
      setPhase(back === 'input' && built.length ? 'done' : back);
      return;
    }
    setError(explainAiError(e));
    setPhase(back);
  };

  // ---- proposals: step 1, plan
  const makePlan = async () => {
    setError('');
    setPhase('planning');
    setStatus('Reading the property and the customer input…');
    try {
      const p = await planProposals({ customerInput: input, tiers: pickedTiers, budget, zone: project.site.zone ?? undefined, captureBrief: captureBriefForProject(project) });
      setPlan(p);
      setInclude(p.options.map(() => true));
      setPhase('review');
    } catch (e) {
      fail(e, 'input');
    }
  };

  // ---- proposals: step 2, build each option on a copy of the before
  const buildOptions = async () => {
    if (!plan) return;
    setError('');
    setBuilt([]);
    setLog([]);
    setPhase('building');
    const ctl = (abort.current = new AbortController());
    try {
      await flushSave();
      const before = store.get().project;
      beforeName.current = before.name;
      const chosen = plan.options.filter((_, i) => include[i]);
      for (const [i, opt] of chosen.entries()) {
        if (ctl.signal.aborted) break;
        setStatus(`Building option ${i + 1} of ${chosen.length}: ${opt.name}`);
        push(`— ${TIER_LABEL[opt.tier]}: ${opt.name} —`, 'ok');
        const copy = await duplicateProjectAsOption(before.id, {
          name: `${before.name} – ${opt.name}`,
          optionTier: opt.tier === 'custom' ? '' : opt.tier,
          optionLabel: `${TIER_LABEL[opt.tier]} · ${opt.name}`,
        });
        if (!copy) throw new Error('Could not copy the design. Save it and try again.');
        store.loadProject(copy);
        try {
          const summary = await runDesignAgent({ instructions: optionInstructions(plan, opt, input), budget: opt.budget, onEvent, signal: ctl.signal });
          push(summary, 'say');
          store.update(
            (d) => {
              if (!d.crm) return;
              d.crm.activities = [
                { id: uid('act'), date: Date.now(), kind: 'revision', text: `AI (${lastModelUsed()}) built "${opt.name}" from "${before.name}". ${summary.slice(0, 400)}` },
                ...(d.crm.activities ?? []),
              ];
              d.info.notes = [d.info.notes, `${opt.name}: ${opt.summary}\n${opt.scope.map((s) => `• ${s}`).join('\n')}`].filter(Boolean).join('\n\n');
            },
            { history: false },
          );
          setBuilt((b) => [...b, { id: copy.id, name: copy.name, summary }]);
        } catch (e) {
          if ((e as Error)?.name === 'AbortError') throw e;
          const msg = explainAiError(e);
          push(msg, 'err');
          setBuilt((b) => [...b, { id: copy.id, name: copy.name, summary: '', error: msg }]);
          // Billing, quota, App Check and setup errors will fail every remaining option the same way: stop here.
          if (isBillingError(e) || /\b429\b|RESOURCE_EXHAUSTED|quota|appCheck\/|App attestation|SERVICE_DISABLED/i.test((e as Error)?.message ?? '')) {
            const left = chosen.length - i - 1;
            if (left > 0) push(`Stopped: the remaining ${left} option${left === 1 ? ' was' : 's were'} not started.`, 'err');
            break;
          }
        } finally {
          store.set({ dirty: true });
          await flushSave();
        }
      }
      setPhase('done');
      store.toast(`Built ${chosen.length} AI design option${chosen.length === 1 ? '' : 's'}`, 'success');
    } catch (e) {
      fail(e, 'done');
    } finally {
      abort.current = null;
      setStatus('');
    }
  };

  // ---- edit mode: apply a request to the open design
  const applyEdit = async () => {
    setError('');
    setLog([]);
    setPhase('building');
    setStatus('Editing the design…');
    const ctl = (abort.current = new AbortController());
    try {
      const summary = await runDesignAgent({
        instructions: `Make these changes to the open design, keeping everything else as it is:\n"""${input.trim()}"""`,
        onEvent,
        signal: ctl.signal,
      });
      push(summary, 'say');
      setPhase('done');
    } catch (e) {
      fail(e, 'input');
    } finally {
      abort.current = null;
      setStatus('');
    }
  };

  const openOption = async (id: string) => {
    await flushSave();
    const p = await loadProject(id);
    if (p) store.loadProject(p);
  };

  const editOption = (i: number, patch: Partial<ProposalPlan['options'][number]>) =>
    setPlan((p) => (p ? { ...p, options: p.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) } : p));

  const canStart = mode === 'edit' ? input.trim().length > 3 : pickedTiers.length > 0;

  const foot = (() => {
    if (busy)
      return (
        <>
          <span className="grow muted">{status}</span>
          <Button variant="danger" icon={<Square size={13} />} onClick={() => abort.current?.abort()} disabled={phase === 'planning'}>
            Stop
          </Button>
        </>
      );
    if (phase === 'review')
      return (
        <>
          <Button onClick={() => setPhase('input')}>Back</Button>
          <span className="grow" />
          <Button variant="primary" icon={<Wrench size={14} />} onClick={() => void buildOptions()} disabled={!include.some(Boolean)}>
            Build {include.filter(Boolean).length} option{include.filter(Boolean).length === 1 ? '' : 's'}
          </Button>
        </>
      );
    if (phase === 'done')
      return (
        <>
          <Button onClick={() => (setPhase('input'), setLog([]))}>{mode === 'edit' ? 'Another change' : 'Start over'}</Button>
          <span className="grow" />
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      );
    return (
      <>
        <span className="grow muted" style={{ fontSize: 12 }}>
          Gemini · {modelOrder().join(' → ')} · layout: {modelOrder(BUILD_MODEL)[0]}
        </span>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" icon={<Sparkles size={14} />} disabled={!canStart} onClick={() => void (mode === 'edit' ? applyEdit() : makePlan())}>
          {mode === 'edit' ? 'Apply changes' : 'Draft options'}
        </Button>
      </>
    );
  })();

  return (
    <Modal title="Design with AI" wide onClose={busy ? () => undefined : onClose} foot={foot}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {phase === 'input' && (
          <>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'proposals', label: 'New proposal options', title: 'Draft Good / Better / Best options from the customer input' },
                { value: 'edit', label: 'Edit this design', title: 'Apply a change request to the open design' },
              ]}
            />
            <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
              {mode === 'proposals'
                ? `Each option is built on its own copy of "${project.name}", so this design stays as the "before". The copies are saved as linked design options for the same client.`
                : 'Gemini edits the open design with the same tools as the Claude connector. Every change is one undo step (⌘Z).'}
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontWeight: 600 }}>{mode === 'proposals' ? 'Customer input' : 'What should change?'}</span>
              <textarea
                className="input"
                rows={7}
                value={input}
                autoFocus
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  mode === 'proposals'
                    ? 'What the client said: how they use the yard, must-haves, style, plants they like or hate, kids/pets, problem areas, timeline…'
                    : 'e.g. Make the patio 4 ft deeper, swap the pavers for flagstone, and add a fire pit with four chairs.'
                }
              />
            </label>
            {mode === 'proposals' && (
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                {(Object.keys(TIER_LABEL) as Tier[]).map((t) => (
                  <Toggle key={t} value={tiers[t]} label={TIER_LABEL[t]} onChange={(v) => setTiers((s) => ({ ...s, [t]: v }))} />
                ))}
                {budget && <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>Budget: {budget}</span>}
              </div>
            )}
          </>
        )}

        {phase === 'planning' && <div className="muted">Reading the property and drafting options…</div>}

        {phase === 'review' && plan && (
          <>
            <div style={{ fontSize: 13, lineHeight: 1.5 }}>
              <b>Brief.</b> {plan.brief}
            </div>
            {plan.options.map((o, i) => (
              <div key={i} style={{ border: '1px solid var(--border, rgba(127,127,127,0.3))', borderRadius: 8, padding: 10, opacity: include[i] ? 1 : 0.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Toggle value={include[i]} onChange={(v) => setInclude((s) => s.map((x, j) => (j === i ? v : x)))} />
                  <b style={{ minWidth: 52 }}>{TIER_LABEL[o.tier]}</b>
                  <div style={{ flex: 1 }}>
                    <TextInput value={o.name} onChange={(v) => editOption(i, { name: v })} />
                  </div>
                  <span className="muted" style={{ whiteSpace: 'nowrap' }}>
                    ~$
                    <input className="input" style={{ width: 90 }} type="number" value={Math.round(o.budget)} onChange={(e) => editOption(i, { budget: Number(e.target.value) || 0 })} />
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 12.5 }}>{o.summary}</div>
                <textarea className="input" rows={Math.min(8, o.scope.length + 1)} value={o.scope.join('\n')} onChange={(e) => editOption(i, { scope: e.target.value.split('\n') })} />
              </div>
            ))}
          </>
        )}

        {(phase === 'building' || (phase === 'done' && log.length > 0)) && (
          <div
            ref={logRef}
            style={{ maxHeight: 280, overflow: 'auto', fontSize: 12.5, lineHeight: 1.5, background: 'rgba(127,127,127,0.08)', borderRadius: 6, padding: 8, whiteSpace: 'pre-wrap' }}
          >
            {log.map((l) => (
              <div key={l.id} style={{ color: l.tone === 'err' ? '#e03131' : l.tone === 'ok' ? '#2f9e44' : undefined, fontWeight: l.tone === 'ok' ? 600 : undefined, margin: l.tone === 'say' ? '6px 0' : undefined }}>
                {l.tone === 'say' ? (
                  <Markdown text={l.text} />
                ) : (
                  <>
                    {l.tone === 'info' ? '· ' : ''}
                    {l.text}
                  </>
                )}
              </div>
            ))}
            {phase === 'building' && <div className="muted">…</div>}
          </div>
        )}

        {phase === 'done' && built.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <b>Options from “{beforeName.current}”</b>
            {built.map((b) => (
              <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {b.error ? <AlertTriangle size={14} color="#e03131" /> : <Check size={14} color="#2f9e44" />}
                <span className="grow">
                  {b.name}
                  {b.error && <span style={{ color: '#e03131', fontSize: 12 }}> — not finished (the copy may be incomplete)</span>}
                </span>
                <Button small icon={<FolderOpen size={13} />} onClick={() => void openOption(b.id)} disabled={project.id === b.id}>
                  {project.id === b.id ? 'Open now' : 'Open'}
                </Button>
              </div>
            ))}
            <div className="muted" style={{ fontSize: 12 }}>Each option is in your projects with its tier set, ready for Proposal Studio.</div>
          </div>
        )}

        {error && (
          <div style={{ color: '#e03131', display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 13 }}>
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} /> {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
