// 第四階段 P0-5：驗證指標。只做計算，不決定資料怎麼分（validation/dataset.json）。
// 次數層級：每支影片 TP = min(系統, 標註)、FP = 多數的、FN = 少數的；不看時間，所以「多一次又少一次」會互相抵掉，只當參考。
// 事件層級：有逐下時間標註的影片，系統每一次的時間要落在某一下的 [開始, 站直 + 容許] 裡才算對到，一對一。
// 回饋延遲 = 系統說「這一下」的時間 − 標註的站直時間（秒）。標註本身有 ±0.5 秒誤差，延遲數字也一樣。

export interface Interval { from: number; to: number }
export interface Counts { tp: number; fp: number; fn: number }
export const add = (a: Counts, b: Counts): Counts => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn });
export const ZERO: Counts = { tp: 0, fp: 0, fn: 0 };

/** Precision、Recall、F1；分母是 0 時回傳 null（不能說是 0 或 1） */
export function prf(c: Counts): { precision: number | null; recall: number | null; f1: number | null } {
  const precision = c.tp + c.fp ? c.tp / (c.tp + c.fp) : null;
  const recall = c.tp + c.fn ? c.tp / (c.tp + c.fn) : null;
  const f1 = precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : precision === 0 || recall === 0 ? 0 : null;
  return { precision, recall, f1 };
}

/** 次數層級（沒有時間標註也能算） */
export function countLevel(system: number, truth: number): Counts {
  return { tp: Math.min(system, truth), fp: Math.max(0, system - truth), fn: Math.max(0, truth - system) };
}

/**
 * 事件層級：依時間先後一對一配對。event 落在 [rep.from − before, rep.to + after] 內才算對到。
 * 回傳配對結果與每一對的延遲（event − rep.to）。
 */
export function matchEvents(events: number[], reps: Interval[], { before = 0.5, after = 1.5 } = {}): Counts & { latency: number[]; unmatched: number[] } {
  const ev = [...events].sort((a, b) => a - b), rs = [...reps].sort((a, b) => a.from - b.from);
  const used = new Set<number>(), latency: number[] = [], unmatched: number[] = [];
  for (const t of ev) {
    const k = rs.findIndex((r, i) => !used.has(i) && t >= r.from - before && t <= r.to + after);
    if (k < 0) { unmatched.push(t); continue; }
    used.add(k); latency.push(t - rs[k].to);
  }
  return { tp: used.size, fp: unmatched.length, fn: rs.length - used.size, latency, unmatched };
}

/** 落在不是目標動作的時間段裡的事件數（例：彎腰撿壺鈴時被算成一下深蹲） */
export const inSegment = (events: number[], seg: Interval): number => events.filter((t) => t >= seg.from && t <= seg.to).length;

export function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

/** 平均絕對誤差 */
export const mae = (pairs: [number, number][]): number | null => (pairs.length ? pairs.reduce((s, [a, b]) => s + Math.abs(a - b), 0) / pairs.length : null);
