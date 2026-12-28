import { app, BrowserWindow, screen, shell, type Display, type Rectangle, type WebContents } from 'electron';
import path from 'node:path';
import type { Settings } from '@shared/types';
import { cardSize, PAD, reach, type Anchor } from '@shared/widget';
import { areaFor, dodge, keepInside, pickSecondary, VIDEO_BAR, VIDEO_MIN, VIDEO_MINI, videoDefault, type Area } from '@shared/video';
import type { SettingsStore } from '../services/settings';
import { LINUX } from '../platform';

export const ORIGIN = 'mayou://app';
/** Serveur de développement, jamais pris en compte par la version installée. */
export const DEV_URL = app.isPackaged ? undefined : process.env['MAYOU_DEV_URL'];
const page = (f: string): string => `${DEV_URL ?? ORIGIN}/${f}`;
const base = (preload: string) => ({ preload: path.join(__dirname, `../preload/${preload}.cjs`), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: false });
function harden(w: BrowserWindow): void {
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('will-attach-webview', (e) => e.preventDefault());
}

export class Windows {
  engine: BrowserWindow | null = null;
  main: BrowserWindow | null = null;
  widget: BrowserWindow | null = null;
  lyrics: BrowserWindow | null = null;
  /** Mode immersif sur un second écran. */
  stage: BrowserWindow | null = null;
  onMainClose: () => boolean = () => false;
  onVisibility: () => void = () => {};
  onEngineGone: () => void = () => {};
  /** Vrai si la sortie du mode « clics traversants » est garantie par un raccourci enregistré. */
  clickThroughSafe: () => boolean = () => false;
  private dragTimer: NodeJS.Timeout | null = null;
  private sizeTimer: NodeJS.Timeout | null = null;
  private moving = false;
  private saveBounds: NodeJS.Timeout | null = null;
  private pointerInside = true;
  /** Sans ce drapeau, le widget refuserait sa propre fermeture et bloquerait « Quitter ». */
  quitting = false;
  constructor(private store: SettingsStore, private icon: string) {}

  all(): BrowserWindow[] { return [this.main, this.widget, this.lyrics, this.stage, this.video].filter((w): w is BrowserWindow => !!w && !w.isDestroyed()); }
  isUi(wc: WebContents): boolean { return this.all().some((w) => w.webContents === wc); }
  broadcast(event: string, v: unknown, onlyVisible = false): void { for (const w of this.all()) if (!onlyVisible || (w.isVisible() && !w.isMinimized())) w.webContents.send(`mw:${event}`, v); }

  createEngine(): BrowserWindow {
    const w = new BrowserWindow({ show: false, width: 200, height: 100, skipTaskbar: true, focusable: false, webPreferences: { ...base('engine'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
    harden(w);
    this.engine = w;
    w.webContents.on('render-process-gone', (_e, d) => { if (d.reason === 'clean-exit') return; console.error('[moteur] arrêt inattendu', d.reason); w.destroy(); this.engine = null; this.onEngineGone(); });
    void w.loadURL(page('engine.html'));
    return w;
  }
  createMain(show = true): BrowserWindow {
    if (this.main && !this.main.isDestroyed()) { if (show) this.showMain(); return this.main; }
    const b = this.store.value;
    const saved = this.bounds;
    const w = new BrowserWindow({
      width: 1440, height: 900, ...(saved && this.onScreen(saved) ? saved : {}), minWidth: 860, minHeight: 560, show: false, backgroundColor: b.themes.find((t) => t.id === b.themeId)?.bg ?? '#07050D', icon: this.icon, title: 'MayouWave',
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#CFC6DB', height: 54 }, webPreferences: { ...base('ui'), autoplayPolicy: 'no-user-gesture-required' },
    });
    harden(w);
    w.removeMenu();
    this.main = w;
    if (this.maximized) w.maximize();
    if (show) w.once('ready-to-show', () => { w.show(); });
    w.on('close', (e) => { if (this.onMainClose()) { e.preventDefault(); if (w.isFullScreen()) w.setFullScreen(false); w.hide(); } });
    const track = () => { if (this.saveBounds) clearTimeout(this.saveBounds); this.saveBounds = setTimeout(() => { if (w.isDestroyed() || w.isFullScreen()) return; this.maximized = w.isMaximized(); if (!this.maximized && !w.isMinimized()) this.bounds = w.getNormalBounds(); this.onBounds(this.bounds, this.maximized); }, 400); };
    w.on('resize', track); w.on('move', track);
    const vis = () => this.onVisibility();
    for (const ev of ['show', 'hide', 'minimize', 'restore'] as const) w.on(ev as 'show', vis);
    w.on('enter-full-screen', () => w.webContents.send('mw:window', { fullscreen: true }));
    w.on('leave-full-screen', () => w.webContents.send('mw:window', { fullscreen: false }));
    w.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && !w.isDestroyed()) w.reload(); });
    void w.loadURL(page('index.html'));
    return w;
  }
  bounds: Rectangle | null = null;
  maximized = false;
  onBounds: (b: Rectangle | null, max: boolean) => void = () => {};
  showMain(): void { const w = this.main && !this.main.isDestroyed() ? this.main : this.createMain(); if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
  private onScreen(r: Rectangle): boolean { return screen.getAllDisplays().some(({ workArea: a }) => r.x < a.x + a.width - 80 && r.x + r.width > a.x + 80 && r.y >= a.y - 20 && r.y < a.y + a.height - 60); }

  /* ---------- Vidéo officielle dans sa propre fenêtre ---------- */
  /** Sur un second écran, ou détachée du widget : affichée, jamais cachée. */
  video: BrowserWindow | null = null;
  /** Fermée ou réduite par l'utilisateur : la lecture reste en pause jusqu'à un geste de lecture ou un nouveau titre. */
  videoDismissed = false;
  private videoSave: NodeJS.Timeout | null = null;
  private mainDisplay(): Display { return this.main && !this.main.isDestroyed() ? screen.getDisplayMatching(this.main.getNormalBounds()) : screen.getPrimaryDisplay(); }
  private secondDisplay(): Display | null { return pickSecondary(screen.getAllDisplays(), this.mainDisplay().id); }
  /** Détachée par l'utilisateur sur son écran unique. */
  get detached(): boolean { return this.store.value.widget.videoDetached && !this.secondDisplay(); }
  /** Écran de la fenêtre vidéo : le second, sinon le seul si la vidéo est détachée, sinon aucune fenêtre. */
  videoDisplay(): Display | null { return this.secondDisplay() ?? (this.detached ? this.mainDisplay() : null); }
  hasVideoWindow(): boolean { return this.videoDisplay() !== null; }
  private solo = false;
  /** Détachée ou non : la fenêtre vidéo et le widget adaptent leurs boutons, leur taille et leur ordre d'affichage. */
  syncVideo(): void {
    if (this.detached === this.solo) return;
    this.solo = this.detached;
    this.resizeVideo();
    for (const w of [this.widget, this.video]) if (w && !w.isDestroyed()) w.webContents.send('mw:widget', this.anchorFor());
  }
  /** Vrai seulement quand la vidéo est réellement affichée. */
  videoUp(): boolean { const v = this.video; return !!v && !v.isDestroyed() && v.isVisible() && !v.isMinimized(); }
  /** Affiche la vidéo sur le second écran, à sa place mémorisée ou au coin bas-droit. Sans second écran, ne fait rien. */
  showVideo(): void {
    const d = this.videoDisplay();
    if (!d || this.videoUp()) return;
    if (!this.video || this.video.isDestroyed()) this.createVideo();
    this.sizeVideo(this.videoRect(d));
    if (this.video!.isMinimized()) this.video!.restore();
    this.video!.showInactive();
    this.settleVideo();
  }
  /** Rien devant le lecteur, rien hors de l'écran : la fenêtre revient dans la zone utile et s'écarte du widget. */
  settleVideo(): void {
    const v = this.video;
    if (!v || !this.videoUp() || v.isMaximized() || v.isFullScreen()) return;
    const b = v.getBounds(), area = areaFor(b, screen.getAllDisplays().map((d) => d.workArea));
    let n = keepInside(b, area);
    if (this.widgetUp() && this.widget!.isVisible()) { const p = this.cardPosition(), z = this.card(), e = reach(this.store.value.widget, this.film); n = dodge(n, { x: p.x - e.w, y: p.y - e.h, width: z.w + e.w * 2, height: z.h + e.h * 2 }, area); }
    if (n.x !== b.x || n.y !== b.y) v.setPosition(n.x, n.y);
  }
  private settleTimer: NodeJS.Timeout | null = null;
  private settleSoon(ms = 350): void { if (this.settleTimer) clearTimeout(this.settleTimer); this.settleTimer = setTimeout(() => this.settleVideo(), ms); }
  /** Place et taille de la grande vidéo : celles mémorisées si elles sont encore visibles. */
  private videoRect(d: Display): Area {
    const s = this.store.value.videoWindow, saved = s.x != null && s.y != null && this.onScreen({ x: s.x, y: s.y, width: s.width, height: s.height });
    return saved ? { x: s.x!, y: s.y!, width: s.width, height: s.height } : videoDefault(d.workArea, this.detached);
  }
  /** En mini, la fenêtre garde le coin bas-droit de la grande, avec un lecteur de 200 × 200 (le cadre s'y ajoute). */
  private sizeVideo(big: Area): void {
    const v = this.video!, mini = this.store.value.widget.miniVideo, solo = this.detached, bar = solo ? VIDEO_BAR : 0;
    v.setResizable(true);
    const [w, h] = v.getSize() as [number, number], [cw, ch] = v.getContentSize() as [number, number], small = { width: VIDEO_MINI + w - cw, height: VIDEO_MINI + bar + h - ch };
    v.setMinimumSize(mini ? small.width : VIDEO_MIN.width, mini ? small.height : VIDEO_MIN.height + bar);
    v.setBounds(mini ? { x: big.x + big.width - small.width, y: big.y + big.height - small.height, ...small } : { ...big, height: Math.max(big.height, VIDEO_MIN.height + bar) });
    v.setResizable(!mini);
    // Sur l'écran unique, les autres fenêtres la recouvriraient : YouTube exige un lecteur visible.
    v.setAlwaysOnTop(solo, 'screen-saver');
  }
  /** Le format choisi change pendant que la vidéo est affichée. */
  resizeVideo(): void { const d = this.videoDisplay(); if (d && this.videoUp()) { this.sizeVideo(this.videoRect(d)); this.settleVideo(); } }
  hideVideo(): void { const v = this.video; if (v && !v.isDestroyed() && v.isVisible()) v.hide(); }
  /** Un geste de lecture rouvre la vidéo que l'utilisateur avait fermée. */
  reopenVideo(): void { if (!this.videoDismissed) return; this.videoDismissed = false; this.onVisibility(); }
  /** Écran débranché ou résolution changée : la vidéo revient dans la zone visible. Sans second écran, la visibilité est revue : lecture au widget, ou pause. */
  rescueVideo(): void {
    const v = this.video;
    if (v && !v.isDestroyed() && v.isVisible() && !this.onScreen(v.getBounds())) { const d = this.videoDisplay(); if (d) this.sizeVideo(videoDefault(d.workArea, this.detached)); }
    this.onVisibility();
  }
  private createVideo(): void {
    const w = new BrowserWindow({ width: 640, height: 360, minWidth: 340, minHeight: 260, show: false, maximizable: false, fullscreenable: false, backgroundColor: '#000000', title: 'MayouWave — Vidéo', icon: this.icon, autoHideMenuBar: true, webPreferences: { ...base('ui'), autoplayPolicy: 'no-user-gesture-required' } });
    harden(w); w.removeMenu(); this.video = w;
    const save = (): void => { if (this.videoSave) clearTimeout(this.videoSave); this.videoSave = setTimeout(() => { if (w.isDestroyed() || w.isFullScreen()) return; const b = w.getNormalBounds(), s = this.store.value.videoWindow;
      // En mini, seule la place change : la grande taille est gardée, accrochée au même coin bas-droit.
      const d = this.videoDisplay(), big = d ? this.videoRect(d) : s;
      this.store.set({ videoWindow: this.store.value.widget.miniVideo ? { x: b.x + b.width - big.width, y: b.y + b.height - big.height, width: big.width, height: big.height } : { x: b.x, y: b.y, width: b.width, height: b.height } });
      // Linux n'annonce pas la fin d'un déplacement : la place est vérifiée quand la fenêtre s'immobilise.
      if (LINUX) this.settleVideo(); }, 400); };
    w.on('move', save); w.on('resize', save); w.on('moved', () => this.settleVideo());
    // Fermer ou réduire la vidéo l'arrête : rien ne joue dans une fenêtre cachée ou réduite.
    w.on('close', (e) => { if (this.quitting) return; e.preventDefault(); this.videoDismissed = true; this.onVisibility(); });
    w.on('minimize', () => { if (this.quitting || w.isDestroyed()) return; this.videoDismissed = true; this.onVisibility(); });
    // Restaurée depuis la barre des tâches : la vidéo redevient active, la lecture reprend si elle était demandée.
    w.on('restore', () => { if (this.quitting || !this.videoDismissed) return; this.videoDismissed = false; this.onVisibility(); });
    w.on('closed', () => { if (this.video === w) this.video = null; });
    void w.loadURL(page('video.html'));
  }

  /* ---------- Widget ---------- */
  /** Le widget accueille le lecteur officiel : il en prend la forme. */
  private film = false;
  /** Ouvert tout seul à la réduction de la fenêtre principale, donc rangé à son retour. */
  private auto = false;
  /** Fermé par l'utilisateur pendant que la fenêtre principale est réduite : on n'insiste pas. */
  dismissed = false;
  private wanted = false;
  private filmTimer: NodeJS.Timeout | null = null;
  /** Vrai dès l'ouverture demandée, même si la page finit de se charger. */
  widgetUp(): boolean { return this.wanted && !!this.widget && !this.widget.isDestroyed(); }
  autoWidget(open: boolean): void {
    if (open) { this.dismissed = false; if (this.widgetUp()) return; this.auto = true; this.openWidget(); } else { this.dismissed = false; if (this.auto) this.closeWidget(); }
  }
  setFilm(on: boolean): void {
    if (on === this.film) return;
    const o = this.card(), old = this.cardPosition(o); this.film = on;
    if (this.filmTimer) { clearInterval(this.filmTimer); this.filmTimer = null; }
    // Au-dessus du lecteur, la page ne voit plus la souris : la position du pointeur est lue ici.
    if (on) this.filmTimer = setInterval(() => { if (!this.widget || this.widget.isDestroyed()) return; const c = screen.getCursorScreenPoint(), b = this.widget.getBounds(); const v = !!this.dragTimer || (c.x >= b.x + PAD && c.x < b.x + b.width - PAD && c.y >= b.y + PAD && c.y < b.y + b.height - PAD); if (v !== this.pointerInside) { this.pointerInside = v; this.mouse(); } }, 70);
    if (!this.widget || this.widget.isDestroyed()) return;
    this.widget.setOpacity(on ? 1 : this.store.value.widget.opacity); this.reshape(o, old);
  }
  private card(): { w: number; h: number } { return cardSize(this.store.value.widget, this.film); }
  /** Position mémorisée de la carte, toujours ramenée dans un écran existant. */
  cardPosition(size = this.card()): { x: number; y: number } {
    const s = this.store.value.widget;
    const d = screen.getAllDisplays().find((x) => x.id === s.displayId);
    const a = (d ?? (s.x != null && s.y != null ? screen.getDisplayNearestPoint({ x: s.x, y: s.y }) : screen.getPrimaryDisplay())).workArea;
    const x = s.x ?? a.x + a.width - size.w - 24, y = s.y ?? a.y + a.height - size.h - 24;
    return { x: Math.round(Math.min(Math.max(x, a.x), a.x + a.width - size.w)), y: Math.round(Math.min(Math.max(y, a.y), a.y + a.height - size.h)) };
  }
  private place(p: { x: number; y: number }, z: { w: number; h: number }): void { const e = reach(this.store.value.widget, this.film); this.widget?.setBounds({ x: p.x - PAD - e.w, y: p.y - PAD - e.h, width: z.w + (PAD + e.w) * 2, height: z.h + (PAD + e.h) * 2 }); }
  toggleWidget(show?: boolean): void {
    const vis = !!this.widget && !this.widget.isDestroyed() && this.widget.isVisible();
    const want = show ?? !vis;
    this.auto = false; this.dismissed = !want;
    this.store.set({ widget: { visible: want } });
    if (want) this.openWidget(); else this.closeWidget();
  }
  private closeWidget(): void { this.auto = this.wanted = false; this.widget?.hide(); this.onVisibility(); }
  private openWidget(): void {
    if (this.quitting) return;
    this.wanted = true;
    if (!this.widget || this.widget.isDestroyed()) { this.createWidget(); this.onVisibility(); } else { this.place(this.cardPosition(), this.card()); this.widget.showInactive(); this.onVisibility(); }
    this.settleSoon(700);
  }
  private createWidget(): void {
    const s = this.store.value.widget;
    const w = new BrowserWindow({ width: 100, height: 100, show: false, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, focusable: s.keyboard, alwaysOnTop: s.alwaysOnTop, title: 'MayouWave Pulse', icon: this.icon, webPreferences: { ...base('ui'), autoplayPolicy: 'no-user-gesture-required' } });
    harden(w);
    this.widget = w;
    this.applyWidget(s, null);
    this.place(this.cardPosition(), this.card());
    // Une fenêtre transparente n'annonce pas toujours son premier dessin : la page chargée suffit alors.
    const appear = (): void => { if (w.isDestroyed() || !this.wanted || w.isVisible()) return; w.showInactive(); this.onVisibility(); };
    w.once('ready-to-show', appear); w.webContents.once('did-finish-load', () => setTimeout(appear, 350));
    w.on('closed', () => { this.widget = null; this.wanted = false; this.stopDrag(); this.onVisibility(); });
    w.on('close', (e) => { if (this.quitting) return; e.preventDefault(); this.toggleWidget(false); });
    void w.loadURL(page('widget.html'));
  }
  applyWidget(s: Settings['widget'], prev: Settings['widget'] | null): void {
    const w = this.widget;
    if (!w || w.isDestroyed()) return;
    if (!prev || prev.alwaysOnTop !== s.alwaysOnTop) w.setAlwaysOnTop(s.alwaysOnTop, 'screen-saver');
    if (!prev || prev.opacity !== s.opacity) w.setOpacity(this.film ? 1 : s.opacity);
    if (prev && prev.keyboard !== s.keyboard) { w.setFocusable(s.keyboard); w.setSkipTaskbar(true); }
    this.mouse();
    if (prev && (prev.format !== s.format || prev.scale !== s.scale || prev.style !== s.style || prev.miniVideo !== s.miniVideo)) this.resizeWidget(prev);
  }
  /** Sous Linux, une fenêtre traversante ne reçoit plus la souris et ne pourrait plus se réactiver : seul le mode choisi la rend traversante. */
  private mouse(): void { const w = this.widget; if (!w) return; const through = this.store.value.widget.clickThrough || (!LINUX && !this.pointerInside); w.setIgnoreMouseEvents(through, { forward: true }); }
  /** La marge transparente laisse passer les clics vers le jeu. */
  pointer(inside: boolean): void { if (!this.film && inside !== this.pointerInside) { this.pointerInside = inside; this.mouse(); } }
  /** Côté de l'écran le plus proche : c'est lui qui reste immobile quand le widget change de taille. */
  anchor(p = this.cardPosition(), z = this.card()): Anchor {
    const a = screen.getDisplayNearestPoint({ x: p.x + Math.round(z.w / 2), y: p.y + Math.round(z.h / 2) }).workArea, dx = p.x + z.w / 2 - (a.x + a.width / 2);
    return { x: Math.abs(dx) < a.width * 0.07 ? 'center' : dx > 0 ? 'right' : 'left', y: p.y + z.h / 2 > a.y + a.height / 2 ? 'bottom' : 'top' };
  }
  anchorFor(): Anchor { return { ...this.anchor(), film: this.film, attach: this.detached }; }
  private tellAnchor(k: Anchor): void { this.widget?.webContents.send('mw:widget', { ...k, film: this.film, attach: this.detached }); }
  private resizeWidget(prev: Settings['widget']): void { const o = cardSize(prev, this.film); this.reshape(o, this.cardPosition(o)); }
  private reshape(o: { w: number; h: number }, p: { x: number; y: number }): void {
    const z = this.card(), k = this.anchor(p, o), a = screen.getDisplayNearestPoint({ x: p.x + Math.round(o.w / 2), y: p.y + Math.round(o.h / 2) }).workArea;
    const n = { x: k.x === 'right' ? p.x + o.w - z.w : k.x === 'center' ? Math.round(p.x + (o.w - z.w) / 2) : p.x, y: k.y === 'bottom' ? p.y + o.h - z.h : p.y };
    n.x = Math.min(Math.max(n.x, a.x), a.x + a.width - z.w); n.y = Math.min(Math.max(n.y, a.y), a.y + a.height - z.h);
    this.moving = true;
    this.store.set({ widget: { x: n.x, y: n.y } });
    this.tellAnchor(k);
    // Le temps du passage, la fenêtre contient l'ancienne forme et la nouvelle.
    const u = { w: Math.max(o.w, z.w), h: Math.max(o.h, z.h) };
    this.place({ x: k.x === 'right' ? n.x + z.w - u.w : k.x === 'center' ? Math.round(n.x + (z.w - u.w) / 2) : n.x, y: k.y === 'bottom' ? n.y + z.h - u.h : n.y }, u);
    if (this.sizeTimer) clearTimeout(this.sizeTimer);
    this.sizeTimer = setTimeout(() => { this.moving = false; if (this.widget && !this.widget.isDestroyed()) this.place(this.cardPosition(), this.card()); this.settleVideo(); }, 620);
  }
  drag(phase: 'start' | 'end'): void {
    if (phase === 'end') { this.stopDrag(); return; }
    const w = this.widget;
    if (!w || this.store.value.widget.locked || this.moving || this.dragTimer) return;
    if (this.glideTimer) { clearInterval(this.glideTimer); this.glideTimer = null; }
    const c0 = screen.getCursorScreenPoint(), b0 = w.getBounds(), e = reach(this.store.value.widget, this.film), p0 = { x: b0.x + PAD + e.w, y: b0.y + PAD + e.h }, size = this.card(), t0 = Date.now();
    let last = p0;
    this.dragTimer = setInterval(() => {
      if (!this.widget || this.widget.isDestroyed() || Date.now() - t0 > 60000) { this.stopDrag(); return; }
      const c = screen.getCursorScreenPoint();
      const p = this.magnet({ x: p0.x + c.x - c0.x, y: p0.y + c.y - c0.y }, size, 14);
      if (p.x !== last.x || p.y !== last.y) { last = p; this.place(p, size); }
      this.dragLast = last;
    }, 8);
  }
  /** Aimantation : bords de la zone utile et axe central de l'écran. */
  private magnet(q: { x: number; y: number }, z: { w: number; h: number }, near: number): { x: number; y: number } {
    const p = { ...q }; if (!this.store.value.widget.snap) return p;
    const a = screen.getDisplayNearestPoint({ x: p.x + Math.round(z.w / 2), y: p.y + Math.round(z.h / 2) }).workArea, mid = Math.round(a.x + (a.width - z.w) / 2), R = a.x + a.width - z.w - 8, B = a.y + a.height - z.h - 8;
    if (p.x < a.x + 8 + near) p.x = a.x + 8; else if (p.x > R - near) p.x = R; else if (Math.abs(p.x - mid) < near) p.x = mid;
    if (p.y < a.y + 8 + near) p.y = a.y + 8; else if (p.y > B - near) p.y = B;
    return p;
  }
  private glideTimer: NodeJS.Timeout | null = null;
  /** Relâché près d'un bord, le widget y glisse au lieu d'y sauter. */
  private glide(from: { x: number; y: number }, to: { x: number; y: number }, z: { w: number; h: number }): void {
    const t0 = Date.now(); if (this.glideTimer) clearInterval(this.glideTimer);
    this.glideTimer = setInterval(() => { const u = Math.min(1, (Date.now() - t0) / 240), k = 1 - (1 - u) ** 3; if (!this.widget || this.widget.isDestroyed()) { clearInterval(this.glideTimer!); this.glideTimer = null; return; } this.place({ x: Math.round(from.x + (to.x - from.x) * k), y: Math.round(from.y + (to.y - from.y) * k) }, z); if (u === 1) { clearInterval(this.glideTimer!); this.glideTimer = null; } }, 8);
  }
  private dragLast: { x: number; y: number } | null = null;
  private stopDrag(): void {
    if (this.dragTimer) clearInterval(this.dragTimer);
    this.dragTimer = null;
    const p = this.dragLast;
    this.dragLast = null;
    if (!p) return;
    const size = this.card(), to = this.magnet(p, size, 56);
    if (to.x !== p.x || to.y !== p.y) this.glide(p, to, size);
    p.x = to.x; p.y = to.y; this.tellAnchor(this.anchor(p, size));
    this.store.set({ widget: { x: p.x, y: p.y, displayId: screen.getDisplayNearestPoint({ x: p.x + Math.round(size.w / 2), y: p.y + Math.round(size.h / 2) }).id } });
    this.rescueWidget();
    this.settleSoon();
  }
  /** Écran débranché ou résolution modifiée : on revient dans la zone visible. */
  rescueWidget(): void {
    const s = this.store.value.widget;
    if (s.x == null) return;
    const p = this.cardPosition(), d = screen.getDisplayNearestPoint(p);
    if (p.x !== s.x || p.y !== s.y || d.id !== s.displayId) this.store.set({ widget: { ...p, displayId: d.id } });
    if (this.widget && !this.widget.isDestroyed() && !this.glideTimer) { this.place(p, this.card()); this.tellAnchor(this.anchor(p)); }
    const l = this.lyrics;
    if (l && !l.isDestroyed() && !this.onScreen(l.getBounds())) l.center();
  }
  nextDisplay(): void {
    const ds = screen.getAllDisplays(), cur = screen.getDisplayNearestPoint(this.cardPosition()), next = ds[(ds.findIndex((d) => d.id === cur.id) + 1) % ds.length]!, z = this.card();
    this.store.set({ widget: { displayId: next.id, x: next.workArea.x + next.workArea.width - z.w - 24, y: next.workArea.y + next.workArea.height - z.h - 24 } });
    this.rescueWidget();
  }

  /** Ouvre la scène sur un autre écran que la fenêtre principale ; avec un seul écran, dans sa propre fenêtre. */
  toggleStage(show?: boolean): void {
    const open = !!this.stage && !this.stage.isDestroyed(), want = show ?? !open;
    if (!want) { this.stage?.destroy(); this.stage = null; this.onVisibility(); this.broadcast('stage', false); return; }
    if (open) { this.stage!.show(); return; }
    const here = this.main && !this.main.isDestroyed() ? screen.getDisplayMatching(this.main.getBounds()) : screen.getPrimaryDisplay(), other = screen.getAllDisplays().find((d) => d.id !== here.id), a = (other ?? here).workArea;
    const w = new BrowserWindow({ ...(other ? a : { x: a.x + Math.round(a.width * 0.14), y: a.y + Math.round(a.height * 0.12), width: Math.round(a.width * 0.72), height: Math.round(a.height * 0.72) }), show: false, autoHideMenuBar: true, backgroundColor: '#07050D', icon: this.icon, title: 'MayouWave — Scène', webPreferences: base('ui') });
    harden(w); w.removeMenu(); this.stage = w;
    w.once('ready-to-show', () => { w.show(); if (other) w.setFullScreen(true); this.onVisibility(); this.broadcast('stage', true); });
    w.on('closed', () => { if (this.stage === w) this.stage = null; this.onVisibility(); this.broadcast('stage', false); });
    void w.loadURL(page('index.html?stage'));
  }

  /* ---------- Paroles détachées ---------- */
  toggleLyrics(show?: boolean): void {
    const vis = !!this.lyrics && !this.lyrics.isDestroyed() && this.lyrics.isVisible(), want = show ?? !vis;
    this.store.set({ lyricsWindow: { visible: want } });
    if (!want) { this.lyrics?.hide(); this.onVisibility(); return; }
    if (this.lyrics && !this.lyrics.isDestroyed()) { this.lyrics.showInactive(); this.onVisibility(); return; }
    const s = this.store.value.lyricsWindow, a = screen.getPrimaryDisplay().workArea;
    const r = { x: s.x ?? Math.round(a.x + (a.width - s.width) / 2), y: s.y ?? a.y + a.height - s.height - 60, width: s.width, height: s.height };
    const w = new BrowserWindow({ ...(this.onScreen(r) ? r : { width: r.width, height: r.height }), minWidth: 360, minHeight: 90, show: false, frame: false, transparent: true, resizable: true, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: s.alwaysOnTop, title: 'MayouWave — Paroles', icon: this.icon, webPreferences: base('ui') });
    harden(w);
    this.lyrics = w;
    this.applyLyrics(s, null);
    w.once('ready-to-show', () => { w.showInactive(); this.onVisibility(); });
    let t: NodeJS.Timeout | null = null;
    const save = () => { if (t) clearTimeout(t); t = setTimeout(() => { if (!w.isDestroyed()) this.store.set({ lyricsWindow: w.getBounds() }); }, 400); };
    w.on('move', save); w.on('resize', save);
    w.on('close', (e) => { if (this.quitting) return; e.preventDefault(); this.toggleLyrics(false); });
    void w.loadURL(page('lyrics.html'));
  }
  applyLyrics(s: Settings['lyricsWindow'], prev: Settings['lyricsWindow'] | null): void {
    const w = this.lyrics;
    if (!w || w.isDestroyed()) return;
    if (!prev || prev.alwaysOnTop !== s.alwaysOnTop) w.setAlwaysOnTop(s.alwaysOnTop, 'screen-saver');
    if (!prev || prev.locked !== s.locked) { w.setIgnoreMouseEvents(s.locked, { forward: true }); w.setMovable(!s.locked); }
  }
  destroyAll(): void { this.stopDrag(); if (this.filmTimer) clearInterval(this.filmTimer); for (const w of [this.widget, this.video, this.lyrics, this.stage, this.main, this.engine]) if (w && !w.isDestroyed()) w.destroy(); }
}
