/** Pertinence réelle : interroge les vraies sources et note les dix premiers résultats. node tests/e2e/recherche.mjs [étiquette] */
import { mkdirSync, writeFileSync } from 'node:fs'; import { launch, sleep } from './harness.mjs';
export const CAS = [
  ['populaire avec faute', 'blinding ligths weeknd', /blinding lights/i, /weeknd/i],
  ['mod FNF obscur', 'fnf hypno lullaby monochrome', /monochrome/i, null],
  ['mod FNF, titre seul', 'friday night funkin ballistic whitty', /ballistic/i, null],
  ['OST fangame Undertale', 'megalo strike back undertale', /megalo ?strike ?back/i, null],
  ['remix surtout sur YouTube', 'megalovania phonk remix', /megalovania/i, null, 'remix'],
  ['musique japonaise', '夜に駆ける', /夜に駆ける|yoru ni kakeru|racing into the night/i, /yoasobi/i],
  ['anime en romaji', 'gurenge lisa', /gurenge|紅蓮華/i, /lisa/i],
  ['slowed + reverb', 'after dark mr kitty slowed reverb', /after dark/i, null, 'slowed'],
  ['nightcore', 'nightcore angel with a shotgun', /angel with a shotgun/i, null, 'spedup'],
  ['homonymes', 'nova', /./, /^nova$/i],
  ['lien YouTube Music', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', /never gonna give you up/i, null],
  ['lien Spotify', 'https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8', /never gonna give you up/i, /rick astley/i],
  ['phonk', 'murder in my mind kordhell', /murder in my mind/i, /kordhell/i],
  ['hardstyle', 'headhunterz dragonborn', /dragonborn/i, /headhunterz/i],
];
const tag = process.argv[2] ?? 'actuel', a = await launch({ volume: 0 }), out = [];
for (const [cas, q, titre, artiste, version] of CAS) {
  const t = Date.now(); let first = 0;
  const r = await a.eval(async (_e, query) => { const c = globalThis.mayou.ctx, s = c.search ?? globalThis.mayou.search; const t0 = Date.now(), steps = []; const r = await s.run(query, Math.floor(Math.random() * 1e9), (x) => { if (x.tracks.length && !steps.length) steps.push(Date.now() - t0); }); return { first: steps[0] ?? null, ms: Date.now() - t0, providers: r.providers, tracks: r.tracks.slice(0, 10).map((x) => [x.title, x.artist, x.provider, x.playability, x.version]) }; }, q).catch((e) => ({ error: e.message, tracks: [] }));
  const good = (x) => titre.test(`${x[0]} ${/youtube|soundcloud/.test(x[2]) ? x[1] : ''}`) && (!artiste || artiste.test(x[1]) || artiste.test(x[0])) && (!version || x[4] === version || (version === 'spedup' && x[4] === 'nightcore') || (version === 'remix' && x[4] === 'mashup'));
  const rang = r.tracks.findIndex(good) + 1, lisible = r.tracks.findIndex((x) => good(x) && ['full', 'embed'].includes(x[3])) + 1;
  out.push({ cas, q, rang, lisible, bons: r.tracks.filter(good).length, ms: r.ms, first: r.first, providers: r.providers, tracks: r.tracks, error: r.error });
  console.log(`\n■ ${cas} « ${q} » — bon au rang ${rang || '—'}, lisible en entier au rang ${lisible || '—'}, ${r.tracks.filter(good).length}/10 pertinents, 1er ${r.first} ms, fin ${r.ms} ms${r.error ? ` ERREUR ${r.error}` : ''}`);
  if (process.argv[3] !== 'court') r.tracks.forEach((x, i) => console.log(`  ${i + 1}. ${good(x) ? '✔' : ' '} ${x[0].slice(0, 60)} — ${x[1].slice(0, 30)} [${x[2]}, ${x[3]}, ${x[4]}]`)); await sleep(150); void t; void first;
}
mkdirSync('tests/.out', { recursive: true }); writeFileSync(`tests/.out/recherche-${tag}.json`, JSON.stringify(out, null, 1)); await a.close(); process.exit(0);
