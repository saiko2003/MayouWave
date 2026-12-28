/** Outil de revue : ouvre l'application réelle et capture les vues demandées. node tests/e2e/voir.mjs accueil recherche:night+drive … (taille : W=1440x900) */
import { mkdirSync } from 'node:fs'; import { launch, sleep, until } from './harness.mjs'; import { layout, nav, seed } from './seed.mjs';
const out = process.env.OUT ?? 'tests/.out/vues'; mkdirSync(out, { recursive: true });
const [w, h] = (process.env.W ?? '1440x900').split('x').map(Number), a = await launch(), T = await seed(a, { history: process.env.VIDE ? false : true }); await a.resize(w, h);
const by = (n) => (T.find((t) => t.title === n) ?? T[0]).id, cap = async (n, win = 'main') => { await a.shot(win, `${out}/${n}.png`); };
await a.api('collection.like', { refs: T.slice(5, 12).map((t) => t.id), on: true });
const pid = await a.api('playlist.create', { name: 'Soirée au bord du lac', description: 'Des titres pour la fin de journée.', refs: T.map((t) => t.id).reverse() }); await a.api('playlist.create', { name: 'Route de nuit', refs: T.slice(3, 9).map((t) => t.id) });
await a.api('settings.set', { patch: { streamer: false, ...(process.env.REG ? JSON.parse(process.env.REG) : {}) } });
if (!process.env.MUET) { await a.api('player.play', { refs: [by('Éclats d’été'), by('Nuit bleue'), by('Rêve'), by('Café')], index: 0, context: { kind: 'playlist', id: pid, name: 'Soirée au bord du lac' } }); await a.api('player.cmd', { type: 'repeat', mode: 'one' }); await until(async () => (await a.snap()).status === 'playing', 6000).catch(() => {}); }
const page = { accueil: { page: 'home' }, playlist: { page: 'playlist', id: pid }, bibliotheque: { page: 'library' }, albums: { page: 'library', tab: 'albums' }, likes: { page: 'likes' }, stats: { page: 'stats' }, historique: { page: 'history' }, import: { page: 'import' }, salons: { page: 'rooms' }, profil: { page: 'profile' }, doublons: { page: 'duplicates' }, visuels: { page: 'visuals' }, explorer: { page: 'explore' }, recherche: { page: 'search' } };
for (const step of process.argv.slice(2)) {
  const [k, arg] = step.split(':'), n = step.replace(/[^a-z0-9]+/gi, '-'), t0 = Date.now();
  try {
    if (k === 'fs') { await a.api('settings.set', { patch: { fullscreen: { scene: arg, layout: process.env.MISE ?? 'split' } } }); if (!(await a.main.$('.fs'))) await a.main.click('.player button[aria-label*="lein écran"]'); await sleep(1800); await a.main.mouse.move(600 + Math.random() * 200, 400); await sleep(400); }
    else if (k === 'recherche' && arg) { await a.main.click('#search'); await a.main.fill('#search', ''); await a.main.keyboard.type(arg.replace(/\+/g, ' '), { delay: 12 }); await sleep(Number(process.env.T ?? 4500)); }
    else if (k === 'reglages') { await nav(a, { page: 'settings', id: arg }); await sleep(900); }
    else if (k === 'mix') { await sleep(2500); const m = (await a.api('home.get')).mixes[0]; if (m) await nav(a, { page: 'mix', id: m.id }); await sleep(900); }
    else if (k === 'album') { await a.main.click('.pl-left .txt a'); await sleep(900); }
    else if (k === 'panneau') { await a.api('settings.set', { patch: { rightPanel: arg } }); await sleep(1200); }
    else if (k === 'js') { await a.main.evaluate(decodeURIComponent(arg)); await sleep(700); }
    else if (k === 'touche') { await a.main.keyboard.press(arg); await sleep(700); }
    else if (k === 'bas') { await a.main.evaluate((y) => document.querySelector('.content').scrollTo(0, y), Number(arg)); await sleep(900); }
    else if (k === 'clic') { await a.main.click(decodeURIComponent(arg)); await sleep(900); }
    else if (k === 'widget') { const [f, s, p] = arg.split(','); await a.api('widget.toggle', { show: true }); await a.api('settings.set', { patch: { widget: { format: f, ...(s ? { style: s } : {}), ...(p ? { pane: p } : {}) } } }); await sleep(1500); await cap(n, 'widget'); console.log(n, Date.now() - t0); continue; }
    else { await nav(a, page[k]); await sleep(k === 'accueil' ? 4200 : 1100); }
    await cap(n); const l = await layout(a); console.log(n, Date.now() - t0, 'ms', l.length ? l.slice(0, 6) : '');
  } catch (e) { console.log(n, 'ERREUR', String(e.message).slice(0, 300)); }
}
console.log('erreurs', a.errors.slice(0, 5)); await a.close(); process.exit(0);
