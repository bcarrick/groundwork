// Artistic photo effects and caption overlay (applied to captured canvases).
export type PhotoEffect = 'none' | 'sketch' | 'watercolor' | 'vintage' | 'bw' | 'warm' | 'cool' | 'vignette' | 'highkey';

export const EFFECTS: { id: PhotoEffect; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'sketch', label: 'Pencil sketch' },
  { id: 'watercolor', label: 'Watercolor' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'bw', label: 'Black & white' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'vignette', label: 'Vignette' },
  { id: 'highkey', label: 'High key' },
];

export function applyEffect(src: HTMLCanvasElement, effect: PhotoEffect): HTMLCanvasElement {
  if (effect === 'none') return src;
  const w = src.width,
    h = src.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  if (effect === 'watercolor') {
    ctx.filter = `blur(${Math.max(1, w / 900)}px) saturate(1.25) contrast(1.05)`;
    ctx.drawImage(src, 0, 0);
    ctx.filter = 'none';
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] / 24) * 24 + 12;
    ctx.putImageData(img, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.5;
    ctx.drawImage(applyEffect(src, 'sketch'), 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    paper(ctx, w, h);
    return out;
  }
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  if (effect === 'sketch') {
    const g = new Float32Array(w * h);
    for (let i = 0, k = 0; i < d.length; i += 4, k++) g[k] = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const k = y * w + x;
        const gx = g[k - w + 1] + 2 * g[k + 1] + g[k + w + 1] - g[k - w - 1] - 2 * g[k - 1] - g[k + w - 1];
        const gy = g[k + w - 1] + 2 * g[k + w] + g[k + w + 1] - g[k - w - 1] - 2 * g[k - w] - g[k - w + 1];
        const e = Math.min(255, Math.hypot(gx, gy) * 0.9);
        const tone = 255 - e - (255 - g[k]) * 0.18;
        const v = Math.max(0, Math.min(255, tone));
        d[k * 4] = v;
        d[k * 4 + 1] = v;
        d[k * 4 + 2] = v * 0.97;
      }
  } else {
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i],
        g = d[i + 1],
        b = d[i + 2];
      const l = r * 0.3 + g * 0.59 + b * 0.11;
      if (effect === 'bw') r = g = b = l;
      else if (effect === 'vintage') {
        r = l * 1.07 + 25;
        g = l * 0.95 + 15;
        b = l * 0.75 + 5;
      } else if (effect === 'warm') {
        r *= 1.08;
        b *= 0.88;
      } else if (effect === 'cool') {
        r *= 0.9;
        b *= 1.1;
      } else if (effect === 'highkey') {
        r = 255 - (255 - r) * 0.78;
        g = 255 - (255 - g) * 0.78;
        b = 255 - (255 - b) * 0.78;
      }
      d[i] = Math.min(255, r);
      d[i + 1] = Math.min(255, g);
      d[i + 2] = Math.min(255, b);
    }
  }
  ctx.putImageData(img, 0, 0);
  if (effect === 'vintage' || effect === 'vignette') {
    const grd = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
  }
  if (effect === 'sketch') paper(ctx, w, h);
  return out;
}

function paper(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(245,238,222,0.35)';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

export interface Caption {
  text: string;
  position: 'top' | 'bottom' | 'none';
  color: string;
  size: number;
}

export function drawCaption(c: HTMLCanvasElement, cap: Caption) {
  if (!cap.text || cap.position === 'none') return;
  const ctx = c.getContext('2d')!;
  const fs = Math.round(c.height * cap.size);
  ctx.save();
  ctx.font = `700 ${fs}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = cap.position === 'top' ? 'top' : 'bottom';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = fs * 0.4;
  ctx.fillStyle = cap.color;
  ctx.fillText(cap.text, c.width / 2, cap.position === 'top' ? c.height * 0.05 : c.height * 0.95);
  ctx.restore();
}
