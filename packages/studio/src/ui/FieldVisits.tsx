// "Field visits" inbox on Home: visits saved in Landscape Logics Field on a phone, newest first, each with the CRM
// project it's linked to and an Import / Open button for its design. Data: cloud/fieldVisits.ts. Import rules
// (idempotent per revision, never overwrites a project): app/fieldVisitImport.ts.
import { useState } from 'react';
import { store } from '../app/store';
import { addProjectActivityOnce, loadProject, saveNewProject, type ProjectMeta } from '../app/persistence';
import { importFieldVisit, type ImportDeps, type ImportResult } from '../app/fieldVisitImport';
import { downloadVisitPackage, type FieldVisitsState } from '../cloud/fieldVisits';
import { importedProjectId, type FieldVisit } from '../cloud/fieldVisitModel';
import { FieldVisitsView } from './FieldVisitsView';

export { newVisitCount } from './FieldVisitsView';

// One import per visit revision at a time, across every inbox render (double clicks, re-mounts).
const inflight = new Map<string, Promise<ImportResult>>();
/** `started` is false when this call joined an import already running (so only the first caller reports it). */
function runImport(visit: FieldVisit, deps: ImportDeps): { job: Promise<ImportResult>; started: boolean } {
  const key = importedProjectId(visit.id, visit.revision);
  const running = inflight.get(key);
  if (running) return { job: running, started: false };
  const job = importFieldVisit(visit, deps).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return { job, started: true };
}

export interface FieldVisitsInboxProps {
  uid: string | null;
  state: FieldVisitsState;
  projects: ProjectMeta[];
  query: string;
  onOpenProject: (id: string) => void;
  /** Reload the project list after an import. */
  onRefresh: () => void;
  /** Override storage access (dev harness and tests). Defaults to this account's Storage + local projects. */
  deps?: Partial<ImportDeps>;
}

export function FieldVisitsInbox({ uid, state, projects, query, onOpenProject, onRefresh, deps }: FieldVisitsInboxProps) {
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onImport = async (visit: FieldVisit) => {
    const key = importedProjectId(visit.id, visit.revision);
    if (!uid && !deps?.download) return;
    setBusy((b) => ({ ...b, [key]: true }));
    setErrors(({ [key]: _, ...rest }) => rest);
    try {
      const { job, started } = runImport(visit, {
        getProject: loadProject,
        download: (v) => downloadVisitPackage(uid!, v),
        saveNewProject,
        addActivityOnce: addProjectActivityOnce,
        ...deps,
      });
      const res = await job;
      onRefresh();
      if (!started) return;
      const id = res.project.id;
      if (res.status === 'imported') store.toast(`Imported “${res.project.name}” into your projects`, 'success', { label: 'Open', run: () => onOpenProject(id) });
      else store.toast(`“${res.project.name}” was already imported`, 'info', { label: 'Open', run: () => onOpenProject(id) });
    } catch (e) {
      setErrors((m) => ({ ...m, [key]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(({ [key]: _, ...rest }) => rest);
    }
  };

  return <FieldVisitsView state={state} projects={projects} query={query} busy={busy} errors={errors} onImport={(v) => void onImport(v)} onOpenProject={onOpenProject} />;
}
