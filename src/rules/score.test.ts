import { describe, expect, it } from 'vitest';
import { checkWeight, scoreRep, summarizeSet } from './score';
import type { CheckDef } from './schema';

const chk = (id: string, severity: CheckDef['severity'], weight?: number): CheckDef =>
  ({ id, label: id, metric: 'm', range: [null, 1], cue: id, severity, parts: [], weight });
const CHECKS = [chk('a', 'safety'), chk('b', 'form'), chk('c', 'form'), chk('d', 'polish')]; // 30 + 20 + 20 + 10 = 80

describe('單次分數', () => {
  it('預設權重依 severity：安全 30、形式 20、細節 10；可在定義檔覆寫', () => {
    expect(CHECKS.map(checkWeight)).toEqual([30, 20, 20, 10]);
    expect(checkWeight(chk('x', 'polish', 5))).toBe(5);
  });
  it('全部通過 = 100', () => {
    expect(scoreRep(CHECKS, new Set(['a', 'b', 'c', 'd']), new Set()).score).toBe(100);
  });
  it('分數 = 通過的權重 ÷ 有評到的權重', () => {
    const r = scoreRep(CHECKS, new Set(['a', 'b', 'c', 'd']), new Set(['b']));
    expect(r.score).toBe(75); // 60 / 80
  });
  it('被跳過的項目不算在分母，也不扣分', () => {
    const r = scoreRep(CHECKS, new Set(['b', 'c', 'd']), new Set(['b'])); // a 看不清楚
    expect(r.score).toBe(60); // 30 / 50
    expect(r.items.find((x) => x.id === 'a')).toMatchObject({ status: 'skipped', deduction: 0 });
  });
  it('扣分加總 = 100 − 分數', () => {
    const r = scoreRep(CHECKS, new Set(['a', 'b', 'c', 'd']), new Set(['a', 'd']));
    const sum = r.items.reduce((s, x) => s + x.deduction, 0);
    expect(100 - sum).toBeCloseTo((100 * 40) / 80);
  });
  it('評到的權重不到一半就不給分', () => {
    expect(scoreRep(CHECKS, new Set(['b', 'c']), new Set()).score).toBe(100);   // 40 / 80 = 剛好一半
    expect(scoreRep(CHECKS, new Set(['b', 'd']), new Set()).score).toBeNull(); // 30 / 80
    expect(scoreRep(CHECKS, new Set(), new Set()).score).toBeNull();
  });
});

describe('一組的分數', () => {
  it('取有分數那幾次的平均；沒分數的次數不拉低平均', () => {
    const all = new Set(['a', 'b', 'c', 'd']);
    const s = summarizeSet([
      scoreRep(CHECKS, all, new Set()),          // 100
      scoreRep(CHECKS, all, new Set(['a'])),     // 62.5 → 63
      scoreRep(CHECKS, new Set(['d']), new Set()), // 不給分
    ]);
    expect(s.scored).toBe(2);
    expect(s.score).toBe(82); // (100 + 63) / 2 = 81.5
    const a = s.items.find((x) => x.id === 'a')!;
    expect(a).toMatchObject({ evaluated: 2, failed: 1 });
    expect(a.deduction).toBeCloseTo(37.5 / 2);
  });
  it('還沒做任何一次時分數為 null', () => {
    expect(summarizeSet([]).score).toBeNull();
  });
});
