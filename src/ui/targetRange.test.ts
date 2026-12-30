import { describe, expect, it } from 'vitest';
import { effectiveRange } from '../rules/engine';
import { checkMetric, type ActionDef } from '../rules/schema';
import { targetRange } from './targetRange';

const ALL = Object.values(import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>);
const by = (id: string) => ALL.find((a) => a.id === id)!;
const band = (a: ActionDef, m: string) => targetRange(a, m, (c) => effectiveRange(c, 'normal', undefined, a.tolerance));

describe('儀表的目標範圍', () => {
  it('同一個時刻的上下限取交集：棒式、伏地挺身的身體', () => {
    expect(band(by('plank'), 'body_offset')).toEqual([-0.1, 0.05]);
    expect(band(by('pushup'), 'body_offset')).toEqual([-0.08, 0.06]);
  });
  it('不同時刻的上下限不取交集：低手發球看揮擊當下，手低於肩膀就在範圍內', () => {
    expect(band(by('vb_serve_under'), 'dom_up')).toEqual([null, -0.25]);
  });
  it('同一個方向的兩項取比較嚴的：垂直跳的膝角', () => { expect(band(by('vertical_jump'), 'knee')).toEqual([null, 135]); });
  it('沒有檢查的量沒有目標範圍；上下限對不起來用第一項', () => {
    expect(band(by('squat'), 'no_such_metric')).toBeNull();
    const c = (id: string, range: [number | null, number | null]) => ({ id, metric: 'm', range, phases: ['p'] }), a = { checks: [c('a', [null, 1]), c('b', [2, null])], features: {} } as unknown as ActionDef;
    expect(targetRange(a, 'm', (x) => x.range)).toEqual([null, 1]);
  });
  it('每個動作儀表上的範圍都看得出寬度（至少佔儀表的 5%）', () => {
    for (const a of ALL) for (const [m, label, unit, lo, hi] of a.display) {
      if (!a.checks.some((c) => checkMetric(a, c) === m)) continue;
      const min = lo ?? (unit === '°' ? 0 : -1), max = hi ?? (unit === '°' ? 180 : 1), b = band(a, m)!, p = (x: number) => Math.max(0, Math.min(1, (x - min) / (max - min)));
      expect(p(b[1] ?? max) - p(b[0] ?? min), `${a.name}「${label}」${JSON.stringify(b)}`).toBeGreaterThanOrEqual(0.05);
    }
  });
});
