// 負責：檢查項目的單位與範圍寫法（設定頁、教師數據、示範校正、重看時的建議共用）。
// 不負責：任何畫面；這裡只有純函式，單元測試不用載入整個設定頁。
import type { Range } from '../rules/engine';
import { checkMetric, type ActionDef, type CheckDef } from '../rules/schema';

/** 檢查項目的單位：優先用動作定義裡儀表的單位，其次依 metric 種類猜（角度類 = 度） */
export function unitOf(a: ActionDef, c: CheckDef): string {
  if (c.feature && a.features?.[c.feature]?.fn === 'duration') return ' 秒';
  const m = checkMetric(a, c);
  const shown = a.display.find(([dm]) => dm === m)?.[2];
  if (shown !== undefined) return shown === '°' ? '°' : shown ? ` ${shown}` : '';
  const fn = m ? a.metrics[m]?.fn : undefined;
  if (fn === 'angle' || fn === 'incline' || fn === 'absDiff' || fn === 'frontYaw' || fn === 'twist') return '°';
  if (fn === 'vertical') return ' 個身高';
  return '';
}

const num = (x: number) => (Math.round(x * 100) / 100).toString();
/** 把範圍寫成人看得懂的樣子：≥ 0.8、≤ 50°、0.8 – 1.2 */
export function rangeText(r: Range, unit: string): string {
  if (r[0] !== null && r[1] !== null) return `${num(r[0])} – ${num(r[1])}${unit}`;
  if (r[0] !== null) return `≥ ${num(r[0])}${unit}`;
  if (r[1] !== null) return `≤ ${num(r[1])}${unit}`;
  return '不限';
}
