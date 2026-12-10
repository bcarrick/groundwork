// Dual-channel bridge between Groundwork Windows and local AI assistant connectors (`groundwork-mcp.exe`):
// - Claude channel: scans loopback ports 7520..7530 (7520 legacy web connector + 7521..7530 native helper)
// - ChatGPT channel: scans loopback ports 7531..7540 (enabled explicitly when user clicks "Share This Project")
import { useSyncExternalStore } from 'react';
import { runAgentTool, AGENT_TOOL_NAMES } from './agentTools';
import { edition } from '@groundwork/edition';
import { store } from '../app/store';

export const DEFAULT_PORT = 7521;
const CLAUDE_PORTS = [7521, 7520, 7522, 7523, 7524, 7525];
const CHATGPT_PORTS = [7531, 7532, 7533, 7534, 7535];
const GEMINI_PORTS = [7541, 7542, 7543, 7544, 7545];
const KEY = 'groundwork.claudeBridge.v1';
const GEMINI_KEY = 'groundwork.geminiBridge.v1';

export interface BridgeState {
  enabled: boolean;
  status: 'off' | 'connecting' | 'connected' | 'waiting';
  port: number;
  lastTool: string | null;
  lastAt: number | null;
  calls: number;
  error: string | null;
  sharedProjectName?: string | null;
}

export interface AssistantsState {
  claude: BridgeState;
  chatgpt: BridgeState;
  gemini: BridgeState;
}

class AssistantChannel {
  private readonly ports: number[];
  private readonly persistKey: string | null;
  state: BridgeState;
  private sockets = new Map<number, WebSocket>();
  private retryTimer: number | null = null;
  private onChange: () => void;

  constructor(ports: number[], persistKey: string | null, onChange: () => void) {
    this.ports = ports;
    this.persistKey = persistKey;
    this.onChange = onChange;
    let savedEnabled = false;
    let savedPort = ports[0];
    if (persistKey) {
      try {
        const s = JSON.parse(localStorage.getItem(persistKey) || '{}') as Partial<BridgeState>;
        savedEnabled = !!s.enabled;
        if (typeof s.port === 'number') savedPort = s.port;
      } catch {
        /* ignore */
      }
    }
    this.state = {
      enabled: savedEnabled,
      status: 'off',
      port: savedPort,
      lastTool: null,
      lastAt: null,
      calls: 0,
      error: null,
      sharedProjectName: null,
    };
  }

  private setState(patch: Partial<BridgeState>) {
    this.state = { ...this.state, ...patch };
    if (this.persistKey) {
      try {
        localStorage.setItem(this.persistKey, JSON.stringify({ enabled: this.state.enabled, port: this.state.port }));
      } catch {
        /* ignore */
      }
    }
    this.onChange();
  }

  setEnabled(on: boolean, sharedProjectName?: string | null) {
    if (!on) {
      if (this.retryTimer) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }
      for (const s of this.sockets.values()) {
        try {
          s.close();
        } catch {
          /* ignore */
        }
      }
      this.sockets.clear();
      this.setState({ enabled: false, status: 'off', error: null, sharedProjectName: null });
      return;
    }
    this.setState({
      enabled: true,
      status: this.sockets.size ? 'connected' : 'connecting',
      error: null,
      sharedProjectName: sharedProjectName ?? (store.get().screen === 'editor' ? store.get().project.name : null),
    });
    this.probe();
  }

  setPort(port: number) {
    this.setState({ port });
    if (this.state.enabled) {
      this.setEnabled(false);
      this.setEnabled(true);
    }
  }

  private probe() {
    if (!this.state.enabled) return;
    const targets = Array.from(new Set([this.state.port, ...this.ports]));
    for (const port of targets) {
      const existing = this.sockets.get(port);
      if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
        continue;
      }
      let sock: WebSocket;
      try {
        sock = new WebSocket(`ws://127.0.0.1:${port}`);
      } catch {
        continue;
      }
      this.sockets.set(port, sock);
      sock.onopen = () => {
        this.setState({ status: 'connected', port, error: null });
        sock.send(
          JSON.stringify({
            type: 'hello',
            app: 'groundwork-windows',
            version: 1,
            tools: AGENT_TOOL_NAMES,
            project: store.get().screen === 'editor' ? store.get().project.name : null,
          }),
        );
      };
      sock.onmessage = async (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg?.type !== 'call' || typeof msg.id !== 'string' || typeof msg.tool !== 'string') return;
        this.setState({ lastTool: msg.tool, lastAt: Date.now(), calls: this.state.calls + 1 });
        try {
          const blocked = edition.cloud?.assistantBlockedReason();
          if (blocked) throw new Error(blocked);
          const result = await runAgentTool(msg.tool, msg.args);
          sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: true, result }));
        } catch (e) {
          sock.send(JSON.stringify({ type: 'result', id: msg.id, ok: false, error: (e as Error).message }));
        }
      };
      sock.onclose = () => {
        if (this.sockets.get(port) === sock) this.sockets.delete(port);
        const anyOpen = [...this.sockets.values()].some((s) => s.readyState === WebSocket.OPEN);
        if (!this.state.enabled) {
          this.setState({ status: 'off' });
        } else if (!anyOpen) {
          this.setState({ status: 'waiting' });
          this.scheduleRetry();
        }
      };
      sock.onerror = () => {
        /* onclose handles cleanup */
      };
    }
    this.scheduleRetry();
  }

  private scheduleRetry() {
    if (!this.state.enabled || this.retryTimer) return;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.probe();
    }, 3000);
  }
}

const listeners = new Set<() => void>();
let snapshot: AssistantsState;

function notify() {
  snapshot = { claude: claudeChannel.state, chatgpt: chatgptChannel.state, gemini: geminiChannel.state };
  listeners.forEach((l) => l());
}

const claudeChannel = new AssistantChannel(CLAUDE_PORTS, KEY, notify);
const chatgptChannel = new AssistantChannel(CHATGPT_PORTS, null, notify);
const geminiChannel = new AssistantChannel(GEMINI_PORTS, GEMINI_KEY, notify);
snapshot = { claude: claudeChannel.state, chatgpt: chatgptChannel.state, gemini: geminiChannel.state };

export function useAssistants(): AssistantsState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
}

export function useBridge(): BridgeState {
  return useAssistants().claude;
}

export function setBridgeEnabled(on: boolean) {
  claudeChannel.setEnabled(on);
}

export function setBridgePort(port: number) {
  claudeChannel.setPort(port);
}

export function shareProjectWithChatGPT() {
  const name = store.get().screen === 'editor' ? store.get().project.name : 'Current Project';
  chatgptChannel.setEnabled(true, name);
}

export function stopSharingWithChatGPT() {
  chatgptChannel.setEnabled(false);
}

export function setGeminiEnabled(on: boolean) {
  geminiChannel.setEnabled(on);
}

export function startBridgeIfEnabled() {
  if (claudeChannel.state.enabled) {
    claudeChannel.setEnabled(true);
  }
  if (geminiChannel.state.enabled) {
    geminiChannel.setEnabled(true);
  }
}
