// 負責：「怎麼做」的火柴人示意圖。用「每一段身體朝哪個方向」組出 33 個關鍵點（世界座標，公尺，髖部中心為原點，y 朝下），
//   再畫成 SVG。同一組座標也可以交給系統的量法（rules/metrics.ts）量，確認圖上的姿勢真的符合動作的目標（見 howToPoses.test.ts）。
// 不負責：每個動作要畫什麼姿勢（ui/howToPoses.ts）、對話框排版（ui/howTo.ts）。
//
// 座標和 MediaPipe 的世界座標一樣：x 朝畫面右、y 朝下、z 朝遠離鏡頭。畫圖時直接把 x、y 投影到畫面（正投影，看不到 z）。
// 這是示意，不是真人的量測：身體比例用一般高中生的大約長度，不代表任何一個人。

import type { Vec3 } from '../kinematics';
import { LANDMARK_NAMES, type LandmarkName } from '../pose/landmarks';
import type { PoseFrame } from '../rules/metrics';
import { html, type SafeHtml } from './html';

/** 一段身體的方向：[離正下方幾度（0 = 往下、90 = 水平、180 = 往上）, 水平方位（0 = 身體正前方、90 = 身體右側、-90 = 左側、180 = 後方）] */
export type Dir = readonly [number, number];
/** 手臂：[上臂, 前臂, 手掌]（手掌省略 = 順著前臂）；腳：[大腿, 小腿, 腳掌]（腳掌省略 = 平放、朝前） */
export type Arm = readonly [Dir, Dir, Dir?];
export type Leg = readonly [Dir, Dir, Dir?];

/** 從哪個方向看：側面（面向右）、側面（面向左）、正面（面向鏡頭）、背面、斜 45 度（面向右前方） */
export type View = 'side' | 'sideL' | 'front' | 'back' | 'oblique' | 'rearOblique';
export const VIEW_YAW: Record<View, number> = { side: 0, sideL: 180, front: -90, back: 90, oblique: -45, rearOblique: 45 };

export interface PoseSpec {
  view: View;
  /** 面向哪裡（度）；有寫就不看 view。標準示範換角度看時用 */
  yaw?: number;
  /** 上身：[離垂直幾度（往前傾為正）, 傾向哪個方位]；省略 = 站直 */
  trunk?: Dir;
  /** 骨盆、胸口各自相對面向轉幾度（往身體右側為正）：轉髖、轉肩用 */
  hips?: number;
  chest?: number;
  /** 低頭幾度（抬頭為負）、頭往右轉幾度 */
  look?: number;
  turnHead?: number;
  lArm?: Arm; rArm?: Arm;
  lLeg?: Leg; rLeg?: Leg;
  /** 離地多高（公尺）：跳起來的時候 */
  air?: number;
  /** 往畫面右邊移多少（公尺）：一張圖裡有兩個人時 */
  dx?: number;
}

const U: Vec3 = { x: 0, y: -1, z: 0 }; // 朝上
const D: Vec3 = { x: 0, y: 1, z: 0 }; // 朝下
const RAD = Math.PI / 180;
const add = (...v: Vec3[]): Vec3 => v.reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }), { x: 0, y: 0, z: 0 });
const mul = (v: Vec3, k: number): Vec3 => ({ x: v.x * k, y: v.y * k, z: v.z * k });
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const horiz = (deg: number): Vec3 => ({ x: Math.cos(deg * RAD), y: 0, z: Math.sin(deg * RAD) });

/** 一個身體的「前」「右」：右 = 前 × 上（右手座標系，x 右、y 下、z 遠離鏡頭） */
interface Frame { f: Vec3; r: Vec3 }
const frameAt = (yaw: number): Frame => { const f = horiz(yaw); return { f, r: cross(f, U) }; };
// 注意：horiz 的角度變大是往身體「左」轉（z 朝遠離鏡頭），所以「往右轉幾度」要用減的
/** 方向（離正下方 down 度、方位 az 度）→ 單位向量 */
function dir(fr: Frame, [down, az]: Dir): Vec3 {
  const h = add(mul(fr.f, Math.cos(az * RAD)), mul(fr.r, Math.sin(az * RAD)));
  return add(mul(D, Math.cos(down * RAD)), mul(h, Math.sin(down * RAD)));
}

/**
 * 身體各段的長度（公尺）：照一般人體比例表（Drillis & Contini）換算成身高約 170 公分的人。
 * 手舉過頭時肩膀會跟著抬高（肩胛骨上提），最多抬 6 公分；不然「手伸直舉到最高」會比真人矮一截。
 */
export const LEN = { hip: 0.11, shoulder: 0.19, trunk: 0.49, neck: 0.19, upper: 0.31, fore: 0.25, hand: 0.08, thigh: 0.42, shank: 0.42, toe: 0.15, heel: 0.05, sole: 0.066, lift: 0.06 };
/** 手自然垂下：離身體一點點（往外 6 度），手肘微彎；貼死在身體旁邊看起來像機器人 */
export const HANG_L: Arm = [[6, -90], [9, -60]];
export const HANG_R: Arm = [[6, 90], [9, 60]];
export const STAND_L: Leg = [[0, -4], [0, 0]];
export const STAND_R: Leg = [[0, 4], [0, 0]];

export type Figure = Record<LandmarkName, Vec3> & { head: Vec3; ground: number };

/** 照姿勢組出 33 個關鍵點。ground = 地面的 y（腳最低的地方；跳起來時再往下 air） */
export function buildFigure(p: PoseSpec): Figure {
  const yaw = p.yaw ?? VIEW_YAW[p.view];
  const pel = frameAt(yaw - (p.hips ?? 0)), sh = frameAt(yaw - (p.chest ?? 0));
  const o: Partial<Figure> = {};
  const midHip: Vec3 = { x: 0, y: 0, z: 0 };
  o.left_hip = add(midHip, mul(pel.r, -LEN.hip)); o.right_hip = add(midHip, mul(pel.r, LEN.hip));
  const [lean, leanAz] = p.trunk ?? [0, 0];
  const trunkDir = dir(pel, [180 - lean, leanAz]);
  const midSh = add(midHip, mul(trunkDir, LEN.trunk));
  o.left_shoulder = add(midSh, mul(sh.r, -LEN.shoulder)); o.right_shoulder = add(midSh, mul(sh.r, LEN.shoulder));
  // 頭：脖子跟著上身；臉朝胸口的前方，再低頭、轉頭
  const head = add(midSh, mul(trunkDir, LEN.neck));
  const hf = frameAt(yaw - (p.chest ?? 0) - (p.turnHead ?? 0));
  const face = dir(hf, [90 - (p.look ?? 0), 0]);
  o.nose = add(head, mul(face, 0.09), mul(U, -0.01));
  const eye = (s: number, k: number) => add(head, mul(face, 0.075), mul(hf.r, s * k), mul(U, 0.02));
  o.left_eye_inner = eye(-1, 0.02); o.left_eye = eye(-1, 0.035); o.left_eye_outer = eye(-1, 0.05);
  o.right_eye_inner = eye(1, 0.02); o.right_eye = eye(1, 0.035); o.right_eye_outer = eye(1, 0.05);
  o.left_ear = add(head, mul(hf.r, -0.075), mul(face, -0.01)); o.right_ear = add(head, mul(hf.r, 0.075), mul(face, -0.01));
  o.mouth_left = add(o.nose, mul(U, -0.035), mul(hf.r, -0.025)); o.mouth_right = add(o.nose, mul(U, -0.035), mul(hf.r, 0.025));
  // 手臂
  for (const [side, arm] of [['left', p.lArm ?? HANG_L], ['right', p.rArm ?? HANG_R]] as const) {
    const up = dir(sh, arm[0]), fo = dir(sh, arm[1]), hd = arm[2] ? dir(sh, arm[2]) : fo;
    const s = add(o[`${side}_shoulder`]!, mul(U, LEN.lift * Math.max(0, (arm[0][0] - 90) / 90)));
    const el = add(s, mul(up, LEN.upper)), wr = add(el, mul(fo, LEN.fore));
    const k = side === 'left' ? -1 : 1;
    o[`${side}_shoulder`] = s; o[`${side}_elbow`] = el; o[`${side}_wrist`] = wr;
    o[`${side}_index`] = add(wr, mul(hd, LEN.hand));
    o[`${side}_pinky`] = add(wr, mul(hd, LEN.hand * 0.8), mul(sh.r, 0.02 * k));
    o[`${side}_thumb`] = add(wr, mul(hd, LEN.hand * 0.5), mul(sh.r, -0.02 * k));
  }
  // 腳
  for (const [side, leg] of [['left', p.lLeg ?? STAND_L], ['right', p.rLeg ?? STAND_R]] as const) {
    const h = o[`${side}_hip`]!, kn = add(h, mul(dir(pel, leg[0]), LEN.thigh)), an = add(kn, mul(dir(pel, leg[1]), LEN.shank));
    // 腳掌：省略時平放、腳尖稍微朝外；有給方向時照方向（例如踮腳、腳尖撐地）
    const toe = leg[2] ? dir(pel, leg[2]) : dir(pel, [90, side === 'left' ? -8 : 8]);
    const sole = leg[2] ? { x: 0, y: 0, z: 0 } : mul(D, LEN.sole);
    o[`${side}_knee`] = kn; o[`${side}_ankle`] = an;
    o[`${side}_heel`] = add(an, mul(toe, -LEN.heel), sole);
    o[`${side}_foot_index`] = add(an, mul(toe, LEN.toe), sole);
  }
  // 地面固定在 y = 0：身體最低的地方踩在地上（跳起來時離地 air）；兩個人的圖才能站在同一條地面上
  const dx = p.dx ?? 0, low = Math.max(...LANDMARK_NAMES.map((n) => o[n]!.y)) + (p.air ?? 0);
  const move = (v: Vec3): Vec3 => ({ x: v.x + dx, y: v.y - low, z: v.z });
  const pts = Object.fromEntries((Object.entries(o) as [string, Vec3][]).map(([k, v]) => [k, move(v)])) as Record<LandmarkName, Vec3>;
  return { ...pts, head: move(head), ground: 0 };
}

/**
 * 給系統的量法用：世界座標＋畫面座標（假裝鏡頭橫放、拍到 4 公尺寬，地面在畫面高度 90% 的地方）。
 * visibility 照真的鏡頭的樣子：近的一側 1、遠的一側 0.85（best_ 點會選近的那邊）；臉背對鏡頭時臉上的點 0.2。
 * 兩個人時（接力），第一個人放在 world，每個人另外照 roles 放進 people。
 */
export function toPoseFrame(figs: Figure | Figure[], roles: string[] = [], hand: 'right' | 'left' = 'right'): PoseFrame {
  const list = Array.isArray(figs) ? figs : [figs];
  const W = 4, H = W * 9 / 16;
  const one = (fig: Figure) => {
    const world = LANDMARK_NAMES.map((n) => fig[n]);
    const zMid = (fig.left_hip.z + fig.right_hip.z) / 2, away = fig.nose.z > fig.head.z + 0.03;
    const visibility = world.map((v, i) => (i <= 10 && away ? 0.2 : v.z > zMid + 0.03 ? 0.85 : 1));
    const image = world.map((v) => ({ x: 0.5 + v.x / W, y: 0.9 + v.y / H, z: v.z / W }));
    return { world, visibility, image };
  };
  const first = one(list[0]);
  const people = roles.length ? Object.fromEntries(roles.map((r, i) => [r, one(list[i])])) : undefined;
  return { ...first, people, hand, aspect: 16 / 9, scale: { pxPerHeight: 720 / H * 1.65, videoW: 1280, videoH: 720 } };
}

/** 三個點的夾角（度），畫角度弧線時標的數字 */
function angleAt(a: Vec3, b: Vec3, c: Vec3): number {
  const u = add(a, mul(b, -1)), v = add(c, mul(b, -1));
  const n = Math.hypot(u.x, u.y, u.z) * Math.hypot(v.x, v.y, v.z);
  return n ? Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y + u.z * v.z) / n))) / RAD : 0;
}

// ── 畫圖 ──────────────────────────────────────────────

/** 身體的段落：畫圖、標顏色用（上身、頭、上臂、前臂連手、大腿、小腿、腳） */
export type Part = 'trunk' | 'head' | 'lUpper' | 'lFore' | 'rUpper' | 'rFore' | 'lThigh' | 'lShank' | 'lFoot' | 'rThigh' | 'rShank' | 'rFoot';

/** 圖上的標示：hi = 這張圖要看的部位（標顏色）；arc = 角度（標度數）；line = 虛線（例：肩膀到腳踝一直線）；vert = 從這點往上的垂直虛線；ball、racket、baton = 器材 */
export interface Marks {
  hi?: Part[];
  arc?: [LandmarkName, LandmarkName, LandmarkName][];
  line?: [LandmarkName, LandmarkName][];
  vert?: LandmarkName | 'midHip';
  /** 上身前傾：髖部往上的垂直虛線，和上身之間畫角度 */
  lean?: boolean;
  ball?: { at: LandmarkName | 'head'; dx?: number; dy?: number; r?: number };
  racket?: LandmarkName;
  /** 接力棒：[第幾個人, 哪隻手腕] */
  baton?: [number, LandmarkName];
  /** false = 只標 arc、lean 指定的角度，不自動補 */
  auto?: false;
}

const r2 = (n: number) => Math.round(n * 1000) / 1000;
type P2 = { x: number; y: number; z: number };

type PtName = LandmarkName | 'midSh' | 'midHip' | 'head';
const pt = (f: Figure, n: PtName): P2 =>
  n === 'midSh' ? mid(f.left_shoulder, f.right_shoulder) : n === 'midHip' ? mid(f.left_hip, f.right_hip) : n === 'head' ? f.head : f[n];
const ballAt = (figs: Figure[], b: NonNullable<Marks['ball']>) => { const p = pt(figs[0], b.at); return { x: p.x + (b.dx ?? 0), y: p.y + (b.dy ?? 0), r: b.r ?? 0.11 }; };

/** 一張圖佔的範圍（公尺）：左右、從地面往上多高。身體、頭、球拍、球都算進去 */
function extent(figs: Figure[], marks: Marks): { minX: number; maxX: number; top: number } {
  const xs: number[] = [], ys: number[] = [];
  for (const f of figs) {
    for (const n of LANDMARK_NAMES) { xs.push(f[n].x); ys.push(f[n].y); }
    xs.push(f.head.x - HEAD_DRAW, f.head.x + HEAD_DRAW); ys.push(f.head.y - HEAD_DRAW);
    if (marks.racket) for (const p of racketPts(f, marks.racket)) { xs.push(p.x); ys.push(p.y - 0.1); }
  }
  if (marks.ball) { const b = ballAt(figs, marks.ball); xs.push(b.x - b.r, b.x + b.r); ys.push(b.y - b.r); }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), top: figs[0].ground - Math.min(...ys) };
}

/** 同一個動作的幾張圖要用同一個比例：取最高的那張再留一點空間（度數、器材） */
export function sharedTop(sets: { figs: Figure[]; marks?: Marks }[]): number {
  return Math.max(...sets.map((s) => extent(s.figs, s.marks ?? {}).top)) + 0.14;
}

/** 橫的圖（伏地挺身、棒式、起跑）：寬比高多 30% 以上，卡片改成圖在上、字在下 */
export function isWide(figs: Figure[], marks: Marks = {}, top = 2.3): boolean {
  const e = extent(figs, marks);
  return e.maxX - e.minX + 0.44 > (top + 0.08) * 1.3;
}

/** 畫出來的頭比關鍵點用的頭大一點：像標誌上的人形，頭大一點比較親切、好認 */
const HEAD_DRAW = 0.11;
/** 手腳外面那一圈縫的寬度：手臂擋在身體前面、兩腳交叉時，看得出哪一段在前面 */
const GAP = 0.045;
/** 上身那一塊的圓角（外框線的粗細，公尺） */
const TORSO_ROUND = 0.1;
/** 把 a 往 c 拉近 d 公尺（肩膀往內收，畫出來的肩寬才不會比真人寬） */
const toward = (a: Vec3, c: Vec3, d: number): Vec3 => { const v = add(a, mul(c, -1)), n = Math.hypot(v.x, v.y, v.z); return n ? add(c, mul(v, Math.max(0, n - d) / n)) : a; };
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, mul(add(b, mul(a, -1)), t));
const unit = (v: Vec3): Vec3 => { const n = Math.hypot(v.x, v.y, v.z) || 1; return mul(v, 1 / n); };
/** 身體的「前面」：脊椎往上 × 左右方向（左 → 右）。胸口往前凸、屁股往後凸用 */
const forwardOf = (l: Vec3, r: Vec3, hip: Vec3, sh: Vec3): Vec3 => unit(cross(unit(add(sh, mul(hip, -1))), unit(add(r, mul(l, -1)))));

/** 身體輪廓上的一個圓：圓心 p、半徑 r（公尺）。一串圓用外公切線接起來，就是一段有粗細變化的手腳 */
type Knot = { p: P2; r: number; j?: boolean };
const f2 = (p: { x: number; y: number }) => `${r2(p.x)} ${r2(p.y)}`;
/** 一個圓（和 capsule 同一個繞行方向，疊在一起時不會互相挖空） */
const circlePath = (k: Knot) => `M${f2({ x: k.p.x + k.r, y: k.p.y })}A${r2(k.r)} ${r2(k.r)} 0 1 0 ${f2({ x: k.p.x - k.r, y: k.p.y })}A${r2(k.r)} ${r2(k.r)} 0 1 0 ${f2({ x: k.p.x + k.r, y: k.p.y })}Z`;
/** 兩個圓和它們的兩條外公切線圍成的形狀（一頭粗一頭細的膠囊） */
function capsule(a: Knot, b: Knot): string {
  const dx = b.p.x - a.p.x, dy = b.p.y - a.p.y, d = Math.hypot(dx, dy);
  if (d <= Math.abs(a.r - b.r) + 1e-4) return circlePath(a.r >= b.r ? a : b); // 一個圓整個在另一個裡面（這段朝著鏡頭）
  const ux = dx / d, uy = dy / d, nx = -uy, ny = ux, c = (a.r - b.r) / d, s = Math.sqrt(1 - c * c);
  const at = (k: Knot, sg: number) => ({ x: k.p.x + k.r * (c * ux + sg * s * nx), y: k.p.y + k.r * (c * uy + sg * s * ny) });
  // 從 a 沿一邊到 b、繞過 b 的外側、沿另一邊回到 a、繞過 a 的外側；兩端的弧繞的角度分別是 2θ 和 360°−2θ
  const big = c < 0 ? 1 : 0;
  return `M${f2(at(a, 1))}L${f2(at(b, 1))}A${r2(b.r)} ${r2(b.r)} 0 ${big} 0 ${f2(at(b, -1))}L${f2(at(a, -1))}A${r2(a.r)} ${r2(a.r)} 0 ${1 - big} 0 ${f2(at(a, 1))}Z`;
}
const knotPath = (ks: Knot[]) => (ks.length === 1 ? circlePath(ks[0]) : ks.slice(1).map((k, i) => capsule(ks[i], k)).join(''));

type LimbPart = Exclude<Part, 'trunk' | 'head'>;
/**
 * 手腳每一段的輪廓（半徑，公尺）：大腿靠髖部最粗、小腿上段有小腿肚、前臂往手腕變細，
 * 手是一個圓（握拳的大小），腳是鞋子的形狀（腳跟高、腳尖低，踩在地面上，不會陷進地面線）。
 */
function knotsOf(f: Figure, k: LimbPart): Knot[] {
  const side = k[0] === 'l' ? 'left' : 'right', P = (n: string) => f[`${side}_${n}` as LandmarkName];
  const along = (a: P2, b: P2, prof: [number, number][]): Knot[] => prof.map(([t, r]) => ({ p: lerp(a, b, t), r, j: t === 0 || t === 1 }));
  switch (k.slice(1)) {
    case 'Upper': return along(P('shoulder'), P('elbow'), [[0, 0.052], [1, 0.04]]);
    case 'Fore': return [...along(P('elbow'), P('wrist'), [[0, 0.04], [0.3, 0.043], [1, 0.03]]), { p: lerp(P('wrist'), P('index'), 0.5), r: 0.043, j: true }];
    case 'Thigh': return along(P('hip'), P('knee'), [[0, 0.075], [0.35, 0.068], [1, 0.05]]);
    case 'Shank': return along(P('knee'), P('ankle'), [[0, 0.05], [0.25, 0.056], [1, 0.033]]);
    default: {
      // 腳：從腳踝接到腳跟，再到腳尖。腳底那條線往腳踝那一側推一個半徑，鞋底剛好貼著地面
      const an = P('ankle'), he = P('heel'), to = P('foot_index');
      const vx = to.x - he.x, vy = to.y - he.y, L = Math.hypot(vx, vy);
      let n = L > 0.02 ? { x: -vy / L, y: vx / L } : { x: 0, y: -1 };
      if (L > 0.02 && n.x * (an.x - he.x) + n.y * (an.y - he.y) < 0) n = { x: -n.x, y: -n.y };
      const lift = (p: P2, d: number): P2 => ({ x: p.x + n.x * d, y: p.y + n.y * d, z: p.z });
      return [{ p: an, r: 0.033, j: true }, { p: lift(he, 0.037), r: 0.037, j: true }, { p: lift(to, 0.026), r: 0.026, j: true }];
    }
  }
}

/** 一隻手或一隻腳：從軀幹往外的幾段，畫的時候整隻一起畫（關節不會被縫切開） */
const CHAINS: LimbPart[][] = [['lUpper', 'lFore'], ['rUpper', 'rFore'], ['lThigh', 'lShank', 'lFoot'], ['rThigh', 'rShank', 'rFoot']];

/** 要標度數的角度：三個點，b 是關節。key 用來去掉重複的（左右兩邊在圖上疊在一起時只標近的那一邊） */
type ArcMark = { a: P2; b: P2; c: P2; R: number; key: string; z: number; lean?: boolean; ref?: boolean; lat?: Vec3 };
/** 去掉左右方向（lat）的分量再量夾角：髖的角度要看身體側面那個平面。肩膀比髖寬，直接用 3D 量，一直線的身體會量成 170 度 */
function angleIn(a: P2, b: P2, c: P2, lat?: Vec3): number {
  if (!lat) return angleAt(a, b, c);
  const flat = (p: P2) => { const v = add(p, mul(b, -1)), k = v.x * lat.x + v.y * lat.y + v.z * lat.z; return add(b, add(v, mul(lat, -k))); };
  return angleAt(flat(a), b, flat(c));
}
/** 身體的左右方向（單位向量，左髖 → 右髖） */
const latOf = (f: Figure): Vec3 => { const v = add(f.right_hip, mul(f.left_hip, -1)), n = Math.hypot(v.x, v.y, v.z) || 1; return mul(v, 1 / n); };
const SIDE = { l: 'left', r: 'right' } as const;
/** 標了顏色的部位，旁邊的關節也自動標度數：膝、肘、髖（上身和大腿都標了顏色時）、肩（上臂標了顏色、手舉起來 60 度以上時） */
const AUTO: { key: string; pts: (s: 'left' | 'right') => [LandmarkName, LandmarkName, LandmarkName]; when: (hi: Set<Part>, p: 'l' | 'r') => boolean; min?: number }[] = [
  { key: 'knee', pts: (s) => [`${s}_hip`, `${s}_knee`, `${s}_ankle`], when: (hi, p) => hi.has(`${p}Thigh`) || hi.has(`${p}Shank`) },
  { key: 'elbow', pts: (s) => [`${s}_shoulder`, `${s}_elbow`, `${s}_wrist`], when: (hi, p) => hi.has(`${p}Upper`) || hi.has(`${p}Fore`) },
  { key: 'hip', pts: (s) => [`${s}_shoulder`, `${s}_hip`, `${s}_knee`], when: (hi, p) => hi.has('trunk') && hi.has(`${p}Thigh`) },
  { key: 'shoulder', pts: (s) => [`${s}_hip`, `${s}_shoulder`, `${s}_elbow`], when: (hi, p) => hi.has(`${p}Upper`), min: 60 },
];
/** 弧線的半徑（公尺）：上臂短，肩、肘的弧線畫小一點，兩個扇形才不會疊在一起 */
const RADIUS: Record<string, number> = { knee: 0.18, hip: 0.18, elbow: 0.145, shoulder: 0.145 };
/** 平面上量到的夾角（度） */
function angle2(a: P2, b: P2, c: P2): number {
  const u = { x: a.x - b.x, y: a.y - b.y }, v = { x: c.x - b.x, y: c.y - b.y }, n = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
  return n ? Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / n))) / RAD : 0;
}
/** 標籤寫的度數：圖上畫出來的角度，取到 5 度 */
const labelOf = (m: { a: P2; b: P2; c: P2 }): number => Math.round(angle2(m.a, m.b, m.c) / 5) * 5;
/**
 * 這個角度能不能標：拿量角器量圖，和標的數字要一樣（差 1.5 度以內）；身體真的角度也要一樣（差 2.5 度以內）。
 * 關節往鏡頭方向彎時（例：正面看蹲下的膝蓋），圖上的角度和真的不一樣，標哪一個都會騙人，所以不標。
 */
const DRAWN_TOL = 1.5, REAL_TOL = 2.5;
function faithful(a: P2, b: P2, c: P2, lat?: Vec3): boolean {
  const flat = (p: P2, q: P2) => Math.hypot(p.x - q.x, p.y - q.y) / (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) || 1);
  const t = labelOf({ a, b, c });
  return Math.abs(angle2(a, b, c) - t) <= DRAWN_TOL && Math.abs(angleIn(a, b, c, lat) - t) <= REAL_TOL && flat(a, b) > 0.75 && flat(c, b) > 0.75;
}

/**
 * 這張圖要標哪些角度，最多 3 個（兩個人時每人 2 個）：
 *   1. marks 指定的；2. 上身前傾（直立的姿勢才標，趴著、撐地時沒有意義）；3. 標了顏色的部位旁邊的關節；
 *   4. 沒標顏色、但明顯彎曲（150 度以下）的膝蓋，用灰色當參考（膝蓋彎多少是大部分運動姿勢的重點）
 * 打直（165 度以上）的只標髖（身體一直線）或手肘（手臂伸直），而且一張圖只標一個：站著時膝蓋本來就是直的，標了是雜訊
 */
function pickArcs(f: Figure, marks: Marks, hi: Set<Part>, max: number): ArcMark[] {
  const out: ArcMark[] = [];
  const has = (b: P2) => out.some((m) => Math.hypot(m.b.x - b.x, m.b.y - b.y) < 0.1);
  const lat = latOf(f), side = Math.abs(lat.z) > 0.95;
  // 髖、（側面看時的）肩：看身體側面那個平面的角度；肩膀比髖寬，不然手臂前舉 90 度會量成 88 度
  const latFor = (b: string) => (/hip$/.test(b) || (side && /shoulder$/.test(b)) ? lat : undefined);
  for (const [a, b, c] of marks.arc ?? []) if (faithful(f[a], f[b], f[c], latFor(b))) out.push({ a: f[a], b: f[b], c: f[c], R: RADIUS[b.replace(/^\w+?_/, '')], key: b, z: f[b].z, lat: latFor(b) });
  const hp = pt(f, 'midHip'), sp = pt(f, 'midSh'), up = { ...hp, y: hp.y - 0.6 };
  // 上身前傾：指定了 lean，或上身標了顏色、側面看得出前傾（8 度以上）
  const leanDeg = angleAt(up, hp, sp);
  if (marks.lean || (marks.auto !== false && hi.has('trunk') && leanDeg >= 8 && leanDeg <= 60 && faithful(up, hp, sp))) out.push({ a: up, b: hp, c: sp, R: 0.32, key: 'lean', z: hp.z, lean: true });
  const auto: ArcMark[] = [];
  if (marks.auto !== false) for (const j of AUTO) for (const p of ['l', 'r'] as const) {
    // 肩：手臂和軀幹的夾角。用「和脊椎平行」的線當基準（肩膀比髖寬，用同側的髖當基準，手臂側平舉會變成 99 度）
    const [a, b, c] = j.pts(SIDE[p]), B = f[b], C = f[c], A = j.key === 'shoulder' ? add(B, hp, mul(sp, -1)) : f[a], L = latFor(j.key), deg = angleIn(A, B, C, L);
    // 沒標顏色的膝蓋、手肘：明顯彎曲才當參考
    const ref = !j.when(hi, p);
    if (ref && !(j.key === 'knee' && deg <= 150)) continue;
    if (deg >= 165 && j.key !== 'hip' && j.key !== 'elbow') continue;
    if (!faithful(A, B, C, L) || deg < (j.min ?? 0)) continue;
    // 左右兩邊在圖上疊在一起（側面看），只留近的那一邊
    const twin = auto.find((m) => m.key === j.key && Math.hypot(m.b.x - B.x, m.b.y - B.y) < 0.3);
    if (twin) { if (B.z < twin.z && (ref || !twin.ref)) auto.splice(auto.indexOf(twin), 1); else continue; }
    auto.push({ a: A, b: B, c: C, R: RADIUS[j.key], key: j.key, z: B.z, ref, lat: L });
  }
  auto.sort((x, y) => Number(x.ref ?? false) - Number(y.ref ?? false)); // 標了顏色的先
  const straight = (m: ArcMark) => angleIn(m.a, m.b, m.c, m.lat) >= 165;
  const keepStraight = out.some(straight) ? undefined : auto.filter(straight).sort((x, y) => Number(y.key === 'hip') - Number(x.key === 'hip'))[0];
  auto.splice(0, auto.length, ...auto.filter((m) => !straight(m) || m === keepStraight));
  for (const m of auto) if (out.length < max && !has(m.b) && !(m.key === 'hip' && out.some((o) => o.lean))) out.push(m);
  return out;
}

/** 圖上每個有標度數的角：標的數字、圖上畫的角度、身體真的角度（給測試核對用） */
export function markedAngles(figs: Figure[], marks: Marks = {}): { key: string; label: number; drawn: number; real: number }[] {
  const hi = new Set(marks.hi ?? []);
  return figs.flatMap((f) => pickArcs(f, marks, hi, figs.length > 1 ? 2 : 3)).map((m) => ({ key: m.key, label: labelOf(m), drawn: angle2(m.a, m.b, m.c), real: angleIn(m.a, m.b, m.c, m.lat) }));
}

/** 點到線段的距離（平面） */
function segDist(p: { x: number; y: number }, a: P2, b: P2): number {
  const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy, t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L)) : 0;
  return Math.hypot(p.x - a.x - t * vx, p.y - a.y - t * vy);
}

/** 畫身體用的一筆：填滿（有 sw 時加外框線）的路徑，或一個圓。cls 決定顏色：SVG 用 CSS，畫布用 figurePaint.ts */
export type Shape = { cls: string; sw?: number; /** 有多遠（0 近、1 遠）：動畫的顏色慢慢變，不會突然跳 */ far?: number } & ({ d: string } | { c: P2; r: number });
/** 身體的每一筆（照遠近排好）、地上的影子、每段骨頭佔的位置（度數標籤要避開）。說明圖和標準示範的動畫用同一套，畫出來才一樣 */
export function bodyShapes(figs: Figure[], hi: ReadonlySet<Part> = new Set()): { items: { z: number; shapes: Shape[] }[]; shadows: { cx: number; rx: number }[]; bones: { a: P2; b: P2; w: number }[] } {
  // 遠的先畫、近的蓋在上面
  const items: { z: number; shapes: Shape[] }[] = [];
  const shadows: { cx: number; rx: number }[] = [], bones: { a: P2; b: P2; w: number }[] = [];
  for (const f of figs) {
    const zMid = (f.left_hip.z + f.right_hip.z) / 2;
    for (const chain of CHAINS) {
      const parts = chain.map((k) => ({ k, knots: knotsOf(f, k) }));
      const all = parts.flatMap((p) => p.knots);
      const zz = all.reduce((t, q) => t + q.p.z, 0) / all.length, far = zz > zMid + 0.03;
      // 腳和上身差不多一樣深（正面看）時：畫在「上身的縫」和「上身」中間，大腿和骨盆接成一塊，髖部不會被縫切開；
      // 手照常蓋在上身前面，看得出手臂和身體分開
      // （這隻腳的髖和上身一樣深、膝蓋沒有明顯往鏡頭伸出來；深蹲正面看時大腿朝著鏡頭，照常蓋在上身前面，看得出前後）
      const hipK = parts[0].knots[0].p, kneeK = parts[0].knots[parts[0].knots.length - 1].p;
      const fuse = chain[0].endsWith('Thigh') && Math.abs(hipK.z - zMid) < 0.05 && Math.abs(kneeK.z - hipK.z) < 0.2;
      const z = fuse ? zMid + 0.002 : zz;
      // 度數標籤要避開的線段：關節到關節一段（手腕、腳跟也算關節；小腿肚那些中間的圓不算）
      for (const p of parts) {
        const js = p.knots.flatMap((q, i) => (q.j ? [i] : []));
        for (let i = 1; i < js.length; i++) bones.push({ a: p.knots[js[i - 1]].p, b: p.knots[js[i]].p, w: 2 * Math.max(...p.knots.slice(js[i - 1], js[i] + 1).map((q) => q.r)) });
      }
      const d = parts.map((p) => knotPath(p.knots));
      // 先畫一圈底色（和卡片同色），再畫本體：手擋在身體前面、兩腳交叉時有一條細縫，分得出前後
      items.push({ z, shapes: [...d.map((s): Shape => ({ d: s, cls: 'pf-gap', sw: GAP })), ...parts.map((p, n): Shape => ({ d: d[n], cls: `pf-limb${far ? ' pf-far' : ''}${hi.has(p.k) ? ' pf-hi' : ''}`, far: Math.max(0, Math.min(1, (zz - zMid - 0.01) / 0.07)) }))] });
    }
    // 上身：兩肩、腰、兩髖圍成的一塊（圓角，腰比肩膀窄一點），加一串沿著脊椎的圓（胸口比腰厚），側面看時才有胸、有臀
    const sp = pt(f, 'midSh'), hp = pt(f, 'midHip'), tc = hi.has('trunk') ? ' pf-hi' : '';
    const ls = toward(f.left_shoulder, sp, 0.045), rs = toward(f.right_shoulder, sp, 0.045);
    const waist = (s: P2, h: P2) => toward(lerp(s, h, 0.6), lerp(sp, hp, 0.6), 0.03);
    const lw = waist(ls, f.left_hip), rw = waist(rs, f.right_hip);
    // 兩腿中間往下一點（像短褲的褲襠），正面看時上身的底不是一條平的橫線
    const crotch = add(hp, mul(unit(add(hp, mul(sp, -1))), 0.05));
    const torso = `M${[ls, rs, rw, f.right_hip, crotch, f.left_hip, lw].map((p) => `${r2(p.x)} ${r2(p.y)}`).join('L')}Z`;
    const fc = forwardOf(f.left_shoulder, f.right_shoulder, hp, sp), fp = forwardOf(f.left_hip, f.right_hip, hp, sp);
    const spine = knotPath([
      { p: add(lerp(hp, sp, 0.1), mul(fp, -0.015)), r: 0.095 }, { p: lerp(hp, sp, 0.45), r: 0.085 },
      { p: add(lerp(hp, sp, 0.75), mul(fc, 0.02)), r: 0.105 }, { p: sp, r: 0.08 },
    ]);
    bones.push({ a: hp, b: sp, w: 0.21 });
    // 上身的縫比正面看時的腳先畫：腳畫在縫上面、上身下面，接成一塊
    items.push({ z: zMid + 0.003, shapes: [{ d: torso, cls: 'pf-gap', sw: TORSO_ROUND + GAP }, { d: spine, cls: 'pf-gap', sw: GAP }] });
    items.push({ z: zMid + 0.001, shapes: [{ d: torso, cls: `pf-torso${tc}`, sw: TORSO_ROUND }, { d: spine, cls: `pf-limb${tc}` }] });
    // 脖子和頭：蓋在上身上面，但手舉到臉前面時手在上面
    const c = f.head, hc = hi.has('head') ? ' pf-hi' : '';
    bones.push({ a: c, b: c, w: HEAD_DRAW * 2 });
    const neck = knotPath([{ p: sp, r: 0.052 }, { p: lerp(sp, c, 0.6), r: 0.04 }]);
    items.push({ z: Math.min(c.z, zMid) - 0.002, shapes: [{ c, r: HEAD_DRAW + GAP / 2, cls: 'pf-gap-fill' }, { d: neck, cls: `pf-limb${hc}` }, { c, r: HEAD_DRAW, cls: `pf-head${hc}` }] });
    // 地上的影子：兩腳中間，跳起來時影子還在地上
    const feet = [f.left_heel, f.left_foot_index, f.right_heel, f.right_foot_index].map((q) => q.x);
    const fx = Math.min(...feet), fX = Math.max(...feet);
    shadows.push({ cx: (fx + fX) / 2, rx: (fX - fx) / 2 + 0.2 });
  }
  items.sort((p, q) => q.z - p.z);
  return { items, shadows, bones };
}

/**
 * 畫一張圖：一個或兩個人、地面、標示。top = 這組圖的高度（公尺，從地面算），讓同一個動作的每張圖比例一樣。
 * 畫法像運動標誌的人形：手腳有粗細、上身是一塊、頭是實心圓；遠的那一側用淺色，要看的部位用藍色。
 * 標了顏色的部位旁邊的關節，自動標上度數（只標圖上看起來準的角度）。
 * class 都加 pf- 開頭：App 的 CSS 已經有 .ref、.seg 這些名字（.ref 會整個藏起來）
 * icon = 動作清單的小圖示：同一個人形，不畫地面、影子、輔助線、度數，裁成正方形、只用一個顏色（CSS 的 --c）。
 */
export function figureSvg(figs: Figure[], marks: Marks = {}, top = 2.3, label = '', opt: { icon?: boolean } = {}): SafeHtml {
  const g = figs[0].ground, e = extent(figs, marks), icon = !!opt.icon;
  let minX = e.minX - 0.22, maxX = e.maxX + 0.22, y0 = g - top;
  const hi = new Set(icon ? [] : marks.hi ?? []);
  const line = (a: P2, b: P2, cls: string, sw?: number) => html`<line x1="${r2(a.x)}" y1="${r2(a.y)}" x2="${r2(b.x)}" y2="${r2(b.y)}" class="${cls}"${sw ? html` stroke-width="${sw}"` : ''}/>`;
  const body = bodyShapes(figs, hi), bones = body.bones;
  const svgOf = (q: Shape) => ('d' in q ? html`<path d="${q.d}" class="${q.cls}"${q.sw ? html` stroke-width="${q.sw}"` : ''}/>` : html`<circle cx="${r2(q.c.x)}" cy="${r2(q.c.y)}" r="${q.r}" class="${q.cls}"/>`);
  const drawn = body.items.map((it) => html`${it.shapes.map(svgOf)}`);
  const shadows = body.shadows.map((q) => html`<ellipse cx="${r2(q.cx)}" cy="${r2(g)}" rx="${r2(q.rx)}" ry="0.035" class="pf-shadow"/>`);
  const guides: SafeHtml[] = [], props: SafeHtml[] = [], arcs: SafeHtml[] = [], tags: Rect[] = [];
  // 手舉高、跳起來的動作，圖比較高、整張縮得比較小：度數標籤跟著放大，在手機上和站著的動作差不多大
  const labelScale = Math.max(1, top / 2.2);
  // 度數標籤也要避開球和球拍
  const avoid = [...bones];
  if (marks.ball) { const b = ballAt(figs, marks.ball), c = { x: b.x, y: b.y, z: 0 }; avoid.push({ a: c, b: c, w: b.r * 2 }); }
  if (marks.racket) for (const f of figs) { const [wr, tip, c] = racketPts(f, marks.racket); avoid.push({ a: wr, b: tip, w: 0.03 }, { a: c, b: c, w: 0.21 }); }
  const picked = icon ? [] : figs.map((f) => pickArcs(f, marks, hi, figs.length > 1 ? 2 : 3)), shapes = picked.flat().map(arcShape);
  for (const [n, f] of figs.entries()) {
    if (icon) { if (marks.racket) { const [wr, tip, c] = racketPts(f, marks.racket), ang = Math.atan2(c.y - wr.y, c.x - wr.x) / RAD - 90; props.push(html`${line(wr, tip, 'pf-prop')}<ellipse cx="${r2(c.x)}" cy="${r2(c.y)}" rx="0.075" ry="0.105" transform="rotate(${r2(ang)} ${r2(c.x)} ${r2(c.y)})" class="pf-prop-head"/>`); bones.push({ a: tip, b: c, w: 0.21 }); } continue; }
    for (const [a, b] of marks.line ?? []) guides.push(line(f[a], f[b], 'pf-guide'));
    if (marks.vert) { const p = pt(f, marks.vert); guides.push(line(p, { ...p, y: p.y - 0.75 }, 'pf-guide')); }
    for (const m of picked[n]) {
      if (m.lean) guides.push(line(m.b, m.a, 'pf-guide'));
      arcs.push(arcSvg(shapes[picked.flat().indexOf(m)], shapes, tags, avoid, g, labelScale));
    }
    if (marks.racket) {
      const [wr, tip, c] = racketPts(f, marks.racket), ang = Math.atan2(c.y - wr.y, c.x - wr.x) / RAD - 90;
      props.push(html`${line(wr, tip, 'pf-prop')}<ellipse cx="${r2(c.x)}" cy="${r2(c.y)}" rx="0.075" ry="0.105" transform="rotate(${r2(ang)} ${r2(c.x)} ${r2(c.y)})" class="pf-prop-head"/>`);
    }
  }
  if (marks.baton) { const wr = figs[marks.baton[0]][marks.baton[1]]; props.push(line({ ...wr, x: wr.x - 0.14 }, { ...wr, x: wr.x + 0.14 }, 'pf-baton')); }
  if (marks.ball) {
    const b = ballAt(figs, marks.ball);
    // 球：實心圓加兩條縫線
    props.push(html`<g class="pf-ball"><circle cx="${r2(b.x)}" cy="${r2(b.y)}" r="${b.r}"/><path d="M${r2(b.x - b.r)} ${r2(b.y)}H${r2(b.x + b.r)}M${r2(b.x)} ${r2(b.y - b.r)}V${r2(b.y + b.r)}" class="pf-seam"/></g>`);
    const bc = { x: b.x, y: b.y, z: 0 };
    bones.push({ a: bc, b: bc, w: b.r * 2 });
  }
  if (icon) {
    // 小圖示：用身體、球、拍子的範圍裁成正方形，四周留一點邊
    let x0 = Infinity, x1 = -Infinity, ya = Infinity, yb = -Infinity;
    for (const bn of bones) for (const p of [bn.a, bn.b]) { x0 = Math.min(x0, p.x - bn.w / 2); x1 = Math.max(x1, p.x + bn.w / 2); ya = Math.min(ya, p.y - bn.w / 2); yb = Math.max(yb, p.y + bn.w / 2); }
    const side = Math.max(x1 - x0, yb - ya) + 0.16, cx = (x0 + x1) / 2, cy = (ya + yb) / 2;
    return html`<svg viewBox="${r2(cx - side / 2)} ${r2(cy - side / 2)} ${r2(side)} ${r2(side)}" class="pose-icon" aria-hidden="true" focusable="false">${drawn}${props}</svg>`;
  }
  // 度數標籤跑到圖外面時，把畫框撐大（同一個動作的圖，高度比例照舊）
  let y1 = g + 0.08;
  for (const t of tags) { minX = Math.min(minX, t.x - 0.04); maxX = Math.max(maxX, t.x + t.w + 0.04); y0 = Math.min(y0, t.y - 0.04); y1 = Math.max(y1, t.y + t.h + 0.04); }
  const h = y1 - y0, w = maxX - minX;
  const wide = isWide(figs, marks, top);
  return html`<svg viewBox="${r2(minX)} ${r2(y0)} ${r2(w)} ${r2(h)}" width="${Math.round(w * 100)}" height="${Math.round(h * 100)}" class="pose-svg${wide ? ' wide' : ''}" role="img" aria-label="${label}">
    <line x1="${r2(minX + 0.05)}" y1="${r2(g)}" x2="${r2(maxX - 0.05)}" y2="${r2(g)}" class="pf-ground"/>${shadows}${guides}
    ${drawn}${props}${arcs}
  </svg>`;
}

const mid = (a: Vec3, b: Vec3): Vec3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

/** 球拍：從手腕沿前臂方向延伸，拍面在最遠的地方 */
export function racketPts(f: Figure, at: LandmarkName): [Vec3, Vec3, Vec3] {
  const w = f[at], e = f[at.replace('wrist', 'elbow') as LandmarkName];
  const v = add(w, mul(e, -1)), n = Math.hypot(v.x, v.y) || 1, u = { x: v.x / n, y: v.y / n, z: 0 };
  return [w, add(w, mul(u, 0.28)), add(w, mul(u, 0.38))];
}

type Rect = { x: number; y: number; w: number; h: number };
/** 一個角度的扇形：頂點、半徑、起點方向、往哪邊轉、轉幾度（都是圖上的） */
interface ArcShape { m: ArcMark; b: P2; R: number; from: number; sign: 1 | -1; deg: number }
function arcShape(m: ArcMark): ArcShape {
  const { a, b, c } = m, deg = angle2(a, b, c), ua = unit2(a, b), uc = unit2(c, b), from = Math.atan2(ua.y, ua.x);
  let sign: 1 | -1 = ua.x * uc.y - ua.y * uc.x > 0 ? 1 : -1;
  // 幾乎一直線：兩邊都是 180 度，畫在上面那一邊（下面常常是地面）
  if (deg > 178.5 && Math.sin(from + (sign * Math.PI) / 2) > 0.02) sign = -sign as 1 | -1;
  return { m, b, R: deg >= 170 ? m.R * 0.85 : m.R, from, sign, deg };
}
/** 弧線上的點：t = 0 是第一根骨頭、1 是第二根 */
const onArc = (s: ArcShape, t: number, r = s.R) => { const ang = s.from + s.sign * s.deg * t * RAD; return { x: s.b.x + Math.cos(ang) * r, y: s.b.y + Math.sin(ang) * r }; };
/** 弧線上離標籤最近的點（不取兩端：那裡是手腳） */
const nearest = (s: ArcShape, p: { x: number; y: number }) => [0.2, 0.35, 0.5, 0.65, 0.8].map((u) => onArc(s, u)).sort((q, w) => Math.hypot(q.x - p.x, q.y - p.y) - Math.hypot(w.x - p.x, w.y - p.y))[0];
/** 一個點離弧線（或關節）多遠 */
const arcDist = (s: ArcShape, p: { x: number; y: number }) => Math.min(Math.hypot(s.b.x - p.x, s.b.y - p.y), ...[0, 0.17, 0.33, 0.5, 0.67, 0.83, 1].map((t) => { const q = onArc(s, t); return Math.hypot(q.x - p.x, q.y - p.y); }));

/**
 * 角度：扇形＋弧線，度數放在扇形開口那一邊、弧線外面一點點，看得出是哪個角。
 * 標籤蓋到別的標籤、手腳、關節，或離別的角比較近時，就往外推、往旁邊轉一點；離弧線遠時用一條細線連起來。
 */
function arcSvg(s: ArcShape, all: ArcShape[], placed: Rect[], bones: { a: P2; b: P2; w: number }[], ground: number, k = 1): SafeHtml {
  const { b, R } = s, half = s.deg / 2, p1 = onArc(s, 0), p2 = onArc(s, 1);
  const arc = `M${r2(p1.x)} ${r2(p1.y)} A${R} ${R} 0 0 ${s.sign > 0 ? 1 : 0} ${r2(p2.x)} ${r2(p2.y)}`;
  const base = s.from + s.sign * half * RAD;
  const t = `${labelOf(s.m)}°`, tw = (0.075 * t.length + 0.06) * k, th = 0.19 * k;
  let best: Rect | null = null, bestScore = -Infinity, tie = p1;
  for (const gap of [0.09, 0.13, 0.17, 0.22, 0.28, 0.35, 0.42]) for (const rot of [0, 12, -12, 25, -25, 40, -40, 55, -55, 70, -70, 90, -90, 110, -110, 135, -135, 155, -155, 180]) {
    // 轉到扇形背面（關節外側）時，從關節算距離
    const back = Math.abs(rot) > Math.max(half + 45, 110), d = back ? 0.08 * k + gap * k : R + gap * k, ang = base + rot * RAD, cx = b.x + Math.cos(ang) * d, cy = b.y + Math.sin(ang) * d;
    const r = { x: cx - tw / 2, y: cy - th / 2, w: tw, h: th };
    const hitTag = placed.some((o) => r.x < o.x + o.w + 0.02 && o.x < r.x + r.w + 0.02 && r.y < o.y + o.h + 0.02 && o.y < r.y + r.h + 0.02);
    // 標籤的邊離最近的手腳有多遠（負的 = 蓋到了）
    const edge = [-1, -0.5, 0, 0.5, 1].flatMap((u) => [-1, 0, 1].map((v) => ({ x: cx + (u * tw) / 2, y: cy + (v * th) / 2 })));
    const clear = Math.min(...bones.map((bn) => Math.min(...edge.map((q) => segDist(q, bn.a, bn.b))) - bn.w / 2));
    // 標籤不要跑到地面下面（會碰到圖下面的標題）
    const under = r.y + r.h > ground - 0.01 ? -5 : 0;
    // 標籤不要蓋住關節（手腳線段的端點）：看不到關節，就看不出角度在哪裡
    const onJoint = bones.some((bn) => [bn.a, bn.b].some((p) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h)) ? -8 : 0;
    // 離別的角比較近：會看成那個角的度數；蓋到別的扇形也不行
    const own = arcDist(s, { x: cx, y: cy }), others = all.filter((o) => o !== s);
    const wrongArc = others.some((o) => arcDist(o, { x: cx, y: cy }) < own + 0.03) ? -7 : 0;
    const onArcOf = others.some((o) => edge.some((q) => Math.hypot(q.x - o.b.x, q.y - o.b.y) < o.R + 0.01)) ? -2 : 0;
    const outside = back ? -0.75 : Math.abs(rot) > half ? -0.5 : 0;
    // 連到弧線（在關節外側時連到關節）的細線，不要穿過身體
    const to = back ? b : nearest(s, { x: cx, y: cy });
    const cross = [0.25, 0.4, 0.55].filter((u) => bones.some((bn) => segDist({ x: to.x + (cx - to.x) * u, y: to.y + (cy - to.y) * u }, bn.a, bn.b) < bn.w / 2)).length * (back ? 0 : -0.35);
    const score = (hitTag ? -10 : 0) + under + onJoint + wrongArc + onArcOf + outside + cross + Math.min(clear, 0.015) * 24 - gap * 4 - Math.abs(rot) / 200;
    if (score > bestScore) { bestScore = score; best = r; tie = to; }
  }
  const r = best!; placed.push(r);
  // 標籤離弧線遠時，用細線連起來
  const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 }, near = tie;
  const far = Math.max(Math.abs(near.x - c.x) - r.w / 2, Math.abs(near.y - c.y) - r.h / 2) > 0.045;
  // 打直（170 度以上）只畫弧線，不塗扇形（半圓塗滿太搶眼）
  return html`<g class="pf-angle${s.m.ref ? ' pf-ref' : ''}">${s.deg < 170 ? html`<path d="M${r2(b.x)} ${r2(b.y)} L${arc.slice(1)}Z" class="pf-wedge"/>` : ''}<path d="${arc}" class="pf-arc"/>${far ? html`<line x1="${r2(near.x)}" y1="${r2(near.y)}" x2="${r2(c.x)}" y2="${r2(c.y)}" class="pf-lead"/>` : ''}<rect x="${r2(r.x)}" y="${r2(r.y)}" width="${r2(r.w)}" height="${r2(th)}" rx="${r2(th / 2)}" class="pf-tag"/><text x="${r2(c.x)}" y="${r2(c.y + 0.004 * k)}" font-size="${r2(0.135 * k)}" class="pf-arc-t">${t}</text></g>`;
}
function unit2(p: { x: number; y: number }, o: { x: number; y: number }): { x: number; y: number } {
  const x = p.x - o.x, y = p.y - o.y, n = Math.hypot(x, y) || 1;
  return { x: x / n, y: y / n };
}
