import type { QueueItem, RepeatMode, Track } from './types';

export interface QueueState {
  current: QueueItem | null;
  /** Ajouts manuels, joués avant la suite automatique. */
  manual: QueueItem[];
  /** Suite issue du contexte (album, playlist, recherche...). */
  upcoming: QueueItem[];
  /** Pistes réellement passées, la plus récente à la fin. */
  history: QueueItem[];
  /** Ordre d'origine du contexte, pour désactiver l'aléatoire et répéter tout. */
  base: QueueItem[];
  shuffle: boolean;
  repeat: RepeatMode;
}

let counter = 0;
export const newUid = (): string => `${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
export const makeItem = (track: Track, origin: QueueItem['origin']): QueueItem => ({ uid: newUid(), track, origin });
export const emptyQueue = (): QueueState => ({ current: null, manual: [], upcoming: [], history: [], base: [], shuffle: false, repeat: 'off' });

export function shuffled<T>(list: readonly T[], rnd: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const HISTORY_MAX = 200;
const remember = (q: QueueState): QueueItem[] => (q.current ? [...q.history, q.current].slice(-HISTORY_MAX) : q.history);

/** Démarre un nouveau contexte. Les ajouts manuels sont conservés, comme dans Spotify. */
export function startContext(q: QueueState, tracks: Track[], startIndex: number, rnd?: () => number): QueueState {
  const base = tracks.map((t) => makeItem(t, 'context'));
  const start = base[startIndex] ?? base[0] ?? null;
  if (!start) return q;
  const rest = q.shuffle ? shuffled(base.filter((i) => i !== start), rnd) : base.slice(base.indexOf(start) + 1);
  return { ...q, history: remember(q), current: start, upcoming: rest, base };
}

export function peekNext(q: QueueState, natural: boolean): QueueItem | null {
  if (natural && q.repeat === 'one' && q.current) return q.current;
  if (q.manual[0]) return q.manual[0];
  if (q.upcoming[0]) return q.upcoming[0];
  if (q.repeat === 'all' && q.base.length) return (q.shuffle ? q.base.find((b) => b.uid !== q.current?.uid) : q.base[0]) ?? q.base[0]!;
  return null;
}

/** Avance d'un titre. `expected` garantit que le titre préchargé est bien celui qui joue. */
export function advance(q: QueueState, natural: boolean, expected?: string, rnd?: () => number): QueueState | null {
  if (natural && q.repeat === 'one' && q.current) return q;
  const history = remember(q);
  if (q.manual.length) return { ...q, history, current: q.manual[0]!, manual: q.manual.slice(1) };
  if (q.upcoming.length) return { ...q, history, current: q.upcoming[0]!, upcoming: q.upcoming.slice(1) };
  if (q.repeat === 'all' && q.base.length) {
    let order = q.shuffle ? shuffled(q.base, rnd) : q.base;
    const first = expected ? order.find((i) => i.uid === expected) : order.length > 1 && order[0]!.uid === q.current?.uid ? order[1] : order[0];
    if (first && order[0] !== first) order = [first, ...order.filter((i) => i !== first)];
    return { ...q, history, current: order[0]!, upcoming: order.slice(1) };
  }
  return null;
}

/** Revient sur l'historique réel. Le titre courant repasse en tête de la suite. */
export function goBack(q: QueueState): QueueState | null {
  const prev = q.history.at(-1);
  if (!prev) return null;
  const upcoming = q.current ? [q.current, ...q.upcoming] : q.upcoming;
  return { ...q, history: q.history.slice(0, -1), current: prev, upcoming };
}

export function setShuffle(q: QueueState, on: boolean, rnd?: () => number): QueueState {
  if (on === q.shuffle) return q;
  if (on) {
    // Tout le contexte participe, sauf ce qui a déjà été entendu.
    const heard = new Set([...q.history.map((i) => i.uid), q.current?.uid]);
    const inBase = new Set(q.base.map((b) => b.uid));
    const pool = q.base.length ? [...q.base.filter((b) => !heard.has(b.uid)), ...q.upcoming.filter((u) => !inBase.has(u.uid))] : q.upcoming;
    return { ...q, shuffle: true, upcoming: shuffled(pool, rnd) };
  }
  const at = q.base.findIndex((b) => b.uid === q.current?.uid);
  if (at < 0) return { ...q, shuffle: false };
  return { ...q, shuffle: false, upcoming: q.base.slice(at + 1) };
}

/** `index` est relatif à la section visée. */
export function insert(q: QueueState, tracks: Track[], where: 'next' | 'end', index?: number): QueueState {
  const items = tracks.map((t) => makeItem(t, 'manual'));
  const manual = [...q.manual];
  manual.splice(index ?? (where === 'next' ? 0 : manual.length), 0, ...items);
  return { ...q, manual };
}

export function removeItems(q: QueueState, uids: string[]): QueueState {
  const s = new Set(uids);
  const keep = (i: QueueItem) => !s.has(i.uid);
  return { ...q, manual: q.manual.filter(keep), upcoming: q.upcoming.filter(keep), base: q.base.filter((i) => keep(i) || i.uid === q.current?.uid) };
}

export function moveItem(q: QueueState, uid: string, section: 'manual' | 'upcoming', index: number): QueueState {
  const all = [...q.manual, ...q.upcoming];
  const item = all.find((i) => i.uid === uid);
  if (!item) return q;
  const from = q.manual.includes(item) ? 'manual' : 'upcoming';
  const fromIndex = q[from].indexOf(item);
  const next = { manual: q.manual.filter((i) => i !== item), upcoming: q.upcoming.filter((i) => i !== item) };
  const at = from === section && fromIndex < index ? index - 1 : index;
  const moved = section === 'manual' ? { ...item, origin: 'manual' as const } : item;
  next[section].splice(Math.max(0, Math.min(at, next[section].length)), 0, moved);
  return { ...q, ...next };
}
