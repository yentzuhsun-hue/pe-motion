// 負責：球的軌跡——從每次偵測到的幾顆候選裡選出練習者的那一顆，再把隔幾幀才有一次的偵測接成連續位置
//   （短暫遺失時線性補點），太久沒看到就當作沒有球。
// 不負責：偵測本身（detector.ts）。

import { CONFIG } from '../config';
import type { BallBox } from './detector';

/** 練習的人：鼻子在畫面上的位置（0–1）、身高佔畫面高的比例、畫面寬÷高（用來換算「幾個身高」）；hands：兩手手腕 */
export interface BallOwner { x: number; y: number; h: number; aspect: number; hands?: { x: number; y: number }[] }

/** 球的中心與半徑（r 是畫面寬的比例） */
export interface BallSpot { x: number; y: number; r: number }

/** 重力（每平方秒幾個身高）：9.8 公尺 ÷ 高中生平均身高約 1.68 公尺 */
const GRAVITY = 5.8;

export class BallTrack {
  private hist: BallBox[] = [];
  /** 最近一小段時間裡每一次的候選（包括沒選上的，但拿在手上的不記）：用來認出一直停在同一個地方的東西 */
  private seen: { t: number; all: BallBox[] }[] = [];
  /** 最近 heldMs 裡兩手的位置：分得出「拿著球不動」和「手剛好舉到牆上的標誌旁邊」 */
  private hands: { t: number; p: { x: number; y: number }[] }[] = [];
  /** 目前這一段軌跡連續接上幾次；剛開始（或跟丟後重新找到）是 1 */
  private run = 0;

  reset(): void { this.hist = []; this.seen = []; this.hands = []; this.run = 0; }

  /** found：這一次偵測到的候選（分數高的在前）。who 省略（還沒對好位、沒看到人）時直接用分數最高的 */
  push(found: BallBox | BallBox[] | null, who?: BallOwner | null): void {
    const all = Array.isArray(found) ? found : found ? [found] : [];
    if (all.length && who?.hands) this.hands = [...this.hands.filter((q) => all[0].t - q.t <= CONFIG.objects.heldMs), { t: all[0].t, p: who.hands }];
    if (all.length) this.seen = [...this.seen.filter((q) => all[0].t - q.t <= CONFIG.objects.fixedMs), { t: all[0].t, all: all.filter((b) => !this.inHand(b, who)) }];
    const b = who ? this.pick(all, who) : all[0];
    if (b) { this.hist.push(b); if (this.hist.length > 60) this.hist.shift(); }
  }

  /**
   * 哪一顆是練習的球。只認「最像球的」會出錯：球一飛出畫面，牆上的圓形標誌、時鐘、隔壁同學的球就會被當成它。
   * 1. 離人太遠（橫向）的不看；一直停在同一個地方的不看（牆上的標誌、地上的球）。拿在手上的不算停著：準備時本來就不動。
   * 2. 球在頭上方飛的時候只受重力，照拋物線走；跳到別的地方的不是它。算起來已經落回手的高度，才重新找。
   * 3. 其他時候（在手上、拍球）：不可能一下子跑太遠；近的、像球的優先。
   */
  private pick(all: BallBox[], who: BallOwner): BallBox | undefined {
    const C = CONFIG.objects, last = this.hist[this.hist.length - 1];
    // 換成「幾個身高」：以鼻子為原點，往上為正
    const up = (b: BallBox) => (who.y - b.y) / who.h, side = (b: BallBox) => ((b.x - who.x) * who.aspect) / who.h;
    const near = all.filter((b) => Math.abs(side(b)) <= C.maxSide && !this.isFixed(b) && !(b.still && !this.isHeld(b, who)));
    // 多像他的球：舉球、拍球時球都在兩手之間、或手的正上方、正下方，橫向離開越遠越不像
    const xs = who.hands?.map((p) => p.x) ?? [], [left, right] = [Math.min(...xs), Math.max(...xs)];
    const looks = (b: BallBox) => b.score - (who.hands ? (2 * Math.max(0, left - b.x, b.x - right) * who.aspect) / who.h : 0);
    if (!near.length) return undefined;
    /** 重新開始一段軌跡 */
    const first = (min = -Infinity) => { const b = [...near].sort((p, q) => looks(q) - looks(p))[0]; if (looks(b) < min) return undefined; this.run = 1; return b; };
    if (!last) return first();
    const dt = (near[0].t - last.t) / 1000;
    if (dt <= 0) return undefined;
    // 有連續兩次才量得出速度；只看過一次時不知道往哪飛，範圍放寬
    const prev = this.run > 1 ? this.hist[this.hist.length - 2] : null, step = prev ? (last.t - prev.t) / 1000 : 0, known = !!prev && step <= C.maxGapMs / 1000;
    const vUp = known ? (up(last) - up(prev!)) / step - (GRAVITY * step) / 2 : 0, vSide = known ? (side(last) - side(prev!)) / step : 0;
    const wantUp = up(last) + vUp * dt - (GRAVITY * dt * dt) / 2, wantSide = side(last) + vSide * dt;
    if (up(last) > C.flyAbove && wantUp > C.flyAbove) {
      const off = (b: BallBox) => Math.hypot(up(b) - wantUp, side(b) - wantSide), slack = C.flightSlack + (known ? C.flightSlackPerS : C.maxSpeed) * dt;
      const next = near.filter((b) => off(b) <= slack).sort((a, b) => off(a) - off(b))[0];
      if (next) { this.run++; return next; }
      // 接上三次以上的軌跡才可靠：對不上的是別的東西，等球掉回來。才看過一兩次的可能一開始就認錯，有夠像的就重新開始
      return this.run >= 3 ? undefined : first(C.sureScore);
    }
    if (dt > C.maxGapMs / 1000) return first();
    const moved = (b: BallBox) => Math.hypot(up(b) - up(last), side(b) - side(last));
    // 停在原地、或照剛才的速度繼續走，都說得通：看離哪一個近
    const like = (b: BallBox) => looks(b) - Math.min(moved(b), Math.hypot(up(b) - wantUp, side(b) - wantSide)) / 2;
    const next = near.filter((b) => moved(b) <= C.flightSlack + C.maxSpeed * dt).sort((a, b) => like(b) - like(a))[0];
    if (next) this.run++;
    return next;
  }

  private inHand(b: BallBox, who?: BallOwner | null): boolean { return !!who?.hands?.some((p) => Math.hypot((b.x - p.x) * who.aspect, b.y - p.y) <= CONFIG.objects.handReach * who.h); }

  /** 從剛才到現在，手一直在這裡：是拿著不動的球 */
  private isHeld(b: BallBox, who: BallOwner): boolean {
    const n = this.hands.filter((q) => this.inHand(b, { ...who, hands: q.p })).length;
    return this.hands.length > 0 && b.t - this.hands[0].t >= CONFIG.objects.heldMs / 2 && n >= this.hands.length * 0.8;
  }

  /** 停在同一個地方、又不是拿在手上：最近 fixedMs 有一半以上的時候都在這裡，或連續 hoverMs 都在這裡（球在空中停不了這麼久） */
  private isFixed(b: BallBox): boolean {
    const here = this.seen.map((q) => q.all.some((p) => Math.hypot(p.x - b.x, (p.y - b.y) * (b.w / b.h)) <= b.w / 2)), n = here.filter(Boolean).length;
    if (n >= CONFIG.objects.fixedMin && n >= here.length / 2) return true;
    const from = this.seen[here.lastIndexOf(false) + 1];
    return !!from && b.t - from.t >= CONFIG.objects.hoverMs;
  }

  /** 最近一次看到球的時間；還沒看到是 −∞ */
  get lastT(): number { return this.hist[this.hist.length - 1]?.t ?? -Infinity; }

  /**
   * t 時刻的球（正規化畫面座標），給規則判斷用：只在前後兩次都看到球的時候照時間內插，不往後猜。
   * 球往上飛出畫面時，猜出來的位置會停在畫面邊緣，看起來像最高點。
   */
  at(t: number): BallSpot | null {
    const h = this.hist;
    let i = h.length - 1;
    if (i < 0 || t > h[i].t) return null;
    while (i > 0 && h[i - 1].t >= t) i--;
    const b = h[i], a = h[i - 1];
    if (b.t === t) return { x: b.x, y: b.y, r: b.w / 2 };
    // 兩次偵測隔太久，中間就當作沒看到
    if (!a || b.t - a.t > CONFIG.objects.maxGapMs) return null;
    const k = (t - a.t) / (b.t - a.t);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, r: (a.w + (b.w - a.w) * k) / 2 };
  }

  /** 畫在螢幕上的球：最新的結果還沒算完時，用最後兩點往前推一小段；太久沒看到就是 null */
  now(t: number): BallSpot | null {
    const h = this.hist, last = h[h.length - 1], prev = h[h.length - 2];
    if (!last || t <= last.t) return this.at(t);
    if (t - last.t > CONFIG.objects.maxGapMs) return null;
    const dt = prev ? last.t - prev.t : 0, k = dt > 0 && dt <= CONFIG.objects.maxGapMs ? Math.min(1, (t - last.t) / dt) : 0;
    return { x: last.x + (last.x - (prev ?? last).x) * k, y: last.y + (last.y - (prev ?? last).y) * k, r: last.w / 2 };
  }
}
