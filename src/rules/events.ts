// 負責：trial 模式的「線上」事件偵測器——每幀吃一次 metric 數值，事件發生時回報時間。
//   leaveGround（起跳）、touchGround（著地）、footStrike／footPlant（每一步踩地）、crossAbove / crossBelow（穿過門檻）。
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
      // 兩隻腳各自都要在短時間內往上升：往後退一步時，前面那隻腳在畫面上會變高，另一隻本來就比較高，看起來像兩腳都離地
      const rose = (now: number, k: 'a' | 'b') => now - Math.min(...this.recent.flatMap((r) => (t - r.t <= C.liftWithinMs && r[k] !== undefined ? [r[k]!] : []))) > C.liftOwn;
      if (both && low - g > C.liftThreshold && rose(a, 'a') && rose(b, 'b') && t - this.lastLanding >= C.minGroundMs && this.canTakeOff(v)) this.airRun.push(t); else this.airRun = [];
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

interface Spot { x: number; y: number }
const gapOf = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * 踏步，看腳在畫面上停住了沒：踩住的腳不動，擺動的腳一直在動，和離鏡頭多遠、地面在畫面上多高都沒有關係。
 * 腳離開上次踩住的地方，又在另一個地方停住，而且移動夠遠，就是一步；時間往回找到「剛到那個位置」的那一刻。
 * FeetState 的踏步看的是「離地面多高」，人往鏡頭跑過來時地面在畫面上一直往下移，會漏數或多數。
 */
export class PlantState {
  /** 兩隻腳最近一小段的位置、上次踩住的位置 */
  private hist: (Spot & { t: number })[][] = [[], []];
  private at: (Spot | null)[] = [null, null];
  private moving = [false, false];
  private lastStrike = [-Infinity, -Infinity];
  /** 腳每一次停住：哪隻腳、從上次停住的地方移動了多少。哪幾次才是助跑的步子，等知道什麼時候起跳再挑（strikes） */
  private steps: { t: number; foot: number; dx: number; dy: number }[] = [];

  /** feet：左、右腳各自的 [水平, 垂直] 位置；minStep：移動至少幾個身高才算一步（小於它是在調整站姿） */
  constructor(readonly feet: [[string, string], [string, string]], private minStep: number) {}

  /** 起跳（start）前最後這一趟的每一步。起跳之後的先拿掉再挑：跳到最高點時腳在畫面上也會停一下，不能拿它來蓋掉最後一步 */
  strikes(start: number): number[] {
    let run: typeof this.steps = [];
    for (const s of this.steps) {
      if (s.t > start) break;
      const prev = run[run.length - 1];
      // 和前一步方向相反（走回起點、轉身再助跑）：從這裡開始是新的一趟
      if (prev && prev.dx * s.dx + prev.dy * s.dy < 0) run = [s];
      // 同一隻腳連續兩次：前一次是擺動到一半停了一下，不是踩地
      else if (prev?.foot === s.foot && s.t - prev.t < CONFIG.trial.sameFootMs) run[run.length - 1] = { ...s, dx: prev.dx + s.dx, dy: prev.dy + s.dy };
      else run.push(s);
    }
    return run.map((s) => s.t);
  }

  update(t: number, v: Values): void {
    const C = CONFIG.trial, last = this.hist.map((h) => h[h.length - 1]);
    let now = this.feet.map(([mx, my]) => (v[mx] === undefined || v[my] === undefined ? null : { x: v[mx]!, y: v[my]! }));
    // 兩腳靠近時，模型偶爾會把左右腳對調一兩幀：換過來比較連得上，就照位置接，不照名稱
    if (now[0] && now[1] && last[0] && last[1] && gapOf(now[0], last[0]) + gapOf(now[1], last[1]) > gapOf(now[0], last[1]) + gapOf(now[1], last[0]) + C.plantRadius * 2) now = [now[1], now[0]];
    now.forEach((p, i) => {
      if (!p) return;
      const h = this.hist[i];
      // 太久沒看到腳：不知道中間踩了幾步，重新開始
      if (h.length && t - h[h.length - 1].t > CONFIG.rules.maxRateGapMs) { h.length = 0; this.at[i] = null; this.moving[i] = false; }
      h.push({ t, ...p });
      while (t - h[0].t > 700) h.shift();
      const from = this.at[i];
      if (from && !this.moving[i] && gapOf(p, from) > C.plantRadius) this.moving[i] = true;
      // 停住了 = plantHoldMs 之前的位置和現在幾乎一樣，中間也沒有離開。放寬到兩倍時間：中間偶爾有一幀看錯
      let held = false;
      for (let k = h.length - 2; k >= 0 && !held && t - h[k].t <= C.plantHoldMs * 2 + 5 && gapOf(h[k], p) <= C.plantRadius; k--) held = t - h[k].t >= C.plantHoldMs - 25 && gapOf(h[k], p) <= C.plantStill;
      if (!held) return;
      const step = !!from && this.moving[i] && gapOf(p, from) >= this.minStep;
      if (step) {
        let k = h.length - 1;
        while (k > 0 && gapOf(h[k - 1], p) <= C.plantRadius) k--;
        this.add({ t: h[k].t, foot: i, dx: p.x - from!.x, dy: p.y - from!.y });
      }
      // 移動不到一步：真的停在那裡一陣子，才換成新的起點
      const rested = t - h[0].t >= C.plantRestMs && h.every((q) => t - q.t > C.plantRestMs || gapOf(q, p) <= C.plantRestStill);
      if (!from || step || rested) { this.at[i] = p; this.moving[i] = false; }
    });
  }

  private add(s: { t: number; foot: number; dx: number; dy: number }): void {
    const both = s.t - this.lastStrike[1 - s.foot] < CONFIG.trial.minFeetGapMs;
    this.lastStrike[s.foot] = s.t;
    if (both) return; // 兩隻腳同時踩：算一步
    // 兩隻腳各自往回找時間，先確認的不一定先踩到
    this.steps.push(s); this.steps.sort((a, b) => a.t - b.t);
  }

  prune(before: number): void { this.steps = this.steps.filter((x) => x.t >= before); }

  reset(): void { this.hist = [[], []]; this.at = [null, null]; this.moving = [false, false]; this.lastStrike = [-Infinity, -Infinity]; this.steps = []; }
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
