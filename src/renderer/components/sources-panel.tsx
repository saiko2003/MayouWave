import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, KeyRound } from 'lucide-react';
import type { ProviderId } from '@shared/types';
import { act, saveSettings, setState, toast, useStore } from '../lib/store';
import { api, type Out } from '../lib/api';
import { useT } from '../lib/i18n';
import { LINUX } from '../lib/platform';
import { useLoad } from './cards';
import { IconBtn, Switch } from './ui';

type Status = Out<'sources.status'>;
/** Ce que chaque source permet vraiment, dit sans détour. */
const ABOUT: Partial<Record<ProviderId, [string, string]>> = {
  local: ['Fichiers locaux', 'Tes fichiers, titres entiers'],
  audius: ['Audius', 'Catalogue libre, titres entiers dans MayouWave'],
  archive: ['Internet Archive', 'Concerts et netlabels sous licence libre, titres entiers dans MayouWave'],
  openverse: ['Openverse', 'Musique sous licence libre, titres entiers dans MayouWave'],
  jamendo: ['Jamendo', 'Artistes indépendants, titres entiers dans MayouWave'],
  youtube: ['YouTube et YouTube Music', 'Lecture dans le lecteur officiel, toujours visible. Pas d’écoute en arrière-plan'],
  soundcloud: ['SoundCloud', 'Lecture dans le lecteur officiel, toujours visible'],
  deezer: ['Deezer', 'Fiches, pochettes et extraits de 30 secondes'],
  spotify: ['Spotify', 'Fiches et import de playlists. La lecture reste dans Spotify'],
  itunes: ['Apple Music', 'Fiches du catalogue. La lecture reste dans Apple Music'],
  mixcloud: ['Mixcloud', 'DJ sets et émissions, dans le lecteur officiel, toujours visible'],
  hearthis: ['hearthis.at', 'Remixes, sets et musique indépendante, titres entiers dans MayouWave'],
  ccmixter: ['ccMixter', 'Fiches de remixes sous licence libre, écoute sur le site'],
  musicbrainz: ['MusicBrainz', 'La plus grande base ouverte, pour les titres rares. Fiches seulement'],
  radio: ['Radio Browser', 'Radios en direct du monde entier'],
};
const Link = ({ href, children }: { href: string; children: string }) => { const t = useT(); return <a className="ext" href={href} target="_blank" rel="noreferrer">{t(children)}<ExternalLink size={12} /></a>; };
/** Une clé saisie part directement dans le coffre du système : elle n'est jamais relue par la page. */
function Secret({ id, has, label, reload }: { id: 'youtube' | 'soundcloud'; has: boolean; label: string; reload: () => void }) {
  const t = useT(), [v, setV] = useState('');
  return <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) void act(api('sources.secret', { id, value: v.trim() }).then(() => true)).then((ok) => { if (ok) { setV(''); toast(LINUX ? 'Clé enregistrée' : 'Clé enregistrée dans le coffre de Windows'); reload(); } }); }}><input className="field" type="password" autoComplete="off" spellCheck={false} maxLength={300} value={v} aria-label={t(label)} placeholder={has ? '••••••••••••' : t(label)} onChange={(e) => setV(e.target.value)} /><button className="btn small" disabled={!v.trim()}>{t(has ? 'Remplacer' : 'Enregistrer')}</button>{has && <button type="button" className="btn small ghost" onClick={() => void act(api('sources.secret', { id, value: null }).then(() => true)).then(reload)}>{t('Oublier')}</button>}</form>;
}
function Id({ k, label }: { k: 'jamendoClientId' | 'spotifyClientId' | 'soundcloudClientId'; label: string }) {
  const t = useT(), cur = useStore((s) => s.settings[k]), hide = useStore((s) => s.settings.streamer), [v, setV] = useState<string | null>(null);
  return <form onSubmit={(e) => { e.preventDefault(); if (v !== null) { saveSettings({ [k]: v.trim(), ...(k === 'jamendoClientId' ? { providers: { jamendo: !!v.trim() } } : {}) }); setV(null); toast('Enregistré'); } }}><input className="field" type={hide ? 'password' : 'text'} spellCheck={false} maxLength={120} value={v ?? cur} aria-label={t(label)} placeholder={t(label)} onChange={(e) => setV(e.target.value)} /><button className="btn small" disabled={v === null || v.trim() === cur}>{t('Enregistrer')}</button></form>;
}
export function SourcesPanel() {
  const t = useT(), s = useStore((x) => x.settings), st = useLoad<Status>(() => api('sources.status'), [s.jamendoClientId, s.soundcloudClientId, s.spotifyClientId, JSON.stringify(s.providers)]), [open, setOpen] = useState<string | null>(null), d = st.data, order = s.sourceOrder;
  const move = (i: number, by: number): void => { const l = [...order], [x] = l.splice(i, 1); l.splice(i + by, 0, x!); saveSettings({ sourceOrder: l }); };
  const yt = d?.youtube, state = (id: ProviderId): ['ok' | 'wait' | '', string] => {
    if (id === 'local') return ['ok', 'Prête']; if (!s.providers[id as keyof typeof s.providers]) return ['', 'Coupée'];
    if (id === 'youtube') return yt?.key ? ['ok', 'Recherche officielle'] : ['wait', 'Liens et versions connues'];
    if (id === 'soundcloud') return s.soundcloudClientId && d?.soundcloud ? ['ok', 'Recherche officielle'] : ['wait', 'Liens seulement'];
    if (id === 'spotify') return d?.spotify ? ['ok', 'Connectée'] : ['wait', 'Liens seulement'];
    if (id === 'jamendo') return s.jamendoClientId ? ['ok', 'Prête'] : ['wait', 'Identifiant requis']; return ['ok', 'Prête'];
  };
  const box: Partial<Record<ProviderId, React.ReactNode>> = {
    youtube: <><p>{t('Sans clé, tu peux coller un lien, et MayouWave propose les versions YouTube qu’il connaît. Avec ta clé gratuite de l’API YouTube Data v3, il cherche aussi dans tout YouTube.')}</p>{!yt?.key && <button type="button" className="btn primary" onClick={() => setState({ dialog: { kind: 'youtube' } })}>{t('Activer pas à pas')}</button>}<Secret id="youtube" has={!!yt?.key} label="Clé de l’API YouTube Data v3" reload={st.reload} />{yt?.key && <div className="quota"><i style={{ width: `${Math.min(100, (yt.used / yt.limit) * 100)}%` }} /><small>{t('{a} recherches sur {b} aujourd’hui. Les réponses restent en mémoire pour en économiser.', { a: yt.used, b: yt.limit })}</small></div>}<p><Link href="https://console.cloud.google.com/apis/library/youtube.googleapis.com">Créer une clé</Link> <Link href="https://www.youtube.com/t/terms">Conditions de YouTube</Link> <Link href="https://policies.google.com/privacy">Confidentialité de Google</Link></p></>,
    soundcloud: <><p>{t('Un lien SoundCloud s’ouvre sans réglage. Pour chercher, il faut les identifiants d’une application SoundCloud.')}</p><Id k="soundcloudClientId" label="Identifiant client SoundCloud" /><Secret id="soundcloud" has={!!d?.soundcloud} label="Secret client SoundCloud" reload={st.reload} /><p><Link href="https://soundcloud.com/you/apps">Applications SoundCloud</Link></p></>,
    jamendo: <><Id k="jamendoClientId" label="Identifiant client Jamendo" /><p><Link href="https://devportal.jamendo.com">Créer un identifiant gratuit</Link></p></>,
    spotify: <><p>{t('Adresse de retour à déclarer : http://127.0.0.1:43879/callback')}</p><Id k="spotifyClientId" label="Identifiant client Spotify" /><div className="row">{d?.spotify ? <button type="button" className="btn small ghost" onClick={() => void act(api('spotify.disconnect')).then(st.reload)}>{t('Déconnecter Spotify')}</button> : <button type="button" className="btn small" disabled={!s.spotifyClientId} onClick={() => void act(api('spotify.connect')).then((r) => { if (r) { setState((x) => ({ boot: x.boot && { ...x.boot, spotifyConnected: true } })); toast('Spotify connecté'); st.reload(); } })}>{t('Connecter Spotify')}</button>}<Link href="https://developer.spotify.com/dashboard">Tableau de bord Spotify</Link></div></>,
  };
  const row = (id: ProviderId, i: number) => { const [led, txt] = state(id), more = box[id]; return <li key={id}><div className="src"><i className={`led ${led}`} /><span className="txt"><b>{t(ABOUT[id]?.[0] ?? id)}</b><small>{t(ABOUT[id]?.[1] ?? '')}</small></span><span className="st muted">{t(txt)}</span>{more && <IconBtn label="Réglages de la source" active={open === id} onClick={() => setOpen(open === id ? null : id)}><KeyRound size={16} /></IconBtn>}{i >= 0 && <span className="updn"><button type="button" aria-label={t('Monter')} disabled={!i} onClick={() => move(i, -1)}><ChevronUp size={14} /></button><button type="button" aria-label={t('Descendre')} disabled={i === order.length - 1} onClick={() => move(i, 1)}><ChevronDown size={14} /></button></span>}{id !== 'local' ? <Switch label={ABOUT[id]?.[0] ?? id} on={s.providers[id as keyof typeof s.providers]} onChange={(v) => saveSettings({ providers: { [id]: v } })} /> : <span className="sw-gap" />}</div>{open === id && more && <div className="keybox">{more}</div>}</li>; };
  return <><p className="hint">{t('L’ordre départage deux versions identiques d’un même titre. Une version différente n’est jamais substituée.')}</p><div className="opt"><span>{t('Chercher le titre entier avant un extrait')}<small>{t('Quand un catalogue ne donne que 30 secondes, MayouWave cherche le même enregistrement en entier ailleurs.')}</small></span><Switch label={t('Chercher le titre entier avant un extrait')} on={s.fullFirst} onChange={(v) => saveSettings({ fullFirst: v })} /></div><div className="opt"><span>{t('La musique, pas les clips')}<small>{t('Sur YouTube, la version audio passe devant le clip et les vidéos qui ne sont pas de la musique sont retirées.')}</small></span><Switch label={t('La musique, pas les clips')} on={s.musicOnly} onChange={(v) => saveSettings({ musicOnly: v })} /></div><div className="opt"><span>{t('Accepter les extraits de 30 secondes')}<small>{t('Sinon, MayouWave te montre où choisir la version entière.')}</small></span><Switch label={t('Accepter les extraits de 30 secondes')} on={s.previews} onChange={(v) => saveSettings({ previews: v })} /></div><ul className="src-list">{order.filter((x) => ABOUT[x]).map(row)}{row('radio', -1)}</ul><p className="hint">{t('YouTube Music n’a pas d’interface publique : MayouWave ouvre ses liens dans le lecteur officiel de YouTube.')}</p></>;
}
