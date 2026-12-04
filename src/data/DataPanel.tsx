// Smart Data panel: automatic quantities, selected data, and estimate.
import { useMemo, useState } from 'react';
import { Download, AlertTriangle } from 'lucide-react';
import { store, useStore, select, selectedObjects } from '../app/store';
import { computeSmartData, computeEstimate, DEFAULT_PRICES } from './smartData';
import type { DataCategory, DataValue } from './types';
import { Section, Segmented, Button, Swatch } from '../ui/kit';
import { fmtArea, fmtLen, fmtVolume, fmtMoney, getUnits } from '../lib/units';
import { downloadBlob, safeName } from '../app/persistence';
import { getMaterialDef } from '../materials/catalog';

export function fmtValue(v: DataValue | undefined): string {
  if (!v) return '';
  if (v.kind === 'text') return String(v.v);
  const n = v.v as number;
  if (v.kind === 'area') return n > 0 ? fmtArea(n) : '–';
  if (v.kind === 'length') return n > 0 ? fmtLen(n) : '–';
  if (v.kind === 'volume') return n > 0 ? fmtVolume(n) : '–';
  return n ? String(Math.round(n)) : '–';
}

export function categoriesToCSV(cats: DataCategory[]): string {
  const out: string[] = [];
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  for (const c of cats) {
    out.push(q(c.label));
    out.push(['Item', ...c.columns.map((x) => x.label)].map(q).join(','));
    for (const r of c.rows) out.push([r.label, ...c.columns.map((x) => fmtValue(r.values[x.key]))].map(q).join(','));
    out.push(['Total', ...c.columns.map((x) => fmtValue(c.totals[x.key]))].map(q).join(','));
    out.push('');
  }
  return out.join('\n');
}

export function DataTable({ c }: { c: DataCategory }) {
  return (
    <div style={{ overflowX: 'auto' }}>
    <table className="data">
      <thead>
        <tr>
          <th>Item</th>
          {c.columns.map((col) => (
            <th key={col.key} style={{ textAlign: col.key === 'material' || col.key === 'botanical' || col.key === 'category' || col.key === 'fill' || col.key === 'counter' || col.key === 'cover' || col.key === 'container' ? 'left' : 'right' }}>
              {col.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {c.rows.map((r) => (
          <tr key={r.key} style={{ cursor: r.ids.length ? 'pointer' : undefined }} onClick={() => r.ids.length && select(r.ids)}>
            <td>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {r.ref && getMaterialDef(r.ref) && <Swatch id={r.ref} size={18} />}
                {r.label}
                {r.warning && (
                  <span title={r.warning}>
                    <AlertTriangle size={13} color="#b35c00" />
                  </span>
                )}
              </span>
            </td>
            {c.columns.map((col) => (
              <td key={col.key} className={r.values[col.key]?.kind === 'text' ? '' : 'num'}>
                {fmtValue(r.values[col.key])}
              </td>
            ))}
          </tr>
        ))}
        {c.rows.length > 1 && Object.keys(c.totals).length > 0 && (
          <tr className="total">
            <td>Total</td>
            {c.columns.map((col) => (
              <td key={col.key} className="num">
                {fmtValue(c.totals[col.key])}
              </td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
    </div>
  );
}

export function DataPanel() {
  const project = useStore((s) => s.project);
  const sel = useStore((s) => s.selection);
  const [tab, setTab] = useState<'auto' | 'selected' | 'estimate'>('auto');
  useStore((s) => s.config.units);
  const data = useMemo(() => computeSmartData(project, store.site()), [project, getUnits()]);
  const selData = useMemo(() => (sel.length ? computeSmartData(project, store.site(), selectedObjects()) : null), [project, sel]);
  const est = useMemo(() => computeEstimate(project, store.site()), [project]);
  const total = est.reduce((s, l) => s + l.total, 0);
  return (
    <div>
      <div className="panel-sub">Quantities update as you design. Click a row to select those objects. Export for ordering or pricing.</div>
      <div style={{ padding: '0 14px 10px' }}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'auto', label: 'Automatic data' },
            { value: 'selected', label: `Selected (${sel.length})` },
            { value: 'estimate', label: 'Estimate' },
          ]}
        />
      </div>
      {tab === 'auto' &&
        (data.categories.length ? (
          data.categories.map((c) => (
            <Section key={c.id} title={c.label}>
              <DataTable c={c} />
            </Section>
          ))
        ) : (
          <div className="empty">Nothing to calculate yet. Draw hardscapes, walls, decks or place plants.</div>
        ))}
      {tab === 'selected' &&
        (selData && selData.categories.length ? (
          selData.categories.map((c) => (
            <Section key={c.id} title={c.label}>
              <DataTable c={c} />
            </Section>
          ))
        ) : (
          <div className="empty">Select objects in the plan or 3D view to see their combined quantities.</div>
        ))}
      {tab === 'estimate' && (
        <Section title="Estimate">
          <table className="data">
            <thead>
              <tr>
                <th>Item</th>
                <th style={{ textAlign: 'right' }}>Qty</th>
                <th>Unit</th>
                <th style={{ textAlign: 'right' }}>Unit price</th>
                <th style={{ textAlign: 'right' }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {est.map((l) => (
                <tr key={l.key}>
                  <td>{l.label}</td>
                  <td className="num">{l.qty.toLocaleString()}</td>
                  <td>{l.unit}</td>
                  <td className="num">
                    <input
                      className="input"
                      type="number"
                      value={l.unitPrice}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        store.update((p) => void (p.prices[l.key] = v));
                      }}
                    />
                  </td>
                  <td className="num">{fmtMoney(l.total)}</td>
                </tr>
              ))}
              <tr className="total">
                <td colSpan={4}>Project total</td>
                <td className="num">{fmtMoney(total)}</td>
              </tr>
            </tbody>
          </table>
          <div className="tip">Unit prices are editable placeholders (installed cost, US averages). Imperial units are used for pricing. Edits are saved with the project.</div>
          <Button small onClick={() => store.update((p) => void (p.prices = {}))}>
            Reset prices to defaults ({Object.keys(DEFAULT_PRICES).length} items)
          </Button>
        </Section>
      )}
      <div style={{ padding: '6px 14px 16px' }} className="btn-row">
        <Button
          small
          icon={<Download size={14} />}
          onClick={() => downloadBlob(new Blob([categoriesToCSV(data.categories)], { type: 'text/csv' }), `${safeName(project.name)}-quantities.csv`)}
        >
          Quantities CSV
        </Button>
        <Button
          small
          icon={<Download size={14} />}
          onClick={() => {
            const rows = ['Item,Qty,Unit,Unit price,Total', ...est.map((l) => `"${l.label}",${l.qty},${l.unit},${l.unitPrice},${l.total.toFixed(2)}`), `Total,,,,${total.toFixed(2)}`];
            downloadBlob(new Blob([rows.join('\n')], { type: 'text/csv' }), `${safeName(project.name)}-estimate.csv`);
          }}
        >
          Estimate CSV
        </Button>
      </div>
    </div>
  );
}
