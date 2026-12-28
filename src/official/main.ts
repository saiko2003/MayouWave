/**
 * Lecteurs officiels YouTube (IFrame Player API), SoundCloud et Mixcloud (Widget API).
 * Page isolée sur mayou://official : elle ne reçoit que des commandes de lecture et ne voit rien d'autre de MayouWave.
 */
import type { OfficialCommand } from '@shared/types';

interface YPlayer { loadVideoById(o: { videoId: string; startSeconds: number }): void; cuePlaylist(o: { listType: string; list: string }): void; getPlaylist(): string[] | null; playVideo(): void; pauseVideo(): void; stopVideo(): void; seekTo(s: number, ahead: boolean): void; setVolume(v: number): void; unMute(): void; setPlaybackRate(r: number): void; getCurrentTime(): number; getDuration(): number; destroy(): void }
interface MEvent<A extends unknown[]> { on(f: (...a: A) => void): void }
interface MWidget { ready: Promise<unknown>; load(key: string, play: boolean): Promise<void>; play(): Promise<void>; pause(): Promise<void>; seek(s: number): Promise<boolean>; setVolume?(v: number): Promise<void>; getDuration(): Promise<number>; events: { progress: MEvent<[number, number]>; play: MEvent<[]>; pause: MEvent<[]>; ended: MEvent<[]>; error: MEvent<[]>; buffering: MEvent<[]> } }
interface SWidget { bind(e: string, f: (x: { currentPosition: number }) => void): void; load(url: string, o: Record<string, unknown>): void; play(): void; pause(): void; seekTo(ms: number): void; setVolume(v: number): void; getDuration(f: (ms: number) => void): void; getPosition(f: (ms: number) => void): void }
declare global { interface Window { YT?: { Player: new (el: string | HTMLElement, o: unknown) => YPlayer; loaded?: number }; onYouTubeIframeAPIReady?: () => void; Mixcloud?: { PlayerWidget: (el: HTMLIFrameElement) => MWidget & { ready: PromiseLike<MWidget> & { promise?: Promise<MWidget> } } }; SC?: { Widget: ((el: HTMLIFrameElement) => SWidget) & { Events: Record<string, string> } } } }

const HOST = 'mayou://app', stage = document.getElementById('stage')!;
const say = (e: Record<string, unknown>): void => parent.postMessage({ official: e }, HOST);
const script = (src: string): Promise<void> => new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = () => ok(); s.onerror = () => ko(new Error(src)); document.head.append(s); });

let playId = 0, service: 'youtube' | 'soundcloud' | 'mixcloud' | null = null, volume = 0.6, rate = 1, listing: string | null = null;
let yt: Promise<YPlayer> | null = null, sc: Promise<SWidget> | null = null, ytEl: HTMLDivElement | null = null, scEl: HTMLIFrameElement | null = null, scDur = 0, ytState = -1, mc: Promise<MWidget> | null = null, mcEl: HTMLIFrameElement | null = null, mcAt = 0, mcDur = 0;
const show = (s: typeof service): void => { service = s; if (ytEl) ytEl.hidden = s !== 'youtube'; if (scEl) scEl.hidden = s !== 'soundcloud'; if (mcEl) mcEl.hidden = s !== 'mixcloud'; };
const STATE: Record<number, string> = { [-1]: 'loading', 1: 'playing', 2: 'paused', 3: 'buffering' };

function youtube(): Promise<YPlayer> {
  return (yt ??= (async () => {
    const ready = new Promise<void>((r) => { window.onYouTubeIframeAPIReady = () => r(); });
    try { await script('https://www.youtube.com/iframe_api'); } catch (e) { yt = null; throw e; }
    await ready;
    ytEl = document.createElement('div'); ytEl.id = 'yt'; const slot = document.createElement('div'); ytEl.append(slot); stage.append(ytEl);
    return new Promise<YPlayer>((ok) => {
      const p = new window.YT!.Player(slot, { width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, enablejsapi: 1 }, events: {
        onReady: () => ok(p),
        onStateChange: (e: { data: number }) => {
          ytState = e.data;
          if (listing) { const ids = p.getPlaylist(); if (ids?.length) { say({ e: 'list', req: listing, ids }); listing = null; } return; }
          if (service !== 'youtube') return;
          if (e.data === 0) say({ e: 'ended', playId }); else if (STATE[e.data]) say({ e: 'status', playId, status: STATE[e.data], positionMs: p.getCurrentTime() * 1000, durationMs: p.getDuration() * 1000 });
        },
        onError: (e: { data: number }) => { if (listing) { say({ e: 'list', req: listing, ids: [] }); listing = null; } else say({ e: 'error', playId, code: e.data, message: 'youtube' }); },
      } });
    });
  })());
}
function soundcloud(url: string): Promise<SWidget> {
  return (sc ??= (async () => {
    try { await script('https://w.soundcloud.com/player/api.js'); } catch (e) { sc = null; throw e; }
    scEl = document.createElement('iframe'); scEl.id = 'sc'; scEl.allow = 'autoplay; encrypted-media';
    scEl.src = `https://w.soundcloud.com/player/?${new URLSearchParams({ url, auto_play: 'false', visual: 'true', show_comments: 'false', hide_related: 'true', color: '9900ff' })}`;
    stage.append(scEl);
    const w = window.SC!.Widget(scEl), E = window.SC!.Widget.Events;
    const at = (status: string) => (x: { currentPosition: number }) => { if (service === 'soundcloud') say({ e: 'status', playId, status, positionMs: x.currentPosition, durationMs: scDur }); };
    await new Promise<void>((r) => w.bind(E['READY']!, () => r()));
    w.bind(E['PLAY']!, (x) => { w.getDuration((d) => { scDur = d; at('playing')(x); }); }); w.bind(E['PAUSE']!, at('paused')); w.bind(E['FINISH']!, () => say({ e: 'ended', playId })); w.bind(E['ERROR']!, () => say({ e: 'error', playId, code: 5, message: 'soundcloud' }));
    return w;
  })());
}

function mixcloud(key: string): Promise<MWidget> {
  return (mc ??= (async () => {
    try { await script('https://widget.mixcloud.com/media/js/widgetApi.js'); } catch (e) { mc = null; throw e; }
    mcEl = document.createElement('iframe'); mcEl.id = 'mc'; mcEl.allow = 'autoplay; encrypted-media';
    mcEl.src = `https://player-widget.mixcloud.com/widget/iframe?${new URLSearchParams({ feed: key, hide_cover: '0', light: '0' })}`;
    stage.append(mcEl);
    const w = window.Mixcloud!.PlayerWidget(mcEl); await w.ready;
    const tell = (status: string) => () => { if (service === 'mixcloud') say({ e: 'status', playId, status, positionMs: mcAt, durationMs: mcDur }); };
    w.events.play.on(tell('playing')); w.events.pause.on(tell('paused')); w.events.buffering.on(tell('buffering')); w.events.ended.on(() => { if (service === 'mixcloud') say({ e: 'ended', playId }); }); w.events.error.on(() => { if (service === 'mixcloud') say({ e: 'error', playId, code: 5, message: 'mixcloud' }); });
    w.events.progress.on((s, d) => { const first = !mcDur; mcAt = s * 1000; mcDur = d * 1000; if (service !== 'mixcloud') return; if (first) tell('playing')(); else say({ e: 'position', playId, positionMs: mcAt, durationMs: mcDur }); });
    return w;
  })());
}

async function run(c: OfficialCommand): Promise<void> {
  if (c.c === 'config') { volume = c.volume; rate = c.rate; } else if (c.c === 'load') { volume = c.volume; rate = c.rate; }
  if (c.c === 'load') {
    playId = c.playId; const id = c.playId;
    if (service && service !== c.service) await stop();
    if (c.service === 'youtube') { const p = await youtube(); if (id !== playId) return; listing = null; show('youtube'); p.unMute(); p.setVolume(Math.round(volume * 100)); p.loadVideoById({ videoId: c.id, startSeconds: c.startMs / 1000 }); p.setPlaybackRate(rate); } else if (c.service === 'mixcloud') {
      const w = await mixcloud(c.id); if (id !== playId) return; show('mixcloud'); mcAt = c.startMs; mcDur = 0;
      await w.load(c.id, true); void w.setVolume?.(volume); if (c.startMs > 1000) void w.seek(c.startMs / 1000); void w.play();
    } else {
      const w = await soundcloud(c.id); if (id !== playId) return; show('soundcloud'); scDur = 0;
      await new Promise<void>((r) => w.load(c.id, { auto_play: true, visual: true, show_comments: false, hide_related: true, color: '9900ff', callback: r }));
      w.setVolume(Math.round(volume * 100)); if (c.startMs > 1000) w.seekTo(c.startMs); w.play();
    }
    return;
  }
  if (c.c === 'list') {
    const p = await youtube(); await stop(); show('youtube'); listing = c.req; p.cuePlaylist({ listType: 'playlist', list: c.id });
    for (let i = 0; i < 40 && listing === c.req; i++) { await new Promise((r) => setTimeout(r, 200)); const ids = p.getPlaylist(); if (ids?.length && listing === c.req) { listing = null; say({ e: 'list', req: c.req, ids }); } }
    return;
  }
  if (service === 'youtube' && yt) { const p = await yt; if (c.c === 'play') p.playVideo(); else if (c.c === 'pause') p.pauseVideo(); else if (c.c === 'seek') p.seekTo(c.ms / 1000, true); else if (c.c === 'config') { p.setVolume(Math.round(volume * 100)); p.setPlaybackRate(rate); } }
  if (service === 'soundcloud' && sc) { const w = await sc; if (c.c === 'play') w.play(); else if (c.c === 'pause') w.pause(); else if (c.c === 'seek') w.seekTo(c.ms); else if (c.c === 'config') w.setVolume(Math.round(volume * 100)); }
  if (service === 'mixcloud' && mc) { const w = await mc; if (c.c === 'play') void w.play(); else if (c.c === 'pause') void w.pause(); else if (c.c === 'seek') { mcAt = c.ms; void w.seek(c.ms / 1000); } else if (c.c === 'config') void w.setVolume?.(volume); }
  if (c.c === 'stop') await stop();
}
async function stop(): Promise<void> { const was = service; service = null; if (was === 'youtube' && yt) (await yt).stopVideo(); if (was === 'soundcloud' && sc) (await sc).pause(); if (was === 'mixcloud' && mc) void (await mc).pause(); }

setInterval(() => { void (async () => {
  if (service === 'youtube' && yt && ytState === 1) { const p = await yt; say({ e: 'position', playId, positionMs: p.getCurrentTime() * 1000, durationMs: p.getDuration() * 1000 }); }
  if (service === 'soundcloud' && sc) (await sc).getPosition((ms) => { if (service === 'soundcloud' && scDur && ms > 0) say({ e: 'position', playId, positionMs: ms, durationMs: scDur }); });
})(); }, 500);
addEventListener('message', (m: MessageEvent<{ official?: OfficialCommand }>) => { if (m.origin === HOST && m.data?.official) void run(m.data.official).catch(() => say({ e: 'error', playId, code: 0, message: 'réseau' })); });
say({ e: 'ready' });
