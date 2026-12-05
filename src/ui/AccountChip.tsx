// Signed-in account, cloud sync status and Sign out, for the Home sidebar.
import { useState } from 'react';
import { Cloud, CloudOff, LogOut, RefreshCw, AlertTriangle } from 'lucide-react';
import { useAuth } from '../cloud/auth';
import { useSyncStatus } from '../cloud/sync';
import { endUserSession } from '../cloud/session';

export function AccountChip() {
  const { user } = useAuth();
  const sync = useSyncStatus();
  const [leaving, setLeaving] = useState(false);
  if (!user) return null;
  const label =
    sync.status === 'synced'
      ? 'Synced to your account'
      : sync.status === 'syncing'
        ? 'Syncing…'
        : sync.status === 'offline'
          ? 'Offline — will sync later'
          : sync.status === 'error'
            ? 'Sync problem'
            : 'Not syncing';
  const icon =
    sync.status === 'synced' ? <Cloud size={12} /> : sync.status === 'syncing' ? <RefreshCw size={12} className="spin" /> : sync.status === 'error' ? <AlertTriangle size={12} /> : <CloudOff size={12} />;
  const initial = (user.displayName || user.email || '?').trim()[0]?.toUpperCase();
  return (
    <div className="account-chip">
      {user.photoURL ? <img className="account-avatar" src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <span className="account-avatar">{initial}</span>}
      <div className="account-text">
        <span className="account-name" title={user.email ?? ''}>
          {user.displayName || user.email}
        </span>
        <span className={'account-sync ' + sync.status} title={sync.error ?? label}>
          {icon} {label}
        </span>
      </div>
      <button
        className="icon-btn"
        title="Sign out"
        aria-label="Sign out"
        disabled={leaving}
        onClick={() => {
          setLeaving(true);
          void endUserSession().finally(() => setLeaving(false));
        }}
      >
        <LogOut size={14} />
      </button>
    </div>
  );
}
