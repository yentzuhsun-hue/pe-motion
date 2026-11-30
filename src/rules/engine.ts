// 負責：規則引擎（rep 模式）。吃一份動作定義 + 每幀的 metric 數值與可信度，
// 算出 {phase, repCount, metrics, violations[]}、事件，以及每一次動作的 0–100 分數。
// 不負責：畫面、語音、關鍵點偵測。輸入只有數字，所以可以用假資料做單元測試。
//
// 「沒把握就不要講」在這裡實作：metric 缺值或可信度低於 check 的 minConfidence 時，
// 該項檢查那一幀算「跳過」，不會出現在 violations，也不會讓連續違規計數增加。
// 一次動作結束時，有把握的幀數不夠的檢查整項跳過，不計分。

import { CONFIG, type ToleranceLevel } from '../config';
import { SEVERITY_RANK, type ActionDef, type CheckDef, type RepRule, type Severity } from './schema';
import { scoreRep, summarizeSet, type RepScore, type SetScore } from './score';

export type Range = [number | null, number | null];

export interface EngineOptions {
  tolerance: ToleranceLevel;
  /** 老師在設定頁微調的門檻：checkId → range */
  overrides?: Record<string, Range>;
  /** 老師在設定頁關掉的檢查：完全不判斷、不提示、不計分 */
  disabled?: string[];
  /** 老師在設定頁調的預設可信度門檻（check 自己有寫 minConfidence 時以 check 為準） */
  minConfidence?: number;
  /** 慣用手（trial 的 sameSide 用） */
  hand?: 'right' | 'left';
  violationMinFrames?: number;
}

/** skipped = 這一幀看不清楚，安靜跳過；idle = 不在檢查的階段，或還沒做完一次 */
export type CheckStatus = 'pass' | 'fail' | 'skipped' | 'idle';

export interface CheckState { id: string; label: string; severity: Severity; status: CheckStatus; value?: number }

export interface Violation { check: CheckDef; value: number }

/** 一次動作（或維持型動作的一秒）結束時的結算 */
export interface RepOutcome {
  /** 沒有完成（沒蹲到底就站回來） */
  partial: boolean;
  failed: string[];
  /** 看不清楚、沒評到的檢查（只寫進 console 與老師報告，不給學生看） */
  skipped: string[];
  score: RepScore;
  durationMs: number;
  /** 這次的彙總量（feature 名稱 → 值）；沒把握的不會有值 */
  features: Record<string, number | undefined>;
  /**
   * 每項有評到的檢查實際量到的值 [最低, 最高]（老師示範校正用）。
   * 逐幀檢查取「連續 violationMinFrames 幀都超過」的極值，和判定違規的方式一致；彙總檢查兩個值相同。
   */
  measured?: Record<string, [number, number]>;
  /** 因為不符合 repRule.requires 而不算的原因（feature 名稱） */
  rejectedBy: string[];
  /** trial 有 classify 時：這次的類別與信心度（信心度只給 console 與老師報告） */
  class?: string;
  classConf?: number;
}

export type EngineEvent =
  | ({ type: 'rep'; count: number; t: number } & RepOutcome)
  | ({ type: 'partial'; t: number } & RepOutcome)
  | { type: 'violation'; check: CheckDef; value: number; t: number }
  | { type: 'phase'; from: string; to: string; t: number };

export interface FrameResult {
  phase: string;
  phaseLabel: string;
  repCount: number;
  /** 維持型動作的累計秒數（含小數） */
  holdSeconds: number;
  metrics: Record<string, number | undefined>;
  /** 目前成立的違規，已依 severity 排序 */
  violations: Violation[];
  checks: CheckState[];
  missing: string[];
  events: EngineEvent[];
  /** 最近一次結算（含未完成的那次）；這組還沒有時為 null */
  lastRep: RepOutcome | null;
  /** 這一組到目前為止的分數（只算完成的次數） */
  set: SetScore;
}

/** 套用寬鬆度：倍率 > 1 放寬、< 1 收緊。effective = bound ∓ (倍率 − 1) × slack */
export function effectiveRange(
  check: CheckDef,
  tolerance: ToleranceLevel,
  override?: Range,
  factors?: Partial<Record<ToleranceLevel, number>>,
): Range {
  const base = override ?? check.range;
  const k = (factors?.[tolerance] ?? CONFIG.rules.toleranceFactor[tolerance]) - 1;
  const s = check.slack ?? CONFIG.rules.defaultSlack;
  return [base[0] === null ? null : base[0] - k * s, base[1] === null ? null : base[1] + k * s];
}

export function inRange(v: number, r: Range): boolean {
  return (r[0] === null || v >= r[0]) && (r[1] === null || v <= r[1]);
}

/** 一個評分區間（一次動作）內，每項檢查的累計 */
interface Acc {
  /** 逐幀檢查：在檢查階段內的幀數 */
  active: number;
  /** 逐幀檢查：其中有把握的幀數 */
  confident: number;
  failed: boolean;
  /** 彙總檢查：有把握的樣本數與極值 */
  n: number; min: number; max: number; sum: number;
  /** 逐幀檢查：最近幾個有把握的值，與「連續 N 幀都低於／高於」的極值 */
  recent: number[]; sMin: number; sMax: number;
}
const newAcc = (): Acc => ({ active: 0, confident: 0, failed: false, n: 0, min: Infinity, max: -Infinity, sum: 0, recent: [], sMin: Infinity, sMax: -Infinity });

export class RuleEngine {
  readonly action: ActionDef;
  /** 計次規則（rep 動作必有；trial 動作用 trial.ts 的 TrialEngine） */
  private rule: RepRule;
  private opts: Required<EngineOptions>;
  /** 目前啟用的檢查（扣掉老師關掉的） */
  private checks: CheckDef[] = [];
  private phase: string;
  private repCount = 0;
  private holdMs = 0;
  private lastT: number | null = null;
  // cycle 狀態：idle（尚未就位）→ armed（回到起始側）→ inRep（過 start）→ reachedLow（過 enter）
  private cycle: 'idle' | 'armed' | 'inRep' | 'reachedLow' = 'idle';
  private streak = new Map<string, number>();
  /** 每項檢查連續看不清楚的幀數 */
  private gap = new Map<string, number>();
  private lastHoldSecond = 0;
  /** 目前的評分區間；null = 不在一次動作中 */
  private win: { start: number; frames: number } | null = null;
  private acc = new Map<string, Acc>();
  private repScores: RepScore[] = [];
  private setScore: SetScore = summarizeSet([]);
  private lastRep: RepOutcome | null = null;

  constructor(action: ActionDef, opts: EngineOptions) {
    if (!action.repRule) throw new Error(`${action.id} 不是 rep 動作`);
    this.action = action;
    this.rule = action.repRule;
    this.opts = {
      violationMinFrames: CONFIG.rules.violationMinFrames, minConfidence: CONFIG.rules.defaultMinConfidence, hand: 'right', ...opts,
      overrides: opts.overrides ?? {}, disabled: opts.disabled ?? [],
    };
    this.phase = action.phases[0].id;
    this.syncChecks();
  }

  setOptions(opts: Partial<EngineOptions>): void {
    this.opts = {
      ...this.opts, ...opts,
      overrides: opts.overrides ?? this.opts.overrides, disabled: opts.disabled ?? this.opts.disabled,
      minConfidence: opts.minConfidence ?? this.opts.minConfidence,
    };
    this.syncChecks();
  }

  private syncChecks(): void {
    const off = new Set(this.opts.disabled);
    this.checks = this.action.checks.filter((c) => !off.has(c.id));
  }

  /** 新的一組：次數、分數全部歸零 */
  reset(): void {
    this.interrupt();
    this.repCount = 0; this.holdMs = 0; this.lastHoldSecond = 0;
    this.repScores = []; this.setScore = summarizeSet([]); this.lastRep = null;
  }

  /** 人離開畫面時呼叫：中斷進行中的一次，但保留次數與分數 */
  interrupt(): void {
    this.cycle = 'idle'; this.win = null; this.acc.clear(); this.streak.clear(); this.gap.clear(); this.lastT = null;
    this.phase = this.action.phases[0].id;
  }

  private range(c: CheckDef): Range {
    return effectiveRange(c, this.opts.tolerance, this.opts.overrides[c.id], this.action.tolerance);
  }

  private minConf(c: CheckDef): number { return c.minConfidence ?? this.opts.minConfidence; }

  private requirements() { return this.rule.type === 'cycle' ? this.rule.requires ?? [] : []; }

  private openWindow(t: number): void {
    this.win = { start: t, frames: 0 };
    this.acc = new Map(this.checks.map((c) => [c.id, newAcc()]));
    for (const c of this.checks) {
      const f = c.feature ? this.action.features?.[c.feature] : undefined;
      if (f?.fn === 'coalesce') for (const n of f.of) this.acc.set(`co:${c.id}:${n}`, newAcc());
    }
    for (const q of this.requirements()) this.acc.set(`req:${q.feature}`, newAcc());
  }

  /** coalesce：依序取第一個算得出來的 feature（只支援 min / max / mean / duration） */
  private coalesce(names: string[], frames: number, durationMs: number, c: CheckDef): number | undefined {
    for (const n of names) {
      const f = this.action.features?.[n];
      if (!f) continue;
      if (f.fn === 'duration') return durationMs / 1000;
      const acc = this.acc.get(`co:${c.id}:${n}`);
      if (acc && (f.fn === 'min' || f.fn === 'max' || f.fn === 'mean')) { const v = this.featureValue(f.fn, acc, frames); if (v !== undefined) return v; }
    }
    return undefined;
  }

  /** 從累計值算出 feature；有把握的樣本不夠就回傳 undefined */
  private featureValue(fn: string, acc: Acc, frames: number): number | undefined {
    if (!(acc.n >= CONFIG.rules.minEvalFrames && acc.n >= CONFIG.rules.minEvalCoverage * frames)) return undefined;
    return fn === 'min' ? acc.min : fn === 'max' ? acc.max : acc.sum / acc.n;
  }

  /** 結束一個評分區間：結算彙總檢查、決定哪些項目有評到、算分數 */
  private closeWindow(t: number, partial: boolean, events: EngineEvent[]): RepOutcome {
    const win = this.win!;
    const durationMs = t - win.start;
    const evaluated = new Set<string>();
    const failed = new Set<string>();
    const features: Record<string, number | undefined> = {};
    const measured: Record<string, [number, number]> = {};
    const minF = CONFIG.rules.minEvalFrames;
    const cov = CONFIG.rules.minEvalCoverage;
    for (const c of this.checks) {
      const acc = this.acc.get(c.id) ?? newAcc();
      if (c.feature) {
        const f = this.action.features![c.feature];
        let val: number | undefined;
        if (f.fn === 'duration') val = durationMs / 1000;
        else if (f.fn === 'coalesce') val = this.coalesce(f.of, win.frames, durationMs, c);
        else val = this.featureValue(f.fn, acc, win.frames);
        if (val === undefined) continue;
        features[c.feature] = val;
        measured[c.id] = [val, val];
        evaluated.add(c.id);
        if (!inRange(val, this.range(c))) {
          failed.add(c.id);
          events.push({ type: 'violation', check: c, value: val, t });
        }
      } else if (acc.failed) {
        evaluated.add(c.id); failed.add(c.id);
      } else if (acc.active > 0 && acc.confident >= minF && acc.confident >= cov * acc.active) {
        evaluated.add(c.id);
      }
      if (!c.feature && evaluated.has(c.id) && Number.isFinite(acc.sMin)) measured[c.id] = [acc.sMin, acc.sMax];
    }
    // 計數條件：有把握算出來且不符合 → 這次不算
    const rejectedBy: string[] = [];
    for (const q of this.requirements()) {
      const f = this.action.features![q.feature];
      const val = this.featureValue(f.fn, this.acc.get(`req:${q.feature}`) ?? newAcc(), win.frames);
      if (val === undefined) { if (q.ifUnknown === 'reject') rejectedBy.push(q.feature); continue; }
      features[q.feature] = val;
      if (!inRange(val, q.range)) rejectedBy.push(q.feature);
    }
    this.win = null;
    this.acc.clear();
    const score = scoreRep(this.checks, evaluated, failed);
    return {
      partial: partial || rejectedBy.length > 0, failed: [...failed], skipped: this.checks.filter((c) => !evaluated.has(c.id)).map((c) => c.id),
      score, durationMs, features, rejectedBy, measured,
    };
  }

  private recordRep(o: RepOutcome): void {
    this.lastRep = o;
    if (o.partial) return;
    this.repScores.push(o.score);
    this.setScore = summarizeSet(this.repScores);
  }

  /**
   * 餵一幀。values = metric 數值（缺值 = undefined），missing = 計數必要但看不到的點，
   * conf = 每個 metric 的可信度（省略 = 1，給單元測試用）。
   */
  update(t: number, values: Record<string, number | undefined>, missing: string[] = [], conf: Record<string, number> = {}): FrameResult {
    const events: EngineEvent[] = [];
    const a = this.action;
    const dt = this.lastT === null ? 0 : t - this.lastT;
    this.lastT = t;
    const r = this.rule;

    // 1. 狀態機：每幀最多走一步
    const cur = a.phases.find((p) => p.id === this.phase)!;
    for (const tr of cur.transitions) {
      const v = values[tr.metric];
      if (v === undefined) continue;
      if ((tr.op === '<' && v < tr.value) || (tr.op === '>' && v > tr.value)) {
        events.push({ type: 'phase', from: this.phase, to: tr.to, t });
        this.phase = tr.to;
        break;
      }
    }

    // 2. 計次（前半）：判斷這一幀是否開始一次動作
    // 往上型動作把數值與門檻都取負號，就能共用同一套「往下再回來」的遲滯邏輯
    let cv: number | undefined;
    let th = { start: 0, enter: 0, exit: 0 };
    if (r.type === 'cycle') {
      const up = r.direction === 'up';
      th = r.direction === 'up'
        ? { start: -r.startAbove, enter: -r.enterAbove, exit: -r.exitBelow }
        : { start: r.startBelow, enter: r.enterBelow, exit: r.exitAbove };
      const raw = values[r.metric];
      cv = raw === undefined ? undefined : (up ? -raw : raw);
      if (cv !== undefined) {
        if (this.cycle === 'idle' && cv > th.exit) this.cycle = 'armed';
        else if (this.cycle === 'armed' && cv < th.start) { this.cycle = 'inRep'; this.openWindow(t); }
      }
    } else {
      const inPhase = this.phase === r.phase;
      if (inPhase && !this.win) this.openWindow(t);
      else if (!inPhase && this.win) { this.win = null; this.acc.clear(); } // 中途離開姿勢，這不滿一秒不評
    }
    if (this.win) this.win.frames++;

    // 3. 逐幀檢查（含連續幀去抖動）與彙總量累計
    const checks: CheckState[] = [];
    const violations: Violation[] = [];
    for (const c of this.checks) {
      const acc = this.win ? this.acc.get(c.id) : undefined;
      if (c.feature) {
        const f = a.features![c.feature];
        if (acc && f.fn === 'coalesce') for (const n of f.of) {
          const sf = a.features![n];
          const sa = this.acc.get(`co:${c.id}:${n}`);
          if (!sa || !('metric' in sf)) continue;
          const v = values[sf.metric];
          if (v !== undefined && (conf[sf.metric] ?? 1) >= this.minConf(c)) { sa.n++; sa.sum += v; sa.min = Math.min(sa.min, v); sa.max = Math.max(sa.max, v); }
        }
        if (acc && 'metric' in f) {
          const v = values[f.metric];
          if (v !== undefined && (conf[f.metric] ?? 1) >= this.minConf(c)) {
            acc.n++; acc.sum += v; acc.min = Math.min(acc.min, v); acc.max = Math.max(acc.max, v);
          }
        }
        const last = this.lastRep?.score.items.find((x) => x.id === c.id)?.status;
        checks.push({ id: c.id, label: c.label, severity: c.severity, status: last ?? 'idle', value: this.lastRep?.features[c.feature] });
        continue;
      }
      const state: CheckState = { id: c.id, label: c.label, severity: c.severity, status: 'idle' };
      checks.push(state);
      const metric = c.metric!;
      const v = values[metric];
      state.value = v;
      if (c.phases && !c.phases.includes(this.phase)) { this.streak.set(c.id, 0); continue; }
      if (acc) acc.active++;
      // 看不清楚：跳過。短暫看不清楚時連續違規計數維持不變（不當作證據，也不當作反證）；
      // 連續看不清楚超過 violationMinFrames 幀就歸零，避免把相隔很久的零星幾幀串成一次違規
      if (v === undefined || (conf[metric] ?? 1) < this.minConf(c)) {
        state.status = 'skipped';
        const g = (this.gap.get(c.id) ?? 0) + 1;
        this.gap.set(c.id, g);
        if (g > this.opts.violationMinFrames) { this.streak.set(c.id, 0); if (acc) acc.recent = []; }
        continue;
      }
      this.gap.set(c.id, 0);
      if (acc) {
        acc.confident++;
        acc.recent.push(v);
        if (acc.recent.length > this.opts.violationMinFrames) acc.recent.shift();
        if (acc.recent.length === this.opts.violationMinFrames) {
          acc.sMax = Math.max(acc.sMax, Math.min(...acc.recent));
          acc.sMin = Math.min(acc.sMin, Math.max(...acc.recent));
        }
      }
      const bad = !inRange(v, this.range(c));
      const n = bad ? (this.streak.get(c.id) ?? 0) + 1 : 0;
      this.streak.set(c.id, n);
      if (n >= this.opts.violationMinFrames) {
        state.status = 'fail';
        violations.push({ check: c, value: v });
        if (acc) acc.failed = true;
      } else state.status = 'pass';
    }

    // 計數條件要用的 feature 也逐幀累計（用預設可信度門檻）
    if (this.win) for (const q of this.requirements()) {
      const f = a.features![q.feature];
      const acc = this.acc.get(`req:${q.feature}`);
      if (!acc || !('metric' in f)) continue;
      const v = values[f.metric];
      if (v !== undefined && (conf[f.metric] ?? 1) >= CONFIG.rules.defaultMinConfidence) {
        acc.n++; acc.sum += v; acc.min = Math.min(acc.min, v); acc.max = Math.max(acc.max, v);
      }
    }

    // 4. 計次（後半）：判斷這一幀是否完成一次
    if (r.type === 'cycle') {
      if (cv !== undefined) {
        if (this.cycle === 'inRep' && cv < th.enter) this.cycle = 'reachedLow';
        else if ((this.cycle === 'inRep' || this.cycle === 'reachedLow') && cv > th.exit) {
          const o = this.closeWindow(t, this.cycle !== 'reachedLow', events);
          if (!o.partial) { this.repCount++; events.push({ type: 'rep', count: this.repCount, t, ...o }); }
          else events.push({ type: 'partial', t, ...o });
          this.recordRep(o);
          this.cycle = 'armed';
        }
      }
    } else {
      const safetyBad = violations.some((x) => x.check.severity === 'safety');
      if (this.phase === r.phase && !safetyBad && missing.length === 0) {
        this.holdMs += dt;
        const sec = Math.floor(this.holdMs / 1000);
        if (sec > this.lastHoldSecond) {
          this.lastHoldSecond = sec;
          this.repCount = sec;
          const o = this.closeWindow(t, false, events);
          events.push({ type: 'rep', count: sec, t, ...o });
          this.recordRep(o);
          this.openWindow(t);
        }
      }
    }

    violations.sort((x, y) => SEVERITY_RANK[x.check.severity] - SEVERITY_RANK[y.check.severity]);
    const label = a.phases.find((p) => p.id === this.phase)!.label;
    return {
      phase: this.phase, phaseLabel: label, repCount: this.repCount, holdSeconds: this.holdMs / 1000,
      metrics: values, violations, checks, missing, events, lastRep: this.lastRep, set: this.setScore,
    };
  }
}
