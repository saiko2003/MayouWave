import type { AlbumDetail, AlbumRef, ArtistDetail, ArtistRef, ProviderId, Track } from '@shared/types';

export interface ProviderSearch { tracks: Track[]; albums: AlbumRef[]; artists: ArtistRef[]; playlists: AlbumRef[]; radios: Track[] }
/** URL temporaire obtenue au moment de lire. Jamais enregistrée ni transmise aux fenêtres. */
export interface Resolved { url: string; expiresAt: number | null; codec: string | null; bitrate: number | null; measured: boolean; live?: boolean }
export interface Capabilities { seek: boolean; analysis: boolean; offlineCache: boolean; auth: 'none' | 'key' | 'oauth' }

export interface Provider {
  id: ProviderId;
  name: string;
  caps: Capabilities;
  /** Durée de conservation des résultats sur le disque. */
  ttlMs?: number;
  /** Quota précieux : la source n'est interrogée qu'une fois la frappe terminée. */
  slow?: boolean;
  /** Une seule formulation envoyée : la source cherche déjà large, ou compte ses requêtes. */
  single?: boolean;
  /** Taille d'une page de résultats (30 par défaut). */
  page?: number;
  /** Faux tant que la configuration nécessaire (clé, compte) manque. */
  ready?(): boolean;
  search(q: string, o: { limit: number; offset: number; signal?: AbortSignal }): Promise<Partial<ProviderSearch>>;
  resolve?(t: Track, o: { quality: 'auto' | 'high' | 'low'; fresh: boolean }): Promise<Resolved>;
  album?(id: string): Promise<Omit<AlbumDetail, 'saved'>>;
  artist?(id: string): Promise<Omit<ArtistDetail, 'followed'>>;
  track?(id: string): Promise<Track>;
  related?(t: Track): Promise<Track[]>;
  trending?(genre?: string): Promise<Track[]>;
  featured?(): Promise<AlbumRef[]>;
  /** Reconnaît un lien public du service. */
  link?(url: URL): Promise<{ tracks?: Track[]; album?: AlbumRef; artist?: ArtistRef } | null>;
}
export const remoteArt = (url: string | null | undefined): string | null => (url ? `mayou://art/r/${Buffer.from(url).toString('base64url')}` : null);
export const seg = (s: string): string => encodeURIComponent(s);
