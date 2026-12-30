// 負責：儀表、骨架上的扇形、曲線要畫的「目標範圍」：同一個量的所有檢查合起來是哪一段。
// 不負責：評分（rules/engine.ts 每項檢查各自看自己的門檻，不用這裡的結果）。
import type { Range } from '../rules/engine';
import { checkMetric, type ActionDef, type CheckDef } from '../rules/schema';

/**
 * 同一個量的門檻取交集。兩種情況改用寫在最前面的那一項：
 * 沒有交集；或上下限來自不同時刻的檢查——低手發球「揮擊當下手要低」和「揮擊後手往前上送」交集只剩一條細線，手在哪裡都不對。
 */
export function targetRange(a: Pick<ActionDef, 'checks' | 'features'>, metric: string, rangeOf: (c: CheckDef) => Range): Range | null {
  const cs = a.checks.filter((c) => checkMetric(a, c) === metric).map((c) => ({ c, r: rangeOf(c) }));
  if (!cs.length) return null;
  const lo = cs.reduce((x, y) => ((y.r[0] ?? -Infinity) > (x.r[0] ?? -Infinity) ? y : x)), hi = cs.reduce((x, y) => ((y.r[1] ?? Infinity) < (x.r[1] ?? Infinity) ? y : x));
  const [l, h] = [lo.r[0], hi.r[1]], moments = lo.c.feature !== hi.c.feature;
  return l !== null && h !== null && (l > h || moments) ? cs[0].r : [l, h];
}
