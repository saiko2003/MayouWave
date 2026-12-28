import { _electron } from 'playwright-core';
import { execFile, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const tmp = (n = 'mw') => mkdtempSync(path.join(os.tmpdir(), `${n}-`));
export async function until(fn, ms = 10000, label = 'condition') { const t0 = Date.now(); let last; while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(60); } throw new Error(`Délai dépassé (${ms} ms) : ${label} — dernier état : ${last instanceof Error ? last.message : JSON.stringify(last)}`); }
/** Un script qui plante ne doit jamais laisser son application ouverte : elle garderait les raccourcis globaux. */
const alive = new Set(), stop = (pid) => { try { process.kill(pid); } catch { /* déjà parti */ } }; process.on('exit', () => { for (const p of alive) stop(p); });
/** Lance l'application réelle dans un profil jetable. `exe` permet de viser le binaire installé. */
export async function launch({ profile = tmp('mw-profil'), args = [], exe = process.env.MAYOU_EXE, volume = 0.02 } = {}) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const root = path.resolve(import.meta.dirname, '../..');
  // Sans « chromiumSandbox », Playwright ajoute --no-sandbox sous Linux : les tests ne verraient pas l'application telle qu'elle tourne.
  const app = await _electron.launch({ chromiumSandbox: true, ...(exe ? { executablePath: exe, args: [] } : { executablePath: createRequire(import.meta.url)('electron'), args: [root] }), env, ...{ args: [...(exe ? [] : [root]), '--mayou-test', `--mayou-profile=${profile}`, ...args] } });
  const errors = [];
  app.process().stderr.on('data', (d) => { const s = String(d); if (/Uncaught|TypeError|ReferenceError|UnhandledPromise/.test(s)) errors.push(s.trim()); });
  const watch = (p) => { p.on('pageerror', (e) => errors.push(`${p.url()} : ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${p.url()} : ${m.text()}`); }); };
  app.windows().forEach(watch); app.on('window', watch);
  await until(() => app.evaluate(() => !!globalThis.mayou), 15000, 'processus principal');
  // Le processus rendu par Playwright peut n'être qu'un lanceur : c'est l'application elle-même qu'il faut suivre.
  const pid = await app.evaluate(() => process.pid); alive.add(pid); const lives = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const page = (f) => until(() => app.windows().find((w) => w.url().endsWith(f)), 10000, f);
  const main = args.includes('--hidden') ? null : await page('index.html');
  const main_ = (fn, a) => app.evaluate(fn, a);
  /** Appelle une commande comme le ferait une fenêtre, validation comprise. */
  const api = (name, arg) => (main ?? app.windows()[0]).evaluate(async ([n, a]) => { const r = await window.mayou.invoke(n, a); if (!r.ok) throw new Error(r.error); return r.value; }, [name, arg]);
  const snap = () => app.evaluate(() => globalThis.mayou.ctx.player.snapshot());
  const pos = () => app.evaluate(() => globalThis.mayou.ctx.player.position());
  if (main) { await main.waitForSelector('.app', { timeout: 15000 }); await api('settings.set', { patch: { volume } }); }
  /** Capture réelle d'une fenêtre (main, widget, lyrics), transparence comprise. */
  const shot = async (name, file) => { const b = await Promise.race([app.evaluate(async (_e, n) => { const w = globalThis.mayou.ctx.win[n]; return (await w.webContents.capturePage()).toPNG().toString('base64'); }, name), sleep(6000).then(() => null)]); if (!b) throw new Error(`capture ${name}`); writeFileSync(file, Buffer.from(b, 'base64')); };
  const resize = (width, height) => app.evaluate((_e, [w, h]) => { const m = globalThis.mayou.ctx.win.main; if (m.isMaximized()) m.unmaximize(); m.setContentSize(w, h); }, [width, height]);
  let closed = false; const proc = app.process();
  return { app, main, page, api, snap, pos, eval: main_, errors, profile, proc, shot, resize, stuck: false, async close(keep = false) { if (!closed) { closed = true; const t = Date.now(); await Promise.race([app.evaluate(() => { setTimeout(() => globalThis.mayou.ctx.quit(), 0); }).catch(() => {}), sleep(4000)]); while (lives() && Date.now() - t < 8000) await sleep(40); this.stuck = lives(); if (this.stuck) { console.log('  ! « Quitter » bloqué : application arrêtée de force'); stop(pid); proc.kill(); } alive.delete(pid); } if (!keep) try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* fichier encore tenu */ } } };
}

/** Sous Linux : écoute la sortie muette du serveur de son des tests, où seule l'application joue (un scénario à la fois). */
const peakLinux = (ms) => new Promise((ok, ko) => {
  const p = spawn('parec', [`--device=${process.env.MAYOU_MONITOR ?? '@DEFAULT_MONITOR@'}`, '--format=s16le', '--rate=48000', '--channels=2', '--latency-msec=30']);
  let max = 0, rest = Buffer.alloc(0);
  p.stdout.on('data', (d) => { const b = Buffer.concat([rest, d]), n = b.length - (b.length % 2); for (let i = 0; i < n; i += 2) max = Math.max(max, Math.abs(b.readInt16LE(i))); rest = b.subarray(n); });
  p.on('error', ko); setTimeout(() => { p.kill(); ok(max / 32768); }, ms);
});
/** Crête réelle du son sorti par l'application (0 = silence). */
export async function peak(a, ms = 1500) {
  if (process.platform === 'linux') return peakLinux(ms);
  const pid = await a.eval(() => process.pid);
  const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, 'peak.ps1'), '-RootPid', String(pid), '-Ms', String(ms)], { timeout: 25000 });
  return Number(stdout.trim());
}
/** Exécute un scénario d'acceptation, note chaque vérification et garantit la fermeture. */
export async function scenario(name, fn, maxMs = 58000) {
  maxMs *= Number(process.env.MAYOU_SLOW) || 1; // machines de test partagées, plus lentes
  const checks = [], open = []; const t0 = Date.now();
  const check = (label, ok, detail = '') => { checks.push({ label, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }); console.log(`${ok ? '  ✔' : '  ✘'} ${label}${detail !== '' ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); return !!ok; };
  const start = async (o) => { const a = await launch(o); open.push(a); return a; };
  let timer; const limit = new Promise((_, ko) => { timer = setTimeout(() => ko(new Error(`Scénario trop long (${maxMs} ms)`)), maxMs); });
  console.log(`▶ ${name}`);
  try { await Promise.race([fn({ check, start }), limit]); } catch (e) { check('déroulement sans exception', false, String(e.message ?? e).slice(0, 400)); }
  clearTimeout(timer);
  for (const a of open) { if (a.errors.length) check('aucune erreur dans les fenêtres', false, a.errors.slice(0, 3)); await a.close().catch(() => {}); if (a.stuck) check('l’application quitte d’elle-même', false); }
  const bad = checks.filter((c) => !c.ok).length, out = path.resolve(import.meta.dirname, '../.out/resultats'); mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, `${path.basename(process.argv[1], '.mjs')}${process.env.MAYOU_EXE ? '-installe' : ''}.json`), JSON.stringify({ name, date: new Date().toISOString(), ms: Date.now() - t0, checks }, null, 1));
  console.log(`${bad ? 'ÉCHEC' : 'OK'} ${name} : ${checks.length - bad}/${checks.length} en ${((Date.now() - t0) / 1000).toFixed(1)} s`); process.exit(bad ? 1 : 0);
}
