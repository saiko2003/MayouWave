import { registerProtocol, ArtService, AudioGateway, SCHEME } from './protocol';
import { app, globalShortcut, ipcMain, Menu, nativeTheme, powerMonitor, screen, session } from 'electron';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { EngineEvent } from '@shared/engine';
import { Db } from './db';
import { openPaths, registerIpc, type Ctx } from './ipc';
import { Library } from './library';
import { initLog } from './log';
import { setAllowPrivate } from './net';
import { iconFile, LINUX, setAutostart } from './platform';
import { Player } from './player';
import { archive } from './providers/archive';
import { audius } from './providers/audius';
import { bandcamp, itunes, openverse, setCatalogCountry, setSoundcloud, setSpotify, setYoutube, soundcloud, spotifyCatalog, youtube } from './providers/catalogs';
import { splitArtists } from '@shared/text';
import { ccmixter, hearthis, mixcloud, musicbrainz } from './providers/mixes';
import { deezer, direct, jamendo, radio, setJamendoId } from './providers/others';
import type { Provider } from './providers/types';
import { Collection } from './services/collection';
import { DiscordPresence } from './services/discord';
import { Imports } from './services/imports';
import { Official, type OfficialHost } from './services/official';
import { LyricsService } from './services/lyrics';
import { SearchService } from './services/search';
import { Secrets } from './services/secrets';
import { defaults, SettingsStore } from './services/settings';
import { Social } from './services/social';
import { Spotify } from './services/spotify';
import { Taste } from './services/taste';
import { AppTray } from './tray';
import { Windows } from './windows';
import { Explorer } from './windows/explore';

const flag = (n: string): string | undefined => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const testing = process.argv.includes('--mayou-test');
const profile = flag('mayou-profile');
app.setName('MayouWave');
app.setAppUserModelId('com.saikomayou.mayouwave');
app.setPath('userData', profile ? path.resolve(profile) : path.join(app.getPath('appData'), 'MayouWave'));
// Lu avant enableSandbox(), qui retire l'option de la ligne de commande sans rallumer ce qui est déjà lancé.
const noSandbox = process.argv.includes('--no-sandbox');
app.enableSandbox();
// Sous Wayland, une fenêtre ne choisit pas sa place : le widget et la vidéo passent par XWayland quand il est là.
// Le système d'affichage est choisi avant ce script : la seule façon de le changer est de relancer avec l'option.
const restart = LINUX && !!process.env['WAYLAND_DISPLAY'] && !!process.env['DISPLAY'] && !process.argv.some((a) => a.startsWith('--ozone-platform='));
if (restart) { app.relaunch({ execPath: process.env['APPIMAGE'] || process.execPath, args: [...process.argv.slice(1), '--ozone-platform=x11'] }); app.exit(0); }
const locked = !restart && app.requestSingleInstanceLock();
if (!locked) app.quit(); else void app.whenReady().then(start).catch((e: unknown) => { console.error('[démarrage]', e); app.exit(1); });

function start(): void {
  const t0 = Date.now();
  const user = app.getPath('userData');
  mkdirSync(user, { recursive: true });
  initLog(path.join(user, 'logs'));
  // Les services factices des tests tournent sur cet ordinateur ; jamais actif en usage normal.
  if (testing && process.argv.includes('--mayou-allow-local')) setAllowPrivate(true);
  Menu.setApplicationMenu(null);
  nativeTheme.themeSource = 'dark';
  const res = (f: string) => path.join(app.getAppPath(), 'assets/brand', f);
  const dbFile = path.join(user, 'mayouwave.db'), firstRun = !existsSync(dbFile);
  const db = new Db(dbFile), settings = new SettingsStore(db), win = new Windows(settings, res(iconFile('icon.ico')));
  const lib = new Library(db, dbFile, path.join(user, 'art'), path.join(user, 'pcm'));
  const providers = new Map<string, Provider>([audius, archive, openverse, jamendo, youtube, soundcloud, deezer, itunes, musicbrainz, hearthis, mixcloud, ccmixter, spotifyCatalog, bandcamp, radio, direct].map((p) => [p.id, p]));
  setJamendoId(settings.value.jamendoClientId);
  const audio = new AudioGateway(lib, providers, () => settings.value.quality), art = new ArtService(path.join(user, 'art'), path.join(user, 'cache'), () => settings.value.cacheLimitMb);
  const col = new Collection(db), taste = new Taste(db, col, providers, () => settings.value), secrets = new Secrets(db);
  const official = new Official((h, c) => { const w = win[h]; if (w && !w.isDestroyed()) w.webContents.send('mw:official', c); }, () => player.position()), explorer = new Explorer();
  const mainSeen = () => !!win.main && !win.main.isDestroyed() && win.main.isVisible() && !win.main.isMinimized();
  /** Où le lecteur officiel joue maintenant : la fenêtre principale si elle est affichée, la vidéo sur un second écran, sinon le widget. */
  const hostNow = (): OfficialHost | null => (mainSeen() ? 'main' : win.hasVideoWindow() ? (!win.videoDismissed && win.videoUp() ? 'video' : null) : win.widgetUp() ? 'widget' : null);
  const player = new Player({ db, official: (c) => official.send(c), officialVisible: () => hostNow() === official.host, officialReopen: () => win.reopenVideo(), preferred: (t) => search.preferredFor(t), knownFull: (t) => search.knownFull(t), findFull: (t, ms) => search.findFull(t, ms), forgetFull: (t) => search.forgetFull(t), settings: () => settings.value, send: (c) => { if (win.engine && !win.engine.isDestroyed()) win.engine.webContents.send('engine:cmd', c); }, failure: (id) => audio.failure(id), forget: (id) => audio.forget(id), suggest: (t, ex) => taste.similar(t, ex) });
  audio.trackFor = (id) => player.trackFor(id);
  const search = new SearchService(db, lib, providers, () => settings.value, col), lyrics = new LyricsService(db, lib, () => settings.value);
  const imports = new Imports(db, lib, col, () => search.enabled(), () => [...providers.values()]), spotify = new Spotify(secrets, () => settings.value.spotifyClientId);
  const social = new Social(db, lib, player, col, providers, secrets, () => settings.value.serverUrl), discord = new DiscordPresence();
  /* ---- Connecteurs qui dépendent d'une clé ou d'un compte de l'utilisateur ---- */
  const pacificDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  setYoutube({ key: () => secrets.get('youtubeKey'), spend: (kind) => { db.run('INSERT INTO quota(service,day,kind,used) VALUES(?,?,?,1) ON CONFLICT(service,day,kind) DO UPDATE SET used=used+1', 'youtube', pacificDay(), kind); }, list: (id) => official.list(id) });
  setSoundcloud({ id: () => settings.value.soundcloudClientId, secret: () => secrets.get('soundcloudSecret') });
  setSpotify({ on: () => spotify.connected && !!settings.value.spotifyClientId, api: (p) => spotify.api(p) });
  setCatalogCountry(app.getLocaleCountryCode());
  // YouTube exige que l'application s'identifie : son identifiant est transmis comme référent des lecteurs intégrés.
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*', 'https://w.soundcloud.com/player/*', 'https://player-widget.mixcloud.com/*'] }, (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, Referer: 'https://com.saikomayou.mayouwave/' } }));
  registerProtocol(path.join(app.getAppPath(), 'dist/renderer'), audio, art, (id) => social.image(id));

  /* ---- Permissions : seul le moteur peut nommer et choisir les sorties audio ---- */
  const isEngine = (id?: number) => id != null && id === win.engine?.webContents.id;
  session.defaultSession.setPermissionCheckHandler((wc, perm) => (['media', 'speaker-selection'].includes(perm) ? isEngine(wc?.id) : perm === 'clipboard-sanitized-write'));
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['speaker-selection'].includes(perm) ? isEngine(wc.id) : perm === 'clipboard-sanitized-write' || (perm === 'fullscreen' && wc === win.main?.webContents)));

  let quitting = false;
  const quit = () => { quitting = true; win.quitting = true; app.quit(); };
  const toast = (message: string, kind: 'info' | 'error' = 'info') => win.broadcast('toast', { message, kind });

  /* ---- Raccourcis globaux ---- */
  let globals: Record<string, boolean> = {};
  const actions: Record<string, () => void> = { toggleWidget: () => win.toggleWidget(), clickThrough: () => settings.set({ widget: { clickThrough: !settings.value.widget.clickThrough } }), playPause: () => player.toggle(), next: () => player.next(), prev: () => player.prev(), like: () => { const t = player.snapshot().item?.track; if (t) col.like([t], !player.snapshot().liked); }, volumeUp: () => settings.set({ volume: settings.value.volume + 0.05, muted: false }), volumeDown: () => settings.set({ volume: settings.value.volume - 0.05 }) };
  let rebinding = false;
  const bindGlobals = () => {
    globalShortcut.unregisterAll();
    globals = {};
    const moved: Record<string, string> = {};
    for (const [k, acc] of Object.entries(settings.value.globalShortcuts)) if (acc && actions[k]) {
      const def = (defaults.globalShortcuts as Record<string, string>)[k], tries = acc === def ? [acc, acc.replace('Ctrl+Alt+', 'Ctrl+Alt+Shift+'), acc.replace('Ctrl+Alt+', 'Super+Alt+')] : [acc];
      globals[k] = false;
      for (const x of tries) { let ok = false; try { ok = globalShortcut.register(x, actions[k]); } catch { /* combinaison invalide */ } if (ok) { globals[k] = true; if (x !== acc) moved[k] = x; break; } }
    }
    // Combinaison déjà prise par un autre logiciel : on garde la voisine libre, visible dans les réglages.
    if (Object.keys(moved).length) { rebinding = true; settings.set({ globalShortcuts: { ...settings.value.globalShortcuts, ...moved } }); rebinding = false; }
    if (settings.value.widget.clickThrough && !globals['clickThrough']) settings.set({ widget: { clickThrough: false } });
  };
  win.clickThroughSafe = () => !!globals['clickThrough'];

  /* ---- Diffusion ---- */
  const subs = new Set<number>();
  let seen = false, host: OfficialHost | null = null;
  explorer.onChange = (s) => win.main?.webContents.send('mw:explore', s);
  const visibility = () => {
    // À l'arrêt, la fenêtre principale disparaît : ce n'est pas une réduction, rien ne doit se rouvrir.
    if (quitting) return;
    const now = mainSeen();
    // La fenêtre principale revient : une vidéo fermée à la main n'a plus à se rouvrir toute seule.
    if (now) win.videoDismissed = false;
    // Fenêtre réduite : le widget prend le relais, avec le lecteur officiel s'il y en a un. Fenêtre rouverte : il le lui rend.
    if (now !== seen) { seen = now; if (now) win.autoWidget(false); else { explorer.hush(); if (settings.value.widget.auto && player.snapshot().item) win.autoWidget(true); } }
    // Fenêtre réduite, second écran : la vidéo s'affiche quand la lecture la demande ou joue déjà. Un titre chargé à l'arrêt ne fait rien surgir.
    const snap = player.snapshot(), video = !now && !!snap.official && (snap.held || snap.status === 'loading' || snap.status === 'playing' || win.videoUp()) && win.hasVideoWindow() && !win.videoDismissed;
    if (video) win.showVideo();
    const at = hostNow();
    if (at !== host) { host = at; if (!at) player.officialVisibility(false); else if (at === official.host) player.officialVisibility(true); else { official.move(at); player.officialMoved(); } }
    // La vidéo ne se cache qu'une fois le lecteur parti : jamais de lecture dans une fenêtre cachée.
    if (!video) win.hideVideo();
    win.setFilm(host === 'widget' && !!player.snapshot().official);
    win.syncVideo();
    const live = win.all().filter((w) => w.isVisible() && !w.isMinimized());
    player.setLevels(live.some((w) => subs.has(w.webContents.id)));
    for (const w of live) { w.webContents.send('mw:snapshot', player.snapshot()); w.webContents.send('mw:queue', player.queueSnapshot()); }
  };
  win.onVisibility = visibility;
  // Aucune version entière trouvée : l'application le dit sur place et n'ouvre jamais un site d'elle-même.
  player.on('missing', (t) => win.main?.webContents.send('mw:missing', { track: t, key: !!secrets.get('youtubeKey') }));
  let lyricsFor = '', nowFor = '';
  let wasPlaying = false, officialKey = '', lastTrack = '';
  player.on('snapshot', (p) => {
    if (p.status === 'playing' && !wasPlaying) explorer.hush();
    wasPlaying = p.status === 'playing';
    // Titre, mode officiel, attente ou lecture : la place du lecteur est revue à chaque changement de ce genre.
    const key = `${p.item?.track.id ?? ''}|${p.official ?? ''}|${p.held}|${p.status}`;
    if (key !== officialKey) { officialKey = key; if (p.item && p.item.track.id !== lastTrack) { lastTrack = p.item.track.id; win.videoDismissed = false; } visibility(); }
    // Un titre qui a besoin de son lecteur officiel arrive alors que tout est réduit : le widget s'ouvre pour l'accueillir.
    if (p.official && !mainSeen() && !win.widgetUp() && !win.dismissed && settings.value.widget.auto && (p.held || p.status === 'loading')) win.autoWidget(true);
    win.setFilm(host === 'widget' && !!p.official);
    win.broadcast('snapshot', p, true);
    tray.update(p, settings.value, win.widgetUp());
    discord.update(p, settings.value);
    const t = p.item?.track;
    if ((t?.id ?? '') !== lyricsFor) {
      lyricsFor = t?.id ?? '';
      win.broadcast('lyrics', t ? { trackId: t.id, status: 'loading', lyrics: null, offsetMs: 0, alternatives: [] } : null);
      if (t) void lyrics.get(t).then((l) => { if (l.trackId === lyricsFor) win.broadcast('lyrics', l); });
    }
    const now = t && p.status === 'playing' && !settings.value.privateSession ? t.id : '';
    if (now !== nowFor && (now || p.status === 'paused' || p.status === 'idle')) { nowFor = now; social.nowPlaying(now ? t! : null); }
  });
  player.on('queue', (q) => win.broadcast('queue', q, true));
  player.on('levels', (l) => { for (const w of win.all()) if (subs.has(w.webContents.id) && w.isVisible() && !w.isMinimized()) w.webContents.send('mw:levels', l); });
  player.on('devices', (d) => win.broadcast('devices', d));
  player.on('notice', (m) => toast(m));
  player.on('listened', (e) => { taste.record(e); });
  lib.on('progress', (p) => win.broadcast('scan', p));
  let libTimer: NodeJS.Timeout | null = null;
  lib.on('changed', () => { libTimer ??= setTimeout(() => { libTimer = null; win.broadcast('library', null); }, 500); });
  col.onChange = () => { player.refresh(); win.broadcast('collection', null); };
  imports.onChange = (j) => win.broadcast('import', j);
  social.on('status', (s) => win.broadcast('social', { ...s, memberId: social.memberId }));
  social.on('reaction', (r) => win.broadcast('reaction', r));
  social.on('notice', (m) => toast(m));

  settings.on('change', (s, prev) => {
    win.broadcast('settings', s);
    player.config();
    if (s.widget !== prev.widget) {
      if (s.widget.clickThrough && !prev.widget.clickThrough && !win.clickThroughSafe()) { toast(LINUX ? 'Le raccourci de sortie n’a pas pu être réservé par le système. Choisis-en un autre avant d’activer ce mode.' : 'Le raccourci de sortie n’a pas pu être réservé par Windows. Choisis-en un autre avant d’activer ce mode.', 'error'); settings.set({ widget: { clickThrough: false } }); return; }
      win.applyWidget(s.widget, prev.widget);
      if (s.widget.miniVideo !== prev.widget.miniVideo) win.resizeVideo();
      if (s.widget.videoDetached !== prev.widget.videoDetached) {
        win.videoDismissed = false;
        const playing = !!player.snapshot().official && !mainSeen();
        // La fenêtre s'ouvre tout de suite, même en pause ; au retour, le widget s'ouvre pour accueillir le lecteur.
        if (s.widget.videoDetached && playing && host === 'widget') win.showVideo(); else if (!s.widget.videoDetached && playing && !win.widgetUp()) win.autoWidget(true);
        visibility();
      }
    }
    win.applyLyrics(s.lyricsWindow, prev.lyricsWindow);
    if (!rebinding && JSON.stringify(s.globalShortcuts) !== JSON.stringify(prev.globalShortcuts)) bindGlobals();
    if (s.jamendoClientId !== prev.jamendoClientId) setJamendoId(s.jamendoClientId);
    if (s.openAtLogin !== prev.openAtLogin && app.isPackaged) setAutostart(s.openAtLogin);
    if (s.serverUrl !== prev.serverUrl) void social.refresh();
    tray.update(player.snapshot(), s, win.widgetUp());
    discord.update(player.snapshot(), s);
  });

  const tray = new AppTray(res(iconFile('tray.ico')), { toggle: () => player.toggle(), next: () => player.next(), prev: () => player.prev(), volume: (v) => settings.set({ volume: v, muted: false }), mute: () => settings.set({ muted: !settings.value.muted }), widget: () => win.toggleWidget(), clickThrough: actions['clickThrough']!, miniVideo: () => settings.set({ widget: { miniVideo: !settings.value.widget.miniVideo } }), videoDetached: () => settings.set({ widget: { videoDetached: !settings.value.widget.videoDetached } }), lyrics: () => win.toggleLyrics(), open: () => win.showMain(), quit });
  tray.update(player.snapshot(), settings.value, win.widgetUp());

  const ctx: Ctx = { official, explorer, secrets, db, lib, player, art, providers, col, imports, lyrics, search, settings, social, spotify, taste, win, quit, globalShortcuts: () => globals, toast, subscribe: (id, on) => { if (on) subs.add(id); else subs.delete(id); visibility(); }, firstRun };
  const api = registerIpc(ctx);
  ipcMain.on('engine:ev', (e, ev: EngineEvent) => { if (isEngine(e.sender.id)) player.onEngine(ev); });
  win.onEngineGone = () => { toast('Le moteur audio a redémarré.'); win.createEngine(); };
  win.onMainClose = () => {
    if (quitting) return false;
    if (!settings.value.closeToTray) { quit(); return true; }
    if (!settings.value.closeExplained) { tray.balloon('MayouWave continue de jouer', LINUX ? 'La musique et le widget restent actifs. Quitte depuis son icône dans la barre système. Sans barre système, relance MayouWave pour le rouvrir.' : 'La musique et le widget restent actifs. Clic droit sur cette icône pour quitter, ou change ce choix dans les réglages.'); settings.set({ closeExplained: true }); }
    return true;
  };

  /* ---- Fichiers et liens reçus au lancement ou d'une seconde instance ---- */
  const receive = (argv: string[]) => {
    const link = argv.find((a) => a.startsWith('mayouwave://'));
    if (link) void deepLink(link);
    const files = argv.slice(1).filter((a) => !a.startsWith('-') && !a.startsWith('mayouwave://') && path.isAbsolute(a) && /\.(mp3|flac|wav|og[ga]|opus|m4[ab]|aac|m3u8?|pls)$/i.test(a) && existsSync(a));
    if (files.length) void openPaths(ctx, files, true).then((r) => { if (r.imports[0]) win.broadcast('navigate', { page: 'import', id: r.imports[0] }); });
  };
  const deepLink = async (raw: string): Promise<void> => {
    let u: URL;
    try { u = new URL(raw); } catch { return; }
    const id = decodeURIComponent(u.pathname.slice(1));
    if (u.protocol !== 'mayouwave:' || raw.length > 600) return;
    win.showMain();
    try {
      if (u.host === 'auth' && /^[\w-]{16,64}$/.test(u.searchParams.get('code') ?? '')) { await social.oauthFinish(u.searchParams.get('code')!); toast('Connexion réussie.'); } else if (u.host === 'room' && /^[\w-]{8,64}$/.test(id)) win.broadcast('navigate', { page: 'rooms', id }); // rejoindre demande une confirmation
      else if (u.host === 'profile' && /^[a-z0-9_.]{3,24}$/.test(id)) win.broadcast('navigate', { page: 'profile', id }); else if (u.host === 'share' && /^[\w-]{6,40}$/.test(id)) {
        const s = await social.getShare(id);
        if (s.kind === 'album' && s.data.ref && /^(audius|archive|jamendo|deezer):[\w\-./ ]+$/.test(s.data.ref)) win.broadcast('navigate', { page: 'album', id: s.data.ref }); else win.broadcast('navigate', { page: 'import', id: imports.create(s.data.title, 'Lien MayouWave', s.data.tracks) });
      }
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  app.on('second-instance', (_e, argv) => { win.showMain(); receive(argv); });
  if (app.isPackaged && !testing) app.setAsDefaultProtocolClient('mayouwave');

  /* ---- Écrans, veille ---- */
  screen.on('display-removed', () => { win.rescueWidget(); win.rescueVideo(); });
  screen.on('display-metrics-changed', () => { win.rescueWidget(); win.rescueVideo(); });
  screen.on('display-added', () => win.onVisibility());
  let resumeAfter = false;
  powerMonitor.on('suspend', () => { resumeAfter = player.snapshot().status === 'playing'; player.pause(true); player.save(true); });
  powerMonitor.on('resume', () => { if (resumeAfter) player.refresh(); });

  const wb = db.kvGet<{ b: Electron.Rectangle | null; max: boolean }>('mainBounds');
  win.bounds = wb?.b ?? null; win.maximized = wb?.max ?? false;
  win.onBounds = (b, max) => db.kvSet('mainBounds', { b, max });
  bindGlobals();
  // Une AppImage déplacée garde son lancement avec la session.
  if (LINUX && app.isPackaged && !testing && settings.value.openAtLogin) setAutostart(true);
  win.createEngine();
  win.createMain(!(process.argv.includes('--hidden') || settings.value.startMinimized));
  if (settings.value.widget.visible) win.toggleWidget(true);
  if (settings.value.lyricsWindow.visible) win.toggleLyrics(true);
  setTimeout(() => { imports.recover(); lib.start(); art.trim(); void social.refresh(); receive(process.argv); }, 900);
  // Le lanceur d'une AppImage coupe le bac à sable quand le système le lui refuse : ce n'est jamais passé sous silence.
  if (LINUX && noSandbox) { console.warn('[sécurité] Chromium tourne sans bac à sable'); if (!testing) setTimeout(() => toast('MayouWave tourne sans le bac à sable de sécurité de Chromium. Sur Ubuntu ou Debian, installe plutôt le paquet .deb.', 'error'), 4000); }

  app.on('window-all-closed', () => { /* la lecture continue sans fenêtre visible */ });
  app.on('before-quit', () => { quitting = true; win.quitting = true; });
  let done = false;
  app.on('will-quit', () => { if (done) return; done = true; globalShortcut.unregisterAll(); social.leave(); discord.close(); player.shutdown(); tray.destroy(); win.destroyAll(); void lib.close(); db.close(); });
  if (testing) (globalThis as Record<string, unknown>)['mayou'] = { ctx, api, tray, audio, t0, receive, app, schemes: SCHEME };
}
