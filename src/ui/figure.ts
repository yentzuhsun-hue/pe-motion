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
/**
 * 手臂：[上臂, 前臂, 手掌, 掌心, 手指]
 *   手掌 = 手指指向哪裡（省略 = 順著前臂，手腕打直）；掌心 = 掌心朝哪邊（省略 = 自然放鬆的方向，見 palmOf）——前臂內旋、外旋就是改這個；
 *   手指 = 彎多少（0 張開、1 握拳；省略 = 自然微彎）。前面要跳過的寫 null
 * 腳：[大腿, 小腿, 腳掌]（腳掌省略 = 平放、朝前）
 */
export type Arm = readonly [Dir, Dir, (Dir | null)?, (Dir | null)?, number?];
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
  /** 脊椎：胸口比骨盆多往前彎幾度（正 = 彎腰、負 = 往後仰的反弓）。髖和肩的位置不變，只有中間的腰和脖子跟著彎 */
  spine?: number;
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

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
/** 方向 ↔ 身體座標的單位向量 [前, 右, 下] */
export const vecOf = ([down, az]: Dir): [number, number, number] => [Math.sin(down * RAD) * Math.cos(az * RAD), Math.sin(down * RAD) * Math.sin(az * RAD), Math.cos(down * RAD)];
export const dirOf = ([f, r, d]: readonly number[]): Dir => { const n = Math.hypot(f, r, d) || 1; return [Math.acos(Math.max(-1, Math.min(1, d / n))) / RAD, Math.atan2(r, f) / RAD]; };
/** 手指沒寫彎多少：自然微彎 */
export const RELAXED = 0.3;
/** 掌心朝哪邊（和手指垂直）。沒寫時用自然放鬆的方向：朝身體中間、稍微往下；手垂下時偏後面、舉高時偏前面 */
export function palmOf(side: 'left' | 'right', a: Arm): Dir {
  const h = vecOf(a[2] ?? a[1]), want = a[3] ? vecOf(a[3]) : [-0.4 * h[2], side === 'left' ? 1 : -1, 0.5];
  const k = h[0] * want[0] + h[1] * want[1] + h[2] * want[2], n = want.map((v, i) => v - h[i] * k);
  // 手指剛好指向那個方向（兩手交叉放胸前）：掌心朝身體
  return dirOf(Math.hypot(n[0], n[1], n[2]) > 0.15 ? n : [-1, 0, 0]);
}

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

/** grip = 手指彎多少 [左, 右]；掌心的方向不用另外存，從手腕、食指、小指的位置就算得出來（handFrame） */
export type Figure = Record<LandmarkName, Vec3> & { head: Vec3; ground: number; grip: readonly [number, number]; /** 腰（髖和肩的正中間）離直線多遠 */ spine: Vec3; /** 動畫才有：頭、髖部動得多快（公尺／秒），頭髮和衣襬往反方向飄 */ flow?: { head: Vec3; hip: Vec3 } };
/** 頭髮、衣襬往後飄多少（公尺）：速度 × k，最多 max */
const flutter = (v: Vec3 | undefined, k: number, max: number): Vec3 => { if (!v) return { x: 0, y: 0, z: 0 }; const n = Math.hypot(v.x, v.y, v.z) * k; return mul(v, -k * (n > max ? max / n : 1)); };

/**
 * 骨盆轉了 deg 度（往右為正）、兩腳還踩在原地：大腿跟著骨盆轉一點（follow = 幾成），小腿留在原來的方向，腳掌轉一點點。
 * 不這樣寫的話，兩腳會跟著骨盆整隻一起轉，看不出髖關節在轉。
 */
export function planted(deg: number, lLeg: Leg = STAND_L, rLeg: Leg = STAND_R, follow = 0.3): Pick<PoseSpec, 'hips' | 'lLeg' | 'rLeg'> {
  const stay = (l: Leg, out: number): Leg => [[l[0][0], l[0][1] - deg * (1 - follow)], [l[1][0], l[1][1] - deg], l[2] ? [l[2][0], l[2][1] - deg * 0.8] : [90, out - deg * 0.8]];
  return { hips: deg, lLeg: stay(lLeg, -8), rLeg: stay(rLeg, 8) };
}

/** 腳踝最多彎多少（度）：0 = 腳掌和小腿垂直，正 = 腳尖往小腿正面勾，負 = 腳尖往下壓 */
export const ANKLE = { up: 40, down: -50 };
/**
 * 腳尖的方向 [離正下方幾度（往前為正）, 往外幾度]：超過腳踝彎得到的角度時，停在極限。
 * 小腿往後抬起來時，腳尖朝下、朝後才對；寫成朝前朝上，腳掌會折到小腿正面，像斷掉一樣。
 */
function ankleLimit(shank: Dir, toe: Dir): Dir {
  // 都換成「往前為正」：方位在身體後面的，角度變號
  const fold = ([d, az]: Dir): Dir => { const a = ((((az + 180) % 360) + 360) % 360) - 180; return Math.abs(a) > 90 ? [-d, a - Math.sign(a) * 180] : [d, a]; };
  // 小腿往旁邊張開的部分不算（只看前後）
  const [s, saz] = fold(shank), lean = Math.atan2(Math.sin(s * RAD) * Math.cos(saz * RAD), Math.cos(s * RAD)) / RAD, [t, taz] = fold(toe);
  const bend = ((((t - lean - 90 + 180) % 360) + 360) % 360) - 180;
  return [lean + 90 + Math.max(ANKLE.down, Math.min(ANKLE.up, bend)), taz];
}

/** 抬頭、低頭時，脖子自己彎幾成（其他的是頭在脖子上面點頭） */
const NECK = 0.45;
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
  // 脊椎：從骨盆到胸口平均地彎。兩端各彎一半，中間離直線最遠
  const half = ((p.spine ?? 0) / 2) * RAD, mf = unit(add(pel.f, sh.f)), front = unit(add(mf, mul(trunkDir, -dot(mf, trunkDir)))), spine = mul(front, (-LEN.trunk * Math.tan(half)) / 4);
  // 頭：脖子從胸口接上去，臉要看前面時脖子跟著抬起來（上身前傾還看前方的人，脖子不會和背成一直線）；臉朝胸口的前方，再低頭、轉頭
  const hf = frameAt(yaw - (p.chest ?? 0) - (p.turnHead ?? 0));
  const chestUp = add(mul(trunkDir, Math.cos(half)), mul(front, Math.sin(half))), neck = unit(lerp(chestUp, dir(hf, [180 - (p.look ?? 0), 0]), NECK));
  const head = add(midSh, mul(neck, LEN.neck));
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
    o[`${side}_shoulder`] = s; o[`${side}_elbow`] = el; o[`${side}_wrist`] = wr;
    // 手掌是一片：掌心朝 pn，拇指在 th 那一側。食指、小指在兩邊的指根，所以前臂一轉，這三個點就跟著繞
    const p0 = dir(sh, palmOf(side, arm)), pn = unit(add(p0, mul(hd, -dot(p0, hd)))), th = mul(cross(hd, pn), side === 'left' ? -1 : 1);
    o[`${side}_index`] = add(wr, mul(hd, LEN.hand), mul(th, 0.024));
    o[`${side}_pinky`] = add(wr, mul(hd, LEN.hand * 0.92), mul(th, -0.024));
    o[`${side}_thumb`] = add(wr, mul(hd, LEN.hand * 0.45), mul(th, 0.045));
  }
  // 腳
  for (const [side, leg] of [['left', p.lLeg ?? STAND_L], ['right', p.rLeg ?? STAND_R]] as const) {
    const h = o[`${side}_hip`]!, kn = add(h, mul(dir(pel, leg[0]), LEN.thigh)), an = add(kn, mul(dir(pel, leg[1]), LEN.shank));
    // 腳掌：省略時平放、腳尖稍微朝外；有給方向時照方向（例如踮腳、腳尖撐地），但腳踝不會彎到真人做不到的角度。
    // 腳底在腳踝的下面 6.6 公分，方向跟著腳掌轉（腳尖朝下時，腳底朝後）
    const [down, az] = leg[2] ? ankleLimit(leg[1], leg[2]) : [90, side === 'left' ? -8 : 8];
    const toe = dir(pel, [down, az]), sole = mul(dir(pel, [down - 90, az]), LEN.sole);
    o[`${side}_knee`] = kn; o[`${side}_ankle`] = an;
    o[`${side}_heel`] = add(an, mul(toe, -LEN.heel), sole);
    o[`${side}_foot_index`] = add(an, mul(toe, LEN.toe), sole);
  }
  // 地面固定在 y = 0：身體最低的地方踩在地上（跳起來時離地 air）；兩個人的圖才能站在同一條地面上
  const dx = p.dx ?? 0, low = Math.max(...LANDMARK_NAMES.map((n) => o[n]!.y)) + (p.air ?? 0);
  const move = (v: Vec3): Vec3 => ({ x: v.x + dx, y: v.y - low, z: v.z });
  const pts = Object.fromEntries((Object.entries(o) as [string, Vec3][]).map(([k, v]) => [k, move(v)])) as Record<LandmarkName, Vec3>;
  return { ...pts, head: move(head), ground: 0, spine, grip: [p.lArm?.[4] ?? RELAXED, p.rArm?.[4] ?? RELAXED] };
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
  /** left_hand、right_hand = 貼著掌心，手怎麼轉球都在手上；racket = 拍面正中間。aim = 羽球的球頭朝哪邊（只有羽球要寫） */
  ball?: { at: LandmarkName | 'head' | 'left_hand' | 'right_hand' | 'racket'; dx?: number; dy?: number; r?: number; kind?: BallKind; aim?: Vec3 };
  racket?: LandmarkName;
  /** 桌球拍（racket 省略時是羽球拍） */
  bat?: true;
  /** 手臂往哪邊轉：in = 內旋、out = 外旋。畫一個繞著上臂或前臂的箭頭，旁邊寫字 */
  turn?: readonly Turn[];
  /** 棒球手套戴在哪隻手 */
  glove?: 'left' | 'right';
  /** 接力棒：[第幾個人, 哪隻手腕] */
  baton?: [number, LandmarkName];
  /** false = 只標 arc、lean 指定的角度，不自動補 */
  auto?: false;
}

export type Turn = readonly ['lUpper' | 'rUpper' | 'lFore' | 'rFore', 'in' | 'out'];
export const TURN_NAME = { in: '內旋', out: '外旋' } as const;

const r2 = (n: number) => Math.round(n * 1000) / 1000;
type P2 = { x: number; y: number; z: number };

type PtName = LandmarkName | 'midSh' | 'midHip' | 'head';
const pt = (f: Figure, n: PtName): P2 =>
  n === 'midSh' ? mid(f.left_shoulder, f.right_shoulder) : n === 'midHip' ? mid(f.left_hip, f.right_hip) : n === 'head' ? f.head : f[n];
const ballAt = (figs: Figure[], marks: Marks) => {
  const b = marks.ball!, r = b.r ?? BALL_R[b.kind ?? 'bb'];
  const p = b.at === 'left_hand' || b.at === 'right_hand' ? inPalm(figs[0], b.at === 'left_hand' ? 'left' : 'right', r) : b.at === 'racket' ? racketOf(figs[0], marks.racket ?? 'right_wrist', marks.bat).c : pt(figs[0], b.at);
  return { x: p.x + (b.dx ?? 0), y: p.y + (b.dy ?? 0), r };
};

/** 一張圖佔的範圍（公尺）：左右、從地面往上多高。身體、頭、球拍、球都算進去 */
function extent(figs: Figure[], marks: Marks): { minX: number; maxX: number; top: number } {
  const xs: number[] = [], ys: number[] = [];
  for (const f of figs) {
    for (const n of LANDMARK_NAMES) { xs.push(f[n].x); ys.push(f[n].y); }
    xs.push(f.head.x - HEAD_DRAW, f.head.x + HEAD_DRAW); ys.push(f.head.y - HEAD_DRAW);
    for (const s of ['left', 'right'] as const) { const q = fingertip(f, s); xs.push(q.x); ys.push(q.y); }
    if (marks.racket) for (const p of racketOf(f, marks.racket, marks.bat).rim) { xs.push(p.x); ys.push(p.y); }
  }
  if (marks.glove) for (const q of gloveTips(figs[0], marks.glove)) { xs.push(q.x); ys.push(q.y); }
  if (marks.ball) { const b = ballAt(figs, marks); xs.push(b.x - b.r, b.x + b.r); ys.push(b.y - b.r); }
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

/** 畫出來的頭有多大：只用來算遠近、讓度數標籤避開；形狀在 headPaths */
const HEAD_DRAW = 0.11;
/** 手腳外面那一圈縫的寬度：手臂擋在身體前面、兩腳交叉時，看得出哪一段在前面 */
const GAP = 0.038;
/** 把 a 往 c 拉近 d 公尺（肩膀往內收，畫出來的肩寬才不會比真人寬） */
const toward = (a: Vec3, c: Vec3, d: number): Vec3 => { const v = add(a, mul(c, -1)), n = Math.hypot(v.x, v.y, v.z); return n ? add(c, mul(v, Math.max(0, n - d) / n)) : a; };
const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, mul(add(b, mul(a, -1)), t));
const unit = (v: Vec3): Vec3 => { const n = Math.hypot(v.x, v.y, v.z) || 1; return mul(v, 1 / n); };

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
 * 手是一個圓（握拳的大小）、腳是腳踝到腳跟到腳尖：這兩個只用來算遠近、讓度數標籤避開，畫的時候換成 handPaths、shoePath。
 */
function knotsOf(f: Figure, k: LimbPart): Knot[] {
  const side = k[0] === 'l' ? 'left' : 'right', P = (n: string) => f[`${side}_${n}` as LandmarkName];
  const along = (a: P2, b: P2, prof: [number, number][]): Knot[] => prof.map(([t, r]) => ({ p: lerp(a, b, t), r, j: t === 0 || t === 1 }));
  switch (k.slice(1)) {
    case 'Upper': return along(P('shoulder'), P('elbow'), [[0, 0.052], [1, 0.04]]);
    case 'Fore': return [...along(P('elbow'), P('wrist'), [[0, 0.04], [0.15, 0.0425], [0.3, 0.043], [0.6, 0.0375], [1, 0.03]]), { p: lerp(P('wrist'), P('index'), 0.5), r: 0.043, j: true }];
    case 'Thigh': return along(P('hip'), P('knee'), [[0, 0.066], [0.3, 0.068], [1, 0.05]]);
    case 'Shank': return along(P('knee'), P('ankle'), [[0, 0.05], [0.12, 0.0535], [0.26, 0.056], [0.45, 0.0515], [0.75, 0.04], [1, 0.033]]);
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

// ── 腳 ──
/** 單位圓上的 n 個點（算一次就留著：動畫每一格要圍十幾次） */
const CIRCLE = new Map<number, { x: number; y: number }[]>();
const circleOf = (n: number) => { let c = CIRCLE.get(n); if (!c) CIRCLE.set(n, (c = Array.from({ length: n }, (_, i) => ({ x: Math.cos(((2 * i) / n) * Math.PI), y: Math.sin(((2 * i) / n) * Math.PI) })))); return c; };
/** 幾個圓、幾個點的外圍（凸的），圍成一片。每個圓取 n 個點，畫起來看不出是折線 */
function hullPath(ks: Knot[], more: { x: number; y: number }[] = [], n = 14): string {
  const ps = more.slice(), h: { x: number; y: number }[] = [];
  for (const { p, r } of ks) for (const c of circleOf(n)) ps.push({ x: p.x + r * c.x, y: p.y + r * c.y });
  ps.sort((a, b) => a.x - b.x || a.y - b.y);
  // 先走一趟下緣、再走一趟上緣，凹進去的點拿掉
  const half = (from: number, to: number, step: number) => {
    const base = h.length;
    for (let i = from; i !== to; i += step) {
      const p = ps[i];
      while (h.length - base > 1) { const q = h[h.length - 1], o = h[h.length - 2]; if ((q.x - o.x) * (p.y - o.y) - (q.y - o.y) * (p.x - o.x) > 0) break; h.pop(); }
      h.push(p);
    }
    h.pop();
  };
  half(0, ps.length, 1); half(ps.length - 1, -1, -1);
  // 繞行方向和 capsule 一樣，疊在一起時不會互相挖空
  let d = 'M';
  for (let i = h.length - 1; i >= 0; i--) d += `${r2(h[i].x)} ${r2(h[i].y)}${i ? 'L' : 'Z'}`;
  return d;
}
const smooth = (a: number, b: number, x: number) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
/**
 * 一隻腳：照球鞋的立體形狀畫（腳跟、腳背、前腳掌、腳趾），每一塊都照 3D 位置投影，
 * 所以側面看是一隻鞋、正面看是圓頭的鞋尖，轉到中間也對。腳跟抬高、腳尖撐地時，腳趾在前腳掌那裡彎起來、平貼在地上。
 */
function shoePath(f: Figure, s: SideName): { d: string; /** 鞋帶、鞋底那條線 */ laces: string; sole: string } {
  const an = f[`${s}_ankle`], he = f[`${s}_heel`], to = f[`${s}_foot_index`], t = unit(add(to, mul(he, -1)));
  // 腳底的方向：從腳踝垂直往腳底
  const v = add(he, mul(an, -1)), n = unit(add(v, mul(t, -dot(v, t)))), w = cross(t, n);
  /** 鞋上的一點：u 往腳尖、h 離鞋底多高、b 往旁邊（公尺，從腳踝正下方算） */
  const P = (u: number, h: number, b = 0): Vec3 => add(an, mul(t, u), mul(n, LEN.sole - h), mul(w, b));
  const pitch = Math.asin(Math.max(-1, Math.min(1, t.y))), bent = smooth(4 * RAD, 24 * RAD, pitch) * smooth(-0.06, -0.015, to.y - f.ground);
  const wide = (r: number, b: number, p: Vec3): Knot[] => [{ p: add(p, mul(w, b)), r }, { p: add(p, mul(w, -b)), r }];
  // 前腳掌的球：平放時在腳尖後面一點；腳跟抬高時就是著地的那一點，剛好貼著地面
  const R = 0.025, at = 0.105 + 0.045 * bent, ball = add(P(at, 0), mul(unit(add(mul(n, -(1 - bent)), mul(U, bent))), R));
  // 腳趾往腳背彎到和地面平行
  const a = bent * Math.min(pitch, 80 * RAD), tt = add(mul(t, Math.cos(a)), mul(n, -Math.sin(a))), tn = add(mul(n, Math.cos(a)), mul(t, Math.sin(a)));
  const tip = add(ball, mul(tt, 0.06 - 0.018 * bent), mul(tn, R - 0.021));
  const heel = [...wide(0.028, 0.008, P(-0.05, 0.028)), ...wide(0.024, 0.006, P(-0.046, 0.058))], collar: Knot = { p: P(-0.006, LEN.sole + 0.004), r: 0.037 };
  const instep = wide(0.022, 0.012, P(0.05, 0.05)), fore = wide(R, 0.021, ball), toe = wide(0.021, 0.014, tip);
  // 朝著鏡頭的是鞋子的哪一側；腳尖對著鏡頭時兩側都看得到一點
  const sg = w.z > 0 ? -1 : 1, side = Math.abs(w.z), seg = (a: Vec3, b: Vec3) => `M${f2(a)}L${f2(b)}`;
  return {
    d: hullPath([...heel, collar, ...instep, ...wide(0.02, 0.016, P(0.05, 0.02))]) + hullPath([...instep, ...wide(0.02, 0.016, P(0.05, 0.02)), ...fore]) + hullPath([...fore, ...toe]),
    laces: n.z < -0.75 ? '' : [0.028, 0.047, 0.066].map((u, i) => seg(P(u, 0.079 - i * 0.011, sg * -0.016 * (1 - side)), P(u - 0.007, 0.06 - i * 0.009, sg * 0.022))).join(''),
    sole: side < 0.25 ? '' : seg(P(-0.062, 0.018, sg * 0.03), P(0.06, 0.018, sg * 0.03)) + `L${f2(add(ball, mul(w, sg * 0.03), mul(tn, -R * 0.35)))}`,
  };
}

// ── 手 ──
type SideName = 'left' | 'right';
/** 手的方向：h = 手指指向、t = 拇指那一側、n = 掌心朝哪邊（從手腕、食指、小指的位置算） */
export function handFrame(f: Figure, s: SideName): { o: Vec3; h: Vec3; t: Vec3; n: Vec3 } {
  const o = f[`${s}_wrist`], a = f[`${s}_index`], b = f[`${s}_pinky`], h = unit(add(mid(a, b), mul(o, -1))), v = add(a, mul(b, -1)), t = unit(add(v, mul(h, -dot(v, h))));
  return { o, h, t, n: mul(cross(t, h), s === 'left' ? -1 : 1) };
}
/** 手畫得比真的大一點（公尺 × 這個倍數）：手機上才看得出掌心、拇指 */
const HAND_K = 1.15;
/** 手掌上的一點 → 世界座標：u 往拇指側、v 往指尖、w 往掌心外面（公尺，照真的手的大小） */
const onHand = (q: ReturnType<typeof handFrame>, u: number, v: number, w = 0): Vec3 => add(q.o, mul(q.t, u * HAND_K), mul(q.h, v * HAND_K), mul(q.n, w * HAND_K));
/** 握著東西的位置（球拍、接力棒從這裡穿過去） */
export const gripAt = (f: Figure, s: SideName): Vec3 => onHand(handFrame(f, s), 0, 0.06, 0.03);
/** 球心：半徑 r 的球貼在手指和指根上 */
export const inPalm = (f: Figure, s: SideName, r: number): Vec3 => add(onHand(handFrame(f, s), 0, 0.1, 0.012), mul(handFrame(f, s).n, r));
const fingertip = (f: Figure, s: SideName): Vec3 => onHand(handFrame(f, s), 0, 0.09 + 0.08 * (1 - f.grip[s === 'left' ? 0 : 1]));
/** 食指 → 小指：指根的位置（u, v）、手指多長、張開時往外幾度 */
const FINGERS = [[0.03, 0.082, 0.074, 9], [0.0095, 0.086, 0.084, 3], [-0.0105, 0.083, 0.077, -3], [-0.029, 0.075, 0.06, -11]] as const;
/** 一片多邊形；繞行方向和 capsule 一樣，疊在一起時不會互相挖空 */
function plate(ps: Vec3[]): string {
  const area = ps.reduce((s, p, i) => { const q = ps[(i + 1) % ps.length]; return s + p.x * q.y - q.x * p.y; }, 0);
  return `M${(area > 0 ? [...ps].reverse() : ps).map(f2).join('L')}Z`;
}
/**
 * 一隻手：手掌一片、四根手指、拇指。每一塊都照 3D 位置投影，正對鏡頭時寬、側對時薄，看得出手往哪邊轉。
 * palm = 看得到掌心時，掌心那一面的顏色（背面看不到就沒有）
 */
function handPaths(f: Figure, s: SideName): { d: string; palm: string } {
  const q = handFrame(f, s), c = f.grip[s === 'left' ? 0 : 1], P = (u: number, v: number, w = 0) => onHand(q, u, v, w);
  const kn = (r: number, ...ps: Vec3[]) => knotPath(ps.map((p) => ({ p, r: r * HAND_K })));
  const fingers = (r: number, w: number) => FINGERS.map(([u, v, L, sp], i) => {
    // 手指分兩節往掌心彎；張開時四根散開一點；放鬆時食指最直、小指最彎
    const ci = c + (i * 0.07 - 0.09) * 4 * c * (1 - c), a = ci * 78 * RAD, b = ci * 172 * RAD, e = sp * (1 - c) * RAD, at = (o: Vec3, ang: number, l: number) => add(o, mul(add(mul(add(mul(q.h, Math.cos(e)), mul(q.t, Math.sin(e))), Math.cos(ang)), mul(q.n, Math.sin(ang))), l * HAND_K));
    const p0 = P(u, v, w), p1 = at(p0, a, L * 0.52), p2 = at(p1, b, L * 0.48);
    return kn(r, p0, p1, p2);
  }).join('');
  const thumb = (r: number, w: number) => kn(r, P(0.02, 0.022, w), P(0.05 - 0.012 * c, 0.05, w + 0.02 * c), P(0.066 - 0.05 * c, 0.084 - 0.004 * c, w + 0.052 * c));
  const slab = (k: number, r: number, w: number) => { const ps = [P(0.022 * k, 0.012, w), P(0.032 * k, 0.08, w), P(-0.03 * k, 0.074, w), P(-0.022 * k, 0.012, w)]; return plate(ps) + kn(r, ...ps, ps[0]); };
  // 側對鏡頭時畫厚一點：不然手只剩一條細線，看不出手腕有沒有彎
  const e = 1 - Math.abs(q.n.z), d = slab(1, 0.017 + 0.009 * e, 0) + fingers(0.0115 + 0.0065 * e, 0) + thumb(0.0135 + 0.001 * e, 0);
  // 掌心朝鏡頭（z 是遠離鏡頭）：快要側對時顏色那一塊跟著變細，不會突然跳出來
  const k = Math.min(1, (-q.n.z - 0.1) / 0.3);
  return { d, palm: k <= 0 ? '' : slab(0.8, 0.008 * k, 0.004) + (c < 0.5 ? fingers(0.006 * k, 0.004) + thumb(0.007 * k, 0.004) : '') };
}

// ── 棒球手套 ──
/** 手套上的一點：u 往拇指側、v 往指尖、w 往掌心外面（公尺）。成人手套從掌根到指尖大約 30 公分，比手大一圈 */
const onGlove = (q: ReturnType<typeof handFrame>, u: number, v: number, w = 0): Vec3 => add(q.o, mul(q.t, u), mul(q.h, v), mul(q.n, w));
/** 小指 → 食指：指根的 u、手指多長、往外張幾度 */
const STALLS = [[-0.05, 0.115, -11], [-0.018, 0.135, -4], [0.014, 0.137, 2], [0.045, 0.125, 8]] as const;
/** 手套的四根手指：合起來（兩手抱著球）時往掌心彎，張開時幾乎打直 */
function stalls(q: ReturnType<typeof handFrame>, c: number): [Vec3, Vec3, Vec3][] {
  const a = (10 + 26 * c) * RAD, b = (22 + 52 * c) * RAD;
  return STALLS.map(([u, L, sp]) => {
    const side = add(mul(q.h, Math.cos(sp * RAD)), mul(q.t, Math.sin(sp * RAD))), go = (o: Vec3, ang: number, l: number) => add(o, mul(side, Math.cos(ang) * l), mul(q.n, Math.sin(ang) * l));
    const p0 = onGlove(q, u, 0.1), p1 = go(p0, a, L * 0.5);
    return [p0, p1, go(p1, b, L * 0.5)];
  });
}
/** 手套的拇指：從掌根往外張，指尖朝掌心彎 */
const gloveThumb = (q: ReturnType<typeof handFrame>, c: number): [Vec3, Vec3, Vec3] => [onGlove(q, 0.05, 0.035), onGlove(q, 0.098 - 0.012 * c, 0.095, 0.02 + 0.03 * c), onGlove(q, 0.112 - 0.03 * c, 0.165, 0.045 + 0.055 * c)];
const gripOf = (f: Figure, s: SideName) => f.grip[s === 'left' ? 0 : 1];
/** 手套最外面的幾個點：算畫面範圍用 */
export function gloveTips(f: Figure, s: SideName): Vec3[] { const q = handFrame(f, s), c = gripOf(f, s); return [...stalls(q, c).map((x) => x[2]), gloveThumb(q, c)[2]]; }
/** 球在手套裡的位置：掌心的凹槽 */
export const inGlove = (f: Figure, s: SideName): Vec3 => onGlove(handFrame(f, s), 0.03, 0.1, 0.05);
/** 棒球手套：一片掌、四根厚手指、拇指，拇指和食指中間有網。掌心朝鏡頭時看得到裡面的凹槽 */
function glovePaths(f: Figure, s: SideName): { d: string; web: string; pocket: string; seams: string } {
  const q = handFrame(f, s), c = gripOf(f, s), fs = stalls(q, c), th = gloveThumb(q, c), P = (u: number, v: number, w = 0) => onGlove(q, u, v, w), kn = (r: number, ...ps: Vec3[]) => knotPath(ps.map((p) => ({ p, r })));
  const palm = hullPath([P(-0.045, 0.012), P(0.04, 0.012), P(0.058, 0.055, 0.008), P(0.048, 0.115), P(-0.055, 0.105)].map((p) => ({ p, r: 0.026 })));
  const ix = fs[3], web = hullPath([{ p: lerp(th[0], th[1], 0.7), r: 0.012 }, { p: th[2], r: 0.012 }, { p: ix[2], r: 0.012 }, { p: ix[0], r: 0.012 }]);
  // 掌心朝鏡頭：凹槽顏色深一點；手背朝鏡頭：手指之間的縫線
  const face = -q.n.z, k = Math.min(1, Math.max(0, (face - 0.1) / 0.3)), back = Math.min(1, Math.max(0, (-face - 0.1) / 0.3));
  const between = fs.slice(1).map((x, i) => `M${f2(mid(fs[i][0], x[0]))}L${f2(mid(fs[i][1], x[1]))}L${f2(mid(fs[i][2], x[2]))}`).join('');
  return {
    d: palm + fs.map((x) => kn(0.0235, ...x)).join('') + kn(0.025, ...th), web,
    pocket: k ? hullPath([P(-0.02, 0.055, 0.01), P(0.03, 0.05, 0.01), P(0.045, 0.1, 0.02), P(0.005, 0.14, 0.02), P(-0.03, 0.11, 0.01)].map((p) => ({ p, r: 0.016 * k }))) : '',
    seams: between + (back ? `M${f2(P(-0.05, 0.035))}L${f2(P(0.05, 0.035))}` : ''),
  };
}

/**
 * 球拍：跟著手走。拍柄斜斜穿過手掌，拍頭偏向拇指那一側；拍面和掌心朝同一邊——
 * 所以前臂內旋時，拍頭會甩過去、拍面跟著轉（正對鏡頭是圓的、側對變一條線）。
 */
export function racketOf(f: Figure, at: LandmarkName, bat = false): { butt: Vec3; throat: Vec3; c: Vec3; rim: Vec3[]; strings: [Vec3, Vec3][] } {
  const s: SideName = at.startsWith('left') ? 'left' : 'right', q = handFrame(f, s), g = gripAt(f, s), a = (bat ? 18 : 32) * RAD;
  const u = add(mul(q.h, Math.cos(a)), mul(q.t, Math.sin(a))), w = cross(u, q.n), P = (x: number, y: number) => add(g, mul(u, x), mul(w, y));
  const [butt, neck, len, wid] = bat ? [-0.045, 0.045, 0.082, 0.078] : [-0.06, 0.27, 0.115, 0.09], c = neck + len;
  const rim = Array.from({ length: 28 }, (_, i) => { const t = (i / 28) * Math.PI * 2; return P(c - Math.cos(t) * len, Math.sin(t) * wid); });
  // 拍面上的線：看得出拍面朝哪邊
  const chord = (t: number) => Math.sqrt(1 - t * t), strings = bat ? [] : [-0.6, -0.2, 0.2, 0.6].flatMap((t): [Vec3, Vec3][] => [[P(c + t * len, -wid * chord(t)), P(c + t * len, wid * chord(t))], [P(c - len * chord(t), t * wid), P(c + len * chord(t), t * wid)]]);
  return { butt: P(butt, 0), throat: P(neck, 0), c: P(c, 0), rim, strings };
}

/** 旋轉箭頭：繞著上臂或前臂的一圈（從側面看是壓扁的弧線），箭頭指向轉的方向。grow = 畫到幾成（動畫用） */
export function turnArrow(f: Figure, [part, way]: Turn, grow = 1): { c: P2; line: string; tip: string; side: { x: number; y: number }; pts: { x: number; y: number }[] } {
  const s: SideName = part[0] === 'l' ? 'left' : 'right', fore = part.endsWith('Fore');
  const a = f[`${s}_${fore ? 'elbow' : 'shoulder'}`], b = f[`${s}_${fore ? 'wrist' : 'elbow'}`], c = lerp(a, b, fore ? 0.7 : 0.55), h = unit(add(b, mul(a, -1)));
  // 外旋 = 右手繞著「往手的方向」正轉（掌心從朝左轉到朝上），內旋相反；左手左右顛倒
  const sign = (way === 'out' ? 1 : -1) * (s === 'right' ? 1 : -1), m = Math.hypot(h.x, h.y), R = 0.1;
  // 圓圈靠近鏡頭的那一半往哪邊動
  const ax = m > 0.12 ? { x: h.x / m, y: h.y / m } : { x: 1, y: 0 }, mv = mul(cross(h, { x: 0, y: 0, z: -1 }), sign), mm = Math.hypot(mv.x, mv.y);
  const v = mm > 0.12 ? { x: mv.x / mm, y: mv.y / mm } : { x: 0, y: 1 };
  // 手朝著鏡頭時圓圈看起來比較圓；近的那一半往手肘（手朝鏡頭）或往手（手背對鏡頭）那邊凸
  const flat = R * Math.max(0.42, Math.abs(h.z)), bulge = h.z <= 0.05 ? -flat : flat;
  const at = (deg: number) => ({ x: c.x + v.x * R * Math.sin(deg * RAD) + ax.x * bulge * Math.cos(deg * RAD), y: c.y + v.y * R * Math.sin(deg * RAD) + ax.y * bulge * Math.cos(deg * RAD) });
  const from = -125, end = from + 230 * Math.max(0.25, grow), ps = Array.from({ length: 17 }, (_, i) => at(from + ((end - from) * i) / 16));
  const e = ps[16], back = at(end - 14), dx = e.x - back.x, dy = e.y - back.y, n = Math.hypot(dx, dy) || 1, ux = dx / n, uy = dy / n, L = 0.062, W = 0.044;
  const tip = `M${f2({ x: e.x + ux * L, y: e.y + uy * L })}L${f2({ x: e.x - uy * W, y: e.y + ux * W })}L${f2({ x: e.x + uy * W, y: e.y - ux * W })}Z`;
  return { c, line: `M${ps.map(f2).join('L')}`, tip, side: { x: -ax.y, y: ax.x }, pts: [...ps, { x: e.x + ux * L, y: e.y + uy * L }] };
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
export function segDist(p: { x: number; y: number }, a: P2, b: P2): number {
  const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy, t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L)) : 0;
  return Math.hypot(p.x - a.x - t * vx, p.y - a.y - t * vy);
}

// ── 衣服、上身、頭 ──
// 人形分成幾塊顏色：上衣、短褲、手腳。骨盆和肩膀有沒有轉、手擋在身體前面還是後面，不用靠細縫就看得出來。
/** 立體的一圈（腰圍、胸圍、袖口）：c = 中心、a 和 b = 兩個半徑的方向和長度 */
const ring = (c: Vec3, a: Vec3, b: Vec3, n = 18): Vec3[] => circleOf(n).map((q) => ({ x: c.x + a.x * q.x + b.x * q.y, y: c.y + a.y * q.x + b.y * q.y, z: c.z + a.z * q.x + b.z * q.y }));
/** 袖子、褲管：從 a（半徑 ra）到 b（半徑 rb），開口是平的；朝著鏡頭時開口變成橢圓 */
function cuff(a: Vec3, b: Vec3, ra: number, rb: number): string {
  const h = unit(add(b, mul(a, -1))), u = unit(Math.abs(h.y) < 0.9 ? cross(h, U) : cross(h, { x: 1, y: 0, z: 0 })), w = cross(h, u);
  return hullPath([{ p: a, r: ra }], ring(b, mul(u, rb), mul(w, rb), 14), 18);
}
/** 圓柱（手腳的一段）表面上看得到的那半圈：c = 圓心、h = 圓柱的方向、r = 半徑。從一邊的輪廓繞到另一邊 */
function halfRing(c: Vec3, h: Vec3, r: number, n = 6): Vec3[] {
  const m = Math.hypot(h.x, h.y), u: Vec3 = m > 1e-3 ? { x: -h.y / m, y: h.x / m, z: 0 } : { x: 1, y: 0, z: 0 }, w = mul(cross(h, u), -1);
  return Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI; return add(c, mul(u, Math.cos(a) * r), mul(w, Math.sin(a) * r)); });
}
/** 套在手腳上的一圈（護腕、襪子的條紋、袖口的白邊）：從 a 到 b 的 t0–t1 那一段 */
const band = (a: Vec3, b: Vec3, t0: number, t1: number, r0: number, r1 = r0): string => { const h = unit(add(b, mul(a, -1))); return plate([...halfRing(lerp(a, b, t0), h, r0), ...halfRing(lerp(a, b, t1), h, r1).reverse()]); };
/** 立體的一圈：圓心 c，θ = 0 在 a 的方向、90 度在 b 的方向 */
type Loop = { c: Vec3; a: Vec3; b: Vec3 };
const onLoop = (q: Loop, deg: number): Vec3 => add(q.c, mul(q.a, Math.cos(deg * RAD)), mul(q.b, Math.sin(deg * RAD)));
/** 這一圈朝著鏡頭的是哪一段（中間的角度；左右各 90 度）。整圈都側對鏡頭（從正上方看）時回傳 null */
function facing(q: Loop): number | null {
  const A = q.a.z / dot(q.a, q.a), B = q.b.z / dot(q.b, q.b), n = Math.hypot(q.a.z, q.b.z) / Math.hypot(Math.hypot(q.a.x, q.a.y, q.a.z), Math.hypot(q.b.x, q.b.y, q.b.z));
  return n < 0.06 ? null : Math.atan2(-B, -A) / RAD;
}
/** 角度 x 換成離 mid 最近的那一個（差 360 度的都是同一個方向） */
const nearTo = (x: number, mid: number) => x - 360 * Math.round((x - mid) / 360);
/** 衣服表面上的一片：每一圈各從 from 度到 to 度，只畫朝著鏡頭的部分。身體轉過去時會自己被擋住 */
function patch(loops: Loop[], from: (i: number) => number, to: (i: number) => number): string {
  const L: Vec3[] = [], R: Vec3[] = []; let area = 0;
  for (const [i, q] of loops.entries()) {
    const m = facing(q); if (m === null) return '';
    const a = from(i), b = to(i), k = nearTo((a + b) / 2, m) - (a + b) / 2, lo = Math.max(m - 90, Math.min(m + 90, a + k)), hi = Math.max(m - 90, Math.min(m + 90, b + k));
    area += hi - lo;
    // 最上面、最下面那一圈照弧線走，中間的只要兩端
    if (i === 0 || i === loops.length - 1) for (let j = 0; j <= 6; j++) (i ? R : L).push(onLoop(q, lo + ((hi - lo) * j) / 6));
    if (i > 0 && i < loops.length - 1) { L.push(onLoop(q, hi)); R.push(onLoop(q, lo)); }
  }
  // 順序：上緣（左 → 右）、右邊往下、下緣（右 → 左）、左邊往上
  const n = 7, top = L.slice(0, n), right = L.slice(n), left = R.slice(0, R.length - n).reverse(), bottom = R.slice(R.length - n).reverse();
  return area < 2 ? '' : plate([...top, ...right, ...bottom, ...left]);
}
/** 衣服表面上的一條線：每一圈的 deg 度連起來，轉到背面的那一段不畫 */
function seamOn(loops: Loop[], deg: (i: number) => number): string {
  let d = '', on = false;
  for (const [i, q] of loops.entries()) { const m = facing(q); if (m === null || Math.abs(nearTo(deg(i), m) - m) > 84) { on = false; continue; } d += `${on ? 'L' : 'M'}${f2(onLoop(q, deg(i)))}`; on = true; }
  return d;
}
/** 光從前上方來：陰影在手腳的這一側（畫面上的方向） */
const SHADE = { x: -0.5, y: 0.866 };
/** 手腳一段的陰影：貼著背光的那一邊，中間寬、兩頭尖。手腳轉到和光平行時慢慢變細，不會突然跳到另一邊 */
function toneOf(ks: Knot[], from = 0): string {
  const a = ks[0].p, b = ks[ks.length - 1].p, L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 0.05) return '';
  const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, k = nx * SHADE.x + ny * SHADE.y, sg = Math.sign(k), wide = Math.min(1, Math.abs(k) * 1.15) * 0.72, out: string[] = [], inn: string[] = [];
  const radius = (t: number) => { const i = Math.min(ks.length - 2, Math.max(0, ks.findIndex((_, j) => j && at(j) >= t) - 1)), u = (t - at(i)) / (at(i + 1) - at(i) || 1); return lerpN(ks[i].r, ks[i + 1].r, u); };
  function at(j: number): number { return Math.hypot(ks[j].p.x - a.x, ks[j].p.y - a.y) / L; }
  for (let i = 0; i <= 8; i++) { const t = from + ((1 - from) * i) / 8, r = radius(t), c = { x: lerpN(a.x, b.x, t), y: lerpN(a.y, b.y, t) }, w = wide * Math.sqrt(Math.sin((Math.PI * (i + 0.6)) / 9.2)); out.push(f2({ x: c.x + nx * sg * r, y: c.y + ny * sg * r })); inn.push(f2({ x: c.x + nx * sg * r * (1 - w), y: c.y + ny * sg * r * (1 - w) })); }
  return wide < 0.04 ? '' : `M${[...out, ...inn.reverse()].join('L')}Z`;
}
/** 上衣從領口到下襬的每一圈：[脊椎上的位置（0 = 髖、1 = 肩）, 半寬, 半厚, 往前多少, 白色從側面算起幾度開始, 陰影多寬（度）] */
const KIT = (() => {
  const K = [[0.93, 0.13, 0.086, 0.013, 62, 8], [0.74, 0.15, 0.098, 0.018, 31, 22], [0.57, 0.136, 0.0905, 0.009, 27, 30], [0.4, 0.122, 0.083, 0, 30, 34], [0.23, 0.136, 0.0915, -0.004, 38, 30], [0.07, 0.15, 0.1, -0.008, 48, 20]];
  // 每兩圈中間補兩圈（Catmull–Rom），滾邊才是順的弧線
  return K.flatMap((b, i) => { const a = K[i - 1] ?? b, c = K[i + 1], e = K[i + 2] ?? c; return !c ? [b] : [0, 1 / 3, 2 / 3].map((u) => b.map((_, j) => b[j] + 0.5 * u * (c[j] - a[j] + u * (2 * a[j] - 5 * b[j] + 4 * c[j] - e[j] + u * (3 * (b[j] - c[j]) + e[j] - a[j]))))); });
})();
/**
 * 上衣扭轉的皺褶：肩膀比骨盆多轉 tw 度（正 = 右肩往前）時，布從一邊的髖部斜斜地拉到另一邊的肩膀。
 * 扭得越多越寬，8 度以下不畫。每條中間寬、兩頭尖，轉到背面的不畫。
 */
function foldsOn(loops: Loop[], tw: number): string {
  const k = Math.max(0, Math.min(1, (Math.abs(tw) - 8) / 26)), n = loops.length; if (!k) return '';
  const s = Math.sign(tw); let d = '';
  for (let j = 0; j < 8; j++) {
    // 每條長短、高低錯開一點，不會像條紋衫
    const i0 = 3 + (j % 3), i1 = n - 2 - ((j * 2) % 3), L: string[] = [], R: string[] = [];
    for (let i = i0; i <= i1; i++) {
      const m = facing(loops[i]), u = (i - i0) / (i1 - i0), deg = j * 45 + 12 + s * 46 * (0.5 - u), w = 5.5 * k * Math.sin(Math.PI * u) ** 0.8;
      if (m === null || Math.abs(nearTo(deg, m) - m) > 80) { if (L.length) break; continue; }
      L.push(f2(onLoop(loops[i], deg - w / 2))); R.push(f2(onLoop(loops[i], deg + w / 2)));
    }
    if (L.length > 3) d += `M${[...L, ...R.reverse()].join('L')}Z`;
  }
  return d;
}
/** 短褲前面的褲繩：跟著骨盆轉，從正面、斜前方看得到骨盆朝哪裡 */
function cordsOn(q: Loop, up: Vec3): string {
  const m = facing(q); if (m === null || Math.abs(nearTo(90, m) - m) > 62) return '';
  return [[84, 77, 0.075], [96, 101, 0.062]].map(([a, b, l]) => `M${f2(onLoop(q, a))}L${f2(add(onLoop(q, b), mul(up, -l)))}`).join('');
}
/** 肩髖分離：沿著脊椎看，肩膀連線比骨盆連線多轉幾度（正 = 右肩往前）。前傾、側彎不影響 */
export function twistOf(f: Figure): number {
  const up = unit(add(pt(f, 'midSh'), mul(pt(f, 'midHip'), -1))), flat = (a: Vec3, b: Vec3) => { const v = add(a, mul(b, -1)); return unit(add(v, mul(up, -dot(v, up)))); };
  const h = flat(f.right_hip, f.left_hip), s = flat(f.right_shoulder, f.left_shoulder);
  return Math.atan2(dot(cross(h, s), up), dot(h, s)) / RAD;
}
/** 上身：胸、腰、下襬、骨盆各一圈，照 3D 位置投影，所以側面有胸有臀，肩膀和骨盆轉到不同方向時也看得出來 */
function torsoPaths(f: Figure): { shirt: string; shorts: string; collar: string; /** 上衣前面的白色、黃滾邊、下襬、陰影 */ white: string; pipe: string; hem: string; tone: string; /** 扭轉的皺褶、短褲前面的褲繩 */ folds: string; cords: string } {
  const sp = pt(f, 'midSh'), hp = pt(f, 'midHip'), up = unit(add(sp, mul(hp, -1)));
  const hr = unit(add(f.right_hip, mul(f.left_hip, -1))), sr = unit(add(f.right_shoulder, mul(f.left_shoulder, -1)));
  /** 脊椎上 t 的位置（0 = 髖、1 = 肩）：寬 w、厚 d（都是半徑）、往前 o。脊椎有彎時，每一圈跟著那一段的方向斜 */
  const blow = flutter(f.flow?.hip, 0.011, 0.022);
  const loop = (t: number, w: number, d: number, o = 0): Loop => { const low2 = Math.max(0, (0.42 - t) / 0.35) ** 2; const r = unit(lerp(hr, sr, t)), along = unit(add(add(sp, mul(hp, -1)), mul(f.spine, 4 * (1 - 2 * t)))), fw = unit(cross(along, r)); return { c: add(lerp(hp, sp, t), mul(f.spine, 4 * t * (1 - t)), mul(fw, o), mul(blow, low2)), a: mul(r, w), b: mul(fw, d) }; };
  const at = (...q: Parameters<typeof loop>): Vec3[] => { const l = loop(...q); return ring(l.c, l.a, l.b); };
  const back = unit(cross(hr, up));
  const ls = toward(f.left_shoulder, sp, 0.05), rs = toward(f.right_shoulder, sp, 0.05), low = (p: Vec3) => add(p, mul(up, -0.012));
  const chest = at(0.74, 0.15, 0.098, 0.018), waist = [...at(0.44, 0.1235, 0.0835), ...at(0.36, 0.1235, 0.0835)], hem = at(0.07, 0.15, 0.1, -0.008), nape: Knot = { p: add(sp, mul(up, 0.012)), r: 0.056 };
  // 和標誌裡的人穿同一件：前面白，兩側、肩膀和背後藍，白和藍中間一條黃滾邊。每一圈由上到下
  const body = KIT.map((k) => loop(k[0], k[1], k[2], k[3]));
  const lo = KIT.map((k) => k[4]), dark = KIT.map((k) => k[5]), mid0 = body[KIT.length >> 1], m = facing(mid0), sides = m === null ? null : ([-1, 1] as const).map((q) => { const e = onLoop(mid0, m + 90 * q), v = add(e, mul(mid0.c, -1)), n = Math.hypot(v.x, v.y) || 1; return { q, k: (v.x * SHADE.x + v.y * SHADE.y) / n }; }).sort((x, y) => y.k - x.k)[0];
  return {
    white: patch(body, (i) => lo[i], (i) => 180 - lo[i]),
    pipe: seamOn(body, (i) => lo[i]) + seamOn(body, (i) => 180 - lo[i]),
    hem: `M${(m === null ? [] : Array.from({ length: 9 }, (_, i) => onLoop(body[body.length - 1], m - 72 + i * 18))).map(f2).join('L')}`.replace(/^M$/, ''),
    tone: m === null || !sides || sides.k < 0.05 ? '' : patch(body, (i) => (sides.q < 0 ? m - 90 : m + 90 - dark[i] * Math.min(1, sides.k * 1.6)), (i) => (sides.q < 0 ? m - 90 + dark[i] * Math.min(1, sides.k * 1.6) : m + 90)),
    shirt: hullPath([{ p: low(ls), r: 0.054 }, { p: low(rs), r: 0.054 }, nape], chest) + hullPath([], [...chest, ...waist]) + hullPath([], [...waist, ...hem]),
    shorts: hullPath([{ p: toward(f.left_hip, hp, 0.008), r: 0.064 }, { p: toward(f.right_hip, hp, 0.008), r: 0.064 }, { p: add(hp, mul(back, 0.03), mul(up, -0.005)), r: 0.082 }, { p: add(hp, mul(up, -0.06)), r: 0.04 }], at(0.16, 0.122, 0.088)),
    folds: foldsOn(body, twistOf(f)),
    cords: cordsOn(loop(0.05, 0.126, 0.1, -0.004), up),
    collar: hullPath([nape, { p: toward(low(ls), sp, 0.05), r: 0.045 }, { p: toward(low(rs), sp, 0.05), r: 0.045 }]),
  };
}
/** 頭皮上的每一撮頭髮：[前, 右, 上, 翹多高]。位置固定在頭上，從哪個角度看都有，轉頭時跟著轉。前額和頭頂高、後腦低 */
const TUFTS = [[0, 1], [24, 6], [47, 11], [70, 15], [93, 16]].flatMap(([tilt, n], ring) => Array.from({ length: n }, (_, i) => {
  // 以頭頂偏前面的方向為中心，一圈一圈往外排，每一撮錯開一點
  const a = ((i + ring * 0.37) / n) * 2 * Math.PI + 0.25 * Math.sin(i * 5.1 + ring), t = (tilt + 5 * Math.sin(i * 3.7 + ring * 2)) * RAD, x = Math.sin(t) * Math.cos(a), y = Math.sin(t) * Math.sin(a), z = Math.cos(t), c = Math.cos(32 * RAD), k = Math.sin(32 * RAD);
  const f = x * c + z * k, u = z * c - x * k;
  return [f, y, u, (0.24 + 0.14 * Math.max(0, f)) * (0.8 + 0.2 * Math.sin(i * 2.3 + ring)) * Math.max(0.15, Math.min(1, 0.55 + 0.7 * u + 0.35 * f))] as const;
}));
/** 一撮多寬：離中心 15 度就貼回頭皮 */
const TUFT_COS = Math.cos(15 * RAD);
/** 頭：頭頂、下巴、鼻子；hair = 頭髮那一塊（頭頂到後腦，前面和頭頂是一撮一撮的）；glint = 頭髮上的亮線；ear = 朝著鏡頭的耳朵。從側面、背面看都知道臉朝哪邊 */
function headPaths(f: Figure): { head: string; hair: string; glint: string; ear: string; tone: string } {
  const c = f.head, r = unit(add(f.right_ear, mul(f.left_ear, -1))), n0 = add(f.nose, mul(mid(f.left_ear, f.right_ear), -1)), fw = unit(add(n0, mul(r, -dot(n0, r)))), u0 = cross(r, fw), up = dot(u0, add(c, mul(pt(f, 'midSh'), -1))) > 0 ? u0 : mul(u0, -1);
  const P = (o: number, u: number, s = 0): Vec3 => add(c, mul(fw, o), mul(up, u), mul(r, s)), R = 0.1, o = P(-0.006, 0.014);
  const head = hullPath([{ p: o, r: R - 0.002 }, { p: P(0.03, -0.056, 0.014), r: 0.056 }, { p: P(0.03, -0.056, -0.014), r: 0.056 }], [], 24) + hullPath([{ p: P(0.07, 0.014), r: 0.024 }, { p: P(0.07, -0.026), r: 0.024 }, { p: P(0.11, -0.016), r: 0.01 }]);
  // 頭髮：球面上的一塊（髮際線 → 後腦下緣）。看得到的範圍 = 髮際線在前面的那一段 ＋ 頭的邊緣屬於頭髮的那一段
  const ax = add(mul(up, Math.cos(38 * RAD)), mul(fw, -Math.sin(38 * RAD))), a2 = cross(ax, r), q = 88 * RAD, N = 96, RH = R + 0.004;
  const around = (g: (t: number) => Vec3) => Array.from({ length: N }, (_, i) => g((i / N) * 2 * Math.PI));
  /** 一圈裡連續合格的那一段，從頭接到尾 */
  const run = (ds: Vec3[], ok: (d: Vec3) => boolean) => { const at = ds.findIndex((d, i) => ok(d) && !ok(ds[(i + N - 1) % N])); return (at < 0 ? ds : [...ds.slice(at), ...ds.slice(0, at)]).filter(ok); };
  const line = run(around((t) => add(mul(ax, Math.cos(q)), mul(r, Math.sin(q) * Math.cos(t)), mul(a2, Math.sin(q) * Math.sin(t)))), (d) => d.z <= 0);
  const rim = run(around((t) => ({ x: Math.cos(t), y: Math.sin(t), z: 0 })), (d) => dot(d, ax) > Math.cos(q));
  /** 這個方向的頭髮往外翹多少（1 = 貼著頭） */
  const tuft = (d: Vec3) => { const a = dot(d, fw), b = dot(d, r), c1 = dot(d, up); let k = 0; for (const [x, y, z, h] of TUFTS) { const c2 = a * x + b * y + c1 * z; if (c2 > TUFT_COS) k = Math.max(k, h * (1 - Math.sqrt((1 - c2) / (1 - TUFT_COS)))); } return 1 + k; };
  if (line.length && rim.length) { const e = line[line.length - 1], far = (d: Vec3) => Math.hypot(d.x - e.x, d.y - e.y); if (far(rim[0]) > far(rim[rim.length - 1])) rim.reverse(); }
  const wind = flutter(f.flow?.head, 0.011, 0.028);
  // 亮線：頭頂往後梳的兩三條，只畫朝著鏡頭的
  const glint = [-0.75, -0.28, 0.28, 0.75].map((s) => { const g = [0.1, 0.45, 0.8].map((t) => unit(add(mul(up, Math.cos(t - 0.35)), mul(fw, -Math.sin(t - 0.35)), mul(r, s)))); return g.every((d) => d.z < -0.12) ? `M${g.map((d) => f2(add(o, mul(d, RH * 0.96)))).join('L')}` : ''; }).join('');
  // 耳朵：哪一邊朝著鏡頭就畫哪一邊，正面看時兩邊都只剩一條邊
  const ears = ([-1, 1] as const).filter((s) => r.z * s < -0.25).map((s) => { const e = P(-0.03, -0.018, s * 0.088), k = Math.min(1, (-r.z * s - 0.25) / 0.4); return { e, k }; });
  return {
    head, glint, hair: plate([...line.map((d) => mul(d, RH)), ...rim.map((d) => { const q = tuft(d); return add(mul(d, RH * q), mul(wind, (q - 1) * 6), mul(fw, (q - 1) * 0.045)); })].map((d) => add(o, d))),
    ear: ears.map(({ e, k }) => hullPath([{ p: add(e, mul(up, 0.009)), r: 0.021 * k }, { p: add(e, mul(up, -0.014), mul(fw, 0.005)), r: 0.013 * k }], [], 10)).join(''),
    tone: ears.map(({ e, k }) => hullPath([{ p: add(e, mul(up, 0.008), mul(fw, -0.002)), r: 0.0095 * k }, { p: add(e, mul(up, -0.008), mul(fw, 0.003)), r: 0.006 * k }], [], 8)).join(''),
  };
}

/** 球的種類：排球、籃球、棒球、桌球、羽球，顏色和樣子不一樣 */
export type BallKind = 'vb' | 'bb' | 'bs' | 'tt' | 'sc';
/** 畫多大（半徑，公尺）。棒球、桌球、羽球比真的大一點（真的是 3.7、2、3.4 公分）：照真的大小畫，手機上會看不到 */
export const BALL_R: Record<BallKind, number> = { vb: 0.11, bb: 0.11, bs: 0.045, tt: 0.032, sc: 0.05 };
/** 這個動作用哪一種球 */
export const ballKindOf = (id: string): BallKind => (id.startsWith('vb_') || id.startsWith('volleyball') ? 'vb' : id.startsWith('bs_') ? 'bs' : id.startsWith('tt_') ? 'tt' : id.startsWith('bd_') ? 'sc' : 'bb');
/** 羽球：半圓的球頭加一圈羽毛。球頭朝著飛的方向（aim）；r = 羽毛那一圈的半徑 */
export function shuttlePaths(c: Vec3, aim: Vec3, r: number): { skirt: string; ribs: string; cork: string } {
  const d = unit(aim), u = unit(Math.abs(d.y) < 0.9 ? cross(d, U) : cross(d, { x: 1, y: 0, z: 0 })), w = cross(d, u);
  const nose = add(c, mul(d, r * 1.05)), neck = add(c, mul(d, r * 0.75)), tail = add(c, mul(d, -r * 1.05)), rim = ring(tail, mul(u, r), mul(w, r), 16), base = ring(neck, mul(u, r * 0.36), mul(w, r * 0.36), 16);
  return { skirt: hullPath([], [...rim, ...base]), ribs: rim.filter((_, i) => i % 2 === 0).map((p, i) => `M${f2(p)}L${f2(base[i * 2])}`).join('') + `M${rim.map(f2).join('L')}Z`, cork: hullPath([{ p: nose, r: r * 0.36 }, { p: neck, r: r * 0.36 }]) };
}
/** 球上的縫線（SVG 路徑），圓心 x、y，半徑 r */
export function seamPath(kind: BallKind, x: number, y: number, r: number): string {
  const at = (u: number, v: number, turn = 0) => { const c = Math.cos(turn), s = Math.sin(turn); return f2({ x: x + r * (u * c - v * s), y: y + r * (u * s + v * c) }); };
  if (kind === 'tt' || kind === 'sc') return ''; // 桌球沒有縫線；羽球用 shuttlePaths
  // 排球：三組弧線，每組一長一短；籃球：十字加左右兩道弧；棒球：左右兩道弧
  if (kind === 'vb') return [0, 1, 2].map((i) => { const t = 0.35 + (i * 2 * Math.PI) / 3; return `M${at(0, 0, t)}Q${at(0.62, 0.1, t)} ${at(0.86, 0.51, t)}M${at(0.36, -0.26, t)}Q${at(0.76, -0.2, t)} ${at(0.995, 0.1, t)}`; }).join('');
  const side = (k: number) => `M${at(k * 0.72, -0.69)}Q${at(k * 0.22, 0)} ${at(k * 0.72, 0.69)}`;
  return kind === 'bb' ? `M${at(-1, 0)}L${at(1, 0)}M${at(0, -1)}L${at(0, 1)}${side(1)}${side(-1)}` : side(1) + side(-1);
}

/** 畫身體用的一筆：填滿（有 sw 時加外框線）的路徑，或一個圓。cls 決定顏色：SVG 用 CSS，畫布用 figurePaint.ts */
export type Shape = { cls: string; sw?: number; /** 有多遠（0 近、1 遠）：動畫的顏色慢慢變，不會突然跳 */ far?: number; } & ({ d: string } | { c: P2; r: number });
function gloveShapes(m: ReturnType<typeof glovePaths>, isFar: boolean, far: number, icon: boolean): Shape[] {
  const c = (n: string) => `${n}${isFar ? ' pf-far' : ''}`;
  return [{ d: m.web + m.d, cls: 'pf-gap', sw: GAP }, { d: m.web, cls: c('pf-mitt-web'), far }, { d: m.d, cls: c('pf-mitt'), far }, ...(icon ? [] : [...(m.pocket ? [{ d: m.pocket, cls: c('pf-mitt-web'), far }] : []), { d: m.seams, cls: c('pf-mitt-seam pf-ln'), sw: 0.007 }])];
}
/** 身體的每一筆（照遠近排好）、地上的影子、每段骨頭佔的位置（度數標籤要避開）。說明圖和標準示範的動畫用同一套，畫出來才一樣 */
export function bodyShapes(figs: Figure[], hi: ReadonlySet<Part> = new Set(), opt: { racket?: LandmarkName; bat?: boolean; glove?: 'left' | 'right'; /** 小圖示：手畫成一個圓就好 */ icon?: boolean } = {}): { items: { z: number; shapes: Shape[] }[]; shadows: { cx: number; rx: number; /** 離地越高越淡（1 = 踩在地上） */ k: number }[]; bones: { a: P2; b: P2; w: number }[] } {
  // 遠的先畫、近的蓋在上面
  const items: { z: number; shapes: Shape[] }[] = [];
  const shadows: { cx: number; rx: number; k: number }[] = [], bones: { a: P2; b: P2; w: number }[] = [];
  for (const f of figs) {
    const zMid = (f.left_hip.z + f.right_hip.z) / 2;
    const chains = CHAINS.map((chain) => { const parts = chain.map((k) => ({ k, knots: knotsOf(f, k) })), all = parts.flatMap((p) => p.knots); return { chain, parts, zz: all.reduce((t, q) => t + q.p.z, 0) / all.length }; });
    // 腿：兩條都往後彎（側身跳起來）時，兩條都比骨盆遠；近的那條照樣畫深色，只有比它更遠的才變淡
    const zLeg = Math.max(zMid, Math.min(...chains.filter((c) => c.chain[0].endsWith('Thigh')).map((c) => c.zz)));
    for (const { chain, parts, zz } of chains) {
      const zRef = chain[0].endsWith('Thigh') ? zLeg : zMid, far = zz > zRef + 0.03;
      // 腳和上身差不多一樣深（正面看）時：畫在「上身的縫」和「上身」中間，大腿和骨盆接成一塊，髖部不會被縫切開；
      // 手照常蓋在上身前面，看得出手臂和身體分開
      // （這隻腳的髖和上身一樣深、膝蓋沒有明顯往鏡頭伸出來；深蹲正面看時大腿朝著鏡頭，照常蓋在上身前面，看得出前後）
      const hipK = parts[0].knots[0].p, kneeK = parts[0].knots[parts[0].knots.length - 1].p;
      const fuse = chain[0].endsWith('Thigh') && Math.abs(hipK.z - zMid) < 0.085 && Math.abs(kneeK.z - hipK.z) < 0.2;
      const z = fuse ? zMid + 0.002 : zz;
      // 度數標籤要避開的線段：關節到關節一段（手腕、腳跟也算關節；小腿肚那些中間的圓不算）
      for (const p of parts) {
        const js = p.knots.flatMap((q, i) => (q.j ? [i] : []));
        for (let i = 1; i < js.length; i++) bones.push({ a: p.knots[js[i - 1]].p, b: p.knots[js[i]].p, w: 2 * Math.max(...p.knots.slice(js[i - 1], js[i] + 1).map((q) => q.r)) });
      }
      // 手臂：最後一個圓是「拳頭大小的手」，只用來算遠近和避開標籤；畫的時候換成有掌心、有手指的手
      const sd: SideName | null = chain[0].endsWith('Upper') ? (chain[0][0] === 'l' ? 'left' : 'right') : null, mitt = sd && f === figs[0] && opt.glove === sd ? glovePaths(f, sd) : null, hand = sd && !opt.icon && !mitt ? handPaths(f, sd) : null;
      if (sd && hand) bones.push({ a: f[`${sd}_wrist`], b: fingertip(f, sd), w: 0.06 });
      if (sd && mitt) { const tips = gloveTips(f, sd); bones.push({ a: f[`${sd}_wrist`], b: tips[1], w: 0.15 }, { a: f[`${sd}_wrist`], b: tips[4], w: 0.05 }); }
      // 縫從上臂、大腿的中段才開始：肩膀和上衣、髖部和短褲接成一塊，不會像零件拼起來的
      const root = parts[0], rk0 = root.knots[0], rk1 = root.knots[root.knots.length - 1], arm = root.k.endsWith('Upper');
      const skip = arm ? 0.3 : 0.42, gapTop = knotPath([{ p: lerp(rk0.p, rk1.p, skip), r: lerpN(rk0.r, rk1.r, skip) }, rk1]);
      // 穿著衣服時，大腿的皮膚從褲管裡面才開始畫：大腿根部才不會在褲頭上面凸出一個圓
      const dressed = !opt.icon && !hi.has(root.k), bare = (p: { k: LimbPart; knots: Knot[] }) => knotPath(dressed && p === root ? [{ p: lerp(rk0.p, rk1.p, 0.45), r: lerpN(rk0.r, rk1.r, 0.45) }, rk1] : p.knots);
      const legSide: SideName = chain[0][0] === 'l' ? 'left' : 'right', shoe = arm ? null : shoePath(f, legSide);
      const d = parts.map((p) => ((hand || mitt) && p.k.endsWith('Fore') ? knotPath(p.knots.slice(0, -1)) + (hand?.d ?? '') : p.k.endsWith('Foot') ? shoe!.d : bare(p)));
      if (sd && opt.racket?.startsWith(sd)) {
        // 球拍畫在手的後面一點點：手指蓋住拍柄，看起來是握著的。拍頭在身體後面時，照真的遠近被身體擋住
        const rk = racketOf(f, opt.racket, opt.bat), seg = (a: P2, b: P2) => `M${f2(a)}L${f2(b)}`, rim = `M${rk.rim.map(f2).join('L')}Z`;
        // （手朝著鏡頭伸過來、拍頭比手更靠近鏡頭時，畫在手的前面）
        const near = rk.c.z < gripAt(f, sd).z - 0.06, from = near ? lerp(rk.butt, rk.throat, 0.3) : rk.butt, shaft = seg(from, rk.throat);
        items.push({ z: near ? z - 0.0005 : Math.max(rk.c.z, z + 0.0005), shapes: [
          ...(near && opt.bat ? [] : [{ d: shaft, cls: 'pf-gap', sw: 0.055 }]), { d: shaft, cls: 'pf-prop', sw: opt.icon ? 0.04 : opt.bat ? 0.034 : 0.026 },
          // 桌球拍：掌心那一面（正手面）紅色、另一面黑色，看得出用哪一面打
          { d: rim, cls: opt.bat && !opt.icon ? (handFrame(f, sd).n.z < 0 ? 'pf-bat-fore' : 'pf-bat-back') : 'pf-prop-head', sw: opt.icon ? 0.035 : opt.bat ? 0.012 : 0.022 }, ...(opt.icon ? [] : rk.strings.map(([a, b]): Shape => ({ d: seg(a, b), cls: 'pf-string', sw: 0.006 }))),
        ] });
        bones.push({ a: rk.butt, b: rk.throat, w: 0.03 }, { a: rk.rim[0], b: rk.rim[14], w: 0.1 }, { a: rk.rim[7], b: rk.rim[21], w: 0.1 });
      }
      // 先畫一圈底色（和卡片同色），再畫本體：手擋在身體前面、兩腳交叉時有一條細縫，分得出前後
      const farK = Math.max(0, Math.min(1, (zz - zRef - 0.01) / 0.07));
      // 袖子到上臂中間、褲管到大腿中間。要看的部位整段塗藍色，不畫衣服；小圖示只有一個顏色，也不畫
      const wear: Shape[] = !dressed ? [] : [{ d: arm ? cuff(rk0.p, lerp(rk0.p, rk1.p, 0.5), 0.055, 0.054) : cuff(lerp(rk0.p, rk1.p, 0.1), lerp(rk0.p, rk1.p, 0.55), 0.064, 0.072), cls: `${arm ? 'pf-shirt' : 'pf-shorts'}${far ? ' pf-far' : ''}`, far: farK }];
      const cl = (c: string, ln?: 1) => `${c}${ln ? ' pf-ln' : ''}${far ? ' pf-far' : ''}`, end = parts[1], ek = end.knots, limb = (p: { k: LimbPart }, q: string): Shape => ({ d: q, cls: `${p.k.endsWith('Foot') ? 'pf-shoe' : 'pf-limb'}${far ? ' pf-far' : ''}${hi.has(p.k) ? ' pf-hi' : ''}`, far: farK });
      /** 要看的部位（塗成黃色）的陰影 */
      const glow = (ks: Knot[], from: number): Shape => ({ d: toneOf(ks, from), cls: cl('pf-hi-tone'), far: farK });
      const shapes: Shape[] = [gapTop, ...d.slice(1)].map((q): Shape => ({ d: q, cls: 'pf-gap', sw: GAP }));
      if (opt.icon) shapes.push(...parts.map((p, n) => limb(p, d[n])), ...(mitt ? gloveShapes(mitt, far, farK, true) : []));
      else if (arm) {
        // 手指往鏡頭伸過來時，手蓋在護腕上面；往後指時，護腕蓋在手上面
        const rf = ek[ek.length - 2].r, foreOnly = limb(end, knotPath(ek.slice(0, -1))), palm: Shape[] = hand?.palm ? [{ d: hand.palm, cls: cl('pf-palm'), far: farK }] : [], hands: Shape[] = hand ? [limb(end, hand.d), ...palm] : [], toCam = !!sd && handFrame(f, sd).h.z < 0;
        const el = ek[0].p, wr = ek[ek.length - 2].p, cuffs: Shape[] = hi.has(end.k) ? [glow(ek.slice(0, -1), 0.05)] : [{ d: toneOf(ek.slice(0, -1), 0.05), cls: cl('pf-tone'), far: farK }, { d: band(el, wr, 0.79, 0.97, rf + 0.006, rf + 0.005), cls: cl('pf-trim'), far: farK }];
        shapes.push(limb(root, d[0]), ...(dressed ? [] : [glow(root.knots, 0.1)]), ...(toCam ? [] : hands), foreOnly, ...cuffs, ...(toCam ? hands : []), ...wear);
        if (dressed) shapes.push({ d: toneOf([{ p: rk0.p, r: 0.055 }, { p: lerp(rk0.p, rk1.p, 0.5), r: 0.054 }, rk1], 0.1), cls: cl('pf-tone'), far: farK }, { d: band(rk0.p, rk1.p, 0.35, 0.42, 0.0555), cls: cl('pf-edge'), far: farK });
        if (mitt) shapes.push(...gloveShapes(mitt, far, farK, false));
      } else {
        const foot = parts[2], kn = ek[0].p, an = ek[ek.length - 1].p, side = legSide === 'left' ? -1 : 1, hd = unit(add(rk1.p, mul(rk0.p, -1)));
        shapes.push(limb(root, d[0]), ...(dressed ? [] : [glow(root.knots, 0.05)]), limb(end, d[1]));
        if (hi.has(end.k)) shapes.push(glow(ek, 0.06));
        else shapes.push({ d: toneOf(ek, 0.06), cls: cl('pf-tone'), far: farK }, { d: band(kn, an, 0.4, 0.5, 0.0535, 0.0505), cls: cl('pf-stripe'), far: farK }, { d: band(kn, an, 0.545, 0.6, 0.0495, 0.0475), cls: cl('pf-trim'), far: farK });
        if (!hi.has(foot.k)) shapes.push({ d: d[2], cls: cl('pf-edge'), sw: 0.018, far: farK });
        shapes.push(limb(foot, d[2]));
        if (!hi.has(foot.k)) shapes.push({ d: shoe!.sole, cls: cl('pf-glint', 1), sw: 0.007, far: farK }, { d: shoe!.laces, cls: cl('pf-edge', 1), sw: 0.0065, far: farK });
        shapes.push(...wear);
        if (dressed) {
          // 短褲外側的白條：從褲頭到褲管，跟著大腿轉
          const lat0 = mul(unit(add(f.right_hip, mul(f.left_hip, -1))), side), la = unit(add(lat0, mul(hd, -dot(lat0, hd)))), fw = cross(la, hd), tube = [0.06, 0.2, 0.4, 0.55].map((t): Loop => { const r = lerpN(0.0645, 0.072, (t - 0.1) / 0.45); return { c: lerp(rk0.p, rk1.p, t), a: mul(la, r), b: mul(fw, r) }; });
          shapes.push({ d: toneOf([{ p: rk0.p, r: 0.064 }, { p: lerp(rk0.p, rk1.p, 0.55), r: 0.072 }], 0), cls: cl('pf-tone'), far: farK }, { d: patch(tube, () => -15, () => 15), cls: cl('pf-edge'), far: farK }, { d: toneOf([{ p: lerp(rk0.p, rk1.p, 0.55), r: 0.058 }, rk1], 0), cls: cl('pf-tone'), far: farK });
        }
      }
      items.push({ z, shapes: shapes.filter((q) => !('d' in q) || q.d) });
    }
    // 上身：上衣蓋在短褲外面
    const sp = pt(f, 'midSh'), hp = pt(f, 'midHip'), tc = hi.has('trunk') ? ' pf-hi' : '', plain = !!tc || !!opt.icon, { shirt, shorts, collar, white, pipe, hem, tone, folds, cords } = torsoPaths(f);
    bones.push({ a: hp, b: sp, w: 0.21 });
    // 上身的縫比正面看時的腳先畫：腳畫在縫上面、上身下面，接成一塊
    items.push({ z: zMid + 0.003, shapes: [{ d: shorts, cls: 'pf-gap', sw: GAP }, { d: shirt, cls: 'pf-gap', sw: GAP }] });
    const some = (list: Shape[]) => list.filter((q) => !('d' in q) || q.d);
    items.push({ z: zMid + 0.001, shapes: some([{ d: shorts, cls: 'pf-shorts' }, ...(opt.icon ? [] : [{ d: cords, cls: 'pf-edge pf-ln', sw: 0.008 }]), { d: shirt, cls: `pf-shirt${tc}` }, ...(opt.icon ? [] : [{ d: tone, cls: tc ? 'pf-hi-tone' : 'pf-tone' }, ...(tc ? [{ d: folds, cls: 'pf-hi-tone' }] : [])]), ...(plain ? [] : [{ d: white, cls: 'pf-edge' }, { d: tone, cls: 'pf-tone' }, { d: folds, cls: 'pf-fold' }, { d: hem, cls: 'pf-edge pf-ln', sw: 0.009 }, { d: pipe, cls: 'pf-trim pf-ln', sw: 0.013 }])]) });
    // 脖子和頭：蓋在上身上面，但手舉到臉前面時手在上面。頭外面那圈縫會切到肩膀，所以領口補畫一次
    const c = f.head, hc = hi.has('head') ? ' pf-hi' : '', { head, hair, glint, ear, tone: earTone } = headPaths(f);
    bones.push({ a: c, b: c, w: HEAD_DRAW * 2 });
    const neck = knotPath([{ p: lerp(sp, c, opt.icon ? 0.16 : 0.4), r: 0.047 }, { p: lerp(sp, c, 0.7), r: 0.045 }]);
    items.push({ z: Math.min(c.z, zMid) - 0.002, shapes: [{ d: head, cls: 'pf-gap', sw: GAP }, { d: collar, cls: `pf-shirt${tc}` }, { d: neck, cls: `pf-limb${hc}` }, // 下顎投在脖子上的影子（頭蓋在上面，只露出下緣）；領口
      ...(opt.icon || hc ? [] : [{ d: band(sp, c, 0.44, 0.72, 0.0465), cls: 'pf-tone' }]), ...(plain ? [] : [{ d: band(sp, c, 0.09, 0.27, 0.056, 0.05), cls: 'pf-neck' }]), { d: head, cls: `pf-head${hc}` }, ...(opt.icon ? [] : some([{ d: hair, cls: 'pf-edge', sw: 0.014 }, { d: hair, cls: 'pf-hair' }, { d: glint, cls: 'pf-glint pf-ln', sw: 0.006 }, { d: ear, cls: `pf-head${hc}` }, { d: earTone, cls: 'pf-tone' }]))] });
    // 地上的影子：兩腳中間，跳起來時影子還在地上
    const feet = [f.left_heel, f.left_foot_index, f.right_heel, f.right_foot_index].map((q) => q.x);
    const fx = Math.min(...feet), fX = Math.max(...feet);
    const up = Math.max(0, Math.min(1, (f.ground - Math.max(f.left_heel.y, f.left_foot_index.y, f.right_heel.y, f.right_foot_index.y)) / 0.5));
    shadows.push({ cx: (fx + fX) / 2, rx: ((fX - fx) / 2 + 0.2) * (1 - 0.35 * up), k: 1 - 0.55 * up });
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
let figureNo = 0;
export function figureSvg(figs: Figure[], marks: Marks = {}, top = 2.3, label = '', opt: { icon?: boolean } = {}): SafeHtml {
  const g = figs[0].ground, e = extent(figs, marks), icon = !!opt.icon;
  let minX = e.minX - 0.22, maxX = e.maxX + 0.22, y0 = g - top;
  const hi = new Set(icon ? [] : marks.hi ?? []);
  const line = (a: P2, b: P2, cls: string, sw?: number) => html`<line x1="${r2(a.x)}" y1="${r2(a.y)}" x2="${r2(b.x)}" y2="${r2(b.y)}" class="${cls}"${sw ? html` stroke-width="${sw}"` : ''}/>`;
  const body = bodyShapes(figs, hi, { racket: marks.racket, bat: marks.bat, glove: marks.glove, icon }), bones = body.bones;
  // 每張圖自己的漸層底；手腳之間的縫用同一個漸層填，才看不出是補上去的
  const bg = `pf-bg${++figureNo}`, paint = html` fill="url(#${bg})" stroke="url(#${bg})"`;
  const svgOf = (q: Shape) => ('d' in q ? html`<path d="${q.d}" class="${q.cls}"${q.cls === 'pf-gap' && !icon ? paint : ''}${q.sw ? html` stroke-width="${q.sw}"` : ''}/>` : html`<circle cx="${r2(q.c.x)}" cy="${r2(q.c.y)}" r="${q.r}" class="${q.cls}"/>`);
  const drawn = body.items.map((it) => html`${it.shapes.map(svgOf)}`);
  const shadows = body.shadows.map((q) => html`<ellipse cx="${r2(q.cx)}" cy="${r2(g)}" rx="${r2(q.rx)}" ry="0.035" class="pf-shadow"/>`);
  const guides: SafeHtml[] = [], props: SafeHtml[] = [], arcs: SafeHtml[] = [], tags: Rect[] = [];
  // 手舉高、跳起來的動作，圖比較高、整張縮得比較小：度數標籤跟著放大，在手機上和站著的動作差不多大
  const labelScale = Math.max(1, top / 2.2);
  // 度數標籤也要避開球（球拍已經算在身體的線段裡）
  const avoid = [...bones];
  if (marks.ball) { const b = ballAt(figs, marks), c = { x: b.x, y: b.y, z: 0 }; avoid.push({ a: c, b: c, w: b.r * 2 }); }
  // 旋轉箭頭也要避開：箭頭畫在最上面，度數放在它下面會被切到
  const arrows = icon ? [] : (marks.turn ?? []).map((t) => ({ name: TURN_NAME[t[1]], a: turnArrow(figs[0], t) }));
  for (const { a } of arrows) for (let i = 2; i < a.pts.length; i += 2) avoid.push({ a: { ...a.pts[i - 2], z: 0 }, b: { ...a.pts[i], z: 0 }, w: 0.075 });
  avoid.push(...arrows.map(({ a }) => { const q = { ...a.pts[a.pts.length - 1], z: 0 }, p = { ...a.pts[a.pts.length - 2], z: 0 }; return { a: p, b: q, w: 0.1 }; }));
  const picked = icon ? [] : figs.map((f) => pickArcs(f, marks, hi, figs.length > 1 ? 2 : 3)), shapes = picked.flat().map(arcShape);
  for (const [n, f] of figs.entries()) {
    if (icon) continue;
    for (const [a, b] of marks.line ?? []) guides.push(line(f[a], f[b], 'pf-guide'));
    if (marks.vert) { const p = pt(f, marks.vert); guides.push(line(p, { ...p, y: p.y - 0.75 }, 'pf-guide')); }
    for (const m of picked[n]) {
      if (m.lean) guides.push(line(m.b, m.a, 'pf-guide'));
      arcs.push(arcSvg(shapes[picked.flat().indexOf(m)], shapes, tags, avoid, g, labelScale));
    }
  }
  if (marks.baton) {
    // 握在棒子的後面那一段，前面留給接棒的人
    const c = gripAt(figs[marks.baton[0]], marks.baton[1].startsWith('left') ? 'left' : 'right');
    props.push(line({ ...c, x: c.x - 0.05 }, { ...c, x: c.x + 0.24 }, 'pf-baton'));
  }
  if (marks.ball) {
    const b = ballAt(figs, marks);
    // 球：實心圓加縫線
    const kind = marks.ball.kind ?? 'bb';
    if (kind === 'sc') { const q = shuttlePaths({ x: b.x, y: b.y, z: 0 }, marks.ball.aim ?? D, b.r); props.push(html`<g class="pf-ball pf-sc"><path d="${q.skirt}" class="pf-skirt"/><path d="${q.ribs}" class="pf-seam"/><path d="${q.cork}" class="pf-cork"/></g>`); }
    else props.push(html`<g class="pf-ball pf-${kind}"><circle cx="${r2(b.x)}" cy="${r2(b.y)}" r="${b.r}"/><path d="${seamPath(kind, b.x, b.y, b.r)}" class="pf-seam"/></g>`);
    const bc = { x: b.x, y: b.y, z: 0 };
    bones.push({ a: bc, b: bc, w: b.r * 2 });
  }
  const turns = arrows.map(({ name, a }) => turnSvg(a, name, shapes, tags, [...avoid, ...bones.slice(-1)], g, labelScale, paint));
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
  const back = html`<defs><linearGradient id="${bg}" gradientUnits="userSpaceOnUse" x1="${r2(minX)}" y1="${r2(y0)}" x2="${r2(maxX)}" y2="${r2(y1)}"><stop class="pf-bg-a"/><stop offset=".55" class="pf-bg-b"/><stop offset="1" class="pf-bg-c"/></linearGradient></defs><rect x="${r2(minX - w * 2)}" y="${r2(y0 - h * 2)}" width="${r2(w * 5)}" height="${r2(h * 5)}" fill="url(#${bg})"/>`;
  return html`<svg viewBox="${r2(minX)} ${r2(y0)} ${r2(w)} ${r2(h)}" width="${Math.round(w * 100)}" height="${Math.round(h * 100)}" class="pose-svg${wide ? ' wide' : ''}" role="img" aria-label="${label}">${back}
    <line x1="${r2(minX + 0.05)}" y1="${r2(g)}" x2="${r2(maxX - 0.05)}" y2="${r2(g)}" class="pf-ground"/>${shadows}${guides}
    ${drawn}${props}${arcs}${turns}
  </svg>`;
}

const mid = (a: Vec3, b: Vec3): Vec3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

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
  const t = `${labelOf(s.m)}°`, tw = (0.075 * t.length + 0.1) * k, th = 0.19 * k;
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
/** 旋轉箭頭＋「內旋」「外旋」的標籤：標籤放在箭頭旁邊的空位，不蓋到身體、關節、別的標籤 */
function turnSvg(t: ReturnType<typeof turnArrow>, name: string, arcs: ArcShape[], placed: Rect[], bones: { a: P2; b: P2; w: number }[], ground: number, k = 1, gap: SafeHtml | '' = ''): SafeHtml {
  const w = 0.37 * k, h = 0.2 * k;
  let best: Rect | null = null, top = -Infinity;
  for (const d of [0.2, 0.25, 0.3, 0.36, 0.43, 0.5]) for (let a = 0; a < 360; a += 15) {
    const cx = t.c.x + Math.cos(a * RAD) * (d + w * 0.28), cy = t.c.y + Math.sin(a * RAD) * d, r = { x: cx - w / 2, y: cy - h / 2, w, h };
    const edge = [-1, -0.5, 0, 0.5, 1].flatMap((u) => [-1, 0, 1].map((v) => ({ x: cx + (u * w) / 2, y: cy + (v * h) / 2 })));
    const hit = placed.some((o) => r.x < o.x + o.w + 0.02 && o.x < r.x + w + 0.02 && r.y < o.y + o.h + 0.02 && o.y < r.y + h + 0.02);
    const clear = Math.min(...bones.map((bn) => Math.min(...edge.map((q) => segDist(q, bn.a, bn.b))) - bn.w / 2));
    const onJoint = bones.some((bn) => [bn.a, bn.b].some((p) => p.x > r.x && p.x < r.x + w && p.y > r.y && p.y < r.y + h));
    const onArcOf = arcs.some((o) => edge.some((q) => Math.hypot(q.x - o.b.x, q.y - o.b.y) < o.R + 0.01));
    const score = (hit ? -10 : 0) + (r.y + h > ground - 0.01 ? -5 : 0) + (onJoint ? -8 : 0) + (onArcOf ? -2 : 0) + Math.min(clear, 0.02) * 40 - d * 3;
    if (score > top) { top = score; best = r; }
  }
  const r = best!; placed.push(r);
  return html`<g class="pf-turn"><path d="${t.line}" class="pf-turn-gap"${gap}/><path d="${t.tip}" class="pf-turn-gap"${gap}/><path d="${t.line}" class="pf-turn-line"/><path d="${t.tip}" class="pf-turn-tip"/><rect x="${r2(r.x)}" y="${r2(r.y)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(h / 2)}" class="pf-tag"/><text x="${r2(r.x + w / 2)}" y="${r2(r.y + h / 2 + 0.004 * k)}" font-size="${r2(0.135 * k)}" class="pf-arc-t">${name}</text></g>`;
}
function unit2(p: { x: number; y: number }, o: { x: number; y: number }): { x: number; y: number } {
  const x = p.x - o.x, y = p.y - o.y, n = Math.hypot(x, y) || 1;
  return { x: x / n, y: y / n };
}
