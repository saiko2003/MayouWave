import type { Track, VersionTag } from './types';
import { coreTitle, detectVersion, editDistance, fold, isFiller, parseUpload, tokens } from './text';

/** Compréhension d'une requête et classement. Aucune dépendance : entièrement vérifiable par les tests unitaires. */
export interface Query { raw: string; core: string[]; context: string[]; wants: VersionTag[]; filler: boolean }

const WANTS: [VersionTag, RegExp][] = [
  ['nightcore', /\bnight ?core\b/g], ['spedup', /\b(sped|speed|speeded) ?up\b/g], ['slowed', /\b(slowed|slow)( and| n| x)? ?(reverb(ed)?)?\b(?= |$)|\breverb(ed)?\b/g], ['mashup', /\bmash ?up\b/g],
  ['remix', /\b(remix|rmx|bootleg|flip)\b/g], ['cover', /\b(cover|reprise)\b/g], ['instrumental', /\b(instrumental|instru|karaoke|off vocal)\b/g], ['acoustic', /\b(acoustic|acoustique)\b/g],
  ['extended', /\b(extended|version longue)\b/g], ['live', /(?<=\S )(live|en concert)$/g], ['demo', /(?<=\S )demo$/g],
];
/** Abréviations courantes : la requête est aussi comprise dans sa forme longue. */
const ALIASES: [RegExp, string][] = [[/\bfnf\b/g, 'friday night funkin'], [/\bfriday night funkin?g?\b/g, 'friday night funkin'], [/\bbande originale\b/g, 'ost'], [/\bsoundtrack\b/g, 'ost'], [/\b(paroles|lyrics?|official|officiel|clip|audio|musique|music|song|chanson)\b/g, ' ']];
const SOFT = new Set('friday night funkin mod vs ost undertale deltarune fangame au anime opening ending theme phonk hardstyle funk nightcore jpop kpop rap techno house trance dubstep lofi hardcore game jeu film from de du'.split(' '));

export function parseQuery(raw: string): Query {
  let f = ` ${fold(raw)} `.replace(/\s+/g, ' ').trim();
  const filler = isFiller(raw), wants: VersionTag[] = [];
  for (const [v, re] of WANTS) { const next = f.replace(re, ' ').replace(/\s+/g, ' ').trim(); if (next !== f && next) { wants.push(v); f = next; } }
  const plain = f;
  for (const [re, to] of ALIASES) f = f.replace(re, to).replace(/\s+/g, ' ').trim();
  const all = (f || plain).split(' ').filter(Boolean), context = all.filter((w) => SOFT.has(w)), core = all.filter((w) => !SOFT.has(w));
  // « Undertale » tout seul : le contexte devient le sujet.
  return { raw: raw.trim(), core: core.length ? core : context, context: core.length ? context : [], wants, filler };
}
/** Requêtes envoyées aux sources strictes : la saisie, puis le cœur du titre sans les mots de contexte. */
export function queryVariants(q: Query): string[] {
  const WORD: Partial<Record<VersionTag, string>> = { slowed: 'slowed', spedup: 'sped up', nightcore: 'nightcore', remix: 'remix', cover: 'cover', instrumental: 'instrumental', live: 'live', acoustic: 'acoustic', extended: 'extended', mashup: 'mashup' };
  const v = q.wants.map((w) => WORD[w]).filter(Boolean).join(' ');
  const out = [q.raw, `${q.core.join(' ')} ${v}`.trim()];
  if (q.context.length && !q.wants.length) out.push(`${q.core.join(' ')} ${q.context.join(' ')}`);
  return [...new Map(out.filter(Boolean).map((x) => [fold(x), x])).values()].slice(0, 2);
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
/** Ressemblance d'un mot de la requête avec un mot du résultat : exact, préfixe, faute de frappe. */
export function wordMatch(w: string, v: string): number {
  if (v === w) return 1;
  if (CJK.test(w)) return v.includes(w) ? 0.95 : w.includes(v) && v.length > 1 ? 0.8 : 0;
  if (w.length >= 3 && v.startsWith(w)) return 0.72 + 0.22 * (w.length / v.length);
  if (w.length >= 4 && v.length >= 3) { const d = editDistance(w, v, 2); if (d === 1) return 0.84; if (d === 2 && w.length >= 6) return 0.66; }
  return 0;
}
const bestIn = (w: string, words: string[]): number => { let b = 0; for (const v of words) { const s = wordMatch(w, v); if (s > b) b = s; if (b === 1) break; } return b; };
const joined = (words: string[]): string[] => [...words, ...words.slice(0, -1).map((w, i) => w + words[i + 1]!)];

export interface Prefs { artists: Map<string, number>; genres: Set<string>; liked: Set<string>; plays: Map<string, number> }
export const noPrefs: Prefs = { artists: new Map(), genres: new Set(), liked: new Set(), plays: new Map() };
export interface Score { total: number; title: number; artist: number; version: number; coverage: number; exact: boolean }
export const WEIGHTS = { title: 0.35, artist: 0.2, version: 0.15, playable: 0.15, popularity: 0.05, preferences: 0.05, metadata: 0.05 };
const PLAY: Record<Track['playability'], number> = { full: 1, embed: 0.92, preview: 0.3, login: 0.1, external: 0, unavailable: 0 };
const LOOSE = new Set(['audius', 'youtube', 'soundcloud', 'archive', 'openverse', 'url', 'mixcloud', 'hearthis', 'ccmixter']);
const near = (a: VersionTag, b: VersionTag): boolean => a === b || (['spedup', 'nightcore'].includes(a) && ['spedup', 'nightcore'].includes(b)) || (['remix', 'mashup', 'edit'].includes(a) && ['remix', 'mashup'].includes(b));

export function scoreTrack(q: Query, t: Track, prefs: Prefs = noPrefs, rank = 0): Score {
  const up = LOOSE.has(t.provider) ? parseUpload(t.title, t.artist) : { title: t.title, artist: t.artist, work: t.album, claimed: true };
  const core = coreTitle(up.title), titleWords = core.split(' ').filter(Boolean), fullTitle = joined(tokens(t.title));
  const artistWords = joined(tokens([t.artist, ...t.artists, up.artist].join(' '))), around = joined(tokens([t.album ?? '', up.work ?? '', t.genre ?? ''].join(' ')));
  let got = 0, total = 0, byArtist = 0, missing = 0, titleOnly = 0;
  for (const [words, weight] of [[q.core, 1], [q.context, 0.3]] as const) for (const w of words) {
    const a = bestIn(w, titleWords.length ? joined(titleWords) : fullTitle), a2 = bestIn(w, fullTitle), b = bestIn(w, artistWords), c = bestIn(w, around) * (weight === 1 ? 0.75 : 0.95);
    const m = Math.max(a, a2 * 0.97, b, c);
    got += m * weight; total += weight;
    if (weight === 1) { if (m < 0.6) missing++; else if (b > a) byArtist++; else titleOnly++; }
  }
  const coverage = total ? got / total : 0;
  // Précision : un titre long dont la requête n'explique qu'un mot n'est pas « le » morceau cherché.
  const all = [...q.core, ...q.context], artistSet = new Set(tokens(`${t.artist} ${up.artist}`));
  const known = titleWords.filter((v) => all.some((w) => wordMatch(w, v) >= 0.6)).length, extra = titleWords.filter((v) => !all.some((w) => wordMatch(w, v) >= 0.6) && !artistSet.has(v)).length;
  const precision = known / Math.max(1, known + extra);
  const title = titleOnly || !byArtist ? coverage * (0.3 + 0.7 * precision) : coverage * 0.42;
  const names = [up.artist, t.artist, ...t.artists].map((x) => tokens(x)).filter((x) => x.length);
  const named = Math.max(0, ...names.map((n) => { const real = n.filter((w) => w !== 'the' && w !== 'topic'); return real.length ? real.reduce((s, v) => s + Math.max(0, ...q.core.map((w) => wordMatch(w, v))), 0) / real.length : 0; }));
  let artist = byArtist ? Math.min(1, 0.35 + 0.65 * named) : missing ? 0 : t.verified ? 0.72 : 0.55;
  // Le nom de l'artiste n'apparaît que dans le titre d'un dépôt fait par quelqu'un d'autre.
  if (byArtist && LOOSE.has(t.provider) && !t.verified && fold(up.artist) !== fold(t.artist) && !tokens(t.artist).some((v) => q.core.some((w) => wordMatch(w, v) > 0.8))) artist *= 0.8;
  const v = t.version === 'studio' && LOOSE.has(t.provider) ? detectVersion(t.title) : t.version;
  const version = q.wants.length ? (q.wants.some((w) => near(v, w)) ? 1 : v === 'studio' ? 0.12 : 0.05) : v === 'studio' || v === 'clean' ? 1 : v === 'live' || v === 'acoustic' ? 0.4 : v === 'edit' || v === 'extended' ? 0.55 : 0.18;
  const fa = fold(up.artist), pref = Math.min(1, (prefs.artists.get(fa) ?? 0) * 0.6 + (prefs.liked.has(t.id) ? 0.6 : 0) + Math.min(0.4, (prefs.plays.get(t.id) ?? 0) * 0.08) + (t.genre && prefs.genres.has(fold(t.genre)) ? 0.25 : 0));
  const meta = (t.durationMs ? 0.25 : 0) + (t.artwork ? 0.2 : 0) + (t.album ? 0.15 : 0) + (t.isrc ? 0.15 : 0) + (t.verified ? 0.25 : 0);
  const exact = !missing && coverage > 0.93 && precision === 1 && version === 1;
  const W = WEIGHTS;
  let s = title * W.title + artist * W.artist + version * W.version + PLAY[t.playability] * W.playable + (t.popularity ?? 0.25) * W.popularity + pref * W.preferences + meta * W.metadata;
  if (exact) s += 0.1;
  s *= 0.25 + 0.75 * coverage ** 2;
  if (q.wants.length && version < 1) s *= 0.72;
  if (!q.filler && isFiller(t.title)) s *= 0.6;
  if (t.durationMs > 13 * 60000 && !q.wants.includes('extended') && !q.filler) s *= 0.7;
  if (t.durationMs && t.durationMs < 40000) s *= 0.7;
  return { total: s - rank * 0.0012, title, artist, version, coverage, exact };
}
/** À titre égal, l'enregistrement connu et confirmé passe devant les reprises homonymes sans mention. */
export function favorOriginals<T extends { t: Track; s: number }>(list: T[], q: Query): T[] {
  if (q.wants.length) return list;
  const known = new Map<string, { pop: number; artist: string }>();
  for (const { t } of list) if (t.verified && t.version === 'studio' && (t.popularity ?? 0) > 0.55) { const k = coreTitle(t.title), c = known.get(k); if (!c || t.popularity! > c.pop) known.set(k, { pop: t.popularity!, artist: fold(t.artist) }); }
  for (const x of list) { const up = LOOSE.has(x.t.provider) ? parseUpload(x.t.title, x.t.artist) : x.t, c = known.get(coreTitle(up.title)); if (c && fold(x.t.artist) !== c.artist && x.s < 1.2) x.s -= 0.13 * c.pop; }
  return list;
}
/** Pertinence d'un nom (artiste, album, playlist, radio). */
export function scoreName(q: Query, name: string, extra = '', popularity = 0): number {
  const n = tokens(name), e = joined(tokens(extra)), words = [...q.core, ...q.context];
  if (!words.length || !n.length) return 0;
  let got = 0;
  for (const w of words) got += Math.max(bestIn(w, joined(n)), bestIn(w, e) * 0.85);
  const cover = got / words.length, precise = n.filter((v) => words.some((w) => wordMatch(w, v) >= 0.6)).length / n.length;
  return cover ** 2 * (0.45 + 0.4 * precise) + (fold(name) === words.join(' ') || fold(name) === fold(q.raw) ? 0.25 : 0) + popularity * 0.15;
}
