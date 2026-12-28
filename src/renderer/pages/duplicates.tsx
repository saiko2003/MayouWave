import { useState } from 'react';
import { Copy, Sparkles, Trash2 } from 'lucide-react';
import type { Track } from '@shared/types';
import { formatTime } from '@shared/text';
import { act, openMenu, playList, toast, undo, useStore } from '../lib/store';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { Art, Empty, IconBtn } from '../components/ui';
import { Failed, Loading, useLoad } from '../components/cards';
import { trackMenu } from '../components/tracks';
import { Header } from './lists';

const worth = (x: Track): number => (x.missing ? -1e9 : 0) + (x.lossless ? 1e7 : 0) + (x.bitrate ?? 0) + (x.liked ? 5e5 : 0) + (x.artwork ? 1e4 : 0);
/** Même enregistrement présent plusieurs fois. On ne retire que de la bibliothèque : les fichiers restent sur le disque. */
export function DuplicatesPage() {
  const t = useT(), rev = useStore((s) => s.libraryRev), d = useLoad(() => api('library.duplicates'), [rev]), [kept, setKept] = useState<Set<string>>(new Set());
  if (d.error && !d.data) return <Failed error={d.error} retry={d.reload} />;
  if (!d.data) return <Loading />;
  const groups = d.data.map((g) => [...g].sort((a, b) => worth(b) - worth(a))).filter((g) => !kept.has(g[0]!.id));
  const drop = (l: Track[]) => void act(api('library.remove', { ids: l.map((x) => x.id) })).then(() => { toast('Retiré. Les fichiers restent sur le disque.', 'info', { label: 'Annuler', run: undo }); d.reload(); });
  return <div className="page"><Header kind={t('Sur cet ordinateur')} title={t('Titres en double')} tint={null} art={<span className="art locals huge"><Copy size={52} /></span>} meta={t('{n} enregistrement{s} présent{s} plusieurs fois', { n: groups.length })} desc={t('Le meilleur fichier est proposé en premier. Rien n’est retiré sans ton accord, et aucun fichier n’est supprimé.')} />
    {groups.length ? <div className="dups">{groups.map((g) => <section key={g[0]!.id}><header><b>{g[0]!.title}</b><small>{g[0]!.artist}</small><span className="grow" /><button type="button" className="btn small" onClick={() => drop(g.slice(1))}><Sparkles size={14} />{t('Garder le meilleur')}</button><button type="button" className="link" onClick={() => setKept((k) => new Set([...k, g[0]!.id]))}>{t('Garder tous')}</button></header>{g.map((x, i) => <div key={x.id} className="qrow" onDoubleClick={() => playList([x], 0, { kind: 'library', id: 'library', name: 'Bibliothèque' })} onContextMenu={(e) => openMenu(e, trackMenu([x]))}><Art url={x.artwork} title={x.title} size={40} /><span className="txt"><b>{x.album ?? x.title}</b><small>{[x.codec?.toUpperCase(), x.bitrate ? `${Math.round(x.bitrate / 1000)} kbit/s` : null, x.sampleRate ? `${x.sampleRate / 1000} kHz` : null].filter(Boolean).join(' · ')}</small></span>{i === 0 && <span className="tag good">{t('Meilleur fichier')}</span>}<span className="dur">{formatTime(x.durationMs)}</span><IconBtn label="Retirer de la bibliothèque" className="sm" onClick={() => drop([x])}><Trash2 size={16} /></IconBtn></div>)}</section>)}</div> : <Empty icon={<Sparkles size={32} />} title={t('Aucun doublon')} text={t('Chaque enregistrement n’apparaît qu’une fois dans ta bibliothèque.')} />}</div>;
}
