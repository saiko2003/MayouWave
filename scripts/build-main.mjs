import { build } from 'esbuild';
import { rm } from 'node:fs/promises';

const only = process.argv[2];
const common = { bundle: true, platform: 'node', target: 'node24', sourcemap: true, tsconfig: 'tsconfig.json', logLevel: 'warning', legalComments: 'none' };
const jobs = [];
if (!only || only === 'app') {
  await rm('dist/main', { recursive: true, force: true });
  jobs.push(
    build({ ...common, format: 'cjs', outExtension: { '.js': '.cjs' }, external: ['electron', 'sharp', 'bufferutil', 'utf-8-validate'], entryPoints: { index: 'src/main/index.ts', worker: 'src/main/library/worker.ts' }, outdir: 'dist/main' }),
    build({ ...common, format: 'cjs', outExtension: { '.js': '.cjs' }, external: ['electron'], entryPoints: { ui: 'src/preload/ui.ts', engine: 'src/preload/engine.ts' }, outdir: 'dist/preload', sourcemap: false }),
  );
}
if (!only || only === 'server') jobs.push(build({ ...common, format: 'esm', outExtension: { '.js': '.mjs' }, entryPoints: { main: 'server/src/main.ts' }, outdir: 'dist/server', external: ['pg-native', '@electric-sql/pglite', 'bufferutil', 'utf-8-validate'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } }));
await Promise.all(jobs);
