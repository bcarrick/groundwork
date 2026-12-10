// Procedural texture generation entry point. Everything is drawn in code (pixel math on typed arrays),
// deterministic per material id, and seamless. The caller caches results.
import type { MaterialTextures } from './types';
import { getMaterialSpec } from './specs';
import type { GenSpec } from './specs';
import { makeCtx, texToTextures, solidCanvas, hexToRgb } from './gen/core';
import type { GenCtx, Tex } from './gen/core';
import { genUnits } from './gen/units';
import { genLumber } from './gen/wood';
import { genSurface, genMetal, genGlass } from './gen/surface';
import { genPebbles, genStrokes } from './gen/scatter';
import { genGround, genSlab } from './gen/ground';
import { genProfile, genFabric, genBark } from './gen/misc';

function runGenerator(ctx: GenCtx, s: GenSpec): Tex {
  switch (s.gen) {
    case 'units':
      return genUnits(ctx, s.p);
    case 'lumber':
      return genLumber(ctx, s.p);
    case 'surface':
      return genSurface(ctx, s.p);
    case 'metal':
      return genMetal(ctx, s.p);
    case 'glass':
      return genGlass(ctx, s.p);
    case 'pebbles':
      return genPebbles(ctx, s.p);
    case 'strokes':
      return genStrokes(ctx, s.p);
    case 'ground':
      return genGround(ctx, s.p);
    case 'slab':
      return genSlab(ctx, s.p);
    case 'profile':
      return genProfile(ctx, s.p);
    case 'fabric':
      return genFabric(ctx, s.p);
    case 'bark':
      return genBark(ctx, s.p);
  }
}

function sanitizeSize(size: number | undefined): number {
  const n = Math.round(Number(size ?? 512));
  if (!Number.isFinite(n) || n <= 0) return 512;
  return Math.max(16, Math.min(4096, n));
}

/**
 * Generate the textures of a library material: color map, tangent-space normal map (OpenGL, +Y up)
 * and an optional roughness map, all square, seamless and `size` pixels wide (default 512).
 * Unknown ids return a neutral gray map instead of throwing.
 */
export function generateMaterialTextures(id: string, size = 512): MaterialTextures {
  const n = sanitizeSize(size);
  const spec = getMaterialSpec(id);
  if (!spec) return { map: solidCanvas(n, [0.6, 0.6, 0.6]) };
  try {
    const ctx = makeCtx(id, n, spec.def.size);
    const tex = runGenerator(ctx, spec.spec);
    return texToTextures(tex, { normal: spec.normal, bump: spec.bump });
  } catch (err) {
    console.warn('material generation failed', id, err);
    return { map: solidCanvas(n, hexToRgb(spec.def.color)) };
  }
}
