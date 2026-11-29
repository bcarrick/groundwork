// PDF, PNG and print output for construction pages.
import { jsPDF } from 'jspdf';
import type { Page } from '../model/types';
import { store } from '../app/store';
import { pageCanvas, pageSize } from './pages';
import { downloadBlob, safeName } from '../app/persistence';
import { isMacApp, nativePrintPDF } from '../platform/mac';

export async function exportPDF(pages: Page[], dpi = 200) {
  const blob = await buildPDF(pages, dpi);
  if (blob) downloadBlob(blob, `${safeName(store.get().project.name)}-plans.pdf`);
}

async function buildPDF(pages: Page[], dpi: number): Promise<Blob | null> {
  const project = store.get().project;
  const site = store.site();
  let doc: jsPDF | null = null;
  for (const p of pages) {
    const { w, h } = pageSize(p);
    const c = pageCanvas(p, project, site, dpi);
    const img = c.toDataURL('image/jpeg', 0.92);
    const orientation = w >= h ? 'landscape' : 'portrait';
    if (!doc) doc = new jsPDF({ orientation, unit: 'in', format: [Math.min(w, h), Math.max(w, h)] });
    else doc.addPage([Math.min(w, h), Math.max(w, h)], orientation);
    doc.addImage(img, 'JPEG', 0, 0, w, h);
    await new Promise((r) => setTimeout(r, 0));
  }
  return doc ? doc.output('blob') : null;
}

export function exportPagePNG(page: Page, dpi = 200, type: 'png' | 'jpg' = 'png') {
  const project = store.get().project;
  const c = pageCanvas(page, project, store.site(), dpi);
  c.toBlob((b) => b && downloadBlob(b, `${safeName(project.name)}-${safeName(page.name)}.${type}`), type === 'png' ? 'image/png' : 'image/jpeg', 0.92);
}

export function printPages(pages: Page[], dpi = 150) {
  const project = store.get().project;
  if (isMacApp()) {
    // The Mac app prints through the native print dialog.
    buildPDF(pages, dpi).then((b) => b && nativePrintPDF(b, project.name));
    return;
  }
  const site = store.site();
  const w = window.open('', '_blank');
  if (!w) {
    store.toast('Allow pop-ups to print', 'error');
    return;
  }
  const first = pageSize(pages[0]);
  const imgs = pages.map((p) => `<img src="${pageCanvas(p, project, site, dpi).toDataURL('image/jpeg', 0.9)}" />`).join('');
  w.document.write(
    `<!doctype html><html><head><title>${project.name}</title><style>@page{size:${first.w}in ${first.h}in;margin:0}body{margin:0}img{width:${first.w}in;height:${first.h}in;display:block;page-break-after:always}</style></head><body>${imgs}<script>window.onload=()=>{setTimeout(()=>window.print(),300)}<\/script></body></html>`,
  );
  w.document.close();
}
