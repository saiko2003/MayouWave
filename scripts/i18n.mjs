/** Liste les textes français de l'interface et signale ceux sans traduction anglaise (code 1). */
import { transformSync } from 'esbuild'; import { parseAst } from 'vite'; import { readFileSync, globSync } from 'node:fs';
const files = globSync('src/{renderer,widget,lyrics}/**/*.{ts,tsx}').filter((f) => !/en\.ts$/.test(f)); const PROPS = /^(label|title|hint|text|placeholder|action|sub|aria-label|name)$/; const out = new Set(), raw = new Set();
const lit = (n) => { if (!n) return; if (n.type === 'Literal' && typeof n.value === 'string') out.add(n.value); else if (n.type === 'TemplateLiteral' && !n.expressions.length) out.add(n.quasis[0].value.cooked); else if (n.type === 'ConditionalExpression') { lit(n.consequent); lit(n.alternate); } else if (n.type === 'LogicalExpression') { lit(n.left); lit(n.right); } else if (n.type === 'MemberExpression') lit(n.object); else if (n.type === 'ObjectExpression') n.properties.forEach((p) => lit(p.value)); };
const keyName = (k) => k?.name ?? k?.value;
for (const f of files) { const js = transformSync(readFileSync(f, 'utf8'), { loader: 'tsx', jsx: 'automatic', charset: 'utf8' }).code;
  (function walk(n) {
    if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.type === 'CallExpression' && ['t', 'toast'].includes(n.callee.name)) lit(n.arguments[0]);
    if (n.type === 'CallExpression' && /^jsxs?$/.test(n.callee.name ?? '') ) { const c = n.arguments[1]?.properties?.find((p) => keyName(p.key) === 'children')?.value; for (const e of c?.type === 'ArrayExpression' ? c.elements : [c]) if (e?.type === 'Literal' && /[A-Za-zÀ-ÿ]{3}/.test(String(e.value))) raw.add(`${f} : ${e.value}`); }
    if (n.type === 'Property' && PROPS.test(keyName(n.key))) lit(n.value);
    if (n.type === 'ArrayExpression') n.elements.forEach((e) => { if (e?.type === 'Literal' && typeof e.value === 'string' && /^[A-ZÀ-Ü0-9][^A-Z]*[a-zà-ü]/.test(e.value)) out.add(e.value); });
    if (n.type === 'VariableDeclarator' && /LABELS|KIND|SOURCE|NAMES|TITLES|WHY|STATE/.test(n.id.name ?? '')) lit(n.init);
    for (const k in n) if (k !== 'type' && k !== 'start' && k !== 'end') walk(n[k]);
  })(parseAst(js)); }
const keep = [...out].filter((s) => /[A-Za-zÀ-ÿ]{2}/.test(s) && !/^[a-z][a-zA-Z0-9.:_-]*$/.test(s) && !/^(https?:|#|M\d)/.test(s)).sort((a, b) => a.localeCompare(b));
if (process.argv.includes('--list')) { console.log(keep.join('\n')); console.log('--- hors t()\n' + [...raw].join('\n')); process.exit(0); }
const src = readFileSync('src/renderer/lib/en.ts', 'utf8'); const en = Function(`return ${src.slice(src.indexOf('= {') + 2).replace(/;\s*$/, '')}`)();
const SAME = new Set(['Apple Music','Aurora Flow','Balanced','Bandcamp','Cosmic Dust','Eclipse','Eco','Gaming','Geologica','Geologica Variable','High','J-pop','Liquid Glass','Midnight Nebula','Mixcloud','MusicBrainz','Nightcore','Openverse','Pulse Wave','Remix','Saiko Pulse','Slowed + Reverb','Stats','Ultra','Undertale','Vinyl Reactive','YouTube','YouTube Music','Accent','Album','Albums','Alt','Ambient','Animations','ArrowDown','ArrowLeft','ArrowRight','ArrowUp','Audius','Balance','Bio','Capsule','Compact','Condition','Consolas','Control','Deezer','Description','Discord','Drum & bass','English','Format','Français','Genre','Genres','Georgia','Hip-hop','House','Image','Instrumental','Inter','Inter Variable','Internet Archive','Jamendo','Jazz','Lo-fi','MayouWave','MayouWave ','MayouWave Pulse','Meta','Minutes','Mode','Modules','Options','Participants','Pause','Phonk','Playlist','Playlists','Radio','Radio Browser','Radios','Rock','Sections','Segoe','Segoe UI','Shift','Social','SoundCloud','Source','Sources','Spotify','Suggestion','Surface','Synthwave','Transitions','Volume']);
const miss = keep.filter((s) => !(s in en) && !SAME.has(s)); console.log(`${keep.length} textes, ${miss.length} sans traduction`); if (miss.length) { console.log(miss.join('\n')); process.exitCode = 1; }
