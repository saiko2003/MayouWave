import type { LyricLine, Lyrics, LyricSyllable } from './types';

const stamp = (m: string, s: string, f?: string): number => {
  const frac = f ? Number(f.padEnd(3, '0').slice(0, 3)) : 0;
  return Number(m) * 60000 + Number(s) * 1000 + frac;
};
const TIME = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const WORD = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

function closeEnds(lines: LyricLine[]): LyricLine[] {
  lines.sort((a, b) => a.start - b.start);
  lines.forEach((l, i) => {
    const next = lines[i + 1]?.start ?? l.start + 6000;
    if (!l.end || l.end < l.start) l.end = next;
    l.words?.forEach((w, k) => {
      if (!w.end || w.end < w.start) w.end = l.words![k + 1]?.start ?? Math.min(l.end, w.start + 1500);
    });
  });
  return lines;
}

/** LRC simple et LRC enrichi (horodatage au mot <mm:ss.xx>). */
export function parseLrc(text: string): LyricLine[] {
  const out: LyricLine[] = [];
  const offset = Number(/\[offset:\s*([+-]?\d+)\s*\]/i.exec(text)?.[1] ?? 0);
  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const times = [...rawLine.matchAll(TIME)];
    if (!times.length) continue;
    let body = rawLine.replace(TIME, '').trim();
    let agent: LyricLine['agent'];
    const who = /^(v1|v2|bg)\s*:\s*/i.exec(body);
    if (who) { agent = who[1]!.toLowerCase() as LyricLine['agent']; body = body.slice(who[0].length); }
    const marks = [...body.matchAll(WORD)];
    for (const t of times) {
      const start = Math.max(0, stamp(t[1]!, t[2]!, t[3]) - offset);
      const line: LyricLine = { start, end: 0, text: body.replace(WORD, '').replace(/\s+/g, ' ').trim() };
      if (agent) line.agent = agent;
      if (marks.length) {
        const words: LyricSyllable[] = [];
        marks.forEach((m, i) => {
          const from = m.index + m[0].length;
          const chunk = body.slice(from, marks[i + 1]?.index ?? body.length);
          const at = Math.max(0, stamp(m[1]!, m[2]!, m[3]) - offset);
          if (chunk.trim()) words.push({ text: chunk, start: at, end: 0 });
          else if (words.length) words[words.length - 1]!.end = at;
          if (i > 0 && words.length > 1 && chunk.trim()) words[words.length - 2]!.end ||= at;
        });
        if (words.length) line.words = words;
      }
      out.push(line);
    }
  }
  return closeEnds(out);
}

export function parseSrt(text: string): LyricLine[] {
  const out: LyricLine[] = [];
  const re = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})[^\n]*\n([\s\S]*?)(?=\r?\n\s*\r?\n|$)/g;
  for (const m of text.replace(/\r\n/g, '\n').matchAll(re)) {
    const at = (o: number) => Number(m[o]) * 3600000 + stamp(m[o + 1]!, m[o + 2]!, m[o + 3]);
    out.push({ start: at(1), end: at(5), text: m[9]!.replace(/<[^>]+>/g, '').replace(/\n/g, ' ').trim() });
  }
  return closeEnds(out);
}

const xmlText = (s: string): string =>
  s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
function ttmlTime(v: string | undefined): number {
  if (!v) return 0;
  if (v.endsWith('ms')) return Math.round(parseFloat(v));
  if (/^[\d.]+s$/.test(v)) return Math.round(parseFloat(v) * 1000);
  const p = v.split(':').map(Number);
  return Math.round(p.reduce((a, b) => a * 60 + b, 0) * 1000);
}
const attr = (tag: string, name: string): string | undefined => new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1];

/** TTML : lignes <p>, mots <span>, interprètes ttm:agent (duos). */
export function parseTtml(text: string): LyricLine[] {
  const out: LyricLine[] = [];
  const agents: string[] = [];
  for (const m of text.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const a = attr(m[1]!, 'agent');
    if (a && !agents.includes(a)) agents.push(a);
    const words: LyricSyllable[] = [];
    let last = 0;
    const inner = m[2]!;
    for (const s of inner.matchAll(/<span\b([^>]*\bbegin=[^>]*)>([^<]*)<\/span>/g)) {
      if (words.length && /\s/.test(xmlText(inner.slice(last, s.index)))) words[words.length - 1]!.text += ' ';
      words.push({ text: xmlText(s[2]!), start: ttmlTime(attr(s[1]!, 'begin')), end: ttmlTime(attr(s[1]!, 'end')) });
      last = s.index + s[0].length;
    }
    const line: LyricLine = {
      start: ttmlTime(attr(m[1]!, 'begin')) || words[0]?.start || 0,
      end: ttmlTime(attr(m[1]!, 'end')),
      text: (words.length ? words.map((w) => w.text).join('') : xmlText(inner)).replace(/\s+/g, ' ').trim(),
    };
    if (words.length) line.words = words;
    if (a && (agents.indexOf(a) === 1 || a === 'v2')) line.agent = 'v2';
    if (line.text) out.push(line);
  }
  return closeEnds(out);
}

interface LyricsFileDoc { metadata?: { instrumental?: boolean }; lines?: { text?: string; start_ms?: number; end_ms?: number; words?: { text?: string; start_ms?: number; end_ms?: number }[] }[] }
/** Document « lyricsfile » de LRCLIB, déjà désérialisé depuis le YAML. */
export function parseLyricsFile(doc: LyricsFileDoc): LyricLine[] {
  const out: LyricLine[] = [];
  for (const l of doc.lines ?? []) {
    if (l.start_ms == null) continue;
    const line: LyricLine = { start: l.start_ms, end: l.end_ms ?? 0, text: (l.text ?? '').trim() };
    if (l.words?.length) {
      const ws = l.words.filter((w) => w.text != null && w.start_ms != null);
      const spaced = ws.some((w) => /\s/.test(w.text!));
      line.words = ws.map((w, i) => ({ text: spaced || i === ws.length - 1 ? w.text! : `${w.text!} `, start: w.start_ms!, end: w.end_ms ?? 0 }));
    }
    out.push(line);
  }
  return closeEnds(out);
}

export function parseAny(text: string, hint?: string): { kind: Lyrics['kind']; lines: LyricLine[] } {
  const ext = hint?.toLowerCase().split('.').pop();
  let lines: LyricLine[] = [];
  if (ext === 'ttml' || /<tt[\s>]/.test(text)) lines = parseTtml(text);
  else if (ext === 'srt' || /\d\d:\d\d:\d\d[,.]\d+\s*-->/.test(text)) lines = parseSrt(text);
  else if (/\[\d{1,3}:\d{1,2}/.test(text)) lines = parseLrc(text);
  if (lines.length) return { kind: lines.some((l) => l.words?.length) ? 'word' : 'line', lines };
  const plain = text.split(/\r?\n/).filter((l) => !/^\[[a-z]+:.*\]$/i.test(l.trim())).map((l) => ({ start: 0, end: 0, text: l.trim() }));
  while (plain.length && !plain[plain.length - 1]!.text) plain.pop();
  return { kind: 'plain', lines: plain };
}

const lrcTime = (ms: number): string => {
  const cs = Math.round(Math.max(0, ms) / 10);
  return `${String(Math.floor(cs / 6000)).padStart(2, '0')}:${String(Math.floor((cs % 6000) / 100)).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
export function toLrc(lines: LyricLine[], meta: { title?: string; artist?: string; album?: string | null } = {}, offsetMs = 0): string {
  const head = [meta.title && `[ti:${meta.title}]`, meta.artist && `[ar:${meta.artist}]`, meta.album && `[al:${meta.album}]`, '[re:MayouWave]'].filter(Boolean);
  const body = lines.map((l) => {
    const who = l.agent ? `${l.agent}: ` : '';
    const txt = l.words?.length
      ? l.words.map((w) => `<${lrcTime(w.start + offsetMs)}>${w.text}`).join('') + `<${lrcTime(l.words[l.words.length - 1]!.end + offsetMs)}>`
      : l.text;
    return `[${lrcTime(l.start + offsetMs)}]${who}${txt}`;
  });
  return [...head, ...body].join('\n') + '\n';
}

/** Index de la ligne active (-1 avant la première). */
export function activeLine(lines: LyricLine[], ms: number): number {
  let lo = 0, hi = lines.length - 1, at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid]!.start <= ms) { at = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return at;
}
