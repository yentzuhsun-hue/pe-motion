// 負責：比較工具的純計算——兩段片段能不能並列數值、同一階段的數值、畫面上的 2D 角度、參考骨架疊合、關節軌跡、點擊位置換算。
// 不負責：畫面（analysis.ts）。這裡的角度都是「畫面上」量的 2D 角度，會受拍攝方向影響，不等於關節真實角度。
import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_INDEX, type LandmarkName } from '../pose/landmarks';
import type { Clip } from './clips';
import type { DisplayDef } from '../rules/schema';

export interface Pt { x: number; y: number }

/** 拍攝方向粗分：肩寬 ÷ 軀幹長（2D）。正面拍肩膀寬，側面拍肩膀幾乎重疊。只是粗估，體型也會影響 */
export type Facing = 'front' | 'oblique' | 'side';
export const FACING_LABEL: Record<Facing, string> = { front: '正面', oblique: '斜面', side: '側面' };

export function facingOf(frames: { pose: PosePoint[] | null }[], w = 1, h = 1): { facing: Facing | null; ratio: number | null } {
  const rs: number[] = [];
  const I = LANDMARK_INDEX;
  for (const f of frames) {
    const p = f.pose;
    if (!p) continue;
    const ls = p[I.left_shoulder], rs_ = p[I.right_shoulder], lh = p[I.left_hip], rh = p[I.right_hip];
    if ([ls, rs_, lh, rh].some((q) => !q || q.visibility < 0.5)) continue;
    const sw = Math.hypot((ls.x - rs_.x) * w, (ls.y - rs_.y) * h);
    const torso = Math.hypot(((ls.x + rs_.x) / 2 - (lh.x + rh.x) / 2) * w, ((ls.y + rs_.y) / 2 - (lh.y + rh.y) / 2) * h);
    if (torso > 1e-6) rs.push(sw / torso);
  }
  if (rs.length < 3) return { facing: null, ratio: null };
  rs.sort((a, b) => a - b);
  const r = rs[Math.floor(rs.length / 2)];
  return { facing: r >= 0.55 ? 'front' : r <= 0.3 ? 'side' : 'oblique', ratio: r };
}

/** 人在畫面上面向哪邊：1 = 右、-1 = 左、0 = 看不出來（正面、背面）。看腳尖在腳跟的哪一邊 */
export function facingSign(frames: { pose: PosePoint[] | null }[], w = 1, h = 1): 1 | 0 | -1 {
  const I = LANDMARK_INDEX;
  let sum = 0, n = 0;
  for (const { pose: p } of frames) {
    if (!p) continue;
    const L = Math.hypot((p[I.left_shoulder].x - p[I.left_hip].x) * w, (p[I.left_shoulder].y - p[I.left_hip].y) * h);
    for (const s of ['left', 'right'] as const) {
      const toe = p[I[`${s}_foot_index`]], heel = p[I[`${s}_heel`]];
      if (L > 1e-6 && toe.visibility >= 0.5 && heel.visibility >= 0.5) { sum += ((toe.x - heel.x) * w) / L; n++; }
    }
  }
  const m = n ? sum / n : 0;
  return m > 0.12 ? 1 : m < -0.12 ? -1 : 0;
}

/** 兩段片段的數值為什麼不能直接並列；空陣列 = 可以 */
export function compareBlockers(a: Clip, b: Clip): string[] {
  const out: string[] = [];
  if (a.actionId !== b.actionId) return ['不是同一個動作'];
  if (a.std || b.std) return ['標準示範是電腦畫的，度數只是示意'];
  const ca = a.ctx, cb = b.ctx;
  if (ca && cb && ca.model !== cb.model) out.push('用的模型不同');
  else if (a.ruleKey !== b.ruleKey) out.push('規則或門檻設定不同');
  if (ca && cb) {
    if (ca.camera !== cb.camera) out.push('鏡頭重開、換了影片或被移動過，拍攝位置可能不同');
    if ((ca.usesPosition || cb.usesPosition) && ca.calib !== cb.calib) out.push('身高校正不是同一次');
  } else out.push('沒有拍攝條件紀錄');
  const fa = facingOf(a.frames, a.w, a.h).facing, fb = facingOf(b.frames, b.w, b.h).facing;
  if (fa && fb && fa !== fb) out.push(`拍攝方向看起來不同（${FACING_LABEL[fa]}／${FACING_LABEL[fb]}）`);
  return out;
}

/** 某一刻的數值：找最近的一幀，差超過 tol 毫秒就當沒有 */
export function valueAt(c: Clip, t: number, metric: string, tol = 120): number | null {
  let best: { d: number; v: number } | null = null;
  for (const f of c.frames) {
    const v = f.values?.[metric];
    if (v === undefined || !Number.isFinite(v)) continue;
    const d = Math.abs(f.t - t);
    if (!best || d < best.d) best = { d, v };
  }
  return best && best.d <= tol ? best.v : null;
}

export interface PhaseRow { phase: string; metric: string; label: string; unit: string; a: number | null; b: number | null }

/** 同一階段的數值：兩段都有的階段（只有一段時就列那一段）；blocked 時不列參考那一欄 */
export function phaseRows(a: Clip | null, b: Clip | null, display: DisplayDef[], blocked: boolean): PhaseRow[] {
  const lead = b ?? a;
  if (!lead) return [];
  const other = lead === b ? a : null;
  const labels = lead.marks.map((m) => m.label).filter((l, i, xs) => xs.indexOf(l) === i && (!other || other.marks.some((m) => m.label === l)));
  const rows: PhaseRow[] = [];
  for (const phase of labels) {
    const tb = lead.marks.find((m) => m.label === phase)!.t, ta = other?.marks.find((m) => m.label === phase)?.t;
    for (const [metric, label, unit] of display) {
      const vb = valueAt(lead, tb, metric), va = other && ta !== undefined && !blocked ? valueAt(other, ta, metric) : null;
      if (vb === null && va === null) continue;
      rows.push({ phase, metric, label, unit, a: lead === b ? va : vb, b: lead === b ? vb : null });
    }
  }
  return rows;
}

export const fmt = (v: number | null, unit: string): string => (v === null ? '—' : unit === '°' ? `${Math.round(v)}°` : `${v.toFixed(2)}${unit ? ` ${unit}` : ''}`);

/** 三點角度（頂點在 b），0–180 度；畫面像素座標 */
export function angle3(a: Pt, b: Pt, c: Pt): number {
  const v1 = Math.atan2(a.y - b.y, a.x - b.x), v2 = Math.atan2(c.y - b.y, c.x - b.x);
  let d = Math.abs(v1 - v2) * 180 / Math.PI;
  if (d > 180) d = 360 - d;
  return d;
}
/** 線段和水平的夾角，0–90 度 */
export function lineAngle(p: Pt, q: Pt): number {
  const d = Math.abs(Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI);
  return d > 90 ? 180 - d : d;
}

/** 物件縮放成 contain 的畫布：螢幕座標 → 畫布像素；點在影像外回 null */
export function toCanvas(r: { left: number; top: number; width: number; height: number }, cw: number, ch: number, clientX: number, clientY: number): Pt | null {
  const s = Math.min(r.width / cw, r.height / ch);
  if (!(s > 0)) return null;
  const ox = r.left + (r.width - cw * s) / 2, oy = r.top + (r.height - ch * s) / 2;
  const x = (clientX - ox) / s, y = (clientY - oy) / s;
  return x < 0 || y < 0 || x > cw || y > ch ? null : { x, y };
}

/** 吸附到最近的關節（畫布像素）；超過 radius 不吸附 */
export function snap(p: Pt, pose: PosePoint[] | null, w: number, h: number, mirror: boolean, radius: number): Pt {
  if (!pose) return p;
  let best: { d: number; q: Pt } | null = null;
  for (const k of pose) {
    if (!k || k.visibility < 0.5) continue;
    const q = { x: (mirror ? 1 - k.x : k.x) * w, y: k.y * h };
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= radius && (!best || d < best.d)) best = { d, q };
  }
  return best?.q ?? p;
}

const mid = (p: PosePoint[], a: LandmarkName, b: LandmarkName): Pt | null => {
  const x = p[LANDMARK_INDEX[a]], y = p[LANDMARK_INDEX[b]];
  return x && y && x.visibility >= 0.5 && y.visibility >= 0.5 ? { x: (x.x + y.x) / 2, y: (x.y + y.y) / 2 } : null;
};

/**
 * 參考骨架疊到另一個畫面：髖中點對齊、軀幹長度等比縮放（只為了看姿勢差異，不是量測）。
 * 回傳目標畫面的正規化座標（和目標的 pose 同一個座標系）；flip = 兩邊鏡像不同時，參考骨架要左右翻
 */
export function ghostPose(ref: PosePoint[] | null, rw: number, rh: number, flip: boolean, target: PosePoint[] | null, tw: number, th: number): PosePoint[] | null {
  if (!ref || !target) return null;
  const R = flip ? ref.map((q) => ({ ...q, x: 1 - q.x })) : ref;
  const hr = mid(R, 'left_hip', 'right_hip'), sr = mid(R, 'left_shoulder', 'right_shoulder');
  const ht = mid(target, 'left_hip', 'right_hip'), st = mid(target, 'left_shoulder', 'right_shoulder');
  if (!hr || !sr || !ht || !st) return null;
  const lr = Math.hypot((sr.x - hr.x) * rw, (sr.y - hr.y) * rh), lt = Math.hypot((st.x - ht.x) * tw, (st.y - ht.y) * th);
  if (lr < 1e-6) return null;
  const k = lt / lr;
  return R.map((q) => ({ ...q, x: (ht.x * tw + (q.x - hr.x) * rw * k) / tw, y: (ht.y * th + (q.y - hr.y) * rh * k) / th }));
}

/** 軌跡可以選的關節；手、腳依慣用手那一側 */
export const TRACK_JOINTS = { wrist: '手腕', elbow: '手肘', hip: '髖', knee: '膝', ankle: '腳踝' } as const;
export type TrackJoint = keyof typeof TRACK_JOINTS;

/** 某個關節在各幀的位置（正規化座標，看不清楚的幀略過） */
export function trackPoints(frames: { pose: PosePoint[] | null }[], joint: TrackJoint, hand: 'right' | 'left'): (Pt | null)[] {
  return frames.map((f) => {
    const p = f.pose;
    if (!p) return null;
    if (joint === 'hip') return mid(p, 'left_hip', 'right_hip');
    const q = p[LANDMARK_INDEX[`${hand}_${joint}` as LandmarkName]];
    return q && q.visibility >= 0.5 ? { x: q.x, y: q.y } : null;
  });
}
