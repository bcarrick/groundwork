import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { loadCatalogCounts, parseProject, serializeProject } from './model/project';
import type { Project } from './model/types';
import { GroundworkViewport } from './scene/viewport';

const isTauri = '__TAURI_INTERNALS__' in window;

const viewportEl = document.getElementById('viewport')!;
const projectNameEl = document.getElementById('project-name')!;
const summaryEl = document.getElementById('summary')!;
const catalogSummaryEl = document.getElementById('catalog-summary')!;
const statusEl = document.getElementById('status')!;
const btnOpen = document.getElementById('btn-open') as HTMLButtonElement;
const btnSample = document.getElementById('btn-sample') as HTMLButtonElement;
const btnSave = document.getElementById('btn-save') as HTMLButtonElement;
const btnFrame = document.getElementById('btn-frame') as HTMLButtonElement;

const viewport = new GroundworkViewport(viewportEl);
let currentProject: Project | null = null;

function setStatus(message: string): void {
  statusEl.textContent = message;
}

function renderSummary(project: Project): void {
  const counts = new Map<string, number>();
  for (const obj of project.objects) {
    counts.set(obj.type, (counts.get(obj.type) ?? 0) + 1);
  }

  const rows: Array<[string, string]> = [
    ['Units', project.units],
    ['Site', `${project.site.width.toFixed(1)} × ${project.site.depth.toFixed(1)} m`],
    ['Objects', String(project.objects.length)],
    ['Plants', String(counts.get('plant') ?? 0)],
    ['Items', String(counts.get('item') ?? 0)],
    ['Houses', String(counts.get('house') ?? 0)],
    ['Hardscape', String(counts.get('hardscape') ?? 0)],
    ['Walls / Fences', String(counts.get('wall') ?? 0)],
  ];

  summaryEl.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
}

function applyProject(project: Project, sourceLabel: string): void {
  currentProject = project;
  projectNameEl.textContent = project.name || sourceLabel;
  btnSave.disabled = false;
  viewport.loadProject(project);
  renderSummary(project);
  setStatus(`Loaded ${sourceLabel} (${project.objects.length} objects)`);
}

async function openProjectFile(): Promise<void> {
  try {
    if (isTauri) {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Groundwork Project', extensions: ['json', 'groundwork.json'] }],
      });
      if (typeof selected !== 'string') return;
      const content = await invoke<string>('read_project_file', { path: selected });
      applyProject(parseProject(content), selected);
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.groundwork.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const content = await file.text();
      applyProject(parseProject(content), file.name);
    };
    input.click();
  } catch (err) {
    setStatus(`Open failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function saveProjectFile(): Promise<void> {
  if (!currentProject) return;
  try {
    const content = serializeProject(currentProject);
    if (isTauri) {
      const target = await save({
        defaultPath: `${currentProject.name || 'project'}.groundwork.json`,
        filters: [{ name: 'Groundwork Project', extensions: ['groundwork.json', 'json'] }],
      });
      if (!target) return;
      await invoke('write_project_file', { path: target, content });
      setStatus(`Saved to ${target}`);
      return;
    }

    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentProject.name || 'project'}.groundwork.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus('Downloaded .groundwork.json');
  } catch (err) {
    setStatus(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function loadSample(): Promise<void> {
  try {
    setStatus('Loading sample project…');
    const text = await fetch('/fixtures/Sample-Backyard.groundwork.json').then((r) => r.text());
    applyProject(parseProject(text), 'Sample-Backyard.groundwork.json');
  } catch (err) {
    setStatus(`Could not load sample: ${err instanceof Error ? err.message : String(err)}`);
  }
}

btnOpen.addEventListener('click', () => void openProjectFile());
btnSample.addEventListener('click', () => void loadSample());
btnSave.addEventListener('click', () => void saveProjectFile());
btnFrame.addEventListener('click', () => viewport.frameSite());

window.addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') {
    viewport.frameSite();
  }
});

void loadCatalogCounts()
  .then((counts) => {
    catalogSummaryEl.innerHTML = [
      ['Plants', counts.plants],
      ['Items', counts.items],
      ['Materials', counts.materials],
      ['Wall Presets', counts.wallPresets],
    ]
      .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
      .join('');
  })
  .catch(() => {
    catalogSummaryEl.innerHTML = '<dt>Status</dt><dd>Unavailable</dd>';
  });

void loadSample();
