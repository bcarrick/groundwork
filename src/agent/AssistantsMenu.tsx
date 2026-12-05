// Assistants toolbar menu (ChatGPT + Claude) and Connect ChatGPT setup dialog.
import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Sparkles, Check, Copy, ExternalLink, Share2, Square, X } from 'lucide-react';
import {
  useAssistants,
  setBridgeEnabled,
  setGeminiEnabled,
  shareProjectWithChatGPT,
  stopSharingWithChatGPT,
} from './bridge';
import { store, useStore } from '../app/store';
import { getMcpHelperPathNative } from '../app/desktop';
import { Button } from '../ui/kit';

export function AssistantsButton(p: { dark?: boolean; align?: 'left' | 'right'; dropUp?: boolean }) {
  const { claude, chatgpt, gemini } = useAssistants();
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

          <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '2px 4px' }} />

          <button
            className="btn btn-sm btn-ghost"
            style={{ justifyContent: 'flex-start', color: '#f1f3f5' }}
            onClick={() => {
              setOpen(false);
              store.set({ dialog: { kind: 'chatgpt' } });
            }}
          >
            <MessageSquare size={14} />
            Setup ChatGPT / Gemini MCP…
            {chatgpt.enabled && <span style={{ marginLeft: 'auto', fontSize: 11, color: '#51cf66' }}>Active</span>}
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
              setBridgeEnabled(!claude.enabled);
              setOpen(false);
            }}
          >
            <Sparkles size={14} />
            {claude.enabled ? 'Disconnect Claude' : 'Connect Claude'}
            {claude.status === 'connected' && <span style={{ marginLeft: 'auto', fontSize: 11, color: '#51cf66' }}>Live</span>}
          </button>
        </div>
      )}
    </div>
  );
}

export function ChatGPTDialog({ onClose }: { onClose: () => void }) {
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
