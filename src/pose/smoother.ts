// 負責：整組關鍵點的 One Euro 平滑。
// 不負責：濾波公式（oneEuro.ts）、推論（landmarker.ts）。
import type { Vec3 } from '../kinematics';
import { OneEuroFilter, type OneEuroParams } from './oneEuro';

/** 對每個關鍵點的每個座標各套一個 One Euro filter */
export class PoseSmoother {
  private filters: OneEuroFilter[] = [];
  constructor(private params: OneEuroParams) {}
  setParams(p: OneEuroParams): void { this.params = p; this.filters.forEach((f) => (f.params = p)); }
  reset(): void { this.filters.forEach((f) => f.reset()); }
  apply<T extends Vec3>(pts: T[], t: number, offset: number): T[] {
    return pts.map((p, i) => {
      const base = offset + i * 3;
      for (let k = 0; k < 3; k++) this.filters[base + k] ??= new OneEuroFilter(this.params);
      return {
        ...p,
        x: this.filters[base].filter(p.x, t),
        y: this.filters[base + 1].filter(p.y, t),
        z: this.filters[base + 2].filter(p.z, t),
      };
    });
  }
}
