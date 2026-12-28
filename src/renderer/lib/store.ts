import { flushSync } from 'react-dom';
import { create } from 'zustand';
import { playable } from '@shared/types';
import type { AlbumRef, ArtistRef, ImportJob, LyricsState, OutputDevice, PlayContext, PlayerSnapshot, Playlist, PlaylistFolder, QueueSnapshot, ScanProgress, Scene, SearchHint, SearchResults, Settings, SocialStatus, Track } from '@shared/types';
import type { TrackRef } from '@shared/api';
import { api, on, type Out } from './api';
import { anchor } from './clock';
import { calm, touch } from '../gfx/motion';

export type Page =
  | { page: 'home' } | { page: 'search' } | { page: 'library'; tab?: 'titles' | 'albums' | 'artists' | 'saved' } | { page: 'likes' } | { page: 'playlist'; id: string } | { page: 'album'; id: string } | { page: 'artist'; id: string }
  | { page: 'settings'; id?: string } | { page: 'stats' } | { page: 'history' } | { page: 'import'; id?: string } | { page: 'rooms'; id?: string } | { page: 'profile'; id?: string } | { page: 'mix'; id: string } | { page: 'explore'; q?: string; site?: 'youtube' | 'music' | 'soundcloud'; for?: Track } | { page: 'duplicates' } | { page: 'visuals'; id?: string };
/** Ce qu'on sait déjà de la page à venir : affiché tout de suite, sans attendre le réseau. */
export interface Hint { art: string | null; title: string; sub: string; round?: boolean }
export interface Toast { id: number; message: string; kind: 'info' | 'error'; action?: { label: string; run: () => void }; out?: boolean }
export interface MenuItem { label: string; icon?: React.ReactNode; hint?: string; run?: () => void; sub?: MenuItem[]; danger?: boolean; checked?: boolean; disabled?: boolean; sep?: boolean }
export type Dialog = { kind: 'youtube'; want?: Track } | { kind: 'playlist'; refs?: TrackRef[]; folderId?: string | null } | { kind: 'editPlaylist'; id: string } | { kind: 'smart'; id?: string } | { kind: 'folder'; id?: string; name?: string; parentId?: string | null } | { kind: 'candidates'; entryId: string; title: string; artist: string; album?: string | null; durationMs?: number | null } | { kind: 'lyrics' } | { kind: 'confirm'; title: string; text: string; action: string; run: () => void } | { kind: 'eq' } | { kind: 'sleep' } | { kind: 'text'; title: string; label: string; value: string; action: string; secret?: boolean; run: (v: string) => void } | { kind: 'taste' } | { kind: 'sources'; track: Track } | { kind: 'theme'; id?: string } | { kind: 'recap'; year: number; month?: number };

export interface State {
  ready: boolean; boot: Out<'app.boot'> | null; settings: Settings; player: PlayerSnapshot; queue: QueueSnapshot; devices: OutputDevice[]; scenes: Scene[]; scan: ScanProgress; social: SocialStatus & { memberId?: string | null };
  playlists: Playlist[]; folders: PlaylistFolder[]; savedAlbums: AlbumRef[]; followed: ArtistRef[]; likeCount: number; libraryRev: number; collectionRev: number;
  query: string; hints: SearchHint[]; results: SearchResults | null; lyrics: LyricsState | null; jobs: Record<string, ImportJob>;
  stack: { p: Page; scroll: number; hint?: Hint | undefined }[]; at: number; toasts: Toast[]; whole: Record<string, boolean>; menu: { x: number; y: number; items: MenuItem[] } | null; dialog: Dialog | null; palette: boolean; fullscreen: boolean; osFullscreen: boolean; lastPanel: 'now' | 'queue' | 'lyrics'; narrow: boolean; overlay: boolean;
  reactions: { id: number; from: string; color: string; sticker: string }[];
}
const idle = { sessionId: '', rev: 0, status: 'idle', item: null, context: null, positionMs: 0, durationMs: 0, seekable: false, rate: 1, volume: 0.6, muted: false, shuffle: false, repeat: 'off', error: null, loop: { a: null, b: null }, sleep: { mode: 'off', endsAt: null }, analysis: true, source: null, hasNext: false, hasPrev: false, liked: false, room: null, official: null, held: false } satisfies PlayerSnapshot;
export const useStore = create<State>(() => ({
  ready: false, boot: null, settings: { language: 'fr' } as Settings, player: idle, queue: { rev: 0, current: null, manual: [], upcoming: [], history: [], canRestore: false, total: 0 }, devices: [], scenes: [], scan: { state: 'idle', root: null, found: 0, processed: 0, added: 0, updated: 0, failed: 0, failures: [] },
  social: { configured: false, reachable: false, me: null, room: null, rttMs: null, driftMs: null, error: null }, playlists: [], folders: [], savedAlbums: [], followed: [], likeCount: 0, libraryRev: 0, collectionRev: 0,
  query: '', hints: [], results: null, lyrics: null, jobs: {}, stack: [{ p: { page: 'home' }, scroll: 0 }], at: 0, toasts: [], whole: {}, menu: null, dialog: null, palette: false, fullscreen: false, osFullscreen: false, lastPanel: 'now', narrow: false, overlay: false, reactions: [],
}));
const set = useStore.setState, get = useStore.getState;

let toastId = 0;
export function toast(message: string, kind: Toast['kind'] = 'info', action?: Toast['action']): void {
  const id = ++toastId;
  set((s) => ({ toasts: [...s.toasts.filter((t) => t.message !== message).slice(-3), { id, message, kind, ...(action ? { action } : {}) }] }));
  const wait = kind === 'error' || action ? 7000 : 4200;
  setTimeout(() => set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, out: true } : t)) })), wait - 260);
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), wait);
}
/** Lance une commande et affiche son erreur éventuelle, sans jamais échouer en silence. */
export function act<T>(p: Promise<T>): Promise<T | undefined> { return p.catch((e: Error) => { toast(e.message, 'error'); return undefined; }); }

export async function loadCollection(): Promise<void> { const c = await api('collection.get'); set((s) => ({ playlists: c.playlists, folders: c.folders, savedAlbums: c.albums, followed: c.artists, likeCount: c.likes, collectionRev: s.collectionRev + 1 })); }
export async function init(full: boolean): Promise<void> {
  const b = await api('app.boot');
  anchor(b.snapshot);
  set({ ready: true, boot: b, settings: b.settings, player: b.snapshot, queue: b.queue, devices: b.devices, scenes: b.scenes, scan: b.scan, social: { ...b.social, memberId: b.memberId } });
  on<PlayerSnapshot>('snapshot', (p) => { if (p.sessionId === get().player.sessionId && p.rev < get().player.rev) return; anchor(p); set({ player: p }); });
  on<QueueSnapshot>('queue', (queue) => set({ queue }));
  on<Settings>('settings', (settings) => set({ settings }));
  on<LyricsState | null>('lyrics', (lyrics) => set({ lyrics }));
  void api('lyrics.get').then((l) => { if (!get().lyrics || get().lyrics?.status === 'loading') set({ lyrics: l }); }).catch(() => {});
  if (!full) return;
  on<OutputDevice[]>('devices', (devices) => set({ devices }));
  on<ScanProgress>('scan', (scan) => set({ scan }));
  on('library', () => set((s) => ({ libraryRev: s.libraryRev + 1 })));
  on('collection', () => { void loadCollection(); });
  on<SearchResults>('search', (r) => { if (r.seq === seq) set({ results: r }); });
  on<ImportJob>('import', (j) => set((s) => ({ jobs: { ...s.jobs, [j.id]: j } })));
  on<{ message: string; kind: 'info' | 'error' }>('toast', (x) => toast(x.message, x.kind));
  on<State['social']>('social', (social) => set({ social }));
  on<{ from: string; color: string; sticker: string }>('reaction', (r) => { const id = ++toastId; set((s) => ({ reactions: [...s.reactions.slice(-20), { ...r, id }] })); setTimeout(() => set((s) => ({ reactions: s.reactions.filter((x) => x.id !== id) })), 2600); });
  on<Page>('navigate', (p) => go(p));
  on<{ fullscreen: boolean }>('window', (w) => set((s) => ({ osFullscreen: w.fullscreen, fullscreen: w.fullscreen ? s.fullscreen : false })));
  await loadCollection();
}

/* ---- Navigation avec mémoire du défilement ---- */
export const scroller = { el: null as HTMLElement | null };
/** Change de page avec continuité : la pochette pressée rejoint sa place dans la page suivante. */
function glide(fn: () => void, morph = false): void {
  const doc = document as Document & { startViewTransition?: (f: () => void) => { finished: Promise<void>; ready: Promise<void> } };
  if (calm() || !doc.startViewTransition || document.hidden) { fn(); return; }
  const el = morph ? document.elementFromPoint(touch.x, touch.y)?.closest('.card, .si, .tile, .arc, .best-card')?.querySelector<HTMLElement>('.art') : null;
  if (el) { document.querySelector<HTMLElement>('.head > .art')?.style.setProperty('view-transition-name', 'none'); el.style.viewTransitionName = 'cover'; }
  const v = doc.startViewTransition(() => { if (el) el.style.viewTransitionName = ''; flushSync(fn); });
  v.ready.catch(() => {}); v.finished.catch(() => {});
}
export function go(p: Page, hint?: Hint): void { if (JSON.stringify(get().stack[get().at]!.p) === JSON.stringify(p)) { set({ fullscreen: false }); return; } glide(() => push(p, hint), !!hint); }
function push(p: Page, hint?: Hint): void {
  set((s) => {
    const cur = s.stack[s.at]!;
    if (JSON.stringify(cur.p) === JSON.stringify(p)) return { fullscreen: false };
    const stack = [...s.stack.slice(0, s.at), { ...cur, scroll: scroller.el?.scrollTop ?? 0 }, { p, scroll: 0, hint }].slice(-50);
    return { stack, at: stack.length - 1, fullscreen: false };
  });
}
export function travel(d: -1 | 1): void { const n = get().at + d; if (n < 0 || n >= get().stack.length) return; glide(() => set((s) => { const at = s.at + d; if (at < 0 || at >= s.stack.length) return {}; const stack = s.stack.map((x, i) => (i === s.at ? { ...x, scroll: scroller.el?.scrollTop ?? 0 } : x)); return { stack, at }; })); }

let seq = 0;
export function runSearch(q: string): void { set({ query: q }); seq++; if (!q.trim()) set({ results: null }); void act(api('search.run', { query: q, seq })); if (get().stack[get().at]!.p.page !== 'search') go({ page: 'search' }); }

/* ---- Actions courantes ---- */
export const saveSettings = (patch: { [K in keyof Settings]?: Settings[K] extends object ? (Settings[K] extends unknown[] ? Settings[K] : Partial<Settings[K]>) : Settings[K] }): void => { void act(api('settings.set', { patch })); };
/** Un titre local est désigné par son identifiant seul. */
export const toRef = (t: Track): TrackRef => (t.provider === 'local' ? t.id : t);
export const cmd = (c: Parameters<typeof api<'player.cmd'>>[1]): void => { void act(api('player.cmd', c)); };
export function playList(tracks: Track[], index: number, context: PlayContext): void {
  const t = tracks[index];
  // Une simple fiche reste lançable : MayouWave cherche alors ce même titre en entier.
  if (t && (t.playability === 'unavailable' || (!playable(t.playability) && t.playability !== 'preview' && !get().settings.fullFirst))) { openExternal(t); return; }
  void act(api('player.play', { refs: tracks.map(toRef), index, context }));
}
export function openExternal(t: Track): void { if (t.externalUrl) void act(api('app.open', { url: t.externalUrl })); else toast('Ce titre n’est pas disponible.', 'error'); }
export function like(tracks: Track[], onoff: boolean): void { void act(api('collection.like', { refs: tracks.map(toRef), on: onoff })).then(() => toast(onoff ? 'Ajouté aux titres likés' : 'Retiré des titres likés', 'info', { label: 'Annuler', run: undo })); }
export function undo(): void { void act(api('collection.undo')).then((l) => toast(l ? `Annulé : ${l}` : 'Rien à annuler')); }
/* Quand la fenêtre est étroite, le panneau passe par-dessus le contenu : il ne s'ouvre alors que sur demande. */
const narrow = window.matchMedia('(max-width: 1240px)');
export const rightTab = (s: State): Settings['rightPanel'] => (s.narrow && !s.overlay ? 'none' : s.settings.rightPanel);
narrow.addEventListener('change', () => set({ narrow: narrow.matches, overlay: false }));
set({ narrow: narrow.matches });
export function panel(p: 'now' | 'queue' | 'lyrics'): void {
  const s = rightTab(get()), close = s === p;
  if (!close) set({ lastPanel: p });
  if (get().narrow) { set({ overlay: !close }); if (!close) saveSettings({ rightPanel: p }); } else saveSettings({ rightPanel: close ? 'none' : p });
}
export function setFullscreen(v: boolean): void { glide(() => set({ fullscreen: v })); void act(api('app.window', { action: v ? 'fullscreen' : 'exitFullscreen' })); }
export const openMenu = (e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation?(): void }, items: MenuItem[]): void => { e.preventDefault(); e.stopPropagation?.(); set({ menu: { x: e.clientX, y: e.clientY, items } }); };
export const setState = set, getState = get;
