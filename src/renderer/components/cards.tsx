import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Heart, HeartOff, Play, Radio, RefreshCw, TriangleAlert } from 'lucide-react';
import { playable, type AlbumRef, type ArtistRef, type PlayContext, type Track } from '@shared/types';
import { act, cmd, go, openMenu, playList, toast, undo, useStore } from '../lib/store';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { Art, Badge, Empty, IconBtn, SOURCE, Spinner, tilt } from './ui';
import { shareLink, startDrag, trackMenu } from './tracks';

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; reload: () => void; loading: boolean } {
  const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true }), [n, setN] = useState(0);
  useEffect(() => { let live = true; set((x) => ({ ...x, loading: true, error: null })); fn().then((data) => { if (live) set({ data, error: null, loading: false }); }, (e: Error) => { if (live) set((x) => ({ ...x, error: e.message, loading: false })); }); return () => { live = false; }; }, [...deps, n]);
  return { ...s, reload: useCallback(() => setN((x) => x + 1), []) };
}
export const Loading = () => <div className="loading"><Spinner size={26} /></div>;
export function Failed({ error, retry }: { error: string; retry: () => void }) { const t = useT(); return <Empty icon={<TriangleAlert size={30} />} title={t(error)}><button type="button" className="btn" onClick={retry}><RefreshCw size={15} />{t('Réessayer')}</button></Empty>; }

/** Rangée de pochettes : défilement natif, flèches quand il reste du contenu. */
export function Shelf({ title, sub, children, action }: { title: string; sub?: string | undefined; children: ReactNode; action?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [ends, setEnds] = useState([true, true]);
  const check = () => { const e = ref.current; if (e) setEnds([e.scrollLeft < 4, e.scrollLeft + e.clientWidth > e.scrollWidth - 4]); };
  useEffect(() => { check(); const o = new ResizeObserver(check); o.observe(ref.current!); return () => o.disconnect(); }, [children]);
  const by = (d: number) => ref.current!.scrollBy({ left: d * ref.current!.clientWidth * 0.85, behavior: 'smooth' });
  return <section className="shelf"><div className="sec-h"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div><span className="grow" />{action}{!(ends[0] && ends[1]) && <><IconBtn label="Reculer" className="sm" disabled={!!ends[0]} onClick={() => by(-1)}><ChevronLeft size={18} /></IconBtn><IconBtn label="Avancer" className="sm" disabled={!!ends[1]} onClick={() => by(1)}><ChevronRight size={18} /></IconBtn></>}</div><div className="shelf-row" ref={ref} onScroll={check}>{children}</div></section>;
}
function Card({ title, sub, art, onOpen, onPlay, menu, round, drag, playLabel }: { title: string; sub: ReactNode; art: ReactNode; onOpen: () => void; onPlay?: (() => void) | undefined; menu?: (e: React.MouseEvent) => void; round?: boolean; drag?: Track[]; playLabel?: string }) {
  const t = useT();
  return <div className={`card ${round ? 'round' : ''}`} tabIndex={0} role="button" aria-label={title} onClick={onOpen} onContextMenu={menu} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(); }} draggable={!!drag} onDragStart={drag ? (e) => startDrag(e, drag) : undefined}>
    <span className="card-art" {...tilt}>{art}{onPlay && <button type="button" className="fab" aria-label={`${t(playLabel ?? 'Lire')} ${title}`} onClick={(e) => { e.stopPropagation(); onPlay(); }}><Play size={20} fill="currentColor" className="tri" /></button>}</span><b>{title}</b><small>{sub}</small></div>;
}
export const playAlbum = (a: AlbumRef): void => { void act(api('catalog.album', { key: a.key })).then((d) => { if (d?.tracks.length) playList(d.tracks, Math.max(0, d.tracks.findIndex((t) => playable(t.playability) || t.playability === 'preview')), { kind: a.kind, id: a.key, name: a.title }); else if (d) toast('Aucun titre à lire ici.', 'error'); }); };
export function AlbumCard({ a }: { a: AlbumRef }) {
  const t = useT();
  const saved = useStore((s) => s.savedAlbums.some((x) => x.key === a.key));
  return <Card title={a.title} sub={a.kind === 'playlist' ? <>{a.trackCount ? `${t('{n} titre{s}', { n: a.trackCount })} · ` : ''}{t(SOURCE[a.provider])}</> : <>{a.artist}{a.year ? ` · ${a.year}` : ''}</>} art={<Art url={a.artwork} title={a.title} />} onOpen={() => go({ page: 'album', id: a.key }, { art: a.artwork, title: a.title, sub: a.artist })} onPlay={() => playAlbum(a)} menu={(e) => openMenu(e, [{ label: 'Lire', icon: <Play size={16} />, run: () => playAlbum(a) }, { label: saved ? 'Retirer de la bibliothèque' : 'Enregistrer dans la bibliothèque', icon: saved ? <HeartOff size={16} /> : <Heart size={16} />, run: () => void act(api('collection.saveAlbum', { album: a, on: !saved })).then(() => toast(saved ? 'Retiré de la bibliothèque' : 'Enregistré', 'info', { label: 'Annuler', run: undo })) }, { label: 'Copier le lien', run: () => void shareLink('album', a.key) }, ...(a.externalUrl ? [{ label: `Ouvrir dans ${SOURCE[a.provider]}`, run: () => void act(api('app.open', { url: a.externalUrl! })) }] : [])])} />;
}
export function ArtistCard({ a }: { a: ArtistRef }) { const t = useT(); return <Card round title={a.name} sub={a.provider === 'local' ? t('{n} titre{s}', { n: a.trackCount ?? 0 }) : t('Artiste')} art={<Art url={a.artwork} title={a.name} round />} onOpen={() => go({ page: 'artist', id: a.key }, { art: a.artwork, title: a.name, sub: '', round: true })} onPlay={() => void act(api('catalog.artist', { key: a.key })).then((d) => d?.top.length && playList(d.top, 0, { kind: 'artist', id: a.key, name: a.name }))} />; }
export function TrackCard({ tracks, i, context }: { tracks: Track[]; i: number; context: PlayContext }) {
  const x = tracks[i]!, cur = useStore((s) => s.player.item?.track.id === x.id), play = () => (cur ? cmd({ type: 'toggle' }) : playList(tracks, i, context));
  return <Card title={x.title} sub={<><Badge p={x.playability} />{x.artist}</>} art={x.live && !x.artwork ? <span className="art radio"><Radio size={34} /></span> : <Art url={x.artwork} title={x.title} />} onOpen={play} onPlay={play} drag={[x]} menu={(e) => openMenu(e, trackMenu([x]))} />;
}
