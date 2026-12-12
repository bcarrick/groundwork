// Native Windows desktop IPC helpers via Tauri v2 (with clean browser fallbacks for `npm run dev`).
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open, save } from '@tauri-apps/plugin-dialog';

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function filtersForFilename(filename: string): Array<{ name: string; extensions: string[] }> {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.gwnative')) {
    return [
      { name: 'Landscape Logics Design (Mac and Windows)', extensions: ['gwnative'] },
      { name: 'Landscape Logics Web Project (.groundwork.json)', extensions: ['json'] },
    ];
  }
  if (lower.endsWith('.groundwork.json') || lower.endsWith('.json')) {
    return [{ name: 'Landscape Logics Project', extensions: ['json'] }];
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
  return lower.endsWith('.json') || lower.endsWith('.gwnative') || lower.endsWith('.dxf') || lower.endsWith('.csv') || lower.endsWith('.obj') || lower.endsWith('.txt');
}

export async function saveBlobNative(blob: Blob, filename: string): Promise<string | null> {
  let target = await save({
    defaultPath: filename,
    filters: filtersForFilename(filename),
  });
  if (!target) return null;
  if (
    filename.toLowerCase().endsWith('.gwnative') &&
    target.toLowerCase().endsWith('.json') &&
    !target.toLowerCase().endsWith('.groundwork.json')
  ) {
    target = target.slice(0, -5) + '.groundwork.json';
  }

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
    filters: [{ name: 'Landscape Logics Design', extensions: ['gwnative', 'json'] }],
  });
  if (typeof selected !== 'string') return null;
  const text = await invoke<string>('read_project_file', { path: selected });
  return { path: selected, text };
}

export interface NativeHttpResponse {
  status: number;
  content_type: string;
  base64: string;
}

export async function nativeFetchBase64(
  url: string,
  opts?: { method?: string; body?: string; contentType?: string; timeoutSecs?: number },
): Promise<NativeHttpResponse> {
  if (isTauri()) {
    return invoke<NativeHttpResponse>('http_fetch_base64', {
      url,
      method: opts?.method ?? 'GET',
      body: opts?.body ?? null,
      contentType: opts?.contentType ?? null,
      timeoutSecs: opts?.timeoutSecs ?? null,
    });
  }
  const ctrl = opts?.timeoutSecs ? new AbortController() : undefined;
  const timer = ctrl && opts?.timeoutSecs ? setTimeout(() => ctrl.abort(), opts.timeoutSecs * 1000) : undefined;
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: opts?.method ?? 'GET',
      body: opts?.body,
      headers: opts?.contentType ? { 'Content-Type': opts.contentType } : undefined,
      signal: ctrl?.signal,
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  const buf = new Uint8Array(await resp.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    bin += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return {
    status: resp.status,
    content_type: resp.headers.get('content-type') || 'application/octet-stream',
    base64: btoa(bin),
  };
}

export async function nativeFetchBytes(
  url: string,
  opts?: { method?: string; body?: string; contentType?: string; timeoutSecs?: number },
): Promise<{ status: number; contentType: string; bytes: Uint8Array }> {
  const res = await nativeFetchBase64(url, opts);
  const bin = atob(res.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { status: res.status, contentType: res.content_type, bytes };
}

export async function nativeFetchText(
  url: string,
  opts?: { method?: string; body?: string; contentType?: string; timeoutSecs?: number },
): Promise<{ status: number; text: string }> {
  const res = await nativeFetchBytes(url, opts);
  return { status: res.status, text: new TextDecoder('utf-8').decode(res.bytes) };
}

export async function nativeFetchDataUrl(url: string): Promise<{ status: number; dataUrl: string }> {
  const res = await nativeFetchBase64(url);
  const mime = res.content_type.split(';')[0].trim() || 'image/jpeg';
  return { status: res.status, dataUrl: `data:${mime};base64,${res.base64}` };
}

export async function defaultCaptureFolder(): Promise<string> {
  if (!isTauri()) return 'Landscape Logics Property Captures';
  return invoke<string>('default_capture_folder');
}

export async function pickFolderNative(defaultPath?: string): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await open({ directory: true, multiple: false, defaultPath });
  return typeof selected === 'string' ? selected : null;
}

/** Creates `baseDir/<name><suffix>`, or `<name> 2<suffix>`, `<name> 3<suffix>`… when it already exists. */
export async function createUniqueFolderNative(baseDir: string, name: string, suffix = ''): Promise<string> {
  if (!isTauri()) return `${baseDir}/${name}${suffix}`;
  return invoke<string>('create_unique_folder', { baseDir, name, suffix });
}

export async function writeCaptureFileNative(
  folder: string,
  relativePath: string,
  data: { base64?: string; text?: string },
): Promise<string> {
  if (!isTauri()) return `${folder}/${relativePath}`;
  return invoke<string>('write_capture_file', {
    folder,
    relativePath,
    base64Data: data.base64 ?? null,
    textData: data.text ?? null,
  });
}

export async function openInExplorerNative(path: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('open_in_explorer', { path });
}

export async function openPathDefaultNative(path: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('open_path_default', { path });
}

export async function getMcpHelperPathNative(): Promise<string> {
  if (!isTauri()) return '%LOCALAPPDATA%\\Programs\\Landscape Logics\\landscapelogics-mcp.exe';
  return invoke<string>('get_mcp_helper_path');
}

/** Landscape Logics for Windows (WinUI) can write its connector into Claude Desktop's config itself; this build can't. */
export function canAddClaudeDesktopConnector(): boolean {
  return false;
}

export async function addClaudeDesktopConnectorNative(): Promise<{ ok: boolean; message: string }> {
  throw new Error('Adding the connector to Claude Desktop is only built into Landscape Logics for Windows.');
}

export interface QuickFolder {
  id: string;
  name: string;
  path: string;
}

export interface DirEntryInfo {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified_ms: number;
  is_project: boolean;
  is_capture: boolean;
  /** jpg / png / webp / gif / bmp / avif */
  is_image?: boolean;
  /** capture folders: path of an image that previews the property */
  preview?: string | null;
}

/** An image file on disk as a data URL (folder browser thumbnails and viewer). */
export async function readImageDataUrlNative(path: string): Promise<string> {
  return invoke<string>('read_image_data_url', { path });
}

export async function listQuickFoldersNative(): Promise<QuickFolder[]> {
  if (!isTauri()) return [];
  return invoke<QuickFolder[]>('list_quick_folders');
}

export async function listDirectoryEntriesNative(path: string): Promise<DirEntryInfo[]> {
  if (!isTauri()) return [];
  return invoke<DirEntryInfo[]>('list_directory_entries', { path });
}

export async function readProjectFileNative(path: string): Promise<string> {
  return invoke<string>('read_project_file', { path });
}

export async function takeStartupProjectPathNative(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<string | null>('take_startup_project_path');
  } catch {
    return null;
  }
}

export async function setWindowTitleNative(title: string): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    /* ignore */
  }
}

export async function destroyWindowNative(): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWindow().destroy();
  } catch {
    try {
      await getCurrentWindow().close();
    } catch {
      /* ignore */
    }
  }
}

export async function onCloseRequestedNative(
  shouldBlock: () => boolean,
  onBlocked: () => void,
): Promise<() => void> {
  if (!isTauri()) return () => {};
  try {
    const win = getCurrentWindow();
    const unlisten = await win.onCloseRequested((event) => {
      if (shouldBlock()) {
        event.preventDefault();
        onBlocked();
      }
    });
    return unlisten;
  } catch {
    return () => {};
  }
}

export interface NativeLidarRequest {
  jobId: string;
  lat: number;
  lon: number;
  radiusM: number;
  footprint?: [number, number][];
  buildings: [number, number][][];
  lot?: [number, number][];
  folder: string;
  onProgress?: (msg: string) => void;
  signal?: AbortSignal;
}

export async function cancelLidarAnalysisNative(jobId: string): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke('cancel_lidar_analysis', { jobId });
  } catch {
    /* ignore */
  }
}

export async function runLidarAnalysisNative<T>(req: NativeLidarRequest): Promise<T> {
  if (!isTauri()) {
    throw new Error('USGS LiDAR point-cloud analysis requires the Landscape Logics desktop app.');
  }
  if (req.signal?.aborted) {
    throw new DOMException('Capture cancelled', 'AbortError');
  }
  let unlisten: (() => void) | undefined;
  const onAbort = () => {
    void cancelLidarAnalysisNative(req.jobId);
  };
  req.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    unlisten = await listen<{ job_id: string; message: string }>('lidar-progress', (ev) => {
      if (ev.payload?.job_id === req.jobId && ev.payload.message) {
        req.onProgress?.(ev.payload.message);
      }
    });
    return await invoke<T>('run_lidar_analysis', {
      jobId: req.jobId,
      lat: req.lat,
      lon: req.lon,
      radiusM: req.radiusM,
      footprint: req.footprint ?? null,
      buildings: req.buildings,
      lot: req.lot ?? null,
      folder: req.folder,
    });
  } catch (err) {
    if (req.signal?.aborted) {
      throw new DOMException('Capture cancelled', 'AbortError');
    }
    throw err instanceof Error ? err : new Error(String(err));
  } finally {
    req.signal?.removeEventListener('abort', onAbort);
    unlisten?.();
  }
}

// Property Capture writes straight into the chosen folder on disk here, so nothing waits in memory for a ZIP
// download as it does in the browser.
export function captureFolderFileCount(_folder: string): number {
  return 0;
}

export async function downloadCaptureFolder(_folder: string): Promise<boolean> {
  return false;
}

export function discardCaptureFolder(_folder: string): void {}

/** Where Google's sign-in page redirected to (src-tauri/src/oauth.rs). */
export interface OAuthRedirect {
  redirect_uri: string;
  code: string | null;
  state: string | null;
  error: string | null;
}

/** Google sign-in for the desktop: opens `authUrl` (whose `{redirect_uri}` is filled in) in the default browser and
 *  waits up to 5 minutes for its redirect to a one-time loopback listener. */
export async function oauthLoopbackNative(authUrl: string): Promise<OAuthRedirect> {
  return invoke<OAuthRedirect>('oauth_loopback', { authUrl, timeoutSecs: 300 });
}

/** Stops a sign-in that is waiting for the browser. */
export async function cancelOAuthLoopbackNative(): Promise<void> {
  await invoke('cancel_oauth_loopback');
}
