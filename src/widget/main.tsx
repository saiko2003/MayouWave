import '@fontsource-variable/geologica/full.css';
import '../renderer/base.css';
import './widget.css';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppWindow, AudioLines, ChevronDown, ChevronUp, Ellipsis, Gamepad2, Heart, Leaf, ListMusic, Lock, LockOpen, Maximize2, MicVocal, Minimize2, Monitor, MousePointerClick, PictureInPicture, PictureInPicture2, Pin, PinOff, SkipBack, SkipForward, SwatchBook, Volume1, Volume2, VolumeX, X } from 'lucide-react';
import type { Settings, Track, WidgetFormat, WidgetPane } from '@shared/types';
import { earOf, filmShape, PAD, reach, shapeOf, WIDGET, WIDGET_STYLES, type Anchor } from '@shared/widget';
import { activeLine } from '@shared/lyrics';
import { formatTime } from '@shared/text';
import { act, cmd, init, saveSettings, useStore } from '../renderer/lib/store';
import { api, on } from '../renderer/lib/api';
import { position, useFrame, useSecond } from '../renderer/lib/clock';
import { glow, mix, usePalette } from '../renderer/lib/color';
import { useT } from '../renderer/lib/i18n';
import { burst } from '../renderer/gfx/motion';
import { Art, Bars, PlayGlyph, Slider, Spinner } from '../renderer/components/ui';
import { fit, levels, useAnalysed, useLevels, useReduced, Visual } from '../renderer/components/visuals';
import { paintWords } from '../renderer/components/lyrics';
import { albumKey } from '../renderer/components/tracks';
import { PROFILES } from '../renderer/gfx/looks';
import { OFFICIAL, useOfficialLink } from '../renderer/lib/official';
import { Skin, type Look } from './skin';

/** Texte sur une ligne. Trop long, il défile doucement au lieu de pousser le reste hors de la carte. */
function Line({ text, tag: Tag = 'b' }: { text: string; tag?: 'b' | 'small' }) {
  const box = useRef<HTMLElement>(null), [over, setOver] = useState(0);
  useLayoutEffect(() => { const el = box.current; if (!el) return; const measure = (): void => { const i = el.firstElementChild as HTMLElement, n = Math.ceil(i.scrollWidth - el.clientWidth); setOver(n > 2 ? n : 0); }; measure(); const ro = new ResizeObserver(measure); ro.observe(el); void document.fonts.ready.then(measure); return () => ro.disconnect(); }, [text]);
  return <Tag ref={box as never} className={`line ${over ? 'long' : ''}`} title={over ? text : undefined}><span style={over ? { '--over': `${-over - 4}px`, '--secs': `${Math.min(26, 7 + over / 14)}s` } as CSSProperties : undefined}>{text}</span></Tag>;
}
/** Lecteur officiel accueilli par le widget : visible en entier, sans rien devant. */
function FilmFrame({ x, y, vw, vh }: { x: number; y: number; vw: number; vh: number }) { const f = useRef<HTMLIFrameElement>(null), t = useT(); useOfficialLink(f); return <div className="film" style={{ left: x, top: y, width: vw, height: vh }}><iframe ref={f} src={`${OFFICIAL}/official.html`} title={t('Lecteur officiel')} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" /></div>; }

const set = (widget: Partial<Settings['widget']>) => saveSettings({ widget });
const B = ({ label, children, onClick, on, off, cls = '' }: { label: string; children: ReactNode; onClick: (e: React.MouseEvent) => void; on?: boolean; off?: boolean; cls?: string }) => { const t = useT(); return <button type="button" className={`wb ${on ? 'on' : ''} ${cls}`} title={t(label)} aria-label={t(label)} aria-pressed={on} disabled={off} onClick={onClick}>{children}</button>; };

/** Remplace un contenu en fondu : l'ancien sort en glissant pendant que le nouveau entre. */
function Swap({ k, children, className }: { k: string; children: ReactNode; className: string }) {
  const [old, setOld] = useState<{ k: string; n: ReactNode } | null>(null), prev = useRef({ k, n: children });
  if (prev.current.k !== k) { const p = prev.current; prev.current = { k, n: children }; queueMicrotask(() => setOld(p)); } else prev.current.n = children;
  useEffect(() => { if (!old) return; const t = setTimeout(() => setOld(null), 420); return () => clearTimeout(t); }, [old]);
  return <span className={`swap ${className}`}>{old && <span key={old.k} className="out" aria-hidden>{old.n}</span>}<span key={k} className={old ? 'in' : ''}>{children}</span></span>;
}
function PlayBtn({ size }: { size: number }) { const s = useStore((x) => x.player.status), busy = s === 'loading' || s === 'buffering', on = s === 'playing' || busy, can = useStore((x) => !!x.player.item || x.player.hasNext), t = useT(); return <button type="button" className="wplay" disabled={!can} style={{ width: size, height: size }} aria-label={t(on ? 'Pause' : 'Lecture')} title={t(on ? 'Pause' : 'Lecture')} onClick={() => cmd({ type: 'toggle' })}>{busy ? <Spinner size={size * 0.46} /> : <PlayGlyph on={on} size={size * 0.52} />}</button>; }
function Like() { const liked = useStore((s) => s.player.liked), id = useStore((s) => s.player.item?.track.id); return <B label={liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés'} cls={`heart ${liked ? 'full' : ''}`} on={liked} off={!id} onClick={(e) => { if (!liked) burst(e.currentTarget, undefined, 14); cmd({ type: 'likeCurrent' }); }}><Heart size={16} fill={liked ? 'currentColor' : 'none'} /></B>; }
const Prev = () => <B label="Précédent" off={!useStore((s) => s.player.hasPrev)} onClick={() => cmd({ type: 'prev' })}><SkipBack size={17} fill="currentColor" /></B>;
const Next = () => <B label="Suivant" off={!useStore((s) => s.player.hasNext)} onClick={() => cmd({ type: 'next' })}><SkipForward size={17} fill="currentColor" /></B>;
function openAlbum(t: Track | undefined): void { void api('app.window', { action: 'show' }).then(() => { const k = t && albumKey(t); if (k) void api('widget.navigate', { page: 'album', id: k }); }); }
function Cover({ d, track, round, spin }: { d: number; track: Track | undefined; round?: boolean; spin?: boolean }) {
  const t = useT();
  return <div className={`cov ${round ? 'rd' : ''} ${spin ? 'spin' : ''}`} style={{ width: d, height: d }} role="button" tabIndex={0} title={t('Double-clic : ouvrir l’album')} aria-label={t('Ouvrir l’album')} onDoubleClick={() => openAlbum(track)} onKeyDown={(e) => { if (e.key === 'Enter') openAlbum(track); }}><Swap k={track?.artwork ?? track?.id ?? 'none'} className="cover"><Art url={track?.artwork} title={track?.title ?? '♪'} round={!!round} /></Swap></div>;
}
function Seek() {
  const p = useStore((s) => s.player), ref = useRef<HTMLDivElement>(null), [drag, setDrag] = useState<number | null>(null), [hov, setHov] = useState<number | null>(null), sec = useSecond(), t = useT(), d = p.durationMs;
  const put = (): void => { const el = ref.current, v = (d ? Math.min(1, position() / d) : 0).toFixed(3); if (el && drag == null && el.style.getPropertyValue('--p') !== v) el.style.setProperty('--p', v); }; // Un écart invisible ne relance pas la mise en page.
  useFrame(put, p.status === 'playing', 15);
  useEffect(put);
  const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  return <div className="seek"><time>{p.item ? formatTime(drag != null ? drag * d : sec) : '–:––'}</time><div ref={ref} className={`bar ${drag != null ? 'drag' : ''}`} role="slider" tabIndex={p.seekable ? 0 : -1} aria-label={t('Position dans le titre')} aria-valuemin={0} aria-valuemax={Math.round(d / 1000)} aria-valuenow={Math.round(sec / 1000)} aria-valuetext={formatTime(sec)}
    onPointerDown={(e) => { if (e.button || !p.seekable || !d) return; e.currentTarget.setPointerCapture(e.pointerId); const v = at(e); setDrag(v); e.currentTarget.style.setProperty('--p', String(v)); }} onPointerMove={(e) => { const v = at(e); setHov(v); if (drag != null) { setDrag(v); e.currentTarget.style.setProperty('--p', String(v)); } }} onPointerLeave={() => setHov(null)} onPointerUp={() => { if (drag != null) { cmd({ type: 'seek', ms: drag * d }); setTimeout(() => setDrag(null), 60); } }} onPointerCancel={() => setDrag(null)}
    onKeyDown={(e) => { const x = e.key === 'ArrowRight' ? 5000 : e.key === 'ArrowLeft' ? -5000 : 0; if (x) { e.preventDefault(); cmd({ type: 'seek', ms: Math.max(0, position() + x) }); } }}><i className="rail"><i className="fill" /></i><i className="knob" />{hov != null && d > 0 && <span className="preview" style={{ left: `${Math.max(6, Math.min(94, hov * 100))}%` }}>{formatTime(hov * d)}</span>}</div><time>{p.item?.track.live ? t('Direct') : d ? formatTime(d) : '–:––'}</time></div>;
}
/** Deux rubans qui se croisent, tracés avec le vrai spectre du morceau. */
function Ribbon({ look, big }: { look: Look; big?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), v = useRef<number[]>(Array<number>(24).fill(0)), on = useAnalysed(), still = useRef(0);
  const draw = (now: number) => {
    const c = ref.current; if (!c || !c.clientWidth) return; const a = v.current; let sum = 0;
    for (let i = 0; i < 24; i++) { const x = on ? levels.v.bands[i * 2] ?? 0 : 0; a[i]! += (x - a[i]!) * (x > a[i]! ? 0.5 : 0.14); sum += a[i]!; } if (!on && sum < 0.05) { a.fill(0); if (still.current++ > 1) return; } else still.current = 0;
    const g = fit(c), W = c.clientWidth, H = c.clientHeight, m = H / 2;
    const line = (sgn: number, col: string, w: number, al: number, ph: number) => { g.strokeStyle = col; g.lineWidth = w; g.globalAlpha = al; g.lineCap = 'round'; g.beginPath(); for (let x = 0; x <= W; x += 2) { const u = x / W, i = u * 23, k = Math.floor(i), e = a[k]! + ((a[Math.min(23, k + 1)] ?? 0) - a[k]!) * (i - k), y = m + sgn * Math.sin(u * (big ? 22 : 13) + now / 240 + ph) * e * m * 0.92 * Math.sin(u * Math.PI) ** 0.6; if (x) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); };
    line(1, look.c2, 1.6, 0.8, 1.3); line(-1, look.c1, 2, 1, 0); line(0.5, look.hi, 1.2, 0.8, 2.6); g.globalAlpha = 1;
  };
  useFrame(draw, !look.reduced, look.game ? 30 : 60); useEffect(() => { still.current = 0; draw(performance.now()); });
  return <canvas ref={ref} className="ribbon" aria-hidden />;
}
function Options({ close, w, few, film, attach }: { close: () => void; w: Settings['widget']; few: boolean; film: boolean; attach?: boolean | undefined }) {
  const cap = w.format === 'capsule', next = () => set({ style: WIDGET_STYLES[(WIDGET_STYLES.indexOf(w.style) + 1) % WIDGET_STYLES.length]! });
  return <div className={`options ${few ? 'few' : ''}`} role="menu"><B label="Fermer les options" onClick={close}><ChevronDown size={18} /></B><B label="Changer d’apparence" onClick={next}><SwatchBook size={17} /></B>{!few && <><B label="Toujours au-dessus" on={w.alwaysOnTop} onClick={() => set({ alwaysOnTop: !w.alwaysOnTop })}>{w.alwaysOnTop ? <Pin size={17} /> : <PinOff size={17} />}</B><B label="Mode jeu" on={w.gameMode} onClick={() => set({ gameMode: !w.gameMode })}><Gamepad2 size={18} /></B><B label="Variante sobre" on={w.sober} onClick={() => set({ sober: !w.sober })}><Leaf size={17} /></B><B label="Laisser passer les clics" on={w.clickThrough} onClick={() => { close(); set({ clickThrough: true }); }}><MousePointerClick size={17} /></B><B label="Déplacer sur l’écran suivant" onClick={() => void act(api('widget.display', { next: true }))}><Monitor size={17} /></B></>}
    {attach && !film && <B label="Rattacher la vidéo au widget" onClick={() => { close(); set({ videoDetached: false }); }}><PictureInPicture size={17} /></B>}<B label="Verrouiller la position" on={w.locked} onClick={() => set({ locked: !w.locked })}>{w.locked ? <Lock size={16} /> : <LockOpen size={16} />}</B>{film ? null : !cap ? <B label="Format capsule" onClick={() => { close(); set({ format: 'capsule' }); }}><Minimize2 size={17} /></B> : <B label="Format compact" onClick={() => { close(); set({ format: 'compact' }); }}><Maximize2 size={16} /></B>}<B label="Ouvrir MayouWave" onClick={() => void api('app.window', { action: 'show' })}><AppWindow size={17} /></B><B label="Fermer le widget" onClick={() => void api('widget.toggle', { show: false })}><X size={18} /></B></div>;
}
function Lines() {
  const st = useStore((s) => s.lyrics), has = useStore((s) => !!s.player.item), t = useT(), box = useRef<HTMLDivElement>(null), [cur, setCur] = useState(-1), ly = st?.lyrics, synced = ly?.kind === 'word' || ly?.kind === 'line', off = st?.offsetMs ?? 0, playing = useStore((s) => s.player.status === 'playing');
  useEffect(() => setCur(-1), [st?.trackId]);
  const upd = () => { if (!ly || !synced) return; const ms = position() - off, i = activeLine(ly.lines, ms); if (i !== cur) setCur(i); paintWords(box.current?.querySelector<HTMLElement>('.l1 .words') ?? null, ly.lines[i], ms, true); };
  useFrame(upd, synced && playing, 30);
  useEffect(upd);
  const l = synced ? ly.lines[cur] : undefined, n = synced ? ly.lines.slice(cur + 1).find((x) => x.text) : undefined;
  if (!synced) return <p className="wl none">{!has ? t('Rien en lecture') : !st || st.status === 'loading' ? t('Recherche des paroles…') : ly?.kind === 'instrumental' ? t('Morceau instrumental.') : ly ? t('Paroles sans synchronisation, à lire dans MayouWave.') : t('Aucune parole pour ce titre.')}</p>;
  return <div className="wl" ref={box}><p key={cur} className="l1 active">{l?.words ? <span className="words">{l.words.map((w, k) => <span key={k}>{w.text}</span>)}</span> : l?.text || '♪'}</p><p className="l2">{n?.text ?? ''}</p></div>;
}
function Pane({ pane, look }: { pane: WidgetPane; look: Look }) {
  const t = useT(), q = useStore((s) => s.queue), vol = useStore((s) => (s.player.muted ? 0 : s.player.volume)), scene = useStore((s) => s.settings.fullscreen.scene), next = [...q.manual, ...q.upcoming], tabs: [WidgetPane, string, ReactNode][] = [['lyrics', 'Paroles', <MicVocal key="l" size={16} />], ['queue', 'File', <ListMusic key="q" size={16} />], ['visual', 'Visualisation', <AudioLines key="v" size={16} />]];
  return <div className="pane"><div className={`pane-c p-${pane}`}>{pane === 'lyrics' ? <Lines /> : pane === 'visual' ? (look.game || look.sober ? <Ribbon look={look} big /> : <div className="scn"><img src={`/scenes/${scene}.webp`} alt="" /><Visual id={scene} scale={0.8} fps={60} /></div>) : <ul>{q.current && <li className="cur"><Art url={q.current.track.artwork} title={q.current.track.title} size={34} /><span className="txt"><b>{q.current.track.title}</b><small>{q.current.track.artist}</small></span><Bars /></li>}{next.slice(0, 30).map((i) => <li key={i.uid}><button type="button" onClick={() => cmd({ type: 'jump', uid: i.uid })}><Art url={i.track.artwork} title={i.track.title} size={34} /><span className="txt"><b>{i.track.title}</b><small>{i.track.artist}</small></span></button></li>)}{!next.length && <li className="muted">{t('Rien après ce titre.')}</li>}</ul>}</div>
    <div className="pane-f"><B label={vol ? 'Couper le son' : 'Rétablir le son'} onClick={() => cmd({ type: 'mute' })}>{vol === 0 ? <VolumeX size={16} /> : vol < 0.5 ? <Volume1 size={16} /> : <Volume2 size={16} />}</B><Slider label={t('Volume')} value={vol} step={0.01} format={(v) => `${Math.round(v * 100)} %`} onChange={(v) => cmd({ type: 'volume', v })} /><span className="grow" />{tabs.map(([k, l, i]) => <B key={k} label={l} on={pane === k} onClick={() => set({ pane: k })}>{i}</B>)}</div></div>;
}
/** Titre gravé autour du disque, qui tourne avec lui. */
function Engraved({ r, text }: { r: number; text: string }) { const s = text.toUpperCase().slice(0, 46), fill = `${s}   ✦   `.repeat(Math.max(1, Math.round(74 / (s.length + 7)))); return <svg className="engr" viewBox={`${-r} ${-r} ${r * 2} ${r * 2}`} width={r * 2} height={r * 2} aria-hidden><defs><path id="gr" d={`M0 ${-r * 0.8}a${r * 0.8} ${r * 0.8} 0 1 1 -.01 0`} /></defs><text textLength={r * 0.8 * 6.24} lengthAdjust="spacing"><textPath href="#gr">{fill}</textPath></text></svg>; }

function Widget() {
  const s = useStore((x) => x.settings), w = s.widget, p = useStore((x) => x.player), tr = p.item?.track, t = useT(), [pa, pb] = usePalette(tr?.artwork), reduced = useReduced(), [hover, setHover] = useState(false), [opt, setOpt] = useState(false), [vol, setVol] = useState<number | null>(null), [anchor, setAnchor] = useState<Anchor>({ x: 'right', y: 'bottom' }), [ann, setAnn] = useState(false), [near, setNear] = useState(false), card = useRef<HTMLDivElement>(null), dragging = useRef(false), inside = useRef(true), volT = useRef(0), last = useRef<string | undefined>(undefined), theme = s.themes.find((x) => x.id === s.themeId) ?? s.themes[0]!;
  useLevels(p.status === 'playing' && p.analysis);
  // Deux nuances de la pochette, mêlées à l'accent. Calculées seulement quand l'illustration change.
  const cover = s.accent === 'cover' && tr?.artwork, look: Look = { c1: glow(mix(cover ? pa : theme.accent, theme.accent, 0.4)), c2: mix(cover ? pb : theme.accent, theme.accent, 0.45), hi: theme.highlight, soft: theme.accentSoft, sober: w.sober, game: w.gameMode, reduced, solid: w.solid, fps: PROFILES[s.gfx ?? 'high'].fps }, st = w.style, G = WIDGET[st];
  useEffect(() => { void api('widget.anchor').then((a) => a && setAnchor(a)); return on<Anchor>('widget', setAnchor); }, []);
  useEffect(() => { document.documentElement.classList.toggle('reduced', s.reduceMotion === 'on'); document.documentElement.classList.toggle('full-motion', s.reduceMotion === 'off'); document.documentElement.classList.toggle('hc', s.highContrast); document.documentElement.lang = s.language; }, [s.reduceMotion, s.highContrast, s.language]);
  // Au changement de titre, une capsule s'ouvre quelques secondes puis se referme.
  useEffect(() => { const id = tr?.id, first = last.current === undefined; last.current = id ?? ''; if (first || !id || !w.announce || w.gameMode || w.format !== 'capsule' || p.status === 'paused') return; setAnn(true); const x = setTimeout(() => setAnn(false), 3600); return () => { clearTimeout(x); setAnn(false); }; }, [tr?.id]);
  // Les formes trop petites pour des boutons s'ouvrent sous le pointeur, avec un court délai.
  const wants = hover || w.keyboard; useEffect(() => { const x = setTimeout(() => setNear(wants), wants ? 110 : 420); return () => clearTimeout(x); }, [wants]);
  useEffect(() => {
    // La marge transparente ne doit jamais voler un clic au jeu placé dessous.
    const tell = (v: boolean) => { if (v !== inside.current) { inside.current = v; void api('widget.pointer', { inside: v }); } if (!v) setHover(false); };
    const move = (e: MouseEvent) => { const r = card.current?.getBoundingClientRect(); if (!r) return; const v = dragging.current || (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom); tell(v); if (v) setHover(true); }, leave = () => { if (!dragging.current) tell(false); };
    window.addEventListener('mousemove', move); document.addEventListener('mouseleave', leave);
    return () => { window.removeEventListener('mousemove', move); document.removeEventListener('mouseleave', leave); };
  }, []);
  const down = (e: React.PointerEvent) => { if (e.button || w.locked || (e.target as HTMLElement).closest('button, [role=slider], .slider, .pane-c.p-queue, .options, .rz')) return; dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); void api('widget.drag', { phase: 'start' }); }, up = () => { if (dragging.current) { dragging.current = false; void api('widget.drag', { phase: 'end' }); } };
  const wheel = (e: React.WheelEvent) => { if ((e.target as HTMLElement).closest('.pane-c.p-queue')) return; if (e.ctrlKey) { set({ scale: Math.round(Math.max(0.7, Math.min(2, w.scale + (e.deltaY < 0 ? 0.05 : -0.05))) * 100) / 100 }); return; } const v = Math.round(Math.max(0, Math.min(1, (vol ?? p.volume) + (e.deltaY < 0 ? 0.05 : -0.05))) * 100) / 100; setVol(v); cmd({ type: 'volume', v }); clearTimeout(volT.current); volT.current = window.setTimeout(() => setVol(null), 900); };
  // Poignée de taille : la distance parcourue devient une échelle, le coin opposé ne bouge pas.
  const size = useRef<{ x: number; y: number; s: number; at: number } | null>(null), rz = { onPointerDown: (e: React.PointerEvent) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); size.current = { x: e.screenX, y: e.screenY, s: w.scale, at: 0 }; }, onPointerMove: (e: React.PointerEvent) => { const q = size.current; if (!q || performance.now() - q.at < 40) return; q.at = performance.now(); const z = anchor.film ? filmShape(st, q.s, w.miniVideo) : shapeOf(st, w.format), dx = (e.screenX - q.x) * (anchor.x === 'right' ? -1 : 1), dy = (e.screenY - q.y) * (anchor.y === 'bottom' ? -1 : 1), v = Math.round(Math.max(0.7, Math.min(2, q.s + (dx / z.w + dy / z.h) / 1.4)) * 100) / 100; if (v !== w.scale) set({ scale: v }); }, onPointerUp: () => { size.current = null; } };
  const film = anchor.film ? filmShape(st, w.scale, w.miniVideo) : null, open = !film && w.format === 'expanded', eff: WidgetFormat = w.format === 'capsule' && (ann || (G.grow && (near || opt))) ? 'compact' : w.format, big = !!film || eff !== 'capsule', z = film ?? shapeOf(st, eff), ex = reach(w, !!film), id = tr?.id ?? 'none', round = st === 'vinyl' && !open && !film;
  const title = <Swap k={id} className="ttl"><Line text={tr?.title ?? t('Rien en lecture')} /><small className={p.error ? 'err' : ''}>{p.error ? t(p.error.message) : tr?.artist ?? t('Lance un titre depuis MayouWave')}</small></Swap>, short = <Swap k={id} className="cap-t"><Line text={tr?.title ?? 'MayouWave'} />{(st === 'neon' || st === 'gaming') && <small>{tr?.artist}</small>}</Swap>;
  // Les outils n'apparaissent qu'au survol : au repos, toute la place est au titre.
  const tools = <span className="tools">{!film && w.format !== 'capsule' && <B label={open ? 'Revenir au compact' : 'Agrandir'} onClick={() => set({ format: open ? 'compact' : 'expanded' })}>{open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</B>}<B label="Options" onClick={() => setOpt(!opt)}><Ellipsis size={18} /></B></span>;
  const videoSize = <B label={w.miniVideo ? 'Grande vidéo' : 'Vidéo mini'} onClick={() => set({ miniVideo: !w.miniVideo })}>{w.miniVideo ? <Maximize2 size={16} /> : <Minimize2 size={16} />}</B>;
  const seekRow = <div className="srow"><Seek /><B label="Détacher la vidéo" onClick={() => set({ videoDetached: true })}><PictureInPicture2 size={15} /></B></div>;
  const volume = vol != null && <em className="vol-tip">{Math.round(vol * 100)} %</em>, disc = st === 'glass' || st === 'neon', spin = p.status === 'playing', flat = st === 'minimal' || st === 'island';
  const body = opt && !film ? <Options close={() => setOpt(false)} w={w} few={!big || round} film={false} attach={anchor.attach} />
    : film ? <div className={`fbar ${w.miniVideo ? 'mini' : ''}`} style={{ height: film.bar, paddingInline: film.x + 2 }}>{opt ? <Options close={() => setOpt(false)} w={w} few={false} film /> : w.miniVideo ? <><div className="hd">{title}</div><div className="frow"><Prev /><PlayBtn size={34} /><Next />{videoSize}<B label="Options" onClick={() => setOpt(true)}><Ellipsis size={18} /></B></div>{seekRow}</> : <><div className="frow">{st === 'vinyl' ? <span className="hole" /> : <Cover d={46} track={tr} round={disc || st === 'saiko'} spin={(disc || st === 'saiko') && spin} />}<div className="hd">{title}</div><Like /><Prev /><PlayBtn size={38} /><Next />{videoSize}<B label="Options" onClick={() => setOpt(true)}><Ellipsis size={18} /></B></div>{seekRow}</>}</div>
    : st === 'saiko' ? (big ? <div className="sk" style={{ paddingTop: earOf(true) + 15 }}><div className="sk-top"><Like /><Prev /><Cover d={86} track={tr} round spin={spin} /><Next /><B label="Options" onClick={() => setOpt(!opt)}><Ellipsis size={18} /></B></div><B label={open ? 'Revenir au compact' : 'Agrandir'} cls="sk-more" onClick={() => set({ format: open ? 'compact' : 'expanded' })}>{open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</B>{title}<Seek /><span className={`sk-play ${spin ? '' : 'show'}`} style={{ top: earOf(true) + 15 + 22 }}><PlayBtn size={42} /></span></div> : <div className="sk mini" style={{ paddingTop: earOf(false) + 14 }}><Cover d={70} track={tr} round spin={spin} /></div>)
    : round ? (big ? <><Engraved r={97} text={`${tr?.title ?? 'MayouWave'} — ${tr?.artist ?? 'Pulse'}`} /><div className="vn">{title}<div className="ctl"><Prev /><PlayBtn size={40} /><Next /></div><div className="ctl sm"><Like />{w.format !== 'capsule' && <B label="Agrandir" onClick={() => set({ format: 'expanded' })}><ChevronDown size={18} /></B>}<B label="Options" onClick={() => setOpt(!opt)}><Ellipsis size={18} /></B></div></div></> : null)
    : st === 'vinyl' ? <div className="slv"><Cover d={120} track={tr} /><div className="info"><div className="hd">{title}{tools}</div><div className="ctl"><Prev /><PlayBtn size={38} /><Next /><span className="grow" /><Like /></div><Seek /></div></div>
    : st === 'island' && !big ? <div className="isl"><Cover d={26} track={tr} round /><Swap k={id} className="cap-t"><Line text={tr?.title ?? 'MayouWave'} /></Swap><span className="sat"><PlayBtn size={40} /></span></div>
    : !big ? <div className="cap"><Cover d={st === 'gaming' || st === 'minimal' ? 30 : 42} track={tr} round={disc} spin={disc && spin} /><div className="hd">{short}<span className="tools"><Like /><Prev /></span></div><PlayBtn size={st === 'gaming' || st === 'minimal' ? 30 : 36} /><Next /></div>
    : <div className="headzone" style={{ height: shapeOf(st, 'compact').h }}><Cover d={st === 'minimal' ? 54 : st === 'island' ? 64 : 90} track={tr} round={disc} spin={disc && spin} /><div className="info"><div className="hd">{title}{tools}</div><div className="ctl"><Prev /><PlayBtn size={flat ? 34 : 38} /><Next />{!flat && <><span className="spec">{p.analysis && <Ribbon look={look} />}</span><Like /></>}</div>{st !== 'minimal' && <Seek />}</div></div>;
  useLayoutEffect(() => { card.current?.style.setProperty('--h', `${z.h}px`); }, [z.h]);
  const place: CSSProperties = anchor.x === 'center' ? { left: 0, right: 0, justifyContent: 'center' } : { [anchor.x]: PAD + ex.w };
  return <div className="stage" style={{ ...place, [anchor.y]: PAD + ex.h }}><div style={{ zoom: w.scale }}>
    <div ref={card} className={`w ${w.format} s-${st} ${big ? 'big' : 'small'} ${open ? 'open' : ''} ${hover || w.keyboard ? 'hover' : ''} ${w.gameMode ? 'game' : ''} ${w.solid ? 'solid' : ''} ${w.sober ? 'sober' : ''} ${w.locked ? 'locked' : ''} ${round ? 'round' : ''} ${film ? 'filmed' : ''}`} style={{ '--c1': look.c1, '--c2': look.c2, '--hi': look.hi, '--soft': look.soft, '--cover': look.c1 } as CSSProperties} onPointerDown={down} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onWheel={wheel} onContextMenu={(e) => { e.preventDefault(); setOpt((x) => !x); }} role="region" aria-label="MayouWave Pulse">
      <Skin style={st} z={z} big={big} open={open} film={film} look={look} art={tr?.artwork ?? null} id={id} card={card} hover={hover || opt} />
      {film && <FilmFrame {...film} />}<div className="face" key={`${st}-${film ? 'film' : eff}`}>{body}</div>{open && !opt && <Pane pane={w.pane} look={look} />}{volume}
      {!w.locked && big && !round && w.format !== 'capsule' && <i className={`rz ${anchor.x === 'right' ? 'l' : 'r'} ${anchor.y === 'bottom' ? 't' : 'b'}`} title={t('Redimensionner')} {...rz} />}
    </div></div></div>;
}
function App() { const ready = useStore((s) => s.ready); return ready ? <Widget /> : null; }
void init(false);
createRoot(document.getElementById('root')!).render(<App />);
