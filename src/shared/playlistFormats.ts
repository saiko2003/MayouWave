import type { ImportedTrack } from './types';

export interface ParsedPlaylist { name: string; tracks: ImportedTrack[]; format: string }

const fromExtinf = (s: string): { artist: string; title: string } => {
  const i = s.indexOf(' - ');
  return i > 0 ? { artist: s.slice(0, i).trim(), title: s.slice(i + 3).trim() } : { artist: '', title: s.trim() };
};
const baseName = (p: string): string => p.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '');
const located = (loc: string, info: Partial<ImportedTrack>): ImportedTrack => {
  const isUrl = /^https?:\/\//i.test(loc);
  let path = loc;
  if (/^file:\/\//i.test(loc)) { try { const p = decodeURIComponent(loc.replace(/^file:\/\//i, '')); path = /^\/(?![a-z]:)/i.test(p) ? p : p.replace(/^\//, '').replace(/\//g, '\\'); } catch { /* chemin laissé tel quel */ } }
  const guess = info.title ? {} : fromExtinf(baseName(path));
  return { title: '', artist: '', ...guess, ...info, ...(isUrl ? { url: loc } : { path }) };
};

export function parseM3u(text: string): ImportedTrack[] {
  const out: ImportedTrack[] = [];
  let info: Partial<ImportedTrack> = {};
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    const m = /^#EXTINF:\s*(-?\d+)[^,]*,(.*)$/i.exec(l);
    if (m) { info = { ...fromExtinf(m[2]!), durationMs: Number(m[1]) > 0 ? Number(m[1]) * 1000 : null }; continue; }
    if (/^#EXTALB:/i.test(l)) { info.album = l.slice(8).trim(); continue; }
    if (l.startsWith('#')) continue;
    out.push(located(l, info));
    info = {};
  }
  return out;
}

export function parsePls(text: string): ImportedTrack[] {
  const map = new Map<number, { f?: string; t?: string; l?: number }>();
  for (const m of text.matchAll(/^(File|Title|Length)(\d+)=(.*)$/gim)) {
    const e = map.get(Number(m[2])) ?? {};
    const k = m[1]!.toLowerCase(), v = m[3]!.trim();
    if (k === 'file') e.f = v; else if (k === 'title') e.t = v; else e.l = Number(v);
    map.set(Number(m[2]), e);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).filter(([, e]) => e.f)
    .map(([, e]) => located(e.f!, { ...(e.t ? fromExtinf(e.t) : {}), durationMs: e.l && e.l > 0 ? e.l * 1000 : null }));
}

export function parseCsvRows(text: string): string[][] {
  text = text.replace(/^\uFEFF/, '');
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const sep = [',', ';', '\t'].map((s) => [s, firstLine.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const COLS: [keyof ImportedTrack | 'durationSec' | 'durationText', RegExp][] = [
  ['title', /^(track ?name|title|titre|name|nom|song|chanson|morceau)$/i],
  ['artist', /^(artist ?name(\(s\)|s)?|artists?|artiste\(?s?\)?|performer|creator)$/i],
  ['album', /^(album ?name|album|release)$/i],
  ['isrc', /^isrc$/i],
  ['durationMs', /^(track )?duration ?\(?_?ms\)?$/i],
  ['durationSec', /^(duration ?\(?s(ec(onds)?)?\)?|length)$/i],
  ['durationText', /^(duration|dur[ée]e|time)$/i],
  ['url', /^(track ?ur[il]|spotify ?ur[il]|spotify ?id|url|uri|link|lien|permalink)$/i],
];
const clock = (s: string): number | null => (/^\d+(:\d+)+$/.test(s) ? s.split(':').reduce((a, b) => a * 60 + Number(b), 0) * 1000 : Number(s) > 0 ? (Number(s) > 10000 ? Number(s) : Number(s) * 1000) : null);

export function parseCsv(text: string): ImportedTrack[] {
  const rows = parseCsvRows(text);
  const head = rows[0]?.map((h) => h.trim());
  if (!head) return [];
  const col = new Map<string, number>();
  for (const [k, re] of COLS) { const i = head.findIndex((h) => re.test(h)); if (i >= 0) col.set(k, i); }
  if (!col.has('title')) throw new Error('Colonne « title » (ou « Track Name ») introuvable dans le CSV.');
  const get = (r: string[], k: string) => (col.has(k) ? (r[col.get(k)!] ?? '').trim() : '');
  return rows.slice(1).map((r) => ({
    title: get(r, 'title'), artist: get(r, 'artist'), album: get(r, 'album') || null, isrc: get(r, 'isrc') || null, url: get(r, 'url') || null,
    durationMs: Number(get(r, 'durationMs')) || clock(get(r, 'durationSec')) || clock(get(r, 'durationText')),
  })).filter((t) => t.title);
}

/** JSON MayouWave documenté, ou export Spotify « YourLibrary / Playlist1.json ». */
export function parseJson(text: string): ParsedPlaylist[] {
  const d = JSON.parse(text) as Record<string, unknown>;
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const conv = (x: Record<string, unknown>): ImportedTrack | null => {
    const t = (x['track'] && typeof x['track'] === 'object' ? x['track'] : x) as Record<string, unknown>;
    const title = str(t['title']) || str(t['trackName']) || str(t['track']) || str(t['name']);
    if (!title) return null;
    return { title, artist: str(t['artist']) || str(t['artistName']), album: str(t['album']) || str(t['albumName']) || null, isrc: str(t['isrc']) || null, url: str(t['url']) || str(t['trackUri']) || str(t['uri']) || null, durationMs: Number(t['durationMs']) || null };
  };
  const list = (v: unknown): ImportedTrack[] => (Array.isArray(v) ? v.flatMap((x) => (x && typeof x === 'object' ? (conv(x as Record<string, unknown>) ?? []) : [])) : []);
  if (Array.isArray(d)) return [{ name: 'Import JSON', tracks: list(d), format: 'json' }];
  if (Array.isArray(d['playlists'])) return (d['playlists'] as Record<string, unknown>[]).map((p) => ({ name: str(p['name']) || 'Playlist', tracks: list(p['items'] ?? p['tracks']), format: 'json-export' }));
  if (Array.isArray(d['tracks'])) return [{ name: str(d['name']) || 'Titres importés', tracks: list(d['tracks']), format: 'json' }];
  throw new Error('Structure JSON non reconnue. Voir docs/formats.md.');
}

export function parsePlaylistFile(name: string, text: string): ParsedPlaylist[] {
  const ext = name.toLowerCase().split('.').pop();
  const title = baseName(name);
  if (ext === 'm3u' || ext === 'm3u8') return [{ name: title, tracks: parseM3u(text), format: ext }];
  if (ext === 'pls') return [{ name: title, tracks: parsePls(text), format: 'pls' }];
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') return [{ name: title, tracks: parseCsv(text), format: 'csv' }];
  if (ext === 'json') return parseJson(text);
  throw new Error('Format non pris en charge. Utilise M3U, M3U8, PLS, CSV ou JSON.');
}

export function toM3u(name: string, items: ImportedTrack[]): string {
  return ['#EXTM3U', `#PLAYLIST:${name}`, ...items.flatMap((t) => [`#EXTINF:${Math.round((t.durationMs ?? -1000) / 1000)},${t.artist ? `${t.artist} - ` : ''}${t.title}`, t.path ?? t.url ?? `# introuvable`])].join('\r\n') + '\r\n';
}
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return '\uFEFF' + rows.map((r) => r.map((c) => {
    let s = String(c ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n') + '\r\n';
}
