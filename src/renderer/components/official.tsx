import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Clapperboard, ExternalLink, KeyRound, Link2, LoaderCircle, Play, Plus, RotateCw, SkipForward, Star, X } from 'lucide-react';
import type { OfficialCommand, Track, TrackSources } from '@shared/types';
import { formatTime } from '@shared/text';
import { act, cmd, go, openExternal, openMenu, playList, setState, toast, toRef, travel, useStore } from '../lib/store';
import { api, on } from '../lib/api';
import { OFFICIAL, useOfficialLink } from '../lib/official';
import { useT } from '../lib/i18n';
import { Art, Badge, IconBtn, SOURCE } from './ui';
import { addToPlaylistMenu } from './tracks';

/**
 * Lecteur officiel, unique et toujours visible pendant la lecture (au moins 200 × 200 points, rien par-dessus).
 * Il se place dans le panneau « En écoute » ou le plein écran ; à défaut il flotte au-dessus du lecteur.
 */
export function OfficialFrame() {
  const t = useT(), box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null), mini = useStore((s) => s.settings.widget.miniVideo), service = useStore((s) => s.player.official), x = useStore((s) => s.player.item?.track), [born, setBorn] = useState(false), [listing, setListing] = useState(false), [free, setFree] = useState(false), show = !!service || listing;
  useOfficialLink(frame, (c: OfficialCommand) => { setBorn(true); if (c.c === 'list') { setListing(true); setTimeout(() => setListing(false), 15000); } }, () => setListing(false));
  // La place est relue à chaque image : le lecteur suit le panneau qui s'ouvre, se redimensionne ou défile.
  useEffect(() => {
    if (!show) return;
    let id = 0, last = '';
    const loop = (): void => {
      id = requestAnimationFrame(loop); const el = box.current; if (!el) return;
      let r: { x: number; y: number; w: number; h: number } | null = null;
      // En mini, le lecteur ne prend aucune place réservée : il flotte dans un coin, au plus petit format permis.
      if (!mini) for (const s of [...document.querySelectorAll<HTMLElement>('[data-official]')].reverse()) { const b = s.getBoundingClientRect(), clip = s.closest('.rp-body, .fs')?.getBoundingClientRect(); if (b.width >= 200 && b.height >= 200 && (!clip || (b.top >= clip.top - 2 && b.bottom <= clip.bottom + 2 && b.left >= clip.left - 2 && b.right <= clip.right + 2))) { r = { x: b.left, y: b.top, w: b.width, h: b.height }; break; } }
      setFree(!r); r ??= mini ? { x: innerWidth - 216, y: innerHeight - 124 - 200, w: 200, h: 200 } : { x: innerWidth - 376, y: innerHeight - 124 - 203, w: 360, h: 203 };
      const k = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`; if (k === last) return; last = k;
      el.style.left = `${Math.round(r.x)}px`; el.style.top = `${Math.round(r.y)}px`; el.style.width = `${Math.round(r.w)}px`; el.style.height = `${Math.round(r.h)}px`;
    };
    loop(); return () => cancelAnimationFrame(id);
  }, [show, mini]);
  useEffect(() => { document.documentElement.classList.toggle('official-free', show && free); return () => document.documentElement.classList.remove('official-free'); }, [show, free]);
  if (!born) return null;
  return <div ref={box} className={`official ${show ? '' : 'away'}`} aria-label={service ? `${SOURCE[service]} : ${x?.title ?? ''}` : t('Lecteur officiel')}><iframe ref={frame} src={`${OFFICIAL}/official.html`} title={t('Lecteur officiel')} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" /></div>;
}

/** Choix de la source d'un même enregistrement. Les autres versions ne sont jamais mélangées. */
export function SourcePicker({ track }: { track: Track }) {
  const t = useT(), [d, setD] = useState<TrackSources | null>(null), [err, setErr] = useState(''), cur = useStore((s) => s.player.item?.track.id);
  useEffect(() => { let live = true; void api('sources.get', { ref: toRef(track) }).then((r) => { if (live) setD(r); }, (e: Error) => { if (live) setErr(e.message); }); return () => { live = false; }; }, [track.id]);
  const prefer = (x: Track, play: boolean): void => { const off = d?.preferred === x.id && !play; void act(api('sources.prefer', { ref: toRef(track), source: off ? null : toRef(x), play })).then(() => { setD((v) => v && { ...v, preferred: off ? null : x.id }); if (play) setState({ dialog: null }); }); };
  return <div className="sources"><p className="hint">{t('Seules les sources du même enregistrement sont proposées. L’étoile fixe celle que MayouWave choisira toujours.')}</p>
    {!d && !err && <p className="row muted"><LoaderCircle size={17} className="spin" />{t('Comparaison des catalogues…')}</p>}{err && <p className="err">{t(err)}</p>}
    <ul>{d?.list.map((x) => { const can = x.playability === 'full' || x.playability === 'embed' || x.playability === 'preview', dt = x.durationMs && track.durationMs ? Math.round((x.durationMs - track.durationMs) / 1000) : 0; return <li key={x.id} className={cur === x.id ? 'cur' : ''}><Art url={x.artwork} title={x.title} size={44} /><span className="txt"><b>{t(SOURCE[x.provider])}{cur === x.id && <em>{t('en cours')}</em>}</b><small>{x.title} · {x.artist}</small></span><Badge p={x.playability} /><span className="dur">{x.durationMs ? formatTime(x.durationMs) : '–'}{dt ? <small> {dt > 0 ? '+' : '−'}{Math.abs(dt)} s</small> : null}</span>
      {can ? <IconBtn label="Écouter depuis cette source" className="sm" onClick={() => prefer(x, true)}><Play size={16} fill="currentColor" /></IconBtn> : <IconBtn label="Ouvrir dans le service" className="sm" onClick={() => openExternal(x)}><ExternalLink size={16} /></IconBtn>}<IconBtn label={d.preferred === x.id ? 'Ne plus préférer cette source' : 'Toujours préférer cette source'} active={d.preferred === x.id} className="sm" onClick={() => prefer(x, false)}><Star size={16} fill={d.preferred === x.id ? 'currentColor' : 'none'} /></IconBtn></li>; })}</ul>
    {d && d.list.length < 2 && <p className="muted">{t('Aucune autre source sûre pour cet enregistrement.')}</p>}</div>;
}

export type Site = 'youtube' | 'music' | 'soundcloud';
export const SITES: [Site, string][] = [['youtube', 'YouTube'], ['music', 'YouTube Music'], ['soundcloud', 'SoundCloud']];
interface Nav { open: boolean; site: Site; url: string; title: string; item: string | null; list: string | null; back: boolean; forward: boolean; loading: boolean }
/**
 * Site officiel ouvert dans la fenêtre : on y cherche, et ce qu'on y choisit se lit dans MayouWave.
 * `want` : titre pour lequel on cherche une version entière. La vidéo choisie lui est alors reliée une fois pour toutes.
 */
export function SiteView({ site, q, want, lists, children, onDone }: { site: Site; q: string; lists?: boolean | undefined; want?: Track | undefined; children?: React.ReactNode; onDone?: () => void }) {
  const t = useT(), slot = useRef<HTMLDivElement>(null), [n, setN] = useState<Nav | null>(null), [bad, setBad] = useState(''), busy = useStore((s) => !!s.menu || !!s.dialog || s.palette || s.fullscreen), done = useRef(''), name = SITES.find(([k]) => k === site)![1];
  useEffect(() => { const off = on<Nav>('explore', setN); return () => { off(); void api('explore.bounds', null); void api('explore.nav', { action: 'close' }); }; }, []);
  // La page suit le champ de recherche, sans recharger à chaque lettre.
  const first = useRef(true); useEffect(() => { const id = setTimeout(() => void act(api('explore.open', { site, query: q.trim().slice(0, 300), lists: !!lists })), first.current ? 0 : 700); first.current = false; return () => clearTimeout(id); }, [site, q, lists]);
  useEffect(() => { if (busy) { void api('explore.bounds', null); return; } let id = 0, last = ''; const f = (): void => { id = requestAnimationFrame(f); const r = slot.current?.getBoundingClientRect(); if (!r) return; const b = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }, k = JSON.stringify(b); if (k !== last) { last = k; void api('explore.bounds', b); } }; f(); return () => cancelAnimationFrame(id); }, [busy, n?.open]);
  const pick = async (): Promise<Track | null> => (n?.item ? ((await act(api('catalog.link', { url: n.item }))) ?? null) : null);
  // Clic sur la bonne vidéo : elle devient la source de ce titre, et la lecture démarre.
  useEffect(() => {
    if (!want || !n?.item || done.current === n.item) return; done.current = n.item; setBad('');
    void pick().then(async (x) => {
      if (!x) return;
      if (x.version !== want.version) { setBad(t('Cette page est une autre version ({v}). Choisis la même, ou écoute-la à part.', { v: x.version })); return; }
      if ((await act(api('sources.prefer', { ref: toRef(want), source: toRef(x), play: true }).then(() => true)))) { toast(t('« {t} » est relié à cette source pour toujours.', { t: want.title })); onDone?.(); }
    });
  }, [want, n?.item]);
  const here = n?.site === site ? n : null;
  return <><header className="ex-bar"><IconBtn label="Revenir" disabled={!here?.back} onClick={() => void api('explore.nav', { action: 'back' })}><ArrowLeft size={18} /></IconBtn><IconBtn label="Avancer" disabled={!here?.forward} onClick={() => void api('explore.nav', { action: 'forward' })}><ArrowRight size={18} /></IconBtn><IconBtn label="Actualiser" onClick={() => void api('explore.nav', { action: 'reload' })}>{here?.loading ? <LoaderCircle size={17} className="spin" /> : <RotateCw size={17} />}</IconBtn>
    {want ? <span className="ex-t want"><Link2 size={16} /><b>{bad || t('Clique sur « {t} » de {a} : il sera retenu et joué en entier.', { t: want.title, a: want.artist })}</b></span> : <span className="ex-t"><Clapperboard size={16} /><b>{here?.title || name}</b></span>}
    {here?.item && (!want || bad) && <><button type="button" className="btn primary small" onClick={() => void pick().then((x) => { if (x) { playList([x], 0, { kind: 'search', id: x.id, name }); onDone?.(); } })}><Play size={14} fill="currentColor" />{t('Lire dans MayouWave')}</button><button type="button" className="btn small" onClick={(e) => { const p = { clientX: e.clientX, clientY: e.clientY, preventDefault: () => {} }; void pick().then((x) => { if (x) openMenu(p, addToPlaylistMenu([x])); }); }}><Plus size={14} />{t('Playlist')}</button></>}
    {want && <><button type="button" className="btn small" onClick={() => { cmd({ type: 'next' }); onDone?.(); }}><SkipForward size={14} />{t('Passer')}</button><button type="button" className="btn small ghost" data-tip={t('Une clé YouTube gratuite permet à MayouWave de trouver tous les titres seul.')} onClick={() => setState({ dialog: { kind: 'youtube', want } })}><KeyRound size={14} />{t('Rendre automatique')}</button></>}{here?.list && !want && <button type="button" className="btn small" onClick={() => go({ page: 'album', id: here.list! })}><Check size={14} />{t('Ouvrir la playlist')}</button>}{children}</header>
    <div className="ex-view" ref={slot}><p>{t('{s} s’ouvre ici, dans son site officiel.', { s: name })}</p></div></>;
}
export function ExplorePage({ q, site, want }: { q?: string | undefined; site?: Site | undefined; want?: Track | undefined }) {
  const t = useT(), [at, setAt] = useState<Site>(site ?? 'youtube');
  return <div className="page explore"><div className="toolbar where"><div className="places" role="tablist" aria-label={t('Où chercher')}>{SITES.map(([k, l]) => <button type="button" role="tab" key={k} data-place={k} aria-selected={at === k} className={at === k ? 'on' : ''} onClick={() => setAt(k)}>{l}</button>)}</div></div><SiteView site={at} q={q ?? ''} want={want} onDone={() => travel(-1)}><IconBtn label={t('Fermer')} onClick={() => travel(-1)}><X size={18} /></IconBtn></SiteView></div>;
}
export const copyLink = (x: Track): void => { if (x.externalUrl) { void navigator.clipboard.writeText(x.externalUrl); toast('Lien copié'); } };
