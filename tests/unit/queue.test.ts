import { describe, expect, it } from 'vitest';
import { advance, emptyQueue, goBack, insert, moveItem, peekNext, removeItems, setShuffle, startContext, type QueueState } from '@shared/queue';
import { track } from './text.test';

const list = (n: number) => Array.from({ length: n }, (_, i) => track({ id: `t${i}`, title: `T${i}` }));
const ids = (q: QueueState) => [q.current?.track.id, ...q.manual.map((i) => i.track.id), ...q.upcoming.map((i) => i.track.id)];
describe('file de lecture', () => {
  it('joue les ajouts manuels avant la suite', () => {
    let q = startContext(emptyQueue(), list(4), 1); expect(ids(q)).toEqual(['t1', 't2', 't3']);
    q = insert(q, [track({ id: 'x' })], 'end'); q = insert(q, [track({ id: 'y' })], 'next'); expect(ids(q)).toEqual(['t1', 'y', 'x', 't2', 't3']);
    q = advance(q, false)!; expect(q.current!.track.id).toBe('y'); expect(q.history.at(-1)!.track.id).toBe('t1');
  });
  it('garde les ajouts manuels quand on lance autre chose', () => { let q = insert(startContext(emptyQueue(), list(3), 0), [track({ id: 'x' })], 'end'); q = startContext(q, list(2), 0); expect(q.manual).toHaveLength(1); });
  it('aléatoire : aucun doublon avant épuisement, puis retour à l’ordre', () => {
    let q = setShuffle(startContext(emptyQueue(), list(40), 5), true); const seen = new Set([q.current!.uid]);
    for (let i = 0; i < 39; i++) { q = advance(q, true)!; expect(seen.has(q.current!.uid)).toBe(false); seen.add(q.current!.uid); }
    expect(advance(q, true)).toBeNull();
    const r = setShuffle(setShuffle(startContext(emptyQueue(), list(6), 2), true), false); expect(ids(r)).toEqual(['t2', 't3', 't4', 't5']);
  });
  it('répétitions', () => {
    let q: QueueState = { ...startContext(emptyQueue(), list(2), 1), repeat: 'all' }; expect(peekNext(q, true)!.track.id).toBe('t0'); q = advance(q, true)!; expect(ids(q)).toEqual(['t0', 't1']);
    q = { ...q, repeat: 'one' }; expect(advance(q, true)).toBe(q); expect(advance(q, false)!.current!.track.id).toBe('t1');
  });
  it('revient sur l’historique réel', () => { let q = startContext(emptyQueue(), list(3), 0); q = advance(advance(q, false)!, false)!; q = goBack(q)!; expect(ids(q)).toEqual(['t1', 't2']); q = goBack(q)!; expect(ids(q)).toEqual(['t0', 't1', 't2']); expect(goBack(q)).toBeNull(); });
  it('déplace et retire', () => {
    let q = startContext(emptyQueue(), list(5), 0); const u = (i: number) => q.upcoming[i]!.uid;
    q = moveItem(q, u(0), 'upcoming', 3); expect(ids(q)).toEqual(['t0', 't2', 't3', 't1', 't4']);
    q = moveItem(q, u(3), 'upcoming', 0); expect(ids(q)).toEqual(['t0', 't4', 't2', 't3', 't1']);
    q = moveItem(q, u(1), 'manual', 0); expect(q.manual[0]!.origin).toBe('manual');
    q = removeItems(q, [q.manual[0]!.uid, u(0)]); expect(ids(q)).toEqual(['t0', 't3', 't1']);
  });
});
