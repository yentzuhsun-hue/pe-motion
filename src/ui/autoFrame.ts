// 負責：「跟著人放大」——練習中把鏡頭畫面放大到學生身上（像攝影師跟拍），算出畫布要放大幾倍、移多少。
// 不負責：分析。這裡只改「怎麼顯示」：姿態、計數、判定用的永遠是整個鏡頭畫面，放大不會讓任何東西被切掉不算。
//
// 怎麼放大：
// - 取最近 windowMs 內學生出現過的範圍（一下一下蹲起、揮手、側併步的整個動作範圍），放大到這個範圍佔影像區的 fill。
//   範圍是「動作的範圍」不是「這一刻的人」，所以蹲下站起時畫面不會跟著一縮一放。
// - 要拉遠（跳起來、走出去、範圍變大）跟得快；要拉近時慢慢來。人不見了 windowMs 之後回到整個畫面。
// - 不會放大到畫面外面露出空白：影像比影像區大的方向，邊緣貼齊；比影像區小的方向，置中。
// - 上方留 topInset 給提示字幕，人放在字幕下面。

import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_INDEX } from '../pose/landmarks';

/** 正規化座標（0–1，顯示的方向：鏡像時已經左右翻過）的範圍 */
export interface NBox { x0: number; y0: number; x1: number; y1: number }
export interface Size { w: number; h: number }
/** 畫布的放大倍數與位移（CSS 像素）；transform-origin 是左上角 */
export interface View { s: number; tx: number; ty: number }
/** 平滑中的狀態：放大倍數，以及畫面中心對準影像上的哪一點（正規化座標） */
export interface Aim { s: number; cx: number; cy: number }

export interface FrameOptions {
  maxZoom: number;
  fill: number;
  windowMs: number;
  outMs: number;
  inMs: number;
  deadZone: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const IDENTITY: View = { s: 1, tx: 0, ty: 0 };

/**
 * 人在影像上的範圍。只用看得到的點（visibility ≥ minVis），至少要 4 個點；頭頂在鼻子上面，往上補一段。
 * ball：有球的動作把球也框進來。
 */
export function bodyBox(pose: PosePoint[] | null, minVis: number, mirror: boolean, ball?: { x: number; y: number; r: number } | null): NBox | null {
  if (!pose) return null;
  const pts = pose.filter((q) => q && q.visibility >= minVis && Number.isFinite(q.x) && Number.isFinite(q.y));
  if (pts.length < 4) return null;
  let x0 = Math.min(...pts.map((q) => q.x)), x1 = Math.max(...pts.map((q) => q.x));
  let y0 = Math.min(...pts.map((q) => q.y)), y1 = Math.max(...pts.map((q) => q.y));
  // 頭頂：鼻子到肩膀連線的高度約是鼻子到頭頂的 1.4 倍；看不到肩膀時補範圍高的 6%
  const nose = pose[LANDMARK_INDEX.nose], ls = pose[LANDMARK_INDEX.left_shoulder], rs = pose[LANDMARK_INDEX.right_shoulder];
  const sh = [ls, rs].filter((q) => q && q.visibility >= minVis);
  const head = nose && nose.visibility >= minVis && sh.length ? Math.abs(sh.reduce((a, q) => a + q.y, 0) / sh.length - nose.y) * 0.7 : (y1 - y0) * 0.06;
  y0 -= head;
  if (ball && Number.isFinite(ball.x)) { x0 = Math.min(x0, ball.x - ball.r); x1 = Math.max(x1, ball.x + ball.r); y0 = Math.min(y0, ball.y - ball.r); y1 = Math.max(y1, ball.y + ball.r); }
  const b = { x0: clamp(x0, 0, 1), y0: clamp(y0, 0, 1), x1: clamp(x1, 0, 1), y1: clamp(y1, 0, 1) };
  if (mirror) [b.x0, b.x1] = [1 - b.x1, 1 - b.x0];
  return b.x1 > b.x0 && b.y1 > b.y0 ? b : null;
}

/** 影像用 object-fit: contain 放進影像區之後的位置（CSS 像素） */
function fitted(stage: Size, video: Size) {
  const k = Math.min(stage.w / video.w, stage.h / video.h);
  const dw = video.w * k, dh = video.h * k;
  return { dw, dh, ox: (stage.w - dw) / 2, oy: (stage.h - dh) / 2 };
}

/** 想要的放大倍數與中心：範圍佔「影像區扣掉上方字幕」的 fill，不超過 maxZoom，不小於 1 */
export function aimFor(stage: Size, video: Size, box: NBox | null, topInset: number, o: Pick<FrameOptions, 'maxZoom' | 'fill'>): Aim {
  if (!box || stage.w <= 0 || stage.h <= 0 || video.w <= 0 || video.h <= 0) return { s: 1, cx: 0.5, cy: 0.5 };
  const { dw, dh } = fitted(stage, video);
  const bw = Math.max(1, (box.x1 - box.x0) * dw), bh = Math.max(1, (box.y1 - box.y0) * dh);
  const availH = Math.max(1, stage.h - topInset);
  const s = clamp(Math.min((o.fill * availH) / bh, (o.fill * stage.w) / bw), 1, o.maxZoom);
  return { s, cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2 };
}

/** 把「放大 s 倍、中心對準 (cx, cy)」換成畫布的位移，並且不讓影像邊緣露出空白 */
export function viewOf(stage: Size, video: Size, a: Aim, topInset: number): View {
  if (a.s <= 1.0001 || stage.w <= 0 || video.w <= 0) return IDENTITY;
  const { dw, dh, ox, oy } = fitted(stage, video);
  const s = a.s;
  const fix = (t: number, len: number, off: number, room: number) => {
    // 影像（放大後）比影像區小：置中；比較大：兩邊都不能露出空白
    if (len * s <= room) return (room - len * s) / 2 - off * s;
    const lo = off * s + t, hi = (off + len) * s + t;
    if (lo > 0) return t - lo;
    if (hi < room) return t + room - hi;
    return t;
  };
  const tx = fix(stage.w / 2 - (ox + a.cx * dw) * s, dw, ox, stage.w);
  const ty = fix(topInset + (stage.h - topInset) / 2 - (oy + a.cy * dh) * s, dh, oy, stage.h);
  return { s, tx, ty };
}

/** 一段時間內的範圍聯集，平滑地跟上 */
export class AutoFrame {
  private hist: { t: number; b: NBox }[] = [];
  private cur: Aim = { s: 1, cx: 0.5, cy: 0.5 };
  private goal: Aim = { s: 1, cx: 0.5, cy: 0.5 };
  private lastT: number | null = null;
  constructor(private o: FrameOptions) {}

  /** 現在的放大倍數（給畫骨架、度數小卡換算螢幕上的大小） */
  get zoom(): number { return this.cur.s; }

  reset(): void { this.hist = []; this.cur = { s: 1, cx: 0.5, cy: 0.5 }; this.goal = { ...this.cur }; this.lastT = null; }

  /** 動作範圍：最近 windowMs 內所有範圍的聯集 */
  range(t: number): NBox | null {
    while (this.hist.length && t - this.hist[0].t > this.o.windowMs) this.hist.shift();
    if (!this.hist.length) return null;
    return this.hist.reduce((u, { b }) => ({ x0: Math.min(u.x0, b.x0), y0: Math.min(u.y0, b.y0), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) }), { ...this.hist[0].b });
  }

  /**
   * 每一幀呼叫一次。active = false（對位、比較、看片段、延遲畫面時）：慢慢回到整個畫面。
   * 回傳畫布要套的放大與位移。
   */
  update(t: number, box: NBox | null, active: boolean, stage: Size, video: Size, topInset: number): View {
    const dt = this.lastT === null ? 0 : Math.min(250, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (box) this.hist.push({ t, b: box });
    const want = active ? aimFor(stage, video, this.range(t), topInset, this.o) : { s: 1, cx: 0.5, cy: 0.5 };
    const g = this.goal, dz = this.o.deadZone;
    // 拉遠一律馬上換目標（人可能要被切掉了）；拉近、平移差不多時不動，畫面才不會一直微微晃
    if (want.s < g.s - 1e-6 || Math.abs(want.s - g.s) / g.s > dz || Math.abs(want.cx - g.cx) * g.s > dz || Math.abs(want.cy - g.cy) * g.s > dz) this.goal = want;
    const out = this.goal.s < this.cur.s;
    const k = dt <= 0 ? 0 : 1 - Math.exp(-dt / (out ? this.o.outMs : this.o.inMs));
    this.cur = {
      s: this.cur.s + (this.goal.s - this.cur.s) * k,
      cx: this.cur.cx + (this.goal.cx - this.cur.cx) * k,
      cy: this.cur.cy + (this.goal.cy - this.cur.cy) * k,
    };
    if (Math.abs(this.cur.s - 1) < 0.002 && this.goal.s === 1) this.cur = { s: 1, cx: this.goal.cx, cy: this.goal.cy };
    return viewOf(stage, video, this.cur, topInset);
  }
}
