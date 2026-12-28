import { useEffect, useRef, useState } from 'react';
import { Columns2, Ellipsis, Heart, Image, ListMusic, MicVocal, Minimize2, MonitorUp, Sparkles, Tv, WandSparkles } from 'lucide-react';
import { SCENES, type Settings } from '@shared/types';
import { formatTime } from '@shared/text';
import { act, cmd, go, openMenu, saveSettings, setFullscreen, useStore } from '../lib/store';
import { api } from '../lib/api';
import { useSecond } from '../lib/clock';
import { useT } from '../lib/i18n';
import { SCENE_NAMES } from '../gfx/looks';
import { burst } from '../gfx/motion';
import { Art, Badge, IconBtn } from './ui';
import { LyricsTools, LyricsView } from './lyrics';
import { extraMenu, PlayControls, Timeline, Volume } from './shell';
import { useBeat, Visual } from './visuals';

const LAYOUTS: [Settings['fullscreen']['layout'], string, React.ReactNode][] = [['split', 'Pochette et paroles', <Columns2 key="1" size={17} />], ['cover', 'Scène seule', <Image key="2" size={17} />], ['lyrics', 'Paroles seules', <MicVocal key="3" size={17} />], ['tv', 'Salon sur téléviseur', <Tv key="4" size={17} />]];
/** Scènes dont le sujet occupe le centre : la pochette ne le recouvre pas. */
const CENTRED = new Set(['vinyl', 'saiko', 'eclipse', 'dust']);
/** Mode immersif. `solo` : fenêtre du second écran, sans commande de sortie du plein écran. */
export function Fullscreen({ solo }: { solo?: boolean }) {
  const t = useT(), f = useStore((s) => s.settings.fullscreen), tuning = useStore((s) => s.settings.visual.tuning), p = useStore((s) => s.player), mini = useStore((s) => s.settings.widget.miniVideo), q = useStore((s) => s.queue), ly = useStore((s) => s.lyrics), room = useStore((s) => s.social.room), hide = useStore((s) => s.settings.streamer), x = p.item?.track, [idle, setIdle] = useState(false), timer = useRef(0), root = useRef<HTMLDivElement>(null), beat = useRef<HTMLDivElement>(null);
  useBeat(beat);
  useEffect(() => { const wake = (): void => { setIdle(false); clearTimeout(timer.current); timer.current = window.setTimeout(() => setIdle(true), 2800); }; wake(); addEventListener('pointermove', wake); addEventListener('keydown', wake); root.current?.focus(); return () => { clearTimeout(timer.current); removeEventListener('pointermove', wake); removeEventListener('keydown', wake); }; }, []);
  const hasLyrics = ly?.status !== 'none' && ly?.status !== 'error' && ly?.lyrics?.kind !== 'instrumental', video = p.official && !solo && !mini, layout = f.layout === 'split' && !hasLyrics ? 'cover' : f.layout, next = [...q.manual, ...q.upcoming].slice(0, 4), scene = f.scene, mid = CENTRED.has(scene) && !video, wide = layout === 'split' || (layout === 'tv' && hasLyrics), shift: [number, number, number] = !mid ? [0, 0, 1] : wide ? [-0.44, 0.115, 1.3] : layout === 'cover' ? [0, 0.1, 1.24] : [0, 0, 1];
  const scenes = SCENES.filter((k) => tuning[k].on || k === scene);
  return <div className={`fs ${layout} ${scene} ${mid ? 'centred' : ''} ${idle && p.status === 'playing' ? 'idle' : ''}`} ref={root} tabIndex={-1} role="dialog" aria-label={t('Plein écran')} onDoubleClick={(e) => { if (e.target === e.currentTarget && !solo) setFullscreen(false); }}>
    <Visual id={scene} className="fs-bg" pointer shift={shift} /><div className="fs-shade" />
    <header className="fs-top hidey"><div className="scenes" role="radiogroup" aria-label={t('Effet visuel')}>{scenes.map((k) => <button type="button" key={k} role="radio" aria-checked={scene === k} className={scene === k ? 'on' : ''} data-tip={t(SCENE_NAMES[k][1])} onClick={() => saveSettings({ fullscreen: { scene: k } })}>{SCENE_NAMES[k][0]}</button>)}</div><span className="grow" /><LyricsTools /><span className="fs-l">{LAYOUTS.map(([k, l, i]) => <IconBtn key={k} label={l} active={f.layout === k} onClick={() => saveSettings({ fullscreen: { layout: k } })}>{i}</IconBtn>)}</span>{!solo && <><IconBtn label="Studio visuel" onClick={() => { setFullscreen(false); go({ page: 'visuals', id: scene }); }}><Sparkles size={17} /></IconBtn><IconBtn label="Afficher sur le second écran" onClick={() => void act(api('stage.toggle', {}))}><MonitorUp size={17} /></IconBtn></>}<IconBtn label={solo ? 'Fermer la scène' : 'Quitter le plein écran'} hint="Échap" onClick={() => (solo ? void api('stage.toggle', { show: false }) : setFullscreen(false))}><Minimize2 size={18} /></IconBtn></header>
    <div className="fs-body">{layout !== 'lyrics' && <div className="fs-left" ref={beat}>{video ? <div className="fs-video" data-official /> : mid ? <span className="fs-gap" /> : <Art key={x?.artwork} url={x?.artwork} title={x?.title ?? 'MayouWave'} className="fs-art" />}<div className="fs-title" key={x?.id}><h1>{x?.title ?? t('Rien en lecture')}</h1><p>{x && <Badge p={x.playability} />}{x?.artist}</p></div>{layout === 'tv' && <Tvbar next={next.map((n) => n.track.title)} room={room ? (hide ? room.name : `${room.name} · ${room.code}`) : null} />}</div>}{(layout === 'split' || layout === 'lyrics' || (layout === 'tv' && hasLyrics)) && <div className="fs-right">{video && layout === 'lyrics' && <div className="fs-video small" data-official />}<LyricsView big /></div>}</div>
    <footer className="fs-ctl hidey"><Timeline /><div className="fs-row"><span className="s1"><IconBtn label={p.liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés'} active={p.liked} className="heart" onClick={(e) => { if (!p.liked) burst(e.currentTarget as Element); cmd({ type: 'likeCurrent' }); }}><Heart size={21} fill={p.liked ? 'currentColor' : 'none'} /></IconBtn>{next[0] && <small><ListMusic size={14} />{t('Ensuite : {x}', { x: next[0].track.title })}</small>}</span><PlayControls size={56} /><span className="s2"><IconBtn label="Son, vitesse, minuteur et scènes" onClick={(e) => openMenu(e, extraMenu())}>{solo ? <Ellipsis size={18} /> : <WandSparkles size={18} />}</IconBtn><Volume /></span></div></footer></div>;
}
function Tvbar({ next, room }: { next: string[]; room: string | null }) { const t = useT(), s = useSecond(), d = useStore((x) => x.player.durationMs); return <div className="tvbar"><div className="meter tall"><i style={{ width: `${d ? (s / d) * 100 : 0}%` }} /></div><time>{formatTime(s)} / {formatTime(d)}</time>{room && <p>{t('Rejoins le salon {x}', { x: room })}</p>}{next.length > 0 && <><small>{t('À suivre')}</small><ol>{next.map((n, i) => <li key={i}>{n}</li>)}</ol></>}</div>; }
