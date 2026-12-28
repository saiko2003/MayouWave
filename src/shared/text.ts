import type { FormTag, Track, VersionTag } from './types';

const LIGATURES: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', đ: 'd', ł: 'l', ı: 'i' };

/** Minuscule, sans accents ni ponctuation. Conserve les écritures non latines. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/[œæßøđłı]/g, (c) => LIGATURES[c] ?? c)
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/(^|[^\p{L}\p{N}])([cdjlmnst]|qu|jusqu|lorsqu|puisqu)[’'`´](?=\p{L})/gu, '$1$2 ')
    .replace(/[’'`´]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\$/g, 's')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
export const tokens = (s: string): string[] => fold(s).split(' ').filter(Boolean);

const VERSION_PATTERNS: [VersionTag, RegExp][] = [
  ['nightcore', /\bnight\s?core\b/i],
  ['spedup', /\b(sped[\s-]?up|speed(ed)?[\s-]?up|acc[ée]l[ée]r[ée]e?)\b/i],
  ['slowed', /\b(slowed|ralentie?|slow(ed)?\s*(\+|&|n|and|x)?\s*reverb|daycore)\b/i],
  ['mashup', /\b(mash[\s-]?up|medley)\b/i],
  ['remix', /\b(remix(ed)?|rmx|bootleg|boot(?=\s*[)\]])|flip|rework|refix|redrum|re-?edit|vip( mix)?|(club|dub|house|techno|trance|hardstyle|dance|festival|phonk|drill|jersey club|afro)\s+(mix|edit|version|remix)|jersey club)\b|\([^)]*[^)\s]\s+mix\)/i],
  ['live', /(\blive\s+(at|from|in|on|session|version|performance|a|à|au|aux)\b|[([-]\s*(live|en concert|en direct)\b|\blive[)\]]|\bunplugged\b|\bthe first take\b)/i],
  ['instrumental', /\b(instrumental|off[\s-]?vocal|karaoke|カラオケ)\b/i],
  ['cover', /(\b(cover(ed)?|tribute|reprise|in the style of|made famous by)\b|歌ってみた|弾いてみた)/i],
  ['acoustic', /\b(acoustic|acoustique|piano (version|ver))\b/i],
  ['extended', /\b(extended|version longue|\d+\s*(hours?|heures?|h) (loop|version|extended))\b|[([]\s*\d+\s*(hours?|heures?)\s*[)\]]/i],
  ['demo', /\bd[eé]mo\b/i],
  ['clean', /[([]\s*(clean|censored)\b/i],
  ['edit', /\b(radio edit|edit)\b/i],
];
export function detectVersion(raw: string): VersionTag {
  const title = raw.replace(/[([]?\s*(original (mix|version|audio)|(stereo|mono|album) (mix|version))\s*[)\]]?/gi, ' ');
  for (const [tag, re] of VERSION_PATTERNS) if (re.test(title)) return tag;
  return 'studio';
}
export function detectForm(title: string, channel = ''): FormTag | null {
  if (/\s-\s(topic|thème)$/i.test(channel)) return 'topic';
  if (/\b(lyrics?|paroles|letra)\b|歌詞/i.test(title)) return 'lyrics';
  if (/\b(visuali[sz]er)\b/i.test(title)) return 'visualizer';
  if (/\b(official\s+(music\s+)?video|clip officiel|official mv|music video|m\/?v)\b/i.test(title)) return 'clip';
  if (/\b(official\s+audio|audio officiel|audio only|full audio)\b|[([]\s*audio\s*[)\]]/i.test(title)) return 'audio';
  return null;
}
/** Contenus qui parlent de musique sans être le morceau : ils passent après. */
export const isFiller = (title: string): boolean => /\b(game\s?play|walk\s?through|let'?s play|react(ion|s|ing)?|tuto(rial)?|how to (play|make|install)|explained|compilation|megamix|best of|top \d+|full (album|ost|week|soundtrack|mod)|full combo|playlist|podcast|dj set|all songs|chart(ed)?|showcase|tier list|ranking|download|trailer|teaser|behind the scenes|interview|sheet music|cours de|lesson)\b/i.test(title);

/** Versions d'une chanson mises en ligne pour être écoutées : pochette fixe ou paroles, sans clip. */
export const isAudioForm = (t: Pick<Track, 'form'>): boolean => !!t.form && t.form !== 'clip';
const TALK = /\b(game\s?play|walk\s?through|let'?s play|react(ion|s|ing)?|tuto(rial)?|how to|explained|expliqu[ée]e?|trailer|teaser|behind the scenes|making of|interview|vlog|podcast|[ée]pisode|episode|unboxing|tier list|ranking|lesson|cours de|news|documentaire|documentary|sheet music|review|parody|parodie|challenge)\b/i;
/** Une vraie musique parmi des vidéos YouTube. Dans le doute, le titre reste. */
export function isMusic(t: Pick<Track, 'provider' | 'title' | 'form' | 'version' | 'music' | 'durationMs'>): boolean {
  if (t.provider !== 'youtube' || t.form === 'topic') return true;
  if (TALK.test(t.title)) return false;
  if (t.music !== false || t.form || t.version !== 'studio') return true;
  return t.durationMs >= 45000 && t.durationMs <= 900000 && (/\s[-–—|]\s/.test(t.title) || /\b(song|music|musique|chanson|ost|beat|lo-?fi|phonk|8d|audio|theme|soundtrack)\b/i.test(t.title));
}

const NOISE = 'original|tv size|tv version|feat|ft|featuring|with|avec|prod|remaster(?:ed)?|remast[eé]ris[eé]|version|ver|mix|remix|rmx|bootleg|flip|rework|edit|live|explicit|clean|bonus|deluxe|mono|stereo|sped|slowed|reverb|nightcore|official|officiel|video|audio|lyrics?|paroles|visuali[sz]er|mv|hd|hq|4k|instrumental|karaoke|cover|mash-?up|extended|acoustic|off vocal|from';
/** Retire « feat. », remaster et mentions de version pour comparer le cœur du titre. */
export function coreTitle(title: string): string {
  const stripped = title
    .replace(new RegExp(`[(\\[【][^)\\]】]*\\b(${NOISE})\\b[^)\\]】]*[)\\]】]`, 'gi'), ' ')
    .replace(/\s[-–—|~/]\s[^-–—|]*\b(remaster(ed)?|version|mix|remix|edit|live|mono|stereo|slowed|sped up|nightcore|reverb|instrumental|official|lyrics?)\b.*$/i, ' ')
    .replace(/\s(feat|ft|featuring)\.?\s.*$/i, ' ')
    .replace(/^\s*night\s?core\s*[-–—:~»]+\s*/i, ' ')
    .replace(/(\s+(\+|&|and|n|x)?\s*(slowed|sped\s?up|speed\s?up|nightcore|reverb(ed)?|official|lyrics?|instrumental|remix|cover|extended))+\s*$/i, ' ');
  return fold(stripped) || fold(title);
}

/** Dans « Artiste - Titre (mentions) », sépare l'artiste, le titre et l'œuvre d'origine. Utile aux sources sans champ artiste. */
export function parseUpload(title: string, uploader: string): { title: string; artist: string; work: string | null; claimed: boolean } {
  const channel = uploader.replace(/\s-\s(topic|thème)$/i, '').replace(/\s*(VEVO|Official(\s+(YouTube )?Channel)?)$/i, '').trim();
  let t = title.replace(/\s+/g, ' ').trim();
  const jp = /^(.{1,60}?)\s*[「『](.+?)[」』]/.exec(t);
  if (jp) return { title: jp[2]!, artist: jp[1]!.replace(/[-–—/]\s*$/, '').trim(), work: null, claimed: true };
  if (/\s-\s(topic|thème)$/i.test(uploader)) return { title: t, artist: channel, work: null, claimed: true };
  t = t.replace(/\s*[|｜]\s*[^|｜]*$/, (m) => (CONTEXT.test(m) ? ` - ${m.replace(/^\s*[|｜]\s*/, '')}` : ' ')).trim() || t;
  const i = t.search(/\s[-–—~:]+\s/);
  if (i < 0) return { title: t, artist: channel, work: null, claimed: false };
  const left = t.slice(0, i).trim(), right = t.slice(i).replace(/^\s[-–—~:]+\s/, '').trim();
  // « Monochrome - Friday Night Funkin' » : la partie droite nomme l'œuvre, pas la chanson.
  if (CONTEXT.test(right) && !CONTEXT.test(left)) return { title: left, artist: channel, work: right, claimed: false };
  if (CONTEXT.test(left)) return { title: right.split(/\s[-–—]\s/)[0]!, artist: channel, work: left, claimed: false };
  if (/^night\s?core$/i.test(left)) return { title: right, artist: channel, work: null, claimed: false };
  if (/^[([]?(official|slowed|sped|lyrics|remix|cover|live|extended)/i.test(right) || !right) return { title: t, artist: channel, work: null, claimed: false };
  return { title: right, artist: left, work: null, claimed: true };
}
export const CONTEXT = /\b(fnf|friday night funkin'?|undertale|deltarune|undertale yellow|ost|o\.s\.t|soundtrack|bande originale|vs\.?\s|mod|opening|ending|op\s?\d|ed\s?\d|theme song|au theme|genshin|minecraft|hollow knight|sonic|zelda|pokemon|pokémon|persona|nier|omori|cuphead|five nights|fnaf)\b/i;

export function splitArtists(s: string): string[] {
  const parts = s.split(/\s*(?:;|\/|,|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b|\s&\s|\sx\s|\svs\.?\s|\bavec\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  return parts.length ? [...new Set(parts)] : [s];
}

/** Distance de Damerau-Levenshtein bornée (retourne max + 1 si dépassé). */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Similarité 0..1 entre deux textes, indépendante de l'ordre des mots. */
export function similarity(a: string, b: string): number {
  const x = fold(a), y = fold(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const xs = x.split(' '), ys = y.split(' ');
  const [small, big] = xs.length <= ys.length ? [xs, ys] : [ys, xs];
  const used = new Set<number>();
  let sum = 0;
  for (const w of small) {
    let best = 0, bi = -1;
    big.forEach((v, i) => {
      if (used.has(i)) return;
      const len = Math.max(w.length, v.length);
      const d = editDistance(w, v, 2);
      const s = w === v ? 1 : d <= 2 && len > 3 ? 1 - d / len : 0;
      if (s > best) { best = s; bi = i; }
    });
    if (bi >= 0) used.add(bi);
    sum += best;
  }
  return (2 * sum) / (xs.length + ys.length);
}

/** Pertinence d'un champ pour une requête : préfixe, mots dans le désordre, fautes simples. */
export function queryScore(query: string, ...fields: (string | null | undefined)[]): number {
  const q = tokens(query);
  if (!q.length) return 0;
  const hay = fields.filter(Boolean).map((f) => tokens(f!));
  let total = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const w = q[qi]!;
    let best = 0;
    hay.forEach((ws, fi) => {
      const weight = fi === 0 ? 1 : 0.92;
      for (const v of ws) {
        let s = 0;
        if (v === w) s = 1;
        else if (v.startsWith(w)) s = 0.82 + 0.15 * (w.length / v.length);
        else if (w.length >= 4) {
          const d = editDistance(w, v, 2);
          if (d === 1) s = 0.75;
          else if (d === 2 && w.length >= 7) s = 0.6;
        }
        if (s * weight > best) best = s * weight;
      }
    });
    total += best;
  }
  let score = total / q.length;
  const fq = q.join(' ');
  const main = hay[0]?.join(' ') ?? '';
  if (main === fq) score += 0.3;
  else if (main.startsWith(fq)) score += 0.12;
  if (hay.slice(1).some((h) => h.join(' ') === fq)) score += 0.1;
  return score;
}

export interface MatchInput { title: string; artist: string; album?: string | null; durationMs?: number | null; isrc?: string | null }
export interface MatchResult { score: number; status: 'sure' | 'review' | 'missing'; reasons: string[] }

/** Compare une entrée importée et un titre candidat sans jamais assimiler un remix à l'original. */
export function matchTrack(want: MatchInput, got: Pick<Track, 'title' | 'artist' | 'artists' | 'album' | 'durationMs' | 'isrc' | 'version'>): MatchResult {
  const reasons: string[] = [];
  if (want.isrc && got.isrc && want.isrc.toUpperCase().replace(/-/g, '') === got.isrc.toUpperCase().replace(/-/g, ''))
    return { score: 1, status: 'sure', reasons: ['ISRC identique'] };
  const title = similarity(coreTitle(want.title), coreTitle(got.title));
  const wantArtists = splitArtists(want.artist);
  const gotArtists = got.artists.length ? got.artists : splitArtists(got.artist);
  let artist = want.artist ? similarity(want.artist, got.artist) : 0.5;
  for (const a of wantArtists) for (const b of [...gotArtists, got.artist]) artist = Math.max(artist, similarity(a, b));
  const wantVersion = detectVersion(want.title);
  const sameVersion = wantVersion === got.version || (wantVersion === 'studio' && got.version === 'clean') || (['spedup', 'nightcore'].includes(wantVersion) && ['spedup', 'nightcore'].includes(got.version));
  let duration = 0.6;
  if (want.durationMs && got.durationMs) {
    const d = Math.abs(want.durationMs - got.durationMs) / 1000;
    duration = d <= 2 ? 1 : d <= 5 ? 0.85 : d <= 12 ? 0.5 : 0;
    reasons.push(d <= 2 ? 'durée identique' : `écart de ${Math.round(d)} s`);
  }
  const album = want.album && got.album ? similarity(want.album, got.album) : 0.5;
  let score = title * 0.48 + artist * 0.3 + duration * 0.16 + album * 0.06;
  if (title > 0.95) reasons.unshift('titre identique');
  if (artist > 0.95) reasons.push('même artiste');
  if (!sameVersion) { score = Math.min(score * 0.75, 0.74); reasons.push(`version différente (${got.version})`); }
  if (title < 0.6) score = Math.min(score, 0.4);
  if (want.artist && artist < 0.5) score = Math.min(score, 0.45);
  const strictDuration = !want.durationMs || !got.durationMs || duration >= 0.85;
  const status = score >= 0.86 && sameVersion && title > 0.9 && artist > 0.85 && strictDuration ? 'sure' : score >= 0.5 ? 'review' : 'missing';
  return { score: Math.min(1, score), status, reasons };
}

/** Deux titres sont le même enregistrement (pour dédupliquer les sources). */
export function sameRecording(a: Track, b: Track): boolean {
  if (a.live || b.live) return false;
  if (a.isrc && b.isrc) return a.isrc.toUpperCase() === b.isrc.toUpperCase();
  if (a.version !== b.version || !!a.explicit !== !!b.explicit) return false;
  if (coreTitle(a.title) !== coreTitle(b.title)) return false;
  if (!a.durationMs || !b.durationMs || Math.abs(a.durationMs - b.durationMs) > 3000) return false;
  const names = (t: Track): string[] => [t.artist, ...t.artists, ...splitArtists(t.artist)].map((x) => fold(x).replace(/^the /, ''));
  const bs = new Set(names(b));
  return names(a).some((x) => bs.has(x));
}
/** Identifie un enregistrement indépendamment de sa source. La version en fait partie : on ne mélange jamais. */
export const recordingKey = (t: Pick<Track, 'title' | 'artist' | 'version'>): string => `${coreTitle(t.title)}|${fold(splitArtists(t.artist)[0] ?? t.artist).replace(/^the /, '')}|${t.version}`;

export function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
export function formatLong(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 1) return `${Math.round(ms / 1000)} s`;
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

/** Corrige les mots absents des résultats par le mot voisin qui y revient. Null si rien n'est à corriger. */
export function respell(query: string, texts: string[]): string | null {
  const count = new Map<string, number>();
  for (const t of texts) for (const w of new Set(fold(t).split(' '))) if (w.length > 2) count.set(w, (count.get(w) ?? 0) + 1);
  let changed = false;
  const out = fold(query).split(' ').map((w) => {
    if (w.length < 4 || count.has(w) || [...count.keys()].some((k) => k.startsWith(w))) return w;
    const max = w.length > 6 ? 2 : 1;
    const near = [...count].map(([k, n]) => ({ k, n, d: editDistance(w, k, max) })).filter((x) => x.d <= max && x.n > 1).sort((a, b) => a.d - b.d || b.n - a.n)[0];
    if (!near) return w;
    changed = true;
    return near.k;
  });
  return changed ? out.join(' ') : null;
}
