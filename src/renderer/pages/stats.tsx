import { useState } from 'react';
import { ChartNoAxesColumn, ChevronLeft, ChevronRight, Sparkles, Table2 } from 'lucide-react';
import type { Stats } from '@shared/types';
import { formatLong } from '@shared/text';
import { getState, setState, useStore } from '../lib/store';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { Art, Empty, IconBtn, Seg } from '../components/ui';
import { Failed, Loading, useLoad } from '../components/cards';
import { TrackList } from '../components/tracks';

const min = (ms: number) => Math.round(ms / 60000);
export function StatsPage() {
  const t = useT(), [range, setRange] = useState<Stats['range']>('week'), [at, setAt] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1 }; }), [table, setTable] = useState(false), cur = useStore((s) => s.player.item?.uid), d = useLoad(() => api('stats.get', range === 'month' ? { range, year: at.y, month: at.m } : range === 'year' ? { range, year: at.y } : { range }), [range, cur, at.y, at.m]), s = d.data;
  if (d.error) return <Failed error={d.error} retry={d.reload} />;
  if (!s) return <Loading />;
  const loc = getState().settings.language, day = (k: string, o: Intl.DateTimeFormatOptions) => new Date(`${k}T12:00:00`).toLocaleDateString(loc, o);
  const now = new Date(), first = new Date(s.since ?? Date.now()), n = at.y * 12 + at.m, step = (by: number): void => setAt((x) => { if (range === 'year') return { ...x, y: x.y + by }; const k = x.y * 12 + x.m - 1 + by; return { y: Math.floor(k / 12), m: (k % 12) + 1 }; }), back = range === 'year' ? at.y > first.getFullYear() : n > first.getFullYear() * 12 + first.getMonth() + 1, fwd = range === 'year' ? at.y < now.getFullYear() : n < now.getFullYear() * 12 + now.getMonth() + 1, stepped = range === 'month' || range === 'year';
  const byMonth = range === 'year' || (range === 'all' && Date.now() - first.getTime() > 75 * 86400000), months = byMonth ? monthly(s, range === 'year' ? at.y : null) : [];
  const days = fill(s, range);
  return <div className="page"><div className="page-h"><h1 className="h1">{t('Statistiques')}</h1><span className="grow" /><Seg label={t('Période')} value={range} onChange={setRange} options={[['week', '7 jours'], ['month', 'Mois'], ['year', 'Année'], ['all', 'Tout']]} />{stepped && <span className="stepper"><IconBtn label="Période précédente" className="sm" disabled={!back} onClick={() => step(-1)}><ChevronLeft size={16} /></IconBtn><b>{range === 'year' ? at.y : new Date(at.y, at.m - 1, 1).toLocaleDateString(loc, { month: 'long', year: 'numeric' })}</b><IconBtn label="Période suivante" className="sm" disabled={!fwd} onClick={() => step(1)}><ChevronRight size={16} /></IconBtn></span>}<IconBtn label="Afficher en tableau" active={table} onClick={() => setTable(!table)}><Table2 size={18} /></IconBtn><button type="button" className="btn primary" onClick={() => setState({ dialog: { kind: 'recap', year: at.y, ...(range === 'month' ? { month: at.m } : {}) } })}><Sparkles size={16} />{range === 'month' ? t('Récap du mois') : t('Récapitulatif {y}', { y: at.y })}</button></div>
    {!s.listenedMs ? <Empty icon={<ChartNoAxesColumn size={34} />} title={t('Aucune écoute sur cette période')} text={t('Seul le temps réellement écouté est compté. Les sauts et les pauses ne le sont pas.')} /> : <>
      <dl className="figures"><div><dt>{t('Temps écouté')}</dt><dd>{formatLong(s.listenedMs)}</dd></div><div><dt>{t('Écoutes')}</dt><dd>{s.plays}</dd></div><div><dt>{t('Titres différents')}</dt><dd>{s.tracks}</dd></div><div><dt>{t('Artistes')}</dt><dd>{s.artists}</dd></div></dl>
      <div className="charts"><Chart title={t(byMonth ? 'Minutes par mois' : 'Minutes par jour')} table={table} data={byMonth ? months : days.map(([k, ms]) => ({ label: day(k, { weekday: 'long', day: 'numeric', month: 'long' }), tick: days.length <= 7 ? day(k, { weekday: 'short' }) : day(k, { day: 'numeric', month: 'short' }), v: min(ms) }))} /><Chart title={t('Minutes par heure de la journée')} table={table} data={s.hours.map((ms, h) => ({ label: `${h} h – ${h + 1} h`, tick: `${h} h`, v: min(ms) }))} /></div>
      <h2 className="h2">{t('Titres les plus écoutés')}</h2><TrackList label={t('Titres les plus écoutés')} tracks={s.topTracks.map((x) => x.track)} context={{ kind: 'mix', id: 'top', name: 'Titres les plus écoutés' }} after={(x) => <span className="why">{formatLong(s.topTracks.find((y) => y.track === x)?.ms ?? 0)}</span>} />
      <div className="tops"><section><h2 className="h2">{t('Artistes les plus écoutés')}</h2><ol className="ranks">{s.topArtists.map((a) => <li key={a.name}><Art url={a.artwork} title={a.name} size={40} round /><b>{a.name}</b><i style={{ width: `${(a.ms / s.topArtists[0]!.ms) * 100}%` }} /><span>{formatLong(a.ms)}</span></li>)}</ol></section>
        {s.topGenres.length > 0 && <section><h2 className="h2">{t('Genres')}</h2><ol className="ranks">{s.topGenres.map((g) => <li key={g.name}><b>{g.name}</b><i style={{ width: `${(g.ms / s.topGenres[0]!.ms) * 100}%` }} /><span>{formatLong(g.ms)}</span></li>)}</ol></section>}</div></>}
  </div>;
}
/** Les jours sans écoute sont tracés à zéro, sinon l'axe du temps mentirait. */
function fill(s: Stats, range: Stats['range']): [string, number][] {
  const m = new Map(s.days.map((d) => [d.day, d.ms])), key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (range === 'month' && s.year && s.month) return Array.from({ length: new Date(s.year, s.month, 0).getDate() }, (_, i) => { const k = key(new Date(s.year!, s.month! - 1, i + 1, 12)); return [k, m.get(k) ?? 0]; });
  const n = range === 'week' ? 7 : Math.min(120, Math.max(14, Math.ceil((Date.now() - new Date(`${s.days[0]?.day ?? key(new Date())}T00:00:00`).getTime()) / 86400000) + 1));
  return Array.from({ length: n }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (n - 1 - i)); const k = key(d); return [k, m.get(k) ?? 0]; });
}
function monthly(s: Stats, year: number | null): { label: string; tick: string; v: number }[] {
  const loc = getState().settings.language, m = new Map<string, number>(); for (const d of s.days) { const k = d.day.slice(0, 7); m.set(k, (m.get(k) ?? 0) + d.ms); }
  const end = year ? year * 12 + 11 : new Date().getFullYear() * 12 + new Date().getMonth(), a = s.since ? new Date(s.since) : new Date(), start = year ? year * 12 : Math.max(end - 35, a.getFullYear() * 12 + a.getMonth());
  return Array.from({ length: end - start + 1 }, (_, i) => { const k = start + i, d = new Date(Math.floor(k / 12), k % 12, 1); return { label: d.toLocaleDateString(loc, { month: 'long', year: 'numeric' }), tick: d.toLocaleDateString(loc, { month: end - start > 8 ? 'narrow' : 'short' }), v: min(m.get(`${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`) ?? 0) }; });
}
function Chart({ title, data, table }: { title: string; data: { label: string; tick: string; v: number }[]; table: boolean }) {
  const t = useT(), raw = Math.max(1, ...data.map((d) => d.v)), step = [1, 2, 5, 10, 15, 30, 60, 120, 240].find((x) => raw / x <= 4) ?? Math.ceil(raw / 4), top = Math.ceil(raw / step) * step, every = data.length <= 12 ? 1 : Math.ceil(data.length / 8);
  if (table) return <figure className="chart"><figcaption>{title}</figcaption><div className="tbl"><table><tbody>{data.map((d, i) => <tr key={i}><th scope="row">{d.label}</th><td>{d.v} min</td></tr>)}</tbody></table></div></figure>;
  return <figure className="chart"><figcaption>{title}</figcaption><div className="plot"><div className="axis">{Array.from({ length: top / step + 1 }, (_, i) => <span key={i} style={{ bottom: `${((i * step) / top) * 100}%` }}>{i * step}</span>)}</div><div className="bars-area">{Array.from({ length: top / step }, (_, i) => <hr key={i} style={{ bottom: `${(((i + 1) * step) / top) * 100}%` }} />)}{data.map((d, i) => <div key={i} className="col" tabIndex={0} role="img" aria-label={`${d.label} : ${d.v} ${t('minutes')}`} data-tip={`${d.label} · ${d.v} min`}><i style={{ height: `${(d.v / top) * 100}%` }} />{i % every === 0 && <em>{d.tick}</em>}</div>)}</div></div></figure>;
}
