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
const VIEW_YAW: Record<View, number> = { side: 0, sideL: 180, front: -90, back: 90, oblique: -45, rearOblique: 45 };

export interface PoseSpec {
  view: View;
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
const LEN = { hip: 0.11, shoulder: 0.19, trunk: 0.49, neck: 0.19, upper: 0.31, fore: 0.25, hand: 0.08, thigh: 0.42, shank: 0.42, toe: 0.15, heel: 0.05, sole: 0.066, lift: 0.06 };
export const HEAD_R = 0.1;
const HANG: Arm = [[0, 0], [0, 0]];
const STAND_L: Leg = [[0, -4], [0, 0]];
const STAND_R: Leg = [[0, 4], [0, 0]];

export type Figure = Record<LandmarkName, Vec3> & { head: Vec3; ground: number };

/** 照姿勢組出 33 個關鍵點。ground = 地面的 y（腳最低的地方；跳起來時再往下 air） */
export function buildFigure(p: PoseSpec): Figure {
  const yaw = VIEW_YAW[p.view];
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
  for (const [side, arm] of [['left', p.lArm ?? HANG], ['right', p.rArm ?? HANG]] as const) {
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

/** 身體的段落：畫線、標顏色用 */
export type Part = 'trunk' | 'head' | 'lUpper' | 'lFore' | 'rUpper' | 'rFore' | 'lThigh' | 'lShank' | 'lFoot' | 'rThigh' | 'rShank' | 'rFoot';
const PARTS: Record<Part, [LandmarkName | 'midSh' | 'midHip', LandmarkName | 'midSh' | 'midHip' | 'head']> = {
  trunk: ['midHip', 'midSh'], head: ['midSh', 'head'],
  lUpper: ['left_shoulder', 'left_elbow'], lFore: ['left_elbow', 'left_index'],
  rUpper: ['right_shoulder', 'right_elbow'], rFore: ['right_elbow', 'right_index'],
  lThigh: ['left_hip', 'left_knee'], lShank: ['left_knee', 'left_ankle'], lFoot: ['left_heel', 'left_foot_index'],
  rThigh: ['right_hip', 'right_knee'], rShank: ['right_knee', 'right_ankle'], rFoot: ['right_heel', 'right_foot_index'],
};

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
    xs.push(f.head.x - HEAD_R, f.head.x + HEAD_R); ys.push(f.head.y - HEAD_R);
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

/**
 * 畫一張圖：一個或兩個人、地面、標示。top = 這組圖的高度（公尺，從地面算），讓同一個動作的每張圖比例一樣。
 * class 都加 pf- 開頭：App 的 CSS 已經有 .ref、.seg 這些名字（.ref 會整個藏起來）
 */
export function figureSvg(figs: Figure[], marks: Marks = {}, top = 2.3, label = ''): SafeHtml {
  const g = figs[0].ground, e = extent(figs, marks);
  const minX = e.minX - 0.22, maxX = e.maxX + 0.22;
  const y0 = g - top, h = top + 0.08, w = maxX - minX;
  const hi = new Set(marks.hi ?? []);
  const segs: { a: P2; b: P2; cls: string; z: number }[] = [];
  for (const f of figs) {
    const zMid = (f.left_hip.z + f.right_hip.z) / 2;
    for (const [k, [a, b]] of Object.entries(PARTS) as [Part, (typeof PARTS)[Part]][]) {
      const A = pt(f, a), B = pt(f, b), z = (A.z + B.z) / 2;
      const far = z > zMid + 0.03 && k !== 'trunk' && k !== 'head';
      segs.push({ a: A, b: B, z, cls: `pf-seg${far ? ' pf-far' : ''}${hi.has(k) ? ' pf-hi' : ''}` });
    }
    segs.push({ a: f.left_shoulder, b: f.right_shoulder, z: zMid, cls: 'pf-seg pf-thin' }, { a: f.left_hip, b: f.right_hip, z: zMid, cls: 'pf-seg pf-thin' });
  }
  segs.sort((p, q) => q.z - p.z); // 遠的先畫，近的蓋在上面
  const line = (a: P2, b: P2, cls: string) => html`<line x1="${r2(a.x)}" y1="${r2(a.y)}" x2="${r2(b.x)}" y2="${r2(b.y)}" class="${cls}"/>`;
  const extra: SafeHtml[] = [];
  for (const f of figs) {
    for (const [a, b] of marks.line ?? []) extra.push(line(f[a], f[b], 'pf-guide'));
    if (marks.vert) { const p = pt(f, marks.vert); extra.push(line(p, { ...p, y: p.y - 0.75 }, 'pf-guide')); }
    if (marks.lean) { const hp = pt(f, 'midHip'), sp = pt(f, 'midSh'), up = { ...hp, y: hp.y - 0.6 }; extra.push(line(hp, up, 'pf-guide'), arcSvg(up, hp, sp, 0.32)); }
    for (const [a, b, c] of marks.arc ?? []) extra.push(arcSvg(f[a], f[b], f[c]));
    if (marks.racket) { const [wr, tip, c] = racketPts(f, marks.racket); extra.push(line(wr, tip, 'pf-prop'), html`<ellipse cx="${r2(c.x)}" cy="${r2(c.y)}" rx="0.07" ry="0.1" class="pf-prop-head"/>`); }
  }
  if (marks.baton) { const wr = figs[marks.baton[0]][marks.baton[1]]; extra.push(line({ ...wr, x: wr.x - 0.14 }, { ...wr, x: wr.x + 0.14 }, 'pf-baton')); }
  const ball = marks.ball ? (() => { const b = ballAt(figs, marks.ball); return html`<circle cx="${r2(b.x)}" cy="${r2(b.y)}" r="${b.r}" class="pf-ball"/>`; })() : '';
  const heads = figs.map((f) => {
    const n = f.nose, c = f.head;
    // 臉朝哪邊：鼻子那一側畫一個小點（正面看時在頭的中間）
    return html`<circle cx="${r2(c.x)}" cy="${r2(c.y)}" r="${HEAD_R}" class="pf-head"/><circle cx="${r2(n.x + (n.x - c.x) * 0.2)}" cy="${r2(n.y)}" r="0.022" class="pf-nose"/>`;
  });
  const wide = isWide(figs, marks, top);
  return html`<svg viewBox="${r2(minX)} ${r2(y0)} ${r2(w)} ${r2(h)}" width="${Math.round(w * 100)}" height="${Math.round(h * 100)}" class="pose-svg${wide ? ' wide' : ''}" role="img" aria-label="${label}">
    <line x1="${r2(minX)}" y1="${r2(g)}" x2="${r2(maxX)}" y2="${r2(g)}" class="pf-ground"/>
    ${segs.map((sg) => line(sg.a, sg.b, sg.cls))}${heads}${extra}${ball}
  </svg>`;
}

const mid = (a: Vec3, b: Vec3): Vec3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

/** 球拍：從手腕沿前臂方向延伸，拍面在最遠的地方 */
function racketPts(f: Figure, at: LandmarkName): [Vec3, Vec3, Vec3] {
  const w = f[at], e = f[at.replace('wrist', 'elbow') as LandmarkName];
  const v = add(w, mul(e, -1)), n = Math.hypot(v.x, v.y) || 1, u = { x: v.x / n, y: v.y / n, z: 0 };
  return [w, add(w, mul(u, 0.28)), add(w, mul(u, 0.38))];
}

/** 角度弧線＋度數（四捨五入到 5 度，示意用） */
function arcSvg(a: Vec3, b: Vec3, c: Vec3, R = 0.15): SafeHtml {
  const deg = Math.round(angleAt(a, b, c) / 5) * 5;
  const ua = unit2(a, b), uc = unit2(c, b);
  const p1 = { x: b.x + ua.x * R, y: b.y + ua.y * R }, p2 = { x: b.x + uc.x * R, y: b.y + uc.y * R };
  const sweep = ua.x * uc.y - ua.y * uc.x > 0 ? 1 : 0;
  // 度數寫在角度的外側（關節的另一邊），才不會蓋住手腳
  const bis = unit2({ x: b.x + ua.x + uc.x, y: b.y + ua.y + uc.y }, b);
  const tx = b.x - bis.x * 0.2, ty = b.y - bis.y * 0.2;
  return html`<path d="M${r2(p1.x)} ${r2(p1.y)} A${R} ${R} 0 0 ${sweep} ${r2(p2.x)} ${r2(p2.y)}" class="pf-arc"/><text x="${r2(tx)}" y="${r2(ty)}" class="pf-arc-t">${deg}°</text>`;
}
function unit2(p: { x: number; y: number }, o: { x: number; y: number }): { x: number; y: number } {
  const x = p.x - o.x, y = p.y - o.y, n = Math.hypot(x, y) || 1;
  return { x: x / n, y: y / n };
}
