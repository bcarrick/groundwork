// "Reviewed field summaries": read-only list of AI summaries reviewed and saved in Landscape Logics Field on a phone.
// Used in the desktop Details tab (Panel.tsx) and the mobile viewer's Details tab (MobileEditor.tsx).
import { CloudOff, Loader2, Lock, Smartphone } from 'lucide-react';
import { useFieldSummaries, type FieldSummariesState } from '../cloud/fieldSummaries';
import { useStore } from '../app/store';
import { cx } from './kit';

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function fmtReviewed(ms: number | null) {
  return ms === null ? 'Review date pending' : `Reviewed ${dateFmt.format(new Date(ms))}`;
}

export function summariesCountLabel(s: FieldSummariesState) {
  return s.status === 'ready' && s.items.length ? String(s.items.length) : undefined;
}

/** The list itself; `variant` picks desktop inspector or mobile sheet styling. */
export function FieldSummariesList({ variant = 'desktop' }: { variant?: 'desktop' | 'mobile' }) {
  const projectId = useStore((s) => s.project.id);
  const s = useFieldSummaries(projectId);
  return <FieldSummariesView state={s} variant={variant} />;
}

export function FieldSummariesView({ state: s, variant }: { state: FieldSummariesState; variant: 'desktop' | 'mobile' }) {
  const note = (icon: React.ReactNode, text: string) => (
    <div className="fs-note" role="status">
      {icon}
      <span>{text}</span>
    </div>
  );
  let body: React.ReactNode;
  if (s.status === 'loading') body = note(<Loader2 size={13} className="spin" />, 'Loading summaries…');
  else if (s.status === 'signed-out') body = note(<Lock size={13} />, 'Sign in to see summaries saved from Landscape Logics Field.');
  else if (s.status === 'denied') body = note(<Lock size={13} />, 'Your account can’t view summaries for this project. It may have been deleted, or it belongs to another account.');
  else if (s.status === 'error') body = note(<CloudOff size={13} />, `Couldn’t load summaries: ${s.message}`);
  else {
    body = (
      <>
        {s.offline && note(<CloudOff size={13} />, s.items.length ? 'Offline: showing summaries saved on this device.' : 'Offline: summaries will load when you reconnect.')}
        {s.items.length === 0 && !s.offline && note(<Smartphone size={13} />, 'No reviewed summaries yet. Summaries reviewed and saved in Landscape Logics Field on a phone show up here.')}
        {s.items.length > 0 && (
          <ul className="fs-list">
            {s.items.map((it) => (
              <li key={it.id} className="fs-item">
                <div className="fs-date">{fmtReviewed(it.reviewedAt)}</div>
                <div className="fs-text">{it.text}</div>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }
  return (
    <div className={cx('fs', variant === 'mobile' && 'fs-mobile')} aria-label="Reviewed field summaries">
      {body}
    </div>
  );
}
