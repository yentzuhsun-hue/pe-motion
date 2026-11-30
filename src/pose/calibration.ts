// 負責：身高像素比自動校正。學生在對位畫面站直不動三秒，算出「一個身高 = 幾個像素」，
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

export class Calibrator {
  private start: number | null = null;
  private lens: number[] = [];
  private torsos: number[] = [];
  private anchor: { len: number; hipX: number; hipY: number } | null = null;
  private result: Calibration | null = null;

  reset(): void { this.start = null; this.lens = []; this.torsos = []; this.anchor = null; this.result = null; }

  get done(): Calibration | null { return this.result; }

  private restart(): void { this.start = null; this.lens = []; this.torsos = []; this.anchor = null; }

  push(t: number, p: CalibInput, videoW: number, videoH: number): CalibStatus {
    if (this.result) return { phase: 'done', result: this.result };
    const C = CONFIG.calibration;
    const vis = (n: LandmarkName) => p.visibility[I(n)] ?? 0;
    // 看得比較清楚的那一側
    const side = (['hip', 'knee', 'ankle', 'heel'] as const).reduce((s, b) => s + vis(`left_${b}`) - vis(`right_${b}`), 0) >= 0 ? 'left' : 'right';
    const need: LandmarkName[] = ['nose', 'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', `${side}_knee`, `${side}_ankle`, `${side}_heel`];
    if (need.some((n) => vis(n) < C.minVisibility)) { this.restart(); return { phase: 'waiting', reason: 'notVisible' }; }

    const w = p.world;
    const hipAng = angle(w[I(`${side}_shoulder`)], w[I(`${side}_hip`)], w[I(`${side}_knee`)]);
    const kneeAng = angle(w[I(`${side}_hip`)], w[I(`${side}_knee`)], w[I(`${side}_ankle`)]);
    if (hipAng === undefined || kneeAng === undefined || hipAng < C.minStraightDeg || kneeAng < C.minStraightDeg) {
      this.restart();
      return { phase: 'waiting', reason: 'notStraight' };
    }

    const px = (n: LandmarkName) => ({ x: p.image[I(n)].x * videoW, y: p.image[I(n)].y * videoH });
    const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    const len = dist(px('nose'), px(`${side}_heel`));
    const hip = mid(px('left_hip'), px('right_hip'));
    const torso = dist(mid(px('left_shoulder'), px('right_shoulder')), hip);

    // 不動：身體長度與髖部位置都要在第一幀附近，否則重新計時
    if (this.anchor) {
      const drift = Math.max(Math.abs(len - this.anchor.len), Math.hypot(hip.x - this.anchor.hipX, hip.y - this.anchor.hipY)) / this.anchor.len;
      if (drift > C.maxDrift) this.restart();
    }
    if (!this.anchor) { this.anchor = { len, hipX: hip.x, hipY: hip.y }; this.start = t; }
    this.lens.push(len);
    this.torsos.push(torso);

    const progress = (t - this.start!) / C.holdMs;
    if (progress < 1) return { phase: 'measuring', progress };

    const med = median(this.lens);
    const mean = this.lens.reduce((s, x) => s + x, 0) / this.lens.length;
    const sd = Math.sqrt(this.lens.reduce((s, x) => s + (x - mean) ** 2, 0) / this.lens.length);
    this.result = {
      pxPerHeight: med / C.noseToHeelRatio, torsoPx: median(this.torsos), cv: sd / mean,
      samples: this.lens.length, videoW, videoH,
    };
    return { phase: 'done', result: this.result };
  }
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * 對位指引：人在畫面裡太小或偏到邊邊時，給一句具體的話。回傳 null 代表位置沒問題。
 * 用「往畫面中間站」而不說左右，因為鏡像開關會讓左右對調，學生容易走反。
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
