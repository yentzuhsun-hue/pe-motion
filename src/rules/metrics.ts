// 負責：依動作定義的 metrics，把一幀關鍵點換算成 {metric 名稱: 數值} 與每個 metric 的可信度。
// 不負責：門檻判斷與「要不要講」（engine.ts 依可信度決定跳過）。
//
// 兩道關卡：
// 1. visibility 低於 minVis（設定頁「關鍵點門檻」）的點直接當缺值，相依的 metric 變成 undefined。
//    計數用的 metric 只受這一關影響，所以遮住一隻腳時，另一隻腳仍能繼續計數。
// 2. 每個 metric 另外帶一個可信度 = 它用到的所有關鍵點 visibility 的最小值。
//    engine 拿它和各 check 的 minConfidence 比，不夠就讓那項檢查安靜跳過。

import { CONFIG } from '../config';
import * as K from '../kinematics';
import type { Vec3 } from '../kinematics';
import { LANDMARK_INDEX, type LandmarkName } from '../pose/landmarks';
import type { ActionDef, MetricDef } from './schema';
import { StandRef, type Legs } from './standRef';

export interface PoseFrame {
  /** 世界座標（公尺）。偵測不到時為 null */
  world: Vec3[] | null;
  /** 每點 visibility 0–1 */
  visibility: number[];
  /** 慣用手，決定 dom_ / off_ 指哪一側；省略 = 右手 */
  hand?: 'right' | 'left';
  /** 正規化畫面座標（0–1）；vertical 這類以身高為單位的量需要它 */
  image?: Vec3[] | null;
  /** 身高像素比校正結果與目前影片解析度；沒校正時 vertical 回傳 undefined */
  scale?: { pxPerHeight: number; videoW: number; videoH: number } | null;
  /** 影片寬 ÷ 高（畫面距離換算用；省略 = 16/9） */
  aspect?: number;
  /**
   * 鏡頭本身在動（capture/cameraMotion.ts）。這時「畫面上的絕對位置」（elev、xpos）會把鏡頭移動當成人的移動，
   * 一律不算；同一幀裡兩點的相對距離（vertical、imgDist）與角度不受影響，照常計算。
   */
  cameraMoving?: boolean;
  /** 球的位置（正規化畫面座標，r = 半徑）；沒偵測到為 null */
  ball?: { x: number; y: number; r: number } | null;
  /** 多人時：角色 → 那個人的姿勢。點名稱寫成「角色:點」 */
  people?: Record<string, { world: Vec3[]; image: Vec3[] | null; visibility: number[] }>;
}

export interface MetricSample {
  values: Record<string, number | undefined>;
  /** 每個算得出來的 metric 的可信度（0–1）；算不出來的不會有這個 key */
  conf: Record<string, number>;
}

type Side = 'left' | 'right';
interface Resolved { p: Vec3; vis: number }

const vis = (frame: PoseFrame, name: string): number => frame.visibility[LANDMARK_INDEX[name as LandmarkName]] ?? 0;

/** 解析一個點（含虛擬點）並帶回可信度。side 指定時，best_ 點一律取該側；space 決定用世界座標或畫面座標 */
function resolve(frame: PoseFrame, name: string, minVis: number, side?: Side, space: 'world' | 'image' = 'world'): Resolved | undefined {
  const ci = name.indexOf(':');
  if (ci > 0) {
    const sub = personFrame(frame, name.slice(0, ci));
    return sub ? resolve(sub, name.slice(ci + 1), minVis, side, space) : undefined;
  }
  const pts = space === 'world' ? frame.world : frame.image;
  if (!pts) return undefined;
  if (name.startsWith('mid_')) {
    const base = name.slice(4);
    const l = resolve(frame, `left_${base}`, minVis, undefined, space);
    const r = resolve(frame, `right_${base}`, minVis, undefined, space);
    if (!l || !r) return undefined;
    return { p: { x: (l.p.x + r.p.x) / 2, y: (l.p.y + r.p.y) / 2, z: (l.p.z + r.p.z) / 2 }, vis: Math.min(l.vis, r.vis) };
  }
  if (name.startsWith('dom_') || name.startsWith('off_')) {
    const dom = frame.hand ?? 'right';
    const off = dom === 'right' ? 'left' : 'right';
    return resolve(frame, `${name.startsWith('dom_') ? dom : off}_${name.slice(4)}`, minVis, undefined, space);
  }
  if (name.startsWith('best_')) {
    // 側面站位時遠側常被遮住：取看得比較清楚的那一側
    const base = name.slice(5);
    const s = side ?? (vis(frame, `left_${base}`) >= vis(frame, `right_${base}`) ? 'left' : 'right');
    return resolve(frame, `${s}_${base}`, minVis, undefined, space);
  }
  const i = LANDMARK_INDEX[name as LandmarkName];
  if (i === undefined) return undefined;
  const v = frame.visibility[i] ?? 0;
  if (v < minVis) return undefined;
  return { p: pts[i], vis: v };
}

/**
 * 一個 metric 裡有多個 best_ 點時（例如 angle(best_hip, best_knee, best_ankle)），
 * 必須取同一側，否則可能拿左髖、右膝、左踝算出一個不存在的角度。
 * 以這幾點在左右兩側的 visibility 總和決定。
 */
function bestSide(frame: PoseFrame, points: string[]): Side | undefined {
  const bases = points.filter((p) => p.startsWith('best_')).map((p) => p.slice(5));
  if (bases.length < 2) return undefined;
  const sum = (s: Side) => bases.reduce((acc, b) => acc + vis(frame, `${s}_${b}`), 0);
  return sum('left') >= sum('right') ? 'left' : 'right';
}

/** 「角色:」前綴 → 那個人的 PoseFrame */
function personFrame(frame: PoseFrame, role: string): PoseFrame | undefined {
  const p = frame.people?.[role];
  return p ? { world: p.world, image: p.image, visibility: p.visibility, hand: frame.hand, scale: frame.scale, aspect: frame.aspect, cameraMoving: frame.cameraMoving } : undefined;
}

/** 某人軀幹（肩中點到髖中點）在畫面上的長度，x 依畫面比例換算 */
function torsoImg(frame: PoseFrame, minVis: number): number | undefined {
  const a = frame.aspect ?? 16 / 9;
  const s = resolve(frame, 'mid_shoulder', minVis, undefined, 'image'), h = resolve(frame, 'mid_hip', minVis, undefined, 'image');
  if (!s || !h) return undefined;
  return Math.hypot((s.p.x - h.p.x) * a, s.p.y - h.p.y);
}

/**
 * 一個 metric 的幾個點在「畫面座標」的位置（best_ 點取同一側，規則和引擎計算時一樣）；
 * 任何一點看不清楚就回傳 undefined。給骨架上畫角度扇形用。
 */
export function resolveImagePoints(frame: PoseFrame, names: string[], minVis: number): Vec3[] | undefined {
  const side = bestSide(frame, names);
  const out: Vec3[] = [];
  for (const n of names) { const r = resolve(frame, n, minVis, side, 'image'); if (!r) return undefined; out.push(r.p); }
  return out;
}

export function resolvePoint(frame: PoseFrame, name: string, minVis: number): Vec3 | undefined {
  return resolve(frame, name, minVis)?.p;
}

interface Prev { dtMs: number; values: Record<string, number | undefined>; points: Map<string, Vec3> }

/** median metric 的歷史值（跨幀保存；掉幀時清空） */
type History = Map<string, { t: number; v: number }[]>;

function evaluate(
  defs: Record<string, MetricDef>,
  frame: PoseFrame,
  minVis: number,
  prev: Prev | null,
  curPoints: Map<string, Vec3>,
  hist: History = new Map(),
  t = 0,
  stand: Map<string, StandRef> = new Map(),
): MetricSample {
  const values: Record<string, number | undefined> = {};
  const conf: Record<string, number> = {};
  const visiting = new Set<string>();

  const pts = (names: string[]): Resolved[] | undefined => {
    const side = bestSide(frame, names);
    const out: Resolved[] = [];
    for (const n of names) { const r = resolve(frame, n, minVis, side); if (!r) return undefined; out.push(r); }
    return out;
  };
  const minVisOf = (rs: Resolved[]) => Math.min(...rs.map((r) => r.vis));

  const calc = (name: string): number | undefined => {
    if (name in values) return values[name];
    const d = defs[name];
    if (!d || visiting.has(name)) return undefined; // 循環參照防呆
    visiting.add(name);
    let v: number | undefined;
    let c: number | undefined;
    const geo = (names: string[], f: (p: Vec3[]) => number | undefined) => {
      const rs = pts(names);
      if (!rs) return;
      v = f(rs.map((r) => r.p));
      c = minVisOf(rs);
    };
    const agg = (refs: string[], f: (xs: (number | undefined)[]) => number | undefined, all = false) => {
      const xs = refs.map(calc);
      if (all && xs.includes(undefined)) return;
      v = f(xs);
      const cs = refs.filter((r, i) => xs[i] !== undefined).map((r) => conf[r]);
      c = cs.length ? Math.min(...cs) : undefined;
    };
    switch (d.fn) {
      case 'angle': geo(d.points, ([a, b, e]) => K.angle(a, b, e)); break;
      case 'incline': geo(d.points, ([a, b]) => K.inclineFromVertical(a, b)); break;
      case 'ratio': geo(d.points, ([a, b, e, f]) => K.distanceRatio(a, b, e, f)); break;
      case 'lineOffset': geo(d.points, ([a, b, e]) => K.lineOffset(a, b, e)); break;
      case 'height': geo(d.points, ([a, b]) => K.heightAbove(a, b)); break;
      case 'kneeLine': geo(d.points, ([hl, hr, kl, kr, al, ar]) => K.kneeLine(hl, hr, kl, kr, al, ar)); break;
      case 'lateral': geo(d.points, ([a, b, e, f]) => K.lateralOffset(a, b, e, f)); break;
      case 'distance': geo(d.points, ([a, b]) => K.distance(a, b)); break;
      case 'ballAbove': {
        const b = frame.ball, sc = frame.scale;
        const p0 = resolve(frame, d.point, minVis, undefined, 'image');
        // 球碰到畫面上下緣：位置不可信（可能已經飛出畫面），不給值
        const ry = b ? b.r * (sc ? sc.videoW / sc.videoH : 1) : 0; // r 是畫面寬的比例，換成畫面高
        if (!b || !sc || !p0 || b.y - ry < 0.01 || b.y + ry > 0.99) break;
        v = ((p0.p.y - b.y) * sc.videoH) / sc.pxPerHeight;
        c = p0.vis;
        break;
      }
      case 'vis': {
        const ci = d.point.indexOf(':');
        const f = ci > 0 ? personFrame(frame, d.point.slice(0, ci)) : frame;
        const pn = ci > 0 ? d.point.slice(ci + 1) : d.point;
        const i = LANDMARK_INDEX[pn as LandmarkName];
        if (f?.world && i !== undefined) { v = f.visibility[i] ?? 0; c = 1; }
        break;
      }
      case 'imgDist': {
        const a = resolve(frame, d.points[0], minVis, undefined, 'image'), b = resolve(frame, d.points[1], minVis, undefined, 'image');
        const ci = d.points[0].indexOf(':');
        const pf = ci > 0 ? personFrame(frame, d.points[0].slice(0, ci)) : frame;
        const torso = pf ? torsoImg(pf, minVis) : undefined;
        if (!a || !b || !torso) break;
        const asp = frame.aspect ?? 16 / 9;
        v = Math.hypot((a.p.x - b.p.x) * asp, a.p.y - b.p.y) / torso;
        c = Math.min(a.vis, b.vis);
        break;
      }
      case 'sizeRate': {
        const pf = d.role ? personFrame(frame, d.role) : frame;
        const torso = pf ? torsoImg(pf, minVis) : undefined;
        if (torso) curPoints.set(`${name}#size`, { x: torso, y: 0, z: 0 });
        const before = prev?.points.get(`${name}#size`)?.x;
        if (torso && before && prev) { v = (-(Math.log(torso) - Math.log(before)) * 1000) / prev.dtMs; c = 1; }
        break;
      }
      case 'stanceHeight': {
        // 站著的那隻腳（比較低的腳踝）離同側髖部多高 ÷ 那條腿的長度
        let best: { y: number; v: number; c: number } | undefined;
        for (const s of ['left', 'right'] as const) {
          const h = resolve(frame, `${s}_hip`, minVis), k = resolve(frame, `${s}_knee`, minVis), a = resolve(frame, `${s}_ankle`, minVis);
          if (!h || !k || !a) continue;
          const len = K.distance(h.p, k.p) + K.distance(k.p, a.p);
          if (len > 0 && (!best || a.p.y > best.y)) best = { y: a.p.y, v: K.heightAbove(h.p, a.p) / len, c: Math.min(h.vis, k.vis, a.vis) };
        }
        if (best) { v = best.v; c = best.c; }
        break;
      }
      case 'kneeByHeight': {
        const base = calc(d.of);
        const leg = (s: Side) => {
          const h = resolve(frame, `${s}_hip`, minVis, undefined, 'image'), a = resolve(frame, `${s}_ankle`, minVis, undefined, 'image');
          return h && a ? { h: d.leg ? Math.hypot((a.p.x - h.p.x) * (frame.aspect ?? 16 / 9), a.p.y - h.p.y) : a.p.y - h.p.y, y: a.p.y, vis: Math.min(h.vis, a.vis) } : null;
        };
        const legs: Legs = [leg('left'), leg('right')];
        if (d.leg) {
          // 有沒有換位置看踩在地上的那隻腳（比較低的腳踝）：後腳的腳跟會抬起來
          const floor = Math.max(legs[0]?.y ?? -Infinity, legs[1]?.y ?? -Infinity), k = d.leg === 'left' ? 0 : 1;
          const hl = resolve(frame, 'left_hip', minVis, undefined, 'image'), hr = resolve(frame, 'right_hip', minVis, undefined, 'image'), torso = torsoImg(frame, minVis);
          const front = !!hl && !!hr && !!torso && Math.abs(hl.p.x - hr.p.x) * (frame.aspect ?? 16 / 9) > CONFIG.standing.sideMax * torso;
          legs[1 - k] = null;
          if (front) legs[k] = null; // 不是側面拍：不換算
          else if (legs[k]) legs[k]!.y = floor;
        }
        let ref = stand.get(name);
        if (!ref) stand.set(name, (ref = new StandRef()));
        if (frame.cameraMoving) ref.moved(); else v = ref.push(t, legs, base);
        c = v === undefined ? undefined : Math.max(legs[0]?.vis ?? 0, legs[1]?.vis ?? 0);
        if (d.fallback && v === undefined) { v = ref.fallback(base, d.fallback === 'count'); c = v === undefined ? undefined : conf[d.of]; }
        break;
      }
      case 'imgSpread': {
        const [a, b, e, f] = d.points.map((p) => resolve(frame, p, minVis, undefined, 'image')), torso = torsoImg(frame, minVis), asp = frame.aspect ?? 16 / 9;
        if (!a || !b || !e || !f || !torso) break;
        const w = (e.p.x - f.p.x) * asp;
        if (Math.abs(w) < CONFIG.standing.minSpread * torso) break;
        v = ((a.p.x - b.p.x) * asp) / w;
        c = Math.min(a.vis, b.vis, e.vis, f.vis);
        break;
      }
      case 'imgX': {
        const r = resolve(frame, d.point, minVis, undefined, 'image');
        if (r && !frame.cameraMoving) { v = r.p.x * (frame.aspect ?? 16 / 9); c = r.vis; }
        break;
      }
      case 'torsoLen': v = torsoImg(frame, minVis); c = v === undefined ? undefined : 1; break;
      case 'yaw': geo(d.points, ([a, b]) => K.yawOf(a, b)); break;
      case 'frontYaw': geo(d.points, ([a, b]) => K.frontYaw(a, b)); break;
      case 'twist': geo(d.points, ([a, b, e, f]) => K.twistOf(a, b, e, f)); break;
      case 'abs': { const x = calc(d.of); v = x === undefined ? undefined : Math.abs(x); c = v === undefined ? undefined : conf[d.of]; break; }
      case 'detrend': {
        // 基準 = 最近 ms 毫秒（含這一幀）的中位數；看不到的幀不放進去。人離開畫面（reset）或時間倒退後從頭累積，
        // 所以剛開始幾幀的基準就是當下的姿勢（差值接近 0，不會一開始就算成轉了一下）。
        // 偶爾掉幀（顯示卡忙）不清空：基準是好幾秒的中位數，掉幾幀不影響
        const cur = calc(d.of);
        let h = hist.get(name) ?? [];
        if (h.length && t <= h[h.length - 1].t) h = [];
        if (cur !== undefined) h.push({ t, v: cur });
        while (h.length && t - h[0].t > d.ms) h.shift();
        hist.set(name, h);
        if (cur === undefined || !h.length) break;
        const sorted = h.map((x) => x.v).sort((x, y) => x - y);
        let diff = cur - sorted[sorted.length >> 1];
        if (d.angle) diff = K.wrapHalfTurn(diff);
        v = d.abs ? Math.abs(diff) : diff;
        c = conf[d.of];
        break;
      }
      case 'forward': {
        const rs = pts([...d.points, 'nose', 'mid_ear']);
        if (!rs) break;
        v = K.forwardOf(rs[0].p, rs[1].p, rs[2].p, rs[3].p);
        c = minVisOf(rs);
        break;
      }
      case 'angSpeed': {
        const rs = pts(d.points);
        if (rs) { curPoints.set(`${name}#0`, rs[0].p); curPoints.set(`${name}#1`, rs[1].p); }
        const a0 = prev?.points.get(`${name}#0`), b0 = prev?.points.get(`${name}#1`);
        v = rs && a0 && b0 && prev ? K.segmentAngularSpeed(a0, b0, rs[0].p, rs[1].p, prev.dtMs) : undefined;
        c = v === undefined ? undefined : minVisOf(rs!);
        break;
      }
      case 'elev':
      case 'xpos': {
        // 畫面座標 ÷ 身高像素比 = 以身高為單位。elev 往上為正（y 朝下所以取負）
        const sc = frame.scale;
        const r = resolve(frame, d.point, minVis, undefined, 'image');
        if (!sc || !r || frame.cameraMoving) break;
        v = d.fn === 'elev' ? (-r.p.y * sc.videoH) / sc.pxPerHeight : (r.p.x * sc.videoW) / sc.pxPerHeight;
        c = r.vis;
        break;
      }
      case 'vertical': {
        // 畫面座標的垂直距離（像素）÷ 身高像素比 = 以身高為單位。y 朝下，所以是 b.y − a.y
        const sc = frame.scale;
        const side = bestSide(frame, d.points);
        const a = resolve(frame, d.points[0], minVis, side, 'image');
        const b = resolve(frame, d.points[1], minVis, side, 'image');
        if (!sc || !a || !b) break;
        v = ((b.p.y - a.p.y) * sc.videoH) / sc.pxPerHeight;
        c = Math.min(a.vis, b.vis);
        break;
      }
      case 'absDiff': {
        const [x, y] = d.of.map(calc);
        v = K.absDiff(x, y);
        c = v === undefined ? undefined : Math.min(conf[d.of[0]], conf[d.of[1]]);
        break;
      }
      case 'coalesce': for (const n of d.of) { const x = calc(n); if (x !== undefined) { v = x; c = conf[n]; break; } } break;
      case 'min': agg(d.of, K.minOf, d.all); break;
      case 'max': agg(d.of, K.maxOf, d.all); break;
      case 'avg': agg(d.of, K.avgOf, d.all); break;
      case 'mix': {
        const xs = d.of.map(calc);
        if (xs.length !== d.weights.length || xs.some((x) => x === undefined)) break;
        v = xs.reduce<number>((s, x, k) => s + x! * d.weights[k], 0);
        c = Math.min(...d.of.map((n) => conf[n]));
        break;
      }
      case 'median': {
        // 往回看最近 win 毫秒（含這一幀）取中位數，各種幀率的濾波效果才一樣；
        // 幀率很低時至少看 3 個樣本。看不到的幀不放進去，有效樣本不到一半就不給值
        const win = d.ms ?? Math.round(((d.frames ?? 5) - 1) * 33.4);
        const cur = calc(d.of);
        const h = prev ? (hist.get(name) ?? []) : [];
        h.push({ t, v: cur ?? NaN });
        while (h.length > 3 && t - h[0].t > win + 5) h.shift();
        hist.set(name, h);
        const ok = h.map((x) => x.v).filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
        const need = win >= 100 && h.length > 3 ? 3 : 2;
        if (cur !== undefined && ok.length >= need && ok.length * 2 > h.length) { v = ok[ok.length >> 1]; c = conf[d.of]; }
        break;
      }
      case 'rate': {
        const cur = calc(d.of);
        v = prev ? K.angularVelocity(prev.values[d.of], cur, prev.dtMs) : undefined;
        c = v === undefined ? undefined : conf[d.of];
        break;
      }
      case 'speed': {
        const r = resolve(frame, d.point, minVis);
        if (r) curPoints.set(name, r.p);
        const before = prev?.points.get(name);
        const vel = r && before && prev ? K.velocity(before, r.p, prev.dtMs) : undefined;
        v = vel ? K.speedAlong(vel, d.axis ?? 'any') : undefined;
        c = v === undefined ? undefined : r!.vis;
        break;
      }
    }
    visiting.delete(name);
    if (v !== undefined && !Number.isFinite(v)) v = undefined;
    values[name] = v;
    if (v !== undefined && c !== undefined) conf[name] = c;
    return v;
  };

  for (const name of Object.keys(defs)) calc(name);
  return { values, conf };
}

/** 單幀計算（不含 rate / speed，那兩種需要前一幀，見 MetricComputer） */
export function computeMetricSample(defs: Record<string, MetricDef>, frame: PoseFrame, minVis: number): MetricSample {
  return evaluate(defs, frame, minVis, null, new Map());
}


/** 這個動作有沒有用到「畫面上的位置」：鏡頭一動就會誤把鏡頭的移動當成人的移動，要開鏡頭移動偵測 */
export const usesImagePosition = (a: Pick<ActionDef, 'metrics' | 'needs'>): boolean => !!a.needs?.calibration || Object.values(a.metrics).some((m) => m.fn === 'elev' || m.fn === 'xpos' || m.fn === 'imgX' || m.fn === 'kneeByHeight');
export function computeMetrics(defs: Record<string, MetricDef>, frame: PoseFrame, minVis: number): Record<string, number | undefined> {
  return computeMetricSample(defs, frame, minVis).values;
}

/**
 * 逐幀計算，記住前一幀，讓 rate（角速度）與 speed（速度）算得出來。
 * 兩幀相隔超過 CONFIG.rules.maxRateGapMs（掉幀、人離開畫面）就不算變化率，避免一次算出很大的假速度。
 */
export class MetricComputer {
  /** 最近 maxRateGapMs 內的每一幀，算變化率時挑約 rateWindowMs 以前的那一幀 */
  private past: { t: number; values: Record<string, number | undefined>; points: Map<string, Vec3> }[] = [];
  private hist: History = new Map();
  private stand = new Map<string, StandRef>();

  constructor(private defs: Record<string, MetricDef>) {}

  reset(): void { this.past = []; this.hist.clear(); this.stand.clear(); }

  compute(frame: PoseFrame, minVis: number, t: number): MetricSample {
    const R = CONFIG.rules;
    const last = this.past[this.past.length - 1];
    if (last && (t <= last.t || t - last.t > R.maxRateGapMs)) this.past = [];
    while (this.past.length && t - this.past[0].t > R.maxRateGapMs) this.past.shift();
    // 約 rateWindowMs 以前的那一幀（容許 4 毫秒誤差）；幀率低時就是上一幀
    let ref = this.past[0];
    for (const p of this.past) if (t - p.t >= R.rateWindowMs - 4) ref = p;
    const prev = ref ? { dtMs: t - ref.t, values: ref.values, points: ref.points } : null;
    const cur = new Map<string, Vec3>();
    const s = evaluate(this.defs, frame, minVis, prev, cur, this.hist, t, this.stand);
    this.past.push({ t, values: s.values, points: cur });
    return s;
  }
}

/** 回傳缺少（看不到）的必要關鍵點 */
export function missingPoints(required: string[], frame: PoseFrame, minVis: number): string[] {
  return required.filter((n) => !resolvePoint(frame, n, minVis));
}
