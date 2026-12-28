/** Recalcule les vignettes des effets avec les vrais shaders et un vrai son. node scripts/vignettes.mjs */
import { mkdirSync } from 'node:fs'; import sharp from 'sharp'; import { launch, sleep, until } from '../tests/e2e/harness.mjs'; import { nav, seed } from '../tests/e2e/seed.mjs';
const out = 'assets/public/scenes'; mkdirSync(out, { recursive: true });
const a = await launch(), T = await seed(a, {}); await a.resize(1440, 900); const by = (n) => T.find((t) => t.title === n).id;
await a.api('settings.set', { patch: { accent: 'violet', rightPanel: 'none', sidebarCollapsed: true } });
await a.api('player.play', { refs: [by('Long 3')], index: 0, context: { kind: 'library', id: 'v', name: 'v' } }); await a.api('player.cmd', { type: 'repeat', mode: 'one' });
for (const id of ['aurora', 'nebula', 'pulse', 'liquid', 'dust', 'vinyl', 'saiko', 'eclipse']) {
  await nav(a, { page: 'visuals', id }); await a.main.addStyleTag({ content: '.stage-view{height:720px!important}.stage-view .visual{mask:none!important}.stage-view>:not(canvas){display:none!important}' });
  await a.main.waitForSelector('.stage-view .visual.on', { timeout: 20000 }); await sleep(id === 'dust' ? 3500 : 2200);
  await sharp(await a.main.locator('.stage-view').screenshot({ type: 'png' })).resize(640, 400, { fit: 'cover' }).webp({ quality: 78 }).toFile(`${out}/${id}.webp`); console.log(id);
}
await a.close(); process.exit(0);
