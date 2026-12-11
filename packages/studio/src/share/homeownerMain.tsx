// Entry for the homeowner proposal page (/p/{shareId}). Loads only the viewer: no sign-in, autosave or shortcuts.
import { createRoot } from 'react-dom/client';
import { HomeownerView } from './HomeownerView';

export function startHomeownerPage(shareId: string) {
  createRoot(document.getElementById('root')!).render(<HomeownerView shareId={shareId} />);
}
