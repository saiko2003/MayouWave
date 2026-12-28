/** Ce qui est propre à Linux, sur l'application réelle : son, touches multimédias, bac à sable, trousseau, Discord, démarrage avec la session. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { peak, scenario, sleep, tmp, until } from '../e2e/harness.mjs';
import { seed } from '../e2e/seed.mjs';

const out = path.resolve(import.meta.dirname, '../.out/linux'), suffix = process.env.MAYOU_NOM ?? 'paquet';
mkdirSync(out, { recursive: true });
const sh = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return `erreur : ${String(e.stderr || e.message).trim()}`; } };
const config = tmp('mw-config');
process.env.XDG_CONFIG_HOME = config;
// Faux Discord sur la prise attendue sous Linux : il enregistre ce que l'application lui envoie.
const frames = [], pipe = path.join(process.env.XDG_RUNTIME_DIR ?? '/tmp', 'discord-ipc-0');
rmSync(pipe, { force: true });
const discord = net.createServer((c) => c.on('data', (d) => { frames.push(d.subarray(8).toString()); const b = Buffer.from('{"cmd":"DISPATCH","evt":"READY"}'), h = Buffer.alloc(8); h.writeInt32LE(1, 0); h.writeInt32LE(b.length, 4); c.write(Buffer.concat([h, b])); }));
await new Promise((ok) => discord.listen(pipe, ok));

await scenario(`Linux (${suffix}) : son, touches multimédias, bac à sable, trousseau, Discord, démarrage`, async ({ check, start }) => {
  const a = await start({ volume: 0.3 }), T = await seed(a, { history: false }), id = T.find((t) => t.title === 'Long 1').id;
  await a.api('settings.set', { patch: { discordPresence: true, discordClientId: '123456789012345678' } });
  await a.api('player.play', { refs: [id], index: 0, context: { kind: 'library', id: '', name: '' } });
  await until(async () => (await a.snap()).status === 'playing' && await a.pos() > 1200, 15000, 'lecture');
  const p = await peak(a, 900); check('un son sort réellement', p > 0.001, `crête ${p.toFixed(4)}`);

  /* Touches multimédias : le bureau pilote l'application par MPRIS */
  const player = await until(() => sh('playerctl', ['-l']).split('\n').find((l) => /chrom|mayou|electron/i.test(l)), 8000, 'lecteur MPRIS').catch(() => '');
  check('le bureau voit le lecteur (MPRIS)', !!player, player || sh('playerctl', ['-l']));
  if (player) {
    check('titre annoncé au bureau', sh('playerctl', ['-p', player, 'metadata', '--format', '{{title}}']) === 'Long 1', sh('playerctl', ['-p', player, 'metadata', '--format', '{{artist}} — {{title}}']));
    sh('playerctl', ['-p', player, 'pause']);
    check('pause demandée par le bureau', await until(async () => (await a.snap()).status === 'paused', 6000).then(() => true, () => false));
    sh('playerctl', ['-p', player, 'play']);
    check('reprise demandée par le bureau', await until(async () => (await a.snap()).status === 'playing', 6000).then(() => true, () => false));
  }

  /* Bac à sable : réellement actif dans les pages */
  const pids = await a.eval(({ app }) => app.getAppMetrics().filter((m) => m.type === 'Tab').map((m) => m.pid));
  const modes = pids.map((pid) => /^Seccomp:\s*(\d)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1]);
  const open = await a.eval(({ app }) => app.commandLine.hasSwitch('no-sandbox'));
  if (process.env.MAYOU_SANS_BAC) check('lanceur AppImage : le système refuse le bac à sable, l’application le sait', open, 'attendu sur cette machine');
  else check('les pages tournent dans le bac à sable', !open && modes.length > 0 && modes.every((m) => m === '2'), `no-sandbox=${open}, seccomp=${modes.join(',')}`);

  /* Trousseau : sans chiffrement réel, rien n'est écrit sur le disque */
  const backend = await a.eval(({ safeStorage }) => safeStorage.getSelectedStorageBackend());
  const key = await a.eval(() => { const c = globalThis.mayou.ctx; c.secrets.set('youtubeKey', 'cle-de-test'); const r = { kept: c.secrets.get('youtubeKey'), written: !!c.db.kvGet('secret:youtubeKey') }; c.secrets.set('youtubeKey', null); return r; });
  check('clé gardée en mémoire, écrite seulement si le trousseau chiffre', key.kept === 'cle-de-test' && key.written === !['basic_text', 'unknown'].includes(backend), `trousseau : ${backend}, écrite : ${key.written}`);

  check('Discord reçoit la présence par la prise Linux', await until(() => frames.some((f) => f.includes('SET_ACTIVITY') && f.includes('Long 1')), 8000).then(() => true, () => false), `${frames.length} message(s)`);

  if (await a.eval(({ app }) => app.isPackaged)) {
    const file = path.join(config, 'autostart/mayouwave.desktop');
    await a.api('settings.set', { patch: { openAtLogin: true } });
    check('démarrage avec la session : fichier créé', await until(() => existsSync(file), 3000).then(() => true, () => false), existsSync(file) ? readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith('Exec=')) : '');
    await a.api('settings.set', { patch: { openAtLogin: false } });
    check('démarrage avec la session : fichier retiré', await until(() => !existsSync(file), 3000).then(() => true, () => false));
  }

  /* Images de l'écran réel, pour juger à l'œil */
  await a.resize(1280, 800); await sleep(900);
  await a.api('widget.toggle', { show: true });
  await until(() => a.eval(() => globalThis.mayou.ctx.win.widget?.isVisible()), 10000, 'widget');
  await sleep(2500);
  const before = await a.eval(() => globalThis.mayou.ctx.win.widget.getBounds());
  sh('import', ['-window', 'root', path.join(out, `ecran-${suffix}.png`)]);
  await a.api('settings.set', { patch: { widget: { format: 'expanded' } } }); await sleep(1500);
  const after = await a.eval(() => globalThis.mayou.ctx.win.widget.getBounds());
  check('le widget change de taille', after.height > before.height, `${before.width}×${before.height} → ${after.width}×${after.height}`);
  sh('import', ['-window', 'root', path.join(out, `ecran-${suffix}-widget-etendu.png`)]);
}, 90000);
discord.close();
