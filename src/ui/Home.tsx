import { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Folder,
  FolderOpen,
  FilePlus2,
  Sparkles,
  Upload,
  Settings,
  Mountain,
  Camera,
  Monitor,
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ExternalLink,
  RefreshCw,
  Image as ImageIcon,
  Users,
  Kanban,
} from 'lucide-react';
import { store } from '../app/store';
import {
  listProjects,
  loadProject,
  latestAutosave,
  parseProjectText,
  type ProjectMeta,
} from '../app/persistence';
import { listClients } from '../crm/clients';
import type { ClientRecord } from '../crm/types';
import { PipelineView } from '../crm/PipelineView';
import { ClientDirectory } from '../crm/ClientDirectory';
import { importFlow, newProjectFlow } from '../app/commands';
import {
  isTauri,
  listQuickFoldersNative,
  listDirectoryEntriesNative,
  readProjectFileNative,
  openInExplorerNative,
  type QuickFolder,
  type DirEntryInfo,
} from '../app/desktop';
import { buildDemoProject } from '../demo/demo';
import { IconButton, cx } from './kit';
import { AssistantsButton } from '../agent/AssistantsMenu';
import { ImageGrid, ImageViewer, Thumb } from './FolderImages';

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDate(ms: number) {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

function folderIcon(id: string) {
  switch (id) {
    case 'captures':
      return <Camera size={15} />;
    case 'desktop':
      return <Monitor size={15} />;
    case 'downloads':
      return <Download size={15} />;
    default:
      return <Folder size={15} />;
  }
}

function baseName(p: string) {
  const clean = p.replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

function parentDir(p: string) {
  const clean = p.replace(/[\\/]+$/, '');
  const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  if (idx <= 0) return clean;
  const par = clean.slice(0, idx);
  return /^[A-Za-z]:$/.test(par) ? par + '\\' : par;
}

export function Home() {
  const [recents, setRecents] = useState<ProjectMeta[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [quickFolders, setQuickFolders] = useState<QuickFolder[]>([]);
  const [activeNav, setActiveNav] = useState<'recents' | 'clients' | string>('recents');
  const [dirPath, setDirPath] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [entries, setEntries] = useState<DirEntryInfo[]>([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const refreshAll = () => {
    void listProjects().then(setRecents);
    void listClients().then(setClients);
  };

  useEffect(() => {
    refreshAll();
    if (isTauri()) {
      listQuickFoldersNative()
        .then(setQuickFolders)
        .catch(() => setQuickFolders([]));
    }
  }, []);

  const loadDir = async (path: string, pushHistory = false) => {
    setLoadingDir(true);
    setSelectedPath(null);
    setViewerIndex(null);
    if (pushHistory && dirPath) {
      setHistory((h) => [...h, dirPath]);
    }
    setDirPath(path);
    try {
      const list = await listDirectoryEntriesNative(path);
      setEntries(list);
    } catch (e) {
      setEntries([]);
      store.toast('Could not open folder: ' + (e instanceof Error ? e.message : String(e)), 'error');
    } finally {
      setLoadingDir(false);
    }
  };

  const openRecent = async (id: string) => {
    const p = await loadProject(id);
    if (!p) return store.toast('Project not found', 'error');
    const auto = await latestAutosave(id);
    if (auto && auto.t > p.modified + 1000 && confirm('A newer autosave of this project exists. Restore it?')) {
      store.loadProject(auto.p);
    } else {
      store.loadProject(p);
    }
  };

  const openDiskProject = async (path: string) => {
    try {
      const text = await readProjectFileNative(path);
      const proj = parseProjectText(text);
      store.loadProject(proj);
      store.toast(`Opened ${baseName(path)}`, 'success');
    } catch (e) {
      store.toast('Could not open file: ' + (e instanceof Error ? e.message : String(e)), 'error');
    }
  };

  const selectFolder = (f: QuickFolder) => {
    setActiveNav(f.id);
    setHistory([]);
    setQuery('');
    void loadDir(f.path, false);
  };

  const goBack = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    void loadDir(prev, false);
  };

  const goUp = () => {
    if (!dirPath) return;
    const par = parentDir(dirPath);
    if (par && par !== dirPath) void loadDir(par, true);
  };

  const q = query.trim().toLowerCase();

  const filteredEntries = useMemo(
    () => entries.filter((e) => !q || e.name.toLowerCase().includes(q)),
    [entries, q],
  );

  const fileRows = useMemo(() => filteredEntries.filter((e) => !e.is_image), [filteredEntries]);
  const images = useMemo(() => filteredEntries.filter((e) => e.is_image), [filteredEntries]);
  const openImage = (path: string) => {
    const i = images.findIndex((im) => im.path === path);
    if (i >= 0) setViewerIndex(i);
  };

  const selectedEntry = useMemo(
    () => entries.find((e) => e.path === selectedPath) ?? null,
    [entries, selectedPath],
  );

  const activeFolderMeta = quickFolders.find((f) => f.id === activeNav);

  return (
    <div className="home-shell">
      {/* Left sidebar */}
      <aside className="home-side">
        <div className="home-brand">
          <div className="brand-logo" style={{ width: 32, height: 32, borderRadius: 9 }}>
            <Mountain color="#e8f5e9" size={18} />
          </div>
          <div>
            <div className="home-brand-title">Groundwork</div>
            <div className="home-brand-sub">Landscape Studio</div>
          </div>
        </div>

        <button
          className={cx('home-nav-item', activeNav === 'recents' && 'active')}
          onClick={() => {
            setActiveNav('recents');
            setDirPath(null);
            setSelectedPath(null);
            setQuery('');
          }}
        >
          <Kanban size={15} />
          Projects &amp; Pipeline
        </button>

        <button
          className={cx('home-nav-item', activeNav === 'clients' && 'active')}
          onClick={() => {
            setActiveNav('clients');
            setDirPath(null);
            setSelectedPath(null);
            setQuery('');
          }}
        >
          <Users size={15} />
          <span className="grow" style={{ textAlign: 'left' }}>Clients</span>
          {clients.length > 0 && <span className="nav-count">{clients.length}</span>}
        </button>

        {quickFolders.length > 0 && (
          <>
            <div className="home-side-group">Locations</div>
            {quickFolders.map((f) => (
              <button
                key={f.id}
                className={cx('home-nav-item', activeNav === f.id && 'active')}
                onClick={() => selectFolder(f)}
                title={f.path}
              >
                {folderIcon(f.id)}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
              </button>
            ))}
          </>
        )}

        <div className="home-side-group">Tools</div>
        <button className="home-nav-item" onClick={() => store.set({ dialog: { kind: 'property-capture' } })}>
          <Camera size={15} />
          Capture Property…
        </button>
        <button className="home-nav-item" onClick={() => store.loadProject(buildDemoProject())}>
          <Sparkles size={15} />
          Sample Backyard
        </button>

        <div className="home-side-foot">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <AssistantsButton dark align="left" dropUp />
            <IconButton label="Settings" onClick={() => store.set({ dialog: { kind: 'config' } })}>
              <Settings size={15} />
            </IconButton>
          </div>
        </div>
      </aside>

      {/* Main browser pane */}
      <main className="home-main">
        <header className="home-topbar">
          {dirPath && (
            <>
              <IconButton label="Back" disabled={!history.length} onClick={goBack}>
                <ChevronLeft size={16} />
              </IconButton>
              <IconButton label="Parent folder" onClick={goUp}>
                <ArrowUp size={15} />
              </IconButton>
            </>
          )}
          <div className="home-crumb" title={dirPath ?? (activeNav === 'clients' ? 'Client Directory' : 'Projects & Pipeline')}>
            {activeNav === 'recents' ? (
              <Kanban size={14} color="#a6cbb0" />
            ) : activeNav === 'clients' ? (
              <Users size={14} color="#a6cbb0" />
            ) : (
              <FolderOpen size={14} color="#a6cbb0" />
            )}
            <span>{dirPath ? baseName(dirPath) : activeNav === 'clients' ? 'Client Directory' : 'Projects & Pipeline'}</span>
          </div>
          {dirPath && (
            <>
              <IconButton label="Refresh folder" onClick={() => void loadDir(dirPath, false)}>
                <RefreshCw size={14} />
              </IconButton>
              <IconButton label="Show in Explorer" onClick={() => void openInExplorerNative(dirPath)}>
                <ExternalLink size={14} />
              </IconButton>
            </>
          )}
          <div className="grow" />
          <div className="home-search">
            <Search size={14} color="#6e7785" />
            <input
              placeholder={dirPath ? 'Filter folder…' : activeNav === 'clients' ? 'Search clients…' : 'Search projects, clients, quotes…'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </header>

        <div className="home-content">
          {activeNav === 'recents' ? (
            <>
              <div className="home-section-label">Start</div>
              <div className="home-quick-row">
                <button className="home-quick-card" onClick={newProjectFlow}>
                  <div className="home-quick-ic">
                    <FilePlus2 size={18} />
                  </div>
                  <div>
                    <h3>New Empty Lot</h3>
                    <p>Start a clean 2D &amp; 3D site plan or enter an address.</p>
                  </div>
                </button>
                <button
                  className="home-quick-card"
                  onClick={() => store.set({ dialog: { kind: 'property-capture' } })}
                >
                  <div className="home-quick-ic">
                    <Camera size={18} />
                  </div>
                  <div>
                    <h3>Capture Property</h3>
                    <p>Download aerials, footprint, slope &amp; Street View for an address.</p>
                  </div>
                </button>
                <a className="home-quick-card" href="/field/" style={{ textDecoration: 'none' }}>
                  <div className="home-quick-ic"><Camera size={18} /></div>
                  <div><h3>Field Visits</h3><p>Map and document a site visit, or open a synced visit ZIP.</p></div>
                </a>
                <button
                  className="home-quick-card"
                  onClick={() => store.loadProject(buildDemoProject())}
                >
                  <div className="home-quick-ic">
                    <Sparkles size={18} />
                  </div>
                  <div>
                    <h3>Sample Backyard</h3>
                    <p>Explore a finished house, patio, pergola, pool &amp; plantings.</p>
                  </div>
                </button>
                <button className="home-quick-card" onClick={importFlow}>
                  <div className="home-quick-ic">
                    <Upload size={18} />
                  </div>
                  <div>
                    <h3>Open Project File</h3>
                    <p>Open any .gwnative or .groundwork.json project.</p>
                  </div>
                </button>
              </div>

              <div className="home-section-label">
                <Clock size={12} /> Project Pipeline ({recents.length})
              </div>
              <PipelineView
                projects={recents}
                clients={clients}
                query={query}
                onOpen={(id) => void openRecent(id)}
                onRefresh={refreshAll}
              />
            </>
          ) : activeNav === 'clients' ? (
            <ClientDirectory
              clients={clients}
              projects={recents}
              query={query}
              onOpenProject={(id) => void openRecent(id)}
              onRefresh={refreshAll}
            />
          ) : (
            <>
              <div className="home-section-label">
                <Folder size={12} /> {activeFolderMeta?.name ?? 'Folder'} · {dirPath}
              </div>
              {loadingDir ? (
                <div className="empty">Loading folder…</div>
              ) : filteredEntries.length === 0 ? (
                <div className="empty">
                  No subfolders, pictures or Groundwork project files (.gwnative, .groundwork.json) found here.
                </div>
              ) : (
                <>
                <div className="file-list">
                  {fileRows.map((entry) => {
                    const sel = selectedPath === entry.path;
                    return (
                      <div
                        key={entry.path}
                        className={cx('file-row', sel && 'selected')}
                        onClick={() => setSelectedPath(entry.path)}
                        onDoubleClick={() => {
                          if (entry.is_dir) void loadDir(entry.path, true);
                          else void openDiskProject(entry.path);
                        }}
                      >
                        {entry.is_dir && entry.preview ? (
                          <Thumb path={entry.preview} className="folder-thumb" alt={entry.name} />
                        ) : entry.is_dir ? (
                          <Folder size={17} color={entry.is_capture ? '#a6cbb0' : '#63a4ff'} />
                        ) : (
                          <svg width="22" height="24" viewBox="0 0 24 26" style={{ flex: 'none' }} aria-hidden="true">
                            <path d="M4 1.5h11.5L20.5 6.5V22.5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V3.5a2 2 0 0 1 2-2Z" fill="#f7f8f4" stroke="#9db0a0" strokeWidth="1.2" />
                            <path d="M15.5 1.5V5.5a1 1 0 0 0 1 1h4" fill="#dfe9e0" stroke="#9db0a0" strokeWidth="1.1" strokeLinejoin="round" />
                            <rect x="4.5" y="8" width="13.5" height="10.5" rx="2" fill="#9bcce0" />
                            <circle cx="14.5" cy="11" r="1.7" fill="#fef3ce" />
                            <path d="M4.5 14.5 Q8.5 11.5 12.5 14 T18 13.5 L18 18.5 L4.5 18.5 Z" fill="#639d53" />
                            <path d="M4.5 16.3 Q9.5 14.5 14 16.5 T18 15.8 L18 18.5 L4.5 18.5 Z" fill="#295930" />
                            <rect x="5" y="20.2" width="12.5" height="2.4" rx="1.2" fill="#1d3b2e" />
                          </svg>
                        )}
                        <span className="file-row-name">{entry.name}</span>
                        {entry.is_capture && <span className="file-badge">Property Capture</span>}
                        {!entry.is_dir && <span className="file-row-meta">{fmtBytes(entry.size)}</span>}
                        <span className="file-row-meta" style={{ width: 92, textAlign: 'right' }}>
                          {fmtDate(entry.modified_ms)}
                        </span>
                        {entry.is_dir ? (
                          <IconButton
                            label="Open folder"
                            onClick={(e) => {
                              e.stopPropagation();
                              void loadDir(entry.path, true);
                            }}
                          >
                            <ChevronRight size={15} />
                          </IconButton>
                        ) : (
                          <button
                            className="btn btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              void openDiskProject(entry.path);
                            }}
                          >
                            Open
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {images.length > 0 && (
                  <>
                    <div className="home-section-label" style={{ marginTop: fileRows.length ? 18 : 0 }}>
                      <ImageIcon size={12} /> Pictures · {images.length}
                    </div>
                    <ImageGrid images={images} selectedPath={selectedPath} onSelect={setSelectedPath} onOpen={setViewerIndex} />
                  </>
                )}
                </>
              )}
            </>
          )}
        </div>
        {viewerIndex !== null && images[viewerIndex] && (
          <ImageViewer images={images} index={viewerIndex} onIndex={setViewerIndex} onClose={() => setViewerIndex(null)} />
        )}

        {/* Bottom action bar matching Mac Open dialog */}
        <footer className="home-foot">
          <button className="btn btn-primary" onClick={newProjectFlow}>
            <FilePlus2 size={14} /> New Document
          </button>
          <button className="btn" onClick={() => store.set({ dialog: { kind: 'property-capture' } })}>
            <Camera size={14} /> Capture Property…
          </button>
          <div className="grow" />
          <button
            className="btn"
            onClick={() => {
              if (selectedEntry?.is_image) openImage(selectedEntry.path);
              else if (selectedEntry && !selectedEntry.is_dir) void openDiskProject(selectedEntry.path);
              else if (selectedEntry && selectedEntry.is_dir) void loadDir(selectedEntry.path, true);
              else void importFlow();
            }}
          >
            <FolderOpen size={14} />
            {selectedEntry
              ? selectedEntry.is_image
                ? 'View Picture'
                : selectedEntry.is_dir
                ? 'Open Folder'
                : 'Open Selected'
              : 'Browse Files…'}
          </button>
        </footer>
      </main>
    </div>
  );
}
