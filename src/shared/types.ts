/** Types communs au processus principal, au moteur audio et aux fenêtres. */
export const PROVIDER_IDS = ['local', 'audius', 'archive', 'radio', 'url', 'jamendo', 'deezer', 'spotify', 'soundcloud', 'youtube', 'itunes', 'openverse', 'bandcamp', 'mixcloud', 'hearthis', 'ccmixter', 'musicbrainz', 'unknown'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** Ce que l'on peut réellement faire d'un résultat. */
export const PLAYABILITIES = ['full', 'embed', 'preview', 'login', 'external', 'unavailable'] as const;
/** « embed » : lecture complète, mais seulement dans le lecteur officiel visible du service. */
export type Playability = (typeof PLAYABILITIES)[number];
export const playable = (p: Playability): boolean => p === 'full' || p === 'embed';

export const VERSIONS = ['studio', 'live', 'remix', 'mashup', 'cover', 'acoustic', 'instrumental', 'spedup', 'nightcore', 'slowed', 'extended', 'clean', 'demo', 'edit'] as const;
export type VersionTag = (typeof VERSIONS)[number];
/** Nature d'une vidéo musicale, distincte de la version de l'enregistrement. */
export const FORMS = ['audio', 'clip', 'topic', 'lyrics', 'visualizer'] as const;
export type FormTag = (typeof FORMS)[number];

/** Métadonnées durables. Aucune URL temporaire ni chemin local ici. */
export interface Track {
  id: string;
  provider: ProviderId;
  providerId: string;
  title: string;
  artist: string;
  artists: string[];
  artistId?: string | null;
  album: string | null;
  albumId?: string | null;
  albumArtist?: string | null;
  disc?: number | null;
  trackNo?: number | null;
  year?: number | null;
  genre?: string | null;
  durationMs: number;
  isrc?: string | null;
  explicit?: boolean;
  version: VersionTag;
  /** URL mayou://art/... prête à afficher, ou null (pochette typographique). */
  artwork: string | null;
  playability: Playability;
  /** Lien public dans le service d'origine. */
  externalUrl?: string | null;
  live?: boolean;
  missing?: boolean;
  codec?: string | null;
  bitrate?: number | null;
  sampleRate?: number | null;
  lossless?: boolean;
  gainDb?: number | null;
  addedAt?: number | null;
  liked?: boolean;
  /** Popularité chez la source, ramenée entre 0 et 1. */
  popularity?: number | null;
  form?: FormTag | null;
  /** Rangé dans la catégorie Musique par YouTube. Absent : inconnu. */
  music?: boolean;
  /** Artiste confirmé par la source (catalogue, chaîne officielle, compte vérifié). */
  verified?: boolean;
}

export interface AlbumRef {
  key: string;
  provider: ProviderId;
  title: string;
  artist: string;
  artistId?: string | null;
  year?: number | null;
  artwork: string | null;
  trackCount?: number;
  kind: 'album' | 'playlist';
  externalUrl?: string | null;
  license?: string | null;
  /** Date de sortie complète (AAAA-MM-JJ) quand la source la donne. */
  releaseDate?: string | null;
}
export interface ArtistRef {
  key: string;
  provider: ProviderId;
  name: string;
  artwork: string | null;
  followers?: number;
  trackCount?: number;
  bio?: string | null;
  externalUrl?: string | null;
}
export interface AlbumDetail extends AlbumRef { tracks: Track[]; description?: string | null; saved: boolean }
export interface ArtistDetail extends ArtistRef { top: Track[]; albums: AlbumRef[]; related: ArtistRef[]; followed: boolean }

export type RepeatMode = 'off' | 'all' | 'one';
export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';

export interface QueueItem { uid: string; track: Track; origin: 'manual' | 'context' | 'auto' }
export interface PlayContext { kind: 'album' | 'playlist' | 'artist' | 'search' | 'library' | 'likes' | 'wave' | 'mix' | 'radio' | 'queue' | 'files' | 'room'; id: string; name: string }

/** Instantané versionné diffusé aux fenêtres. La position est une référence, pas un flux. */
export interface PlayerSnapshot {
  sessionId: string;
  rev: number;
  status: PlaybackStatus;
  item: QueueItem | null;
  context: PlayContext | null;
  positionMs: number;
  durationMs: number;
  seekable: boolean;
  rate: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  error: { code: string; message: string; canRetry: boolean } | null;
  loop: { a: number | null; b: number | null };
  sleep: { mode: 'off' | 'time' | 'track' | 'queue'; endsAt: number | null };
  analysis: boolean;
  source: { codec: string | null; bitrate: number | null; sampleRate: number | null; measured: boolean } | null;
  hasNext: boolean;
  hasPrev: boolean;
  liked: boolean;
  room: string | null;
  /** Service dont le lecteur officiel visible joue ce titre, sinon null. */
  official: OfficialService | null;
  /** Lecture suspendue parce que la vidéo officielle n'est plus visible. */
  held: boolean;
}
export interface QueueSnapshot { rev: number; current: QueueItem | null; manual: QueueItem[]; upcoming: QueueItem[]; history: QueueItem[]; canRestore: boolean; total: number }

export interface Levels { bass: number; mid: number; high: number; rms: number; beat: number; bands: number[] }

export interface Playlist {
  id: string; name: string; description: string; cover: string | null; folderId: string | null;
  kind: 'manual' | 'smart'; rules: SmartRules | null; pinned: boolean; isPublic: boolean;
  position: number; createdAt: number; updatedAt: number; count: number; durationMs: number; covers: string[];
}
export interface PlaylistEntry {
  entryId: string; position: number; addedAt: number;
  track: Track | null;
  /** Métadonnées d'origine quand le titre n'a pas (encore) été trouvé. */
  raw: ImportedTrack | null;
  match: MatchStatus;
}
export interface PlaylistFolder { id: string; name: string; parentId: string | null; position: number }

export interface SmartRules {
  match: 'all' | 'any';
  rules: { field: 'genre' | 'artist' | 'year' | 'addedDays' | 'liked' | 'durationSec' | 'plays' | 'notPlayedDays' | 'source'; op: 'is' | 'contains' | 'gt' | 'lt'; value: string }[];
  limit: number; sort: 'added' | 'plays' | 'title' | 'random' | 'lastPlayed';
}

export type MatchStatus = 'sure' | 'review' | 'missing';
export interface ImportedTrack { title: string; artist: string; album?: string | null; durationMs?: number | null; isrc?: string | null; url?: string | null; path?: string | null }
export interface ImportCandidate { track: Track; score: number; reasons: string[] }
export interface ImportRow { index: number; raw: ImportedTrack; status: MatchStatus | 'pending'; chosen: Track | null; candidates: ImportCandidate[] }
export interface ImportJob {
  id: string; name: string; source: string; state: 'preview' | 'matching' | 'paused' | 'ready' | 'done' | 'cancelled';
  total: number; done: number; sure: number; review: number; missing: number; playlistId: string | null; createdAt: number; rows: ImportRow[];
}

export interface LyricSyllable { text: string; start: number; end: number }
export interface LyricLine { start: number; end: number; text: string; words?: LyricSyllable[]; agent?: 'v1' | 'v2' | 'bg'; translation?: string }
export interface Lyrics { kind: 'word' | 'line' | 'plain' | 'instrumental'; lines: LyricLine[]; source: string; sourceId: string; note?: string }
export interface LyricsState { trackId: string; status: 'loading' | 'ok' | 'none' | 'error'; lyrics: Lyrics | null; offsetMs: number; alternatives: { id: string; source: string; kind: Lyrics['kind']; label: string }[]; message?: string }

export type WidgetFormat = 'capsule' | 'compact' | 'expanded';
export type WidgetPane = 'lyrics' | 'queue' | 'visual';
export type WidgetStyle = 'glass' | 'island' | 'vinyl' | 'neon' | 'saiko' | 'gaming' | 'minimal';
export const SCENES = ['aurora', 'nebula', 'pulse', 'liquid', 'dust', 'vinyl', 'saiko', 'eclipse'] as const;
export type SceneId = (typeof SCENES)[number];
/** Réglages d'un effet du moteur visuel. Les valeurs valent 1 par défaut. */
export interface SceneTuning { on: boolean; intensity: number; speed: number; particles: number; bass: number; motion: number; colors: [string, string, string] | null }
export type GfxProfile = 'ultra' | 'high' | 'balanced' | 'gaming' | 'eco';
export interface AudioFx { bass: number; pitch: number; reverb: number; room: number; spatial: 'off' | 'wide' | 'orbit'; preset: 'none' | 'slowed' | 'nightcore' | 'custom' }

export type SourceId = 'audius' | 'archive' | 'openverse' | 'radio' | 'jamendo' | 'deezer' | 'itunes' | 'youtube' | 'soundcloud' | 'spotify' | 'mixcloud' | 'hearthis' | 'ccmixter' | 'musicbrainz';
export interface Settings {
  language: 'fr' | 'en';
  closeToTray: boolean; closeExplained: boolean; startMinimized: boolean; openAtLogin: boolean;
  sidebarWidth: number; sidebarCollapsed: boolean; rightPanel: 'none' | 'now' | 'queue' | 'lyrics'; rightWidth: number;
  volume: number; muted: boolean;
  crossfadeSec: number; gapless: boolean; normalize: boolean; limiter: boolean;
  eqEnabled: boolean; eqPreamp: number; eqBands: number[]; eqPreset: string; eqCustom: { name: string; preamp: number; bands: number[] }[];
  balance: number; outputDevice: string; pauseOnDisconnect: boolean; preservePitch: boolean;
  quality: 'auto' | 'high' | 'low';
  widget: {
    format: WidgetFormat; pane: WidgetPane; visible: boolean; x: number | null; y: number | null; displayId: number | null;
    alwaysOnTop: boolean; locked: boolean; opacity: number; scale: number; clickThrough: boolean; sober: boolean; gameMode: boolean; snap: boolean; solid: boolean; keyboard: boolean;
    style: WidgetStyle; announce: boolean;
    /** Lecteur officiel au plus petit format permis (200 × 200) : widget, fenêtre vidéo et fenêtre principale. */
    miniVideo: boolean;
    /** Avec un seul écran : le lecteur officiel a sa propre fenêtre au lieu d'être dans le widget. */
    videoDetached: boolean;
    /** S'ouvre seul quand la fenêtre principale est réduite ou fermée, et se range à son retour. */
    auto: boolean;
  };
  lyricsWindow: { visible: boolean; x: number | null; y: number | null; width: number; height: number; font: string; size: number; stroke: number; strokeColor: string; color: string; bg: number; alwaysOnTop: boolean; locked: boolean };
  /** Fenêtre de la vidéo YouTube sur un second écran. x et y restent null tant que l’utilisateur ne l’a pas déplacée. */
  videoWindow: { x: number | null; y: number | null; width: number; height: number };
  lyricsView: { size: number; align: 'left' | 'center'; transition: number; contrast: number; karaoke: boolean; online: boolean };
  fullscreen: { scene: SceneId; layout: 'split' | 'cover' | 'lyrics' | 'tv' };
  gfx: GfxProfile; gfxAuto: boolean;
  visual: { wave: SceneId | 'sea'; ambient: SceneId | 'mist' | 'none'; camera: boolean; tuning: Record<SceneId, SceneTuning> };
  fx: AudioFx;
  streamer: boolean;
  discordShow: { artist: boolean; album: boolean; time: boolean; state: string };
  homeHidden: string[];
  accent: 'cover' | 'violet'; themeId: string; themes: Theme[]; reduceMotion: 'system' | 'on' | 'off'; highContrast: boolean; textScale: number;
  shortcuts: Record<string, string>; globalShortcuts: Record<string, string>;
  providers: Record<SourceId, boolean>;
  /** Ordre de préférence quand un même enregistrement existe dans plusieurs sources. */
  sourceOrder: ProviderId[];
  /** Chercher le même enregistrement en entier avant de jouer un simple extrait. */
  fullFirst: boolean;
  /** YouTube : seulement la musique, et la version audio plutôt que le clip. */
  musicOnly: boolean;
  /** Jouer 30 secondes quand aucune version entière n'est trouvée. */
  previews: boolean;
  jamendoClientId: string; spotifyClientId: string; soundcloudClientId: string; discordClientId: string; discordPresence: boolean;
  waveDiscovery: number; seedArtists: string[]; privateSession: boolean; historyEnabled: boolean;
  cacheLimitMb: number; serverUrl: string;
  sleepFadeSec: number;
}
export interface Theme { id: string; name: string; bg: string; surface: string; surface2: string; accent: string; accentSoft: string; highlight: string; text: string }

export interface Scene {
  id: string; name: string; builtin: boolean;
  widget?: Partial<Pick<Settings['widget'], 'format' | 'visible' | 'alwaysOnTop' | 'opacity' | 'sober' | 'gameMode' | 'pane' | 'style'>>;
  eq?: { enabled: boolean; preamp: number; bands: number[]; name: string };
  outputDevice?: string; volume?: number; lyricsWindow?: boolean; crossfadeSec?: number; reduceMotion?: Settings['reduceMotion'];
  /** Profils complets : rendu, thème, effets sonores. */
  gfx?: GfxProfile; themeId?: string; fx?: Settings['fx']; preservePitch?: boolean; fullscreen?: Settings['fullscreen'];
}

export type ProviderState = { state: 'pending' | 'ok' | 'error' | 'offline' | 'disabled'; message?: string; ms?: number; count?: number; cached?: boolean };
export interface SearchResults {
  query: string; seq: number;
  best: { type: 'track'; track: Track } | { type: 'album'; album: AlbumRef } | { type: 'artist'; artist: ArtistRef } | null;
  tracks: Track[]; albums: AlbumRef[]; artists: ArtistRef[]; playlists: AlbumRef[]; radios: Track[];
  /** Variantes regroupées : id principal → autres sources du même enregistrement. */
  variants: Record<string, Track[]>;
  /** Playlists personnelles et passages trouvés dans les paroles déjà consultées. */
  mine: Playlist[]; lyrics: { track: Track; line: string }[];
  /** Orthographe réellement recherchée quand elle diffère de la saisie. */
  corrected: string | null;
  /** Versions demandées dans la requête (slowed, remix…). */
  wants: VersionTag[];
  providers: Record<string, ProviderState>;
  more: boolean; done: boolean;
}
export interface SearchHint { kind: 'history' | 'track' | 'artist' | 'playlist' | 'album'; text: string; sub?: string; artwork?: string | null; track?: Track; key?: string }
export interface TrackSources { trackId: string; list: Track[]; preferred: string | null; searching: boolean }
/** Commandes et événements du lecteur officiel visible (YouTube, SoundCloud). */
export type OfficialService = 'youtube' | 'soundcloud' | 'mixcloud';
export type OfficialCommand = { c: 'load'; playId: number; service: OfficialService; id: string; startMs: number; volume: number; rate: number } | { c: 'play' } | { c: 'pause' } | { c: 'stop' } | { c: 'seek'; ms: number } | { c: 'config'; volume: number; rate: number } | { c: 'list'; req: string; id: string };

export interface ScanProgress { state: 'idle' | 'scanning' | 'paused' | 'done' | 'cancelled'; root: string | null; found: number; processed: number; added: number; updated: number; failed: number; failures: { file: string; reason: string }[] }
export interface LibraryFolder { path: string; available: boolean; tracks: number }
export interface HomeData {
  shortcuts: { kind: 'playlist' | 'album' | 'likes' | 'track'; id: string; name: string; artwork: string | null; album?: AlbumRef; track?: Track }[];
  resume: { track: Track; positionMs: number } | null;
  recent: Track[]; mixes: Mix[]; fresh: Track[]; discover: AlbumRef[]; hasTaste: boolean; onlineError: string | null; pending: boolean;
  /** Suggestions du moment, avec leur raison. */
  forYou: Suggestion[]; rediscover: Track[];
  universes: { id: string; name: string; weight: number }[];
  /** Sorties récentes des artistes suivis ou les plus écoutés. */
  releases: AlbumRef[];
}
export type MixSign = 'moon' | 'claw' | 'tide' | 'eye' | 'stars' | 'disc';
export interface Mix { id: string; name: string; subtitle: string; artwork: string | null; tracks: Track[]; sign?: MixSign }
export interface Suggestion { track: Track; reason: string }
export interface Stats {
  range: 'week' | 'month' | 'year' | 'all'; listenedMs: number; plays: number; tracks: number; artists: number;
  topTracks: { track: Track; plays: number; ms: number }[]; topArtists: { name: string; plays: number; ms: number; artwork: string | null }[]; topGenres: { name: string; ms: number }[];
  days: { day: string; ms: number }[]; hours: number[]; year?: number; month?: number;
  /** Première écoute connue : borne le choix des mois et des années. */
  since: number | null;
}
export interface HistoryEntry { id: number; track: Track; startedAt: number; listenedMs: number }
export interface Marker { id: number; positionMs: number; name: string }
export interface OutputDevice { id: string; label: string }

/* ---- Social ---- */
export type Visibility = 'public' | 'friends' | 'private';
export interface ProfileModule { id: string; type: 'pinned' | 'artists' | 'playlists' | 'stats' | 'now' | 'text'; visibility: Visibility; data: unknown }
export interface Profile {
  id: string; username: string; displayName: string; bio: string; color: string; frame: string; avatar: string | null; banner: string | null;
  isPrivate: boolean; modules: ProfileModule[]; relation: 'self' | 'friend' | 'pending_in' | 'pending_out' | 'none' | 'blocked'; now?: { title: string; artist: string } | null;
}
export interface RoomMember { id: string; name: string; avatar: string | null; color: string; role: 'host' | 'cohost' | 'guest'; online: boolean; availability: 'ok' | 'missing' | 'different' | 'unknown' }
export interface RoomTrack { key: string; title: string; artist: string; durationMs: number; isrc: string | null; provider: ProviderId; providerId: string | null; version: VersionTag; artwork: string | null }
export interface RoomState {
  id: string; name: string; code: string; locked: boolean; reactionsMuted: boolean; guestControl: boolean;
  members: RoomMember[]; seq: number;
  playback: { track: RoomTrack | null; playing: boolean; positionMs: number; serverTime: number };
  queue: { id: string; track: RoomTrack; by: string; votes: string[]; suggested: boolean }[];
}
export interface SocialStatus { configured: boolean; reachable: boolean; me: Profile | null; room: RoomState | null; rttMs: number | null; driftMs: number | null; error: string | null }
