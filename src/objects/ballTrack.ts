// 負責：球的軌跡——把隔幾幀才有一次的偵測接成連續位置（短暫遺失時線性補點），太久沒看到就當作沒有球。
// 不負責：偵測本身（detector.ts）。

import { CONFIG } from '../config';
import type { BallBox } from './detector';

export class BallTrack {
  private hist: BallBox[] = [];

  reset(): void { this.hist = []; }

  push(b: BallBox | null): void {
    if (b) { this.hist.push(b); if (this.hist.length > 60) this.hist.shift(); }
  }

  /** t 時刻的球（正規化畫面座標）；最近一次看到已超過 maxGapMs 就回傳 null */
  at(t: number): { x: number; y: number; r: number } | null {
    const h = this.hist;
    if (!h.length) return null;
    const last = h[h.length - 1];
    if (t <= last.t) {
      // 前後都有偵測：照時間內插（比往前猜準）。兩次偵測隔太久，中間就當作沒看到
      let i = h.length - 1;
      while (i > 0 && h[i - 1].t >= t) i--;
      const b = h[i], a = h[i - 1];
      if (b.t === t) return { x: b.x, y: b.y, r: b.w / 2 };
      if (!a || b.t - a.t > CONFIG.objects.maxGapMs) return null;
      const k = (t - a.t) / (b.t - a.t);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, r: (a.w + (b.w - a.w) * k) / 2 };
    }
    if (t - last.t > CONFIG.objects.maxGapMs) return null;
    if (h.length >= 2 && t > last.t) {
      // 用最後兩點外插一小段（球在兩次偵測之間繼續移動）
      const prev = h[h.length - 2];
      const dt = last.t - prev.t;
      if (dt > 0 && dt <= CONFIG.objects.maxGapMs) {
        const k = Math.min(1, (t - last.t) / dt);
        return { x: last.x + (last.x - prev.x) * k, y: last.y + (last.y - prev.y) * k, r: last.w / 2 };
      }
    }
    return { x: last.x, y: last.y, r: last.w / 2 };
  }
}
