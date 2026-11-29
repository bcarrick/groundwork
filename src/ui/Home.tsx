import { useEffect, useState } from 'react';
import { FilePlus2, FolderOpen, Sparkles, Upload, Trash2, Settings, Mountain } from 'lucide-react';
import { store } from '../app/store';
import { listProjects, loadProject, deleteProject, latestAutosave, type ProjectMeta } from '../app/persistence';
import { importFlow, newProjectFlow } from '../app/commands';
import { buildDemoProject } from '../demo/demo';
import { IconButton } from './kit';
import { ClaudeButton } from '../agent/ClaudeButton';

export function Home() {
  const [list, setList] = useState<ProjectMeta[]>([]);
  const refresh = () => listProjects().then(setList);
  useEffect(() => {
    refresh();
  }, []);
  const open = async (id: string) => {
    const p = await loadProject(id);
    if (!p) return store.toast('Project not found', 'error');
    const auto = await latestAutosave(id);
    if (auto && auto.t > p.modified + 1000 && confirm('A newer autosave of this project exists. Restore it?')) store.loadProject(auto.p);
    else store.loadProject(p);
  };
  return (
    <div className="home">
      <div className="home-inner">
        <div className="home-hero">
          <div className="brand-logo" style={{ width: 52, height: 52, borderRadius: 14 }}>
            <Mountain color="#e8f5e9" size={28} />
          </div>
          <div style={{ flex: 1 }}>
            <h1>Groundwork</h1>
            <p>3D landscape and outdoor living design: draw in 2D, design in 3D, present, and produce build-ready plans.</p>
          </div>
          <ClaudeButton />
          <IconButton label="Configuration" onClick={() => store.set({ dialog: { kind: 'config' } })}>
            <Settings size={18} />
          </IconButton>
        </div>
        <div className="home-actions">
          <div className="home-card" onClick={newProjectFlow}>
            <div className="ic">
              <FilePlus2 size={18} />
            </div>
            <h3>New project</h3>
            <p>Start on an empty lot, or type the client's address to load aerial imagery and terrain.</p>
          </div>
          <div className="home-card" onClick={() => store.loadProject(buildDemoProject())}>
            <div className="ic">
              <Sparkles size={18} />
            </div>
            <h3>Open sample backyard</h3>
            <p>A complete design with a house, patio, deck, pergola, kitchen, fire pit, plantings and lighting.</p>
          </div>
          <div className="home-card" onClick={importFlow}>
            <div className="ic">
              <Upload size={18} />
            </div>
            <h3>Open project file</h3>
            <p>Import a .groundwork.json file shared by another designer.</p>
          </div>
        </div>
        <h2 className="home-h">
          <FolderOpen size={15} style={{ verticalAlign: -2 }} /> Recent projects
        </h2>
        {list.length === 0 ? (
          <div className="empty">No saved projects yet. Projects you save appear here.</div>
        ) : (
          <div className="recent-grid">
            {list.map((m) => (
              <div key={m.id} className="recent-card" onClick={() => open(m.id)}>
                <div className="recent-thumb" style={m.thumb ? { backgroundImage: `url(${m.thumb})` } : undefined} />
                <div className="recent-meta">
                  <b>{m.name}</b>
                  <span>
                    {m.client ? m.client + ' · ' : ''}
                    {new Date(m.modified).toLocaleString()} · {m.objects} objects
                  </span>
                </div>
                <IconButton
                  label="Delete project"
                  className="recent-del"
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (confirm(`Delete "${m.name}"? This cannot be undone.`)) {
                      await deleteProject(m.id);
                      refresh();
                    }
                  }}
                >
                  <Trash2 size={14} />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
