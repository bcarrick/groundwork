import { archiveLimit, exportVisit } from './files';
import { isNativeField } from './native';
import { acknowledge, getPack, loadVisits } from './storage';

const endpoint = '/api/field-visits';
const serverName = 'groundwork-field-server';
export const getTeamServer = () => isNativeField ? localStorage.getItem(serverName) ?? '' : location.origin;
export function validateServer(input: string) {
  if (!isNativeField) return location.origin;
  const url = new URL(input.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Enter the HTTPS address of the Landscape Logics server, with no path.');
  }
  return url.origin;
}
const keyName = 'groundwork-field-team-key';
export const getTeamKey = () => localStorage.getItem(keyName) ?? '';
export function setTeamConfiguration(key: string, server: string) {
  if (key) {
    localStorage.setItem(keyName, key);
    if (isNativeField) localStorage.setItem(serverName, validateServer(server));
  } else {
    localStorage.removeItem(keyName);
    localStorage.removeItem(serverName);
  }
}

async function send(path: string, key: string, options: RequestInit = {}, server = getTeamServer()) {
  if (!server) throw new Error('Enter the Landscape Logics server address in Field settings.');
  const response = await fetch(server + endpoint + path, {
    ...options, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(90_000),
    headers: { Authorization: `Bearer ${key}`, ...options.headers },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(error.error ?? `Landscape Logics responded with HTTP ${response.status}.`);
  }
  return response;
}
export interface InboxEntry { id: string; revision: number; updated: number; bytes: number }
export async function readInbox(key: string, server = getTeamServer()): Promise<InboxEntry[]> {
  const body = await (await send('', key, {}, server)).json();
  if (!Array.isArray(body)) throw new Error('This server is not configured for field visit sync.');
  return body;
}
export async function receive(entry: InboxEntry, key: string) {
  if (entry.bytes > archiveLimit) throw new Error('This visit exceeds the 120 MB handoff limit.');
  return (await send(`/${entry.id}/${entry.revision}`, key)).blob();
}

let running: Promise<void> | undefined;
export function syncVisits(key: string, progress: (text: string) => void) {
  if (running) return running;
  running = (async () => {
    // Avoid rebuilding ZIPs when disconnected. The visit record is already in IndexedDB.
    if (!key || !navigator.onLine) return;
    const pending = (await loadVisits()).filter((visit) => !visit.practice && (visit.syncedRevision ?? 0) < visit.revision);
    let firstError: unknown;
    for (const visit of pending) {
      try {
        progress(`Syncing ${visit.title}…`);
        const blob = await exportVisit(visit, await getPack(visit.id));
        const response = await send(`/${visit.id}/${visit.revision}`, key, {
          method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: blob,
        });
        const result = await response.json() as { revision?: number };
        if (!Number.isInteger(result.revision) || result.revision! < visit.revision) throw new Error('The server did not acknowledge this revision.');
        await acknowledge(visit.id, visit.revision);
      } catch (error) {
        firstError ??= error;
      }
    }
    if (firstError) throw firstError;
  })().finally(() => { running = undefined; });
  return running;
}
