// 驗證指標本身的算法（用手算得出來的小例子）。這裡只證明「公式寫對」，和動作辨識準不準無關。
import { describe, expect, it } from 'vitest';
import { countLevel, inSegment, mae, matchEvents, prf, quantile } from './metrics';

describe('驗證指標', () => {
  it('Precision、Recall、F1；沒有分母時是 null，不假裝成 0 或 1', () => {
    expect(prf({ tp: 8, fp: 2, fn: 2 })).toEqual({ precision: 0.8, recall: 0.8, f1: 0.8000000000000002 });
    expect(prf({ tp: 0, fp: 0, fn: 0 })).toEqual({ precision: null, recall: null, f1: null });
    expect(prf({ tp: 0, fp: 3, fn: 0 })).toEqual({ precision: 0, recall: null, f1: 0 });
  });
  it('次數層級：多數的是 FP、少數的是 FN', () => {
    expect(countLevel(7, 6)).toEqual({ tp: 6, fp: 1, fn: 0 });
    expect(countLevel(3, 5)).toEqual({ tp: 3, fp: 0, fn: 2 });
  });
  it('事件層級：一對一、依時間；同一下數兩次，第二次是 FP；延遲 = 系統時間 − 站直時間', () => {
    const r = matchEvents([4.0, 4.3, 12.0], [{ from: 2, to: 3.5 }, { from: 5, to: 7 }]);
    expect(r).toMatchObject({ tp: 1, fp: 2, fn: 1, unmatched: [4.3, 12.0] });
    expect(r.latency[0]).toBeCloseTo(0.5);
  });
  it('非目標時間段裡的事件、分位數、平均絕對誤差', () => {
    expect(inSegment([0.5, 1.9, 3], { from: 0, to: 2 })).toBe(2);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([], 0.5)).toBeNull();
    expect(mae([[2, 2], [7, 6], [3, 5]])).toBe(1);
  });
});
