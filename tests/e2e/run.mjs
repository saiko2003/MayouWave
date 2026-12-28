/** node tests/e2e/run.mjs [filtre, expression régulière] : scénarios en parallèle, chacun dans son profil. s3 (2 min) et s5 (fenêtres) restent seuls. */
import { spawn } from 'node:child_process'; import { readdirSync } from 'node:fs'; import path from 'node:path';
const f = process.argv[2] ?? '', all = readdirSync(import.meta.dirname).filter((n) => /^s\d/.test(n) && new RegExp(f).test(n)), alone = all.filter((n) => /^s([35]|9|10|11|13|15|16)-/.test(n)), par = all.filter((n) => !alone.includes(n)); let bad = 0;
const run = (n) => new Promise((r) => { let o = ''; const p = spawn(process.execPath, [path.join(import.meta.dirname, n)], { stdio: ['ignore', 'pipe', 'pipe'] }); p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('exit', (c) => { process.stdout.write(o); if (c) bad++; r(); }); });
const lane = async () => { while (par.length) await run(par.shift()); };
await Promise.all(Array.from({ length: Number(process.env.MAYOU_LANES) || 3 }, lane)); for (const n of alone) await run(n); console.log(bad ? `${bad} scénario(s) en échec` : `${all.length} scénarios réussis`); process.exit(bad ? 1 : 0);
