/** Fuite ou nettoyage tardif ? Mémoire du widget pendant 45 s, puis après ramassage forcé. node tests/e2e/fuite.mjs [style] */
import { launch, sleep } from './harness.mjs'; import { seed } from './seed.mjs';
const a = await launch({ volume: 0.02 }), T = await seed(a, { history: false }); await a.api('player.play', { refs: T.filter((t) => t.album === 'Longs').map((t) => t.id), index: 0, context: { kind: 'library', id: '', name: '' } });
await a.api('settings.set', { patch: { widget: { style: process.argv[2] ?? 'glass' } } }); await a.api('widget.toggle', { show: true }); await sleep(2000);
const w = await a.page('widget.html'), cdp = await w.context().newCDPSession(w), pid = await a.eval(() => globalThis.mayou.ctx.win.widget.webContents.getOSProcessId());
const m = async (l) => { const mb = await a.eval(({ app }, pid) => Math.round(app.getAppMetrics().find((p) => p.pid === pid).memory.privateBytes / 1024), pid), h = await cdp.send('Runtime.getHeapUsage'), d = await cdp.send('Memory.getDOMCounters'); console.log(process.argv[2] ?? 'glass', l, mb, 'Mo · tas JS', Math.round(h.usedSize / 1e6), '/', Math.round(h.totalSize / 1e6), '· embarqué', Math.round((h.embedderHeapUsedSize ?? 0) / 1e6), '· nœuds', d.nodes, '· écouteurs', d.jsEventListeners); };
for (const s of [0, 15, 30, 45]) { if (s) await sleep(15000); await m(`${s} s`); }
await cdp.send('HeapProfiler.collectGarbage'); await sleep(1500); await m('après ramassage'); await a.close(); process.exit(0);
