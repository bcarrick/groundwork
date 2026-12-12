// Studio's UI kit, as the WinUI build compiles it (vite.config.ts points every Studio import of ui/kit here).
// Outside an <InspectorCapture> it renders Studio's own controls, so every panel looks and works as before. Inside
// one, each control renders a small <gw-*> description instead (kind, label, value, choices) and keeps its change
// handler under a number. inspectorBridge.ts renders Studio's inspector that way off screen, reads the
// descriptions back into JSON for the native inspector (InspectorPane.cs), and calls the handlers when the
// person edits a native control. Studio's inspector code itself stays as it is, so the two can't drift apart.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import * as Kit from '@landscapelogics/studio/ui/kit';
import { fmtLen, fmtSmall, parseLength, getUnits } from '@landscapelogics/studio/lib/units';
import { useStore } from '@landscapelogics/studio/app/store';
import type { MatRef } from '@landscapelogics/studio/model/types';
import type { MaterialCategory } from '@landscapelogics/studio/materials/types';

export * from '@landscapelogics/studio/ui/kit';

const Capturing = createContext(false);

/** Renders its children as descriptions for the native inspector instead of HTML controls. */
export function InspectorCapture(p: { children: React.ReactNode }) {
  return <Capturing.Provider value={true}>{p.children}</Capturing.Provider>;
}

const handlers = new Map<number, (value: unknown) => void>();
let nextHandler = 1;

/** Calls the handler a native control was given. False when it's gone (the panel changed in between). */
export function runInspectorHandler(id: number, value: unknown): boolean {
  const fn = handlers.get(id);
  if (!fn) return false;
  fn(value);
  return true;
}

/** A stable number for a control's handler; the newest closure is always the one called. */
function useHandler(fn: ((value: any) => void) | undefined): number {
  const ref = useRef(fn);
  ref.current = fn;
  const [id] = useState(() => nextHandler++);
  useEffect(() => {
    handlers.set(id, (v) => ref.current?.(v));
    return () => void handlers.delete(id);
  }, [id]);
  return id;
}

const fakeEvent = { preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent<HTMLButtonElement>;

/** A description element. Values go in data-* attributes as JSON, labels that are React nodes as children. */
function desc(tag: string, data: Record<string, unknown>, children?: React.ReactNode) {
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) if (v !== undefined) attrs[`data-${k}`] = JSON.stringify(v);
  return React.createElement(tag, attrs, children);
}

/** A plain description element (section parts, info items, segment labels). */
function tag(name: string, attrs: Record<string, unknown>, children?: React.ReactNode) {
  return React.createElement(name, attrs, children);
}

function useCapturing() {
  return useContext(Capturing);
}

// ------------------------------------------------------------------ layout

const SECTION_KEY = 'groundwork.sections.v1';
function readSections(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(SECTION_KEY) || '{}');
  } catch {
    return {};
  }
}
function saveSection(key: string, open: boolean) {
  try {
    localStorage.setItem(SECTION_KEY, JSON.stringify({ ...readSections(), [key]: open }));
  } catch {
    /* ignore */
  }
}

type SectionProps = Parameters<typeof Kit.Section>[0];
export function Section(p: SectionProps) {
  return useCapturing() ? <CapSection {...p} /> : <Kit.Section {...p} />;
}
function CapSection(p: SectionProps) {
  // Same remembered open/closed state as Studio's own section, so both panels agree.
  const [open, setOpenState] = useState(() => (p.id && p.id in readSections() ? readSections()[p.id] : (p.defaultOpen ?? true)));
  const toggle = useHandler((v: boolean) => {
    setOpenState(v);
    if (p.id) saveSection(p.id, v);
  });
  return desc('gw-s', { title: p.title, open, h: toggle }, [
    tag('gw-a', { key: 'a' }, p.right),
    !open && p.summary ? tag('gw-m', { key: 'm' }, p.summary) : null,
    open ? tag('gw-b', { key: 'b' }, p.children) : null,
  ]);
}

type MoreProps = Parameters<typeof Kit.More>[0];
export function More(p: MoreProps) {
  return useCapturing() ? <CapMore {...p} /> : <Kit.More {...p} />;
}
function CapMore(p: MoreProps) {
  const key = 'more:' + p.id;
  const [open, setOpen] = useState(() => readSections()[key] ?? false);
  const toggle = useHandler((v: boolean) => {
    setOpen(v);
    saveSection(key, v);
  });
  return desc('gw-s', { title: p.label ?? 'More options', open, h: toggle, more: true }, open ? tag('gw-b', {}, p.children) : null);
}

type RowProps = Parameters<typeof Kit.Row>[0];
export function Row(p: RowProps) {
  return useCapturing() ? desc('gw-r', { label: p.label, hint: p.hint }, p.children) : <Kit.Row {...p} />;
}

type InfoProps = Parameters<typeof Kit.InfoGrid>[0];
export function InfoGrid(p: InfoProps) {
  if (!useCapturing()) return <Kit.InfoGrid {...p} />;
  return desc(
    'gw-f',
    { k: 'info' },
    p.items.map(([k, v]) => tag('gw-i', { key: k, 'data-k': JSON.stringify(k) }, v)),
  );
}

type EmptyProps = Parameters<typeof Kit.Empty>[0];
export function Empty(p: EmptyProps) {
  return useCapturing() ? tag('gw-n', {}, p.children) : <Kit.Empty {...p} />;
}

// ------------------------------------------------------------------ buttons

type ButtonProps = Parameters<typeof Kit.Button>[0];
export function Button(p: ButtonProps) {
  return useCapturing() ? <CapButton {...p} /> : <Kit.Button {...p} />;
}
function CapButton(p: ButtonProps) {
  const h = useHandler(() => p.onClick?.(fakeEvent));
  return desc('gw-f', { k: 'button', h, variant: p.variant ?? 'default', active: !!p.active, disabled: !!p.disabled, tip: p.title }, p.children);
}

type IconButtonProps = Parameters<typeof Kit.IconButton>[0];
export function IconButton(p: IconButtonProps) {
  return useCapturing() ? <CapIconButton {...p} /> : <Kit.IconButton {...p} />;
}
function CapIconButton(p: IconButtonProps) {
  const h = useHandler(() => p.onClick?.(fakeEvent));
  return desc('gw-f', { k: 'icon', h, label: p.label, active: !!p.active, disabled: !!p.disabled });
}

// ------------------------------------------------------------------ inputs

type LengthProps = Parameters<typeof Kit.LengthInput>[0];
export function LengthInput(p: LengthProps) {
  return useCapturing() ? <CapLength {...p} /> : <Kit.LengthInput {...p} />;
}
function CapLength(p: LengthProps) {
  useStore((s) => s.config.units);
  const fmt = (v: number) => (p.small ? fmtSmall(v) : fmtLen(v));
  // The native box sends what was typed ("12' 6"", "3.5m"); it's read with the project's units, like Studio's.
  const h = useHandler((text: string) => {
    const v = parseLength(String(text), getUnits(), p.small ? (getUnits() === 'metric' ? 'cm' : 'in') : undefined);
    if (v === null || !isFinite(v)) return;
    let c = v;
    if (p.min !== undefined) c = Math.max(p.min, c);
    if (p.max !== undefined) c = Math.min(p.max, c);
    if (Math.abs(c - p.value) > 1e-9) p.onChange(c);
  });
  return desc('gw-f', { k: 'length', h, v: fmt(p.value), disabled: !!p.disabled });
}

type NumberProps = Parameters<typeof Kit.NumberInput>[0];
export function NumberInput(p: NumberProps) {
  return useCapturing() ? <CapNumber {...p} /> : <Kit.NumberInput {...p} />;
}
function CapNumber(p: NumberProps) {
  const h = useHandler((v: number) => {
    let c = Number(v);
    if (!isFinite(c)) return;
    if (p.min !== undefined) c = Math.max(p.min, c);
    if (p.max !== undefined) c = Math.min(p.max, c);
    p.onChange(c);
  });
  return desc('gw-f', { k: 'number', h, v: p.value, min: p.min, max: p.max, step: p.step, suffix: p.suffix, disabled: !!p.disabled });
}

type SliderProps = Parameters<typeof Kit.Slider>[0];
export function Slider(p: SliderProps) {
  return useCapturing() ? <CapSlider {...p} /> : <Kit.Slider {...p} />;
}
function CapSlider(p: SliderProps) {
  const h = useHandler((v: number) => {
    p.onChange(Number(v));
    p.onCommit?.();
  });
  const shown = p.format ? p.format(p.value) : String(Math.round(p.value * 1000) / 1000);
  return desc('gw-f', { k: 'slider', h, v: p.value, min: p.min, max: p.max, step: p.step ?? 0.01, shown });
}

type ToggleProps = Parameters<typeof Kit.Toggle>[0];
export function Toggle(p: ToggleProps) {
  return useCapturing() ? <CapToggle {...p} /> : <Kit.Toggle {...p} />;
}
function CapToggle(p: ToggleProps) {
  const h = useHandler((v: boolean) => p.onChange(!!v));
  return desc('gw-f', { k: 'toggle', h, v: p.value, label: p.label });
}

export function Select<T extends string>(p: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return useCapturing() ? <CapSelect {...(p as any)} /> : <Kit.Select {...p} />;
}
function CapSelect(p: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const h = useHandler((v: string) => p.onChange(String(v)));
  return desc('gw-f', { k: 'select', h, v: p.value, options: p.options.map((o) => ({ value: o.value, label: o.label })) });
}

export function Segmented<T extends string>(p: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode; title?: string }[] }) {
  return useCapturing() ? <CapSegmented {...(p as any)} /> : <Kit.Segmented {...p} />;
}
function CapSegmented(p: { value: string; onChange: (v: string) => void; options: { value: string; label: React.ReactNode; title?: string }[] }) {
  const h = useHandler((v: string) => p.onChange(String(v)));
  // Option labels can be React nodes (an icon and a word), so they render as children and are read as text.
  return desc(
    'gw-f',
    { k: 'segmented', h, v: p.value },
    p.options.map((o) => tag('gw-o', { key: o.value, 'data-v': JSON.stringify(o.value), 'data-t': o.title ? JSON.stringify(o.title) : undefined }, o.label)),
  );
}

type ColorProps = Parameters<typeof Kit.ColorInput>[0];
export function ColorInput(p: ColorProps) {
  return useCapturing() ? <CapColor {...p} /> : <Kit.ColorInput {...p} />;
}
function CapColor(p: ColorProps) {
  const h = useHandler((v: string) => p.onChange(String(v)));
  return desc('gw-f', { k: 'color', h, v: p.value });
}

type TextProps = Parameters<typeof Kit.TextInput>[0];
export function TextInput(p: TextProps) {
  return useCapturing() ? <CapText {...p} /> : <Kit.TextInput {...p} />;
}
function CapText(p: TextProps) {
  const h = useHandler((v: string) => p.onChange(String(v)));
  const enter = useHandler(() => p.onEnter?.());
  return desc('gw-f', { k: 'text', h, v: p.value, placeholder: p.placeholder, multiline: !!p.multiline, enter: p.onEnter ? enter : undefined });
}

type MaterialProps = { value: MatRef; onChange: (v: MatRef) => void; categories?: MaterialCategory[]; showAdjust?: boolean };
export function MaterialField(p: MaterialProps) {
  return useCapturing() ? <CapMaterial {...p} /> : <Kit.MaterialField {...p} />;
}
function CapMaterial(p: MaterialProps) {
  // The native picker sends only what changed: { id } or { tint } or { rot } or { scale }.
  const h = useHandler((change: Partial<MatRef>) => p.onChange({ ...p.value, ...change }));
  return desc('gw-f', {
    k: 'material',
    h,
    v: p.value.id,
    name: Kit.materialName(p.value.id),
    tint: p.value.tint ?? null,
    rot: p.value.rot ?? 0,
    scale: p.value.scale ?? 1,
    categories: p.categories ?? null,
    adjust: p.showAdjust !== false,
  });
}
