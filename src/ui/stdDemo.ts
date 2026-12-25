// 負責：標準示範動畫——把「怎麼做」的關鍵姿勢照時間接起來，算出每一幀的火柴人（不用請人先錄）。
// 不負責：每個動作有哪些姿勢、各在第幾毫秒（ui/demoMoves.ts）、畫圖（ui/figure.ts、ui/figurePaint.ts）、播放介面。
//
// 每個示範都用系統自己的判定規則跑過（stdDemo.test.ts）：要被辨識成這個動作，而且「已達成」、沒有一項沒做到，才會放進來。
// 這證明「示範符合系統的要求」，不證明它是專家認證的標準動作；它是電腦畫的動畫，不是真人。
//
// 怎麼接：每一段身體的方向是一個單位向量，各分量用單調三次曲線（PCHIP）內插再正規化——
//   經過中間的姿勢時不會停頓，到最低點、最高點會自然慢下來，也不會超過關鍵姿勢的角度。
// 腳踩地時不滑動：著地的那隻腳固定在原地，身體跟著移動；兩腳（或手）都要固定時，用兩段骨頭的反向運動學算膝蓋、手肘。
// 跳起來時照自由落體：高度 = g/2 ×（離起跳的時間）×（離落地的時間）。

import type { Vec3 } from '../kinematics';
import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_NAMES, type LandmarkName } from '../pose/landmarks';
import type { PoseFrame } from '../rules/metrics';
import { buildFigure, dirOf, gripAt, HANG_L, HANG_R, LEN, palmOf, racketOf, RELAXED, STAND_L, STAND_R, vecOf, VIEW_YAW, type Arm, type BallKind, type Dir, type Figure, type Leg, type Marks, type PoseSpec, type Turn, type View } from './figure';

export type Pose = Partial<Omit<PoseSpec, 'view' | 'yaw' | 'dx' | 'air'>>;
export interface MoveKey {
  /** 第幾毫秒 */
  at: number;
  pose: Pose;
  /** 這一刻叫什麼（預備、最低點、出手…），播放時顯示在畫面下面 */
  name?: string;
}
type Fixed = 'left_foot' | 'right_foot' | 'hands';
export interface Body {
  keys: MoveKey[];
  /** 這段時間腳（手）固定在地上不滑動 */
  lock?: { from: number; to: number; parts: Fixed[] }[];
  /** 這段時間哪隻腳踩著（助跑）。沒寫就看哪隻腳比較低：步子快的時候會認錯，人會往後滑 */
  plant?: { from: number; to: number; foot: 'left' | 'right' }[];
  /** 跳起來：起跳、落地的時間；vx = 在空中往前移動的速度（公尺／秒） */
  jump?: { from: number; to: number; vx?: number }[];
  /** 鏡頭跟著跑：人留在畫面中間，地面往後退（公尺／秒） */
  follow?: number;
}
export type P3 = { x: number; y: number; z: number };
export interface Move extends Body {
  /** 手臂正在外旋、內旋的時間：畫旋轉箭頭和字 */
  turns?: { from: number; to: number; turn: Turn }[];
  /** 揮得很快、看不清楚的那一段：開「慢動作」時再放慢 */
  slow?: [number, number];
  /** 從哪邊看（預設角度） */
  view: View;
  /** 手機要放的那個角度（和 view 不同時才寫）：給系統判定、和學生的片段比較時用 */
  cam?: View;
  /** 關鍵時刻（對齊用） */
  keyAt: number;
  marks?: Marks;
  /** 畫面要放得下的球：從第幾毫秒到第幾毫秒（其他時間球可以飛出畫面，人才不會被縮得很小）。省略 = 整段 */
  ballIn?: [number, number];
  /** 球的半徑（公尺）；省略 = 照球的種類（figure.ts 的 BALL_R） */
  ballR?: number;
  /** 哪一種球（照動作決定，demoMoves.ts 最後面填） */
  ballKind?: BallKind;
  /** 球的位置：at(t) = 那一刻的人，mate(t) = 那一刻的隊友。沒有球就回傳 null */
  ball?: (t: number, at: (t: number) => Figure, mate: (t: number) => Figure) => P3 | null;
  /**
   * 隊友（扣球的舉球員）：讓人看懂什麼時候該動。畫得很淡，不判定、不標角度。
   * 站在第一個人 keyAt 那一刻的前方 ahead、右方 right 公尺；turn = 比第一個人往左多轉幾度
   */
  mate?: Body & { ahead: number; right: number; turn: number; /** 腳邊寫的字 */ name: string };
  /** 球網：在第一個人 keyAt 那一刻的前方 ahead 公尺、上緣 top 公尺高 */
  net?: { ahead: number; top: number };
  /** 桌球桌：靠近人的那一邊在第一個人 keyAt 那一刻的前方 ahead 公尺 */
  table?: { ahead: number };
  /** 第二個人（接力的傳棒手）：behind = 起點離第一個人多遠（公尺，負的 = 後面）；從 chaseFrom 開始追，give.at 那一刻手剛好搆得到前面那個人的手（追多近由手臂長度算出來） */
  second?: Body & { behind: number; chaseFrom: number; give: { from: number; at: number; to: number } };
  roles?: string[];
  /** 從斜後方拍時人會越跑越遠：speed = 遠離鏡頭的速度、from = 一開始離多遠（公尺）。只用在交給系統量的時候，畫面上鏡頭跟著跑 */
  recede?: { speed: number; from: number };
  /** 起跑口令的時間（各就位、預備、槍響） */
  signals?: Record<string, number>;
}
export interface DemoFrame { t: number; figs: Figure[]; ball: P3 | null; /** 羽球：球頭朝哪邊（飛的方向） */ aim?: P3; baton?: [P3, P3]; mate?: Figure }
export interface StdDemo { frames: DemoFrame[]; view: View; yaw: number; ms: number; move: Move; /** 第一個人 keyAt 那一刻髖部在哪裡：隊友、球、球網的遠近從這裡算 */ at0: P3 }

const RAD = Math.PI / 180, G = 9.8;
export const DEMO_FPS = 30;

/** 單調三次內插（Fritsch–Carlson）：ys 在 xs 的值，取 x 的值。極值的地方斜率是 0，不會超過關鍵姿勢 */
export function pchip(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (n === 1 || x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let i = 0;
  while (x > xs[i + 1]) i++;
  const h = (k: number) => xs[k + 1] - xs[k], d = (k: number) => (ys[k + 1] - ys[k]) / h(k);
  const slope = (k: number) => {
    if (k === 0 || k === n - 1) return 0; // 頭尾是停著的
    const a = d(k - 1), b = d(k);
    if (a * b <= 0) return 0;
    const w1 = 2 * h(k) + h(k - 1), w2 = h(k) + 2 * h(k - 1);
    return (w1 + w2) / (w1 / a + w2 / b);
  };
  const H = h(i), s = (x - xs[i]) / H, m0 = slope(i) * H, m1 = slope(i + 1) * H, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) * ys[i + 1] + (s3 - s2) * m1;
}

/** 腳掌沒寫方向 = 平放、腳尖稍微朝外 */
const flatToe = (side: 'l' | 'r'): Dir => [90, side === 'l' ? -8 : 8];

type V3 = [number, number, number];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit3 = (a: V3): V3 => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
/** 去掉沿著 h 的部分 */
const across = (v: V3, h: V3): V3 => { const k = dot3(v, h); return unit3([v[0] - h[0] * k, v[1] - h[1] * k, v[2] - h[2] * k]); };
/** v 跟著手從 h0 揮到 h1（只揮、不扭轉） */
function carry(v: V3, h0: V3, h1: V3): V3 {
  const w = cross3(h0, h1), k = 1 / Math.max(0.05, 1 + dot3(h0, h1)), a = cross3(w, v), b = cross3(w, a);
  return across([v[0] + a[0] + b[0] * k, v[1] + a[1] + b[1] * k, v[2] + a[2] + b[2] * k], h1);
}
/** 每一段姿勢的掌心：手怎麼揮、手腕怎麼轉要分開內插。直接內插兩個方向，中間會撞在一起，掌心一格就翻面 */
const STEP = 1000 / 120;
function palmTrack(b: Body, side: 'l' | 'r', hand: (t: number) => Dir, of: (p: Pose) => Arm): (t: number) => Dir {
  const xs = b.keys.map((k) => k.at), h = (t: number): V3 => vecOf(hand(t)), name = side === 'l' ? 'left' : 'right';
  // 基準：從第一個姿勢的掌心開始，跟著手揮、完全不扭轉。每個關鍵姿勢的掌心和基準差幾度，就是手腕（前臂）轉了幾度
  const base: V3[] = [across(vecOf(palmOf(name, of(b.keys[0].pose))), h(xs[0]))];
  for (let i = 1; xs[0] + (i - 1) * STEP < xs[xs.length - 1]; i++) base.push(carry(base[i - 1], h(xs[0] + (i - 1) * STEP), h(xs[0] + i * STEP)));
  const at = (t: number): V3 => { const i = Math.max(0, Math.min(base.length - 1, Math.floor((t - xs[0]) / STEP))); return carry(base[i], h(xs[0] + i * STEP), h(t)); };
  let last = 0;
  const turn = b.keys.map((k) => {
    const e = at(k.at), hk = h(k.at), p = across(vecOf(palmOf(name, of(k.pose))), hk), deg = Math.atan2(dot3(cross3(e, p), hk), dot3(e, p)) / RAD;
    // 走近的那一邊：兩個姿勢之間最多轉半圈
    last += ((((deg - last) % 360) + 540) % 360) - 180;
    return last;
  });
  return (t) => { const e = at(t), hk = h(t), s = cross3(hk, e), a = pchip(xs, turn, t) * RAD; return dirOf([0, 1, 2].map((i) => e[i] * Math.cos(a) + s[i] * Math.sin(a))); };
}

/** 一個人在時間 t 的姿勢。每個關鍵姿勢的方向只整理一次（一段示範有幾百幀，每幀重算會讓「怎麼做」很慢才打開） */
export function poseAt(b: Body, t: number): Pose {
  let f = tracks.get(b);
  if (!f) tracks.set(b, (f = trackOf(b)));
  return f(t);
}
const tracks = new WeakMap<Body, (t: number) => Pose>();
function trackOf(b: Body): (t: number) => Pose {
  const ks = b.keys, xs = ks.map((k) => k.at);
  const num = (f: (p: Pose) => number | undefined) => { const ys = ks.map((k) => f(k.pose) ?? 0); return (t: number) => pchip(xs, ys, t); };
  const dir = (f: (p: Pose) => Dir) => { const vs = ks.map((k) => vecOf(f(k.pose))), ys = [0, 1, 2].map((c) => vs.map((v) => v[c])); return (t: number) => dirOf(ys.map((y) => pchip(xs, y, t))); };
  const arm = (side: 'l' | 'r'): ((t: number) => Arm) => {
    const of = (p: Pose) => (side === 'l' ? p.lArm ?? HANG_L : p.rArm ?? HANG_R);
    const upper = dir((p) => of(p)[0]), fore = dir((p) => of(p)[1]), hand = dir((p) => of(p)[2] ?? of(p)[1]), palm = palmTrack(b, side, hand, of), grip = num((p) => of(p)[4] ?? RELAXED);
    return (t) => [upper(t), fore(t), hand(t), palm(t), grip(t)];
  };
  const leg = (side: 'l' | 'r'): ((t: number) => Leg) => {
    const of = (p: Pose) => (side === 'l' ? p.lLeg ?? STAND_L : p.rLeg ?? STAND_R);
    const thigh = dir((p) => of(p)[0]), shank = dir((p) => of(p)[1]), foot = ks.every((k) => !of(k.pose)[2]) ? null : dir((p) => of(p)[2] ?? flatToe(side));
    return (t) => (foot ? [thigh(t), shank(t), foot(t)] : [thigh(t), shank(t)]);
  };
  // 上身：離垂直幾度、傾向哪邊。用「往上的方向」內插，站直時方位不重要
  const up = dir((p) => { const [lean, az] = p.trunk ?? [0, 0]; return [180 - lean, az]; });
  const hips = num((p) => p.hips), chest = num((p) => p.chest), spine = num((p) => p.spine), look = num((p) => p.look), turnHead = num((p) => p.turnHead), lArm = arm('l'), rArm = arm('r'), lLeg = leg('l'), rLeg = leg('r');
  return (t) => { const u = up(t); return { trunk: [180 - u[0], u[1]], hips: hips(t), chest: chest(t), spine: spine(t), look: look(t), turnHead: turnHead(t), lArm: lArm(t), rArm: rArm(t), lLeg: lLeg(t), rLeg: rLeg(t) }; };
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** 兩段骨頭（長 l1、l2）從 a 到 c：中間關節放在 hint 那一側。太遠搆不到時盡量伸直 */
function bend(a: Vec3, c: Vec3, hint: Vec3, l1: number, l2: number): { joint: Vec3; end: Vec3 } {
  const v = sub(c, a), d0 = len(v) || 1e-6, d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(l1 + l2 - 1e-3, d0)), u = { x: v.x / d0, y: v.y / d0, z: v.z / d0 };
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const w = sub(hint, a), side = add(w, u, -dot(w, u)), n = len(side) || 1;
  return { joint: add(add(a, u, x), side, h / n), end: add(a, u, d) };
}

const FOOT = (s: 'left' | 'right') => [`${s}_ankle`, `${s}_heel`, `${s}_foot_index`] as LandmarkName[];
const HAND = (s: 'left' | 'right') => [`${s}_wrist`, `${s}_index`, `${s}_pinky`, `${s}_thumb`] as LandmarkName[];

function moveAll(f: Figure, dx: number, dy: number, dz: number): Figure {
  const o = { ...f } as Figure;
  for (const n of LANDMARK_NAMES) o[n] = { x: f[n].x + dx, y: f[n].y + dy, z: f[n].z + dz };
  o.head = { x: f.head.x + dx, y: f.head.y + dy, z: f.head.z + dz };
  return o;
}
/** 把腳（手）放回固定的位置，膝蓋（手肘）重算 */
function pin(f: Figure, part: 'left_foot' | 'right_foot' | 'left_hand' | 'right_hand', at: Vec3): void {
  const s = part.startsWith('left') ? 'left' : 'right', foot = part.endsWith('foot');
  const anchor = f[`${s}_${foot ? 'foot_index' : 'wrist'}` as LandmarkName], by = sub(at, anchor);
  if (len(by) < 1e-6) return;
  const root = f[`${s}_${foot ? 'hip' : 'shoulder'}` as LandmarkName], midN = `${s}_${foot ? 'knee' : 'elbow'}` as LandmarkName, endN = `${s}_${foot ? 'ankle' : 'wrist'}` as LandmarkName;
  const want = add(f[endN], by), solve = (hint: Vec3) => bend(root, want, hint, foot ? LEN.thigh : LEN.upper, foot ? LEN.shank : LEN.fore);
  let r = solve(f[midN]);
  // 腿本來幾乎打直時，膝蓋可能被算到後面去：膝蓋只能往腳尖那一側彎
  if (foot) { const front = sub(f[`${s}_foot_index`], f[`${s}_heel`]); if (dot(sub(r.joint, lerp(root, r.end, 0.5)), front) < 0) r = solve(add(f[midN], front)); }
  const real = sub(r.end, f[endN]);
  f[midN] = r.joint;
  for (const n of foot ? FOOT(s) : HAND(s)) f[n] = add(f[n], real);
}

/** 一個人整段動作的每一幀 */
function animate(b: Body, times: number[], yaw: number, fps: number): Figure[] {
  const out: Figure[] = [];
  const fwd = { x: Math.cos(yaw * RAD), z: Math.sin(yaw * RAD) };
  let stance: 'left' | 'right' = 'left', hold: Vec3 | null = null, off = { x: 0, z: 0 }, prevAir = false;
  const pins = new Map<string, Vec3>();
  for (const t of times) {
    const j = b.jump?.find((q) => t > q.from && t < q.to);
    const air = j ? (G / 2) * ((t - j.from) / 1000) * ((j.to - t) / 1000) : 0;
    let f = buildFigure({ view: 'side', yaw, ...poseAt(b, t), air });
    const low = (s: 'left' | 'right') => Math.max(...FOOT(s).map((n) => f[n].y));
    if (b.follow) { /* 鏡頭跟著跑：不移動 */ } else if (j) {
      const dt = 1 / fps;
      off = { x: off.x + fwd.x * (j.vx ?? 0) * dt, z: off.z + fwd.z * (j.vx ?? 0) * dt };
      hold = null;
    } else {
      // 著地的腳：另一隻明顯比較低才換過去
      const other: 'left' | 'right' = stance === 'left' ? 'right' : 'left', set = b.plant?.find((q) => t >= q.from && t < q.to);
      if (set) { if (prevAir || set.foot !== stance) { stance = set.foot; hold = null; } } else if (prevAir || low(other) > low(stance) + 0.012) { if (prevAir ? low(other) > low(stance) : true) stance = other; hold = null; }
      const toe = f[`${stance}_foot_index`];
      if (hold) off = { x: hold.x - toe.x, z: hold.z - toe.z };
      else hold = { x: toe.x + off.x, y: 0, z: toe.z + off.z };
    }
    prevAir = !!j;
    f = moveAll(f, off.x, 0, off.z);
    for (const [i, k] of (b.lock ?? []).entries()) {
      if (t < k.from || t > k.to) continue;
      for (const p of k.parts.flatMap((q) => (q === 'hands' ? (['left_hand', 'right_hand'] as const) : [q]))) {
        const key = `${i}:${p}`, s = p.startsWith('left') ? 'left' : 'right', at = f[`${s}_${p.endsWith('foot') ? 'foot_index' : 'wrist'}` as LandmarkName];
        if (!pins.has(key)) pins.set(key, at);
        pin(f, p, pins.get(key)!);
      }
    }
    out.push(f);
  }
  return out;
}

const lerp = (a: Vec3, b: Vec3, w: number): Vec3 => add(a, sub(b, a), w);
/** 棒長的一半（公尺；正式接力棒 28–30 公分） */
const BATON = 0.145;

/** 接力：後面的人（左手拿棒）追上來，把棒子放到前面的人往後伸的右手裡。兩個人都在畫面中間原地跑（鏡頭跟著跑） */
function relay(s: NonNullable<Move['second']>, first: Figure[], times: number[], yaw: number, fps: number): { figs: Figure[]; baton: [P3, P3][] } {
  const fwd = { x: Math.cos(yaw * RAD), y: 0, z: Math.sin(yaw * RAD) }, raw = animate(s, times, yaw, fps), g = s.give;
  const hips = (f: Figure) => mid(f.left_hip, f.right_hip);
  // 先放在同一個位置，再往後移 near 公尺
  const base = raw.map((f, i) => { const h = hips(f), l = hips(first[i]); return moveAll(f, l.x - h.x, 0, l.z - h.z); });
  // 兩隻手抓在同一根棒子的兩端：傳棒手的手在接棒手的手後面 15 公分
  const target = (i: number) => add(first[i].right_wrist, fwd, -0.15);
  // 交棒那一刻手臂伸到 97% 長：由手臂長度反算兩個人要離多遠
  const hi = Math.round((g.at / 1000) * fps), d = sub(target(hi), base[hi].left_shoulder), along = d.x * fwd.x + d.z * fwd.z;
  const side = Math.hypot(d.x - fwd.x * along, d.z - fwd.z * along), L = (LEN.upper + LEN.fore) * 0.97;
  const end = along - Math.sqrt(Math.max(0, L * L - d.y * d.y - side * side));
  const figs = base.map((f, i) => {
    const t = times[i], near = pchip([s.chaseFrom, g.at], [s.behind, end], t), o = moveAll(f, fwd.x * near, 0, fwd.z * near);
    // 手先伸直指向前面那隻手（這時還搆不到，手臂是直的），人再靠近最後一點點
    const w = pchip([g.from, g.at - 400, g.at + 60, g.to], [0, 1, 1, 0], t);
    if (w > 0) pin(o, 'left_hand', lerp(o.left_wrist, target(i), w));
    return o;
  });
  const hand = (f: Figure, sd: 'left' | 'right', w: number): [P3, P3] => {
    // 跑的時候棒子和前臂垂直（往上）；交棒時和前進方向一樣
    const a = sub(f[`${sd}_wrist`], f[`${sd}_elbow`]), al = a.x * fwd.x + a.z * fwd.z, n = Math.hypot(al, a.y) || 1, k = Math.sign(al) || 1;
    const up = { x: (fwd.x * a.y * -k) / n, y: (-Math.abs(al)) / n, z: (fwd.z * a.y * -k) / n }, v = lerp(up, fwd, w), vn = len(v) || 1, c = gripAt(f, sd);
    return [add(c, v, -BATON / vn), add(c, v, BATON / vn)];
  };
  const baton = figs.map((f, i): [P3, P3] => {
    const t = times[i], w = pchip([g.from, g.at - 20, g.at + 60, g.to + 150], [0, 1, 1, 0], t);
    const a = hand(f, 'left', w), b = hand(first[i], 'right', w), u = pchip([g.at - 40, g.at + 60], [0, 1], t);
    return [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
  });
  return { figs, baton };
}

/** 隊友：自己動自己的，站的位置照第一個人擊球那一刻（ref）算 */
function besides(m: NonNullable<Move['mate']>, ref: Figure, times: number[], yaw: number, fps: number): Figure[] {
  const raw = animate(m, times, yaw + m.turn, fps), from = mid(raw[0].left_hip, raw[0].right_hip), to = mid(ref.left_hip, ref.right_hip), c = Math.cos(yaw * RAD), s = Math.sin(yaw * RAD);
  const dx = to.x + c * m.ahead + s * m.right - from.x, dz = to.z + s * m.ahead - c * m.right - from.z;
  return raw.map((f) => moveAll(f, dx, 0, dz));
}

/** 整段示範。view 省略 = 這個動作的預設角度；fps = 每秒算幾幀（給系統判定用 30，播放時算密一點，慢動作才順） */
export function buildDemo(m: Move, view: View = m.view, fps = DEMO_FPS): StdDemo {
  const ms = Math.max(...m.keys.map((k) => k.at), ...(m.second?.keys.map((k) => k.at) ?? [0]));
  const times = Array.from({ length: Math.floor((ms / 1000) * fps) + 1 }, (_, i) => (i * 1000) / fps);
  const yaw = VIEW_YAW[view], first = animate(m, times, yaw, fps);
  const pair = m.second ? relay(m.second, first, times, yaw, fps) : null;
  const nth = (t: number) => Math.max(0, Math.min(first.length - 1, Math.round((t / 1000) * fps))), at = (t: number) => first[nth(t)];
  const mates = m.mate ? besides(m.mate, at(m.keyAt), times, yaw, fps) : null, mateAt = (t: number) => (mates ?? first)[nth(t)];
  // 羽球的球頭永遠朝著飛的方向：看下一小段時間往哪裡走（快要消失時看上一小段）
  const aim = (t: number): { aim?: P3 } => {
    const b = m.ball?.(t, at, mateAt), n = b && m.ball!(t + 8, at, mateAt), l = b && !n ? m.ball!(t - 8, at, mateAt) : null;
    return b && n ? { aim: sub(n, b) } : b && l ? { aim: sub(b, l) } : {};
  };
  const frames = times.map((t, i) => ({ t, figs: pair ? [first[i], pair.figs[i]] : [first[i]], ball: m.ball?.(t, at, mateAt) ?? null, ...(m.ballKind === 'sc' ? aim(t) : {}), ...(pair ? { baton: pair.baton[i] } : {}), ...(mates ? { mate: mates[i] } : {}) }));
  const key = at(m.keyAt);
  return { frames, view, yaw, ms, move: m, at0: mid(key.left_hip, key.right_hip) };
}
const mid = (a: Vec3, b: Vec3): Vec3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

/** 有隊友時要看得出誰近誰遠：比主角靠近鏡頭的畫大一點、低一點，遠的相反。回傳畫在畫面上的高度 */
export const nearer = (d: StdDemo, p: P3): { k: number; y: number } => { const q = Math.max(-4, Math.min(4, d.at0.z - p.z)), k = 1 + 0.05 * q; return { k, y: p.y * k + 0.09 * q }; };
/** 這一幀的隊友和球畫在哪裡 */
export function sceneOf(d: StdDemo, f: DemoFrame): { mate: Figure | null; ball: P3 | null } {
  if (!f.mate) return { mate: null, ball: f.ball };
  const g = f.mate, hip = mid(g.left_hip, g.right_hip), { k, y } = nearer(d, { ...hip, y: 0 }), o = { ...g } as Figure;
  const put = (p: Vec3): Vec3 => ({ x: hip.x + (p.x - hip.x) * k, y: p.y * k + y, z: p.z });
  for (const n of LANDMARK_NAMES) o[n] = put(g[n]);
  o.head = put(g.head); o.ground = g.ground * k + y;
  return { mate: o, ball: f.ball ? { ...f.ball, y: nearer(d, f.ball).y } : null };
}
/** 球網的四個角（左右各拉 3.5 公尺）和正中間 */
export function netOf(d: StdDemo): { top: [P3, P3]; low: [P3, P3]; foot: P3; head: P3 } | null {
  const n = d.move.net;
  if (!n) return null;
  const c = Math.cos(d.yaw * RAD), s = Math.sin(d.yaw * RAD), at = (side: number, up: number): P3 => { const p = { x: d.at0.x + c * n.ahead + s * side, y: -up, z: d.at0.z + s * n.ahead - c * side }; return { ...p, y: nearer(d, p).y }; };
  return { top: [at(-3.5, n.top), at(3.5, n.top)], low: [at(-3.5, n.top - 1), at(3.5, n.top - 1)], foot: at(0, 0), head: at(0, n.top) };
}

/** 桌球桌（標準大小：長 2.74、寬 1.525、高 0.76 公尺）：鏡頭平平地看，桌面只剩一條線。front = 桌子在人和鏡頭中間 */
export function tableOf(d: StdDemo): { x0: number; x1: number; y: number; legs: number[]; front: boolean } | null {
  const n = d.move.table;
  if (!n) return null;
  const c = Math.cos(d.yaw * RAD), s = Math.sin(d.yaw * RAD), at = (a: number, side: number) => ({ x: d.at0.x + c * a + s * side, z: d.at0.z + s * a - c * side });
  const four = [[0, -1], [0, 1], [1, -1], [1, 1]].map(([a, b]) => at(n.ahead + a * 2.74, b * 0.7625)), xs = four.map((q) => q.x), leg = [[0.25, -0.6], [0.25, 0.6], [2.49, -0.6], [2.49, 0.6]].map(([a, b]) => at(n.ahead + a, b).x);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y: -0.76, legs: leg, front: at(n.ahead, 0).z < d.at0.z - 0.2 };
}

/** 畫面範圍（公尺）：整段動作、球、球拍都放得下，四周留一點空間 */
export interface Stage { x0: number; y0: number; w: number; h: number }
export function stageOf(d: StdDemo, ratio: [number, number] = [0.75, 16 / 9]): Stage {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, floor = 0.16;
  const net = netOf(d);
  // 側面看得到球網在哪裡；正面時球網橫過整個畫面，不用為它留寬度
  if (net && Math.abs(Math.cos(d.yaw * RAD)) > 0.9) { x1 = net.foot.x + 0.05; y0 = net.head.y; }
  for (const f of d.frames) {
    const { mate, ball } = sceneOf(d, f);
    // 腳邊要寫字：下面多留一點
    if (mate) floor = Math.max(floor, mate.left_heel.y + 0.34);
    for (const g of mate ? [...f.figs, mate] : f.figs) { for (const n of LANDMARK_NAMES) { x0 = Math.min(x0, g[n].x); x1 = Math.max(x1, g[n].x); y0 = Math.min(y0, g[n].y); } y0 = Math.min(y0, g.head.y - 0.12); }
    // 球拍比手長很多：揮到最高、最遠的時候也要在畫面裡
    const rk = d.move.marks?.racket;
    if (rk) for (const q of racketOf(f.figs[0], rk, d.move.marks!.bat).rim) { x0 = Math.min(x0, q.x + 0.16); x1 = Math.max(x1, q.x - 0.16); y0 = Math.min(y0, q.y + 0.12); }
    const bi = d.move.ballIn;
    if (ball && (!bi || (f.t >= bi[0] && f.t <= bi[1]))) { x0 = Math.min(x0, ball.x - 0.12); x1 = Math.max(x1, ball.x + 0.12); y0 = Math.min(y0, ball.y - 0.12); }
  }
  let w = x1 - x0 + 0.5, h = -y0 + 0.2 + floor;
  const cx = (x0 + x1) / 2;
  if (w / h < ratio[0]) w = h * ratio[0]; else if (w / h > ratio[1]) h = w / ratio[1];
  return { x0: cx - w / 2, y0: floor - h, w, h };
}

const PX_H = 720;
/** 給系統的量法用：和真的鏡頭一樣的世界座標（髖部中心為原點）、畫面座標、可見度 */
export function demoPoseFrame(f: DemoFrame, s: Stage, m0: Pick<Move, 'roles' | 'ballR'> = {}, hand: 'right' | 'left' = 'right'): PoseFrame {
  const roles = m0.roles ?? [];
  const one = (g: Figure) => {
    const o = mid(g.left_hip, g.right_hip), away = g.nose.z > g.head.z + 0.03;
    const world = LANDMARK_NAMES.map((n) => sub(g[n], o));
    // 遠的那一側可見度低一點（best_ 點會選近的那邊）；臉背對鏡頭時臉上的點看不到
    const visibility = world.map((v, i) => (i <= 10 && away ? 0.2 : v.z > 0.03 ? 0.85 : 1));
    const image = LANDMARK_NAMES.map((n) => ({ x: (g[n].x - s.x0) / s.w, y: (g[n].y - s.y0) / s.h, z: g[n].z / s.w }));
    return { world, visibility, image };
  };
  const all = f.figs.map(one), videoW = Math.round((PX_H * s.w) / s.h);
  return {
    ...all[0], hand, aspect: s.w / s.h, scale: { pxPerHeight: (PX_H / s.h) * 1.65, videoW, videoH: PX_H },
    ...(roles.length ? { people: Object.fromEntries(roles.map((r, i) => [r, all[i]])) } : {}),
    ...(f.ball ? { ball: { x: (f.ball.x - s.x0) / s.w, y: (f.ball.y - s.y0) / s.h, r: (m0.ballR ?? 0.11) / s.w } } : {}),
  };
}
export const demoSize = (s: Stage): { w: number; h: number } => ({ w: Math.round((PX_H * s.w) / s.h), h: PX_H });
/** 畫在片段播放器上的骨架點 */
export const demoPoints = (p: PoseFrame): PosePoint[] => p.image!.map((q, i) => ({ x: q.x, y: q.y, z: q.z, visibility: p.visibility[i] }));

/** 這一刻在做哪個姿勢：從上一個姿勢過來，走到快一半就換成下一個的名字 */
export function nameAt(m: Move, t: number): string {
  let out = '';
  m.keys.forEach((k, i) => { const from = i ? m.keys[i - 1].at : k.at; if (k.name && t >= from + (k.at - from) * 0.4) out = k.name; });
  return out;
}
