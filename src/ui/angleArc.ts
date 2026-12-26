// 負責：骨架上的角度扇形——找出一個檢查量的是哪個關節角（或身體和垂直線的夾角），
//       算出扇形的位置、方向、半徑，以及目前角度那條線該畫在哪。
// 不負責：實際畫圖（overlay.ts）、決定什麼時候畫（app.ts）。
//
// 畫法：度數用引擎算出的值（世界座標推估），扇形以「第一根骨頭」（或垂直線）為起點、
// 往第二根骨頭那一側轉這麼多度。所以數字、目前那條線、目標範圍三者一定一致；
// 斜角拍攝時這條線和影像上的骨頭可能差幾度（誤差只寫在老師報告附註）。

import type { Range } from '../rules/engine';
import { resolveImagePoints, type PoseFrame } from '../rules/metrics';
import type { ActionDef } from '../rules/schema';
import { atLowest } from '../rules/standRef';
import type { PosePoint } from '../pose/landmarker';
import type { Tone } from '../coach/coach';

export type ArcKind = 'angle' | 'incline';

/** metric 最後落在哪一種角度、用哪幾個點、度數看哪個 metric。不是角度類（距離、比例、速度…）就回傳 null */
export function resolveAngleMetric(
  a: Pick<ActionDef, 'metrics'>, metric: string, values: Record<string, number | undefined> = {},
): { kind: ArcKind; points: string[]; metric: string } | null {
  let name = metric, shown: string | null = null;
  for (let depth = 0; depth < 6; depth++) {
    const d = a.metrics[name];
    if (!d) return null;
    if (d.fn === 'angle') return { kind: 'angle', points: d.points, metric: shown ?? name };
    if (d.fn === 'incline') return { kind: 'incline', points: d.points, metric: shown ?? name };
    if (d.fn === 'median') { name = d.of; continue; }
    // 位置照關節點畫，度數要用換算出來的那個（判定用的也是它）
    if (d.fn === 'kneeByHeight') { if (values[name] !== undefined) shown = name; name = d.of; continue; }
    if ((d.fn === 'min' || d.fn === 'max' || d.fn === 'coalesce') && Array.isArray(d.of)) {
      // 左右膝取較小的那個、或依序取第一個有值的：看這一幀是哪一個
      const cur = values[name];
      const subs = d.of as string[];
      let best = subs[0], diff = Infinity;
      for (const s of subs) {
        const v = values[s];
        if (v === undefined || cur === undefined) continue;
        if (Math.abs(v - cur) < diff) { diff = Math.abs(v - cur); best = s; }
      }
      name = best;
      continue;
    }
    return null;
  }
  return null;
}

export interface XY { x: number; y: number }

/** 扇形的幾何（畫面像素座標，y 朝下）。ref = 起點方向（弧度），sign = 往哪邊轉 */
export interface ArcGeom { vx: number; vy: number; ref: number; sign: 1 | -1; r: number }

const len = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * 關節角：頂點是中間那一點，從一根骨頭轉向另一根。
 * 以畫面上看起來比較長的那根骨頭當起點：斜角拍深蹲時大腿朝向鏡頭、在畫面上幾乎縮成一點，
 * 拿它當起點方向會亂跳。
 */
export function angleGeom(a: XY, v: XY, b: XY): ArcGeom {
  const [from, to] = len(a, v) >= len(b, v) ? [a, b] : [b, a];
  const cross = (from.x - v.x) * (to.y - v.y) - (from.y - v.y) * (to.x - v.x);
  return { vx: v.x, vy: v.y, ref: Math.atan2(from.y - v.y, from.x - v.x), sign: cross >= 0 ? 1 : -1, r: len(from, v) * 0.4 };
}

/** 和垂直線的夾角：頂點是起點（例：髖），從正上方轉向終點（例：肩）那一側 */
export function inclineGeom(base: XY, top: XY): ArcGeom {
  return { vx: base.x, vy: base.y, ref: -Math.PI / 2, sign: top.x >= base.x ? 1 : -1, r: len(base, top) * 0.35 };
}

/** 幾度那條線的方向（弧度） */
export const rayAt = (g: ArcGeom, deg: number): number => g.ref + g.sign * (deg * Math.PI) / 180;

export interface AngleArc extends ArcGeom {
  /** 目前度數（引擎算的值） */
  value: number;
  /** 量到底了：實際是這麼多或更低，寫成「≤ 45°」 */
  low?: boolean;
  /** 目標範圍；null = 只顯示度數 */
  range: Range | null;
  label: string;
  /** 不在目標範圍內時用的顏色 */
  tone: Tone;
  /**
   * 目標是「這次動作要達到一次」（例：下蹲深度膝角 ≤ 100°），平常不在範圍內不算錯：
   * 不在範圍時用中性色，到了才變主色
   */
  goal?: boolean;
  /** 不在目標範圍時，沿著扇形畫一個箭頭指向目標（學生畫面的修正方向） */
  arrow?: boolean;
}

/**
 * 從一幀的骨架與數值算出要畫的扇形。任何一點看不清楚、或這一幀沒有數值就不畫。
 * w、h 是畫布像素大小（骨架座標是 0–1）。
 */
export function buildArc(
  a: Pick<ActionDef, 'metrics'>, metric: string, pose: PosePoint[], values: Record<string, number | undefined>,
  o: { w: number; h: number; hand: 'right' | 'left'; minVis: number; range: Range | null; label: string; tone: Tone; goal?: boolean; arrow?: boolean },
): AngleArc | null {
  const m = resolveAngleMetric(a, metric, values);
  const value = m ? values[m.metric] ?? values[metric] : undefined;
  if (!m || value === undefined || !Number.isFinite(value)) return null;
  const frame: PoseFrame = { world: null, image: pose, visibility: pose.map((p) => p.visibility), hand: o.hand };
  const pts = resolveImagePoints(frame, m.points, o.minVis);
  if (!pts) return null;
  const px = pts.map((p) => ({ x: p.x * o.w, y: p.y * o.h }));
  const g = m.kind === 'angle' ? angleGeom(px[0], px[1], px[2]) : inclineGeom(px[0], px[1]);
  if (!(g.r > 4)) return null;
  return { ...g, value, low: atLowest(a, m.metric, value), range: o.range, label: o.label, tone: o.tone, goal: o.goal, arrow: o.arrow };
}

/**
 * 修正方向：從目前角度往最近的目標邊界轉多少度（正 = 角度要變大，負 = 要變小）；已經在範圍內是 0。
 * 箭頭最長畫 60 度，差很多時也不會繞半圈。
 */
export function correction(value: number, range: Range | null): number {
  if (!range) return 0;
  if (range[0] !== null && value < range[0]) return Math.min(60, range[0] - value);
  if (range[1] !== null && value > range[1]) return -Math.min(60, value - range[1]);
  return 0;
}

const deg = (x: number) => `${Math.round(x * 10) / 10}°`;
/** 目標範圍的文字：≤ 100°、≥ 150°、75–105° */
export function targetText(r: Range): string {
  if (r[0] !== null && r[1] !== null) return `${Math.round(r[0])}–${deg(r[1])}`;
  if (r[0] !== null) return `≥ ${deg(r[0])}`;
  if (r[1] !== null) return `≤ ${deg(r[1])}`;
  return '';
}
