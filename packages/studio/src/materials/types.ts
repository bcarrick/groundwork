// Contract for the procedural material library.
// Implementations live in ./catalog.ts (definitions) and ./textures.ts (texture generation).

export type MaterialCategory =
  | 'pavers'
  | 'brick'
  | 'concrete'
  | 'natural-stone'
  | 'tile'
  | 'wood-decking'
  | 'composite-decking'
  | 'wood'
  | 'wall-stone'
  | 'block'
  | 'stucco'
  | 'siding'
  | 'roofing'
  | 'grass'
  | 'mulch'
  | 'gravel'
  | 'soil'
  | 'sand'
  | 'countertop'
  | 'metal'
  | 'paint'
  | 'fabric'
  | 'glass'
  | 'misc';

export interface MaterialDef {
  /** Stable id, kebab-case, e.g. 'paver-herringbone-tan'. Saved in project files, never rename. */
  id: string;
  /** Display name, e.g. 'Herringbone Paver, Tan Blend'. */
  name: string;
  category: MaterialCategory;
  /** Real-world width/height in meters covered by ONE texture tile (textures are square + seamless). */
  size: number;
  /** Average color (hex '#rrggbb'). Used for 2D plan fills, thumbnails fallback, and low-quality mode. */
  color: string;
  /** PBR roughness 0..1 (multiplied with the roughness map if one is produced). */
  roughness: number;
  metalness?: number;
  /** Strength of the generated normal map (default 1). */
  normalScale?: number;
  transparent?: boolean;
  opacity?: number;
  /** Optional search keywords. */
  tags?: string[];
}

export interface MaterialTextures {
  /** sRGB color/albedo texture. Seamless tile. */
  map: HTMLCanvasElement;
  /** Tangent-space normal map (OpenGL convention: +Y up / green = up). Seamless tile. */
  normal?: HTMLCanvasElement;
  /** Grayscale roughness map (white = rough). Seamless tile. */
  rough?: HTMLCanvasElement;
}
