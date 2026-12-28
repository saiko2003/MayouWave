/** Remplit un profil jetable avec de vrais fichiers et un historique étiqueté comme données de test. */
import { until } from './harness.mjs';
import { fixtures } from '../fixtures.mjs';
export async function seed(a, { history = true, dir } = {}) {
  await a.api('library.addPaths', { paths: [dir ?? await fixtures()] });
  await until(() => a.eval(() => (globalThis.mayou.ctx.library ?? globalThis.mayou.ctx.lib).progress.state === 'done'), 20000, 'analyse');
  const list = await until(async () => { const l = await a.api('library.list', { sort: 'title', desc: false, offset: 0, limit: 200 }); return l.total ? l : null; }, 8000, 'bibliothèque');
  if (history) await a.eval((_e, ids) => {
    const db = globalThis.mayou.ctx.db, day = 864e5, now = Date.now(); let x = 7; const r = () => (x = (x * 16807) % 2147483647) / 2147483647;
    for (let d = 0; d < 45; d++) for (let k = 0; k < 2 + Math.floor(r() * 9); k++) db.run('INSERT INTO history(track_id,started_at,listened_ms,completed) VALUES(?,?,?,1)', ids[Math.floor(r() * r() * ids.length)], Math.round(now - d * day - r() * 14 * 36e5), Math.round(60000 + r() * 400000));
  }, list.tracks.map((t) => t.id));
  return list.tracks;
}
export const nav = (a, p) => a.eval((_e, q) => globalThis.mayou.ctx.win.main.webContents.send('mw:navigate', q), p);
/** Débordements horizontaux, textes de boutons coupés et boutons sans nom. */
export const layout = (a) => a.main.evaluate(() => {
  const out = []; const W = innerWidth;
  if (document.documentElement.scrollWidth > W + 1) out.push(`défilement horizontal ${document.documentElement.scrollWidth}>${W}`);
  for (const e of document.querySelectorAll('button, a, input, select, [role=button]')) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const name = (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || e.labels?.[0]?.textContent || e.getAttribute('placeholder') || '').trim();
    if (!name) out.push(`sans nom : ${e.outerHTML.slice(0, 110)}`);
    let p = e.parentElement, clipped = false; while (p) { const o = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX)) { clipped = true; break; } p = p.parentElement; }
    if (!clipped && (r.right > W + 1 || r.left < -1)) out.push(`hors écran : ${name.slice(0, 40)}`);
    if (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible' && getComputedStyle(e).textOverflow !== 'ellipsis') out.push(`texte coupé : ${name.slice(0, 40)}`);
  }
  return [...new Set(out)];
});
