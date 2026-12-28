/** Écrit THIRD_PARTY_NOTICES.md : les composants livrés avec l'application et leurs licences. node scripts/notices.mjs */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOTS = ['@fontsource-variable/geologica', 'lucide-react', 'music-metadata', 'react', 'react-dom', 'sharp', 'ws', 'yaml', 'zod', 'zustand'];
/** Résout un paquet comme le fait Node : au plus près, puis en remontant. */
const find = (name, from) => { for (let dir = from; ; dir = path.dirname(dir)) { const p = path.join(dir, 'node_modules', name); if (existsSync(path.join(p, 'package.json'))) return p; if (dir === path.dirname(dir)) return null; } };
const seen = new Map();
const walk = (name, from) => {
  const dir = find(name, from);
  if (!dir) return;
  const p = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')), key = `${p.name}@${p.version}`;
  // Les binaires propres à un système (@img/sharp-…) dépendent de la machine : ils ont leur propre paragraphe.
  if (seen.has(key) || /^@img\/sharp-/.test(p.name)) return;
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  seen.set(key, { name: p.name, version: p.version, license: p.license ?? '(voir le texte)', text: file ? readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim() : '' });
  for (const d of Object.keys(p.dependencies ?? {})) walk(d, dir);
};
for (const r of [...ROOTS, 'electron']) if (r === 'electron') { const dir = find(r, '.'), p = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')); seen.set(`electron@${p.version}`, { name: 'electron', version: p.version, license: p.license, text: readFileSync(path.join(dir, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').trim() }); } else walk(r, path.resolve('.'));

const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
const head = `# Composants tiers

MayouWave contient les composants ci-dessous. Chacun reste sous sa propre licence, qui passe avant la
licence de MayouWave pour ce composant.

- **Chromium et les bibliothèques d'Electron** : la liste complète est dans \`LICENSES.chromium.html\`,
  à côté du programme installé. FFmpeg, livré avec Electron, est sous LGPL.
- **libvips** (traitement des pochettes, via sharp) : LGPL-3.0-or-later, https://github.com/libvips/libvips.
  Elle est liée dynamiquement, dans des fichiers séparés (\`resources/app.asar.unpacked/node_modules/@img\`)
  que tu peux remplacer par ta propre version. Binaires et sources : https://github.com/lovell/sharp-libvips.
  Texte de la licence : https://www.gnu.org/licenses/lgpl-3.0.html

| Composant | Version | Licence |
|---|---|---|
${list.map((p) => `| ${p.name} | ${p.version} | ${p.license} |`).join('\n')}

## Textes des licences
`;
writeFileSync('THIRD_PARTY_NOTICES.md', `${head}${list.map((p) => `\n### ${p.name} ${p.version}\n\n${p.text ? `\`\`\`\n${p.text}\n\`\`\`` : `Licence ${p.license} : texte non fourni dans le paquet.`}\n`).join('')}`);
console.log(`${list.length} composants`, [...new Set(list.map((p) => p.license))].join(', '));
