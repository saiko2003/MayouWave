import type { EngineCommand, EngineConfig, EngineEvent, EngineLoad } from '@shared/engine';
import { EQ_FREQS } from '@shared/engine';

/** Moteur audio unique. Deux platines, jamais plus : la seconde ne sert qu'au préchargement et aux fondus. */
declare global { interface Window { engine: { on(cb: (c: EngineCommand) => void): void; send(e: EngineEvent): void } } }
const bridge = window.engine;
const emit = (e: EngineEvent): void => bridge.send(e);

interface Deck { el: HTMLAudioElement; gain: GainNode; load: EngineLoad | null; ready: boolean; wantPlay: boolean }
const ctx = new AudioContext({ latencyHint: 'playback' });
const preamp = ctx.createGain();
const filters = EQ_FREQS.map((f, i) => {
  const b = ctx.createBiquadFilter();
  b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
  b.frequency.value = f; b.Q.value = 1.1; b.gain.value = 0;
  return b;
});
/* ---------- Effets d'écoute : chacun n'entre dans la chaîne que s'il sert ---------- */
const bassShelf = ctx.createBiquadFilter(); bassShelf.type = 'lowshelf'; bassShelf.frequency.value = 95; bassShelf.gain.value = 0;
let pitcher: AudioWorkletNode | null = null, pitchReady: Promise<void> | null = null;
const wet = ctx.createGain(), dry = ctx.createGain(), room = ctx.createConvolver(), fxOut = ctx.createGain(), fxIn = ctx.createGain(); wet.gain.value = 0;
let roomSize = -1;
/** Réverbération : bruit filtré à décroissance exponentielle, calculé une fois par taille de pièce. */
function impulse(size: number): void {
  const k = Math.round(size * 10) / 10; if (k === roomSize) return; roomSize = k;
  const sec = 1.2 + k * 3.6, len = Math.round(ctx.sampleRate * sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { const x = i / len, damp = 0.12 + 0.6 * (1 - x) ** 2; lp += ((Math.random() * 2 - 1) - lp) * damp; d[i] = lp * Math.min(1, i / 400) * (1 - x) ** 2 * Math.exp(-3.2 * x); } }
  room.buffer = b;
}
const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2), side = ctx.createGain(), sideInv = ctx.createGain(), wideL = ctx.createGain(), wideR = ctx.createGain(); side.gain.value = 0.45; sideInv.gain.value = -0.45;
split.connect(wideL, 0); split.connect(side, 0); split.connect(sideInv, 1); split.connect(wideR, 1);
const crossL = ctx.createGain(), crossR = ctx.createGain(); side.connect(crossL); sideInv.connect(crossL); const inv = ctx.createGain(); inv.gain.value = -1; crossL.connect(inv); inv.connect(crossR);
crossL.connect(wideL); crossR.connect(wideR); wideL.connect(merge, 0, 0); wideR.connect(merge, 0, 1);
const orbit = ctx.createPanner(); orbit.panningModel = 'HRTF'; orbit.distanceModel = 'linear'; orbit.rolloffFactor = 0; let orbitTimer: number | null = null, angle = 0;
function spin(on: boolean): void { if (on === (orbitTimer != null)) return; if (orbitTimer != null) { clearInterval(orbitTimer); orbitTimer = null; return; } orbitTimer = window.setInterval(() => { if (!cur.wantPlay) return; angle += 0.0393; const t = ctx.currentTime; orbit.positionX.setTargetAtTime(Math.sin(angle) * 1.6, t, 0.05); orbit.positionZ.setTargetAtTime(-Math.cos(angle) * 1.6, t, 0.05); }, 50); }
function loadPitch(): void { pitchReady ??= ctx.audioWorklet.addModule('/pitch-worklet.js').then(() => { pitcher = new AudioWorkletNode(ctx, 'mayou-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }); wired = ''; applyConfig(cfg); }).catch((e: unknown) => { pitchReady = null; emit({ e: 'notice', message: `Changement de hauteur indisponible : ${(e as Error).message}` }); }); }
const pan = ctx.createStereoPanner();
const limiter = ctx.createDynamicsCompressor();
limiter.threshold.value = -1.5; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.12;
const master = ctx.createGain();
const fade = ctx.createGain();
const analyser = ctx.createAnalyser();
analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0; analyser.minDecibels = -90; analyser.maxDecibels = -12;

let cfg: EngineConfig = { volume: 0.7, muted: false, rate: 1, preservePitch: true, crossfadeSec: 0, gapless: true, limiter: true, eqEnabled: false, eqPreamp: 0, eqBands: EQ_FREQS.map(() => 0), balance: 0, normalize: true, outputDevice: '', pauseOnDisconnect: true, levelsFps: 30, fx: { bass: 0, pitch: 0, reverb: 0, room: 0.6, spatial: 'off', preset: 'none' } };
let wired = '';
/** Les effets inactifs sortent réellement de la chaîne. */
function wire(): void {
  const fx = cfg.fx, boosted = fx.bass > 0 || fx.reverb > 0 || cfg.eqEnabled, lim = cfg.limiter || boosted;
  const key = `${cfg.eqEnabled}|${lim}|${fx.bass > 0}|${fx.pitch !== 0 && !!pitcher}|${fx.reverb > 0}|${fx.spatial}`;
  if (key === wired) return;
  wired = key;
  for (const n of [preamp, ...filters, bassShelf, fxIn, wet, dry, room, fxOut, merge, orbit, pan, limiter, master, fade, ...(pitcher ? [pitcher] : [])]) n.disconnect();
  const head: AudioNode[] = [preamp, ...(cfg.eqEnabled ? filters : []), ...(fx.bass > 0 ? [bassShelf] : []), ...(fx.pitch !== 0 && pitcher ? [pitcher] : []), fxIn], tail: AudioNode[] = [fxOut, pan, ...(lim ? [limiter] : []), master, fade];
  for (const c of [head, tail]) for (let i = 0; i < c.length - 1; i++) c[i]!.connect(c[i + 1]!);
  let last: AudioNode = fxIn;
  if (fx.reverb > 0) { impulse(fx.room); const mix = ctx.createGain(); last.connect(dry); dry.connect(mix); last.connect(room); room.connect(wet); wet.connect(mix); last = mix; }
  if (fx.spatial === 'wide') { last.connect(split); last = merge; } else if (fx.spatial === 'orbit') { last.connect(orbit); last = orbit; }
  last.connect(fxOut); spin(fx.spatial === 'orbit');
  // L'analyse est prise avant le volume : le visuel ne dépend pas du niveau d'écoute.
  pan.connect(analyser);
  fade.connect(ctx.destination);
}
const ramp = (p: AudioParam, v: number, t = 0.03): void => { p.cancelScheduledValues(ctx.currentTime); p.setTargetAtTime(v, ctx.currentTime, t); };

function makeDeck(): Deck {
  const el = new Audio();
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  const gain = ctx.createGain();
  ctx.createMediaElementSource(el).connect(gain).connect(preamp);
  const d: Deck = { el, gain, load: null, ready: false, wantPlay: false };
  el.addEventListener('canplay', () => { d.ready = true; });
  el.addEventListener('playing', () => { if (d === cur) report('playing'); });
  el.addEventListener('pause', () => { if (d === cur && d.load && !el.ended && !d.wantPlay) report('paused'); });
  el.addEventListener('waiting', () => { if (d === cur && d.wantPlay && !el.ended) report('buffering'); });
  el.addEventListener('durationchange', () => { if (d === cur && d.load) report(currentStatus()); });
  el.addEventListener('ended', () => { if (d === cur && d.load) onEnded(d); });
  el.addEventListener('error', () => {
    if (!d.load || !el.error) return;
    if (d === cur) emit({ e: 'error', playId: d.load.playId, code: el.error.code, positionMs: el.currentTime * 1000 || d.load.startMs, message: el.error.message });
    else clear(d);
  });
  return d;
}
let cur = makeDeck();
let other = makeDeck();
let switching = false;
let gapTimer: number | null = null;
/** Avance donnée au titre suivant, corrigée à chaque enchaînement d'après le recouvrement mesuré. */
let lead = Number(localStorage.getItem('avance') ?? 0) || 0, joinPoll: number | null = null, joined = false;
function learn(overlap: number): void { lead = Math.max(-60, Math.min(80, lead - overlap * 0.7)); localStorage.setItem('avance', lead.toFixed(1)); }
/** À un instant donné : temps restant du titre qui finit + temps déjà joué du suivant = recouvrement. */
function watchJoin(a: Deck, b: Deck): void {
  joined = false;
  const id = b.load!.playId, from = a.load, end = performance.now() + 500;
  if (joinPoll != null) clearInterval(joinPoll);
  let endedAt = 0;
  joinPoll = window.setInterval(() => {
    const now = performance.now(), at = b.el.currentTime * 1000;
    if (!endedAt && (a.el.ended || a.load !== from)) endedAt = now;
    if (at > 0 || now > end) {
      clearInterval(joinPoll!); joinPoll = null;
      if (at <= 0) return;
      const overlap = endedAt ? at - (now - endedAt) : at + (dur(a) - a.el.currentTime * 1000);
      joined = !endedAt; if (Math.abs(overlap) < 300) learn(overlap);
      emit({ e: 'notice', message: `gap:${id}:${-Math.round(overlap)}` });
    }
  }, 4);
}
let loop: { a: number | null; b: number | null } = { a: null, b: null };

const dur = (d: Deck): number => (Number.isFinite(d.el.duration) ? d.el.duration * 1000 : 0);
const currentStatus = (): 'loading' | 'playing' | 'paused' | 'buffering' => (!cur.ready ? 'loading' : cur.wantPlay ? (cur.el.paused || cur.el.readyState < 3 ? 'buffering' : 'playing') : 'paused');
function report(status: 'loading' | 'playing' | 'paused' | 'buffering'): void {
  if (!cur.load) return;
  emit({ e: 'status', playId: cur.load.playId, status, positionMs: cur.el.currentTime * 1000, durationMs: dur(cur) });
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = cur.wantPlay ? 'playing' : 'paused';
  sessionPosition();
}
const deckGain = (l: EngineLoad): number => (cfg.normalize && l.gainDb != null ? Math.min(2, 10 ** (l.gainDb / 20)) : 1);

function clear(d: Deck): void {
  d.wantPlay = false; d.ready = false; d.load = null;
  d.el.pause();
  if (d.el.hasAttribute('src')) { d.el.removeAttribute('src'); d.el.load(); }
}
function applyRate(d: Deck): void { d.el.preservesPitch = cfg.preservePitch; d.el.defaultPlaybackRate = cfg.rate; d.el.playbackRate = cfg.rate; }
function prime(d: Deck, l: EngineLoad): void {
  clear(d);
  d.load = l;
  d.el.src = l.url;
  applyRate(d);
  if (l.startMs > 0) d.el.addEventListener('loadedmetadata', () => { if (d.load === l) d.el.currentTime = l.startMs / 1000; }, { once: true });
  d.el.load();
}
async function start(d: Deck): Promise<void> {
  d.wantPlay = true;
  const l = d.load;
  if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  try { await d.el.play(); } catch (e) {
    // AbortError : une demande plus récente a remplacé celle-ci.
    if (d.load === l && (e as Error).name === 'NotAllowedError') emit({ e: 'notice', message: 'Lecture refusée par le système.' });
  }
}
function setGainNow(d: Deck, v: number): void { d.gain.gain.cancelScheduledValues(ctx.currentTime); d.gain.gain.setValueAtTime(v, ctx.currentTime); }
function cancelGap(): void { if (gapTimer != null) { clearTimeout(gapTimer); gapTimer = null; } }

function load(l: EngineLoad): void {
  cancelGap();
  switching = false;
  clear(other);
  // Un seul titre audible : l'ancien est coupé avant de charger le nouveau.
  setGainNow(cur, 0);
  loop = { a: null, b: null };
  prime(cur, l);
  setGainNow(cur, deckGain(l));
  void session(l);
  if (l.autoplay) void start(cur); 
  emit({ e: 'status', playId: l.playId, status: 'loading', positionMs: l.startMs, durationMs: 0 });
}
function swap(gapMs: number): void {
  const old = cur;
  cur = other; other = old;
  emit({ e: 'advanced', playId: cur.load!.playId, gapMs });
  loop = { a: null, b: null };
  void session(cur.load!);
  report(currentStatus());
}
function crossfade(sec: number): void {
  if (!other.load || switching) return;
  switching = true;
  const from = cur, to = other, target = deckGain(to.load!), t = ctx.currentTime;
  const steps = 32, up = new Float32Array(steps), down = new Float32Array(steps), g0 = from.gain.gain.value;
  for (let i = 0; i < steps; i++) { const x = i / (steps - 1); up[i] = Math.sin((x * Math.PI) / 2) * target; down[i] = Math.cos((x * Math.PI) / 2) * g0; }
  to.gain.gain.cancelScheduledValues(t); from.gain.gain.cancelScheduledValues(t);
  to.gain.gain.setValueCurveAtTime(up, t, sec); from.gain.gain.setValueCurveAtTime(down, t, sec);
  void start(to);
  const id = from.load?.playId;
  swap(-sec * 1000);
  setTimeout(() => { switching = false; if (other === from && from.load?.playId === id) clear(from); }, sec * 1000 + 60);
}
function onEnded(d: Deck): void {
  cancelGap();
  if (other.load && other.ready && !switching) {
    setGainNow(other, deckGain(other.load));
    if (other.el.paused) { if (!joined) watchJoin(d, other); void start(other); }
    joined = false;
    swap(0);
    clear(d);
  } else {
    const id = d.load!.playId;
    d.wantPlay = false;
    emit({ e: 'ended', playId: id });
  }
}

/** Surveillance fine : boucle A/B, fondu, enchaînement. Indépendante du rendu, donc active fenêtre masquée. */
setInterval(() => {
  if (!cur.load || !cur.wantPlay || cur.el.paused) return;
  const pos = cur.el.currentTime * 1000, d = dur(cur);
  if (loop.a != null && loop.b != null && pos >= loop.b) { cur.el.currentTime = loop.a / 1000; return; }
  if (!d || switching || !other.load || !other.ready || cur.load.live) return;
  const left = (d - pos) / cur.el.playbackRate;
  const xf = Math.min(cfg.crossfadeSec, d / 3000, dur(other) ? dur(other) / 3000 : cfg.crossfadeSec);
  if (cfg.crossfadeSec > 0 && xf > 0.2) { if (left <= xf * 1000) crossfade(Math.max(0.2, left / 1000)); } else if (cfg.gapless && left < 220 && gapTimer == null) {
    const target = other;
    gapTimer = window.setTimeout(() => { gapTimer = null; if (target === other && target.load && cur.wantPlay && !switching) { setGainNow(target, deckGain(target.load)); watchJoin(cur, target); void start(target); } }, Math.max(0, left - lead));
  }
}, 25);
setInterval(() => { if (cur.load && cur.wantPlay && !cur.el.paused) emit({ e: 'position', playId: cur.load.playId, positionMs: cur.el.currentTime * 1000, durationMs: dur(cur) }); }, 1000);

/* ---------- Analyse du signal réellement décodé ---------- */
const BANDS = 48;
const bins = new Uint8Array(analyser.frequencyBinCount), wave = new Float32Array(1024), smooth = new Float32Array(BANDS);
let levelsOn = false, levelTimer: number | null = null, silent = false, prevLow = 0, sm = { bass: 0, mid: 0, high: 0, rms: 0 }, beat = 0;
const follow = (prev: number, v: number): number => prev + (v - prev) * (v > prev ? 0.55 : 0.14);
function levels(): void {
  analyser.getByteFrequencyData(bins);
  analyser.getFloatTimeDomainData(wave);
  const hz = ctx.sampleRate / analyser.fftSize;
  let sq = 0;
  for (const s of wave) sq += s * s;
  const bands: number[] = [];
  let low = 0, mid = 0, high = 0, nl = 0, nm = 0, nh = 0;
  for (let b = 0; b < BANDS; b++) {
    const f0 = 35 * (15000 / 35) ** (b / BANDS), f1 = 35 * (15000 / 35) ** ((b + 1) / BANDS);
    const i0 = Math.max(1, Math.floor(f0 / hz)), i1 = Math.max(i0 + 1, Math.ceil(f1 / hz));
    let m = 0;
    for (let i = i0; i < i1; i++) m = Math.max(m, bins[i] ?? 0);
    const v = (m / 255) ** 1.5;
    smooth[b] = follow(smooth[b]!, v);
    bands.push(Math.round(smooth[b]! * 1000) / 1000);
    if (f1 < 180) { low += v; nl++; } else if (f0 < 2500) { mid += v; nm++; } else { high += v; nh++; }
  }
  const bassRaw = low / Math.max(1, nl);
  // Mise en avant des attaques de basse, bornée pour éviter tout flash.
  const hit = Math.min(1, bassRaw * 0.75 + Math.max(0, bassRaw - prevLow) * 1.4);
  // Impulsion : front montant des basses par rapport à leur moyenne récente, qui s'éteint avec inertie.
  beat = Math.max(beat * 0.86, Math.min(1, Math.max(0, bassRaw - prevLow - 0.03) * 4.2));
  prevLow = follow(prevLow, bassRaw);
  sm = { bass: follow(sm.bass, hit), mid: follow(sm.mid, mid / Math.max(1, nm)), high: follow(sm.high, high / Math.max(1, nh)), rms: follow(sm.rms, Math.min(1, Math.sqrt(sq / wave.length) * 2.4)) };
  const quiet = sm.rms < 0.004 && sm.bass < 0.01 && sm.mid < 0.01 && sm.high < 0.01;
  if (quiet && silent) return;
  silent = quiet;
  emit({ e: 'levels', levels: quiet ? { bass: 0, mid: 0, high: 0, rms: 0, beat: 0, bands: bands.map(() => 0) } : { ...sm, beat, bands } });
}
function setLevels(on: boolean): void {
  levelsOn = on;
  if (levelTimer != null) { clearInterval(levelTimer); levelTimer = null; }
  if (on) { silent = false; levelTimer = window.setInterval(levels, 1000 / Math.max(5, cfg.levelsFps)); }
}

/* ---------- Commandes multimédias Windows (SMTC) ---------- */
let artUrl: string | null = null;
async function session(l: EngineLoad): Promise<void> {
  if (!('mediaSession' in navigator)) return;
  const base = { title: l.meta.title, artist: l.meta.artist, album: l.meta.album };
  navigator.mediaSession.metadata = new MediaMetadata(base);
  if (!l.meta.artwork) return;
  try {
    const b = await (await fetch(l.meta.artwork)).blob();
    if (cur.load !== l) return;
    if (artUrl) URL.revokeObjectURL(artUrl);
    artUrl = URL.createObjectURL(b);
    navigator.mediaSession.metadata = new MediaMetadata({ ...base, artwork: [{ src: artUrl, sizes: '512x512', type: b.type || 'image/webp' }] });
  } catch { /* pochette indisponible */ }
}
function sessionPosition(): void {
  const d = dur(cur) / 1000;
  try { if (d > 0) navigator.mediaSession.setPositionState({ duration: d, playbackRate: cur.el.playbackRate, position: Math.min(d, cur.el.currentTime) }); else navigator.mediaSession.setPositionState(); } catch { /* valeurs transitoires */ }
}
const act = (a: MediaSessionAction, f: MediaSessionActionHandler): void => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* action non prise en charge */ } };
act('play', () => emit({ e: 'action', action: 'play' }));
act('pause', () => emit({ e: 'action', action: 'pause' }));
act('stop', () => emit({ e: 'action', action: 'stop' }));
act('nexttrack', () => emit({ e: 'action', action: 'next' }));
act('previoustrack', () => emit({ e: 'action', action: 'prev' }));
act('seekto', (d) => { if (d.seekTime != null) emit({ e: 'actionSeek', ms: d.seekTime * 1000 }); });

/* ---------- Sorties audio ---------- */
let devices: { id: string; label: string }[] = [];
let sink = '';
async function listDevices(): Promise<void> {
  const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'communications').map((d) => ({ id: d.deviceId === 'default' ? '' : d.deviceId, label: d.label || 'Sortie audio' }));
  const lost = devices.filter((d) => !list.some((x) => x.label === d.label));
  const wasDefault = devices.find((d) => d.id === '')?.label;
  const usingLost = lost.some((d) => (sink ? d.id === sink : d.id === '' || d.label === wasDefault));
  devices = list;
  emit({ e: 'devices', list });
  if (usingLost) {
    if (cfg.pauseOnDisconnect && cur.wantPlay) { pause(); emit({ e: 'deviceLost' }); }
    if (sink && !list.some((d) => d.id === sink)) await setSink('');
  }
}
async function setSink(id: string): Promise<void> {
  const c = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
  if (id === sink || !c.setSinkId) return;
  try { await c.setSinkId(id); sink = id; } catch { sink = ''; emit({ e: 'notice', message: 'Cette sortie audio est indisponible. Retour à la sortie par défaut.' }); await c.setSinkId('').catch(() => {}); }
}
navigator.mediaDevices.addEventListener('devicechange', () => { void listDevices(); });

function pause(): void { cur.wantPlay = false; cancelGap(); cur.el.pause(); if (switching || !other.el.paused) { other.wantPlay = false; other.el.pause(); } report('paused'); }
function applyConfig(c: EngineConfig): void {
  const fps = c.levelsFps !== cfg.levelsFps;
  cfg = c;
  wire();
  ramp(master.gain, c.muted ? 0 : c.volume ** 2);
  ramp(preamp.gain, c.eqEnabled ? 10 ** (c.eqPreamp / 20) : 1);
  filters.forEach((f, i) => ramp(f.gain, c.eqBands[i] ?? 0));
  ramp(pan.pan, c.balance);
  ramp(bassShelf.gain, c.fx.bass); ramp(wet.gain, c.fx.reverb * 1.5); ramp(dry.gain, 1 - c.fx.reverb * 0.35); if (c.fx.reverb > 0) impulse(c.fx.room);
  if (c.fx.pitch !== 0) { if (!pitcher) loadPitch(); else ramp(pitcher.parameters.get('ratio')!, 2 ** (c.fx.pitch / 12), 0.02); }
  for (const d of [cur, other]) { applyRate(d); if (d.load && !switching) ramp(d.gain.gain, deckGain(d.load)); }
  if (fps && levelsOn) setLevels(true);
  void setSink(c.outputDevice);
  sessionPosition();
}

bridge.on((c) => {
  switch (c.c) {
    case 'load': load(c.p); break;
    case 'preload': if (!switching) { cancelGap(); prime(other, c.p); setGainNow(other, 0); } break;
    case 'cancelPreload': if (!switching) { cancelGap(); clear(other); } break;
    case 'skipToPreloaded': if (other.load?.playId === c.playId && other.ready) crossfade(0.25); break;
    case 'play': if (cur.load) void start(cur); break;
    case 'pause': pause(); break;
    case 'stop': clear(cur); clear(other); break;
    case 'seek':
      if (!cur.load) break;
      cancelGap();
      if (switching) { switching = false; setGainNow(cur, deckGain(cur.load)); clear(other); } else if (!other.el.paused) { other.el.pause(); other.wantPlay = false; other.el.currentTime = 0; }
      cur.el.currentTime = Math.max(0, Math.min(c.ms / 1000, Number.isFinite(cur.el.duration) ? cur.el.duration - 0.05 : Infinity));
      report(currentStatus());
      break;
    case 'config': applyConfig(c.cfg); break;
    case 'loop': loop = { a: c.a, b: c.b }; break;
    case 'levels': setLevels(c.on); break;
    case 'sleepFade': {
      const t = ctx.currentTime;
      fade.gain.cancelScheduledValues(t); fade.gain.setValueAtTime(fade.gain.value, t); fade.gain.linearRampToValueAtTime(0.0001, t + c.sec);
      setTimeout(() => { if (fade.gain.value < 0.02) { pause(); emit({ e: 'faded' }); setTimeout(() => ramp(fade.gain, 1), 300); } }, c.sec * 1000 + 80);
      break;
    }
    case 'cancelFade': ramp(fade.gain, 1, 0.1); break;
    case 'nudge': cur.el.playbackRate = cfg.rate * c.rate; setTimeout(() => { cur.el.playbackRate = cfg.rate; }, c.ms); break;
  }
});
wire();
void listDevices();
emit({ e: 'ready' });
