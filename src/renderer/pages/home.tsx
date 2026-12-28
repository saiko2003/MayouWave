import { useEffect, useRef } from 'react';
import { CalendarDays, FolderPlus, Heart, Import, Play, Search, SlidersHorizontal, SwatchBook } from 'lucide-react';
import type { HomeData } from '@shared/types';
import { formatTime } from '@shared/text';
import { act, cmd, getState, go, openMenu, playList, saveSettings, setState, useStore, type MenuItem } from '../lib/store';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { focusSearch } from '../lib/keys';
import { Sigil } from '../gfx/sigil';
import { Art, Badge, Bars, IconBtn, PlayGlyph, tilt } from '../components/ui';
import { AlbumCard, playAlbum, Shelf, TrackCard, useLoad } from '../components/cards';
import { useBeat, Visual } from '../components/visuals';
import { startDrag, trackMenu } from '../components/tracks';

export const HOME_PARTS: [string, string][] = [['continue', 'Continuer l’écoute'], ['foryou', 'Pour toi'], ['mixes', 'Tes mix'], ['universes', 'Tes univers'], ['releases', 'Nouveautés'], ['discover', 'Découvertes'], ['rediscover', 'Redécouvrir']];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
export function Home() {
  const t = useT(), rev = useStore((s) => s.libraryRev), crev = useStore((s) => s.collectionRev), d = useLoad(() => api('home.get'), [rev, crev]), h = d.data, hidden = useStore((s) => s.settings.homeHidden), wave = useStore((s) => s.settings.visual.wave), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { void act(api('home.refresh', { force: false })).then(d.reload); }, []);
  useBeat(btn);
  const again = () => void act(api('home.refresh', { force: true })).then(d.reload), show = (id: string) => !hidden.includes(id);
  const waving = useStore((s) => s.player.context?.kind === 'wave' && s.player.status === 'playing'), first = h && !h.hasTaste && !h.shortcuts.length;
  const start = () => (waving ? cmd({ type: 'pause' }) : getState().player.context?.kind === 'wave' && getState().player.status === 'paused' ? cmd({ type: 'play' }) : void act(api('wave.start')));
  const parts = (): MenuItem[] => HOME_PARTS.map(([id, label]) => ({ label, checked: show(id), run: () => saveSettings({ homeHidden: show(id) ? [...hidden, id] : hidden.filter((x) => x !== id) }) }));
  return <div className="page home">
    <section className={`sea ${waving ? 'live' : ''}`}><Visual id={wave} className="sea-bg" fps={30} scale={0.85} />
      <div className="sea-t"><h1>{t('Ma vague')}</h1><p>{t(first ? 'Une radio qui apprend tes goûts, sans compte ni envoi de données.' : 'Tes goûts, des nouveautés et des titres à redécouvrir, dans un seul courant.')}</p></div>
      <div className="sea-a"><button type="button" ref={btn} className="moonbtn ears" aria-label={t(waving ? 'Mettre la vague en pause' : 'Lancer Ma vague')} onClick={start}><PlayGlyph on={waving} size={30} /></button><button type="button" className="btn glass" onClick={() => setState({ dialog: { kind: 'taste' } })}><SlidersHorizontal size={16} />{t('Régler le courant')}</button><IconBtn label="Choisir les sections de l’accueil" className="solid" onClick={(e) => openMenu(e, parts())}><SwatchBook size={17} /></IconBtn></div></section>
    {first && <section className="starter"><div><h2>{t('Choisis ton point de départ')}</h2><p>{t('Tes fichiers restent où ils sont. Rien n’est scanné sans ton accord.')}</p></div><div className="row"><button type="button" className="btn" onClick={() => void act(api('library.pick', { kind: 'folder' }))}><FolderPlus size={17} />{t('Ajouter un dossier')}</button><button type="button" className="btn" onClick={focusSearch}><Search size={17} />{t('Chercher en ligne')}</button><button type="button" className="btn" onClick={() => go({ page: 'import' })}><Import size={17} />{t('Importer une playlist')}</button></div></section>}
    {h && show('continue') && (h.resume || h.shortcuts.length > 0) && <section className="cont"><div className="sec-h"><h2>{t('Continuer l’écoute')}</h2><span className="grow" /><button type="button" className="link" onClick={() => go({ page: 'history' })}>{t('Tout l’historique')}</button></div><div className="cont-g">{h.resume && <Resume r={h.resume} />}<div className="tiles">{h.shortcuts.map((s) => <Tile key={s.kind + s.id} s={s} />)}</div></div></section>}
    {h?.onlineError && <p className="notice">{t('Le catalogue en ligne ne répond pas : {e}', { e: h.onlineError })} <button type="button" className="link" onClick={again}>{t('Réessayer')}</button></p>}
    {((!h && !d.error) || h?.pending) && <SkeletonShelves />}
    {d.error && <p className="notice">{t(d.error)} <button type="button" className="link" onClick={d.reload}>{t('Réessayer')}</button></p>}
    {h && <>
      {show('foryou') && h.forYou.length > 0 && <section className="shelf"><div className="sec-h"><div><h2>{t('Pour toi')}</h2><p>{t('Choisis sur cet ordinateur, avec la raison de chaque titre')}</p></div></div><div className="why-grid">{h.forYou.map((s, i) => <Why key={s.track.id} l={h.forYou} i={i} />)}</div></section>}
      {show('mixes') && h.mixes.length > 0 && <section className="shelf"><div className="sec-h"><div><h2>{t('Tes mix')}</h2><p>{t('Le tirage du jour, renouvelé chaque matin')}</p></div></div><div className="tarot">{h.mixes.map((m, i) => <div key={m.id} className="arc" role="button" tabIndex={0} aria-label={`${t(m.name)}, ${m.subtitle}`} style={{ '--i': i - (h.mixes.length - 1) / 2 } as React.CSSProperties} {...tilt} onClick={() => go({ page: 'mix', id: m.id }, { art: null, title: t(m.name), sub: m.subtitle })} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) go({ page: 'mix', id: m.id }); }}><span className="arc-c"><Sigil seed={m.name} {...(m.sign ? { sign: m.sign } : {})} tall className="art" /><i>{ROMAN[i]}</i><b>{t(m.name)}</b><button type="button" className="fab ears" aria-label={`${t('Lire')} ${t(m.name)}`} onClick={(e) => { e.stopPropagation(); playList(m.tracks, 0, { kind: 'mix', id: m.id, name: m.name }); }}><Play size={20} fill="currentColor" className="tri" /></button></span><small>{m.subtitle}</small></div>)}</div></section>}
      {show('universes') && h.universes.length > 0 && <section className="shelf"><div className="sec-h"><div><h2>{t('Tes univers')}</h2><p>{t('Plus tu écoutes un genre, plus sa planète grandit')}</p></div></div><div className="orbit-row">{h.universes.map((u, i) => <button type="button" key={u.id} className={`planet p${i % 4}`} style={{ '--w': u.weight, '--i': i } as React.CSSProperties} onClick={() => go({ page: 'mix', id: `univers:${u.id}` }, { art: null, title: u.name, sub: '' })}><span className="globe"><Sigil seed={`monde ${u.name}`} className="art round" /></span><b>{u.name}</b></button>)}</div></section>}
      {show('releases') && h.releases.length > 0 && <Shelf title={t('Nouveautés')} sub={t('Les dernières sorties de tes artistes')}>{h.releases.map((a) => <div className="dated" key={a.key}><AlbumCard a={a} />{a.releaseDate && <time><CalendarDays size={12} />{new Date(a.releaseDate).toLocaleDateString(document.documentElement.lang || 'fr', { day: 'numeric', month: 'short', year: 'numeric' })}</time>}</div>)}</Shelf>}
      {show('discover') && h.fresh.length > 0 && <Shelf title={t('Découvertes')} sub={t('Tes derniers ajouts et ce qui monte sur Audius')}>{h.fresh.map((x, i) => <TrackCard key={x.id} tracks={h.fresh} i={i} context={{ kind: 'mix', id: 'fresh', name: 'Découvertes' }} />)}</Shelf>}
      {show('discover') && h.discover.length > 0 && <Shelf title={t('Playlists en écoute libre')}>{h.discover.map((a) => <AlbumCard key={a.key} a={a} />)}</Shelf>}
      {show('rediscover') && h.rediscover.length > 0 && <Shelf title={t('Redécouvrir')} sub={t('Tu les aimais, et ils t’attendent depuis plus d’un mois')}>{h.rediscover.map((x, i) => <TrackCard key={x.id} tracks={h.rediscover} i={i} context={{ kind: 'mix', id: 'rediscover', name: 'Redécouvrir' }} />)}</Shelf>}
    </>}
  </div>;
}
function Resume({ r }: { r: NonNullable<HomeData['resume']> }) {
  const t = useT(), x = r.track, cur = useStore((s) => s.player.item?.track.id === x.id), on = useStore((s) => s.player.status === 'playing') && cur, k = x.durationMs ? Math.min(1, r.positionMs / x.durationMs) : 0, C = 2 * Math.PI * 46;
  return <div className="resume" role="button" tabIndex={0} aria-label={`${t('Reprendre')} ${x.title}`} onClick={() => (cur ? cmd({ type: 'toggle' }) : playList([x], 0, { kind: 'mix', id: 'recent', name: 'Écoutés récemment' }))} onKeyDown={(e) => { if (e.key === 'Enter') cmd({ type: 'toggle' }); }} onContextMenu={(e) => openMenu(e, trackMenu([x]))}>{x.artwork && <img className="wash" src={`${x.artwork}?s=s`} alt="" aria-hidden />}<span className="rs-d"><Art url={x.artwork} title={x.title} round /><svg viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="46" /><circle cx="50" cy="50" r="46" className="k" strokeDasharray={`${C * k} ${C}`} /></svg><i>{on ? <Bars /> : <Play size={24} fill="currentColor" className="tri" />}</i></span><span className="rs-t"><small>{t(on ? 'En cours' : 'Reprendre')} · {formatTime(r.positionMs)}</small><b>{x.title}</b><span>{x.artist}</span></span></div>;
}
function Why({ l, i }: { l: HomeData['forYou']; i: number }) {
  const t = useT(), x = l[i]!.track, cur = useStore((s) => s.player.item?.track.id === x.id), on = useStore((s) => s.player.status === 'playing') && cur, play = () => (cur ? cmd({ type: 'toggle' }) : playList(l.map((s) => s.track), i, { kind: 'mix', id: 'foryou', name: 'Pour toi' }));
  return <div className={`why-row ${cur ? 'cur' : ''}`} role="button" tabIndex={0} aria-label={`${t('Lire')} ${x.title}`} onClick={play} onKeyDown={(e) => { if (e.key === 'Enter') play(); }} onContextMenu={(e) => openMenu(e, trackMenu([x]))} draggable onDragStart={(e) => startDrag(e, [x])}><span className="qa"><Art url={x.artwork} title={x.title} size={56} /><i>{on ? <Bars /> : <Play size={18} fill="currentColor" />}</i></span><span className="txt"><b>{x.title}</b><small><Badge p={x.playability} />{x.artist}</small><em>{l[i]!.reason}</em></span></div>;
}
function Tile({ s }: { s: HomeData['shortcuts'][number] }) {
  const t = useT(), playing = useStore((x) => (x.player.context?.id === s.id || x.player.item?.track.id === s.id) && x.player.status === 'playing');
  const open = () => { if (s.kind === 'likes') go({ page: 'likes' }); else if (s.kind === 'playlist') go({ page: 'playlist', id: s.id }); else if (s.kind === 'album') go({ page: 'album', id: s.id }); else play(); };
  const play = () => {
    if (playing) { cmd({ type: 'pause' }); return; }
    if (s.kind === 'track') playList([s.track!], 0, { kind: 'mix', id: 'recent', name: 'Écoutés récemment' }); else if (s.kind === 'album') playAlbum(s.album!);
    else if (s.kind === 'likes') void act(api('collection.likes')).then((l) => l?.length && playList(l, 0, { kind: 'likes', id: 'likes', name: 'Titres likés' }));
    else void act(api('playlist.get', { id: s.id })).then((r) => { const ts = r?.entries.flatMap((e) => e.track ?? []) ?? []; if (ts.length) playList(ts, 0, { kind: 'playlist', id: s.id, name: s.name }); });
  };
  return <div className={`tile ${playing ? 'cur' : ''}`} role="button" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); }} onContextMenu={(e) => (s.track ? openMenu(e, trackMenu([s.track])) : e.preventDefault())}>{s.kind === 'likes' ? <span className="art likes"><Heart size={20} fill="currentColor" /></span> : <Art url={s.artwork} title={s.name} size={48} />}<b>{t(s.name)}</b><button type="button" className="fab small" aria-label={`${t('Lire')} ${s.name}`} onClick={(e) => { e.stopPropagation(); play(); }}><PlayGlyph on={playing} size={16} /></button></div>;
}
const SkeletonShelves = () => <div aria-hidden className="ghosts">{[0, 1].map((k) => <div key={k} className="shelf"><div className="sk-h" /><div className="shelf-row">{Array.from({ length: 8 }, (_, i) => <div key={i} className="card"><span className="card-art sk" style={{ animationDelay: `${i * 90}ms` }} /><i className="sk-l" /></div>)}</div></div>)}</div>;
