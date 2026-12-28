import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Ban, CircleAlert, Clock, Copy, Disc3, Ellipsis, ExternalLink, FolderOpen, Heart, Layers, ListEnd, ListPlus, Pause, Play, Plus, Radio, Share2, ThumbsDown, Trash2, User, Smile, Search, SearchX } from 'lucide-react';
import { playable, type PlayContext, type Track } from '@shared/types';
import { formatTime } from '@shared/text';
import { act, cmd, getState, go, like, openExternal, openMenu, playList, scroller, setState, toast, toRef, undo, useStore, type MenuItem } from '../lib/store';
import { api } from '../lib/api';
import { t, useT } from '../lib/i18n';
import { LINUX } from '../lib/platform';
import { burst, flyTo } from '../gfx/motion';
import { Art, Badge, Bars, IconBtn, SOURCE, Spinner } from './ui';

/** Titres en cours de déplacement (glisser-déposer interne). */
export const dragging: { tracks: Track[]; entries?: string[]; from?: string; uid?: string } = { tracks: [] };
export function startDrag(e: React.DragEvent, tracks: Track[], extra: { entries?: string[]; from?: string; uid?: string } = {}): void {
  dragging.tracks = tracks; delete dragging.entries; delete dragging.from; delete dragging.uid;
  Object.assign(dragging, extra);
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('application/x-mayou', '1');
  const g = document.createElement('div');
  g.className = 'ghost'; g.textContent = tracks.length === 1 ? `${tracks[0]!.title} — ${tracks[0]!.artist}` : `${tracks.length} titres`;
  document.body.append(g); e.dataTransfer.setDragImage(g, 12, 12); setTimeout(() => g.remove());
}
export const isInternal = (e: React.DragEvent): boolean => e.dataTransfer.types.includes('application/x-mayou');

export async function shareLink(kind: 'track' | 'album' | 'playlist' | 'profile' | 'room', id: string): Promise<void> { const l = await act(api('share.link', { kind, id })); if (l) { await navigator.clipboard.writeText(l); toast('Lien copié'); } }
export const albumKey = (t: Track): string | null => (t.albumId ?? (t.provider === 'local' && t.album ? `local:${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify([t.album, t.albumArtist ?? t.artist])))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}` : null));
export const artistKey = (t: Track, name = t.artist): string | null => (t.provider === 'local' ? `local:${name}` : t.artistId ? `${t.provider}:${t.artistId}` : null);
export const addToPlaylistMenu = (tracks: Track[]): MenuItem[] => [
  { label: 'Nouvelle playlist', icon: <Plus size={16} />, run: () => setState({ dialog: { kind: 'playlist', refs: tracks.map(toRef) } }) }, { label: '', sep: true },
  ...getState().playlists.filter((p) => p.kind === 'manual').slice(0, 40).map((p): MenuItem => ({ label: p.name, run: () => void act(api('playlist.add', { id: p.id, refs: tracks.map(toRef) })).then(() => { flyTo(tracks[0]?.artwork ?? null, `.si[data-id="${p.id}"] .art`); toast(t('Ajouté à {name}', { name: p.name }), 'info', { label: 'Annuler', run: undo }); }) })),
];
/** Ouvre le site officiel sur ce titre : la page choisie lui est reliée pour toujours. */
export const chooseOnSite = (x: Track): void => go({ page: 'explore', q: `${x.artist} ${x.title}`, for: x });
/** Sans clé, on propose d'abord la recherche intégrée. Le site ne s'ouvre que si on le demande. */
export const findFull = (x: Track): void => { void act(api('sources.status')).then((s) => (s?.youtube.key ? chooseOnSite(x) : setState({ dialog: { kind: 'youtube', want: x } }))); };
export function trackMenu(tracks: Track[], extra: MenuItem[] = []): MenuItem[] {
  const t = tracks[0]!, single = tracks.length === 1, refs = () => tracks.map(toRef), liked = tracks.every((x) => x.liked), can = tracks.some((x) => x.playability !== 'unavailable');
  const ak = single ? albumKey(t) : null, rk = single ? artistKey(t) : null, room = getState().social.room;
  return [
    { label: 'Lire ensuite', icon: <ListPlus size={16} />, disabled: !can, run: () => void act(api('queue.add', { refs: refs(), where: 'next' })).then(() => { flyTo(t.artwork, '.to-queue'); toast('Sera lu ensuite'); }) },
    { label: 'Ajouter à la file', icon: <ListEnd size={16} />, disabled: !can, run: () => void act(api('queue.add', { refs: refs(), where: 'end' })).then(() => { flyTo(t.artwork, '.to-queue'); toast('Ajouté à la file'); }) },
    { label: 'Ajouter à une playlist', icon: <Plus size={16} />, sub: addToPlaylistMenu(tracks) },
    { label: liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés', icon: <Heart size={16} />, run: () => like(tracks, !liked) },
    ...(room ? [{ label: 'Suggérer au salon', icon: <Smile size={16} />, run: () => { for (const r of refs().slice(0, 20)) void act(api('room.cmd', { type: 'suggest', ref: r })); } }] : []),
    { label: '', sep: true },
    ...(single ? [
      { label: 'Lancer la radio du titre', icon: <Radio size={16} />, disabled: !!t.live || !can, run: () => void act(api('radio.start', { ref: toRef(t) })) },
      ...(rk ? [{ label: 'Voir l’artiste', icon: <User size={16} />, run: () => go({ page: 'artist', id: rk }) }] : []), ...(ak ? [{ label: 'Voir l’album', icon: <Disc3 size={16} />, run: () => go({ page: 'album', id: ak }) }] : []),
      ...(t.playability === 'preview' || t.playability === 'external' || t.playability === 'login' ? [{ label: 'Trouver en entier…', icon: <Search size={16} />, run: () => findFull(t) }] : []),
      { label: 'Partager', icon: <Share2 size={16} />, sub: [{ label: 'Copier le lien', icon: <Copy size={16} />, run: () => void shareLink('track', t.id) }, { label: 'Copier titre et artiste', icon: <Copy size={16} />, run: () => { void navigator.clipboard.writeText(`${t.title} — ${t.artist}`); toast('Copié'); } }] },
      ...(t.provider !== 'local' && t.provider !== 'radio' && t.provider !== 'url' ? [{ label: 'Choisir la source…', icon: <Layers size={16} />, run: () => setState({ dialog: { kind: 'sources', track: t } }) }] : []),
      ...(t.externalUrl ? [{ label: `Ouvrir dans ${SOURCE[t.provider]}`, icon: <ExternalLink size={16} />, run: () => openExternal(t) }] : []),
      ...(t.provider === 'local' ? [t.missing ? { label: 'Retrouver le fichier…', icon: <FolderOpen size={16} />, run: () => void act(api('library.relocate', { id: t.id })) } : { label: LINUX ? 'Afficher dans le dossier' : 'Afficher dans l’Explorateur', icon: <FolderOpen size={16} />, run: () => void act(api('library.reveal', { id: t.id })) }] : []),
      { label: '', sep: true },
      { label: 'Moins comme ça', icon: <ThumbsDown size={16} />, run: () => void act(api('feedback.add', { kind: 'less', ref: toRef(t) })).then(() => toast('Compris. Tu en verras moins.')) },
      { label: 'Exclure de mes recommandations', icon: <Ban size={16} />, sub: [{ label: 'Ce titre', run: () => void act(api('feedback.add', { kind: 'exclude-track', ref: toRef(t) })).then(() => toast('Titre exclu')) }, { label: 'Cet artiste', run: () => void act(api('feedback.add', { kind: 'exclude-artist', ref: toRef(t) })).then(() => toast('Artiste exclu')) }] },
    ] : []),
    ...(extra.length ? [{ label: '', sep: true }, ...extra] : []),
  ];
}
export const removeFromLibraryItem = (tracks: Track[]): MenuItem => ({ label: 'Retirer de la bibliothèque', icon: <Trash2 size={16} />, run: () => void act(api('library.remove', { ids: tracks.map((t) => t.id) })).then(() => toast('Retiré. Les fichiers restent sur le disque.', 'info', { label: 'Annuler', run: undo })) });

export type Column = 'album' | 'added' | 'plays' | 'source';
export interface TableProps {
  count: number; get: (i: number) => Track | undefined; keyOf?: (i: number) => string; onRange?: (a: number, b: number) => void; columns?: Column[]; numbers?: boolean | ((t: Track, i: number) => ReactNode); art?: boolean;
  onPlay: (i: number) => void; context?: PlayContext; menu?: (idx: number[], tracks: Track[]) => MenuItem[]; onRemove?: (idx: number[]) => void; onMove?: (idx: number[], to: number) => void; dragExtra?: (idx: number[]) => { entries?: string[]; from?: string }; onDropTracks?: (tracks: Track[], to: number) => void;
  sort?: { key: string; desc: boolean } | undefined; onSort?: (key: string) => void; placeholder?: (i: number) => ReactNode; label: string; after?: (t: Track) => ReactNode; startAt?: number;
}
const ROW = 56, HEAD = 36;
/** Liste dense virtualisée : seules les lignes visibles existent dans le document. */
export function TrackTable(p: TableProps) {
  const t = useT(), box = useRef<HTMLDivElement>(null), [range, setRange] = useState<[number, number]>([0, 30]), [sel, setSel] = useState<Set<number>>(new Set()), [drop, setDrop] = useState<number | null>(null);
  const cursor = useRef(-1), cur = useStore((s) => s.player.item?.track.id), ctx = useStore((s) => s.player.context), status = useStore((s) => s.player.status), rowH = ROW * useStore((s) => s.settings.textScale), pRef = useRef(p);
  pRef.current = p;
  const cols = p.columns ?? ['album'];
  const measure = useCallback(() => {
    const el = box.current, sc = scroller.el;
    if (!el || !sc) return;
    const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + HEAD, a = Math.max(0, Math.floor(-top / rowH) - 8), b = Math.min(pRef.current.count, Math.ceil((sc.clientHeight - top) / rowH) + 8);
    setRange((r) => (r[0] === a && r[1] === b ? r : [a, Math.max(a, b)]));
  }, [rowH]);
  useEffect(() => { const sc = scroller.el; measure(); if (!sc) return; const ro = new ResizeObserver(measure); ro.observe(sc); sc.addEventListener('scroll', measure, { passive: true }); return () => { ro.disconnect(); sc.removeEventListener('scroll', measure); }; }, [measure, p.count]);
  useEffect(() => { p.onRange?.(range[0], range[1]); }, [range[0], range[1], p.onRange]);
  useEffect(() => { setSel(new Set()); }, [p.count]);
  const indexes = (i: number): number[] => (sel.has(i) ? [...sel].sort((a, b) => a - b) : [i]);
  const list = (idx: number[]): Track[] => idx.flatMap((i) => p.get(i) ?? []);
  const click = (e: React.MouseEvent, i: number) => {
    if (e.shiftKey && cursor.current >= 0) { const [a, b] = [Math.min(cursor.current, i), Math.max(cursor.current, i)]; setSel(new Set([...(e.ctrlKey ? sel : []), ...Array.from({ length: b - a + 1 }, (_, k) => a + k)])); return; }
    cursor.current = i;
    if (e.ctrlKey) setSel((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; }); else setSel(new Set([i]));
  };
  const focusRow = (i: number) => { const sc = scroller.el, el = box.current; if (!sc || !el) return; const y = el.offsetTop + HEAD + i * rowH; if (y < sc.scrollTop + 110) sc.scrollTop = y - 110; else if (y + rowH > sc.scrollTop + sc.clientHeight) sc.scrollTop = y + rowH - sc.clientHeight; const row = () => box.current?.querySelector<HTMLElement>(`[data-i="${i}"]`), now = row(); if (now) now.focus({ preventScroll: true }); else requestAnimationFrame(() => requestAnimationFrame(() => row()?.focus({ preventScroll: true }))); };
  const key = (e: React.KeyboardEvent) => {
    const i = Number((e.target as HTMLElement).closest<HTMLElement>('[data-i]')?.dataset['i'] ?? -1);
    if (i < 0) return;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey) { e.preventDefault(); const n = Math.max(0, Math.min(p.count - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); if (e.shiftKey) setSel((s) => new Set([...s, i, n])); else setSel(new Set([n])); cursor.current = n; focusRow(n); } else if (e.key === 'Enter' && e.target === e.currentTarget.querySelector(`[data-i="${i}"]`)) { e.preventDefault(); p.onPlay(i); } else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel(new Set(Array.from({ length: p.count }, (_, k) => k))); } else if (e.key === 'Delete' && p.onRemove) { e.preventDefault(); p.onRemove(indexes(i)); setSel(new Set()); } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { const r = (e.target as HTMLElement).getBoundingClientRect(), ts = list(indexes(i)); if (ts.length) openMenu({ clientX: r.left + 120, clientY: r.top + 20, preventDefault: () => e.preventDefault() }, trackMenu(ts, p.menu?.(indexes(i), ts))); }
  };
  const over = (e: React.DragEvent) => { if (!isInternal(e) || !(p.onMove || p.onDropTracks)) return; e.preventDefault(); e.stopPropagation(); const y = e.clientY - box.current!.getBoundingClientRect().top - HEAD; setDrop(Math.max(0, Math.min(p.count, Math.round(y / rowH)))); const sc = scroller.el!; const r = sc.getBoundingClientRect(); if (e.clientY < r.top + 50) sc.scrollTop -= 14; else if (e.clientY > r.bottom - 50) sc.scrollTop += 14; };
  const template = `44px minmax(180px,5fr) ${cols.map((c) => (c === 'album' ? 'minmax(100px,3fr)' : 'minmax(90px,1.4fr)')).join(' ')} 116px`;
  const head = (k: string | undefined, children: ReactNode, className = '') => (k && p.onSort ? <button type="button" className={`th ${className}`} onClick={() => p.onSort!(k)}>{children}{p.sort?.key === k && (p.sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} />)}</button> : <span className={`th ${className}`}>{children}</span>);
  const rows = [];
  for (let i = range[0], end = Math.min(range[1], p.count); i < end; i++) {
    const x = p.get(i), on = !!x && x.id === cur && (!p.context || !ctx || ctx.id === p.context.id || ctx.kind === 'queue' || true);
    rows.push(
      <div key={p.keyOf?.(i) ?? i} role="row" data-i={i} tabIndex={i === Math.max(cursor.current, range[0]) ? 0 : -1} aria-selected={sel.has(i)} aria-rowindex={i + 1} draggable={!!x} className={`tr ${sel.has(i) ? 'sel' : ''} ${on ? 'cur' : ''} ${x && (x.missing || x.playability === 'unavailable') ? 'off' : ''}`} style={{ gridTemplateColumns: template, transform: `translateY(${i * rowH}px)`, height: rowH }}
        onClick={(e) => click(e, i)} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button')) p.onPlay(i); }} onContextMenu={(e) => { const ids = indexes(i), ts = list(ids); if (!sel.has(i)) setSel(new Set([i])); if (ts.length) openMenu(e, trackMenu(ts, p.menu?.(ids, ts))); else e.preventDefault(); }}
        onDragStart={(e) => { const ids = indexes(i); startDrag(e, list(ids), p.dragExtra?.(ids)); (e.currentTarget as HTMLElement).dataset['dragIdx'] = ids.join(','); moving.current = ids; }}>
        {x ? <>
          <span className="num">{on ? <i className="n">{status === 'loading' || status === 'buffering' ? <Spinner size={15} /> : <Bars paused={status !== 'playing'} />}</i> : <i className="n">{typeof p.numbers === 'function' ? p.numbers(x, i) : (p.startAt ?? 1) + i}</i>}
            <button type="button" className="go" tabIndex={-1} aria-label={on && status === 'playing' ? t('Pause') : `${t('Lire')} ${x.title}`} onClick={(e) => { e.stopPropagation(); if (on) cmd({ type: 'toggle' }); else p.onPlay(i); }}>{x.playability === 'unavailable' ? <ExternalLink size={15} /> : on && status === 'playing' ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</button></span>
          <span className="main">{p.art !== false && <Art url={x.artwork} title={x.title} size={40} />}<span className="txt"><b>{x.title}</b><small>{x.explicit && <em className="ex" title={t('Explicite')}>E</em>}<Badge p={x.playability} />{x.missing && <span className="badge unavailable">{t('Fichier introuvable')}</span>}<ArtistLinks t={x} /></small></span></span>
          {cols.map((c) => <span key={c} className={`cell ${c}`}>{c === 'album' ? (x.album && albumKey(x) ? <a role="link" tabIndex={-1} onClick={(e) => { e.stopPropagation(); go({ page: 'album', id: albumKey(x)! }); }}>{x.album}</a> : (x.album ?? '')) : c === 'added' ? when(x.addedAt, t) : c === 'source' ? t(SOURCE[x.provider]) : ''}</span>)}
          <span className="end">{p.after?.(x)}<button type="button" tabIndex={-1} className={`ib sm heart ${x.liked ? 'on' : ''}`} aria-label={t(x.liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés')} onClick={(e) => { e.stopPropagation(); if (!x.liked) burst(e.currentTarget, undefined, 12); like([x], !x.liked); }}><Heart size={16} fill={x.liked ? 'currentColor' : 'none'} /></button><span className="dur">{x.live ? t('Direct') : x.durationMs ? formatTime(x.durationMs) : '–:––'}</span><button type="button" tabIndex={-1} className="ib sm more" aria-label={t('Plus d’options')} onClick={(e) => { e.stopPropagation(); const ids = indexes(i), ts = list(ids); openMenu(e, trackMenu(ts, p.menu?.(ids, ts))); }}><Ellipsis size={17} /></button></span>
        </> : (p.placeholder?.(i) ?? <span className="skel" />)}
      </div>,
    );
  }
  return (
    <div ref={box} className="table" role="grid" aria-label={p.label} aria-rowcount={p.count} aria-multiselectable style={{ height: HEAD + p.count * rowH }} onKeyDown={key} onDragOver={over} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null); }}
      onDrop={(e) => { if (drop == null) return; e.preventDefault(); e.stopPropagation(); const from = moving.current; if (p.onMove && from && dragging.from && dragging.from === p.dragExtra?.([])?.from) p.onMove(from, drop); else p.onDropTracks?.(dragging.tracks, drop); setDrop(null); moving.current = null; }}>
      <div className="thead" style={{ gridTemplateColumns: template }}><span className="th num">#</span>{head('title', t('Titre'))}{cols.map((c) => <Fragment key={c}>{head(c !== 'source' ? c : undefined, t({ album: 'Album', added: 'Date d’ajout', plays: 'Écoutes', source: 'Source' }[c]))}</Fragment>)}{head('duration', <><Clock size={15} aria-hidden /><span className="sr">{t('Durée')}</span></>, 'last')}</div>
      <div className="tbody">{rows}{drop != null && <div className="insert" style={{ transform: `translateY(${drop * rowH}px)` }} />}</div>
    </div>
  );
}
const moving: { current: number[] | null } = { current: null };
export function ArtistLinks({ t }: { t: Track }) {
  const names = t.provider === 'local' && t.artists.length > 1 && t.artists.every((a) => t.artist.includes(a)) ? t.artists : [t.artist];
  return <span className="artists">{names.map((n, i) => { const k = artistKey(t, n); return <span key={n}>{i > 0 && ', '}{k ? <a role="link" tabIndex={-1} onClick={(e) => { e.stopPropagation(); go({ page: 'artist', id: k }); }}>{n}</a> : n}</span>; })}</span>;
}
export function when(ts: number | null | undefined, t: (s: string, v?: Record<string, string | number>) => string): string { if (!ts) return ''; const d = Math.floor((Date.now() - ts) / 86400000); return d < 1 ? t('Aujourd’hui') : d === 1 ? t('Hier') : d < 7 ? t('Il y a {n} jours', { n: d }) : new Date(ts).toLocaleDateString(getState().settings.language, { day: 'numeric', month: 'short', year: 'numeric' }); }
/** Liste simple en mémoire. */
export function TrackList({ tracks, context, ...rest }: { tracks: Track[]; context: PlayContext; label: string } & Partial<TableProps>) { return <TrackTable count={tracks.length} get={(i) => tracks[i]} keyOf={(i) => `${tracks[i]!.id}-${i}`} onPlay={(i) => playList(tracks, i, context)} context={context} {...rest} />; }
export { CircleAlert, IconBtn, SearchX };
