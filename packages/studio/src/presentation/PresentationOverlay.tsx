// Full-screen presentation mode overlay.
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Pause, Footprints, Plane, Sun, Sunset, Moon, Lightbulb, Flame, Volume2, VolumeX, X } from 'lucide-react';
import { store, useStore } from '../app/store';
import { viewport } from '../three/Viewport3D';
import { IconButton } from '../ui/kit';
import { fmtTime } from '../ui/Editor';

class Ambience {
  ctx: AudioContext | null = null;
  nodes: AudioNode[] = [];
  timer = 0;
  start(night: boolean) {
    this.stop();
    const ctx = (this.ctx = new AudioContext());
    // wind: filtered noise
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    const g = ctx.createGain();
    g.gain.value = 0.25;
    src.connect(f).connect(g).connect(ctx.destination);
    src.start();
    this.nodes.push(src, f, g);
    const chirp = () => {
      if (!this.ctx) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      if (night) {
        // cricket: rapid pulses around 4.5 kHz
        o.frequency.value = 4400 + Math.random() * 300;
        og.gain.setValueAtTime(0, t);
        for (let k = 0; k < 6; k++) {
          og.gain.linearRampToValueAtTime(0.03, t + k * 0.05 + 0.01);
          og.gain.linearRampToValueAtTime(0, t + k * 0.05 + 0.035);
        }
        o.start(t);
        o.stop(t + 0.35);
      } else {
        // bird: short frequency sweep
        const f0 = 2500 + Math.random() * 1800;
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.5), t + 0.08);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + 0.16);
        og.gain.setValueAtTime(0, t);
        og.gain.linearRampToValueAtTime(0.05, t + 0.02);
        og.gain.linearRampToValueAtTime(0, t + 0.18);
        o.start(t);
        o.stop(t + 0.2);
      }
      o.type = 'sine';
      o.connect(og).connect(ctx.destination);
      this.timer = window.setTimeout(chirp, night ? 400 + Math.random() * 900 : 600 + Math.random() * 2600);
    };
    chirp();
  }
  stop() {
    clearTimeout(this.timer);
    this.nodes.forEach((n) => (n as any).stop?.());
    this.nodes = [];
    this.ctx?.close();
    this.ctx = null;
  }
}

export function PresentationOverlay() {
  const cams = useStore((s) => s.project.cameras);
  const name = useStore((s) => s.project.name);
  const client = useStore((s) => s.project.info.client);
  const time = useStore((s) => s.project.env.time);
  const lightsOn = useStore((s) => s.project.env.lightsOn);
  const auto = useStore((s) => s.project.env.lightsAuto);
  const fire = useStore((s) => s.project.env.fireOn);
  const walk = useStore((s) => s.walk);
  const [idx, setIdx] = useState(0);
  const [touring, setTouring] = useState(false);
  const [sound, setSound] = useState(false);
  const [title, setTitle] = useState(true);
  const amb = useRef(new Ambience());
  const go = (i: number) => {
    if (!cams.length) return;
    const n = ((i % cams.length) + cams.length) % cams.length;
    setIdx(n);
    const c = cams[n];
    store.set({ walk: null });
    viewport?.animateTo({ position: c.position, target: c.target, fov: c.fov }, 1.6 / store.get().config.presentationSpeed);
  };
  useEffect(() => {
    if (cams.length) go(0);
    const t = setTimeout(() => setTitle(false), 4500);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !store.get().walk) store.set({ presentation: false });
      else if (/^[1-9]$/.test(e.key)) go(Number(e.key) - 1);
      else if (e.key === 'ArrowRight' && !store.get().walk) go(idxRef.current + 1);
      else if (e.key === 'ArrowLeft' && !store.get().walk) go(idxRef.current - 1);
      else if (e.key === ' ' && !store.get().walk) setTouring((v) => !v);
    };
    window.addEventListener('keydown', key);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', key);
      amb.current.stop();
      store.set({ walk: null });
    };
  }, []);
  const idxRef = useRef(idx);
  idxRef.current = idx;
  useEffect(() => {
    if (!touring) return;
    const t = setInterval(() => go(idxRef.current + 1), 5500 / store.get().config.presentationSpeed);
    return () => clearInterval(t);
  }, [touring]);
  useEffect(() => {
    if (sound) amb.current.start(time > 20 || time < 6);
    else amb.current.stop();
  }, [sound, time > 20 || time < 6]);
  const setTime = (t: number) => store.update((p) => void (p.env.time = t), { history: false });
  return (
    <div className="present">
      {title && (
        <div className="present-title">
          {name}
          {client && <small>Prepared for {client}</small>}
        </div>
      )}
      <div className="present-bar">
        <IconButton label="Previous view" onClick={() => go(idx - 1)}>
          <ChevronLeft size={18} />
        </IconButton>
        {cams.slice(0, 9).map((c, i) => (
          <button key={c.id} className={'btn btn-sm btn-ghost' + (i === idx ? ' active' : '')} style={{ color: '#fff' }} onClick={() => go(i)} title={c.name}>
            {i + 1}
          </button>
        ))}
        <IconButton label="Next view" onClick={() => go(idx + 1)}>
          <ChevronRight size={18} />
        </IconButton>
        <IconButton label={touring ? 'Pause tour' : 'Play tour'} active={touring} onClick={() => setTouring(!touring)}>
          {touring ? <Pause size={18} /> : <Play size={18} />}
        </IconButton>
        <div className="sep" style={{ width: 1, height: 22, background: 'rgba(255,255,255,0.2)' }} />
        <IconButton label="Walk" active={walk === 'walk'} onClick={() => store.set({ walk: walk === 'walk' ? null : 'walk' })}>
          <Footprints size={18} />
        </IconButton>
        <IconButton label="Fly" active={walk === 'fly'} onClick={() => store.set({ walk: walk === 'fly' ? null : 'fly' })}>
          <Plane size={18} />
        </IconButton>
        <IconButton label="Day" onClick={() => setTime(13)}>
          <Sun size={18} />
        </IconButton>
        <IconButton label="Dusk" onClick={() => setTime(19.6)}>
          <Sunset size={18} />
        </IconButton>
        <IconButton label="Night" onClick={() => setTime(22)}>
          <Moon size={18} />
        </IconButton>
        <input type="range" min={0} max={24} step={0.1} value={time} onChange={(e) => setTime(Number(e.target.value))} style={{ width: 110, accentColor: '#ffd43b' }} title={fmtTime(time)} />
        <IconButton label="Lights" active={auto || lightsOn} onClick={() => store.update((p) => void ((p.env.lightsAuto = false), (p.env.lightsOn = !(auto || lightsOn))), { history: false })}>
          <Lightbulb size={18} />
        </IconButton>
        <IconButton label="Fire" active={fire} onClick={() => store.update((p) => void (p.env.fireOn = !fire), { history: false })}>
          <Flame size={18} />
        </IconButton>
        <IconButton label="Ambient sound" active={sound} onClick={() => setSound(!sound)}>
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </IconButton>
        <IconButton label="Exit presentation (Esc)" onClick={() => store.set({ presentation: false })}>
          <X size={18} />
        </IconButton>
      </div>
    </div>
  );
}
