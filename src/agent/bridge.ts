// Bridge between the Groundwork app and the local Claude connector (groundwork-mcp).
// The app connects to ws://127.0.0.1:<port>; the connector sends tool calls, the app runs them
// with runAgentTool() and replies. Nothing connects unless the user turns the bridge on.
import { useSyncExternalStore } from 'react';
import { runAgentTool, AGENT_TOOL_NAMES } from './agentTools';
import { store } from '../app/store';

export const DEFAULT_PORT = 7520;
const KEY = 'groundwork.claudeBridge.v1';

export interface BridgeState {
  enabled: boolean;
  status: 'off' | 'connecting' | 'connected' | 'waiting';
  port: number;
  lastTool: string | null;
  lastAt: number | null;
  calls: number;
  error: string | null;
}

let state: BridgeState = (() => {
  let saved: Partial<BridgeState> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    /* ignore */
  }
  return { enabled: !!saved.enabled, status: 'off', port: saved.port ?? DEFAULT_PORT, lastTool: null, lastAt: null, calls: 0, error: null };
})();

const listeners = new Set<() => void>();
function setState(p: Partial<BridgeState>) {
  state = { ...state, ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify({ enabled: state.enabled, port: state.port }));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export function useBridge(): BridgeState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

let ws: WebSocket | null = null;
let retry: number | null = null;

function connect() {
  if (!state.enabled) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  setState({ status: state.status === 'connected' ? 'connecting' : state.status === 'off' ? 'connecting' : state.status });
  let sock: WebSocket;
  try {
    sock = new WebSocket(`ws://127.0.0.1:${state.port}`);
  } catch (e) {
    scheduleRetry();
    return;
  }
  ws = sock;
  sock.onopen = () => {
    setState({ status: 'connected', error: null });
    sock.send(JSON.stringify({ type: 'hello', app: 'groundwork', version: 1, tools: AGENT_TOOL_NAMES, project: store.get().screen === 'editor' ? store.get().project.name : null }));
  };
  sock.onmessage = async (ev) => {
    let msg: any;
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (msg?.type !== 'call' || typeof msg.id !== 'string' || typeof msg.tool !== 'string') return;
    setState({ lastTool: msg.tool, lastAt: Date.now(), calls: state.calls + 1 });
    try {
      const result = await runAgentTool(msg.tool, msg.args);
      sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: true, result }));
    } catch (e) {
      sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: false, error: (e as Error).message }));
    }
  };
  sock.onclose = () => {
    if (ws === sock) ws = null;
    if (state.enabled) {
      setState({ status: 'waiting' });
      scheduleRetry();
    } else setState({ status: 'off' });
  };
  sock.onerror = () => {
    /* onclose follows */
  };
}

function scheduleRetry() {
  if (retry) clearTimeout(retry);
  retry = window.setTimeout(() => {
    retry = null;
    connect();
  }, 2500);
}

export function setBridgeEnabled(on: boolean) {
  setState({ enabled: on, status: on ? 'connecting' : 'off', error: null });
  if (on) connect();
  else {
    if (retry) clearTimeout(retry);
    retry = null;
    ws?.close();
    ws = null;
  }
}

export function setBridgePort(port: number) {
  setState({ port });
  if (state.enabled) {
    ws?.close();
    connect();
  }
}

export function startBridgeIfEnabled() {
  if (state.enabled) connect();
}
