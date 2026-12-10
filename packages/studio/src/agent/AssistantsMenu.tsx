// Assistants toolbar menu (Claude, ChatGPT, Gemini) and the setup dialog for the local MCP connector. Each
// assistant runs its own copy of the connector on its own port; the app connects to the ones the user turns on here.
// The web app's connector is mcp/server.mjs (run with Node); Groundwork Windows bundles it as groundwork-mcp.exe.
import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Sparkles, Wand2, Check, Copy, ExternalLink, Share2, Square, X, Settings2 } from 'lucide-react';
import {
  useAssistants,
  setBridgeEnabled,
  setGeminiEnabled,
  shareProjectWithChatGPT,
  stopSharingWithChatGPT,
} from './bridge';
import { store, useStore } from '../app/store';
import { getMcpHelperPathNative, isTauri } from '@groundwork/platform';
import { edition } from '@groundwork/edition';
import { Button, TextInput } from '../ui/kit';

export function AssistantsButton(p: { dark?: boolean; align?: 'left' | 'right'; dropUp?: boolean }) {
  const { claude, chatgpt, gemini } = useAssistants();
  const inEditor = useStore((s) => s.screen === 'editor' && !s.viewOnly);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const anyConnected = claude.status === 'connected' || chatgpt.status === 'connected' || gemini.status === 'connected';
  const anyEnabled = claude.enabled || chatgpt.enabled || gemini.enabled;
  const dotColor = anyConnected ? '#51cf66' : anyEnabled ? '#fab005' : '#868e96';
  const label = gemini.enabled
    ? gemini.status === 'connected'
      ? 'Gemini live'
      : 'Gemini waiting…'
    : chatgpt.enabled
      ? chatgpt.status === 'connected'
        ? 'ChatGPT live'
        : 'ChatGPT waiting…'
      : claude.enabled
        ? claude.status === 'connected'
          ? 'Claude connected'
          : 'Claude waiting…'
        : 'Assistants';

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        className={'btn btn-sm ' + (p.dark ? 'btn-ghost' : '')}
        style={
          p.dark
            ? {
                color: '#e9efe9',
                borderColor: 'rgba(255,255,255,0.18)',
                background: anyConnected ? 'rgba(81,207,102,0.18)' : 'rgba(255,255,255,0.06)',
              }
            : undefined
        }
        onClick={() => setOpen((v) => !v)}
        title="Connect ChatGPT or Claude to design in Groundwork"
      >
        <MessageSquare size={14} />
        <span style={{ width: 8, height: 8, borderRadius: 4, background: dotColor, display: 'inline-block' }} />
        {label}
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            ...(p.align === 'left' ? { left: 0 } : { right: 0 }),
            ...(p.dropUp ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }),
            minWidth: 230,
            background: '#1e2228',
            color: '#f1f3f5',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: 8,
            boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
            padding: 6,
            zIndex: 200,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {inEditor && edition.AiDesignDialog && (
            <>
              <button
                className="btn btn-sm btn-ghost"
                style={{ justifyContent: 'flex-start', color: '#f1f3f5' }}
                onClick={() => {
                  setOpen(false);
                  store.set({ dialog: { kind: 'ai-design', data: { mode: 'proposals' } } });
                }}
              >
                <Wand2 size={14} />
                AI Proposal Options…
              </button>
              <button
                className="btn btn-sm btn-ghost"
                style={{ justifyContent: 'flex-start', color: '#f1f3f5' }}
                onClick={() => {
                  setOpen(false);
                  store.set({ dialog: { kind: 'ai-design', data: { mode: 'edit' } } });
                }}
              >
                <Wand2 size={14} />
                Edit Design with AI…
              </button>
              <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '2px 4px' }} />
            </>
          )}

          <button
            className="btn btn-sm btn-ghost"
            style={{ justifyContent: 'flex-start', color: '#f1f3f5' }}
            onClick={() => {
              setBridgeEnabled(!claude.enabled);
              setOpen(false);
            }}
          >
            <Sparkles size={14} />
            {claude.enabled ? 'Disconnect Claude' : 'Connect Claude'}
            {claude.status === 'connected' && <span style={{ marginLeft: 'auto', fontSize: 11, color: '#51cf66' }}>Live</span>}
          </button>

          <button
            className="btn btn-sm btn-ghost"
            style={{ justifyContent: 'flex-start', color: '#f1f3f5' }}
            onClick={() => {
              setGeminiEnabled(!gemini.enabled);
              setOpen(false);
            }}
          >
            <Sparkles size={14} />
            {gemini.enabled ? 'Disconnect Gemini (Antigravity)' : 'Connect Gemini (Antigravity)'}
            {gemini.status === 'connected' && <span style={{ marginLeft: 'auto', fontSize: 11, color: '#51cf66' }}>Live</span>}
          </button>

          {chatgpt.enabled && (
            <button
              className="btn btn-sm btn-ghost"
              style={{ justifyContent: 'flex-start', color: '#ff8787' }}
              onClick={() => {
                stopSharingWithChatGPT();
                setOpen(false);
              }}
            >
              <Square size={14} />
              Stop Sharing with ChatGPT
            </button>
          )}

          <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '2px 4px' }} />

          <button
            className="btn btn-sm btn-ghost"
            style={{ justifyContent: 'flex-start', color: '#f1f3f5' }}
            onClick={() => {
              setOpen(false);
              store.set({ dialog: { kind: 'chatgpt' } });
            }}
          >
            <Settings2 size={14} />
            Set Up Assistants…
            {chatgpt.enabled && <span style={{ marginLeft: 'auto', fontSize: 11, color: '#51cf66' }}>Active</span>}
          </button>
        </div>
      )}
    </div>
  );
}

const PATH_KEY = 'groundwork.connectorPath.v1';
type CopyKey = 'claude-desktop' | 'claude-code' | 'codex' | 'gemini';

function statusText(st: { enabled: boolean; status: string }, name: string, port: number) {
  if (!st.enabled) return `${name} is off`;
  return st.status === 'connected' ? `${name} connected (port ${port})` : `Waiting for ${name}'s connector on port ${port}…`;
}

export function ChatGPTDialog({ onClose }: { onClose: () => void }) {
  return isTauri() ? <WindowsConnectorSetup onClose={onClose} /> : <NodeConnectorSetup onClose={onClose} />;
}

/** Setup for the web app: the connector is mcp/server.mjs in this project, run with Node. */
function NodeConnectorSetup({ onClose }: { onClose: () => void }) {
  const projectName = useStore((s) => s.project.name);
  const { claude, chatgpt, gemini } = useAssistants();
  const [path, setPath] = useState(() => {
    try {
      return localStorage.getItem(PATH_KEY) || '';
    } catch {
      return '';
    }
  });
  const [copied, setCopied] = useState<CopyKey | null>(null);

  useEffect(() => {
    try {
      if (path.trim()) localStorage.setItem(PATH_KEY, path.trim());
      else localStorage.removeItem(PATH_KEY);
    } catch {
      /* ignore */
    }
  }, [path]);

  const server = path.trim() || '/path/to/groundwork/mcp/server.mjs';
  const q = (v: string) => (/\s/.test(v) ? `"${v}"` : v);
  const mcpJson = (name: string, args: string[]) => JSON.stringify({ mcpServers: { [name]: { command: 'node', args: [server, ...args] } } }, null, 2);

  const claudeDesktop = mcpJson('groundwork', []);
  const claudeCode = `claude mcp add groundwork -- node ${q(server)}`;
  const codex = ['[mcp_servers.groundwork]', 'command = "node"', `args = [${JSON.stringify(server)}, "--client", "chatgpt"]`].join('\n');
  const geminiCfg = mcpJson('groundwork', ['--client', 'gemini']);

  const copyText = async (text: string, which: CopyKey) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied((c) => (c === which ? null : c)), 2000);
    } catch {
      store.toast('Could not copy to clipboard', 'error');
    }
  };

  const CopyBtn = ({ which, text, label }: { which: CopyKey; text: string; label: string }) => (
    <Button small icon={copied === which ? <Check size={13} /> : <Copy size={13} />} onClick={() => void copyText(text, which)}>
      {copied === which ? 'Copied' : label}
    </Button>
  );
  const Code = ({ children }: { children: string }) => (
    <pre style={{ margin: 0, padding: 8, borderRadius: 6, background: '#14171c', color: '#dbe4ee', fontSize: 11, overflowX: 'auto', whiteSpace: 'pre' }}>{children}</pre>
  );
  const card = { border: '1px solid var(--border)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column' as const, gap: 8 };
  const head = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 };
  const note = { fontSize: 12, opacity: 0.85 };
  const dot = (st: { enabled: boolean; status: string }) => (
    <span style={{ width: 8, height: 8, borderRadius: 4, display: 'inline-block', marginRight: 6, background: st.status === 'connected' ? '#51cf66' : st.enabled ? '#fab005' : '#868e96' }} />
  );

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" style={{ maxWidth: 660 }}>
        <div className="modal-head">
          <MessageSquare size={16} />
          <span className="grow">Design with AI Assistants</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={note}>
            Claude, ChatGPT (Codex) and Gemini (Antigravity) can design in Groundwork through the connector in this project&apos;s{' '}
            <code>mcp/</code> folder. The assistant starts the connector on your computer; you turn the assistant on here, and every change it makes appears
            live and can be undone. One-time setup: install Node.js 18+, then run <code>npm install</code> in the <code>mcp</code> folder.
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <strong style={{ fontSize: 12 }}>Connector location on this computer</strong>
            <TextInput value={path} onChange={setPath} placeholder="/Users/you/Developer/groundwork/mcp/server.mjs" />
            <div style={{ fontSize: 11, opacity: 0.7 }}>Fills in the setup snippets below. Saved in this browser only.</div>
          </div>

          <div style={card}>
            <div style={head}>
              <strong style={{ fontSize: 13 }}>1. Claude (Desktop or Code)</strong>
              <Button small variant={claude.enabled ? 'default' : 'primary'} onClick={() => setBridgeEnabled(!claude.enabled)}>
                {claude.enabled ? 'Disconnect Claude' : 'Connect Claude'}
              </Button>
            </div>
            <div style={note}>
              {dot(claude)}
              {statusText(claude, 'Claude', claude.port)}
            </div>
            <div style={note}>
              Claude Desktop: <b>Settings → Developer → Edit Config</b>, add this to <code>mcpServers</code>, and restart Claude.
            </div>
            <Code>{claudeDesktop}</Code>
            <div style={note}>Claude Code: run this once in a terminal.</div>
            <Code>{claudeCode}</Code>
            <div className="btn-row">
              <CopyBtn which="claude-desktop" text={claudeDesktop} label="Copy Desktop Config" />
              <CopyBtn which="claude-code" text={claudeCode} label="Copy Claude Code Command" />
            </div>
          </div>

          <div style={card}>
            <div style={head}>
              <strong style={{ fontSize: 13 }}>2. ChatGPT (Codex)</strong>
              {chatgpt.enabled ? (
                <Button small icon={<Square size={13} />} onClick={stopSharingWithChatGPT}>
                  Stop Sharing
                </Button>
              ) : (
                <Button small variant="primary" icon={<Share2 size={13} />} onClick={shareProjectWithChatGPT}>
                  Share This Project
                </Button>
              )}
            </div>
            <div style={note}>
              {dot(chatgpt)}
              {chatgpt.enabled ? statusText(chatgpt, 'ChatGPT', chatgpt.port) : `Not sharing "${projectName}" with ChatGPT`}
            </div>
            <div style={note}>
              Add the connector to Codex in <code>~/.codex/config.toml</code> (used by the Codex CLI, IDE extension and app), or as a STDIO server with command{' '}
              <code>node</code> and these arguments in ChatGPT&apos;s MCP settings.
            </div>
            <Code>{codex}</Code>
            <div className="btn-row">
              <CopyBtn which="codex" text={codex} label="Copy Codex Config" />
            </div>
          </div>

          <div style={card}>
            <div style={head}>
              <strong style={{ fontSize: 13 }}>3. Gemini (Antigravity)</strong>
              <Button small variant={gemini.enabled ? 'default' : 'primary'} icon={<Sparkles size={13} />} onClick={() => setGeminiEnabled(!gemini.enabled)}>
                {gemini.enabled ? 'Disconnect Gemini' : 'Connect Gemini'}
              </Button>
            </div>
            <div style={note}>
              {dot(gemini)}
              {statusText(gemini, 'Gemini', gemini.port)}
            </div>
            <div style={note}>
              Add this to Antigravity&apos;s <code>mcp_config.json</code> (MCP servers → Manage → View raw config).
            </div>
            <Code>{geminiCfg}</Code>
            <div className="btn-row">
              <CopyBtn which="gemini" text={geminiCfg} label="Copy Antigravity Config" />
            </div>
          </div>

          <div className="tip" style={{ marginTop: 0 }}>
            The connector also serves Groundwork at <code>http://localhost:7520</code>, which connects most reliably. On the hosted site, allow the
            browser&apos;s prompt to access apps on your device if it asks.
          </div>
        </div>

        <div className="modal-foot">
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Setup for Groundwork Windows: the connector is the groundwork-mcp.exe helper the installer bundles. */
function WindowsConnectorSetup({ onClose }: { onClose: () => void }) {
  const projectName = useStore((s) => s.project.name);
  const { chatgpt, gemini } = useAssistants();
  const [helperPath, setHelperPath] = useState('%LOCALAPPDATA%\\Programs\\Groundwork\\groundwork-mcp.exe');
  const [copied, setCopied] = useState<'tunnel' | 'path' | 'claude' | 'gemini' | null>(null);

  useEffect(() => {
    void getMcpHelperPathNative().then(setHelperPath).catch(() => undefined);
  }, []);

  const tunnelCommand = [
    '$env:CONTROL_PLANE_TUNNEL_ID = Read-Host "Tunnel ID"',
    '$env:CONTROL_PLANE_API_KEY = Read-Host "Tunnel runtime key"',
    `$groundworkHelper = '${helperPath}'`,
    'tunnel-client init --sample sample_mcp_stdio_local --profile groundwork `',
    '  --tunnel-id "$env:CONTROL_PLANE_TUNNEL_ID" `',
    '  --mcp-command "`"$groundworkHelper`" --client chatgpt"',
    'tunnel-client doctor --profile groundwork --explain',
    'tunnel-client run --profile groundwork',
  ].join('\n');

  const claudeCodeCommand = `claude mcp add groundwork-windows -- "${helperPath}"`;
  const antigravityConfig = JSON.stringify(
    {
      mcpServers: {
        'groundwork-windows': {
          command: helperPath,
          args: ['--client', 'gemini'],
        },
      },
    },
    null,
    2,
  );

  const copyText = async (text: string, which: 'tunnel' | 'path' | 'claude' | 'gemini') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied((c) => (c === which ? null : c)), 2000);
    } catch {
      store.toast('Could not copy to clipboard', 'error');
    }
  };

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <MessageSquare size={16} />
          <span className="grow">Connect ChatGPT &amp; AI Assistants</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 12px',
              borderRadius: 8,
              background: chatgpt.enabled ? 'rgba(47,158,68,0.12)' : 'rgba(134,142,150,0.1)',
              border: '1px solid var(--border)',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 13 }}>
              <strong>
                {chatgpt.enabled
                  ? chatgpt.status === 'connected'
                    ? `Sharing "${projectName}" with ChatGPT (connected on port ${chatgpt.port})`
                    : `Sharing "${projectName}" — waiting for tunnel / Codex on port ${chatgpt.port}…`
                  : `Not currently sharing "${projectName}" with ChatGPT`}
              </strong>
              <div style={{ fontSize: 12, opacity: 0.75, marginTop: 2 }}>
                ChatGPT can inspect, edit (with full undo history), and render the shared project.
              </div>
            </div>
            {chatgpt.enabled ? (
              <Button small icon={<Square size={13} />} onClick={stopSharingWithChatGPT}>
                Stop Sharing
              </Button>
            ) : (
              <Button small variant="primary" icon={<Share2 size={13} />} onClick={shareProjectWithChatGPT}>
                Share This Project
              </Button>
            )}
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>1. ChatGPT on the web (OpenAI Secure MCP Tunnel)</strong>
            <div style={{ fontSize: 12, opacity: 0.85 }}>
              Run this in Windows PowerShell with OpenAI&apos;s <code>tunnel-client</code>, then add your private tunnel under ChatGPT Plugins → Add custom MCP server.
            </div>
            <pre style={{ margin: 0, padding: 8, borderRadius: 6, background: '#14171c', color: '#dbe4ee', fontSize: 11, overflowX: 'auto' }}>
              {tunnelCommand}
            </pre>
            <div className="btn-row">
              <Button small icon={copied === 'tunnel' ? <Check size={13} /> : <Copy size={13} />} onClick={() => void copyText(tunnelCommand, 'tunnel')}>
                {copied === 'tunnel' ? 'Copied PowerShell Command' : 'Copy Tunnel Setup Command'}
              </Button>
              <a
                href="https://developers.openai.com/api/docs/guides/secure-mcp-tunnels"
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm"
                style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <ExternalLink size={13} /> Secure Tunnel Guide
              </a>
            </div>
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>2. Local Codex in the ChatGPT Desktop App</strong>
            <div style={{ fontSize: 12, opacity: 0.85 }}>
              In <b>Settings → MCP servers → Add server (STDIO)</b>, set the command to the bundled helper path below and add two arguments: <code>--client</code> and <code>chatgpt</code>.
            </div>
            <code style={{ fontSize: 11, padding: '6px 8px', background: '#14171c', color: '#dbe4ee', borderRadius: 6, wordBreak: 'break-all' }}>
              {helperPath}
            </code>
            <div className="btn-row">
              <Button small icon={copied === 'path' ? <Check size={13} /> : <Copy size={13} />} onClick={() => void copyText(helperPath, 'path')}>
                {copied === 'path' ? 'Copied Path' : 'Copy Helper Path'}
              </Button>
              <Button small icon={copied === 'claude' ? <Check size={13} /> : <Copy size={13} />} onClick={() => void copyText(claudeCodeCommand, 'claude')}>
                {copied === 'claude' ? 'Copied Claude Code Cmd' : 'Copy Claude Code Setup'}
              </Button>
            </div>
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>3. Antigravity (Gemini 4 Neon)</strong>
              <Button small variant={gemini.enabled ? 'default' : 'primary'} onClick={() => setGeminiEnabled(!gemini.enabled)}>
                {gemini.enabled ? 'Disconnect Gemini' : 'Connect Gemini'}
              </Button>
            </div>
            <div style={{ fontSize: 12, opacity: 0.85 }}>
              Add this to <code>%USERPROFILE%\.gemini\config\mcp_config.json</code> and enable <b>Connect Gemini (Antigravity)</b> above:
            </div>
            <pre style={{ margin: 0, padding: 8, borderRadius: 6, background: '#14171c', color: '#dbe4ee', fontSize: 11, overflowX: 'auto' }}>
              {antigravityConfig}
            </pre>
            <div className="btn-row">
              <Button small icon={copied === 'gemini' ? <Check size={13} /> : <Copy size={13} />} onClick={() => void copyText(antigravityConfig, 'gemini')}>
                {copied === 'gemini' ? 'Copied Antigravity Config' : 'Copy Antigravity mcp_config.json'}
              </Button>
            </div>
          </div>
        </div>

        <div className="modal-foot">
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
