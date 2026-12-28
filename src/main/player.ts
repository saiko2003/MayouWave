import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { Levels, OfficialCommand, OfficialService, OutputDevice, PlayContext, PlayerSnapshot, QueueItem, QueueSnapshot, Settings, Track } from '@shared/types';
import * as Q from '@shared/queue';
import type { EngineCommand, EngineEvent, EngineLoad } from '@shared/engine';
import type { Db } from './db';

export interface PlayFailure { code: string; message: string; retry: boolean }
export interface PlayerDeps {
  db: Db;
  settings: () => Settings;
  send: (c: EngineCommand) => void;
  /** Dernier incident rencontré par le protocole audio pour cette lecture. */
  failure: (playId: number) => PlayFailure | null;
  suggest: (seed: Track, exclude: Set<string>) => Promise<Track[]>;
  forget: (playId: number) => void;
  /** Lecteur officiel visible (YouTube, SoundCloud). */
  official: (c: OfficialCommand) => void;
  officialVisible: () => boolean;
  /** Rouvre la vidéo que l'utilisateur avait fermée : un geste de lecture le demande. */
  officialReopen?: () => void;
  /** Source choisie par l'utilisateur pour ce même enregistrement. */
  preferred: (t: Track) => Track | null;
  /** Même enregistrement, écoutable en entier : résultat déjà connu, ou recherche limitée dans le temps. */
  knownFull: (t: Track) => Track | null | undefined;
  findFull: (t: Track, waitMs: number) => Promise<Track | null>;
  forgetFull: (t: Track) => void;
}
const OFFICIAL_ERRORS: Record<number, string> = { 2: 'Ce lien YouTube est invalide.', 5: 'Le lecteur YouTube ne peut pas lire cette vidéo.', 100: 'Cette vidéo a été retirée ou rendue privée.', 101: 'Le propriétaire de cette vidéo réserve sa lecture à YouTube.', 150: 'Le propriétaire de cette vidéo réserve sa lecture à YouTube.', 153: 'YouTube refuse la lecture intégrée de cette vidéo.' };
type Events = { snapshot: [PlayerSnapshot]; queue: [QueueSnapshot]; levels: [Levels]; devices: [OutputDevice[]]; notice: [string]; missing: [Track]; listened: [{ track: Track; startedAt: number; ms: number; completed: boolean }]; gap: [number] };
export type GatedCommand = { type: 'play' | 'pause' | 'next' | 'prev' } | { type: 'seek'; ms: number } | { type: 'track'; track: Track };

interface Saved { queue: Q.QueueState; context: PlayContext | null; positionMs: number }
const PRELOAD_MS = 20000;
const serviceOf = (t: Track): OfficialService => (t.provider === 'soundcloud' || t.provider === 'mixcloud' ? t.provider : 'youtube');
const partial = (t: Track): boolean => t.playability !== 'full' && t.playability !== 'embed';

export class Player extends EventEmitter<Events> {
  q: Q.QueueState = Q.emptyQueue();
  private context: PlayContext | null = null;
  private snap: PlayerSnapshot;
  private anchor = performance.now();
  private playId = 0;
  /** Titre en cours de lecture et titre préchargé, reliés à leur identifiant de lecture. */
  private plays = new Map<number, QueueItem>();
  private current = 0;
  private pre: { playId: number; uid: string } | null = null;
  private wantPlay = false;
  private loaded = false;
  private retries = 0;
  private retryTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private sleepTimer: NodeJS.Timeout | null = null;
  private restorePoint: Q.QueueState | null = null;
  private listen: { track: Track; startedAt: number; ms: number; lastPos: number; lastAt: number } | null = null;
  private autoBusy = false;
  private levelsOn = false;
  private officialFail: PlayFailure | null = null;
  devices: OutputDevice[] = [];
  /** Branché par le salon : renvoie true si la commande a été prise en charge à distance. */
  gate: ((c: GatedCommand) => boolean) | null = null;

  constructor(private d: PlayerDeps) {
    super();
    const s = d.settings();
    this.snap = { sessionId: randomUUID(), rev: 0, status: 'idle', item: null, context: null, positionMs: 0, durationMs: 0, seekable: false, rate: 1, volume: s.volume, muted: s.muted, shuffle: false, repeat: 'off', error: null, loop: { a: null, b: null }, sleep: { mode: 'off', endsAt: null }, analysis: true, source: null, hasNext: false, hasPrev: false, liked: false, room: null, official: null, held: false };
    this.restore();
  }

  /* ---------- État ---------- */
  position(): number {
    const p = this.snap.status === 'playing' ? this.snap.positionMs + (performance.now() - this.anchor) * this.snap.rate : this.snap.positionMs;
    return Math.max(0, this.snap.durationMs ? Math.min(p, this.snap.durationMs) : p);
  }
  snapshot(): PlayerSnapshot { return { ...this.snap, positionMs: this.position() }; }
  queueSnapshot(): QueueSnapshot {
    return { rev: this.snap.rev, current: this.q.current, manual: this.q.manual, upcoming: this.q.upcoming.slice(0, 300), history: this.q.history.slice(-60), canRestore: !!this.restorePoint, total: this.q.manual.length + this.q.upcoming.length };
  }
  private patch(p: Partial<PlayerSnapshot>, position?: number): void {
    const pos = position ?? this.position();
    this.anchor = performance.now();
    const cur = this.q.current;
    this.snap = { ...this.snap, ...p, positionMs: pos, rev: this.snap.rev + 1, item: cur, context: this.context, shuffle: this.q.shuffle, repeat: this.q.repeat, hasNext: !!Q.peekNext(this.q, false), hasPrev: !!cur, liked: cur ? !!this.d.db.get('SELECT 1 FROM likes WHERE track_id=?', cur.track.id) : false };
    this.emit('snapshot', this.snap);
  }
  refresh(): void { this.patch({}); }
  private queueChanged(): void { this.patch({}); this.emit('queue', this.queueSnapshot()); this.save(); this.reviewPreload(); }

  save(now = false): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    const write = () => { this.saveTimer = null; this.d.db.kvSet('player', { queue: this.q, context: this.context, positionMs: this.position() } satisfies Saved); };
    if (now) write(); else this.saveTimer = setTimeout(write, 700);
  }
  private restore(): void {
    let s: Saved | null = null;
    try { s = this.d.db.kvGet<Saved>('player'); } catch { /* état illisible : on repart d'une file vide */ }
    if (!s?.queue) return;
    this.q = { ...Q.emptyQueue(), ...s.queue };
    this.context = s.context;
    if (this.q.current) this.patch({ status: 'paused', durationMs: this.q.current.track.durationMs, seekable: !this.q.current.track.live, official: this.q.current.track.playability === 'embed' ? serviceOf(this.q.current.track) : null, analysis: this.q.current.track.playability !== 'embed' }, this.d.db.kvGet<number>('playerPos') ?? s.positionMs);
  }
  config(): void {
    const s = this.d.settings();
    this.d.send({ c: 'config', cfg: { volume: s.volume, muted: s.muted, rate: this.snap.rate, preservePitch: s.preservePitch, crossfadeSec: s.crossfadeSec, gapless: s.gapless, limiter: s.limiter, eqEnabled: s.eqEnabled, eqPreamp: s.eqPreamp, eqBands: s.eqBands, balance: s.balance, normalize: s.normalize, outputDevice: s.outputDevice, pauseOnDisconnect: s.pauseOnDisconnect, levelsFps: s.widget.gameMode ? 20 : { ultra: 60, high: 45, balanced: 30, gaming: 20, eco: 15 }[s.gfx], fx: s.fx } });
    if (this.snap.official) this.d.official({ c: 'config', volume: s.muted ? 0 : s.volume, rate: this.snap.rate });
    if (this.snap.volume !== s.volume || this.snap.muted !== s.muted) this.patch({ volume: s.volume, muted: s.muted });
  }
  /** Le moteur a (re)démarré : on lui rend configuration et titre. */
  engineReady(): void {
    this.config();
    this.d.send({ c: 'levels', on: this.levelsOn });
    if (this.snap.official) return;
    this.loaded = false;
    if (this.wantPlay && this.q.current) this.resume(this.q.current);
  }
  setLevels(on: boolean): void { if (on !== this.levelsOn) { this.levelsOn = on; this.d.send({ c: 'levels', on }); } }

  /* ---------- Chargement ---------- */
  trackFor(playId: number): Track | null { return this.plays.get(playId)?.track ?? null; }
  private payload(item: QueueItem, startMs: number, autoplay: boolean): EngineLoad {
    const playId = ++this.playId;
    this.plays.set(playId, item);
    for (const id of this.plays.keys()) if (id < playId - 6 && id !== this.current) { this.plays.delete(id); this.d.forget(id); }
    const t = item.track;
    return { playId, url: `mayou://audio/${playId}`, startMs: t.live ? 0 : Math.round(startMs), autoplay, gainDb: t.gainDb ?? null, live: !!t.live, meta: { title: t.title, artist: t.artist, album: t.album ?? '', artwork: t.artwork } };
  }
  private load(item: QueueItem, startMs: number, autoplay: boolean, keepRetries = false): void {
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    if (!keepRetries) this.retries = 0;
    this.pre = null;
    this.wantPlay = autoplay;
    this.officialFail = null;
    if (item.track.playability === 'embed') { this.loadOfficial(item, startMs, autoplay); return; }
    if (this.snap.official) this.d.official({ c: 'stop' });
    const p = this.payload(item, startMs, autoplay);
    this.current = p.playId;
    this.loaded = true;
    this.d.send({ c: 'load', p });
    const t = item.track;
    this.patch({ status: 'loading', error: null, official: null, held: false, analysis: true, durationMs: t.durationMs, seekable: !t.live, loop: { a: null, b: null }, source: { codec: t.codec ?? null, bitrate: t.bitrate ?? null, sampleRate: t.sampleRate ?? null, measured: t.provider === 'local' } }, startMs);
  }
  /**
   * YouTube et SoundCloud ne jouent que dans leur lecteur officiel, affiché dans la fenêtre principale, dans la vidéo sur un second écran, ou dans le widget.
   * Aucun des deux à l'écran : la lecture attend, elle ne continue jamais en arrière-plan.
   */
  private loadOfficial(item: QueueItem, startMs: number, autoplay: boolean): void {
    const t = item.track, service = serviceOf(t), s = this.d.settings();
    this.d.send({ c: 'stop' });
    this.current = this.payload(item, startMs, autoplay).playId;
    const hidden = !this.d.officialVisible();
    this.loaded = autoplay && !hidden;
    this.patch({ status: autoplay && !hidden ? 'loading' : 'paused', error: null, official: service, held: autoplay && hidden, analysis: false, durationMs: t.durationMs, seekable: !t.live, loop: { a: null, b: null }, source: { codec: null, bitrate: null, sampleRate: null, measured: false } }, startMs);
    if (this.loaded) this.d.official({ c: 'load', playId: this.current, service, id: t.providerId, startMs: Math.round(startMs), volume: s.muted ? 0 : s.volume, rate: this.snap.rate });
  }
  /** Le lecteur officiel vient de changer de fenêtre : il y reprend là où il en était. */
  officialMoved(): void {
    const cur = this.q.current; if (!this.snap.official || !cur || this.snap.status === 'error') return;
    if (this.wantPlay) this.load(cur, this.position(), true); else this.loaded = false;
  }
  /** Appelé quand le lecteur officiel n'est plus visible nulle part, ou le redevient. */
  officialVisibility(visible: boolean): void {
    if (!this.snap.official || !this.q.current) return;
    if (!visible && this.wantPlay && this.snap.status !== 'error') { this.d.official({ c: 'pause' }); this.patch({ status: 'paused', held: true }); this.emit('notice', 'Lecture en pause : ce service demande que son lecteur reste affiché. Appuie sur lecture pour le rouvrir.'); } else if (visible && this.snap.held) { this.patch({ held: false }); this.play(); }
  }
  onOfficial(e: Extract<EngineEvent, { e: 'status' | 'position' | 'ended' }> | { e: 'error'; playId: number; code: number; message: string }): void {
    if (!this.snap.official || e.playId !== this.current) return;
    if (this.snap.held && e.e === 'status') return;
    if (e.e === 'error') { if (this.q.current) this.d.forgetFull(this.q.current.track); this.officialFail = { code: 'official', message: OFFICIAL_ERRORS[e.code] ?? 'Le lecteur officiel ne peut pas lire ce titre.', retry: false }; this.onEngine({ e: 'error', playId: e.playId, code: 4, positionMs: this.position(), message: `${this.snap.official} ${e.code}` }); return; }
    // Pause faite dans le lecteur officiel lui-même : MayouWave suit.
    if (e.e === 'status' && e.status === 'paused' && this.snap.status === 'playing') this.wantPlay = false; else if (e.e === 'status' && e.status === 'playing') this.wantPlay = true;
    this.onEngine(e);
  }
  /** Le titre suivant est préparé en avance pour un enchaînement sans attente. */
  private reviewPreload(): void {
    const next = Q.peekNext(this.q, true);
    const left = this.snap.durationMs - this.position();
    const due = this.snap.status === 'playing' && !this.snap.official && this.snap.durationMs > 0 && left < PRELOAD_MS + this.d.settings().crossfadeSec * 1000 && this.snap.sleep.mode !== 'track' && this.snap.loop.b == null;
    if (!next || !due) { if (this.pre) { this.pre = null; this.d.send({ c: 'cancelPreload' }); } return; }
    if (this.pre?.uid === next.uid) return;
    // Un simple extrait peut encore devenir le titre entier : rien n'est préparé avant de le savoir.
    if (next.track.playability === 'preview' && !this.d.settings().previews) return;
    if (partial(next.track) && this.d.settings().fullFirst && (this.d.knownFull(next.track) !== null || this.d.preferred(next.track))) return;
    if (next.track.playability !== 'full' && next.track.playability !== 'preview') return;
    const p = this.payload(next, 0, false);
    this.pre = { playId: p.playId, uid: next.uid };
    this.d.send({ c: 'preload', p });
  }
  /** `auto` : enchaînement naturel de la file, sans geste de l'utilisateur. */
  private playItem(item: QueueItem | null, startMs = 0, auto = false): void {
    this.closeListen(false); this.seeking++;
    if (!item) { this.stopAtEnd(); return; }
    const alt = this.d.preferred(item.track);
    if (alt && (alt.playability === 'full' || alt.playability === 'embed') && !alt.missing) { item = { ...item, track: alt }; this.q = { ...this.q, current: item }; }
    if (partial(item.track) && !item.track.live && this.d.settings().fullFirst) {
      const known = this.d.knownFull(item.track);
      if (known) { this.d.db.upsertTrack(known); item = { ...item, track: known }; this.q = { ...this.q, current: item }; } else if (known === undefined) { this.lookFull(item, startMs, auto); return; }
    }
    this.start(item, startMs, auto);
  }
  /** Un titre pas encore chargé repasse par la recherche de la version entière : relancer ne doit jamais glisser un extrait. */
  private resume(item: QueueItem): void { if (partial(item.track)) this.playItem(item, this.position()); else this.load(item, this.position(), true); }
  private seeking = 0;
  private barren = 0;
  /** Le titre n'a qu'un extrait ou une fiche : on cherche d'abord le même enregistrement en entier. */
  private lookFull(item: QueueItem, startMs: number, auto: boolean): void {
    this.halt(); this.wantPlay = true; const n = this.seeking;
    this.patch({ status: 'loading', error: null, official: null, held: false, durationMs: item.track.durationMs, seekable: false }, startMs);
    this.emit('queue', this.queueSnapshot()); this.save();
    void this.d.findFull(item.track, 9000).catch(() => null).then((t) => {
      if (n !== this.seeking || this.loaded || this.q.current?.uid !== item.uid) return;
      if (t) { this.d.db.upsertTrack(t); item = { ...item, track: t }; this.q = { ...this.q, current: item }; }
      if (this.wantPlay) this.start(item, startMs, auto); else { this.patch({ status: 'paused' }, 0); this.emit('queue', this.queueSnapshot()); }
    });
  }
  private start(item: QueueItem, startMs: number, auto: boolean): void {
    const cap = item.track.playability === 'preview' && !this.d.settings().previews ? 'external' : item.track.playability;
    if (cap !== 'full' && cap !== 'preview' && cap !== 'embed') {
      this.halt();
      this.patch({ status: 'error', official: null, held: false, analysis: true, durationMs: item.track.durationMs, error: { code: cap, message: cap === 'login' ? 'Connecte-toi au service pour écouter ce titre.' : 'Pas encore de version entière trouvée pour ce titre.', canRetry: false } }, 0);
      // On le dit sur place, sans changer de page. Dans une playlist ou une file, on passe au suivant, sans boucler à l'infini.
      const flows = auto || (!!this.context && this.context.kind !== 'search'); if (!auto) this.emit('missing', item.track);
      if (flows && ++this.barren < 12 && Q.peekNext(this.q, false)) { const next = Q.advance(this.q, false); if (next) { this.q = next; this.playItem(next.current, 0, true); return; } }
    } else { this.barren = 0; this.load(item, startMs, true); }
    this.emit('queue', this.queueSnapshot());
    this.save();
    void this.extend();
  }
  /** Le suivant est cherché pendant l'écoute : l'enchaînement reste immédiat. */
  private scout(): void {
    const n = Q.peekNext(this.q, true)?.track;
    if (n && partial(n) && !n.live && this.d.settings().fullFirst && !this.d.preferred(n) && this.d.knownFull(n) === undefined) void this.d.findFull(n, 9000).catch(() => null);
  }
  private halt(): void { this.wantPlay = false; this.d.send({ c: 'stop' }); if (this.snap.official) this.d.official({ c: 'stop' }); this.loaded = false; this.pre = null; }
  /** Change la source du titre en cours sans perdre la position ni la file. */
  swapCurrent(t: Track, start = false): void {
    const cur = this.q.current;
    if (!cur) return;
    const at = this.position(), playing = start || this.wantPlay;
    if (t.provider !== 'local') this.d.db.upsertTrack(t);
    this.q = { ...this.q, current: { ...cur, track: t } };
    this.load(this.q.current!, at, playing);
    this.emit('queue', this.queueSnapshot());
    this.save();
  }
  private stopAtEnd(): void {
    this.halt();
    this.patch({ status: this.q.current ? 'paused' : 'idle', error: null }, 0);
    this.save();
  }
  /** « Ma vague » et les radios de titre se prolongent toutes seules. */
  private async extend(): Promise<void> {
    if (this.autoBusy || !this.q.current || this.context?.kind !== 'wave' || this.q.upcoming.length > 4) return;
    this.autoBusy = true;
    try {
      const known = new Set([...this.q.history, ...this.q.upcoming, ...this.q.manual, this.q.current].map((i) => i.track.id));
      const more = await this.d.suggest(this.q.current.track, known);
      if (this.context?.kind === 'wave' && more.length) { this.q = { ...this.q, upcoming: [...this.q.upcoming, ...more.map((t) => Q.makeItem(t, 'auto'))] }; this.queueChanged(); }
    } catch { /* pas de suggestion pour l'instant */ } finally { this.autoBusy = false; }
  }

  /* ---------- Commandes ---------- */
  playTracks(tracks: Track[], index: number, context: PlayContext, startMs = 0): void {
    if (!tracks.length) return;
    if (this.gate?.({ type: 'track', track: tracks[index] ?? tracks[0]! })) return;
    this.d.db.tx(() => { for (const t of tracks) if (t.provider !== 'local') this.d.db.upsertTrack(t); });
    this.context = context;
    this.q = Q.startContext(this.q, tracks, index);
    this.playItem(this.q.current, startMs);
  }
  /** Lecture imposée par un salon, sans repasser par la passerelle. */
  playRemote(track: Track, positionMs: number, playing: boolean): void {
    this.closeListen(false);
    if (track.provider !== 'local') this.d.db.upsertTrack(track);
    this.q = { ...Q.startContext({ ...this.q, manual: [] }, [track], 0), upcoming: [] };
    this.load(this.q.current!, positionMs, playing);
    this.emit('queue', this.queueSnapshot());
  }
  play(force = false): void {
    if (!force && this.gate?.({ type: 'play' })) return;
    const cur = this.q.current;
    if (!cur) { const n = Q.advance(this.q, false); if (n) { this.q = n; this.playItem(n.current); } return; }
    this.d.send({ c: 'cancelFade' });
    if (!this.loaded || this.snap.status === 'error') { this.resume(cur); return; }
    this.wantPlay = true;
    if (this.snap.official) { this.d.officialReopen?.(); if (this.d.officialVisible()) { this.d.official({ c: 'play' }); this.patch({ held: false }); } else this.patch({ held: true }); return; }
    this.d.send({ c: 'play' });
  }
  pause(force = false): void {
    if (!force && this.gate?.({ type: 'pause' })) return;
    this.wantPlay = false;
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    if (this.snap.official) this.d.official({ c: 'pause' }); else this.d.send({ c: 'pause' });
    this.patch({ status: this.q.current ? 'paused' : 'idle', held: false });
    this.save();
  }
  toggle(): void { if (this.wantPlay && !this.snap.held) this.pause(); else this.play(); }
  next(): void {
    if (this.gate?.({ type: 'next' })) return;
    const n = Q.advance(this.q, false);
    if (!n) { this.closeListen(false); this.stopAtEnd(); return; }
    this.q = n;
    this.playItem(n.current);
  }
  /** Après trois secondes on revient au début, sinon au titre réellement écouté avant. */
  prev(): void {
    if (this.gate?.({ type: 'prev' })) return;
    if (this.position() > 3000 || !this.q.history.length) { this.seek(0); return; }
    this.q = Q.goBack(this.q)!;
    this.playItem(this.q.current);
  }
  seek(ms: number, force = false): void {
    if (!this.q.current || !this.snap.seekable) return;
    ms = Math.max(0, this.snap.durationMs ? Math.min(ms, this.snap.durationMs) : ms);
    if (!force && this.gate?.({ type: 'seek', ms })) return;
    if (this.listen) this.listen.lastPos = -1;
    if (this.loaded) { if (this.snap.official) this.d.official({ c: 'seek', ms }); else this.d.send({ c: 'seek', ms }); }
    this.patch({}, ms);
    this.d.db.kvSet('playerPos', ms);
    this.reviewPreload();
  }
  jump(uid: string): void {
    if (this.gate) return;
    const all = [...this.q.manual, ...this.q.upcoming];
    const i = all.findIndex((x) => x.uid === uid);
    if (i >= 0) {
      const item = all[i]!;
      const inManual = i < this.q.manual.length;
      this.q = { ...this.q, history: this.q.current ? [...this.q.history, this.q.current].slice(-200) : this.q.history, current: item, manual: inManual ? this.q.manual.slice(i + 1) : this.q.manual, upcoming: inManual ? this.q.upcoming : this.q.upcoming.slice(i - this.q.manual.length + 1) };
      this.playItem(item);
      return;
    }
    const h = this.q.history.find((x) => x.uid === uid);
    if (h) { this.q = { ...this.q, history: [...this.q.history, ...(this.q.current ? [this.q.current] : [])], current: Q.makeItem(h.track, h.origin) }; this.playItem(this.q.current); }
  }
  enqueue(tracks: Track[], where: 'next' | 'end', index?: number): void {
    if (!tracks.length) return;
    this.d.db.tx(() => { for (const t of tracks) if (t.provider !== 'local') this.d.db.upsertTrack(t); });
    this.q = Q.insert(this.q, tracks, where, index);
    if (!this.q.current) { const n = Q.advance(this.q, false)!; this.q = n; this.playItem(n.current); return; }
    this.queueChanged();
  }
  remove(uids: string[]): void { this.restorePoint = this.q; this.q = Q.removeItems(this.q, uids); this.queueChanged(); }
  move(uid: string, section: 'manual' | 'upcoming', index: number): void { this.q = Q.moveItem(this.q, uid, section, index); this.queueChanged(); }
  clear(what: 'manual' | 'all'): void { this.restorePoint = this.q; this.q = what === 'manual' ? { ...this.q, manual: [] } : { ...this.q, manual: [], upcoming: [], base: [] }; this.queueChanged(); }
  restoreQueue(): void { if (!this.restorePoint) return; const r = this.restorePoint; this.restorePoint = null; this.q = { ...this.q, manual: r.manual, upcoming: r.upcoming, base: r.base }; this.queueChanged(); }
  setShuffle(on: boolean): void { this.q = Q.setShuffle(this.q, on); this.queueChanged(); }
  setRepeat(m: PlayerSnapshot['repeat']): void { this.q = { ...this.q, repeat: m }; this.queueChanged(); }
  setRate(r: number): void { this.patch({ rate: r }); this.config(); }
  setLoop(a: number | null, b: number | null): void { if (a != null && b != null && b - a < 200) return; if (!this.snap.official) this.d.send({ c: 'loop', a, b }); this.patch({ loop: { a, b } }); this.reviewPreload(); }
  nudge(rate: number, ms: number): void { this.d.send({ c: 'nudge', rate, ms }); }
  setSleep(mode: PlayerSnapshot['sleep']['mode'], minutes = 0): void {
    if (this.sleepTimer) { clearTimeout(this.sleepTimer); this.sleepTimer = null; }
    this.d.send({ c: 'cancelFade' });
    const endsAt = mode === 'time' ? Date.now() + minutes * 60000 : null;
    if (endsAt) {
      const sec = Math.min(this.d.settings().sleepFadeSec, minutes * 60);
      this.sleepTimer = setTimeout(() => { if (this.snap.official) { this.sleepTimer = null; this.pause(true); this.patch({ sleep: { mode: 'off', endsAt: null } }); } else this.d.send({ c: 'sleepFade', sec }); }, Math.max(0, minutes * 60000 - sec * 1000));
    }
    this.patch({ sleep: { mode, endsAt } });
    this.reviewPreload();
  }
  setRoom(room: string | null): void { this.patch({ room }); }
  updateTrack(t: Track): void {
    const up = (i: QueueItem): QueueItem => (i.track.id === t.id ? { ...i, track: t } : i);
    this.q = { ...this.q, current: this.q.current && up(this.q.current), manual: this.q.manual.map(up), upcoming: this.q.upcoming.map(up), history: this.q.history.map(up), base: this.q.base.map(up) };
    this.queueChanged();
  }

  /* ---------- Temps réellement écouté ---------- */
  private tickListen(pos: number): void {
    const cur = this.q.current;
    if (!cur) return;
    const now = performance.now();
    if (!this.listen || this.listen.track.id !== cur.track.id) this.listen = { track: cur.track, startedAt: Date.now(), ms: 0, lastPos: pos, lastAt: now };
    const l = this.listen, moved = pos - l.lastPos, wall = now - l.lastAt;
    // Seule une progression continue compte : un saut ne crée pas de temps d'écoute.
    if (l.lastPos >= 0 && moved > 0 && moved <= wall * this.snap.rate + 700) l.ms += Math.min(wall, moved / this.snap.rate + 50);
    l.lastPos = pos; l.lastAt = now;
  }
  private closeListen(completed: boolean): void { const l = this.listen; this.listen = null; if (l && l.ms > 0) this.emit('listened', { track: l.track, startedAt: l.startedAt, ms: Math.round(l.ms), completed }); }

  /* ---------- Événements du moteur ---------- */
  onEngine(e: EngineEvent): void {
    switch (e.e) {
      case 'ready': this.engineReady(); return;
      case 'levels': this.emit('levels', e.levels); return;
      case 'devices': this.devices = e.list; this.emit('devices', e.list); return;
      case 'deviceLost': this.wantPlay = false; this.patch({ status: 'paused' }); this.emit('notice', 'Sortie audio déconnectée. Lecture en pause.'); return;
      case 'notice': { const g = /^gap:\d+:(-?\d+)$/.exec(e.message); if (g) this.emit('gap', Number(g[1])); else this.emit('notice', e.message); return; }
      case 'faded': this.wantPlay = false; this.sleepTimer = null; this.patch({ status: 'paused', sleep: { mode: 'off', endsAt: null } }); this.save(); return;
      case 'action': if (e.action === 'next') this.next(); else if (e.action === 'prev') this.prev(); else if (e.action === 'play') this.play(); else this.pause(); return;
      case 'actionSeek': this.seek(e.ms); return;
    }
    if (e.e === 'advanced') {
      if (e.playId !== this.pre?.playId) return;
      this.closeListen(true);
      const n = Q.advance(this.q, true, this.pre.uid);
      this.pre = null;
      if (!n) return;
      this.q = n;
      this.current = e.playId;
      this.retries = 0;
      const t = n.current!.track;
      this.patch({ status: 'playing', error: null, durationMs: t.durationMs, seekable: !t.live, loop: { a: null, b: null }, source: { codec: t.codec ?? null, bitrate: t.bitrate ?? null, sampleRate: t.sampleRate ?? null, measured: t.provider === 'local' } }, 0);
      this.emit('queue', this.queueSnapshot());
      this.save();
      void this.extend();
      return;
    }
    if (e.playId !== this.current) return; // réponse d'une demande déjà remplacée
    if (e.e === 'status') {
      const status = e.status === 'paused' && this.wantPlay ? 'buffering' : e.status;
      if (status === 'playing') { this.retries = 0; this.tickListen(e.positionMs); }
      this.patch({ status, ...(e.durationMs ? { durationMs: e.durationMs } : {}), ...(status === 'playing' ? { error: null } : {}) }, e.status === 'loading' ? undefined : e.positionMs);
      this.learnDuration(e.durationMs);
      if (status === 'playing') { this.reviewPreload(); this.scout(); }
    } else if (e.e === 'position') {
      this.tickListen(e.positionMs);
      const l = this.snap.loop; if (this.snap.official && l.a != null && l.b != null && e.positionMs >= l.b) { this.seek(l.a, true); return; }
      if (e.durationMs) this.learnDuration(e.durationMs);
      if (this.snap.status === 'playing' && Math.abs(this.position() - e.positionMs) > 60) this.patch({ durationMs: e.durationMs || this.snap.durationMs }, e.positionMs);
      this.d.db.kvSet('playerPos', Math.round(e.positionMs));
      this.reviewPreload();
    } else if (e.e === 'ended') {
      this.closeListen(true);
      if (this.snap.sleep.mode === 'track' || (this.snap.sleep.mode === 'queue' && !Q.peekNext(this.q, true))) { this.wantPlay = false; this.loaded = false; this.patch({ status: 'paused', sleep: { mode: 'off', endsAt: null } }, 0); this.save(); return; }
      if (this.gate) { this.gate({ type: 'next' }); return; }
      const n = Q.advance(this.q, true);
      if (!n) { this.stopAtEnd(); return; }
      this.q = n;
      this.playItem(n.current, 0, true);
    } else if (e.e === 'error') this.onError(e.positionMs, e.code, e.message);
  }
  /** Certaines sources ne donnent la durée qu'une fois le flux ouvert. */
  private learnDuration(ms: number): void {
    const t = this.q.current?.track;
    if (!t || !ms || t.durationMs || t.live) return;
    this.d.db.run('UPDATE tracks SET duration_ms=? WHERE id=?', Math.round(ms), t.id);
    this.q = { ...this.q, current: { ...this.q.current!, track: { ...t, durationMs: Math.round(ms) } } };
  }
  private onError(pos: number, code: number, detail: string): void {
    const f = this.officialFail ?? this.d.failure(this.current) ?? { code: code === 2 ? 'network' : 'decode', message: code === 2 ? 'La connexion a été interrompue.' : 'Ce fichier est illisible ou son format n’est pas pris en charge.', retry: code === 2 };
    console.warn('[lecture]', f.code, detail);
    this.loaded = false;
    const item = this.q.current;
    if (f.retry && item && this.wantPlay && this.retries < 4) {
      const wait = Math.min(8000, 700 * 2 ** this.retries++);
      this.patch({ status: 'buffering' }, pos);
      this.retryTimer = setTimeout(() => { this.retryTimer = null; if (this.q.current === item && this.wantPlay) this.load(item, pos, true, true); }, wait);
      return;
    }
    this.patch({ status: 'error', error: { code: f.code, message: f.message, canRetry: true } }, pos);
    this.wantPlay = false;
    // Un titre illisible ne bloque pas la file, sauf si tout échoue.
    if (!f.retry && Q.peekNext(this.q, false) && !this.gate) setTimeout(() => { if (this.snap.status === 'error' && this.q.current === item) this.next(); }, 2500);
  }
  shutdown(): void { this.closeListen(false); this.d.db.kvSet('playerPos', Math.round(this.position())); this.save(true); }
}
