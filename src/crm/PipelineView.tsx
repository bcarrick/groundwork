// Visual Project Pipeline: KPI bar, Follow-Ups Due strip, 1-click status filters, Grid cards & drag-and-drop Kanban board.
import { useMemo, useState, type MouseEvent } from 'react';
import {
  LayoutGrid,
  Kanban,
  Bell,
  CheckCircle2,
  Clock,
  Trash2,
  Download,
  ListChecks,
  CalendarClock,
} from 'lucide-react';
import {
  PIPELINE_STAGES,
  ACTIVE_BOARD_STAGES,
  stageMeta,
  formatFollowUpBadge,
  followUpDaysDiff,
  todayISO,
  optionTierLabel,
  type ProjectStatus,
  type ClientRecord,
} from './types';
import { exportClientsAndPipeline, type CrmExportPlatform } from './exports';
import { updateProjectCrmFromHome, deleteProject, type ProjectMeta } from '../app/persistence';
import { fmtMoney } from '../lib/units';
import { IconButton, cx } from '../ui/kit';

function fmtDate(ms: number) {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

export function PipelineView({
  projects,
  clients,
  query,
  onOpen,
  onRefresh,
}: {
  projects: ProjectMeta[];
  clients: ClientRecord[];
  query: string;
  onOpen: (id: string) => void;
  onRefresh: () => void;
}) {
  const [layout, setLayout] = useState<'grid' | 'kanban'>('grid');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | ProjectStatus>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropStage, setDropStage] = useState<ProjectStatus | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const q = query.trim().toLowerCase();

  // Compute pipeline KPIs across all saved projects
  const kpis = useMemo(() => {
    let activeTotal = 0;
    let activeCount = 0;
    let proposalTotal = 0;
    let proposalCount = 0;
    let wonTotal = 0;
    let wonCount = 0;
    let dueCount = 0;
    const byStatus: Record<string, number> = {};

    for (const p of projects) {
      const st = p.status ?? 'designing';
      byStatus[st] = (byStatus[st] ?? 0) + 1;
      const val = p.estimateTotal ?? 0;
      const meta = stageMeta(st);
      if (meta.active) {
        activeTotal += val;
        activeCount++;
      }
      if (st === 'proposal-sent') {
        proposalTotal += val;
        proposalCount++;
      }
      if (st === 'approved' || st === 'in-construction') {
        wonTotal += val;
        wonCount++;
      }
      const diff = followUpDaysDiff(p.followUpDate);
      if (diff !== null && diff <= 3 && st !== 'completed' && st !== 'archived') {
        dueCount++;
      }
    }
    return { activeTotal, activeCount, proposalTotal, proposalCount, wonTotal, wonCount, dueCount, byStatus };
  }, [projects]);

  const dueFollowUps = useMemo(() => {
    return projects
      .filter((p) => {
        const st = p.status ?? 'designing';
        if (st === 'completed' || st === 'archived') return false;
        const diff = followUpDaysDiff(p.followUpDate);
        return diff !== null && diff <= 3;
      })
      .sort((a, b) => (followUpDaysDiff(a.followUpDate) ?? 999) - (followUpDaysDiff(b.followUpDate) ?? 999));
  }, [projects]);

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      const st = p.status ?? 'designing';
      if (statusFilter === 'due') {
        const diff = followUpDaysDiff(p.followUpDate);
        if (diff === null || diff > 3 || st === 'completed' || st === 'archived') return false;
      } else if (statusFilter !== 'all' && st !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.client ?? '').toLowerCase().includes(q) ||
        (p.address ?? '').toLowerCase().includes(q) ||
        (p.quoteNumber ?? '').toLowerCase().includes(q) ||
        stageMeta(st).label.toLowerCase().includes(q)
      );
    });
  }, [projects, statusFilter, q]);

  const moveStage = async (id: string, nextStatus: ProjectStatus) => {
    await updateProjectCrmFromHome(id, { status: nextStatus });
    onRefresh();
  };

  const completeFollowUp = async (p: ProjectMeta) => {
    await updateProjectCrmFromHome(
      p.id,
      { followUpDate: '', followUpNote: '' },
      `Completed follow-up${p.followUpNote ? `: ${p.followUpNote}` : ''}`,
    );
    onRefresh();
  };

  const snoozeFollowUp = async (p: ProjectMeta, days: number) => {
    const nextDate = todayISO(days);
    await updateProjectCrmFromHome(p.id, { followUpDate: nextDate }, `Rescheduled follow-up to ${nextDate}`);
    onRefresh();
  };

  const handleDelete = async (e: MouseEvent, m: ProjectMeta) => {
    e.stopPropagation();
    if (confirm(`Delete "${m.name}"? This cannot be undone.`)) {
      await deleteProject(m.id);
      onRefresh();
    }
  };

  return (
    <div className="crm-pipeline">
      {/* KPI Summary Bar */}
      {projects.length > 0 && (
        <div className="crm-kpi-row">
          <div className="crm-kpi" onClick={() => setStatusFilter('all')}>
            <span className="crm-kpi-label">Active Pipeline</span>
            <span className="crm-kpi-val">{fmtMoney(kpis.activeTotal)}</span>
            <span className="crm-kpi-sub">{kpis.activeCount} active project{kpis.activeCount === 1 ? '' : 's'}</span>
          </div>
          <div className="crm-kpi" onClick={() => setStatusFilter('proposal-sent')}>
            <span className="crm-kpi-label">Proposals Sent</span>
            <span className="crm-kpi-val" style={{ color: '#ffd43b' }}>{fmtMoney(kpis.proposalTotal)}</span>
            <span className="crm-kpi-sub">{kpis.proposalCount} awaiting approval</span>
          </div>
          <div className="crm-kpi" onClick={() => setStatusFilter('approved')}>
            <span className="crm-kpi-label">Approved &amp; Building</span>
            <span className="crm-kpi-val" style={{ color: '#63e6be' }}>{fmtMoney(kpis.wonTotal)}</span>
            <span className="crm-kpi-sub">{kpis.wonCount} won project{kpis.wonCount === 1 ? '' : 's'}</span>
          </div>
          <div className={cx('crm-kpi', kpis.dueCount > 0 && 'alert')} onClick={() => setStatusFilter(kpis.dueCount > 0 ? 'due' : 'all')}>
            <span className="crm-kpi-label">Follow-Ups Due</span>
            <span className="crm-kpi-val" style={{ color: kpis.dueCount > 0 ? '#ffa94d' : 'var(--text-2)' }}>
              {kpis.dueCount}
            </span>
            <span className="crm-kpi-sub">{kpis.dueCount > 0 ? 'Click to filter due' : 'All caught up'}</span>
          </div>
        </div>
      )}

      {/* Overdue / Due-Soon Follow-Ups Strip */}
      {dueFollowUps.length > 0 && (
        <div className="followup-strip">
          <div className="followup-head">
            <Bell size={13} color="#ffa94d" />
            <span>Follow-Ups Due ({dueFollowUps.length})</span>
          </div>
          <div className="followup-list">
            {dueFollowUps.map((p) => {
              const badge = formatFollowUpBadge(p.followUpDate);
              return (
                <div key={p.id} className="followup-card">
                  {badge && <span className={cx('fu-badge', badge.tone)}>{badge.text}</span>}
                  <div className="followup-info" onClick={() => onOpen(p.id)}>
                    <b>{p.name}</b>
                    <span>
                      {p.client ? `${p.client} · ` : ''}
                      {p.followUpNote || `Stage: ${stageMeta(p.status).label}`}
                    </span>
                  </div>
                  <div className="followup-actions">
                    <button className="btn btn-sm" onClick={() => onOpen(p.id)}>
                      Open
                    </button>
                    <button className="btn btn-sm" title="Snooze 3 days" onClick={() => void snoozeFollowUp(p, 3)}>
                      <Clock size={12} /> +3d
                    </button>
                    <button className="btn btn-sm btn-primary" title="Mark follow-up done" onClick={() => void completeFollowUp(p)}>
                      <CheckCircle2 size={12} /> Done
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter Pills + Grid/Kanban Switcher + Export */}
      <div className="pipeline-toolbar">
        <div className="pipeline-filters">
          <button
            className={cx('stage-pill', statusFilter === 'all' && 'active')}
            onClick={() => setStatusFilter('all')}
          >
            All ({projects.length})
          </button>
          {PIPELINE_STAGES.filter((s) => s.id !== 'archived' || (kpis.byStatus.archived ?? 0) > 0).map((s) => {
            const count = kpis.byStatus[s.id] ?? 0;
            return (
              <button
                key={s.id}
                className={cx('stage-pill', statusFilter === s.id && 'active')}
                onClick={() => setStatusFilter(statusFilter === s.id ? 'all' : s.id)}
              >
                <span className="stage-dot" style={{ background: s.color }} />
                {s.short}
                {count > 0 && <span className="stage-count">{count}</span>}
              </button>
            );
          })}
        </div>

        <div className="pipeline-right">
          <div style={{ position: 'relative' }}>
            <button
              className="btn btn-sm"
              onClick={() => setExportOpen((v) => !v)}
              title="Export Pipeline & Clients CSV for Jobber, QuickBooks, HubSpot, or Excel"
            >
              <Download size={13} /> Export CRM
            </button>
            {exportOpen && (
              <div className="crm-export-menu" onMouseLeave={() => setExportOpen(false)}>
                {(
                  [
                    ['jobber', 'Jobber (Clients CSV)'],
                    ['hubspot', 'HubSpot (Pipeline Deals CSV)'],
                    ['quickbooks', 'QuickBooks (Customers CSV)'],
                    ['universal', 'Universal Pipeline CSV'],
                  ] as [CrmExportPlatform, string][]
                ).map(([pid, label]) => (
                  <button
                    key={pid}
                    className="crm-export-opt"
                    onClick={() => {
                      setExportOpen(false);
                      exportClientsAndPipeline(clients, projects, pid);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="view-toggle">
            <button className={cx(layout === 'grid' && 'active')} onClick={() => setLayout('grid')} title="Card grid view">
              <LayoutGrid size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
              Grid
            </button>
            <button className={cx(layout === 'kanban' && 'active')} onClick={() => setLayout('kanban')} title="Drag-and-drop Pipeline board">
              <Kanban size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
              Pipeline
            </button>
          </div>
        </div>
      </div>

      {/* Empty state */}
      {projects.length === 0 ? (
        <div className="empty">
          No saved projects yet. Create a new document, capture a property, or load the Sample Backyard to start your pipeline.
        </div>
      ) : layout === 'grid' ? (
        filtered.length === 0 ? (
          <div className="empty">No projects match this filter or search.</div>
        ) : (
          <div className="recent-grid">
            {filtered.map((m) => {
              const st = stageMeta(m.status);
              const fu = formatFollowUpBadge(m.followUpDate);
              const opt = optionTierLabel(m.optionTier, m.optionLabel);
              return (
                <div key={m.id} className="recent-card crm-card" onClick={() => onOpen(m.id)}>
                  <div
                    className="recent-thumb"
                    style={m.thumb ? { backgroundImage: `url(${m.thumb})` } : undefined}
                  >
                    <span className="card-stage-badge" style={{ color: st.color, background: 'rgba(18, 20, 24, 0.88)', borderColor: st.color + '55' }}>
                      <span className="stage-dot" style={{ background: st.color }} />
                      {st.label}
                    </span>
                    {opt && <span className="card-opt-badge">{opt}</span>}
                  </div>
                  <div className="recent-meta">
                    <div className="crm-card-top">
                      <b className="crm-card-title">{m.name}</b>
                      {(m.estimateTotal ?? 0) > 0 && (
                        <span className="crm-card-price">{fmtMoney(m.estimateTotal!)}</span>
                      )}
                    </div>
                    <span className="crm-card-sub">
                      {m.client ? m.client : 'No client assigned'}
                      {' · '}
                      {fmtDate(m.modified)}
                    </span>
                    <div className="crm-card-foot" onClick={(e) => e.stopPropagation()}>
                      <select
                        className="card-stage-select"
                        value={m.status ?? 'designing'}
                        onChange={(e) => void moveStage(m.id, e.target.value as ProjectStatus)}
                        title="Change pipeline stage"
                      >
                        {PIPELINE_STAGES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                      <div className="grow" />
                      {(m.pendingRevisions ?? 0) > 0 && (
                        <span className="card-mini-chip" title={`${m.pendingRevisions} open revision items`}>
                          <ListChecks size={11} /> {m.pendingRevisions}
                        </span>
                      )}
                      {fu && (
                        <span className={cx('fu-badge', fu.tone)} title={m.followUpNote || 'Next follow-up'}>
                          <CalendarClock size={10} /> {fu.text}
                        </span>
                      )}
                    </div>
                  </div>
                  <IconButton
                    label="Delete project"
                    className="recent-del"
                    onClick={(e) => void handleDelete(e, m)}
                  >
                    <Trash2 size={13} />
                  </IconButton>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* Drag-and-drop Kanban Pipeline Board */
        <div className="kanban-board">
          {ACTIVE_BOARD_STAGES.map((stageId) => {
            const st = stageMeta(stageId);
            const colItems = filtered.filter((p) => (p.status ?? 'designing') === stageId);
            const colTotal = colItems.reduce((s, p) => s + (p.estimateTotal ?? 0), 0);
            return (
              <div
                key={stageId}
                className={cx('kanban-col', dropStage === stageId && 'drag-over')}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dropStage !== stageId) setDropStage(stageId);
                }}
                onDragLeave={() => setDropStage((cur) => (cur === stageId ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData('text/plain') || dragId;
                  setDragId(null);
                  setDropStage(null);
                  if (id) void moveStage(id, stageId);
                }}
              >
                <div className="kanban-col-head">
                  <span className="stage-dot" style={{ background: st.color }} />
                  <span className="kanban-col-title">{st.label}</span>
                  <span className="kanban-col-count">{colItems.length}</span>
                </div>
                <div className="kanban-col-sum">{colTotal > 0 ? fmtMoney(colTotal) : '$0'}</div>
                <div className="kanban-col-body">
                  {colItems.map((m) => {
                    const fu = formatFollowUpBadge(m.followUpDate);
                    const opt = optionTierLabel(m.optionTier, m.optionLabel);
                    return (
                      <div
                        key={m.id}
                        className="kanban-card"
                        draggable
                        onDragStart={(e) => {
                          setDragId(m.id);
                          e.dataTransfer.setData('text/plain', m.id);
                        }}
                        onDragEnd={() => {
                          setDragId(null);
                          setDropStage(null);
                        }}
                        onClick={() => onOpen(m.id)}
                      >
                        {m.thumb && (
                          <div className="kanban-thumb" style={{ backgroundImage: `url(${m.thumb})` }} />
                        )}
                        <div className="kanban-card-title">{m.name}</div>
                        <div className="kanban-card-client">
                          {m.client || 'Unassigned client'}
                          {opt ? ` · ${opt}` : ''}
                        </div>
                        <div className="kanban-card-meta">
                          <span className="kanban-price">
                            {(m.estimateTotal ?? 0) > 0 ? fmtMoney(m.estimateTotal!) : '—'}
                          </span>
                          <div className="grow" />
                          {(m.pendingRevisions ?? 0) > 0 && (
                            <span className="card-mini-chip">
                              <ListChecks size={10} /> {m.pendingRevisions}
                            </span>
                          )}
                          {fu && <span className={cx('fu-badge', fu.tone)}>{fu.text}</span>}
                        </div>
                      </div>
                    );
                  })}
                  {colItems.length === 0 && <div className="kanban-empty">Drop project here</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
