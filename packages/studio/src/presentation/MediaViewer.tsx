// Media viewer: browse, download, share and delete project photos and videos.
import { useEffect, useMemo, useState } from 'react';
import { X, Download, Trash2, Share2 } from 'lucide-react';
import { listMedia, deleteMedia, downloadBlob, type MediaItem } from '../app/persistence';
import { IconButton } from '../ui/kit';

export function MediaViewer(p: { onClose: () => void }) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const refresh = () => listMedia().then(setItems);
  useEffect(() => {
    refresh();
  }, []);
  const urls = useMemo(() => new Map(items.map((m) => [m.id, URL.createObjectURL(m.blob)])), [items]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="modal wide">
        <div className="modal-head">
          <span className="grow">Media viewer ({items.length})</span>
          <button className="icon-btn" onClick={p.onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {items.length === 0 ? (
            <div className="empty">No photos or videos yet. Capture them in the Present stage.</div>
          ) : (
            <div className="media-grid">
              {items.map((m) => (
                <div key={m.id} className="media-card">
                  {m.kind === 'photo' ? <img src={urls.get(m.id)} /> : <video src={urls.get(m.id)} controls />}
                  <div className="meta">
                    <span className="grow" title={m.name}>
                      {m.width ? `${m.width}×${m.height} · ` : ''}
                      {new Date(m.created).toLocaleDateString()}
                    </span>
                    <IconButton label="Download" onClick={() => downloadBlob(m.blob, m.name)}>
                      <Download size={14} />
                    </IconButton>
                    {'share' in navigator && (
                      <IconButton
                        label="Share"
                        onClick={() => {
                          const f = new File([m.blob], m.name, { type: m.blob.type });
                          (navigator as any).share({ files: [f], title: m.name }).catch(() => undefined);
                        }}
                      >
                        <Share2 size={14} />
                      </IconButton>
                    )}
                    <IconButton
                      label="Delete"
                      onClick={async () => {
                        if (!confirm('Delete this file from the media viewer?')) return;
                        await deleteMedia(m.id);
                        refresh();
                      }}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
