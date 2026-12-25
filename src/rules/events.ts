// 負責：trial 模式的「線上」事件偵測器——每幀吃一次 metric 數值，事件發生時回報時間。
//   leaveGround（起跳）、touchGround（著地）、footStrike（每一步踩地）、crossAbove / crossBelow（穿過門檻）。
//   peak / trough 需要整段資料，在 trial.ts 結算時才算，不在這裡。
// 不負責：決定何時切出一次評量（trial.ts）、計分（score.ts）。
//
// 地面怎麼來：腳的高度（elev，以身高為單位）在畫面上會因為人前後移動而改變，沒有固定的地面。
// 所以地面 = 最近 groundWindowMs 內兩腳高度的低百分位數，會跟著人慢慢移動。
// 跳起來的那 0.3–0.8 秒地面估計值不會跟著上去，因為視窗裡還有起跳前踩地的資料。
// 已知限制：正面拍攝、學生「遠離」鏡頭時，腳在畫面上越來越高，可能被誤認為離地；助跑請面向鏡頭跑過來或側面拍。

import { CONFIG } from '../config';
import type { EventDef } from './schema';

export interface Occurrence { t: number }

type Values = Record<string, number | undefined>;

/** 兩腳的地面高度追蹤（同一對腳的偵測器共用） */
export class GroundTracker {
  private hist: { t: number; v: number }[] = [];
  /** 起跳時凍結的地面高度 */
  frozen: number | null = null;
  ground: number | null = null;

  push(t: number, low: number | undefined): void {
    if (low !== undefined && this.frozen === null) this.hist.push({ t, v: low });
    const W = CONFIG.trial.groundWindowMs;
    while (this.hist.length && t - this.hist[0].t > W) this.hist.shift();
    if (this.frozen !== null) { this.ground = this.frozen; return; }
    if (!this.hist.length) { this.ground = null; return; }
    const s = this.hist.map((h) => h.v).sort((a, b) => a - b);
    this.ground = s[Math.floor(CONFIG.trial.groundPercentile * (s.length - 1))];
  }

  reset(): void { this.hist = []; this.frozen = null; this.ground = null; }
}

/** 一對腳的起跳／著地／踏步狀態（leaveGround、touchGround、footStrike 共用，確保看法一致） */
export class FeetState {
  readonly ground = new GroundTracker();
  airborne = false;
  private airRun: number[] = [];
  /** 最近幾幀「較低那隻腳離地面多高」，起跳確認後往回找起點用 */
  private recent: { t: number; d: number; a?: number; b?: number }[] = [];
  private lastLanding = -Infinity;
  private foot: ('contact' | 'swing' | null)[] = [null, null];
  /** 左、右腳上一次踩地 */
  private lastStrike = [-Infinity, -Infinity];
  takeoffs: number[] = [];
  /** 每次起跳時最後離地的是哪隻腳：0 = metrics[0]（左）、1 = metrics[1]（右）、-1 = 分不出來 */
  takeoffFeet: number[] = [];
  landings: number[] = [];
  strikes: number[] = [];

  /** when：起跳那一刻還要滿足的條件（metric 有值時才檢查；must = 沒有值也不算起跳，例：手被身體擋住時，跑步的一步不能當成上籃起跳） */
  constructor(readonly metrics: [string, string], private when: { metric: string; range: [number | null, number | null]; must?: boolean }[] = []) {}

  private canTakeOff(v: Values): boolean {
    return this.when.every((q) => {
      const x = v[q.metric];
      return x === undefined ? !q.must : ((q.range[0] === null || x >= q.range[0]) && (q.range[1] === null || x <= q.range[1]));
    });
  }

  update(t: number, v: Values): void {
    const a = v[this.metrics[0]], b = v[this.metrics[1]];
    const both = a !== undefined && b !== undefined;
    const low = both ? Math.min(a, b) : (a ?? b);
    this.ground.push(t, this.airborne ? undefined : low);
    const g = this.ground.ground;
    if (g === null || low === undefined) { this.airRun = []; return; }
    const C = CONFIG.trial;
    this.recent.push({ t, d: low - g, a, b });
    while (this.recent.length && t - this.recent[0].t > 700) this.recent.shift();

    if (!this.airborne) {
      // 起跳：兩腳都看得到、而且較低的那隻腳也離地，持續 minAirMs；剛落地的回彈不算
      if (both && low - g > C.liftThreshold && t - this.lastLanding >= C.minGroundMs && this.canTakeOff(v)) this.airRun.push(t); else this.airRun = [];
      if (this.airRun.length >= C.minAirSamples && t - this.airRun[0] >= C.minAirMs) {
        // 門檻要腳抬到一定高度才確認，實際離地更早：往回找最後一幀還貼近地面的時間，起跳 = 它的下一幀
        let t0 = this.airRun[0];
        const before = this.recent.filter((r) => r.t < t0 && r.d <= C.onsetThreshold);
        if (before.length) t0 = this.recent.find((r) => r.t > before[before.length - 1].t)?.t ?? t0;
        // 起跳腳 = 離地前最後一幀比較低（還踩在地上）的那隻腳；兩腳高度差太小（雙腳起跳）就分不出來
        const last = before[before.length - 1];
        let foot = -1;
        if (last && last.a !== undefined && last.b !== undefined && Math.abs(last.a - last.b) > C.onsetThreshold) foot = last.a < last.b ? 0 : 1;
        // 確認離地的那一幀，另一腳也要還是比較高：上一步的高低差不能拿來當起跳腳（雙腳起跳會被說成同手同腳）
        const up = this.recent.find((r) => r.t === this.airRun[0]);
        if (foot >= 0 && up?.a !== undefined && up.b !== undefined && (foot === 0 ? up.b - up.a : up.a - up.b) <= C.onsetThreshold) foot = -1;
        this.airborne = true;
        this.ground.frozen = g;
        this.takeoffs.push(t0);
        this.takeoffFeet.push(foot);
        this.airRun = [];
      }
    } else if (low - g < C.landThreshold) {
      this.airborne = false;
      this.ground.frozen = null;
      this.landings.push(t);
      this.lastLanding = t;
    } else if (t - this.takeoffs[this.takeoffs.length - 1] > C.maxAirMs) {
      // 不可能在空中這麼久：當作誤判，撤銷這次起跳
      this.airborne = false;
      this.ground.frozen = null;
      this.takeoffs.pop();
      this.takeoffFeet.pop();
    }

    // 踏步：每隻腳各自從空中回到地面
    [a, b].forEach((h, i) => {
      if (h === undefined) return;
      const d = h - g;
      if (d > C.swingThreshold) this.foot[i] = 'swing';
      else if (d < C.contactThreshold) {
        if (this.foot[i] === 'swing' && t - this.lastStrike[i] >= C.minStrikeGapMs) {
          if (t - this.lastStrike[1 - i] >= C.minFeetGapMs) this.strikes.push(t);
          this.lastStrike[i] = t;
        }
        this.foot[i] = 'contact';
      }
    });
  }

  prune(before: number): void {
    const keep = this.takeoffs.map((x) => x >= before);
    this.takeoffFeet = this.takeoffFeet.filter((_, i) => keep[i]);
    for (const k of ['takeoffs', 'landings', 'strikes'] as const) this[k] = this[k].filter((x) => x >= before);
  }

  /** 某次起跳（時間）的起跳腳 */
  footAt(t: number): number {
    const i = this.takeoffs.indexOf(t);
    return i < 0 ? -1 : this.takeoffFeet[i];
  }

  reset(): void {
    this.ground.reset(); this.airborne = false; this.airRun = []; this.foot = [null, null]; this.lastStrike = [-Infinity, -Infinity];
    this.recent = []; this.lastLanding = -Infinity;
    this.takeoffs = []; this.landings = []; this.strikes = []; this.takeoffFeet = [];
  }
}

/**
 * 穿過門檻（含遲滯）：往上穿過 value 記一次；要先回到 value − hysteresis 以下才會再記。
 * armedWithinMs：最後一次在 value − hysteresis 以下的時間，要在穿過前這麼多毫秒內才算
 * （例：發球的後擺要在往前擺之前 1 秒內，很久以前手放在後面不算）。
 */
export class CrossDetector {
  private armed = false;
  private armedAt = -Infinity;
  times: number[] = [];
  constructor(private def: Extract<EventDef, { detector: 'crossAbove' | 'crossBelow' }>) {}
  update(t: number, v: Values): void {
    const raw = v[this.def.metric];
    if (raw === undefined) return;
    const up = this.def.detector === 'crossAbove';
    const x = up ? raw : -raw, th = up ? this.def.value : -this.def.value, h = this.def.hysteresis ?? 0;
    if (x < th - h) { this.armed = true; this.armedAt = t; }
    else if (x > th && this.armed) {
      this.armed = false;
      const w = this.def.armedWithinMs;
      if (w === undefined || t - this.armedAt <= w) this.times.push(t);
    }
  }
  prune(before: number): void { this.times = this.times.filter((x) => x >= before); }
  reset(): void { this.armed = false; this.armedAt = -Infinity; this.times = []; }
}
