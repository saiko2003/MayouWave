import { coreTitle, detectVersion, fold, isFiller, similarity, splitArtists } from '@shared/text';
import type { Track } from '@shared/types';
import { getJson } from '../net';
import { ytDescribe, ytId } from './catalogs';

/**
 * Vidéo officielle d'un titre, d'après deux bases ouvertes qui la notent déjà : TheAudioDB et Wikidata. Aucune page YouTube n'est lue.
 * Seul l'original est concerné : ces bases ne distinguent pas les remixes, et une version n'en remplace jamais une autre.
 */
export interface Wanted { title: string; artist: string }
const LATIN = /\p{Script=Latin}/u, OTHER = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
/** « Gangnam Style (강남스타일) » porte deux fois le même titre, dans deux écritures : chacun compte seul. */
export function titleForms(title: string): string[] {
  const m = /^(.+?)\s*[([（【]([^)\]）】]+)[)\]）】]\s*$/u.exec(title.trim()), two = m && ((LATIN.test(m[1]!) && OTHER.test(m[2]!)) || (OTHER.test(m[1]!) && LATIN.test(m[2]!)));
  return [...new Set((two && detectVersion(m[2]!) === 'studio' && !/^(feat|ft|with|from|prod)\b/i.test(m[2]!) ? [m[1]!, m[2]!] : [title]).map(coreTitle))];
}
export const sameTitle = (a: string, b: string): boolean => titleForms(a).some((x) => titleForms(b).some((y) => x === y || similarity(x, y) > 0.93));
export const sameArtist = (want: string, got: string): boolean => { const n = (x: string): string => fold(x).replace(/^the /, ''), g = new Set([got, ...splitArtists(got)].map(n)); return [want, ...splitArtists(want)].some((x) => g.has(n(x))); };
const idOf = (s: string | null | undefined): string | null => { try { return s ? ytId(new URL(s)) : null; } catch { return null; } };

/* TheAudioDB : clé publique « 123 » publiée par le service, 30 requêtes par minute. */
interface ARow { strTrack: string; strArtist: string; strMusicVid: string | null }
let sent: number[] = [];
export const pickAudioDb = (rows: ARow[] | null | undefined, w: Wanted): string[] => [...new Set((rows ?? []).filter((x) => x.strMusicVid && sameTitle(x.strTrack, w.title) && sameArtist(w.artist, x.strArtist)).flatMap((x) => idOf(x.strMusicVid) ?? []))];
async function audioDb(w: Wanted): Promise<string[]> {
  const now = Date.now(); sent = sent.filter((x) => now - x < 60000); if (sent.length >= 25) throw new Error('attente'); sent.push(now);
  const artist = splitArtists(w.artist)[0] ?? w.artist, r = await getJson<{ track: ARow[] | null }>(`https://www.theaudiodb.com/api/v1/json/123/searchtrack.php?${new URLSearchParams({ s: artist, t: titleForms(w.title)[0]! })}`, { cacheMs: 86400000, timeoutMs: 6000 });
  return pickAudioDb(r.track, w);
}

/* Wikidata (CC0) : P1651 = vidéo YouTube, P175 = interprète. Une seule requête par titre, une à la fois, avec la pause demandée par le service. */
export interface Row { titles: string[]; artists: string[]; video: string }
export const pickWikidata = (rows: Row[], w: Wanted): string[] => [...new Set(rows.filter((r) => /^[\w-]{11}$/.test(r.video) && r.titles.some((x) => sameTitle(x, w.title)) && r.artists.some((x) => sameArtist(w.artist, x))).map((r) => r.video))];
const TONGUE = /\b(english|japanese|korean|chinese|spanish|french|german|portuguese|italian)\s*(ver\b|version|lyrics)/i;
/** La vidéo est-elle bien l'original ? Version en langue étrangère, remix, bande-annonce et réaction sont écartés. */
export const isOriginal = (video: Pick<Track, 'title' | 'version'>, w: Wanted): boolean => video.version === 'studio' && !isFiller(video.title) && (!TONGUE.test(video.title) || TONGUE.test(w.title));
let turn: Promise<unknown> = Promise.resolve(), waiting = 0, restUntil = 0;
async function wikidata(w: Wanted): Promise<string[]> {
  if (Date.now() < restUntil || waiting >= 6) throw new Error('attente');
  // fold() ne laisse que des lettres, des chiffres et des espaces : rien ne peut sortir de la chaîne de recherche.
  const words = `${titleForms(w.title)[0]!} ${fold(splitArtists(w.artist)[0] ?? w.artist)}`.slice(0, 120), langs = '"en","fr","ja","ko","es","de","mul"';
  const query = `SELECT ?v (GROUP_CONCAT(DISTINCT ?t; SEPARATOR="\\n") AS ?ts) (GROUP_CONCAT(DISTINCT ?a; SEPARATOR="\\n") AS ?as) WHERE { SERVICE wikibase:mwapi { bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "Search"; mwapi:srsearch "${words} haswbstatement:P1651"; mwapi:srlimit "8". ?s wikibase:apiOutputItem mwapi:title. } ?s wdt:P1651 ?v; wdt:P175 ?p; rdfs:label|skos:altLabel ?t. ?p rdfs:label|skos:altLabel ?a. FILTER(LANG(?t) IN (${langs}) && LANG(?a) IN (${langs})) } GROUP BY ?s ?v`;
  waiting++;
  const mine = turn.then(() => getJson<{ results?: { bindings?: Record<string, { value: string }>[] } }>(`https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: 'json' })}`, { cacheMs: 86400000, timeoutMs: 7000 }));
  turn = mine.catch(() => { restUntil = Date.now() + 5000; }).then(() => { waiting--; });
  return pickWikidata(((await mine).results?.bindings ?? []).map((b) => ({ titles: (b.ts?.value ?? '').split('\n'), artists: (b.as?.value ?? '').split('\n'), video: b.v?.value ?? '' })), w);
}

/** `sure` : les deux bases ont répondu, une absence peut donc être retenue. */
export async function officialVideo(t: Track): Promise<{ track: Track | null; sure: boolean }> {
  if (t.version !== 'studio' || !t.title || !t.artist) return { track: null, sure: true };
  let sure = true, found: Track | null = null;
  const check = async (ids: string[]): Promise<void> => { for (const id of ids.slice(0, 4)) { try { const v = await ytDescribe(id); if (!found && isOriginal(v, t)) found = { ...v, version: 'studio', verified: true }; } catch { /* vidéo retirée ou lecture intégrée refusée */ } if (found) return; } };
  // La première base qui répond juste suffit.
  await new Promise<void>((done) => { let left = 2; for (const ask of [audioDb, wikidata]) void ask(t).then(check, () => { sure = false; }).finally(() => { if (found || !--left) done(); }); });
  return { track: found, sure: found ? true : sure };
}
