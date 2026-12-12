// Images in the Home folder browser: lazy thumbnails, a grid of the folder's pictures, and a full-size
// viewer with previous / next. Pictures are read through the native read_image_data_url command and
// shrunk to small JPEG thumbnails once, so large contact sheets don't weigh down the list.

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, FolderOpen, Image as ImageIcon, X } from 'lucide-react';
import { readImageDataUrlNative, openPathDefaultNative, openInExplorerNative, type DirEntryInfo } from '@landscapelogics/platform';
import { cx } from './kit';

const THUMB_PX = 360;
const thumbCache = new Map<string, Promise<string>>();
const fullCache = new Map<string, Promise<string>>();
let active = 0;
const queue: Array<() => void> = [];

/** At most 4 files are read at once, so opening a folder of 40 photos stays responsive. */
function limited<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      active++;
      job()
        .then(resolve, reject)
        .finally(() => {
          active--;
          queue.shift()?.();
        });
    };
    if (active < 4) run();
    else queue.push(run);
  });
}

export function fullImage(path: string): Promise<string> {
  let p = fullCache.get(path);
  if (!p) {
    p = limited(() => readImageDataUrlNative(path));
    p.catch(() => fullCache.delete(path));
    fullCache.set(path, p);
    if (fullCache.size > 24) fullCache.delete(fullCache.keys().next().value as string);
  }
  return p;
}

export function thumbnail(path: string): Promise<string> {
  let p = thumbCache.get(path);
  if (!p) {
    p = fullImage(path).then(
      (url) =>
        new Promise<string>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const k = Math.min(1, THUMB_PX / Math.max(img.naturalWidth, img.naturalHeight));
            if (k >= 1) return resolve(url);
            const c = document.createElement('canvas');
            c.width = Math.round(img.naturalWidth * k);
            c.height = Math.round(img.naturalHeight * k);
            c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
            resolve(c.toDataURL('image/jpeg', 0.82));
          };
          img.onerror = () => resolve(url);
          img.src = url;
        }),
    );
    p.catch(() => thumbCache.delete(path));
    thumbCache.set(path, p);
  }
  return p;
}

/** A thumbnail that loads when it scrolls into view. */
export function Thumb({ path, className, alt }: { path: string; className?: string; alt?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSrc(null);
    setFailed(false);
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      (items) => {
        if (!items.some((i) => i.isIntersecting)) return;
        io.disconnect();
        thumbnail(path)
          .then((u) => !cancelled && setSrc(u))
          .catch(() => !cancelled && setFailed(true));
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [path]);
  return (
    <div ref={ref} className={cx('thumb', className)}>
      {src ? <img src={src} alt={alt ?? ''} draggable={false} /> : <ImageIcon size={18} className={cx('thumb-icon', !failed && 'loading')} />}
    </div>
  );
}

const shortDir = (p: string) => p.replace(/[\\/][^\\/]+$/, '');

/** The pictures in a folder as a grid of thumbnails. */
export function ImageGrid(props: {
  images: DirEntryInfo[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
  onOpen: (index: number) => void;
}) {
  if (!props.images.length) return null;
  return (
    <div className="image-grid">
      {props.images.map((im, i) => (
        <div
          key={im.path}
          className={cx('image-tile', props.selectedPath === im.path && 'selected')}
          title={im.name}
          onClick={() => props.onSelect(im.path)}
          onDoubleClick={() => props.onOpen(i)}
        >
          <Thumb path={im.path} alt={im.name} />
          <div className="image-tile-name">{im.name}</div>
        </div>
      ))}
    </div>
  );
}

/** Full-size viewer: arrows / ← → to step through the folder, Esc to close. */
export function ImageViewer(props: { images: DirEntryInfo[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { images, index, onIndex, onClose } = props;
  const im = images[index];
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (!im) return;
    let cancelled = false;
    setErr('');
    setSize(null);
    // show the thumbnail at once, then swap in the full picture
    thumbnail(im.path).then((t) => !cancelled && setSrc((s) => s ?? t)).catch(() => undefined);
    setSrc(null);
    fullImage(im.path)
      .then((u) => !cancelled && setSrc(u))
      .catch((e) => !cancelled && setErr(e instanceof Error ? e.message : String(e)));
    // read ahead so stepping through feels instant
    for (const j of [index + 1, index - 1]) if (images[j]) void fullImage(images[j].path).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [im?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && index < images.length - 1) onIndex(index + 1);
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [index, images.length, onIndex, onClose]);

  if (!im) return null;
  return (
    <div className="image-viewer" onClick={onClose}>
      <div className="image-viewer-bar" onClick={(e) => e.stopPropagation()}>
        <span className="image-viewer-title">{im.name}</span>
        <span className="image-viewer-meta">
          {index + 1} of {images.length}
          {size ? ` · ${size.w} × ${size.h}` : ''}
        </span>
        <div className="grow" />
        <button className="btn btn-sm" onClick={() => void openPathDefaultNative(im.path)} title="Open in your default photo app">
          <ExternalLink size={13} /> Open in Photos
        </button>
        <button className="btn btn-sm" onClick={() => void openInExplorerNative(im.path)} title={shortDir(im.path)}>
          <FolderOpen size={13} /> Show in Explorer
        </button>
        <button className="btn btn-sm btn-ghost" onClick={onClose} title="Close (Esc)">
          <X size={15} />
        </button>
      </div>
      <div className="image-viewer-stage">
        {index > 0 && (
          <button className="image-viewer-nav left" onClick={(e) => (e.stopPropagation(), onIndex(index - 1))} title="Previous (←)">
            <ChevronLeft size={26} />
          </button>
        )}
        {err ? (
          <div className="empty">{err}</div>
        ) : src ? (
          <img
            src={src}
            alt={im.name}
            onClick={(e) => e.stopPropagation()}
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            draggable={false}
          />
        ) : (
          <div className="empty">Loading…</div>
        )}
        {index < images.length - 1 && (
          <button className="image-viewer-nav right" onClick={(e) => (e.stopPropagation(), onIndex(index + 1))} title="Next (→)">
            <ChevronRight size={26} />
          </button>
        )}
      </div>
    </div>
  );
}
