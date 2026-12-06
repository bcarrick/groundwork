// Lets `node --test` load the app's TypeScript/TSX modules directly. The source uses extensionless relative
// imports (as Vite allows), so ".ts" then ".tsx" is tried; TS/TSX is compiled with the transform that ships with
// Vite (rolldown), using React's automatic JSX runtime.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'rolldown/experimental';

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (!/^\.{1,2}\//.test(specifier) || /\.[cm]?[jt]sx?$/.test(specifier)) throw e;
      try {
        return next(specifier + '.ts', context);
      } catch {
        return next(specifier + '.tsx', context);
      }
    }
  },
  load(url, context, next) {
    if (!/\.tsx?$/.test(url) || url.includes('/node_modules/')) return next(url, context);
    const file = fileURLToPath(url);
    const out = transformSync(file, readFileSync(file, 'utf8'), { jsx: { runtime: 'automatic' } });
    if (out.errors?.length) throw new Error(file + ': ' + out.errors.map((e) => e.message).join('; '));
    return { format: 'module', source: out.code, shortCircuit: true };
  },
});
