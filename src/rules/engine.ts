// 負責：規則引擎（rep 模式）。吃一份動作定義 + 每幀的 metric 數值與可信度，
// 算出 {phase, repCount, metrics, violations[]}、事件，以及每一次動作的 0–100 分數。
// 不負責：畫面、語音、關鍵點偵測。輸入只有數字，所以可以用假資料做單元測試。
//
// 「沒把握就不要講」在這裡實作：metric 缺值或可信度低於 check 的 minConfidence 時，
// 該項檢查那一幀算「跳過」，不會出現在 violations，也不會讓連續違規計數增加。
// 一次動作結束時，有把握的幀數不夠的檢查整項跳過，不計分。
//
// 「是不是這個動作」和「做得好不好」分開（見 verdict.ts）：
//   rep      = 有效辨識的一次（做得不標準也算）
//   partial  = 像這個動作但無法確認（幅度太小、關鍵部位看不清楚）：算嘗試，列為無法判定
//   rejected = 明確不是這個動作（走路、彎腰撿東西）：不算嘗試、不給回饋，只記在 console

import { CONFIG, type ToleranceLevel } from '../config';
import { axialTurn } from '../kinematics';
import { MAX_LEAD_MS, SEVERITY_RANK, type ActionDef, type CheckDef, type RelativeCycle, type RepRule, type Severity, type UpCycle } from './schema';
import { scoreRep, summarizeSet, type RepScore, type SetScore } from './score';
import { gradeCounts, gradeRep, type Grade, type GradeCounts } from './grade';
import { countAttempts, judge, type AttemptCounts, type AttemptKind, type UnconfirmedReason, type Verdict } from './verdict';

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
  violationMinMs?: number;
}

/** skipped = 這一幀看不清楚，安靜跳過；idle = 不在檢查的階段，或還沒做完一次 */
export type CheckStatus = 'pass' | 'fail' | 'skipped' | 'idle';

export interface CheckState { id: string; label: string; severity: Severity; status: CheckStatus; value?: number }

export interface Violation { check: CheckDef; value: number }

/** 一次動作（或維持型動作的一秒）結束時的結算 */
export interface RepOutcome {
  /** 無法確認是不是這個動作（= kind 是 unconfirmed） */
  partial: boolean;
  kind: AttemptKind;
  verdict: Verdict;
  /** 評等 A／B／C；無法判定時是 null（grade.ts） */
  grade: Grade | null;
  /** 無法確認的原因 */
  reason?: UnconfirmedReason;
  /** 辨識證據：看得清楚的項數、成立的項數、需要幾項（動作有寫 identify 時） */
  evidence?: { known: number; met: number; need: number };
  /** 看得到、但沒做出來的動作特徵（例：空中出手手高過肩膀）；有這個就是「待改善」、不計入次數 */
  lacking?: string[];
  /** coalesce 的量實際用了哪個來源（例：運球高度用球還是用手） */
  sources?: Record<string, string>;
  failed: string[];
  /** 看不清楚、沒評到的檢查（只寫進 console 與老師報告，不給學生看） */
  skipped: string[];
  score: RepScore;
  durationMs: number;
  /** 這次的彙總量（feature 名稱 → 值）；沒把握的不會有值 */
  features: Record<string, number | undefined>;
  /**
   * 每項有評到的檢查實際量到的值 [最低, 最高]（老師示範校正用）。
   * 逐幀檢查取「持續 violationMinMs 都超過」的極值，和判定違規的方式一致；彙總檢查兩個值相同。
   */
  measured?: Record<string, [number, number]>;
  /** 不符合 repRule.requires / trigger.accept 的項目（feature 名稱） */
  rejectedBy: string[];
  /** trial 有 classify 時：這次的類別與信心度（信心度只給 console 與老師報告） */
  class?: string;
  classConf?: number;
}

export type EngineEvent =
  | ({ type: 'rep'; count: number; t: number } & RepOutcome)
  | ({ type: 'partial'; t: number } & RepOutcome)
  | { type: 'rejected'; t: number; by: string[]; features: Record<string, number | undefined>; /** 只差一點點就算：跟學生說的一句話 */ hint?: string }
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
  /** 這一組到目前為止的分數（只算有效辨識的次數） */
  set: SetScore;
  /** 這一組的嘗試、有效辨識、達成、待改善、無法判定 */
  counts: AttemptCounts;
  /** 這一組每一下的評等各有幾下 */
  grades: GradeCounts;
}

/** repRule.relative：最低點只看最近多久 */
const LOW_LOOKBACK_MS = 600;

/**
 * 套用寬鬆度：倍率 > 1 放寬、< 1 收緊。effective = bound ∓ (倍率 − 1) × slack。
 * 安全類檢查只會收緊、不會放寬：「初學」是動作要求比較寬，不是可以比較不安全。
 */
export function effectiveRange(
  check: CheckDef,
  tolerance: ToleranceLevel,
  override?: Range,
  factors?: Partial<Record<ToleranceLevel, number>>,
): Range {
  const base = override ?? check.range;
  const k0 = (factors?.[tolerance] ?? CONFIG.rules.toleranceFactor[tolerance]) - 1;
  const k = check.severity === 'safety' ? Math.min(0, k0) : k0;
  const s = check.slack ?? CONFIG.rules.defaultSlack;
  return [base[0] === null ? null : base[0] - k * s, base[1] === null ? null : base[1] + k * s];
}

export function inRange(v: number, r: Range): boolean {
  return (r[0] === null || v >= r[0]) && (r[1] === null || v <= r[1]);
}

/** 往上變最多的那一段（先低後高）：變了多少、走到一半的時間（兩格之間用比例算）。變化不到 minRise 就沒有 */
export function halfRise(xs: { t: number; v: number }[], minRise: number): { at: number; size: number } | undefined {
  let lo = 0, from = 0, to = 0;
  for (let i = 1; i < xs.length; i++) {
    if (xs[i].v < xs[lo].v) lo = i;
    else if (xs[i].v - xs[lo].v > xs[to].v - xs[from].v) { from = lo; to = i; }
  }
  const size = xs.length ? xs[to].v - xs[from].v : 0;
  if (size <= 0 || size < minRise) return undefined;
  const mid = (xs[from].v + xs[to].v) / 2;
  for (let i = from + 1; i <= to; i++) if (xs[i].v >= mid) { const a = xs[i - 1], b = xs[i]; return { at: a.t + ((mid - a.v) / (b.v - a.v)) * (b.t - a.t), size }; }
  return undefined;
}

/** 一個評分區間（一次動作）內，每項檢查的累計 */
interface Acc {
  /** 逐幀檢查：在檢查階段內的幀數 */
  active: number;
  /** 逐幀檢查：其中有把握的幀數 */
  confident: number;
  failed: boolean;
  /** 逐幀檢查：有把握的資料涵蓋的時間（毫秒） */
  t0: number; t1: number;
  /** 這次已經即時提示過 */
  surfaced: boolean;
  /** 逐幀檢查：最近一小段有把握的值，與「整段都低於／高於」的極值 */
  recent: { t: number; v: number }[]; sMin: number; sMax: number;
}
const newAcc = (): Acc => ({ active: 0, confident: 0, failed: false, t0: Infinity, t1: -Infinity, surfaced: false, recent: [], sMin: Infinity, sMax: -Infinity });

/** 一次動作裡的一幀 */
export interface Sample { t: number; values: Record<string, number | undefined>; conf: Record<string, number>; /** 計數要用的部位這一幀都看得到 */ full?: boolean }
/** 一次動作最多留幾幀（蹲著不動很久時避免越積越多；60 FPS 約 50 秒） */
const MAX_REP_SAMPLES = 3000;

export class RuleEngine {
  readonly action: ActionDef;
  /** 計次規則（rep 動作必有；trial 動作用 trial.ts 的 TrialEngine） */
  private rule: RepRule;
  /** 有彙總量要看開始前的一小段 */
  private readonly usesLead: boolean;
  private opts: Required<EngineOptions>;
  /** 目前啟用的檢查（扣掉老師關掉的） */
  private checks: CheckDef[] = [];
  private phase: string;
  private repCount = 0;
  private holdMs = 0;
  private lastT: number | null = null;
  // cycle 狀態：idle（尚未就位）→ armed（回到起始側）→ inRep（過 start）→ reachedLow（過 enter）
  private cycle: 'idle' | 'armed' | 'inRep' | 'reachedLow' = 'idle';
  /** repRule.relative：這一下之前的最低點、這一下（或開始前）的最高點 */
  private low = Infinity;
  private recent: { t: number; v: number }[] = [];
  private top = -Infinity;
  /** 每項檢查目前連續違規：從什麼時候開始、幾個樣本 */
  private streak = new Map<string, { t0: number; n: number }>();
  /** 每項檢查從什麼時候開始看不清楚 */
  private clearAt = new Map<string, number>();
  private lastHoldSecond = 0;
  /** 目前的評分區間；null = 不在一次動作中。lead = 開始前的一小段（只給有 leadMs 的彙總量用） */
  private win: { start: number; samples: Sample[]; lead: Sample[] } | null = null;
  /** 不在一次動作中時，最近一小段的樣本（上一下結束後才開始留） */
  private idleSamples: Sample[] = [];
  /** 這一組每次嘗試的結果 */
  private attempts: { kind: AttemptKind; verdict: Verdict; grade: Grade | null }[] = [];
  private acc = new Map<string, Acc>();
  private repScores: RepScore[] = [];
  private setScore: SetScore = summarizeSet([]);
  private lastRep: RepOutcome | null = null;

  constructor(action: ActionDef, opts: EngineOptions) {
    if (!action.repRule) throw new Error(`${action.id} 不是 rep 動作`);
    this.action = action;
    this.rule = action.repRule;
    this.opts = {
      violationMinMs: CONFIG.rules.violationMinMs, minConfidence: CONFIG.rules.defaultMinConfidence, hand: 'right', ...opts,
      overrides: opts.overrides ?? {}, disabled: opts.disabled ?? [],
    };
    this.phase = action.phases[0].id;
    this.usesLead = Object.values(action.features ?? {}).some((f) => 'leadMs' in f && !!f.leadMs);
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
    this.repScores = []; this.setScore = summarizeSet([]); this.lastRep = null; this.attempts = [];
  }

  /** 人離開畫面時呼叫：中斷進行中的一次，但保留次數與分數 */
  interrupt(): void {
    this.cycle = 'idle'; this.low = Infinity; this.top = -Infinity; this.recent = []; this.win = null; this.idleSamples = []; this.acc.clear(); this.streak.clear(); this.clearAt.clear(); this.lastT = null;
    this.phase = this.action.phases[0].id;
  }

  private range(c: CheckDef): Range {
    return effectiveRange(c, this.opts.tolerance, this.opts.overrides[c.id], this.action.tolerance);
  }

  private minConf(c: CheckDef): number { return c.minConfidence ?? this.opts.minConfidence; }

  private requirements() { return this.rule.type === 'cycle' ? this.rule.requires ?? [] : []; }

  private openWindow(t: number): void {
    this.win = { start: t, samples: [], lead: this.idleSamples };
    this.idleSamples = [];
    this.acc = new Map(this.checks.filter((c) => !c.feature).map((c) => [c.id, newAcc()]));
  }

  /**
   * 這一次的彙總量。有把握的樣本太少、涵蓋時間太短就回傳 undefined。
   * source 收集 coalesce 實際用了哪個來源。
   */
  private repFeature(name: string, minConf: number, durationMs: number, source?: Record<string, string>, depth = 0): number | undefined {
    const f = this.action.features?.[name];
    if (!f || depth > 4) return undefined;
    const sub = (n: string) => this.repFeature(n, minConf, durationMs, source, depth + 1);
    switch (f.fn) {
      case 'duration': return durationMs / 1000;
      case 'coalesce': {
        for (const n of f.of) { const v = sub(n); if (v !== undefined) { if (source) source[name] = n; return v; } }
        return undefined;
      }
      case 'ratio': { const x = sub(f.a), y = sub(f.b); return x === undefined || !y ? undefined : x / y; }
      case 'diff': { const x = sub(f.a), y = sub(f.b); return x === undefined || y === undefined ? undefined : f.abs ? Math.abs(x - y) : x - y; }
      case 'min': case 'max': case 'mean': case 'range': case 'turn': {
        const lead = 'leadMs' in f && f.leadMs ? this.win!.lead.filter((q) => q.t >= this.win!.start - f.leadMs!) : [];
        const all = lead.length ? [...lead, ...this.win!.samples] : this.win!.samples, C = CONFIG.rules;
        let n = 0, min = Infinity, max = -Infinity, sum = 0, t0 = 0, t1 = 0;
        const seq: number[] = [];
        for (const q of all) {
          const v = q.values[f.metric];
          if (v === undefined || (q.conf[f.metric] ?? 1) < minConf) continue;
          if (!n) t0 = q.t;
          t1 = q.t; n++; sum += v; min = Math.min(min, v); max = Math.max(max, v);
          if (f.fn === 'turn') seq.push(v);
        }
        if (n < C.minEvalSamples || t1 - t0 < C.minEvalMs || n < C.minEvalCoverage * all.length) return undefined;
        if (f.fn === 'turn') return axialTurn(seq);
        return f.fn === 'min' ? min : f.fn === 'max' ? max : f.fn === 'range' ? max - min : sum / n;
      }
      case 'halfRise': {
        const win = this.win!, C = CONFIG.rules, all = [...(f.leadMs ? win.lead.filter((q) => q.t >= win.start - f.leadMs!) : []), ...win.samples];
        let end = Infinity;
        if (f.until) {
          let top = -Infinity;
          for (const q of all) top = Math.max(top, q.values[f.until] ?? -Infinity);
          for (const q of all) if ((q.values[f.until] ?? -Infinity) >= top * 0.8) end = q.t;
        }
        const seen = all.filter((q) => q.t <= end), xs = seen.filter((q) => q.values[f.metric] !== undefined && (q.conf[f.metric] ?? 1) >= minConf).map((q) => ({ t: q.t, v: q.values[f.metric]! }));
        if (xs.length < C.minEvalSamples || xs[xs.length - 1].t - xs[0].t < C.minEvalMs || xs.length < C.minEvalCoverage * seen.length) return undefined;
        const h = halfRise(xs, f.minRise);
        return h === undefined ? undefined : f.size ? h.size : (h.at - win.start) / 1000;
      }
      default: return undefined;
    }
  }

  /** 身分條件：明確不符合的（不是這個動作）、以及看不清楚而無法確認的 */
  private checkIdentity(durationMs: number, features: Record<string, number | undefined> = {}): { no: string[]; unseen: string[] } {
    const no: string[] = [], unseen: string[] = [];
    for (const q of this.requirements()) {
      const v = this.repFeature(q.feature, CONFIG.rules.defaultMinConfidence, durationMs);
      if (v === undefined) { if (q.ifUnknown === 'reject') unseen.push(q.feature); continue; }
      features[q.feature] = v;
      if (!inRange(v, q.range)) no.push(q.feature);
    }
    return { no, unseen };
  }

  /** 結束一個評分區間。回傳 null = 明確不是這個動作（已送出 rejected 事件） */
  private closeWindow(t: number, reached: boolean, events: EngineEvent[]): RepOutcome | null {
    const win = this.win!;
    const durationMs = t - win.start;
    const features: Record<string, number | undefined> = {};
    const id = this.checkIdentity(durationMs, features);
    if (id.no.length) {
      const q = id.no.length === 1 ? this.requirements().find((x) => x.feature === id.no[0] && x.range[0] !== null && features[x.feature]! < x.range[0]) : undefined;
      events.push({ type: 'rejected', t, by: id.no, features, ...(q?.hint ? { hint: q.hint } : {}) });
      this.win = null; this.acc.clear();
      return null;
    }
    const evaluated = new Set<string>(), failed = new Set<string>();
    const measured: Record<string, [number, number]> = {}, sources: Record<string, string> = {};
    const viol: Violation[] = [];
    const C = CONFIG.rules;
    for (const c of this.checks) {
      if (c.feature) {
        const val = this.repFeature(c.feature, this.minConf(c), durationMs, sources);
        if (val === undefined) continue;
        features[c.feature] = val;
        measured[c.id] = [val, val];
        evaluated.add(c.id);
        if (!inRange(val, this.range(c))) { failed.add(c.id); viol.push({ check: c, value: val }); }
        continue;
      }
      const acc = this.acc.get(c.id) ?? newAcc();
      if (acc.failed) {
        evaluated.add(c.id); failed.add(c.id);
        // 即時還沒提示過的（例：還在確認是不是這個動作時發生的），結束時補講
        if (!acc.surfaced) viol.push({ check: c, value: acc.sMax });
      } else if (acc.confident >= C.minEvalSamples && acc.t1 - acc.t0 >= C.minEvalMs && acc.confident >= C.minEvalCoverage * acc.active) evaluated.add(c.id);
      if (evaluated.has(c.id) && Number.isFinite(acc.sMin)) measured[c.id] = [acc.sMin, acc.sMax];
    }
    // 沒有檢查用到、但老師報告想看的量
    for (const f of this.action.reportFields ?? []) if (!(f.feature in features)) features[f.feature] = this.repFeature(f.feature, this.opts.minConfidence, durationMs, sources);
    // 重看的時間軸要標的時刻（例：動力鏈的髖、肩、手）
    for (const k of Object.keys(this.action.eventLabels ?? {})) if (this.action.features?.[k] && !(k in features)) features[k] = this.repFeature(k, this.opts.minConfidence, durationMs, sources);
    const ev = this.evidence(durationMs);
    const reason: UnconfirmedReason | undefined = !reached ? 'small' : id.unseen.length ? 'unseen' : ev && ev.met < ev.need ? 'evidence' : undefined;
    const kind: AttemptKind = reason ? 'unconfirmed' : 'recognized';
    const score = scoreRep(this.checks, evaluated, failed);
    // 整個人都拍到了、也沒有不像這個動作的地方，只是幅度太小：看得出來是沒做完整，直接說待改善（仍然不計入次數）
    const small = reason === 'small' && !id.unseen.length && win.samples.filter((q) => q.full).length >= C.fullBodyShare * win.samples.length;
    const verdict = judge(kind, score, this.checks, small);
    if (verdict !== 'undetermined' && !small) {
      viol.sort((x, y) => SEVERITY_RANK[x.check.severity] - SEVERITY_RANK[y.check.severity]);
      for (const x of viol) events.push({ type: 'violation', check: x.check, value: x.value, t });
    }
    this.win = null;
    this.acc.clear();
    return {
      partial: kind === 'unconfirmed', kind, verdict, grade: gradeRep(verdict, score.items, kind === 'unconfirmed'), ...(reason ? { reason } : {}), ...(ev ? { evidence: ev } : {}),
      ...(Object.keys(sources).length ? { sources } : {}),
      failed: [...failed], skipped: this.checks.filter((c) => !evaluated.has(c.id)).map((c) => c.id),
      score, durationMs, features, rejectedBy: id.unseen, measured,
    };
  }

  private evidence(durationMs: number): RepOutcome['evidence'] {
    const d = this.action.identify;
    if (!d) return undefined;
    let known = 0, met = 0;
    for (const q of d.evidence) {
      const v = this.repFeature(q.feature, CONFIG.rules.defaultMinConfidence, durationMs);
      if (v === undefined) continue;
      known++;
      if (inRange(v, q.range)) met++;
    }
    return { known, met, need: d.need };
  }

  private recordRep(o: RepOutcome): void {
    this.lastRep = o;
    this.attempts.push({ kind: o.kind, verdict: o.verdict, grade: o.grade });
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
    let th = { start: 0, enter: 0, exit: 0, rest: 0 };
    if (r.type === 'cycle') {
      const up = r.direction === 'up';
      th = r.direction === 'up'
        ? { start: -r.startAbove, enter: -r.enterAbove, exit: -r.exitBelow, rest: -(r.restBelow ?? r.exitBelow) }
        : { start: r.startBelow, enter: r.enterBelow, exit: r.exitAbove, rest: r.exitAbove };
      const raw = values[r.metric];
      cv = raw === undefined ? undefined : (up ? -raw : raw);
      if (r.direction === 'up' && r.relative) { if (raw !== undefined) this.relativeStart(t, raw, r, r.relative, events); }
      else if (cv !== undefined) {
        if (this.cycle === 'idle' && cv > th.rest) this.cycle = 'armed';
        else if (this.cycle === 'armed' && cv < th.start) { this.cycle = 'inRep'; this.openWindow(t); }
      }
    } else {
      const inPhase = this.phase === r.phase;
      if (inPhase && !this.win) this.openWindow(t);
      else if (!inPhase && this.win) { this.win = null; this.acc.clear(); } // 中途離開姿勢，這不滿一秒不評
    }
    if (this.win) { this.win.samples.push({ t, values, conf, full: missing.length === 0 }); if (this.win.samples.length > MAX_REP_SAMPLES) this.win.samples.shift(); }
    else if (this.usesLead) {
      this.idleSamples.push({ t, values, conf, full: missing.length === 0 });
      while (this.idleSamples[0].t < t - MAX_LEAD_MS) this.idleSamples.shift();
    }

    // 3. 逐幀檢查（含連續幀去抖動）與彙總量累計
    const checks: CheckState[] = [];
    const violations: Violation[] = [];
    for (const c of this.checks) {
      const acc = this.win ? this.acc.get(c.id) : undefined;
      if (c.feature) {
        const last = this.lastRep?.score.items.find((x) => x.id === c.id)?.status;
        checks.push({ id: c.id, label: c.label, severity: c.severity, status: last ?? 'idle', value: this.lastRep?.features[c.feature] });
        continue;
      }
      const state: CheckState = { id: c.id, label: c.label, severity: c.severity, status: 'idle' };
      checks.push(state);
      const metric = c.metric!;
      const v = values[metric];
      state.value = v;
      if (c.phases && !c.phases.includes(this.phase)) { this.streak.delete(c.id); continue; }
      if (acc) acc.active++;
      // 看不清楚：跳過。短暫看不清楚時連續違規計數維持不變（不當作證據，也不當作反證）；
      // 看不清楚超過 violationMinMs 的 1.5 倍就歸零，避免把相隔很久的零星幾幀串成一次違規
      if (v === undefined || (conf[metric] ?? 1) < this.minConf(c)) {
        state.status = 'skipped';
        // 從最後一格看得清楚的時間算起（從第一格看不清楚的算起會少算一格，每秒只分析 10 張時差 0.1 秒）
        if (t - (this.clearAt.get(c.id) ?? -Infinity) > this.opts.violationMinMs * 1.5) { this.streak.delete(c.id); if (acc) acc.recent = []; }
        continue;
      }
      this.clearAt.set(c.id, t);
      if (acc) {
        acc.confident++;
        acc.t0 = Math.min(acc.t0, t); acc.t1 = t;
        acc.recent.push({ t, v });
        // 剛好涵蓋 violationMinMs 的最短一段
        while (acc.recent.length > 1 && t - acc.recent[1].t >= this.opts.violationMinMs) acc.recent.shift();
        if (acc.recent.length >= CONFIG.rules.minSamples && t - acc.recent[0].t >= this.opts.violationMinMs) {
          const vs = acc.recent.map((x) => x.v);
          acc.sMax = Math.max(acc.sMax, Math.min(...vs));
          acc.sMin = Math.min(acc.sMin, Math.max(...vs));
        }
      }
      if (inRange(v, this.range(c))) { this.streak.delete(c.id); state.status = 'pass'; continue; }
      const st = this.streak.get(c.id) ?? { t0: t, n: 0 };
      st.n++;
      this.streak.set(c.id, st);
      if (st.n >= CONFIG.rules.minSamples && t - st.t0 >= this.opts.violationMinMs) {
        state.status = 'fail';
        if (acc) acc.failed = true;
        // 還沒確認是這個動作之前不糾正（走路、彎腰時膝蓋也會彎）；確認後才即時提示
        if (r.type === 'hold' || this.confirmedSoFar(t)) { violations.push({ check: c, value: v }); if (acc) acc.surfaced = true; }
      } else state.status = 'pass';
    }

    // 4. 計次（後半）：判斷這一幀是否完成一次
    if (r.type === 'cycle') {
      if (cv !== undefined) {
        if (this.cycle === 'inRep' && cv < (r.direction === 'up' && r.relative ? Math.min(th.enter, -(this.low + r.relative.rise)) : th.enter)) {
          this.cycle = 'reachedLow';
          if (r.direction === 'up' && r.relative) this.toPhase(r.relative.phases[2], t, events);
        }
        else if (r.direction === 'up' && r.relative ? this.relativeEnd(-cv, r, r.relative) : (this.cycle === 'inRep' && cv > th.exit) || (this.cycle === 'reachedLow' && cv > th.rest)) {
          const o = this.closeWindow(t, this.cycle === 'reachedLow', events);
          if (o) {
            if (!o.partial) { this.repCount++; events.push({ type: 'rep', count: this.repCount, t, ...o }); }
            else events.push({ type: 'partial', t, ...o });
            this.recordRep(o);
          }
          this.cycle = 'armed';
          if (r.direction === 'up' && r.relative) { this.recent = []; this.toPhase(r.relative.phases[0], t, events); }
        }
      }
    } else {
      // 姿勢不標準（例：塌腰）仍然在做這個動作，秒數照算，每一秒另外判定做得好不好
      if (this.phase === r.phase && missing.length === 0) {
        this.holdMs += dt;
        const sec = Math.floor(this.holdMs / 1000);
        if (sec > this.lastHoldSecond) {
          this.lastHoldSecond = sec;
          this.repCount = sec;
          const o = this.closeWindow(t, true, events);
          if (o) { events.push({ type: 'rep', count: sec, t, ...o }); this.recordRep(o); }
          this.openWindow(t);
        }
      }
    }

    violations.sort((x, y) => SEVERITY_RANK[x.check.severity] - SEVERITY_RANK[y.check.severity]);
    const label = a.phases.find((p) => p.id === this.phase)!.label;
    return {
      phase: this.phase, phaseLabel: label, repCount: this.repCount, holdSeconds: this.holdMs / 1000,
      metrics: values, violations, checks, missing, events, lastRep: this.lastRep, set: this.setScore, counts: countAttempts(this.attempts), grades: gradeCounts(this.attempts),
    };
  }

  private toPhase(id: string, t: number, events: EngineEvent[]): void {
    if (this.phase === id) return;
    events.push({ type: 'phase', from: this.phase, to: id, t });
    this.phase = id;
  }

  /** 看相對變化的往上型動作：什麼時候準備好、什麼時候開始一下 */
  private relativeStart(t: number, v: number, r: UpCycle, rel: RelativeCycle, events: EngineEvent[]): void {
    // 最低點只看最近一小段：手先舉到準備位置、停住，再往上送，幅度要從停住的地方算
    if (this.cycle !== 'reachedLow') {
      this.recent.push({ t, v });
      while (this.recent[0].t < t - LOW_LOOKBACK_MS) this.recent.shift();
      this.low = Math.min(...this.recent.map((x) => x.v));
    }
    if (this.cycle === 'idle') {
      this.top = Math.max(this.top, v);
      // 已經放得夠低，或從看到的最高點放下來了：從這裡開始找最低點
      if (v < r.startAbove || v <= this.top - rel.fall) this.cycle = 'armed';
    } else if (this.cycle === 'armed') {
      if (v > r.startAbove && v > this.low + rel.rise / 2) { this.cycle = 'inRep'; this.top = v; this.openWindow(t); this.toPhase(rel.phases[1], t, events); }
    } else {
      this.top = Math.max(this.top, v);
      // 抬一點點就停住、或又放回去：只是晃一下或在準備，不算半次
      if (this.cycle === 'inRep' && v <= this.low + rel.rise / 4 && v >= r.exitBelow) { this.cycle = 'armed'; this.win = null; this.acc.clear(); this.toPhase(rel.phases[0], t, events); }
    }
  }

  /** 看相對變化的往上型動作：這一下結束了沒 */
  private relativeEnd(v: number, r: UpCycle, rel: RelativeCycle): boolean {
    if (this.cycle !== 'inRep' && this.cycle !== 'reachedLow') return false;
    // 抬得越高，要放下越多才算做完：手舉在上面晃動不會被切成好幾下
    return v < r.exitBelow || (this.cycle === 'reachedLow' && v <= this.top - Math.max(rel.fall, (this.top - Math.max(this.low, rel.floor ?? -Infinity)) / 2));
  }

  /** 進行中的這一次：已經過了有效幅度，而且到目前為止沒有「不是這個動作」的跡象 */
  private confirmedSoFar(t: number): boolean {
    if (this.cycle !== 'reachedLow' || !this.win) return false;
    // 「至少多久」這種條件還沒做完當然不成立，進行中不看
    return this.checkIdentity(t - this.win.start).no.every((f) => this.action.features?.[f]?.fn === 'duration');
  }
}
