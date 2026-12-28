import { coreTitle, fold, isAudioForm, isFiller, parseUpload, splitArtists } from '@shared/text';
import type { Track } from '@shared/types';
import { isOriginal, sameArtist, sameTitle, titleForms } from './clips';
import { ytSongSearch, ytUploads, ytVideos } from './catalogs';

/** Le bon morceau parmi des vidéos YouTube, avec la clé de l'utilisateur. La lecture se fait ensuite dans le lecteur officiel de MayouWave. */
const tight = (s: string): string => fold(s).replace(/ /g, '');
/** « BillieEilishVEVO », « Billie Eilish - Topic » et « Billie Eilish » sont la chaîne de l'artiste. */
export function ownChannel(channel: string, artist: string): boolean { const c = tight(channel.replace(/\s-\s(Topic|Thème)$/i, '').replace(/\s*(VEVO|Official|Officiel)$/i, '')); return !!c && [artist, ...splitArtists(artist)].some((a) => tight(a) === c); }
/** `audio` : la version à écouter (chaîne « Topic », audio officiel) passe devant le clip du même titre. */
export function pickSong(rows: Track[], w: Track, audio = false): Track | null {
  let best: Track | null = null, top = 0;
  for (const v of rows) {
    if (v.playability !== 'embed' || v.live || v.version !== w.version || isFiller(v.title)) continue;
    if (w.version === 'studio' && !isOriginal(v, w)) continue;
    const up = parseUpload(v.title, v.artist), own = ownChannel(v.artist, w.artist), named = own || sameArtist(w.artist, up.artist);
    // « Titre - Artiste » existe aussi : les deux sens sont lus.
    const right = (sameTitle(up.title, w.title) && named) || (sameTitle(up.artist, w.title) && splitArtists(w.artist).some((a) => fold(up.title).includes(fold(a))));
    if (!right) continue;
    // Un clip officiel a souvent une introduction ; ailleurs, la durée doit être celle du disque.
    const gap = w.durationMs && v.durationMs ? Math.abs(w.durationMs - v.durationMs) / 1000 : null, room = w.version !== 'studio' ? 6 : own ? Math.max(90, (w.durationMs / 1000) * 0.4) : 8;
    if (gap === null ? !own : gap > room) continue;
    const s = 1 + (own ? 3 : 0) + (own && v.form === 'topic' ? 0.6 : 0) + (gap === null ? 0 : gap <= 3 ? 2 : gap <= 8 ? 1 : 0) + (v.form === 'lyrics' ? -0.5 : 0) + (audio ? (v.form === 'topic' ? 2.5 : v.form === 'audio' ? 2 : isAudioForm(v) ? 0.6 : v.form === 'clip' ? -0.8 : 0) : 0) + (v.popularity ?? 0);
    if (s > top) { top = s; best = v; }
  }
  return best && { ...best, verified: true };
}
export interface Memo { get<T>(k: string): T | null; set(k: string, v: unknown): void }
/** Les chaînes déjà connues de l'artiste sont lues d'abord (une unité), la recherche comptée ne sert qu'ensuite. */
export async function youtubeSong(t: Track, memo: Memo, audio = false): Promise<Track | null> {
  const artist = splitArtists(t.artist)[0] ?? t.artist, key = `ytch:${fold(artist)}`, known = memo.get<string[]>(key) ?? [], core = titleForms(t.title)[0]!; let clip: Track | null = null;
  for (const ch of known) {
    const old = memo.get<{ at: number; l: [string, string][] }>(`ytup:${ch}`), l = old && Date.now() - old.at < 3 * 86400000 ? old.l : await ytUploads(ch).catch(() => []);
    if (l !== old?.l && l.length) memo.set(`ytup:${ch}`, { at: Date.now(), l });
    const ids = l.filter(([, title]) => coreTitle(title).includes(core)).slice(0, 12).map(([id]) => id), hit = ids.length ? pickSong(await ytVideos(ids), t, audio) : null; if (!hit) continue; if (!audio || isAudioForm(hit)) return hit; clip ??= hit;
  }
  // Artiste dont aucune version audio n'a été trouvée récemment : son clip suffit, la recherche comptée est épargnée.
  const none = `ytclip:${fold(artist)}`, tried = memo.get<{ at: number; n: number }>(none), fresh = tried && Date.now() - tried.at < 7 * 86400000 ? tried.n : 0; if (clip && fresh >= 2) return clip;
  const hit = pickSong([...(await ytSongSearch(`${artist} ${t.title}${audio ? ' audio' : ''}`).catch((e: unknown) => { if (clip) return []; throw e; })), ...(clip ? [clip] : [])], t, audio);
  if (audio && hit && !isAudioForm(hit)) memo.set(none, { at: Date.now(), n: fresh + 1 });
  if (hit?.artistId && ownChannel(hit.artist, t.artist)) memo.set(key, [...new Set([hit.artistId, ...known])].slice(0, 3));
  return hit;
}
