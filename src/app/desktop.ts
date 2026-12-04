// Native Windows desktop file dialogs via Tauri v2 (no-op when running in a regular browser).
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function filtersForFilename(filename: string): Array<{ name: string; extensions: string[] }> {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.groundwork.json') || lower.endsWith('.json')) {
    return [{ name: 'Groundwork Project', extensions: ['json'] }];
  }
  const dot = lower.lastIndexOf('.');
  if (dot > 0 && dot < lower.length - 1) {
    const ext = lower.slice(dot + 1);
    return [{ name: `${ext.toUpperCase()} File`, extensions: [ext] }];
  }
  return [];
}

function isTextFilename(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.endsWith('.json') || lower.endsWith('.dxf') || lower.endsWith('.csv') || lower.endsWith('.obj') || lower.endsWith('.txt');
}

export async function saveBlobNative(blob: Blob, filename: string): Promise<string | null> {
  const target = await save({
    defaultPath: filename,
    filters: filtersForFilename(filename),
  });
  if (!target) return null;

  if (isTextFilename(filename)) {
    const content = await blob.text();
    await invoke('write_text_file', { path: target, content });
  } else {
    const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
    await invoke('write_binary_file', { path: target, bytes });
  }
  return target;
}

export async function openProjectTextNative(): Promise<{ path: string; text: string } | null> {
  const selected = await open({
    multiple: false,
    filters: [{ name: 'Groundwork Project', extensions: ['json', 'gwnative'] }],
  });
  if (typeof selected !== 'string') return null;
  const text = await invoke<string>('read_project_file', { path: selected });
  return { path: selected, text };
}
