// Importing a Groundwork Field visit: unzip its package, open the embedded .gwnative design with the normal
// project-file parser, and keep it as a project of its own.
//
// Rules:
//  - Idempotent per visit revision: the new project's id is derived from (visitId, revision), so a second
//    import of the same revision opens the first one instead of making a copy (and never re-downloads).
//  - Existing projects are never overwritten. A visit linked to a CRM project becomes a new design for the same
//    client; the linked project only gains one activity entry (also keyed by visit revision, so added once),
//    written to its latest saved copy so nothing else in it changes.
//  - A newer revision of a visit is a new project, so edits made to the earlier import are kept.
// Storage access is injected (ImportDeps) so this runs in the unit tests as well as the app.
import { unzipSync, strFromU8 } from 'fflate';
import type { Project } from '../model/types';
import type { ActivityEntry } from '../crm/types';
import { defaultProjectCrm, generateQuoteNumber } from '../crm/types';
import { parseProjectText } from './projectFile';
import { importedProjectId, importedProjectName, type FieldVisit } from '../cloud/fieldVisitModel';
import type { ProjectCapture } from '../model/types';
import { captureFromFieldVisitMetadata, mergeCaptures } from '../ai/captureInputs';

/** Largest design file we'll unpack from a package (guards against ZIP bombs). */
export const MAX_DESIGN_BYTES = 256 * 1024 * 1024;

/** Largest metadata.json we'll unpack from a package (it lists photos and notes, not the photos themselves). */
export const MAX_METADATA_BYTES = 16 * 1024 * 1024;

export interface VisitPackage {
  designText: string;
  /** The package's metadata.json text (Field's PropertyReport plus fieldVisit photos and notes), if present. */
  metadataText?: string;
}

/** Find and decode the .gwnative design inside a visit package ZIP. */
export function extractDesignText(zip: Uint8Array, maxBytes = MAX_DESIGN_BYTES): string {
  return extractVisitPackage(zip, maxBytes).designText;
}

/** The .gwnative design and, when there is one beside it, the metadata.json inside a visit package ZIP. */
export function extractVisitPackage(zip: Uint8Array, maxBytes = MAX_DESIGN_BYTES): VisitPackage {
  const designs: { name: string; size: number }[] = [];
  const metas: string[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip, {
      filter: (f) => {
        const name = f.name.replace(/\\/g, '/');
        const base = name.split('/').pop() ?? '';
        if (name.endsWith('/') || name.startsWith('__MACOSX/') || base.startsWith('._')) return false;
        if (base === 'metadata.json') {
          if (f.originalSize > MAX_METADATA_BYTES) return false;
          metas.push(f.name);
          return true;
        }
        if (!/\.gwnative$/i.test(base)) return false;
        if (f.originalSize > maxBytes) throw new Error(`The design in this package is too large to open (${Math.round(f.originalSize / 1048576)} MB).`);
        designs.push({ name: f.name, size: f.originalSize });
        return true;
      },
    });
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('The design')) throw e;
    throw new Error('The visit package isn’t a readable ZIP file.');
  }
  if (designs.length === 0) throw new Error('The visit package doesn’t contain a .gwnative design.');
  // Prefer a design at the top of the ZIP; more than one candidate at the same level is ambiguous.
  const depth = (n: string) => n.replace(/\\/g, '/').split('/').length;
  const shallowest = Math.min(...designs.map((d) => depth(d.name)));
  const top = designs.filter((d) => depth(d.name) === shallowest);
  if (top.length > 1) throw new Error(`The visit package contains ${top.length} designs; expected one.`);
  const bytes = files[top[0].name];
  if (!bytes || bytes.length > maxBytes) throw new Error('The design in this package is too large to open.');
  // The metadata.json in the design's own folder.
  const dir = (n: string) => n.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
  const meta = metas.find((m) => dir(m) === dir(top[0].name));
  const metaBytes = meta ? files[meta] : undefined;
  return { designText: strFromU8(bytes), ...(metaBytes && metaBytes.length <= MAX_METADATA_BYTES ? { metadataText: strFromU8(metaBytes) } : {}) };
}

/** The capture inputs (report and field photos) in a package's metadata.json, or null if it's missing or unreadable. */
export function visitCapture(metadataText?: string): ProjectCapture | null {
  if (!metadataText) return null;
  try {
    return captureFromFieldVisitMetadata(JSON.parse(metadataText));
  } catch {
    return null; // the design still imports; the AI just gets no capture brief
  }
}

export interface ImportDeps {
  /** A saved project in this account, or null. */
  getProject(id: string): Promise<Project | null>;
  /** The visit's package ZIP. */
  download(visit: FieldVisit): Promise<Uint8Array>;
  /** Save a brand-new project (never called for an id that already exists). */
  saveNewProject(p: Project): Promise<void>;
  /** Add an activity to a saved project unless one with the same id is already there. */
  addActivityOnce(projectId: string, entry: ActivityEntry): Promise<void>;
  now?(): number;
}

export type ImportResult = { status: 'imported' | 'already-imported'; project: Project };

export function linkedActivityId(visit: Pick<FieldVisit, 'id' | 'revision'>): string {
  return `act_${importedProjectId(visit.id, visit.revision).slice(4)}`;
}

/** Build the project for a visit from its design text (pure: no storage). */
export function projectFromVisit(visit: FieldVisit, designText: string, linked: Project | null, now: number, metadataText?: string): Project {
  const p = parseProjectText(designText);
  const id = importedProjectId(visit.id, visit.revision);
  const base = defaultProjectCrm(id);
  const own = p.crm ?? base;
  p.id = id;
  p.name = importedProjectName(visit);
  p.created = now;
  p.modified = now;
  p.fieldVisit = { visitId: visit.id, revision: visit.revision, packageId: visit.packageId, linkedProjectId: visit.projectId, importedAt: now };
  // Field photos and what the phone captured, combined with the linked project's Property Capture if it has one.
  const capture = mergeCaptures(visitCapture(metadataText), linked?.capture ?? p.capture);
  if (capture) p.capture = capture;
  else delete p.capture;
  const lc = linked?.crm;
  p.crm = {
    ...own,
    // A new design gets its own quote number and history, even if the phone embedded the linked project's.
    quoteNumber: generateQuoteNumber(id),
    activities: [
      {
        id: linkedActivityId(visit),
        date: now,
        kind: 'visit',
        text: `Imported from field visit “${visit.title || 'Untitled'}” (revision ${visit.revision})${linked ? `, linked to “${linked.name}”` : ''}`,
      },
    ],
    revisions: own.revisions ?? [],
    ...(lc ? { clientId: lc.clientId ?? own.clientId, status: lc.status ?? own.status, leadSource: lc.leadSource ?? own.leadSource, budgetRange: lc.budgetRange ?? own.budgetRange, budgetTarget: lc.budgetTarget ?? own.budgetTarget } : {}),
  };
  if (linked) {
    // Fill in client details the design doesn't have from the linked project.
    for (const k of ['client', 'clientPhone', 'clientEmail', 'address'] as const) {
      if (!p.info[k] && linked.info[k]) (p.info as Record<string, unknown>)[k] = linked.info[k];
    }
  }
  return p;
}

export async function importFieldVisit(visit: FieldVisit, deps: ImportDeps): Promise<ImportResult> {
  const now = deps.now?.() ?? Date.now();
  const id = importedProjectId(visit.id, visit.revision);
  const existing = await deps.getProject(id);
  if (existing) return { status: 'already-imported', project: existing };

  const { designText, metadataText } = extractVisitPackage(await deps.download(visit));
  const linked = visit.projectId ? await deps.getProject(visit.projectId) : null;
  const project = projectFromVisit(visit, designText, linked, now, metadataText);

  // Another tab or a sync may have finished the same import while we downloaded; keep theirs.
  const raced = await deps.getProject(id);
  if (raced) return { status: 'already-imported', project: raced };
  await deps.saveNewProject(project);

  if (linked) {
    await deps.addActivityOnce(linked.id, {
      id: linkedActivityId(visit),
      date: now,
      kind: 'visit',
      text: `Field visit “${visit.title || 'Untitled'}” (revision ${visit.revision}) imported as “${project.name}”`,
    });
  }
  return { status: 'imported', project };
}
