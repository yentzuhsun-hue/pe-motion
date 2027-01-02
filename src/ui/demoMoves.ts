// 負責：每個內建動作的標準示範：哪個姿勢在第幾毫秒。姿勢盡量直接用「怎麼做」的關鍵姿勢圖（howToPoses.ts），示範和圖才會一致。
// 不負責：怎麼內插、怎麼讓腳不滑動（stdDemo.ts）。
//
// 右撇子；左撇子看的時候左右翻轉。每一個都要通過 stdDemo.test.ts：用系統自己的規則跑，被辨識成這個動作、而且「已達成」。
// 時間照一般人做這個動作的快慢寫，不是量某個人的；不是專家認證的標準動作。

import { ballKindOf, inGlove, inPalm, LEN, planted, racketOf, type Arm, type Dir, type Figure, type Leg, type PoseSpec } from './figure';
import { GLOVE, HOW_TO_POSES, SOFT } from './howToPoses';
import { pchip } from './pchip';
import type { Move, MoveKey, P3, Pose } from './stdDemo';

/** 拿「怎麼做」的某一張圖的姿勢（who = 兩個人時第幾個） */
function p(id: string, name: string, over: Pose = {}, who = 0): Pose {
  const k = HOW_TO_POSES[id]?.find((x) => x.name === name);
  if (!k) throw new Error(`標準示範找不到姿勢：${id}「${name}」`);
  const { view: _v, dx: _d, air: _a, yaw: _y, ...pose } = (Array.isArray(k.pose) ? k.pose[who] : k.pose) as PoseSpec;
  return { ...pose, ...over };
}
/** 膝蓋彎成 knee 度，腳平放（大腿往前、小腿往後） */
const legs = (knee: number, spread = 6): { lLeg: Leg; rLeg: Leg } => {
  const b = 180 - knee, t = b * 0.62, s = b - t;
  return { lLeg: [[t, -spread], [s, 180 - spread]], rLeg: [[t, spread], [s, 180 + spread]] };
};
/** 踮腳（準備離地、剛著地） */
const toes = (knee: number, down = 45): { lLeg: Leg; rLeg: Leg } => { const l = legs(knee); return { lLeg: [l.lLeg[0], l.lLeg[1], [down, -8]], rLeg: [l.rLeg[0], l.rLeg[1], [down, 8]] }; };
const BOTH = ['left_foot', 'right_foot'] as const;
const still = (to: number, from = 0) => [{ from, to, parts: [...BOTH] }];
const k = (at: number, pose: Pose, name?: string): MoveKey => ({ at, pose, ...(name ? { name } : {}) });

// ── 球 ──
const G = 9.8, RAD = Math.PI / 180;
const midP = (a: P3, b: P3): P3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
/** 球的半徑（公尺）：籃球、排球；棒球 */
const BB = 0.11, BASEBALL = 0.045;
const mixP = (a: P3, b: P3, u: number): P3 => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u });
const ease = (u: number) => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
/** 兩手中間（手心外面一點點） */
const inHands = (f: Figure): P3 => midP(f.left_index, f.right_index);
const above = (q: P3, d: number): P3 => ({ ...q, y: q.y - d });
/** 從 a（t0 毫秒）飛到 b（t1 毫秒）的拋物線 */
function fly(a: P3, b: P3, t0: number, t1: number, t: number): P3 {
  const T = (t1 - t0) / 1000, s = (t - t0) / 1000, u = s / T, vy = (b.y - a.y) / T - (G * T) / 2;
  return { x: a.x + (b.x - a.x) * u, y: a.y + vy * s + (G / 2) * s * s, z: a.z + (b.z - a.z) * u };
}
/** 往身體前方 */
const ahead = (f: Figure, d: number): P3 => { const e = midP(f.left_ear, f.right_ear), v = { x: f.nose.x - e.x, z: f.nose.z - e.z }, n = Math.hypot(v.x, v.z) || 1; return { x: (v.x / n) * d, y: 0, z: (v.z / n) * d }; };
/** 身體的右邊 */
const beside = (f: Figure, d: number): P3 => { const a = ahead(f, 1); return { x: a.z * d, y: 0, z: -a.x * d }; };
/**
 * 羽球：從前上方掉下來（羽球落下時幾乎是直的），hit 那一刻剛好在拍面上，然後往 up 的方向飛出去（正 = 往上）。
 * 飛出去的速度畫得比真的慢很多：照真的速度，一格就飛出畫面了。
 */
const shuttle = (hit: number, up: number): NonNullable<Move['ball']> => (t, at) => {
  const f = at(hit), c = racketOf(f, 'right_wrist').c, s = (t - hit) / 1000;
  if (s <= 0) return s < -0.5 ? null : plus(c, plus(ahead(f, -1.5 * s), { x: 0, y: 5.5 * s, z: 0 }));
  const d = 3.2 * (1 - Math.exp(-4 * s));
  return s > 0.45 ? null : plus(c, plus(ahead(f, d * Math.cos(up)), { x: 0, y: -d * Math.sin(up), z: 0 }));
};
/** 桌球桌面的高度（公尺） */
const TABLE = 0.76;
const plus = (a: P3, b: P3): P3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

const STAND: Pose = {};
/** 跑步：手半握 */
const HALF = [null, null, 0.7] as const;
/** 低手傳球的準備：手放下、分開 */
const bumpReady: Pose = { trunk: [18, 0], ...legs(150, 4), lArm: [[4, -10], [22, 10]], rArm: [[4, 10], [22, -10]] };
const bumpArms = (deg: number): Pick<Pose, 'lArm' | 'rArm'> => ({ lArm: [[deg, 18], [deg, 18], [deg - 21, 14], [deg + 69, 14], 0.6], rArm: [[deg, -18], [deg, -18], [deg - 21, -14], [deg + 69, -14], 0.6] });

// ── 跑步（接力）：一個循環 600 毫秒，左右腳交替；手臂和腳相反 ──
// 一隻腳的順序：著地 → 踩在身體下面 → 腳跟先離地、蹬出去 → 小腿往後收 → 抬膝 → 往前伸 → 再著地。踩著的時候腳和地面一起往後走，才不會滑；兩腳都離地的時候有兩次。
/** 一個循環幾毫秒、跑多快（公尺／秒）、踩著佔幾成、著地時腳尖在髖部前面幾公尺 */
const RUN = 600, RUN_V = 4.4, CONTACT = 0.31, LAND = 0.4;
/** 髖部的高度（公尺）：踩著的中間最低，兩腳都離地時最高，上下約 5 公分。u = 這個循環走到哪（0–1） */
const runHip = (u: number) => 0.855 - 0.026 * Math.cos(4 * Math.PI * (u - CONTACT / 2));
/** 兩段一樣長的骨頭，從髖部搆到（往前 dx、往下 dy）：[大腿, 小腿] 往前幾度（負的 = 往後），膝蓋朝前 */
const reach = (dx: number, dy: number): [number, number] => {
  const d = Math.min(LEN.thigh + LEN.shank - 0.003, Math.hypot(dx, dy)), line = Math.atan2(dx, dy) / RAD, half = Math.acos(d / (LEN.thigh + LEN.shank)) / RAD;
  return [line + half, line - half];
};
/** 腳尖在前面 toe 公尺、離地 up 公尺、腳掌朝 down 度時，腳踝在 [前面幾公尺, 多高] */
const ankleOf = ([toe, up, down]: Step): [number, number] => { const s = Math.sin(down * RAD), c = Math.cos(down * RAD); return [toe - LEN.toe * s + LEN.sole * c, up + LEN.sole * s + Math.max(LEN.toe * c, -LEN.heel * c)]; };
/** 一隻腳的一個循環：[走到哪, 大腿, 小腿, 腳掌]（度，往前為正）。踩著的時候由腳的位置反推，離地之後是關鍵姿勢 */
const RUN_LEG: readonly (readonly [number, number, number, number])[] = [
  ...Array.from({ length: 13 }, (_, i) => {
    const u = (CONTACT * i) / 12, down = pchip([0, 0.04, 0.15, 0.25, CONTACT], [97, 90, 90, 64, 30], u), [x, h] = ankleOf([LAND - (RUN_V * RUN * u) / 1000, 0, down]);
    return [u, ...reach(x, runHip(u) - h), down] as [number, number, number, number];
  }),
  [0.41, -15, -70, -4], [0.53, 11, -92, -14], [0.66, 40, -60, 24], [0.78, 52, -20, 70], [0.9, 43, 9, 99],
];
/** 把上面的表排成一圈 120 格，每一格和前後 40 毫秒內的平均：真的腿有重量，不會一到關鍵姿勢就突然轉向 */
const RUN_RING = (() => {
  const loop = [-1, 0, 1].flatMap((w) => RUN_LEG.map((r) => [r[0] + w, r[1], r[2], r[3]] as const)), xs = loop.map((r) => r[0]), n = 120;
  return [1, 2, 3].map((k) => {
    const ys = loop.map((r) => r[k]), raw = Array.from({ length: n }, (_, i) => pchip(xs, ys, i / n)), w = Array.from({ length: 17 }, (_, i) => Math.exp(-0.5 * ((i - 8) / 3) ** 2)), sum = w.reduce((a, x) => a + x, 0);
    return raw.map((_, i) => w.reduce((a, x, j) => a + (x / sum) * raw[(i + j - 8 + n) % n], 0));
  });
})();
const runLeg = (u: number): number[] => { const v = (((u % 1) + 1) % 1) * 120, i = Math.floor(v); return RUN_RING.map((r) => r[i % 120] + (r[(i + 1) % 120] - r[i % 120]) * (v - i)); };
/** phase = 差幾個循環（傳棒手和接棒手差半個，步伐才會一樣；−0.07 = 手擺到最前面時，剛好是另一側的腳伸到最前面） */
const running = (phase: number): NonNullable<Move['gait']> => (t) => {
  const u = t / RUN + phase, turn = Math.cos(2 * Math.PI * (u - 0.375));
  // 骨盆跟著腳步轉一點：哪一隻腳在後面，那一側的髖就往後；肩膀往反方向轉
  const hips = 7 * turn, leg = (side: 1 | -1): Leg => {
    // 往內收一點：跑步時兩腳幾乎踩在同一條線上
    const bone = (deg: number, inward: number): Dir => { const f = Math.sin(deg * RAD), d = Math.cos(deg * RAD), l = -side * inward, n = Math.hypot(f, d, l); return [Math.acos(d / n) / RAD, Math.atan2(l, f) / RAD - hips]; };
    const [a, b, c] = runLeg(side > 0 ? u : u + 0.5);
    return [bone(a, 0.075), bone(b, 0.045), [c, side * 5 - hips]];
  };
  return { hips, chest: -6 * turn, lLeg: leg(-1), rLeg: leg(1), h: runHip(u) };
};
type Arms = Pick<Pose, 'lArm' | 'rArm'>;
function runKeys(ms: number, phase: 0 | 1, arms: (t: number, swing: Arms) => Pose, names: Record<number, string> = {}): MoveKey[] {
  // 手肘彎著前後擺：往前時手擺到胸口前面、稍微往中間，往後時手肘抬高
  const F = (s: 1 | -1): Arm => [[33, -s * 14], [112, -s * 20], ...HALF], B = (s: 1 | -1): Arm => [[46, 180 - s * 12], [48, s * 6], ...HALF], M = (s: 1 | -1): Arm => [[6, 0], [80, -s * 6], ...HALF];
  return Array.from({ length: Math.floor(ms / 150) + 1 }, (_, i) => {
    const q = (i + phase * 2) % 4, t = i * 150, swing: Arms = q % 2 ? { lArm: M(-1), rArm: M(1) } : q === 0 ? { lArm: F(-1), rArm: B(1) } : { lArm: B(-1), rArm: F(1) };
    return k(t, { trunk: [10, 0], ...swing, ...arms(t, swing) }, names[t]);
  });
}
/** 接力：後面的人（左手拿棒）追上來，前面的人右手往後伸好不動，交棒之後繼續跑 */
const relay = (id: 'relay_downsweep' | 'relay_upsweep'): Move => {
  const recv = p(id, '交接棒（側面看）', {}, 0).rArm!, give = p(id, '交接棒（側面看）', {}, 1).lArm!;
  return {
    turns: id === 'relay_downsweep' ? [{ from: 1020, to: 1560, turn: ['rFore', 'in'] }] : [],
    view: 'side', cam: 'rearOblique', keyAt: 2400, roles: ['receiver', 'passer'], follow: RUN_V, gait: running(-0.07), recede: { speed: 3.5, from: 10 },
    keys: runKeys(3300, 0, (t) => (t >= 1200 && t <= 2400 ? { rArm: recv } : t === 1050 || t === 2550 ? { rArm: [[8, 180], [30, 0], null, null, 0.3] } : {}), { 0: '兩個人都不要減速', 1200: '接棒手：手往後伸好，不要回頭', 2400: '交棒', 2700: '接到之後繼續加速' }),
    // 傳棒手一路握著棒子，交出去之後才放鬆
    second: { follow: RUN_V, gait: running(0.43), keys: runKeys(3300, 1, (t, sw) => ({ lArm: t >= 2250 && t <= 2550 ? (t > 2400 ? [give[0], give[1], give[2], give[3], 0.2] : give) : [sw.lArm![0], sw.lArm![1], null, null, t < 2400 ? 1 : 0.7] })), behind: -2.3, chaseFrom: 600, give: { from: 1600, at: 2400, to: 2600 } },
  };
};

// ── 助跑：左（小、慢）→ 右（大、快）→ 左（馬上併上）→ 起跳 ──
// 節奏：第一步像走路，後面越來越快。第二步（倒數第二步）踩地到離地 0.38 秒，是 5 位大學女選手的平均；併上只慢約 0.1 秒是同一篇一位選手的圖。
// 前面兩步各要幾秒沒有找到研究，照「慢 → 快」畫。出處：docs/HOWTO-SOURCES.md
/** 從開始動（0）算起，第幾毫秒：第一步踩地、第二步踩地、併上、蹲到最低、離地 */
const STEP1 = 520, STEP2 = 860, CLOSE = 990, LOW = 1070, OFF = STEP2 + 380;
/** 在空中多久、離地多久打到球（毫秒） */
const AIR = 540, REACH = 280;
/** 一隻腳在哪裡：toe = 腳尖在前面幾公尺、up = 離地幾公尺、down = 腳掌的方向（90 = 平放，小 = 踮腳，大 = 腳跟先著地） */
type Step = readonly [toe: number, up: number, down: number];
/** 先決定腳踩哪裡、髖部在哪裡（x = 前面幾公尺、h = 多高），再反推大腿、小腿的角度：腳才不會滑。hips = 髖部往右轉幾度，腿還是往前跑 */
function strideLegs(x: number, h: number, l: Step, r: Step, hips = 0, spread = 0): Pick<Pose, 'lLeg' | 'rLeg'> {
  const sin = (d: number) => Math.sin((d * Math.PI) / 180), cos = (d: number) => Math.cos((d * Math.PI) / 180);
  const leg = (side: 1 | -1, [toe, up, down]: Step): Leg => {
    const ankleX = toe - LEN.toe * sin(down) + LEN.sole * cos(down), ankleH = up + LEN.sole * sin(down) + Math.max(LEN.toe * cos(down), -LEN.heel * cos(down));
    const dx = ankleX - (x - side * LEN.hip * sin(hips)), dy = h - ankleH, d = Math.min(LEN.thigh + LEN.shank - 0.003, Math.hypot(dx, dy));
    const line = (Math.atan2(dx, dy) * 180) / Math.PI, half = (Math.acos(d / (LEN.thigh + LEN.shank)) * 180) / Math.PI, az = side * spread - hips;
    const bone = (deg: number): Dir => (deg >= 0 ? [deg, az] : [-deg, 180 + az]);
    return [bone(line + half), bone(line - half), [down, side * 8 - hips]];
  };
  return { lLeg: leg(-1, l), rLeg: leg(1, r) };
}
/** go = 開始動的時間；look = 抬頭看球幾度（負的 = 抬頭） */
const run = (go: number, look = 0): MoveKey[] => [
  k(go, { trunk: [12, 0], look, ...strideLegs(0.05, 0.86, [0.15, 0, 90], [0.15, 0, 90]), lArm: [[14, -10], [44, 0]], rArm: [[14, 10], [44, 0]] }, '開始助跑'),
  k(go + 160, { trunk: [13, 0], look, hips: 2, ...strideLegs(0.09, 0.855, [0.17, 0.07, 58], [0.15, 0, 90]), lArm: [[10, 180], [30, 0]], rArm: [[18, 0], [52, 0]] }, '第一步：小、慢'),
  k(go + 340, { trunk: [13, 0], look, hips: 5, ...strideLegs(0.2, 0.85, [0.4, 0.11, 82], [0.15, 0, 82]), lArm: [[24, 180], [16, 0]], rArm: [[28, 0], [62, 0]] }),
  k(go + STEP1, { trunk: [15, 0], look, hips: 5, ...strideLegs(0.36, 0.83, [0.66, 0, 100], [0.15, 0, 58]), lArm: [[24, 180], [18, 180]], rArm: [[30, 0], [62, 0]] }),
  k(go + 640, { trunk: [18, 0], look, hips: -2, ...strideLegs(0.68, 0.81, [0.66, 0, 88], [0.66, 0.14, 52]), lArm: [[6, 0], [34, 0]], rArm: [[14, 0], [40, 0]] }, '第二步：大、快'),
  k(go + 760, { trunk: [20, 0], look, hips: -4, ...strideLegs(0.98, 0.82, [0.66, 0, 46], [1.42, 0.12, 96]), lArm: [[20, 180], [16, 0]], rArm: [[18, 180], [14, 0]] }),
  k(go + STEP2, { trunk: [20, 0], look, hips: 14, chest: 10, turnHead: -10, ...strideLegs(1.24, 0.8, [1.0, 0.13, 46], [1.72, 0, 106], 14), lArm: [[54, 180], [60, 180]], rArm: [[54, 180], [60, 180]] }),
  k(go + 925, { trunk: [23, -12], look, hips: 26, chest: 19, turnHead: -19, ...strideLegs(1.4, 0.785, [1.48, 0.12, 78], [1.72, 0, 92], 26), lArm: [[64, 178], [67, 178]], rArm: [[64, 170], [67, 170]] }),
];
/** 併上 → 蹲到最低 → 往上蹬（髖部往右轉，身體側開） */
const crouch = (go: number, look = 0, spread = 0): MoveKey[] => [
  k(go + CLOSE, { trunk: [26, -20], look, hips: 36, chest: 28, turnHead: -28, ...strideLegs(1.51, 0.77, [1.9, 0, 92], [1.72, 0, 90], 36, spread), lArm: [[56, 174], [58, 174]], rArm: [[56, 166], [58, 166]] }, '最後一步：馬上併上'),
  k(go + LOW, { trunk: [30, -26], look, hips: 44, chest: 36, turnHead: -36, ...strideLegs(1.6, 0.755, [1.9, 0, 90], [1.72, 0, 90], 44, spread), lArm: [[16, 176], [18, 176]], rArm: [[16, 170], [18, 170]] }),
  k(go + LOW + 90, { trunk: [18, -25], look, hips: 48, chest: 44, turnHead: -42, ...strideLegs(1.67, 0.83, [1.9, 0, 84], [1.72, 0, 80], 48, spread), lArm: [[76, -22], [88, -22]], rArm: [[74, -14], [88, -14]] }),
];
/** 蹬直離地的腿 */
const pushOff = strideLegs(1.75, 0.965, [1.9, 0, 52], [1.72, 0, 48], 48);
/** 哪隻腳踩著；第二步蹬出去時兩腳都離地一下下；併上之後兩腳踩穩 */
const PLANT = (go: number): Move['plant'] => [{ from: 0, to: go + STEP1, foot: 'right' }, { from: go + STEP1, to: go + STEP2, foot: 'left' }, { from: go + STEP2, to: go + OFF, foot: 'right' }];
const HOP = (go: number) => ({ from: go + 765, to: go + STEP2 - 5, vx: 2.8 });
const PLANTED = (go: number) => [{ from: go + CLOSE + 10, to: go + OFF - 10, parts: [...BOTH] }];

/** down = 著地的時間 */
const spikeLand = (down: number): MoveKey[] => [
  k(down + 30, { trunk: [12, 0], ...toes(158, 60), lArm: [[60, 0], [70, 0]], rArm: [[50, -10], [60, -10], null, [84, 50], 0.3] }),
  k(down + 230, p('vb_spike_jump', '落地'), '落地'),
  k(down + 800, { trunk: [8, 0], ...legs(165) }),
];

/** 揮拍的轉體：引拍到底時肩膀比骨盆多拉開約 33 度，擊球時肩膀反過來超前約 8 度（King 等 2020，出處：docs/HOWTO-SOURCES.md） */
const SMASH_TURN: Move['twist'] = [[300, 0, 0], [1100, 60, 78], [1400, 60, 80], [1540, 46, 78], [1650, 26, 62], [1735, 9, 40], [1785, 1, 17], [1840, -3, -9], [1930, -9, -15], [2080, -13, -15]];
/** 揮拍（高遠球、切球、殺球共用）：側身 → 手肘往前上方帶 → 最高點 → 收拍 */
const overhead = (id: 'bd_clear' | 'bd_overhead', side: string): MoveKey[] => {
  const back: Pick<Pose, 'lLeg' | 'rLeg'> = { lLeg: [[14, -40], [6, 140]], rLeg: [[20, 140], [14, 170]] };
  const front: Pick<Pose, 'lLeg' | 'rLeg'> = { lLeg: [[20, 180], [44, 180], [42, 0]], rLeg: [[26, 0], [12, 180]] };
  // 握拍的手：[上臂, 前臂, 手掌, 掌心]。側身時手肘抬高、前臂外旋（拍頭往後倒）；擊球前後前臂內旋，拍頭甩過去，打完拇指朝下
  const R = (up: Dir, fore: Dir, hand: Dir, palm: Dir): Arm => [up, fore, hand, palm, 1], ready = R([40, 25], [100, 0], [115, -5], [90, -90]);
  return [
    k(0, { trunk: [12, 0], ...legs(150, 14), rArm: ready, lArm: [[35, -30], [90, 0]] }, '準備'),
    k(300, { trunk: [10, 0], ...legs(150, 14), rArm: ready, lArm: [[35, -30], [90, 0]] }),
    k(1250, p(id, side, { ...back, rArm: R([98, 100], [168, 100], [152, 100], [98, -5]) }), side),
    k(1480, p(id, side, { ...back, rArm: R([98, 100], [168, 100], [152, 100], [98, -5]) })),
    k(1735, { spine: -20, trunk: [4, 180], chest: 45, hips: 20, turnHead: -45, look: -25, rArm: R([124, 58], [82, 165], [48, 178], [80, -82]), lArm: [[100, -40], [120, -30]], ...back }, '前臂外旋，拍頭垂到背後'),
    k(1785, { spine: -12, trunk: [1, 0], chest: 25, hips: 11, turnHead: -25, look: -22, rArm: R([140, 34], [104, 166], [92, 172], [98, -74]), lArm: [[72, -36], [92, -16]], rLeg: [[21, 165], [18, 178], [70, 0]], lLeg: [[14, -18], [5, 160]] }),
    k(1840, p(id, '擊球', { rArm: R([165, 0], [172, 0], [168, 0], [84, 12]), ...back, hips: -4, rLeg: [[22, 180], [32, 180], [46, 0]], lLeg: [[14, 0], [4, 180]] }), '擊球'),
    k(1930, { spine: 6, trunk: [8, 0], chest: -6, look: -10, rArm: R([142, -4], [140, -8], [112, -12], [80, 80]), lArm: [[34, -30], [54, 0]], hips: -9, rLeg: [[15, 180], [38, 180], [38, 0]], lLeg: [[9, 0], [6, 180]] }, '前臂內旋，把拍頭甩出去'),
    k(2080, { spine: 10, trunk: [12, 0], chest: -15, rArm: R([95, -10], [100, -15], [72, -25], [98, 78]), lArm: [[30, -30], [50, 0]], hips: -13, rLeg: [[8, 180], [52, 180], [25, 0]], lLeg: [[4, 0], [8, 180]] }),
    k(2380, p(id, '收拍', front), '收拍'),
    k(2650, p(id, '收拍', front)),
    k(2960, { trunk: [12, 0], ...legs(150, 14), rArm: R([36, 2], [80, -20], [92, -18], [92, -35]), lArm: [[32, -30], [76, 0]] }),
    k(3300, { trunk: [12, 0], ...legs(150, 14), rArm: ready, lArm: [[35, -30], [90, 0]] }),
  ];
};

/** 轉體：中間 → 一邊 → 中間 → 另一邊 → 中間 */
const twist = (id: 'twist_hips' | 'twist_shoulders', key: 'hips' | 'chest', deg: number, name: string): MoveKey[] => {
  const c = p(id, '中間'), at = (d: number): Pose => ({ ...c, ...(key === 'hips' ? planted(d, SOFT.lLeg, SOFT.rLeg, 0.7) : { chest: d }) });
  return [k(0, c, '中間'), k(500, c), k(1150, at(deg), name), k(1350, at(deg)), k(2000, c, '中間'), k(2250, c), k(2900, at(-deg), `${name}（另一邊）`), k(3100, at(-deg)), k(3750, c, '中間'), k(4000, c)];
};

/** 往前跨一步時的手：出腳的那一側往後、另一側往前 */
const STEP_ARMS: Pick<Pose, 'lArm' | 'rArm'> = { lArm: [[20, -14], [34, -6]], rArm: [[17, 160], [9, 120]] };

/** 原地跳高離地的時間 */
const JUMP_UP = 1500;

/** 高手發球：球離手、打到球的時間（毫秒） */
const TOSS = 900, SERVE_HIT = 1450;

export const DEMO_MOVES: Record<string, Move> = {
  relay_downsweep: relay('relay_downsweep'),
  relay_upsweep: relay('relay_upsweep'),
  squat: {
    view: 'oblique', keyAt: 1450, lock: still(3300),
    keys: [k(0, STAND, '站好'), k(200, STAND), k(1300, p('squat', '最低點'), '最低點'), k(1600, p('squat', '最低點')), k(2700, STAND, '站起來'), k(3100, STAND)],
  },
  vertical_jump: {
    // 站直 → 蹲下（手往後）→ 蹬地（手往上甩）→ 離地 → 落地 → 站直。離地 0.5 秒 = 腳離地約 31 公分。
    // vx：踮腳離地時身體已經往前一點，空中退回來，落在原來的腳印上
    view: 'oblique', keyAt: JUMP_UP + 250, jump: [{ from: JUMP_UP, to: JUMP_UP + 500, vx: -0.28 }], lock: [{ from: 0, to: JUMP_UP - 90, parts: [...BOTH] }, { from: JUMP_UP + 500, to: 9999, parts: [...BOTH] }],
    keys: [
      k(0, STAND, '站直不動'), k(800, STAND),
      k(1170, p('vertical_jump', '蹲下擺臂'), '蹲下，手往後擺'), k(1230, p('vertical_jump', '蹲下擺臂')),
      k(JUMP_UP - 120, { trunk: [18, 0], look: -4, ...legs(140), lArm: [[30, 0], [60, 0]], rArm: [[30, 0], [60, 0]] }, '蹬地，手往上甩'),
      k(JUMP_UP, { trunk: [5, 0], look: -8, lArm: [[118, 0], [130, 0]], rArm: [[118, 0], [130, 0]], lLeg: [[4, 0], [6, 180], [32, 0]], rLeg: [[4, 0], [6, 180], [32, 0]] }),
      k(JUMP_UP + 250, p('vertical_jump', '最高點'), '最高點'),
      k(JUMP_UP + 490, { trunk: [8, 0], ...legs(160), lArm: [[90, 0], [105, 0]], rArm: [[90, 0], [105, 0]] }),
      k(JUMP_UP + 740, p('vertical_jump', '落地'), '落地，膝蓋彎'),
      k(JUMP_UP + 1400, STAND, '站直，看幾公分'), k(JUMP_UP + 2300, STAND),
    ],
  },
  lunge: {
    view: 'side', keyAt: 1900, lock: [{ from: 900, to: 2750, parts: [...BOTH] }],
    keys: [
      k(0, STAND, '站好'), k(200, STAND),
      // 跨步時手自然擺動：和腳相反，踩穩後放下來
      k(520, { trunk: [3, 0], rLeg: [[48, 0], [18, 180], [80, 0]], lLeg: [[4, 180], [6, 180]], ...STEP_ARMS }, '往前跨一大步'),
      k(900, { trunk: [4, 0], rLeg: [[58, 0], [6, 0]], lLeg: [[28, 180], [66, 180], [38, 0]] }),
      k(1750, p('lunge', '最低點'), '最低點'), k(2050, p('lunge', '最低點')),
      k(2750, { trunk: [4, 0], rLeg: [[58, 0], [6, 0]], lLeg: [[28, 180], [66, 180], [38, 0]] }, '推回來'),
      k(3100, { trunk: [3, 0], rLeg: [[44, 0], [30, 180], [70, 0]], lLeg: [[4, 180], [6, 180]], ...STEP_ARMS }),
      k(3450, STAND, '站好'), k(3800, STAND),
    ],
  },
  pushup: {
    view: 'side', keyAt: 1350, lock: [{ from: 0, to: 9999, parts: [...BOTH, 'hands'] }],
    keys: [k(0, p('pushup', '撐起來'), '撐起來'), k(250, p('pushup', '撐起來')), k(1250, p('pushup', '最低點'), '最低點'), k(1450, p('pushup', '最低點')), k(2300, p('pushup', '撐起來'), '撐起來'), k(2700, p('pushup', '撐起來'))],
  },
  plank: { view: 'side', keyAt: 2000, keys: [k(0, p('plank', '棒式'), '撐住，保持一直線'), k(2000, p('plank', '棒式', { look: 62 })), k(4000, p('plank', '棒式'))] },
  basketball_defense: {
    view: 'front', keyAt: 2000, lock: still(9999),
    keys: [
      k(0, p('basketball_defense', '防守站姿（正面）'), '防守站姿'), k(1200, p('basketball_defense', '防守站姿（正面）', { trunk: [28, 0], lArm: [[80, -90], [100, -90], [110, -85], [90, 0], 0] })),
      k(2400, p('basketball_defense', '防守站姿（正面）', { trunk: [32, 0], rArm: [[80, 90], [100, 90], [110, 85], [90, 0], 0] })), k(3600, p('basketball_defense', '防守站姿（正面）')),
    ],
  },
  bd_ready: { view: 'front', keyAt: 2000, lock: still(9999), keys: [k(0, p('bd_ready', '準備姿勢（正面）'), '準備姿勢'), k(1200, p('bd_ready', '準備姿勢（正面）', { trunk: [18, 0] })), k(2400, p('bd_ready', '準備姿勢（正面）', { trunk: [14, 0] })), k(3600, p('bd_ready', '準備姿勢（正面）'))], marks: { racket: 'right_wrist' } },
  tt_ready: { marks: { racket: 'right_wrist', bat: true }, table: { ahead: 0.62 }, view: 'front', keyAt: 2000, lock: still(9999), keys: [k(0, p('tt_ready', '準備姿勢（正面）'), '準備姿勢'), k(1200, p('tt_ready', '準備姿勢（正面）', { trunk: [23, 0] })), k(2400, p('tt_ready', '準備姿勢（正面）', { trunk: [18, 0] })), k(3600, p('tt_ready', '準備姿勢（正面）'))] },
  basketball_shot: {
    slow: [940, 1300], ballIn: [0, 1250], view: 'side', keyAt: 1150, lock: [{ from: 0, to: 1020, parts: [...BOTH] }], jump: [{ from: 1030, to: 1400 }],
    keys: [
      k(0, { trunk: [8, 0], ...legs(160), rArm: [[8, 20], [40, -35], null, [92, -75], 0.15], lArm: [[8, -20], [40, 35], null, [92, 75], 0.15] }, '準備'), k(200, { trunk: [8, 0], ...legs(160), rArm: [[8, 20], [40, -35], null, [92, -75], 0.15], lArm: [[8, -20], [40, 35], null, [92, 75], 0.15] }),
      k(470, { trunk: [9, 0], ...legs(132), rArm: [[62, 6], [128, -20], [138, -30], [104, -120], 0.15], lArm: [[60, -16], [118, 24], [126, 20], [88, 104], 0.12] }),
      k(700, p('basketball_shot', '屈膝舉球'), '屈膝舉球'),
      k(960, { trunk: [5, 0], ...toes(165, 60), rArm: [[132, 0], [175, 180], [112, 180], [158, 0], 0.15], lArm: [[140, 4], [146, 72], [168, 60], [92, 90], 0.12] }),
      k(1150, p('basketball_shot', '出手', { rArm: [[160, 0], [165, 0], [168, 0], [78, 0], 0.1] }), '出手'), k(1270, p('basketball_shot', '出手'), '手腕往下壓'), k(1400, p('basketball_shot', '出手')),
      k(1700, { trunk: [8, 0], ...legs(140), rArm: [[150, 0], [150, 0], [68, 0], [22, 180], 0.15], lArm: [[95, -20], [115, 0], null, [90, 90], 0.1] }, '手停在上面'), k(2300, { trunk: [3, 0], ...legs(172) }), k(2600, { trunk: [3, 0], ...legs(172) }),
    ],
    // 先用兩手捧著，舉起來之後球在右手掌心上
    ball: (t, at) => {
      const hold = (q: number): P3 => { const f = at(q), u = ease((q - 250) / 400), a = inHands(f), b = inPalm(f, 'right', BB); return mixP(a, b, u); };
      return t <= 1150 ? hold(t) : t < 2000 ? (() => { const a = hold(1150); return fly(a, plus(a, plus(ahead(at(1150), 2.2), { x: 0, y: 0.3, z: 0 })), 1150, 2050, t); })() : null;
    },
  },
  bb_layup: {
    turns: [{ from: 1100, to: 1330, turn: ['rFore', 'out'] }], slow: [1080, 1700],
    ballIn: [0, 1650], view: 'side', cam: 'oblique', keyAt: 1560, jump: [{ from: 1330, to: 1870, vx: 1.4 }],
    keys: [
      k(0, { trunk: [15, 0], ...legs(150), rArm: [[35, 20], [45, 10], [80, 10], [10, 190], 0.1], lArm: [[45, -40], [85, 0]] }, '運球'),
      k(300, { trunk: [15, 0], lLeg: [[6, 0], [20, 180]], hips: -6, rLeg: [[45, 0], [40, 180], [55, 0]], rArm: [[35, 20], [60, 10], [85, 0], [30, -60], 0.1], lArm: [[40, -20], [70, 5], null, [70, 70], 0.1] }),
      k(600, p('bb_layup', '收球', { rLeg: [[32, 0], [4, 0], [95, 0]] }), '收球、第一步（出手側的腳）'),
      k(850, { trunk: [12, 0], rLeg: [[4, 180], [16, 180]], hips: 6, lLeg: [[45, 0], [35, 180], [60, 0]], lArm: [[45, 10], [105, 18], [112, 8], [90, 90], 0.15], rArm: [[45, -10], [105, -18], [112, -8], [90, -90], 0.15] }),
      k(1100, { trunk: [8, 0], lLeg: [[34, 0], [2, 180]], hips: 8, rLeg: [[20, 180], [70, 180], [0, 0]], lArm: [[60, 10], [115, 18], [122, 8], [90, 90], 0.15], rArm: [[60, -10], [115, -18], [122, -8], [96, -70], 0.15] }, '第二步（另一隻腳）'),
      k(1330, p('bb_layup', '第二步起跳'), '起跳，掌心轉向上'),
      k(1560, p('bb_layup', '出手'), '出手，掌心朝上'),
      k(1680, p('bb_layup', '出手', { rArm: [[168, 0], [172, 0], [150, 0], [120, 180], 0.15], rLeg: [[60, 0], [24, 180]], lLeg: [[12, 0], [28, 180], [58, 0]] }), '手指輕輕往上送'),
      k(1800, { trunk: [5, 0], rLeg: [[30, 0], [35, 180], [60, 0]], lLeg: [[15, 0], [25, 180], [55, 0]], rArm: [[140, 0], [150, 0]], lArm: [[60, -10], [70, 0]] }),
      k(1900, { trunk: [8, 0], ...toes(158, 60), rArm: [[120, 0], [130, 0]], lArm: [[55, -10], [70, 0]] }),
      k(2100, { trunk: [18, 0], ...legs(125), rArm: [[60, 0], [80, 0]], lArm: [[50, -10], [70, 0]] }, '落地'),
      k(2700, { trunk: [5, 0], ...legs(170) }),
    ],
    ball: (t, at) => {
      if (t < 380) { const a = at(t).right_index, u = (t % 380) / 380, drop = Math.min(1, 4 * u * (1 - u)); return { ...a, y: a.y * (1 - drop) - 0.11 * drop }; }
      if (t <= 1100) return inHands(at(t));
      const one = (q: number): P3 => inPalm(at(q), 'right', BB);
      if (t < 1330) { const u = (t - 1100) / 230, a = inHands(at(t)), b = one(t); return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z }; }
      return t <= 1560 ? one(t) : t < 2150 ? (() => { const a = one(1560); return fly(a, plus(a, plus(ahead(at(1560), 0.6), { x: 0, y: 0.05, z: 0 })), 1560, 2150, t); })() : null;
    },
  },
  bd_clear: { twist: SMASH_TURN, top: { go: [1400, 1840] }, turns: [{ from: 1500, to: 1740, turn: ['rFore', 'out'] }, { from: 1760, to: 2150, turn: ['rFore', 'in'] }], slow: [1480, 2150], view: 'side', cam: 'oblique', keyAt: 1840, keys: overhead('bd_clear', '引拍'), marks: { racket: 'right_wrist' }, ballIn: [1790, 1850], ball: shuttle(1840, 0.7) },
  bd_overhead: { twist: SMASH_TURN, top: { go: [1400, 1840] }, turns: [{ from: 1500, to: 1740, turn: ['rFore', 'out'] }, { from: 1760, to: 2150, turn: ['rFore', 'in'] }], slow: [1480, 2150], view: 'side', keyAt: 1840, keys: overhead('bd_overhead', '側身準備'), marks: { racket: 'right_wrist' }, ballIn: [1790, 1850], ball: shuttle(1840, -0.3) },
  bs_pitch: {
    // 前腳著地（約 1600）時差最多，約 48 度（Bullock 等 2020，14–19 歲投手）；接著肩膀才甩過來
    twist: [[1050, 18, 12], [1250, 8, 8], [1420, -14, 5], [1530, -36, 2], [1610, -54, -6], [1690, -68, -26], [1770, -76, -52], [1880, -82, -84], [1960, -87, -96], [2060, -90, -103], [2220, -90, -105]], top: { go: [1250, 1880] },
    turns: [{ from: 1480, to: 1800, turn: ['rUpper', 'out'] }, { from: 1830, to: 2160, turn: ['rUpper', 'in'] }], slow: [1450, 2160],
    marks: { glove: 'left' }, ballIn: [0, 1900], view: 'front', keyAt: 1880,
    keys: [
      k(0, { turnHead: -90, ...GLOVE }, '準備'), k(250, { turnHead: -90, ...GLOVE }),
      k(850, p('bs_pitch', '抬腿'), '抬腿'), k(1050, p('bs_pitch', '抬腿')),
      // 膝蓋先往下放、再往目標跨出去；兩手往下分開，球留在投球手裡
      k(1250, { turnHead: -90, hips: 6, chest: 6, trunk: [3, -60], lLeg: [[62, -28], [10, 170], [70, -30]], rLeg: [[17, 60], [15, 160]], rArm: [[34, 74], [52, 84], [58, 84], [70, 190], 0.5], lArm: [[46, -74], [66, -74], null, null, 0.5] }),
      k(1450, p('bs_pitch', '跨步、拉開', { hips: -18, lLeg: [[55, -72], [10, -72], [90, -62]], rLeg: [[30, 108], [8, 108], [90, 14]], rArm: [[95, 90], [118, 90], [112, 90], [22, 90], 0.45] }), '跨步、拉開'),
      k(1590, { spine: -16, hips: -44, chest: -8, turnHead: -82, trunk: [6, -46], lLeg: [[52, -48], [12, -50], [90, -44]], rLeg: [[44, 122], [46, 129], [55, 50]], rArm: [[95, 86], [146, 112], [136, 122], [96, -4], 0.45], lArm: [[90, -82], [92, -82]] }),
      // 上臂外旋：手肘和肩同高，前臂往後倒、掌心朝上；接著內旋，前臂甩到前面，出手後拇指朝下
      k(1765, { spine: -24, hips: -76, chest: -50, turnHead: -48, trunk: [6, -30], lLeg: [[48, -23], [14, -25], [90, -20]], rLeg: [[44, 150], [46, 150], [34, 0]], rArm: [[95, 80], [112, 170], [92, 180], [176, 0], 0.45], lArm: [[72, -66], [108, -44], null, null, 0.4] }, '上臂外旋，手往後倒'),
      k(1880, { spine: 0, hips: -80, chest: -75, turnHead: -15, trunk: [18, -5], lLeg: [[42, -8], [8, -10]], rLeg: [[42, 170], [45, 170], [22, 0]], rArm: [[112, 25], [130, 10], [122, 5], [34, 5], 0.35], lArm: [[44, -56], [122, -8], null, null, 0.6] }, '出手'),
      k(1960, { spine: 12, hips: -86, chest: -90, turnHead: 0, trunk: [24, 0], lLeg: [[41, -3], [8, -4]], rLeg: [[42, 176], [50, 176], [16, 0]], rArm: [[94, 8], [104, -4], [84, -8], [60, 90], 0.3], lArm: [[38, -52], [124, 2], null, null, 0.7] }, '上臂內旋，拇指朝下'),
      k(2060, { spine: 20, hips: -90, chest: -100, turnHead: 10, trunk: [28, 0], lLeg: [[40, 0], [8, 0]], rLeg: [[42, 180], [55, 180], [10, 0]], rArm: [[75, -5], [80, -15], [66, -22], [84, 76], 0.3], lArm: [[34, -50], [124, 8], null, null, 0.7] }),
      k(2220, p('bs_pitch', '投出去之後', { hips: -90, chest: -105, turnHead: 15 }), '投出去之後'), k(2500, p('bs_pitch', '投出去之後', { hips: -90, chest: -105, turnHead: 15 })),
      k(2760, { spine: 14, hips: -90, chest: -96, turnHead: 6, trunk: [20, 0], lLeg: [[28, 0], [10, 90]], rLeg: [[20, 180], [44, 180], [22, 0]], rArm: [[20, -6], [28, -12], null, [88, -16]], lArm: [[26, -70], [45, -20]] }),
      k(3000, { hips: -90, chest: -90, trunk: [12, 0], lLeg: [[18, 0], [10, 180]], rLeg: [[6, 180], [30, 180], [48, 0]] }), k(3300, { hips: -90, chest: -90, trunk: [8, 0], ...legs(165) }),
    ],
    ball: (t, at) => {
      const hand = (f: Figure): P3 => inPalm(f, 'right', BASEBALL);
      if (t < 1100) return inGlove(at(t), 'left');
      if (t <= 1880) { const f = at(t); return mixP(inGlove(f, 'left'), hand(f), Math.min(1, (t - 1100) / 60)); }
      const a = hand(at(1880));
      return t < 2050 ? fly(a, plus(a, plus(ahead(at(1880), 1.6), { x: 0, y: 0.05, z: 0 })), 1880, 2050, t) : null;
    },
  },
  bb_dribble: {
    view: 'front', keyAt: 700, lock: still(9999),
    keys: Array.from({ length: 9 }, (_, i) => k(i * 330, p('bb_dribble', '運球（正面）', i % 2 ? { rArm: [[30, 82], [24, 52], [44, 45], [46, 225], 0.15] } : { rArm: [[38, 74], [60, 34], [96, 34], [6, 34], 0.1] }), i === 0 ? '手在腰部高度，用手腕和手指往下壓' : undefined)),
    ball: (t, at) => { const u = ((t % 660) / 660), a = inPalm(at(Math.floor(t / 660) * 660 + (u < 0.35 ? u * 660 : u > 0.75 ? u * 660 : 230)), 'right', BB), q = u < 0.35 ? 0 : u > 0.75 ? 0 : 1 - Math.abs((u - 0.55) / 0.2); return { x: a.x, y: a.y * (1 - q) - 0.11 * q, z: a.z }; },
  },
  tt_forehand: {
    // 桌球沒有查到肩膀和骨盆差幾度的數字：角度是畫的，只照「骨盆先轉、肩膀再跟上」
    twist: [[200, 0, 0], [750, 23, 37], [860, 22, 38], [960, 9, 35], [1030, -3, 22], [1100, -10, 2], [1190, -18, -22], [1300, -22, -35], [1450, -22, -35]], top: { go: [860, 1100] },
    marks: { racket: 'right_wrist', bat: true }, turns: [{ from: 960, to: 1420, turn: ['rUpper', 'in'] }], slow: [880, 1320],
    view: 'front', keyAt: 1100, lock: still(9999), stand: true, table: { ahead: 0.62 }, ballIn: [900, 1200],
    // 球從對面斜斜過來，在桌上彈一下，往上彈到拍子；打回對角
    ball: (t, at) => {
      const f = at(1100), c = racketOf(f, 'right_wrist', true).c, on = (a: number, r: number, y: number): P3 => { const q = plus(c, plus(ahead(f, a), beside(f, r))); return { ...q, y: -y }; };
      const from = on(2.3, -0.95, 1.05), bounce = on(0.5, -0.2, TABLE + 0.03);
      return t < 480 ? null : t < 900 ? fly(from, bounce, 480, 900, t) : t < 1100 ? fly(bounce, c, 900, 1100, t) : t < 1500 ? fly(c, on(2.3, -0.95, TABLE + 0.03), 1100, 1500, t) : null;
    },
    keys: [
      k(0, p('tt_ready', '準備姿勢（正面）'), '準備'), k(200, p('tt_ready', '準備姿勢（正面）')), k(750, p('tt_forehand', '引拍'), '引拍'), k(880, p('tt_forehand', '引拍')),
      k(1100, { trunk: [18, 0], chest: 0, hips: -6, rArm: [[60, 30], [100, 10], [98, 32], [74, -46], 1], lArm: [[45, -30], [85, 0]], lLeg: [[40, -45], [8, -95]], rLeg: [[40, 45], [8, 95]] }, '擊球'),
      k(1300, p('tt_forehand', '收拍'), '收拍'), k(1450, p('tt_forehand', '收拍')), k(2100, p('tt_ready', '準備姿勢（正面）'), '回到準備'), k(2400, p('tt_ready', '準備姿勢（正面）')),
    ],
  },
  // 慢動作：髖、肩、手各差半秒以上，中間停一下讓人看清楚（要的就是這個停頓）
  kinetic_chain: {
    top: {}, view: 'front', keyAt: 1500, lock: still(9999), stand: true,
    keys: [
      k(0, p('kinetic_chain', '準備'), '準備'), k(700, p('kinetic_chain', '準備')), k(1350, p('kinetic_chain', '髖先轉'), '髖先轉'), k(1850, p('kinetic_chain', '髖先轉')),
      k(2500, p('kinetic_chain', '肩膀跟上'), '肩膀跟上'), k(2800, p('kinetic_chain', '肩膀跟上')), k(3350, p('kinetic_chain', '手最後出去'), '手最後出去'), k(4000, p('kinetic_chain', '手最後出去')),
      // 照原路轉回來：手先收、再轉。中間不放這一格，兩條腿會同時打直，人往上彈一下
      k(4500, p('kinetic_chain', '髖先轉', { chest: -50, turnHead: -35, rArm: [[92, 62], [160, 60], [150, 50], [90, 0], 0.45], lArm: [[70, -70], [100, -50], null, null, 0.35] }), '回到準備'), k(5000, p('kinetic_chain', '準備')), k(5400, p('kinetic_chain', '準備')),
    ],
  },
  twist_hips: { top: {}, view: 'front', keyAt: 1250, lock: still(9999), stand: true, keys: twist('twist_hips', 'hips', 42, '轉骨盆') },
  twist_shoulders: { top: {}, view: 'front', keyAt: 1250, lock: still(9999), keys: twist('twist_shoulders', 'chest', 45, '轉胸口') },
  vb_approach_side: approach('vb_approach_side', 'side', 6),
  vb_approach_front: approach('vb_approach_front', 'front', 14),
  vb_spike_jump: spikeMove(),
  // 拋球：擊球手先拉好 → 另一隻手伸直往上送，到肩膀的高度離手 → 球只比打得到的地方高一點 → 腳往前踏一步，在頭的前上方打到。
  // 離手到擊球 0.55 秒：球上去、再掉下來一點點就打（高度照自由落體算）。出處：docs/HOWTO-SOURCES.md
  vb_serve_over: {
    turns: [{ from: 1230, to: 1355, turn: ['rUpper', 'out'] }, { from: 1370, to: 1690, turn: ['rUpper', 'in'] }], slow: [1110, 1640],
    ballIn: [0, 1470], view: 'side', keyAt: SERVE_HIT,
    // 站著發飄球轉得比扣球少（J-STAGE 那篇只說比較小，沒有寫幾度，出處：docs/HOWTO-SOURCES.md）：畫最多約 27 度
    twist: [[TOSS, 22, 30], [1100, 22, 38], [1210, 15, 40], [1300, 3, 29], [1380, -5, 10], [SERVE_HIT, -8, -8], [1630, -12, -18], [1930, -8, -12]], top: { go: [1100, SERVE_HIT] },
    plant: [{ from: 0, to: 1290, foot: 'right' }, { from: 1290, to: 2700, foot: 'left' }],
    keys: [
      k(0, { hips: 12, chest: 16, turnHead: -14, ...strideLegs(-0.02, 0.88, [0.3, 0, 90], [0, 0, 90], 12), lArm: [[48, -6], [88, 14], [90, 14], [172, 180], 0.1], rArm: [[48, 10], [102, -14], [92, -14], [2, -10], 0.1] }, '準備'),
      // 手從身體側面往上舉，不要從臉前面經過
      k(210, { hips: 17, chest: 23, turnHead: -21, look: -2, ...strideLegs(-0.035, 0.878, [0.3, 0, 90], [0, 0, 90], 17), lArm: [[52, -4], [79, 6], [87, 6], [172, 180], 0.1], rArm: [[58, 96], [112, 62], [118, 70], [60, -20], 0.1] }),
      k(420, { hips: 22, chest: 30, turnHead: -28, look: -4, ...strideLegs(-0.05, 0.875, [0.3, 0, 90], [0, 0, 90], 22), lArm: [[56, -2], [70, -2], [84, -2], [172, 180], 0.1], rArm: [[100, 126], [158, 40], [165, 150], [108, 0], 0.1] }, '擊球手先舉到耳朵旁邊'),
      k(680, { hips: 22, chest: 30, turnHead: -28, look: -4, ...strideLegs(-0.06, 0.86, [0.3, 0, 90], [0, 0, 90], 22), lArm: [[40, -2], [46, -2], [70, -2], [172, 180], 0.1], rArm: [[102, 128], [160, 40], [165, 150], [108, 0], 0.1] }),
      k(TOSS, { hips: 22, chest: 30, turnHead: -28, look: -14, ...strideLegs(-0.01, 0.88, [0.3, 0, 90], [0, 0, 90], 22), lArm: [[102, -2], [102, -2], [96, -2], [172, 180], 0.05], rArm: [[102, 128], [160, 40], [165, 150], [108, 0], 0.1] }, '拋球：手到肩膀的高度就離手'),
      k(1080, { hips: 22, chest: 33, turnHead: -31, look: -30, ...strideLegs(0.08, 0.87, [0.44, 0.07, 84], [0, 0, 84], 22), lArm: [[130, -8], [128, -4], [118, -4], [160, 180], 0.1], rArm: [[105, 124], [166, 80], [158, 165], [113, -5], 0.1] }),
      k(1230, { hips: 20, chest: 36, turnHead: -34, look: -34, ...strideLegs(0.19, 0.86, [0.62, 0.02, 98], [0, 0, 72], 20), lArm: [[124, -16], [118, 0]], rArm: [[108, 120], [165, 120], [150, 170], [118, -10], 0.1] }, '拉弓，腳往前踏一步'),
      k(1350, { spine: -22, trunk: [3, 0], hips: 6, chest: 22, turnHead: -18, look: -32, ...strideLegs(0.29, 0.865, [0.62, 0, 90], [0, 0, 60], 6), lArm: [[80, -20], [85, -10]], rArm: [[118, 92], [118, 176], [104, 180], [150, -50], 0.1] }, '上臂外旋，手掌往後倒'),
      k(SERVE_HIT, { ...p('vb_serve_over', '擊球', { rArm: [[156, 40], [168, -24], [168, -14], [82, 0], 0.05] }), hips: -4, ...strideLegs(0.36, 0.875, [0.62, 0, 90], [0, 0, 48], -4) }, '擊球：上臂內旋，手腕固定'),
      k(1630, { spine: 10, trunk: [16, 0], hips: -12, chest: -16, turnHead: 12, ...strideLegs(0.44, 0.865, [0.62, 0, 90], [0.06, 0.01, 34], -12), lArm: [[35, -20], [55, 0]], rArm: [[95, -5], [100, -8], [100, -8], [40, 84], 0.1] }, '順勢揮下'),
      k(1930, { trunk: [12, 0], hips: -8, chest: -12, turnHead: 8, ...strideLegs(0.49, 0.865, [0.62, 0, 90], [0.26, 0.05, 60], -8), lArm: [[30, -20], [55, 0]], rArm: [[45, -10], [55, -10], [52, -12], [60, 130], 0.25] }),
      k(2500, { trunk: [4, 0], ...strideLegs(0.42, 0.885, [0.62, 0, 90], [0.4, 0, 90]) }),
    ],
    ball: (t, at) => {
      const rel = inPalm(at(TOSS), 'left', BB), hit = inPalm(at(SERVE_HIT), 'right', BB);
      return t < TOSS ? inPalm(at(t), 'left', BB) : t <= SERVE_HIT ? fly(rel, hit, TOSS, SERVE_HIT, t) : t < 1900 ? fly(hit, plus(hit, plus(ahead(at(SERVE_HIT), 2.2), { x: 0, y: 0.2, z: 0 })), SERVE_HIT, 1900, t) : null;
    },
  },
  vb_serve_under: {
    ballIn: [0, 1320], view: 'side', keyAt: 1250,
    keys: [
      k(0, p('vb_serve_under', '往後擺', { trunk: [10, 0], rArm: [[8, 90], [10, 0], null, [95, 0], 1] }), '準備'), k(250, p('vb_serve_under', '往後擺', { trunk: [10, 0], rArm: [[8, 90], [10, 0], null, [95, 0], 1] })),
      k(850, p('vb_serve_under', '往後擺'), '往後擺'), k(980, p('vb_serve_under', '往後擺')), k(1250, p('vb_serve_under', '擊球'), '擊球'),
      k(1520, p('vb_serve_under', '送出'), '送出'), k(1800, p('vb_serve_under', '送出')), k(2500, p('vb_serve_under', '送出', { rArm: [[20, 20], [25, 0], null, [112, -20], 0.8] })),
    ],
    ball: (t, at) => {
      const hold = inPalm(at(t), 'left', BB), hit = plus(at(1250).right_index, plus(ahead(at(1250), 0.12), { x: 0, y: -0.02, z: 0 })), from = inPalm(at(1100), 'left', BB);
      return t < 1100 ? hold : t <= 1250 ? { x: from.x + (hit.x - from.x) * ((t - 1100) / 150), y: from.y + (hit.y - from.y) * ((t - 1100) / 150), z: hit.z } : t < 1900 ? fly(hit, plus(hit, plus(ahead(at(1250), 2), { x: 0, y: -1.2, z: 0 })), 1250, 2100, t) : null;
    },
  },
  vb_set_height: setMove('vb_set_height', '接球'),
  volleyball_set: setMove('volleyball_set', '接球點'),
  volleyball_bump: {
    turns: [{ from: 380, to: 860, turn: ['rFore', 'out'] }],
    ballIn: [800, 1200], view: 'side', cam: 'oblique', keyAt: 1000, lock: still(9999),
    keys: [
      k(0, bumpReady, '準備'), k(250, bumpReady),
      k(650, p('volleyball_bump', '準備（側面）', bumpArms(40)), '手併攏伸直，手腕往下壓'), k(1000, p('volleyball_bump', '擊球（正面）', legs(145, 4)), '用腿往上送'),
      k(1250, p('volleyball_bump', '擊球（正面）', { ...legs(160, 4), ...bumpArms(74) })), k(1900, bumpReady), k(2300, bumpReady),
    ],
    ball: (t, at) => { const f = at(1000), a = above(midP(midP(f.left_elbow, f.left_wrist), midP(f.right_elbow, f.right_wrist)), 0.15); return t <= 1000 ? fly(plus(a, plus(ahead(f, 1.4), { x: 0, y: -0.9, z: 0 })), a, 200, 1000, Math.max(200, t)) : t < 2000 ? fly(a, plus(a, plus(ahead(f, 1.1), { x: 0, y: -0.4, z: 0 })), 1000, 2000, t) : null; },
  },
  track_crouch_start: {
    view: 'side', keyAt: 2900, signals: { marks: 0, set: 1500, signal: 3000 }, lock: [{ from: 0, to: 3080, parts: ['left_foot', 'right_foot', 'hands'] }],
    keys: [
      k(0, p('track_crouch_start', '各就位'), '各就位'), k(1500, p('track_crouch_start', '各就位')), k(2100, p('track_crouch_start', '預備'), '預備'), k(3050, p('track_crouch_start', '預備')),
      k(3500, { trunk: [58, 0], look: 45, hips: -7, lLeg: [[14, 180], [26, 180], [30, 0]], rLeg: [[70, 0], [70, 180], [15, 0]], lArm: [[70, 0], [110, 0], ...HALF], rArm: [[50, 180], [70, 180], [38, 180], [70, -60], 0.4] }, '出發'),
      k(3760, { trunk: [50, 0], look: 38, hips: -4, lLeg: [[30, 180], [70, 180], [0, 0]], rLeg: [[35, 0], [35, 180], [75, 0]], lArm: [[30, 0], [70, 0]], rArm: [[20, 0], [50, 0]] }),
      k(4000, { trunk: [45, 0], look: 32, hips: 7, rLeg: [[25, 180], [40, 180], [25, 0]], lLeg: [[72, 0], [50, 180], [45, 0]], lArm: [[45, 180], [70, 180]], rArm: [[65, 0], [105, 0]] }),
      k(4240, { trunk: [41, 0], look: 28, hips: 4, rLeg: [[25, 180], [75, 180], [5, 180]], lLeg: [[32, 0], [25, 180], [85, 0]], lArm: [[20, 0], [50, 0]], rArm: [[30, 0], [70, 0]] }),
      k(4500, { trunk: [36, 0], look: 24, hips: -7, lLeg: [[25, 180], [35, 180], [30, 0]], rLeg: [[70, 0], [45, 180], [50, 0]], lArm: [[65, 0], [105, 0]], rArm: [[45, 180], [70, 180]] }), k(5300, { trunk: [30, 0], look: 20, hips: -4, lLeg: [[10, 180], [30, 180], [48, 0]], rLeg: [[25, 0], [10, 180]], lArm: [[30, 0], [70, 0]], rArm: [[20, 180], [40, 0]] }),
    ],
  },
};

/** 只練助跑起跳（沒有球） */
function approach(id: 'vb_approach_side' | 'vb_approach_front', view: 'side' | 'front', spread: number): Move {
  const go = 400, off = go + OFF, swing = (deg: number): Pick<Pose, 'lArm' | 'rArm'> => ({ lArm: [[deg, -20], [deg + 10, -20]], rArm: [[deg, -20], [deg + 10, -20]] });
  return {
    view, keyAt: off, jump: [HOP(go), { from: off, to: off + AIR, vx: 0.6 }], lock: PLANTED(go), plant: PLANT(go),
    keys: [
      k(0, { trunk: [10, 0], ...strideLegs(0.03, 0.87, [0.15, 0, 90], [0.15, 0, 90]), lArm: [[12, -10], [42, 0]], rArm: [[12, 10], [42, 0]] }, '準備'), ...run(go), ...crouch(go, 0, spread),
      k(off - 10, { trunk: [8, -25], hips: 48, chest: 46, turnHead: -42, ...pushOff, ...swing(120) }), k(off + 240, p(id, '起跳'), '起跳'),
      ...spikeLand(off + AIR),
    ],
  };
}

/** 起跳扣球：舉球員把球舉出來，才開始助跑 */
function spikeMove(): Move {
  // 球離開舉球員的手（SET）→ 開始動（GO）→ 離地（UP）→ 打到球（HIT）
  const SET = 640, GO = SET + 80, UP = GO + OFF, HIT = UP + REACH, id = 'vb_spike_jump';
  const ready = (h: number, look: number): Pose => ({ trunk: [12, 0], look, ...strideLegs(0.04, h, [0.15, 0, 90], [0.15, 0, 90]), lArm: [[12, -12], [42, 0]], rArm: [[12, 12], [42, 0]] });
  const setLow: Pose = { trunk: [6, 0], ...legs(150, 10), lArm: [[35, -20], [110, 10]], rArm: [[35, 20], [110, -10]] };
  return {
    turns: [{ from: UP + 80, to: UP + 210, turn: ['rUpper', 'out'] }, { from: UP + 215, to: UP + 490, turn: ['rUpper', 'in'] }], slow: [UP, UP + 500],
    // 在空中拉弓到底約差 34 度，擊球時幾乎一樣（Coleman 量的是跳躍發球，扣球沒有查到度數，借用這一組）
    twist: [[UP - 10, 48, 52], [UP + 70, 40, 61], [UP + 135, 26, 59], [UP + 185, 13, 45], [UP + 235, 3, 22], [HIT, -4, -3], [HIT + 80, -7, -15], [HIT + 180, -5, -17], [UP + AIR + 30, 0, 0]], top: { go: [UP + 40, HIT] },
    ballIn: [HIT - 140, HIT + 20], view: 'side', keyAt: HIT, jump: [HOP(GO), { from: UP, to: UP + AIR, vx: 0.6 }], lock: PLANTED(GO), plant: PLANT(GO),
    keys: [
      k(0, ready(0.87, -12), '等球：看著舉球員'), k(420, ready(0.85, -14)), k(SET, ready(0.86, -18), '球舉出來了'), ...run(GO, -20), ...crouch(GO, -20),
      k(UP - 10, { trunk: [5, -20], hips: 48, chest: 52, turnHead: -46, look: -18, ...pushOff, lArm: [[140, -40], [150, -40]], rArm: [[130, 10], [150, 10]] }, '側身起跳，還沒轉正'),
      k(UP + 90, { spine: -16, trunk: [4, 180], hips: 42, chest: 60, turnHead: -52, look: -22, lLeg: [[8, 0], [48, 180], [20, 0]], rLeg: [[4, 180], [52, 180], [14, 0]], lArm: [[148, -50], [155, -50]], rArm: [[112, 88], [160, 40], [150, 60], [96, -20], 0.1] }),
      k(UP + 205, { spine: -28, trunk: [4, 180], hips: 20, chest: 42, turnHead: -36, look: -25, lLeg: [[8, 0], [50, 180], [18, 0]], rLeg: [[4, 180], [55, 180], [12, 0]], lArm: [[136, -36], [144, -36]], rArm: [[116, 92], [116, 176], [100, 180], [150, -50], 0.1] }, '拉弓：上臂外旋，手掌往後倒'),
      k(HIT, p(id, '最高點揮臂', { rArm: [[158, 52], [174, -30], [162, -10], [72, 0], 0.05] }), '最高點揮臂'),
      k(HIT + 80, { spine: 12, trunk: [9, 0], hips: -4, chest: -14, turnHead: 10, look: -10, lLeg: [[25, 0], [36, 180], [28, 0]], rLeg: [[18, 0], [41, 180], [24, 0]], lArm: [[88, 0], [100, 0]], rArm: [[146, -4], [138, -8], [80, -10], [40, 95], 0.1] }, '上臂內旋，手腕往下壓'),
      k(HIT + 180, { spine: 18, trunk: [14, 0], hips: -4, chest: -16, turnHead: 12, lLeg: [[25, 0], [30, 180], [40, 0]], rLeg: [[20, 0], [35, 180], [36, 0]], lArm: [[60, 0], [80, 0]], rArm: [[108, -8], [106, -14], [62, -20], [74, 86], 0.2] }),
      ...spikeLand(UP + AIR),
    ],
    // 右手扣球手從左邊上：舉球員在他的右手邊、同一側的球網前，面向他。身體側開就是面向舉球員
    // 網畫 2.05 公尺，比正式比賽低：火柴人約 166 公分、跳 36 公分，正式的高度打不過去
    net: { ahead: 1.25, top: 2.05 },
    mate: {
      name: '舉球員', ahead: 0.75, right: 2.6, turn: 90, lock: still(9999),
      keys: [k(0, setLow), k(180, setLow), k(420, p('volleyball_set', '接球點')), k(SET, p('volleyball_set', '推出', { lArm: [[170, -90], [175, -90], [168, 180], [100, 0], 0.1], rArm: [[170, 90], [175, 90], [168, 180], [100, 0], 0.1] })), k(780, p('volleyball_set', '推出')), k(960, p('volleyball_set', '推出')), k(1300, { trunk: [3, 0], ...legs(160, 8), look: -14, lArm: [[74, -14], [92, 6]], rArm: [[74, 14], [92, -6]] }), k(1700, { trunk: [3, 0], ...legs(165, 8), look: -10, lArm: [[12, -30], [26, 0]], rArm: [[12, 30], [26, 0]] })],
    },
    ball: (t, at, mate) => {
      const hold = (q: number): P3 => above(inHands(mate(q)), 0.1), hit = inPalm(at(HIT), 'right', BB), got = hold(420);
      if (t < 420) return fly(plus(got, plus(ahead(at(0), -1.6), { x: 0, y: -1, z: 0 })), got, 0, 420, t);
      if (t <= SET) return hold(t);
      return t <= HIT ? fly(hold(SET), hit, SET, HIT, t) : t < HIT + 160 ? fly(hit, plus(hit, plus(ahead(at(HIT), 2), { x: 0, y: 0.28, z: 0 })), HIT, HIT + 180, t) : null;
    },
  };
}

/** 上手傳球、舉球：額前接 → 用腿往上推 */
function setMove(id: 'vb_set_height' | 'volleyball_set', catchName: string): Move {
  const low: Pose = { trunk: [6, 0], ...legs(150, 10), lArm: [[35, -20], [110, 10]], rArm: [[35, 20], [110, -10]] };
  // 舉球高度是自己連續往上舉：開頭球就在最高點，直直落下來，比別人傳過來早 0.26 秒碰到
  const self = id === 'vb_set_height', c = self ? 540 : 800, out = c + 400, drift = self ? 0.08 : 0.4;
  return {
    // 舉球高度要看得到球的最高點；上手傳球不用
    ...(self ? {} : { ballIn: [500, 1400] as [number, number] }),
    view: 'front', keyAt: out, lock: still(9999),
    keys: [k(0, low, '準備'), k(self ? 80 : 250, low), k(c, p(id, catchName), '額前接球'), k(c + 150, p(id, catchName)), k(out, p(id, '推出', { lArm: [[170, -90], [175, -90], [168, 180], [100, 0], 0.1], rArm: [[170, 90], [175, 90], [168, 180], [100, 0], 0.1] }), '用腿往上推'), k(out + 160, p(id, '推出'), '手腕往前撥'), k(out + 350, p(id, '推出')), k(out + 1100, low), k(out + 1500, low)],
    ball: (t, at) => {
      const a = above(inHands(at(Math.min(Math.max(t, c), out))), 0.1), up = above(inHands(at(out)), 0.1), start = above(inHands(at(c)), 0.1);
      // 從靜止掉 0.54 秒 = 1.43 公尺
      if (t < c) return fly({ ...start, x: start.x + (self ? drift : 0.5), y: start.y - (self ? 1.43 : 1) }, start, 0, c, t);
      return t <= out ? a : t < out + 1050 ? fly(up, { ...up, x: up.x - drift }, out, out + 1050, t) : null;
    },
  };
}
// 球照動作畫：排球、籃球、棒球的顏色和縫線不一樣
for (const [id, m] of Object.entries(DEMO_MOVES)) if (m.ball) m.ballKind = ballKindOf(id);
// 揮臂、揮拍的動作：揮得很快那一段，後面畫一條黃色弧線
for (const id of ['bd_clear', 'bd_overhead', 'tt_forehand']) DEMO_MOVES[id].trail = 'racket';
for (const id of ['vb_spike_jump', 'vb_serve_over', 'vb_serve_under', 'bs_pitch']) DEMO_MOVES[id].trail = 'right_hand';
// 準備姿勢停著時：腳跟不黏在地上，左右換重心
for (const [id, side, dip, every] of [['basketball_defense', 0.035, 0.02, 800], ['bd_ready', 0.03, 0.02, 720], ['tt_ready', 0.028, 0.018, 720]] as const) DEMO_MOVES[id].idle = { side, dip, every };
