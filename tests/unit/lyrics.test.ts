import { describe, expect, it } from 'vitest';
import { activeLine, parseAny, parseLrc, parseSrt, parseTtml, toLrc } from '@shared/lyrics';

describe('paroles', () => {
  it('LRC simple, répétitions et décalage', () => { const l = parseLrc('[offset:+500]\n[00:10.00][00:30.00]Refrain\n[00:20.50]Couplet'); expect(l.map((x) => x.text).filter(Boolean)).toEqual(['Refrain', 'Couplet', 'Refrain']); expect(l[0]!.start).toBe(9500); });
  it('LRC enrichi au mot', () => { const r = parseAny('[00:01.00]<00:01.00>Les <00:01.40>vagues<00:02.00>'); expect(r.kind).toBe('word'); expect(r.lines[0]!.words!.map((w) => [w.text.trim(), w.start, w.end])).toEqual([['Les', 1000, 1400], ['vagues', 1400, 2000]]); });
  it('SRT', () => { const l = parseSrt('1\r\n00:00:01,200 --> 00:00:03,000\r\nBonjour\r\ntoi\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\n<i>Fin</i>'); expect(l[0]).toMatchObject({ start: 1200, end: 3000 }); expect(l.at(-1)!.text).toBe('Fin'); });
  it('TTML avec mots et duo', () => { const l = parseTtml('<tt xmlns:ttm="x"><body><div><p begin="1.0" end="3.0" ttm:agent="v2"><span begin="1.0" end="1.5">Hé</span> <span begin="1.6" end="2.0">toi</span></p></div></body></tt>'); expect(l[0]!.words).toHaveLength(2); expect(l[0]!.agent).toBe('v2'); expect(l[0]!.words![1]!.start).toBe(1600); });
  it('texte sans horodatage : jamais présenté comme synchronisé', () => { expect(parseAny('Une ligne\nUne autre').kind).toBe('plain'); });
  it('aller-retour LRC avec correction', () => { const l = parseLrc('[00:05.00]A\n[00:07.25]B'); const back = parseLrc(toLrc(l, { title: 'T' }, 150)); expect(back.filter((x) => x.text).map((x) => x.start)).toEqual([5150, 7400]); });
  it('ligne active et silence', () => { const l = parseLrc('[00:01.00]A\n[00:03.00]\n[00:09.00]B'); expect(activeLine(l, 500)).toBe(-1); expect(l[activeLine(l, 1500)]!.text).toBe('A'); expect(l[activeLine(l, 9500)]!.text).toBe('B'); });
  it('ne plante pas sur une entrée hostile', () => { for (const s of ['', '[', '[99:99.999]', '<tt>', '\0'.repeat(50), '[00:01.00]'.repeat(500)]) expect(() => parseAny(s)).not.toThrow(); });
});
