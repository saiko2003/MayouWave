/** L'application lancée comme le ferait un utilisateur, sans outil de pilotage : elle démarre, passe par XWayland sous Wayland et dit la vérité sur son bac à sable. */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { scenario, sleep, tmp, until } from '../e2e/harness.mjs';
import { isolation } from './bac.mjs';

const wayland = !!process.env.WAYLAND_DISPLAY;
const processus = () => readdirSync('/proc').filter((n) => /^\d+$/.test(n)).flatMap((n) => { try { const cmd = readFileSync(`/proc/${n}/cmdline`, 'utf8').split('\0').join(' '); return /mayouwave/i.test(cmd) && !cmd.includes('lancement.mjs') ? [{ pid: Number(n), cmd }] : []; } catch { return []; } });

await scenario(`Linux : lancement direct${wayland ? ' sous Wayland' : ''} de ${path.basename(process.env.MAYOU_EXE)}`, async ({ check }) => {
  const profile = tmp('mw-direct'), before = new Set(processus().map((p) => p.pid));
  const child = spawn(process.env.MAYOU_EXE, ['--mayou-test', `--mayou-profile=${profile}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = ''; child.stderr.on('data', (d) => { err += d; }); child.stdout.on('data', (d) => { err += d; });
  const mine = () => processus().filter((p) => !before.has(p.pid));
  try {
    const pages = await until(() => { const r = mine().filter((p) => p.cmd.includes('--type=renderer')); return r.length && r; }, 25000, 'fenêtres').catch(() => []);
    await sleep(6000);
    const alive = mine(), main = alive.filter((p) => !p.cmd.includes('--type='));
    check('l’application démarre et reste ouverte', pages.length > 0 && main.length > 0, main.length ? `${pages.length} page(s)` : err.slice(-600));
    if (!main.length) return;
    if (wayland) {
      check('relancée avec l’affichage X11', main.some((p) => p.cmd.includes('--ozone-platform=x11')), main.map((p) => p.cmd.slice(-160)).join(' | '));
      const tree = () => execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }).split('\n').filter((l) => /"MayouWave/.test(l));
      const seen = await until(() => tree().length && tree(), 8000).catch(() => []);
      check('sa fenêtre passe par XWayland', seen.length > 0, seen.map((l) => l.trim()).join(' | ').slice(0, 300));
    }
    const iso = mine().filter((p) => p.cmd.includes('--type=renderer')).map((p) => { try { return isolation(p.pid); } catch { return null; } }).filter(Boolean);
    const inside = iso.length > 0 && iso.every((i) => i.enferme);
    const log = path.join(profile, 'logs/mayouwave.log'), warned = existsSync(log) && readFileSync(log, 'utf8').includes('sans bac à sable');
    check('bac à sable actif, ou son absence signalée', inside || warned, `bac à sable : ${inside ? 'actif' : 'absent'}, averti : ${warned}, ${JSON.stringify(iso)}`);
  } finally {
    for (const p of mine()) try { process.kill(p.pid, 'SIGKILL'); } catch { /* déjà parti */ }
  }
}, 60000);
