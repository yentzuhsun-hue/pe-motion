// 負責：對位時「可以開始了嗎」——站好多久、身高校正做完沒有。畫面要快，所以：
//   - 不需要身高的動作：站好 alignHoldMs 就能開始，不做身高校正。
//   - 需要身高的動作：站直 calibration.holdMs；短暫看不到、晃一下不重來（graceMs）。
//   - 「往前一步」（人小一點）只是建議，不擋：跳躍、助跑本來就要站遠。
// 不負責：站位指引怎麼說（calibration.ts 的 placementCue）、畫面文字（ui/app.ts）。
// 純邏輯，不碰畫面，可以拿真人影片的關鍵點重播來量要等多久（alignGate.test.ts）。

import { CONFIG } from '../config';
import { Calibrator, type CalibInput, type CalibStatus, type Calibration, type Placement } from './calibration';
import { LANDMARK_INDEX, type LandmarkName } from './landmarks';

export interface AlignInput {
  t: number;
  /** 這一幀的人；看不到人 = null */
  pose: CalibInput | null;
  /** 擋住開始的缺點（先經過 blockingMissing） */
  missing: string[];
  placement: Placement | null;
  cameraMoving: boolean;
  videoW: number;
  videoH: number;
}

export interface AlignOutput {
  ready: boolean;
  /** 0–1，給進度條 */
  progress: number;
  /** 一直量不到身高的原因（要持續一下才給，避免閃） */
  waiting: 'notVisible' | 'notStraight' | null;
  /** 這一幀剛完成身高校正 */
  calibrated: boolean;
}

export class AlignGate {
  private calibrator = new Calibrator();
  private okSince: number | null = null;
  private badSince: number | null = null;
  private waitSince: number | null = null;
  private isReady = false;

  get ready(): boolean { return this.isReady; }
  get calibration(): Calibration | null { return this.calibrator.done; }

  reset(): void {
    this.calibrator.reset();
    this.okSince = null; this.badSince = null; this.waitSince = null; this.isReady = false;
  }

  push(i: AlignInput, needCalibration: boolean): AlignOutput {
    const C = CONFIG.calibration, had = !!this.calibrator.done;
    const measuring = needCalibration && !had;
    // 鏡頭在動時量到的身高像素比不可信：等鏡頭固定再量（已經量好、或不需要身高的動作不受影響）
    const bad = !i.pose || i.missing.length > 0 || (i.placement !== null && i.placement !== 'forward') || (measuring && i.cameraMoving);
    if (bad) {
      this.badSince ??= i.t;
      if (i.t - this.badSince > C.graceMs) {
        this.okSince = null; this.waitSince = null; this.isReady = false;
        if (!had) this.calibrator.reset();
      }
      return { ready: this.isReady, progress: this.isReady ? 1 : 0, waiting: null, calibrated: false };
    }
    this.badSince = null;
    this.okSince ??= i.t;
    if (!needCalibration) {
      const progress = Math.min(1, (i.t - this.okSince) / CONFIG.pose.alignHoldMs);
      this.isReady ||= progress >= 1;
      return { ready: this.isReady, progress, waiting: null, calibrated: false };
    }
    const st: CalibStatus = this.calibrator.push(i.t, i.pose!, i.videoW, i.videoH);
    this.isReady = st.phase === 'done';
    if (st.phase === 'waiting') this.waitSince ??= i.t; else this.waitSince = null;
    return {
      ready: this.isReady, progress: st.phase === 'done' ? 1 : st.phase === 'measuring' ? st.progress : 0,
      waiting: st.phase === 'waiting' && i.t - this.waitSince! >= C.cueHoldMs ? st.reason : null,
      calibrated: !had && this.isReady,
    };
  }
}

/**
 * 對位時哪些缺點真的要擋。左右成對的點，只要看得到其中一邊就不擋：側面站著時，另一側的手腳本來就被身體擋住，
 * 怎麼移都看不到，動起來才會露出來。整個人有沒有入鏡由 placementCue 管（用預測位置，不是可見度）。
 * 只影響「能不能開始」；做的時候需要哪些點、少了算「無法判定」，規則沒有變。
 */
export function blockingMissing(missing: string[], visibility: number[], minVis: number): string[] {
  const seen = (n: string) => (visibility[LANDMARK_INDEX[n as LandmarkName]] ?? 0) >= minVis;
  return missing.filter((n) => {
    const part = /^(?:left|right|dom|off)_(\w+)$/.exec(n)?.[1];
    return !part || !(seen(`left_${part}`) || seen(`right_${part}`));
  });
}
