import { SAMPLE_CLIENT } from '../demo/demo';
// Central Client Directory backed by IndexedDB, synced smoothly with project documents.
import { createStore, get, set, del, keys } from 'idb-keyval';
import type { ClientRecord } from './types';
import type { Project } from '../model/types';
import { uid } from '../lib/random';

const clientsDB = createStore('groundwork-clients', 'clients');

export async function listClients(): Promise<ClientRecord[]> {
  const allKeys = await keys(clientsDB);
  const out: ClientRecord[] = [];
  for (const k of allKeys) {
    const rec = (await get(k, clientsDB)) as ClientRecord | undefined;
    if (rec && rec.id) out.push(rec);
  }
  return out.sort((a, b) => b.modified - a.modified);
}

export async function getClient(id: string): Promise<ClientRecord | null> {
  const rec = (await get(id, clientsDB)) as ClientRecord | undefined;
  return rec ?? null;
}

export async function saveClient(
  input: Partial<ClientRecord> & { name: string },
): Promise<ClientRecord> {
  const now = Date.now();
  const existing = input.id ? await getClient(input.id) : null;
  const rec: ClientRecord = {
    id: existing?.id ?? input.id ?? uid('cli'),
    name: input.name.trim() || 'Unnamed Client',
    phone: input.phone ?? existing?.phone ?? '',
    email: input.email ?? existing?.email ?? '',
    address: input.address ?? existing?.address ?? '',
    leadSource: input.leadSource ?? existing?.leadSource ?? '',
    budgetRange: input.budgetRange ?? existing?.budgetRange ?? '',
    notes: input.notes ?? existing?.notes ?? '',
    captureFolder: input.captureFolder ?? existing?.captureFolder,
    created: existing?.created ?? now,
    modified: now,
  };
  await set(rec.id, rec, clientsDB);
  return rec;
}

export async function deleteClient(id: string): Promise<void> {
  await del(id, clientsDB);
}

/**
 * Ensures a ClientRecord exists for a project when client info is filled in.
 * Matches by explicit `crm.clientId`, else case-insensitive email or name, or creates a new record.
 */
export async function syncClientFromProject(p: Project): Promise<ClientRecord | null> {
  const name = (p.info.client ?? '').trim();
  if (!name || name === SAMPLE_CLIENT) return null;
  const email = (p.info.clientEmail ?? '').trim().toLowerCase();
  const all = await listClients();
  let match: ClientRecord | undefined;
  if (p.crm?.clientId) {
    match = all.find((c) => c.id === p.crm!.clientId);
  }
  if (!match && email) {
    match = all.find((c) => c.email.trim().toLowerCase() === email);
  }
  if (!match) {
    const nl = name.toLowerCase();
    match = all.find((c) => c.name.trim().toLowerCase() === nl);
  }
  return saveClient({
    id: match?.id,
    name,
    phone: p.info.clientPhone || match?.phone || '',
    email: p.info.clientEmail || match?.email || '',
    address: p.info.address || match?.address || '',
    leadSource: p.crm?.leadSource || match?.leadSource || '',
    budgetRange: p.crm?.budgetRange || match?.budgetRange || '',
    notes: match?.notes ?? '',
    captureFolder: match?.captureFolder,
  });
}
