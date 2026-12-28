import { useEffect, useRef, useState } from 'react';
import { ArrowUpDown, AudioWaveform, Cast, Clapperboard, Sparkles, ChartNoAxesColumn, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy, Ellipsis, Expand, Flag, Folder, FolderPlus, Gauge, HardDrive, Heart, History, House, Import, LibraryBig, ListMusic, MicVocal, MonitorSpeaker, Moon, Music, PanelLeftClose, PanelLeftOpen, Pause, Pencil, PictureInPicture2, Pin, Play, Plus, Repeat, Repeat1, RotateCcw, Save, Search, Settings2, Share2, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Trash2, UserRound, UsersRound, Volume1, Volume2, VolumeX, WandSparkles, X, Eye } from 'lucide-react';
import type { Playlist, QueueItem } from '@shared/types';
import { fold, formatTime } from '@shared/text';
import { act, cmd, getState, go, openMenu, panel, rightTab, playList, runSearch, saveSettings, setFullscreen, setState, toast, toRef, travel, undo, useStore, type MenuItem, type Page } from '../lib/store';
import { api, type Out } from '../lib/api';
import { position, useSecond } from '../lib/clock';
import { t, useT } from '../lib/i18n';
import { focusSearch } from '../lib/keys';
import { usePalette, backdrop } from '../lib/color';
import { Art, Badge, Bars, IconBtn, PlayGlyph, Slider, SOURCE, tilt } from './ui';
import { Sigil } from '../gfx/sigil';
import { burst } from '../gfx/motion';
import { albumKey, ArtistLinks, dragging, findFull, isInternal, shareLink, startDrag, trackMenu } from './tracks';
import { Thread, useBeat, useProgress } from './visuals';
import { LyricsPane } from './lyrics';

const here = (a: Page, b: Page): boolean => a.page === b.page && ('id' in a ? a.id : '') === ('id' in b ? b.id : '');

/** Champ de recherche : historique au repos, complément en filigrane pendant la frappe (Tab ou → pour l'accepter). */
function SearchBox() {
  const t = useT(), q = useStore((s) => s.query), page = useStore((s) => s.stack[s.at]!.p.page), sc = useStore((s) => s.settings.shortcuts), streamer = useStore((s) => s.settings.streamer);
  const [hist, setHist] = useState<string[]>([]), [focus, setFocus] = useState(false), [hi, setHi] = useState(-1), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!q.trim()) { setState({ hints: [] }); return; } let live = true; const a = setTimeout(() => { void api('search.suggest', { query: q, online: true }).then((h) => { if (live) setState({ hints: h }); }).catch(() => {}); }, 110); return () => { live = false; clearTimeout(a); }; }, [q]);
  const hints = useStore((s) => s.hints), ghost = q ? hints.filter((h) => !streamer || h.kind !== 'history').map((h) => h.text).find((x) => x.length > q.length && x.toLowerCase().startsWith(q.toLowerCase())) : undefined, shown = focus && !q && !streamer ? hist : [];
  return <div className="searchbox" ref={box} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`); }}><Search size={18} aria-hidden />
    <span className="sb-in">{ghost && focus && <i className="ghosted" aria-hidden><s>{q}</s>{ghost.slice(q.length)}</i>}<input id="search" type="text" role="combobox" aria-expanded={shown.length > 0} aria-controls="search-history" autoComplete="off" spellCheck={false} maxLength={400} value={q} placeholder={t('Un titre, un artiste, des paroles ou un lien')} aria-label={t('Rechercher un titre, un artiste ou coller un lien')}
      onChange={(e) => { runSearch(e.target.value); setHi(-1); }} onFocus={() => { setFocus(true); void api('search.history').then(setHist); if (q && page !== 'search') go({ page: 'search' }); }} onBlur={() => setTimeout(() => setFocus(false), 120)}
      onKeyDown={(e) => {
        if (shown.length) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length); } else if (e.key === 'Enter' && shown[hi]) runSearch(shown[hi]!); return; }
        const end = e.currentTarget.selectionStart === q.length; if (ghost && end && ((e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowRight')) { e.preventDefault(); runSearch(ghost); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLElement>('[data-best], .page [data-i="0"]')?.focus(); } else if (e.key === 'Enter') document.dispatchEvent(new CustomEvent('mayou:enter'));
      }} /></span>
    {q ? <IconBtn label="Effacer" className="sm" onClick={() => { runSearch(''); focusSearch(); }}><X size={17} /></IconBtn> : <kbd>{sc['search']}</kbd>}<i className="beam" aria-hidden />
    {shown.length > 0 && <div className="history" id="search-history" role="listbox"><div className="hh"><span>{t('Recherches récentes')}</span><button type="button" onMouseDown={() => { void api('search.forget', {}).then(() => setHist([])); }}>{t('Tout effacer')}</button></div>{shown.map((h, i) => <div key={h} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''} onMouseDown={() => runSearch(h)}><Clock size={15} /><span>{h}</span><button type="button" aria-label={t('Retirer')} onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); void api('search.forget', { query: h }); setHist((x) => x.filter((y) => y !== h)); }}><X size={14} /></button></div>)}</div>}
  </div>;
}
export function TopBar() {
  const t = useT(), at = useStore((s) => s.at), len = useStore((s) => s.stack.length), me = useStore((s) => s.social.me), room = useStore((s) => s.social.room), priv = useStore((s) => s.settings.privateSession), streamer = useStore((s) => s.settings.streamer), sc = useStore((s) => s.settings.shortcuts);
  return (
    <header className="topbar">
      <div className="tb-left"><IconBtn label="Retour" disabled={at === 0} onClick={() => travel(-1)}><ChevronLeft size={21} /></IconBtn><IconBtn label="Page suivante" disabled={at >= len - 1} onClick={() => travel(1)}><ChevronRight size={21} /></IconBtn></div>
      <SearchBox /><span className="grow" />
      <div className="tb-right">
        {streamer && <button type="button" className="pill live" data-tip={t('Tes informations privées sont masquées')} onClick={() => saveSettings({ streamer: false })}><Cast size={14} />{t('Mode streamer')}</button>}
        {priv && <span className="pill" data-tip={t('Rien n’est ajouté à l’historique')}><Eye size={14} />{t('Écoute privée')}</span>}
        {room && <button type="button" className="pillbtn live" onClick={() => go({ page: 'rooms' })}><UsersRound size={17} /><span>{streamer ? t('Salon') : room.name} · {room.members.filter((m) => m.online).length}</span></button>}
        <button type="button" className="avatar" aria-label={t('Profil et réglages')} data-tip={streamer ? t('Profil et réglages') : me?.displayName ?? t('Profil et réglages')} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu({ clientX: r.right - 12, clientY: r.bottom + 6, preventDefault: () => {} }, [
          { label: 'Profil', icon: <UserRound size={16} />, run: () => go({ page: 'profile' }) }, { label: 'Historique', icon: <History size={16} />, run: () => go({ page: 'history' }) }, { label: 'Importer une playlist', icon: <Import size={16} />, run: () => go({ page: 'import' }) }, { label: 'Titres en double', icon: <Copy size={16} />, run: () => go({ page: 'duplicates' }) }, { label: '', sep: true },
          { label: 'Écoute privée', icon: <Eye size={16} />, checked: priv, run: () => saveSettings({ privateSession: !priv }) }, { label: 'Mode streamer', icon: <Cast size={16} />, checked: streamer, run: () => saveSettings({ streamer: !streamer }) }, { label: '', sep: true }, { label: 'Studio visuel', icon: <Sparkles size={16} />, run: () => go({ page: 'visuals' }) }, { label: 'Réglages', icon: <Settings2 size={16} />, hint: sc['settings'] ?? '', run: () => go({ page: 'settings' }) }, { label: 'Quitter MayouWave', run: () => void api('app.quit') } ]); }}>{me?.avatar && !streamer ? <img src={`mayou://art/s/${me.avatar}`} alt="" /> : <UserRound size={18} />}</button>
      </div>
    </header>
  );
}
const NAV: [Page, string, React.ReactNode][] = [[{ page: 'home' }, 'Accueil', <House key="h" size={20} />], [{ page: 'search' }, 'Recherche', <Search key="s" size={20} />], [{ page: 'explore' }, 'YouTube', <Clapperboard key="y" size={20} />], [{ page: 'rooms' }, 'Salons', <UsersRound key="r" size={20} />], [{ page: 'stats' }, 'Stats', <ChartNoAxesColumn key="c" size={20} />]];
function MainNav({ rail }: { rail: boolean }) {
  const t = useT(), cur = useStore((s) => s.stack[s.at]!.p.page);
  return <div className="nav">{NAV.map(([p, l, i]) => <button type="button" key={p.page} className={`nv ${cur === p.page ? 'on' : ''}`} aria-label={t(l)} aria-current={cur === p.page ? 'page' : undefined} data-tip={rail || cur !== p.page ? t(l) : undefined} onClick={() => { go(p); if (p.page === 'search') setTimeout(focusSearch, 60); }}><span className="nv-i">{i}</span>{!rail && <span className="nv-l">{t(l)}</span>}</button>)}</div>;
}

type SideFilter = 'all' | 'playlists' | 'albums' | 'artists';
type SideCtx = { cur: Page; over: string | null; rail: boolean; ctxId: string | undefined; playing: boolean; drop: (id: string, accept: boolean, run: () => void) => React.HTMLAttributes<HTMLElement> };
/** Défini hors de la colonne : recréé à chaque rendu, il perdrait le focus et la cible d'un glisser-déposer. */
function Item({ v, id, page, title, sub, art, menu, depth = 0, accept = false, onDropped, pin }: { v: SideCtx; id: string; page: Page; title: string; sub: string; art: React.ReactNode; menu?: MenuItem[]; depth?: number; accept?: boolean; onDropped?: () => void; pin?: boolean }) {
  const { cur, over, rail, ctxId, playing } = v, on = here(cur, page);
  return <button type="button" data-id={id} className={`si ${on ? 'on' : ''} ${over === id ? 'over' : ''}`} style={{ paddingLeft: rail ? undefined : 8 + depth * 18 }} aria-current={on ? 'page' : undefined} aria-label={rail ? title : undefined} data-tip={rail ? title : undefined} onClick={() => go(page)} onContextMenu={(e) => (menu ? openMenu(e, menu) : e.preventDefault())} {...v.drop(id, accept, () => onDropped?.())}>
    {art}{!rail && <span className="txt"><b className={ctxId === id ? 'cur' : ''}>{title}</b><small>{pin && <Pin size={12} className="pin" fill="currentColor" />}{sub}</small></span>}{ctxId === id && !rail && <Bars paused={!playing} />}
  </button>;
}
export function Sidebar() {
  const t = useT(), pls = useStore((s) => s.playlists), folders = useStore((s) => s.folders), albums = useStore((s) => s.savedAlbums), artists = useStore((s) => s.followed), likes = useStore((s) => s.likeCount), cur = useStore((s) => s.stack[s.at]!.p), rail = useStore((s) => s.settings.sidebarCollapsed), ctx = useStore((s) => s.player.context), playing = useStore((s) => s.player.status === 'playing'), scan = useStore((s) => s.scan), w = useStore((s) => s.settings.sidebarWidth);
  const [f, setF] = useState<SideFilter>('all'), [q, setQ] = useState(''), [find, setFind] = useState(false), [sort, setSort] = useState<'recent' | 'alpha' | 'manual'>('manual'), [closed, setClosed] = useState<Set<string>>(new Set()), [over, setOver] = useState<string | null>(null);
  const ok = (n: string) => !q || fold(n).includes(fold(q));
  const order = (l: Playlist[]) => [...l].sort((a, b) => Number(b.pinned) - Number(a.pinned) || (sort === 'alpha' ? a.name.localeCompare(b.name) : sort === 'recent' ? b.updatedAt - a.updatedAt : a.position - b.position));
  const drop = (id: string, accept: boolean, run: () => void) => ({ onDragOver: (e: React.DragEvent) => { if (isInternal(e) && accept && dragging.tracks.length) { e.preventDefault(); setOver(id); } }, onDragLeave: () => setOver(null), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); run(); } });
  const plMenu = (p: Playlist): MenuItem[] => [
    { label: 'Lire', icon: <Play size={16} />, run: () => void api('playlist.get', { id: p.id }).then((r) => playList(r.entries.flatMap((e) => e.track ?? []), 0, { kind: 'playlist', id: p.id, name: p.name })) },
    { label: 'Ajouter à la file', icon: <ListMusic size={16} />, run: () => void api('playlist.get', { id: p.id }).then((r) => act(api('queue.add', { refs: r.entries.flatMap((e) => (e.track ? toRef(e.track) : [])), where: 'end' }))) }, { label: '', sep: true },
    { label: p.pinned ? 'Désépingler' : 'Épingler', icon: <Pin size={16} />, run: () => void act(api('playlist.update', { id: p.id, patch: { pinned: !p.pinned } })) }, { label: 'Modifier les informations', icon: <Pencil size={16} />, run: () => setState({ dialog: p.kind === 'smart' ? { kind: 'smart', id: p.id } : { kind: 'editPlaylist', id: p.id } }) },
    { label: 'Dupliquer', icon: <Copy size={16} />, run: () => void act(api('playlist.duplicate', { id: p.id })) }, { label: 'Déplacer dans un dossier', icon: <Folder size={16} />, sub: [{ label: 'Aucun dossier', checked: !p.folderId, run: () => void act(api('playlist.update', { id: p.id, patch: { folderId: null } })) }, ...folders.map((d): MenuItem => ({ label: d.name, checked: p.folderId === d.id, run: () => void act(api('playlist.update', { id: p.id, patch: { folderId: d.id } })) }))] },
    { label: 'Exporter', icon: <Save size={16} />, sub: (['m3u8', 'csv', 'json'] as const).map((x) => ({ label: x.toUpperCase(), run: () => void act(api('playlist.export', { id: p.id, format: x })).then((r) => r && toast('Playlist exportée')) })) }, { label: 'Copier le lien', icon: <Share2 size={16} />, run: () => void shareLink('playlist', p.id) }, { label: '', sep: true },
    { label: 'Supprimer', icon: <Trash2 size={16} />, danger: true, run: () => void act(api('playlist.remove', { id: p.id })).then(() => { toast('Playlist supprimée', 'info', { label: 'Annuler', run: undo }); const c = getState().stack[getState().at]!.p; if (c.page === 'playlist' && c.id === p.id) go({ page: 'home' }); }) },
  ];
  const v: SideCtx = { cur, over, rail, ctxId: ctx?.id, playing, drop };
  const pl = (p: Playlist, depth = 0) => <Item key={p.id} v={v} id={p.id} depth={depth} page={{ page: 'playlist', id: p.id }} title={p.name} sub={`${p.kind === 'smart' ? t('Intelligente') : t('Playlist')} · ${t('{n} titre{s}', { n: p.count })}`} pin={p.pinned} art={<Cover p={p} size={42} />} menu={plMenu(p)} accept={p.kind === 'manual'} onDropped={() => { const ts = dragging.tracks; void act(api('playlist.add', { id: p.id, refs: ts.map(toRef) })).then(() => toast(t('Ajouté à {name}', { name: p.name }), 'info', { label: 'Annuler', run: undo })); }} />;
  const tree = (parent: string | null, depth: number): React.ReactNode => <>
    {folders.filter((d) => d.parentId === parent).map((d) => <div key={d.id}><button type="button" className={`si folder ${over === d.id ? 'over' : ''}`} style={{ paddingLeft: rail ? undefined : 8 + depth * 18 }} aria-expanded={!closed.has(d.id)} data-tip={rail ? d.name : undefined} onClick={() => setClosed((c) => { const n = new Set(c); if (!n.delete(d.id)) n.add(d.id); return n; })} onContextMenu={(e) => openMenu(e, [{ label: 'Nouvelle playlist ici', icon: <Plus size={16} />, run: () => setState({ dialog: { kind: 'playlist', folderId: d.id } }) }, { label: 'Nouveau sous-dossier', icon: <FolderPlus size={16} />, run: () => setState({ dialog: { kind: 'folder', parentId: d.id } }) }, { label: 'Renommer', icon: <Pencil size={16} />, run: () => setState({ dialog: { kind: 'folder', id: d.id, name: d.name } }) }, { label: 'Supprimer le dossier', icon: <Trash2 size={16} />, danger: true, run: () => void act(api('folder.remove', { id: d.id })).then(() => toast('Dossier supprimé. Ses playlists sont conservées.')) }])}>
      <span className="art ficon"><Folder size={20} /></span>{!rail && <><span className="txt"><b>{d.name}</b><small>{t('{n} playlist{s}', { n: pls.filter((p) => p.folderId === d.id).length })}</small></span><ChevronDown size={16} className={closed.has(d.id) ? 'flip' : ''} /></>}</button>{!closed.has(d.id) && tree(d.id, depth + 1)}</div>)}
    {order(pls.filter((p) => p.folderId === parent)).map((p) => pl(p, depth))}
  </>;
  return (
    <nav className={`sidebar panel ${rail ? 'rail' : ''}`} aria-label={t('Bibliothèque')}>
      <button type="button" className="brand" aria-label="MayouWave" onClick={() => go({ page: 'home' })}><img src="/logo.webp" alt="" className="logo" draggable={false} />{!rail && <b>MayouWave</b>}</button><MainNav rail={rail} />
      <div className="sb-head"><button type="button" className="sb-title" onClick={() => go({ page: 'library' })} data-tip={rail ? t('Bibliothèque') : undefined}><LibraryBig size={20} />{!rail && <span>{t('Bibliothèque')}</span>}</button>
        {!rail && <IconBtn label="Créer" onClick={(e) => openMenu(e, [{ label: 'Nouvelle playlist', icon: <ListMusic size={16} />, run: () => setState({ dialog: { kind: 'playlist' } }) }, { label: 'Playlist intelligente', icon: <WandSparkles size={16} />, run: () => setState({ dialog: { kind: 'smart' } }) }, { label: 'Dossier de playlists', icon: <FolderPlus size={16} />, run: () => setState({ dialog: { kind: 'folder' } }) }, { label: '', sep: true }, { label: 'Ajouter un dossier de musique', icon: <HardDrive size={16} />, run: () => void act(api('library.pick', { kind: 'folder' })) }, { label: 'Importer une playlist', icon: <Import size={16} />, run: () => go({ page: 'import' }) }])}><Plus size={20} /></IconBtn>}
        <IconBtn label={rail ? 'Déplier la bibliothèque' : 'Réduire la bibliothèque'} onClick={() => saveSettings({ sidebarCollapsed: !rail })}>{rail ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}</IconBtn></div>
      {!rail && <><div className="chips">{([['playlists', 'Playlists'], ['albums', 'Albums'], ['artists', 'Artistes']] as [SideFilter, string][]).map(([k, l]) => <button type="button" key={k} aria-pressed={f === k} className={`chip ${f === k ? 'on' : ''}`} onClick={() => setF(f === k ? 'all' : k)}>{t(l)}</button>)}</div>
        <div className="sb-tools">{find ? <input autoFocus aria-label={t('Rechercher dans la bibliothèque')} placeholder={t('Rechercher dans la bibliothèque')} value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => { if (!q) setFind(false); }} onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); setFind(false); e.stopPropagation(); } }} /> : <IconBtn label="Rechercher dans la bibliothèque" className="sm" onClick={() => setFind(true)}><Search size={17} /></IconBtn>}
          <button type="button" className="sortbtn" onClick={(e) => openMenu(e, ([['manual', 'Ordre personnalisé'], ['recent', 'Récemment modifiées'], ['alpha', 'Alphabétique']] as const).map(([k, l]) => ({ label: l, checked: sort === k, run: () => setSort(k) })))}>{t({ manual: 'Perso', recent: 'Récents', alpha: 'A–Z' }[sort])}<ArrowUpDown size={14} /></button></div></>}
      <div className="sb-list">
        {f !== 'albums' && f !== 'artists' && <>{ok(t('Titres likés')) && <Item v={v} id="likes" page={{ page: 'likes' }} title={t('Titres likés')} sub={`${t('Playlist')} · ${t('{n} titre{s}', { n: likes })}`} pin art={<span className="art likes"><Heart size={20} fill="currentColor" /></span>} accept onDropped={() => { const ts = dragging.tracks; void act(api('collection.like', { refs: ts.map(toRef), on: true })).then(() => toast('Ajouté aux titres likés', 'info', { label: 'Annuler', run: undo })); }} />}
          {ok(t('Fichiers locaux')) && <Item v={v} id="library" page={{ page: 'library' }} title={t('Fichiers locaux')} sub={scan.state === 'scanning' ? t('Indexation… {n}', { n: scan.processed }) : t('Sur cet ordinateur')} art={<span className="art locals"><Music size={20} /></span>} />}
          {q ? order(pls.filter((p) => ok(p.name))).map((p) => pl(p)) : tree(null, 0)}</>}
        {(f === 'all' || f === 'albums') && albums.filter((a) => ok(`${a.title} ${a.artist}`)).map((a) => <Item v={v} key={a.key} id={a.key} page={{ page: 'album', id: a.key }} title={a.title} sub={`${t(a.kind === 'album' ? 'Album' : 'Playlist')} · ${a.artist}`} art={<Art url={a.artwork} title={a.title} size={42} />} menu={[{ label: 'Retirer de la bibliothèque', icon: <Trash2 size={16} />, run: () => void act(api('collection.saveAlbum', { album: a, on: false })) }]} />)}
        {(f === 'all' || f === 'artists') && artists.filter((a) => ok(a.name)).map((a) => <Item v={v} key={a.key} id={a.key} page={{ page: 'artist', id: a.key }} title={a.name} sub={t('Artiste')} art={<Art url={a.artwork} title={a.name} size={42} round />} menu={[{ label: 'Ne plus suivre', icon: <Trash2 size={16} />, run: () => void act(api('collection.follow', { artist: a, on: false })) }]} />)}
        {!rail && f === 'all' && !q && !pls.length && <div className="sb-empty"><b>{t('Crée ta première playlist')}</b><p>{t('Glisse ensuite des titres ici pour les ajouter.')}</p><button type="button" className="btn small" onClick={() => setState({ dialog: { kind: 'playlist' } })}>{t('Créer une playlist')}</button></div>}
      </div>
      {!rail && <Resizer value={w} min={230} max={330} side="right" onCommit={(v) => saveSettings({ sidebarWidth: v })} css="--side" />}
    </nav>
  );
}
export function Cover({ p, size }: { p: Playlist; size?: number }) { if (!p.cover && p.kind === 'smart') return <Sigil seed={p.name} className="art" style={size ? { width: size, height: size } : {}} />; if (p.cover || p.covers.length < 4) return <Art url={p.cover ?? p.covers[0] ?? null} title={p.name} {...(size ? { size } : {})} />; return <span className="art mosaic" style={size ? { width: size, height: size } : {}}>{p.covers.map((c) => <img key={c} src={`${c}?s=s`} alt="" loading="lazy" draggable={false} />)}</span>; }
function Resizer({ value, min, max, side, onCommit, css }: { value: number; min: number; max: number; side: 'left' | 'right'; onCommit: (v: number) => void; css: string }) {
  const t = useT(), s = useRef<{ x: number; v: number } | null>(null);
  const v = (e: React.PointerEvent) => Math.max(min, Math.min(max, s.current!.v + (side === 'right' ? 1 : -1) * (e.clientX - s.current!.x)));
  return <div className={`resizer at-${side}`} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('Largeur du panneau')} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} onPointerDown={(e) => { s.current = { x: e.clientX, v: value }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (s.current) document.documentElement.style.setProperty(css, `${v(e)}px`); }} onPointerUp={(e) => { if (s.current) { onCommit(v(e)); s.current = null; } }} onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0; if (d) { e.preventDefault(); onCommit(Math.max(min, Math.min(max, value + (side === 'right' ? d : -d)))); } }} />;
}

export function RightPanel() {
  const t = useT(), tab = useStore(rightTab), w = useStore((s) => s.settings.rightWidth), scrolls = useRef<Record<string, number>>({}), body = useRef<HTMLDivElement>(null);
  useEffect(() => { if (body.current) body.current.scrollTop = scrolls.current[tab] ?? 0; }, [tab]);
  if (tab === 'none') return null;
  return (
    <aside className="rightpane panel" aria-label={t('Panneau de lecture')}>
      <div className="rp-tabs" role="tablist">{([['now', 'En écoute'], ['queue', 'File'], ['lyrics', 'Paroles']] as const).map(([k, l]) => <button type="button" key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { if (tab !== k) panel(k); }}>{t(l)}</button>)}<IconBtn label="Fermer le panneau" className="sm" onClick={() => panel(tab)}><X size={17} /></IconBtn></div>
      <div className={`rp-body ${tab}`} ref={body} onScroll={(e) => { scrolls.current[tab] = e.currentTarget.scrollTop; }}>{tab === 'now' ? <NowPane /> : tab === 'queue' ? <QueuePane /> : <LyricsPane />}</div>
      <Resizer value={w} min={320} max={460} side="left" onCommit={(v) => saveSettings({ rightWidth: v })} css="--right" />
    </aside>
  );
}
function NowPane() {
  const t = useT(), tr = useStore((s) => s.player.item?.track), src = useStore((s) => s.player.source), liked = useStore((s) => s.player.liked), up = useStore((s) => s.queue), official = useStore((s) => s.player.official), held = useStore((s) => s.player.held), [pa] = usePalette(tr?.artwork), [artist, setArtist] = useState<Out<'catalog.artist'> | null>(null);
  const ak = tr?.provider === 'audius' || tr?.provider === 'deezer' ? `${tr.provider}:${tr.artistId}` : null;
  useEffect(() => { setArtist(null); if (!ak || ak.endsWith('null') || ak.endsWith('undefined')) return; let live = true; void api('catalog.artist', { key: ak }).then((a) => { if (live) setArtist(a); }).catch(() => {}); return () => { live = false; }; }, [ak]);
  if (!tr) return <div className="rp-empty"><Music size={30} /><p>{t('Lance un titre : sa pochette, son artiste et la suite s’affichent ici.')}</p></div>;
  const next = [...up.manual, ...up.upcoming].slice(0, 3);
  return <div className="now" style={{ '--tone': backdrop(pa) } as React.CSSProperties}>
    {official ? <div className="off-slot" data-official /> : <div className="now-art" key={tr.artwork ?? tr.id} {...tilt}><Art url={tr.artwork} title={tr.title} className="big" /></div>}{held && <p className="notice">{t('La vidéo officielle doit rester visible : la lecture reprendra ici.')}</p>}
    <div className="now-t"><div><h2>{tr.title}</h2><p><ArtistLinks t={tr} /></p></div><IconBtn label={liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés'} active={liked} className="heart" onClick={() => cmd({ type: 'likeCurrent' })}><Heart size={21} fill={liked ? 'currentColor' : 'none'} /></IconBtn></div>
    <dl className="facts">{tr.album && <><dt>{t('Album')}</dt><dd>{albumKey(tr) ? <a role="link" tabIndex={0} onClick={() => go({ page: 'album', id: albumKey(tr)! })}>{tr.album}</a> : tr.album}</dd></>}{tr.year && <><dt>{t('Année')}</dt><dd>{tr.year}</dd></>}{tr.genre && <><dt>{t('Genre')}</dt><dd>{tr.genre}</dd></>}<dt>{t('Source')}</dt><dd><button type="button" className="srcbtn" onClick={() => setState({ dialog: { kind: 'sources', track: tr } })}>{t(SOURCE[tr.provider])}<ChevronDown size={14} /></button><Badge p={tr.playability} /></dd>
      {src?.codec && <><dt>{t('Format')}</dt><dd>{src.codec.toUpperCase()}{src.bitrate ? ` · ${Math.round(src.bitrate / 1000)} kbit/s` : ''}{src.sampleRate ? ` · ${src.sampleRate / 1000} kHz` : ''}{!src.measured && <small> {t('(annoncé par la source)')}</small>}</dd></>}</dl>
    {artist && <section className="card-artist" onClick={() => go({ page: 'artist', id: artist.key })}><Art url={artist.artwork} title={artist.name} size={56} round /><div><b>{artist.name}</b><small>{t('{n} abonné{s}', { n: (artist.followers ?? 0).toLocaleString() })}</small></div>{artist.bio && <p>{artist.bio}</p>}</section>}
    <section><div className="sec-h"><h3>{t('À suivre')}</h3><button type="button" className="link" onClick={() => panel('queue')}>{t('Ouvrir la file')}</button></div>{next.length ? next.map((i) => <QRow key={i.uid} item={i} />) : <p className="muted">{t('Rien après ce titre.')}</p>}</section>
  </div>;
}
function QRow({ item, section, index, sel, onSel, over, setOver }: { item: QueueItem; section?: 'manual' | 'upcoming'; index?: number; sel?: boolean; onSel?: (e: React.MouseEvent) => void; over?: boolean; setOver?: (v: string | null) => void }) {
  const t = useT(), x = item.track, cur = useStore((s) => s.player.item?.uid === item.uid), playing = useStore((s) => s.player.status === 'playing');
  return <div className={`qrow ${sel ? 'sel' : ''} ${cur ? 'cur' : ''} ${over ? 'over' : ''}`} tabIndex={0} draggable onClick={onSel} onDragStart={(e) => startDrag(e, [x], { uid: item.uid })} onDoubleClick={() => (cur ? cmd({ type: 'toggle' }) : cmd({ type: 'jump', uid: item.uid }))} onKeyDown={(e) => { if (e.key === 'Enter') cmd({ type: 'jump', uid: item.uid }); if (e.key === 'Delete' && section) void act(api('queue.remove', { uids: [item.uid] })); if (section && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); void act(api('queue.move', { uid: item.uid, section, index: Math.max(0, index! + (e.key === 'ArrowUp' ? -1 : 2)) })); } }}
    onContextMenu={(e) => openMenu(e, trackMenu([x], section ? [{ label: 'Retirer de la file', icon: <Trash2 size={16} />, run: () => void act(api('queue.remove', { uids: [item.uid] })) }] : []))}
    onDragOver={(e) => { if (section && isInternal(e)) { e.preventDefault(); e.stopPropagation(); setOver?.(item.uid); } }} onDrop={(e) => { if (!section) return; e.preventDefault(); e.stopPropagation(); setOver?.(null); if (dragging.uid) void act(api('queue.move', { uid: dragging.uid, section, index: index! })); else void act(api('queue.add', { refs: dragging.tracks.map(toRef), where: 'next', index: section === 'manual' ? index! : 0 })); }}>
    <span className="qa"><Art url={x.artwork} title={x.title} size={44} /><button type="button" tabIndex={-1} aria-label={`${t('Lire')} ${x.title}`} onClick={(e) => { e.stopPropagation(); if (cur) cmd({ type: 'toggle' }); else cmd({ type: 'jump', uid: item.uid }); }}>{cur && playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button></span>
    <span className="txt"><b>{x.title}</b><small><Badge p={x.playability} />{x.artist}</small></span>{cur ? <Bars paused={!playing} /> : <span className="dur">{x.durationMs ? formatTime(x.durationMs) : ''}</span>}{section && <button type="button" tabIndex={-1} className="ib sm more" aria-label={t('Plus d’options')} onClick={(e) => openMenu(e, trackMenu([x], [{ label: 'Retirer de la file', icon: <Trash2 size={16} />, run: () => void act(api('queue.remove', { uids: [item.uid] })) }]))}><Ellipsis size={16} /></button>}
  </div>;
}
function QueuePane() {
  const t = useT(), q = useStore((s) => s.queue), ctx = useStore((s) => s.player.context), [over, setOver] = useState<string | null>(null), [hist, setHist] = useState(false), [sel, setSel] = useState<Set<string>>(new Set());
  const pick = (uid: string) => (e: React.MouseEvent) => setSel((s) => { if (!e.ctrlKey) return new Set([uid]); const n = new Set(s); if (!n.delete(uid)) n.add(uid); return n; });
  const row = (section: 'manual' | 'upcoming') => (i: QueueItem, k: number) => <QRow key={i.uid} item={i} section={section} index={k} over={over === i.uid} setOver={setOver} sel={sel.has(i.uid)} onSel={pick(i.uid)} />;
  return <div className="queue" onKeyDown={(e) => { if (e.key === 'Delete' && sel.size > 1) { e.stopPropagation(); void act(api('queue.remove', { uids: [...sel] })); setSel(new Set()); } }}>
    <div className="q-tools"><button type="button" className="chip" disabled={!q.total} onClick={() => setState({ dialog: { kind: 'text', title: 'Enregistrer la file', label: 'Nom de la playlist', value: ctx?.name ?? 'Ma file', action: 'Enregistrer', run: (name) => void act(api('queue.save', { name })).then((id) => id && go({ page: 'playlist', id })) } })}><Save size={14} />{t('Enregistrer')}</button><button type="button" className="chip" disabled={!q.total} onClick={() => void act(api('queue.clear', { what: 'all' })).then(() => toast('File vidée', 'info', { label: 'Restaurer', run: () => void act(api('queue.restore')) }))}><Trash2 size={14} />{t('Vider')}</button>{q.canRestore && <button type="button" className="chip" onClick={() => void act(api('queue.restore'))}><RotateCcw size={14} />{t('Restaurer')}</button>}</div>
    {q.current && <><h3>{t('En cours')}</h3><QRow item={q.current} /></>}
    <div className={`q-zone ${over === 'manual' ? 'over' : ''}`} onDragOver={(e) => { if (isInternal(e)) { e.preventDefault(); setOver('manual'); } }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); setOver(null); if (dragging.uid) void act(api('queue.move', { uid: dragging.uid, section: 'manual', index: q.manual.length })); else void act(api('queue.add', { refs: dragging.tracks.map(toRef), where: 'end' })); }}>
      <div className="sec-h"><h3>{t('Ajoutés à la file')}</h3>{q.manual.length > 0 && <button type="button" className="link" onClick={() => void act(api('queue.clear', { what: 'manual' }))}>{t('Effacer')}</button>}</div>{q.manual.length ? q.manual.map(row('manual')) : <p className="muted">{t('Glisse des titres ici pour les écouter ensuite.')}</p>}</div>
    {q.upcoming.length > 0 && <><h3>{ctx ? t('Suite de : {n}', { n: ctx.name }) : t('À suivre')}</h3>{q.upcoming.map(row('upcoming'))}{q.total > q.manual.length + q.upcoming.length && <p className="muted">{t('et {n} autre{s} titre{s}', { n: q.total - q.manual.length - q.upcoming.length })}</p>}</>}
    {q.history.length > 0 && <><button type="button" className="link hist" aria-expanded={hist} onClick={() => setHist(!hist)}>{t(hist ? 'Masquer les titres passés' : 'Voir les titres passés')}</button>{hist && [...q.history].reverse().map((i) => <QRow key={i.uid} item={i} />)}</>}
  </div>;
}

/** Chronologie : progression, survol avec aperçu du temps, repères et boucle A/B. */
export function Timeline({ compact }: { compact?: boolean }) {
  const t = useT(), p = useStore((s) => s.player), ref = useRef<HTMLDivElement>(null), [drag, setDrag] = useState<number | null>(null), [hov, setHov] = useState<number | null>(null), [marks, setMarks] = useState<Out<'markers.list'>>([]), vel = useRef(0), lx = useRef({ x: 0, t: 0 }), now = useRef(0), rev = useStore((s) => s.collectionRev), sec = useSecond();
  const d = p.durationMs, tid = p.item?.track.id;
  useProgress(ref, d, drag != null);
  now.current = drag ?? -1;
  useEffect(() => { if (tid) void api('markers.list', { trackId: tid }).then(setMarks); else setMarks([]); const h = () => { if (tid) void api('markers.list', { trackId: tid }).then(setMarks); }; document.addEventListener('mayou:markers', h); return () => document.removeEventListener('mayou:markers', h); }, [tid, rev]);
  const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const shown = drag != null ? drag * d : sec, live = !!p.item?.track.live;
  return <div className={`timeline ${compact ? 'compact' : ''}`}><time>{p.item ? formatTime(shown) : '–:––'}</time>
    <div ref={ref} className={`bar ${drag != null ? 'drag' : ''} ${p.status === 'loading' || p.status === 'buffering' ? 'busy' : ''}`} role="slider" tabIndex={p.seekable ? 0 : -1} aria-label={t('Position dans le titre')} aria-valuemin={0} aria-valuemax={Math.round(d / 1000)} aria-valuenow={Math.round(shown / 1000)} aria-valuetext={`${formatTime(shown)} / ${formatTime(d)}`} aria-disabled={!p.seekable}
      onPointerDown={(e) => { if (e.button || !p.seekable || !d) return; e.currentTarget.setPointerCapture(e.pointerId); const v = at(e); setDrag(v); e.currentTarget.style.setProperty('--p', String(v)); }} onPointerMove={(e) => { const v = at(e), n = performance.now(); if (drag != null) vel.current = Math.min(1.3, Math.abs(e.clientX - lx.current.x) / Math.max(8, n - lx.current.t) * 0.6 + 0.15); lx.current = { x: e.clientX, t: n }; setHov(v); if (drag != null) { setDrag(v); e.currentTarget.style.setProperty('--p', String(v)); } }} onPointerLeave={() => setHov(null)} onPointerUp={() => { if (drag != null) { cmd({ type: 'seek', ms: drag * d }); setTimeout(() => setDrag(null), 60); } }} onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => { const x = e.key === 'ArrowRight' ? 5000 : e.key === 'ArrowLeft' ? -5000 : 0; if (x && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); cmd({ type: 'seek', ms: Math.max(0, position() + x) }); } }}>
      <Thread progress={() => (now.current >= 0 ? now.current : d ? Math.min(1, position() / d) : 0)} drag={vel} /><i className="knob" />
      {d > 0 && p.loop.a != null && <i className="loop" style={{ left: `${(p.loop.a / d) * 100}%`, width: p.loop.b != null ? `${((p.loop.b - p.loop.a) / d) * 100}%` : 2 }} />}
      {d > 0 && marks.map((m) => <button type="button" key={m.id} className="mark" style={{ left: `${(m.positionMs / d) * 100}%` }} aria-label={`${m.name} ${formatTime(m.positionMs)}`} data-tip={`${m.name} · ${formatTime(m.positionMs)}`} onPointerDown={(e) => { if (e.button === 0) e.stopPropagation(); }} onClick={() => cmd({ type: 'seek', ms: m.positionMs })} onContextMenu={(e) => openMenu(e, [{ label: 'Supprimer le repère', icon: <Trash2 size={16} />, run: () => void act(api('markers.remove', { id: m.id })).then(() => document.dispatchEvent(new Event('mayou:markers'))) }])} />)}
      {hov != null && d > 0 && <span className="preview" style={{ left: `${hov * 100}%` }}>{formatTime(hov * d)}</span>}
    </div><time>{live ? t('Direct') : d ? formatTime(d) : '–:––'}</time></div>;
}
export function PlayControls({ size = 38 }: { size?: number }) {
  const t = useT(), p = useStore((s) => s.player), sc = useStore((s) => s.settings.shortcuts), busy = p.status === 'loading' || p.status === 'buffering', on = p.status === 'playing' || busy;
  return <div className="controls"><IconBtn label="Lecture aléatoire" hint={sc['shuffle']} active={p.shuffle} badge={p.shuffle} onClick={() => cmd({ type: 'shuffle', on: !p.shuffle })}><Shuffle size={18} /></IconBtn><IconBtn label="Précédent" hint={sc['prev']} disabled={!p.hasPrev} onClick={() => cmd({ type: 'prev' })}><SkipBack size={21} fill="currentColor" /></IconBtn>
    <button type="button" className="playbtn ears" style={{ width: size, height: size }} disabled={!p.item && !p.hasNext} aria-label={t(on ? 'Pause' : 'Lecture')} data-tip={`${t(on ? 'Pause' : 'Lecture')}  ${sc['playPause'] ?? ''}`} onClick={() => cmd({ type: 'toggle' })}><PlayGlyph on={on} size={size * 0.5} />{busy && <i className="orbit" />}</button>
    <IconBtn label="Suivant" hint={sc['next']} disabled={!p.hasNext} onClick={() => cmd({ type: 'next' })}><SkipForward size={21} fill="currentColor" /></IconBtn><IconBtn label={p.repeat === 'one' ? 'Répéter le titre' : p.repeat === 'all' ? 'Tout répéter' : 'Répétition'} hint={sc['repeat']} active={p.repeat !== 'off'} badge={p.repeat !== 'off'} onClick={() => cmd({ type: 'repeat', mode: p.repeat === 'off' ? 'all' : p.repeat === 'all' ? 'one' : 'off' })}>{p.repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}</IconBtn></div>;
}
export function Volume() {
  const t = useT(), v = useStore((s) => s.player.volume), m = useStore((s) => s.player.muted), sc = useStore((s) => s.settings.shortcuts);
  return <div className="vol" onWheel={(e) => cmd({ type: 'volume', v: Math.max(0, Math.min(1, v - Math.sign(e.deltaY) * 0.05)) })}><IconBtn label={m ? 'Rétablir le son' : 'Couper le son'} hint={sc['mute']} onClick={() => cmd({ type: 'mute' })}>{m || v === 0 ? <VolumeX size={19} /> : v < 0.5 ? <Volume1 size={19} /> : <Volume2 size={19} />}</IconBtn><Slider value={m ? 0 : v} step={0.01} label={t('Volume')} format={(x) => `${Math.round(x * 100)} %`} onChange={(x) => cmd({ type: 'volume', v: x })} /></div>;
}
export function extraMenu(): MenuItem[] {
  const s = getState(), p = s.player, pos = position(), tid = p.item?.track.id;
  return [
    { label: 'Égaliseur et son', icon: <SlidersHorizontal size={16} />, run: () => setState({ dialog: { kind: 'eq' } }) }, { label: 'Minuteur de sommeil', icon: <Moon size={16} />, checked: p.sleep.mode !== 'off', run: () => setState({ dialog: { kind: 'sleep' } }) },
    { label: 'Vitesse', icon: <Gauge size={16} />, disabled: !!p.item?.track.live, sub: [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2].map((r) => ({ label: `× ${r}`, checked: p.rate === r, run: () => cmd({ type: 'rate', rate: r }) })) },
    { label: 'Boucle A/B', icon: <Repeat size={16} />, disabled: !p.seekable, sub: [{ label: `Début ici (${formatTime(pos)})`, run: () => cmd({ type: 'loop', a: pos, b: p.loop.b != null && p.loop.b > pos ? p.loop.b : null }) }, { label: `Fin ici (${formatTime(pos)})`, disabled: p.loop.a == null || pos <= p.loop.a + 200, run: () => cmd({ type: 'loop', a: p.loop.a, b: pos }) }, { label: 'Désactiver la boucle', disabled: p.loop.a == null, run: () => cmd({ type: 'loop', a: null, b: null }) }] },
    { label: 'Ajouter un repère', icon: <Flag size={16} />, disabled: !p.seekable, run: () => setState({ dialog: { kind: 'text', title: 'Nouveau repère', label: 'Nom', value: `Repère ${formatTime(pos)}`, action: 'Ajouter', run: (name) => void act(api('markers.add', { trackId: tid!, positionMs: pos, name })).then(() => document.dispatchEvent(new Event('mayou:markers'))) } }) },
    { label: '', sep: true }, { label: 'Profils', icon: <WandSparkles size={16} />, sub: s.scenes.map((x) => ({ label: x.name, run: () => void act(api('scenes.apply', { id: x.id })).then((n) => n && toast(t('Scène {name}', { name: n }))) })) }, { label: 'Son : effets d’écoute', icon: <AudioWaveform size={16} />, sub: [['none', 'Original'], ['slowed', 'Slowed + Reverb'], ['nightcore', 'Nightcore']].map(([id, label]) => ({ label: label!, checked: s.settings.fx.preset === id, run: () => void act(api('fx.preset', { id: id as 'none' })) })) }, { label: 'Paroles flottantes', icon: <MicVocal size={16} />, checked: s.settings.lyricsWindow.visible, run: () => void act(api('lyricsWindow.toggle', {})) },
  ];
}
/** Le disque de Saiko : la pochette tourne, les oreilles se dressent sur les battements. */
function Disc() {
  const t = useT(), x = useStore((s) => s.player.item?.track), on = useStore((s) => s.player.status === 'playing'), rate = useStore((s) => s.player.rate), ref = useRef<HTMLButtonElement>(null);
  useBeat(ref);
  return <button type="button" ref={ref} className={`pl-art disc-btn ${on ? 'spin-on' : ''}`} aria-label={t('Ouvrir le plein écran')} data-tip={t('Plein écran')} onClick={() => setFullscreen(true)} style={{ '--turn': `${(5.5 / rate).toFixed(2)}s` } as React.CSSProperties}><i className="de l" /><i className="de r" /><span className="platter"><Art url={x?.artwork} title={x?.title ?? 'mayou'} size={58} round /></span><i className="hole" /></button>;
}
export function PlayerBar() {
  const t = useT(), p = useStore((s) => s.player), tab = useStore(rightTab), sc = useStore((s) => s.settings.shortcuts), wid = useStore((s) => s.settings.widget.visible), devices = useStore((s) => s.devices), out = useStore((s) => s.settings.outputDevice), eq = useStore((s) => s.settings.eqEnabled), fx = useStore((s) => s.settings.fx), x = p.item?.track, heart = useRef<HTMLSpanElement>(null), changed = fx.bass > 0 || fx.reverb > 0 || fx.pitch !== 0 || fx.spatial !== 'off';
  return <footer className="player panel" aria-label={t('Lecteur')}><Timeline />
    <div className="pl-left">{x ? <><Disc /><div className="txt swap" key={x.id} onContextMenu={(e) => openMenu(e, trackMenu([{ ...x, liked: p.liked }]))}><b>{albumKey(x) ? <a role="link" tabIndex={0} onClick={() => go({ page: 'album', id: albumKey(x)! })}>{x.title}</a> : x.title}</b>{p.error ? <small className="err">{t(p.error.message)}{p.error.canRetry && <button type="button" onClick={() => cmd({ type: 'retry' })}>{t('Réessayer')}</button>}{x && (p.error.code === 'external' || p.error.code === 'login') && <button type="button" onClick={() => findFull(x)}>{t('Trouver en entier')}</button>}</small> : p.held ? <small className="held">{t('En attente : la vidéo doit être visible')}</small> : <small>{x.playability === 'preview' ? <button type="button" className="badge preview" data-tip={t('Trouver ce titre en entier')} onClick={() => findFull(x)}>{t('Extrait')}</button> : <Badge p={x.playability} />}<ArtistLinks t={x} /></small>}</div><span ref={heart}><IconBtn label={p.liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés'} hint={sc['like']} active={p.liked} className="heart" onClick={() => { if (!p.liked && heart.current) burst(heart.current); cmd({ type: 'likeCurrent' }); }}><Heart size={19} fill={p.liked ? 'currentColor' : 'none'} /></IconBtn></span></> : <span className="muted idle">{t('Cherche un titre pour commencer')}</span>}</div>
    <PlayControls size={46} />
    <div className="pl-right">
      <IconBtn label="Son, vitesse, minuteur et scènes" className="opt" active={eq || changed || p.sleep.mode !== 'off' || p.rate !== 1 || p.loop.a != null} onClick={(e) => openMenu(e, extraMenu())}><SlidersHorizontal size={18} /></IconBtn>
      <IconBtn label="Paroles" hint={sc['lyrics']} active={tab === 'lyrics'} onClick={() => panel('lyrics')}><MicVocal size={18} /></IconBtn><IconBtn label="File d’attente" className="to-queue" hint={sc['queue']} active={tab === 'queue'} onClick={() => panel('queue')}><ListMusic size={19} /></IconBtn>
      <IconBtn label="Sortie audio" className="opt" active={!!out} onClick={(e) => openMenu(e, devices.length ? devices.map((d) => ({ label: d.label, checked: d.id === out, icon: <MonitorSpeaker size={16} />, run: () => saveSettings({ outputDevice: d.id }) })) : [{ label: 'Aucune sortie détectée', disabled: true }])}><MonitorSpeaker size={18} /></IconBtn>
      <Volume /><IconBtn label="Widget Pulse" hint={sc['widget']} active={wid} onClick={() => void act(api('widget.toggle', {}))}><PictureInPicture2 size={18} /></IconBtn><IconBtn label="Plein écran" hint={sc['fullscreen']} onClick={() => setFullscreen(true)}><Expand size={18} /></IconBtn></div>
  </footer>;
}
