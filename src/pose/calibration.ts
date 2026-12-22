// 負責：身高像素比自動校正。學生在對位畫面站直不動一下（holdMs），算出「一個身高 = 幾個像素」，
// 之後的距離與高度（起跳高度、擊球點高度、步幅）都以「身高」為單位，不需要知道學生的真實身高。
// 不負責：畫面文字（ui/app.ts 只顯示「站直，看鏡頭」）、任何以公分表示的換算（老師報告才做，並標為推估）。
//
// 方法：每幀取鼻子到腳跟（看得比較清楚的那一側）的像素距離；人站直（髖角、膝角 ≥ minStraightDeg）且不動時累積，
// 滿 holdMs 後取中位數 ÷ noseToHeelRatio。用像素而非正規化座標，因為正規化座標的 x、y 單位不同（畫面不是正方形）。
// 已知誤差來源：鏡頭俯仰造成的透視、學生之後前後移動（距離改變比例就變了）、鼻到腳跟比例的個人差。

import { CONFIG } from '../config';
import { angle, type Vec3 } from '../kinematics';
import { LANDMARK_INDEX, type LandmarkName } from './landmarks';

export interface Calibration {
  /** 一個身高 = 幾個像素（以影片原始解析度計） */
  pxPerHeight: number;
  /** 校正時軀幹（肩中點到髖中點）的像素長度；之後可拿來估計學生前後移動造成的比例變化 */
  torsoPx: number;
  /** 量測期間身體長度的變異係數（標準差 ÷ 平均），越小越穩 */
  cv: number;
  samples: number;
  /** 量測時用的影片解析度 */
  videoW: number;
  videoH: number;
}

export type CalibStatus =
  | { phase: 'waiting'; reason: 'notVisible' | 'notStraight' }
  | { phase: 'measuring'; progress: number }
  | { phase: 'done'; result: Calibration };

export interface CalibInput {
  /** 正規化畫面座標（0–1） */
  image: Vec3[];
  /** 世界座標（判斷站直用） */
  world: Vec3[];
  visibility: number[];
}

const I = (n: LandmarkName) => LANDMARK_INDEX[n];

/** 量測中的一張畫面：身體長度、軀幹長度、髖部位置（像素） */
interface Sample { t: number; len: number; torso: number; x: number; y: number }

export class Calibrator {
  private win: Sample[] = [];
  /** 最近一次「看得到、站直」的時間 */
  private okAt = 0;
  /** 和前面差很多的畫面：先留著，連續好幾張都這樣才當作真的移動了 */
  private odd: Sample[] = [];
  private result: Calibration | null = null;

  reset(): void { this.win = []; this.odd = []; this.okAt = 0; this.result = null; }

  get done(): Calibration | null { return this.result; }

  /** 這一張不能用：短暫的（被手擋一下、模型漏一張）不重來，超過 graceMs 才清掉 */
  private skip(t: number, reason: 'notVisible' | 'notStraight'): CalibStatus {
    if (this.win.length && t - this.okAt <= CONFIG.calibration.graceMs) return { phase: 'measuring', progress: this.progress() };
    this.win = []; this.odd = [];
    return { phase: 'waiting', reason };
  }

  private progress(): number {
    const n = this.win.length;
    return n ? Math.min(1, (this.win[n - 1].t - this.win[0].t) / CONFIG.calibration.holdMs) : 0;
  }

  push(t: number, p: CalibInput, videoW: number, videoH: number): CalibStatus {
    if (this.result) return { phase: 'done', result: this.result };
    const C = CONFIG.calibration;
    const vis = (n: LandmarkName) => p.visibility[I(n)] ?? 0;
    // 看得比較清楚的那一側。只要求這一側看得清楚：側面站時，另一側的肩和髖本來就被身體擋住
    const side = (['hip', 'knee', 'ankle', 'heel'] as const).reduce((s, b) => s + vis(`left_${b}`) - vis(`right_${b}`), 0) >= 0 ? 'left' : 'right';
    const need: LandmarkName[] = ['nose', `${side}_shoulder`, `${side}_hip`, `${side}_knee`, `${side}_ankle`, `${side}_heel`];
    if (need.some((n) => vis(n) < C.minVisibility)) return this.skip(t, 'notVisible');

    const w = p.world;
    const hipAng = angle(w[I(`${side}_shoulder`)], w[I(`${side}_hip`)], w[I(`${side}_knee`)]);
    const kneeAng = angle(w[I(`${side}_hip`)], w[I(`${side}_knee`)], w[I(`${side}_ankle`)]);
    if (hipAng === undefined || kneeAng === undefined || hipAng < C.minStraightDeg || kneeAng < C.minStraightDeg) return this.skip(t, 'notStraight');

    const px = (n: LandmarkName) => ({ x: p.image[I(n)].x * videoW, y: p.image[I(n)].y * videoH });
    const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    const nose = px('nose'), heel = px(`${side}_heel`), len = dist(nose, heel);
    // 身體要是直立的：趴著、平躺時髖和膝也是直的，但那不是身高的方向
    if (Math.abs(heel.y - nose.y) < len * C.minUpright) return this.skip(t, 'notStraight');
    const hip = mid(px('left_hip'), px('right_hip'));
    const now: Sample = { t, len, torso: dist(mid(px('left_shoulder'), px('right_shoulder')), hip), x: hip.x, y: hip.y };
    this.okAt = t;

    // 不動：每一張都要在這段時間的中間值附近。
    // 只有一兩張跳掉就略過；連續跳掉表示真的移動了，從移動後的位置接著量，不必整個重來
    if (this.win.length >= 3 && drift(now, this.win) > C.maxDrift) {
      this.odd.push(now);
      if (this.odd.length < 3 || t - this.odd[0].t < C.oddMs) return { phase: 'measuring', progress: this.progress() };
      this.win = this.odd; this.odd = [];
    } else { this.odd = []; this.win.push(now); }
    while (this.win.length > 1 && this.win.some((s) => drift(s, this.win) > C.maxDrift)) this.win.shift();

    const progress = this.progress();
    if (progress < 1 || this.win.length < C.minSamples) return { phase: 'measuring', progress: Math.min(progress, 0.95) };

    const lens = this.win.map((s) => s.len), mean = lens.reduce((s, x) => s + x, 0) / lens.length;
    const sd = Math.sqrt(lens.reduce((s, x) => s + (x - mean) ** 2, 0) / lens.length);
    this.result = {
      pxPerHeight: median(lens) / C.noseToHeelRatio, torsoPx: median(this.win.map((s) => s.torso)), cv: sd / mean,
      samples: lens.length, videoW, videoH,
    };
    return { phase: 'done', result: this.result };
  }
}

/** 這一張和一段時間的中間值差多少（身體長度或髖部位置，取大的；身體長度的比例） */
function drift(s: Sample, win: Sample[]): number {
  const len = median(win.map((w) => w.len));
  return Math.max(Math.abs(s.len - len), Math.hypot(s.x - median(win.map((w) => w.x)), s.y - median(win.map((w) => w.y)))) / len;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * 對位指引（舊版，只分「太小」「偏邊」）：測試與比較用，畫面改用 placementCue。
 */
export function placementHint(image: Vec3[], visibility: number[]): 'closer' | 'center' | null {
  const C = CONFIG.calibration;
  const ok = (n: LandmarkName) => (visibility[I(n)] ?? 0) >= C.minVisibility;
  if (ok('left_hip') && ok('right_hip')) {
    const x = (image[I('left_hip')].x + image[I('right_hip')].x) / 2;
    if (x < C.centerBand[0] || x > C.centerBand[1]) return 'center';
  }
  const heel = ok('left_heel') ? 'left_heel' : ok('right_heel') ? 'right_heel' : null;
  if (ok('nose') && heel && Math.abs(image[I(heel)].y - image[I('nose')].y) < C.minBodyFrac) return 'closer';
  return null;
}

/** 站位指引：往哪裡移、手機怎麼調。左右是「看螢幕」的方向（已經算進鏡像），畫面上另外畫箭頭 */
export type Placement = 'back' | 'forward' | 'left' | 'right' | 'lower' | 'higher';

export const PLACEMENT_TEXT: Record<Placement, string> = {
  back: '往後退一步',
  forward: '往前一步',
  left: '往畫面左邊移一點',
  right: '往畫面右邊移一點',
  lower: '手機放低一點，或鏡頭往下斜一點',
  higher: '手機放高一點，或鏡頭往上斜一點',
};

/** 身體貼到畫面哪幾邊（給畫面把那一邊標成紅色）；用顯示的方向（鏡像後） */
export interface EdgeHits { top: boolean; bottom: boolean; left: boolean; right: boolean }

export interface PlacementResult {
  cue: Placement | null;
  edges: EdgeHits;
  /** 髖部中點（顯示的方向，已經算進鏡像；0–1）：畫面上的箭頭畫在這裡旁邊 */
  center: { x: number; y: number };
}

/** 指引不要一幀一變：新的指引要連續出現 holdMs 才換上去；「沒問題」只要 clearMs（站好了就快點收掉） */
export class SteadyCue<T> {
  private shown: T | null = null;
  private cand: T | null = null;
  private since = 0;
  constructor(private holdMs: number, private clearMs = holdMs) {}
  push(t: number, v: T | null): T | null {
    if (v !== this.cand) { this.cand = v; this.since = t; }
    if (v !== this.shown && t - this.since >= (v === null ? this.clearMs : this.holdMs)) this.shown = v;
    return this.shown;
  }
  get value(): T | null { return this.shown; }
  reset(): void { this.shown = null; this.cand = null; this.since = 0; }
}

const FEET_L: LandmarkName[] = ['left_ankle', 'left_heel', 'left_foot_index'];
const FEET_R: LandmarkName[] = ['right_ankle', 'right_heel', 'right_foot_index'];

/**
 * 站位指引：一次只給一句，順序是 往後退 → 手機高低 → 左右 → 往前。
 * 用模型替畫面外關節預測的位置（座標 < 0 或 > 1），不是可見度（framing.ts 有實測：腳被裁掉的影片 99–100% 的幀判得出來）。
 * - 腳出下緣、頭上面還有空間、整個人放得進畫面高度：鏡頭朝太高 → 手機放低（往後退也行，但人會變小）
 * - 頭出上緣、腳下面還有空間：鏡頭朝太低 → 手機放高
 * - 上下都出去、或左右兩邊都出去：太近 → 往後退
 * - 髖部中點偏離畫面中間：往另一邊移（mirror = 畫面有沒有左右翻轉，翻轉後學生看螢幕像照鏡子）
 * - 人太小（只檢查站姿）：往前
 * need：這個動作用不用得到腳、頭（用不到的部位跑出去不提醒）。wide = 趴姿（棒式、伏地挺身），身體是橫的。
 */
export function placementCue(image: Vec3[], visibility: number[], o: { need: { feet: boolean; head: boolean }; mirror: boolean; wide: boolean }): PlacementResult {
  const C = CONFIG.calibration, M = C.edgeMargin;
  const edges: EdgeHits = { top: false, bottom: false, left: false, right: false };
  if (image.length < 33) return { cue: null, edges, center: { x: 0.5, y: 0.5 } };
  const dx = (x: number) => (o.mirror ? 1 - x : x);
  const P = (n: LandmarkName) => image[I(n)];
  const ok = (n: LandmarkName) => (visibility[I(n)] ?? 0) >= C.minVisibility;
  // 每隻腳取腳踝、腳跟、腳尖裡最高的點：整隻腳都出去才算；兩隻腳取比較低的那隻
  const footTop = Math.max(Math.min(...FEET_L.map((n) => P(n).y)), Math.min(...FEET_R.map((n) => P(n).y)));
  const nose = P('nose');
  const feetOut = o.need.feet && footTop > 1 - M;
  const headOut = o.need.head && nose.y < M;
  // 左右：身體最外面的點（頭、肩、髖、腳）
  const xs = (['nose', 'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', ...(o.need.feet ? ['left_ankle', 'right_ankle'] as LandmarkName[] : [])] as LandmarkName[]).map((n) => dx(P(n).x));
  const outL = Math.min(...xs) < M, outR = Math.max(...xs) > 1 - M;
  Object.assign(edges, { top: headOut, bottom: feetOut, left: outL, right: outR });

  // 鼻子到腳的高度，加上頭頂和腳底（約多 15%）：超過畫面高的 85%，斜手機也很難剛好放下，說往後退比較保險
  const tooTall = (footTop - nose.y) * 1.15 > C.maxTiltFit;
  let cue: Placement | null = null;
  if ((feetOut && headOut) || (outL && outR)) cue = 'back';
  else if (feetOut) cue = nose.y > C.headRoom && !tooTall ? 'lower' : 'back';
  else if (headOut) cue = footTop < 1 - C.headRoom && !tooTall ? 'higher' : 'back';
  else if (outL) cue = 'right';
  else if (outR) cue = 'left';
  else {
    const hipX = (dx(P('left_hip').x) + dx(P('right_hip').x)) / 2;
    if (ok('left_hip') && ok('right_hip') && hipX < C.centerBand[0]) cue = 'right';
    else if (ok('left_hip') && ok('right_hip') && hipX > C.centerBand[1]) cue = 'left';
    else if (!o.wide) {
      const heel = ok('left_heel') ? 'left_heel' : ok('right_heel') ? 'right_heel' : null;
      if (ok('nose') && heel && Math.abs(P(heel).y - nose.y) < C.minBodyFrac) cue = 'forward';
    }
  }
  const center = { x: (dx(P('left_hip').x) + dx(P('right_hip').x)) / 2, y: (P('left_hip').y + P('right_hip').y) / 2 };
  return { cue, edges, center };
}
