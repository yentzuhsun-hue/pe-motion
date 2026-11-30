// 負責：One Euro filter（Casiez et al. 2012）。慢速時強力平滑去抖，快速時降低延遲。
// 不負責：決定哪些點要平滑（見 landmarker.ts 的 PoseSmoother）。

export interface OneEuroParams { minCutoff: number; beta: number; dCutoff: number }

function alpha(cutoff: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dtSec);
}

export class OneEuroFilter {
  private x: number | null = null;
  private dx = 0;
  private t: number | null = null;
  constructor(public params: OneEuroParams) {}

  reset(): void { this.x = null; this.dx = 0; this.t = null; }

  filter(value: number, tMs: number): number {
    if (this.x === null || this.t === null || tMs <= this.t) {
      this.x = value; this.t = tMs; return value;
    }
    const dt = (tMs - this.t) / 1000;
    this.t = tMs;
    const { minCutoff, beta, dCutoff } = this.params;
    const rawDx = (value - this.x) / dt;
    this.dx = this.dx + alpha(dCutoff, dt) * (rawDx - this.dx);
    const cutoff = minCutoff + beta * Math.abs(this.dx);
    this.x = this.x + alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}
