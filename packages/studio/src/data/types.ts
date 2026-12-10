// Contract for Smart Data (quantities). Implemented in ./smartData.ts.

export type DataUnit = 'sqft' | 'lf' | 'cuyd' | 'ea' | 'm2' | 'm' | 'm3' | 'text';

export interface DataValue {
  /** value in metric base units: m2, m, m3, count, or a string for text */
  v: number | string;
  /** what the number measures */
  kind: 'area' | 'length' | 'volume' | 'count' | 'text';
}

export interface DataRow {
  /** stable key (object id, or a grouping key like 'species:red-maple|15gal') */
  key: string;
  label: string;
  /** object ids this row covers (click to select) */
  ids: string[];
  /** material id, species id or item id when relevant (for swatches / thumbnails / pricing) */
  ref?: string;
  values: Record<string, DataValue>;
  /** optional warning text (e.g. stair riser out of range) */
  warning?: string;
}

export interface DataCategory {
  id:
    | 'hardscapes'
    | 'water'
    | 'irrigation'
    | 'decks'
    | 'walls'
    | 'fences'
    | 'planters'
    | 'pergolas'
    | 'staircases'
    | 'scoring'
    | 'kitchens'
    | 'house'
    | 'propertyLine'
    | 'plants'
    | 'objects'
    | 'lighting'
    | 'terrain'
    | 'markup';
  label: string;
  /** column keys in display order with labels */
  columns: { key: string; label: string }[];
  rows: DataRow[];
  /** totals keyed like row.values */
  totals: Record<string, DataValue>;
}

export interface SmartData {
  categories: DataCategory[];
}

export interface EstimateLine {
  key: string;
  label: string;
  qty: number;
  unit: string;
  unitPrice: number;
  total: number;
  category: string;
}
