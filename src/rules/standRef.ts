// 負責：記住「站直時，髖部比腳踝高多少」（畫面座標），再把現在的高度換成膝蓋角度。
// 不負責：哪些點看得到（metrics.ts）、門檻與次數（engine.ts）。
//
// 為什麼不直接用立體座標的膝角：和動作捕捉逐下比過（9 位成人、195 下深蹲，AUDIT.md §58），姿態模型估的立體位置
// 整段少彎約 22 度（90% 差在 33 度內）。同一批畫面上的高低準得多，換成角度後差的中位數 3 度、90% 在 9 度內，
// 側面和斜 45 度都一樣（斜著拍時高低不會變短）。
//
// 換算：大腿和小腿差不多長、腳踩在原地時，髖到腳踝的距離 = 2 × 腿長 × sin(膝角 ÷ 2)，所以
//   現在的高度 ÷ 站直的高度 = sin(膝角 ÷ 2) ÷ sin(站直的膝角 ÷ 2)
// 不用知道身高，也不用知道離鏡頭多遠。兩腳踩在原地一起蹲用上下的高度；
// 前後腳分開的弓箭步，左右腿各用一個 StandRef、放髖到腳踝的直線距離，只有側面拍才準（metrics.ts 的 leg）。單腳站不適用。
import { CONFIG } from '../config';
import type { ActionDef } from './schema';

/** 一條腿：髖比腳踝高多少、腳踝在哪個高度（都以畫面高為單位，y 朝下）、看得多清楚（0–1） */
export interface Leg { h: number; y: number; vis: number }
/** 左、右；看不到的那一側是 null */
export type Legs = [Leg | null, Leg | null];

interface Sample { t: number; legs: Legs; straight: boolean }
interface Ref { h: number; y: number }

/** 這個角度是量到底的嗎（換算最低只給到 minDeg 度，實際可能更低）：是的話畫面上寫「≤ 45°」，不裝成剛好 45 度 */
export const atLowest = (a: Pick<ActionDef, 'metrics'>, metric: string, v: number): boolean => a.metrics[metric]?.fn === 'kneeByHeight' && v <= CONFIG.standing.minDeg;

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);

export class StandRef {
  private recent: Sample[] = [];
  /** 左右各記各的：離鏡頭近的那條腿在畫面上比較長，兩側差幾 %，不能互相借 */
  private refs: [Ref | null, Ref | null] = [null, null];
  /** 這個人最近最直的時候，立體座標的膝角是多少（慢慢降，換個站法才跟得上） */
  private top = -Infinity;
  /** 鏡頭動過，之後還沒有重新看過站直 */
  private shaken = false;

  reset(): void { this.moved(); this.shaken = false; this.top = -Infinity; }
  /** 鏡頭動過：人在畫面上的大小、位置都可能變了，以前記的站直高度不能再用 */
  moved(): void { this.recent = []; this.refs = [null, null]; this.shaken = true; }

  /**
   * 鏡頭動過、換算不出來時先用的角度：立體座標的膝角扣掉平均偏差（少彎約 22 度）。和動作捕捉差的中位數 6 度，換算的是 3 度。
   * 手拿著拍會一直換算不出來，不扣會漏數蹲得比較淺的。
   * 沒動過鏡頭、只是還沒看過站直：計次（count）照原樣用；深度不給，寧可不評。這種多半是別的運動
   *（148 段其他運動裡，照扣會有 10 次被說「已達成」，不給只剩 1 次）；真的在蹲的人，站直停一下就有。
   */
  fallback(knee3d: number | undefined, count: boolean): number | undefined {
    if (knee3d === undefined) return undefined;
    if (!this.shaken) return count ? knee3d : undefined;
    const C = CONFIG.standing, [lo, hi] = C.biasFade;
    return Math.max(C.minDeg, knee3d - C.biasDeg * Math.max(0, Math.min(1, (hi - knee3d) / (hi - lo))));
  }

  /**
   * 放進一幀，回傳膝蓋角度（度）。還沒看過站直、腳已經不在原來的地方時回傳 undefined。
   * knee3d = 立體座標的膝角：蹲下時差很多，但拿來認「現在是不是站直」夠用（和自己最直的時候比，不看絕對角度）；
   * 腿快打直時也比高度換算的穩，所以那一段用它。
   */
  push(t: number, legs: Legs, knee3d: number | undefined): number | undefined {
    const C = CONFIG.standing, last = this.recent[this.recent.length - 1];
    if (last && (t <= last.t || t - last.t > C.gapMs)) this.recent = [];
    if (knee3d !== undefined) this.top = Math.max(knee3d, last && t > last.t ? this.top - ((t - last.t) / 1000) * C.topFade : this.top);
    const straight = knee3d !== undefined && knee3d >= C.minStraightDeg && knee3d >= Math.min(C.straightDeg, this.top - C.topSlack);
    this.recent.push({ t, legs, straight });
    while (t - this.recent[0].t > C.relearnMs * 1.5) this.recent.shift();
    for (const k of [0, 1] as const) this.learn(k, t);
    const deg = this.angle(legs);
    if (deg === undefined || knee3d === undefined) return deg;
    const [lo, hi] = C.blendDeg, w = Math.max(0, Math.min(1, (deg - lo) / (hi - lo)));
    return deg + w * (Math.max(deg, knee3d) - deg);
  }

  /** 站直不動夠久 → 記下這一側的高度 */
  private learn(k: 0 | 1, t: number): void {
    const C = CONFIG.standing, ref = this.refs[k], still = this.still(k, t, C.holdMs);
    if (still) {
      this.shaken = false;
      // 換了位置、或比記得的高：以現在為準。比記得的矮（兩腳張開了、走遠了）要站久一點才算
      this.refs[k] = !ref || !this.inPlace(k, still.y) || still.h > ref.h ? still : this.still(k, t, C.relearnMs) ?? ref;
      return;
    }
    // 沒有停下來、但連續幾張都比記得的還高：一開始記到的是微彎的姿勢，往上修
    const now = this.recent[this.recent.length - 1].legs[k];
    if (!ref || !now || !this.inPlace(k, now.y) || this.recent.length < 3) return;
    const low = Math.min(...this.recent.slice(-3).map((s) => s.legs[k]?.h ?? 0));
    if (low > ref.h * (1 + C.steady)) this.refs[k] = { h: low, y: ref.y };
  }

  /** 這一側最近 ms 毫秒都站直、不動時的高度（中位數）；不是就回傳 null */
  private still(k: 0 | 1, t: number, ms: number): Ref | null {
    const C = CONFIG.standing, r = this.recent;
    let i = r.length - 1;
    while (i > 0 && t - r[i].t < ms) i--;
    const xs = r.slice(i), ls = xs.map((s) => s.legs[k]);
    if (xs.length < 3 || t - xs[0].t < ms || !xs.every((s) => s.straight) || ls.some((x) => !x)) return null;
    const hs = ls.map((x) => x!.h), ys = ls.map((x) => x!.y), h = median(hs);
    return h > 0 && spread(hs) <= C.steady * h && spread(ys) <= C.steady * h ? { h, y: median(ys) } : null;
  }

  /** 腳踝還在記基準時的高度嗎（往前、往後走，或跳起來，腳踝在畫面上的高低會變） */
  private inPlace(k: 0 | 1, y: number): boolean {
    const ref = this.refs[k]!;
    return Math.abs(y - ref.y) <= CONFIG.standing.moved * ref.h;
  }

  private angle(legs: Legs): number | undefined {
    // 看得越清楚的那一側算越多；差很多時只看清楚的那側（側面拍時遠的那條腿是模型猜的）。左右腳被認反的那幾格，兩側的差會互相抵銷
    const best = Math.max(legs[0]?.vis ?? 0, legs[1]?.vis ?? 0);
    let sum = 0, w = 0;
    for (const k of [0, 1] as const) {
      const s = legs[k], ref = this.refs[k];
      if (!s || !ref || !this.inPlace(k, s.y)) continue;
      const wk = Math.max(0, s.vis - best * CONFIG.standing.farShare);
      sum += wk * (s.h / ref.h); w += wk;
    }
    if (!w) return undefined;
    const half = (CONFIG.standing.kneeDeg / 2) * (Math.PI / 180);
    return Math.max(CONFIG.standing.minDeg, (2 * Math.asin(Math.max(0, Math.min(1, (sum / w) * Math.sin(half)))) * 180) / Math.PI);
  }
}
