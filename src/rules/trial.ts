// 負責：trial 模式規則引擎（單次技術動作：起跳扣球、攻擊步伐、上籃、起跑…）。
// 每幀把 metric 存進緩衝區並跑事件偵測；觸發的開始事件出現就切出一次評量，
// 結束事件之後再收 endPlusMs，接著結算：解析事件時間 → 算 features → 檢查 → 分數。
// 不需要按任何按鈕。輸出格式與 rep 模式相同（FrameResult），coach 與畫面不用分兩套。
// 不負責：畫面、語音、關鍵點偵測。輸入只有數字，可以用假資料做單元測試。
//
// 「沒把握就不要講」：feature 的資料點可信度不夠或數量不足時是 undefined，對應的檢查跳過、不計分。

import { CONFIG } from '../config';
import { axialTurn } from '../kinematics';
import { log } from '../log';
import { effectiveRange, inRange, type EngineEvent, type EngineOptions, type FrameResult, type Range, type RepOutcome, type Sample } from './engine';
import { gradeCounts, gradeRep, type Grade } from './grade';
import { countAttempts, judge, type AttemptKind, type Verdict } from './verdict';
import { CrossDetector, FeetState, PlantState } from './events';
import { parseEventRef, SEVERITY_RANK, type ActionDef, type CheckDef, type EventDef, type FeatureDef, type TriggerDef } from './schema';
import { scoreRep, summarizeSet, type RepScore, type SetScore } from './score';

/** 一次評量的事件時間（給 console 與老師報告看，學生畫面不顯示） */
export interface TrialTrace { start: number; end: number; events: Record<string, number | undefined> }

export class TrialEngine {
  readonly action: ActionDef;
  private trig: TriggerDef;
  private opts: Required<EngineOptions>;
  private checks: CheckDef[] = [];
  private buf: Sample[] = [];
  private feet = new Map<string, FeetState>();
  private plants = new Map<string, PlantState>();
  private cross = new Map<string, CrossDetector>();
  private state: 'waiting' | 'inTrial' | 'closing' = 'waiting';
  private startT = 0;
  private endT = 0;
  private cooldownUntil = -Infinity;
  private reviewUntil = -Infinity;
  /** 已經處理過的最後一個開始事件時間 */
  private lastStartSeen = -Infinity;
  /** 這次還沒結束，開始事件又發生了：這次結束在這裡，下一次從這裡開始（trigger.restartMs） */
  private nextStart: number | null = null;
  private trials = 0;
  private attempts: { kind: AttemptKind; verdict: Verdict; grade: Grade | null }[] = [];
  private scores: RepScore[] = [];
  private setScore: SetScore = summarizeSet([]);
  private lastRep: RepOutcome | null = null;
  /** 最近一次評量的事件時間 */
  lastTrace: TrialTrace | null = null;
  /** 每個類別過去幾次的 features（vsClass 用：例如切球跟自己的殺球比）；換學生時 reset 清掉 */
  private classHistory = new Map<string, Record<string, number | undefined>[]>();
  /** 這次評量的類別（結算時先決定，onlyFor 與 vsClass 會用到） */
  private currentClass: string | undefined;
  /** 系統事件（app 通知）與計時事件的發生時間 */
  private sys = new Map<string, number[]>();
  /** 計時事件已經排過的 after 時間 */
  private timerSeen = new Map<string, number>();

  constructor(action: ActionDef, opts: EngineOptions) {
    if (action.mode !== 'trial' || !action.trigger) throw new Error(`${action.id} 不是 trial 動作`);
    this.action = action;
    this.trig = action.trigger;
    this.opts = {
      violationMinMs: CONFIG.rules.violationMinMs, minConfidence: CONFIG.rules.defaultMinConfidence, hand: 'right', ...opts,
      overrides: opts.overrides ?? {}, disabled: opts.disabled ?? [],
    };
    this.syncChecks();
    for (const [name, e] of Object.entries(action.events ?? {})) {
      if (e.detector === 'leaveGround' || e.detector === 'touchGround' || e.detector === 'footStrike') {
        const key = e.metrics.join('|');
        const when = e.detector === 'leaveGround' ? e.when ?? [] : [];
        const prev = this.feet.get(key);
        if (!prev || when.length) this.feet.set(key, new FeetState(e.metrics, when));
      } else if (e.detector === 'footPlant') this.plants.set(name, new PlantState(e.feet, e.minStep));
      else if (e.detector === 'crossAbove' || e.detector === 'crossBelow') this.cross.set(name, new CrossDetector(e));
    }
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

  reset(): void {
    this.interrupt();
    this.trials = 0; this.scores = []; this.setScore = summarizeSet([]); this.lastRep = null; this.lastTrace = null; this.attempts = [];
  }

  /** 換下一位學生：連「之前的殺球」這類比較基準也清掉 */
  newStudent(): void { this.reset(); this.classHistory.clear(); }

  /** 人離開畫面：放棄進行中的那一次，保留成績 */
  interrupt(): void {
    this.buf = []; this.state = 'waiting'; this.cooldownUntil = -Infinity; this.reviewUntil = -Infinity;
    this.feet.forEach((f) => f.reset()); this.plants.forEach((f) => f.reset()); this.cross.forEach((c) => c.reset());
    this.lastStartSeen = -Infinity;
    this.nextStart = null;
    this.sys.clear();
    this.timerSeen.clear();
  }

  // ───────────── 事件時間 ─────────────

  /** app 通知系統事件（例：起跑訊號）。t 用與 update 相同的時間基準 */
  notify(name: string, t: number): void {
    const list = this.sys.get(name) ?? [];
    list.push(t);
    this.sys.set(name, list);
    // 計時事件：after 是這個系統事件的，排好時間
    for (const [n, e] of Object.entries(this.action.events ?? {})) {
      if (e.detector === 'timer' && e.after === name) { const l = this.sys.get(n) ?? []; l.push(t + e.ms); this.sys.set(n, l); }
    }
  }

  /** 某個線上事件的所有發生時間 */
  private occurrences(name: string): number[] {
    const e = this.action.events?.[name];
    if (!e) return [];
    if (e.detector === 'system') return this.sys.get(name) ?? [];
    if (e.detector === 'timer') return (this.sys.get(name) ?? []).filter((x) => x <= this.nowT);
    if (e.detector === 'rise') return [];
    if (e.detector === 'crossAbove' || e.detector === 'crossBelow') return this.cross.get(name)!.times;
    if (e.detector === 'peak' || e.detector === 'trough') return [];
    if (e.detector === 'footPlant') return this.plants.get(name)!.strikes(this.startT);
    const f = this.feet.get((e as Extract<EventDef, { metrics: [string, string] }>).metrics.join('|'))!;
    return e.detector === 'leaveGround' ? f.takeoffs : e.detector === 'touchGround' ? f.landings : f.strikes;
  }

  /**
   * 這次評量裡某個事件的時間：trigger 的 start / end 用這次的時間；
   * 其他事件取「最接近開始時間」的那一次（例：最接近起跳的那次雙臂上擺）；peak / trough 從緩衝區算。
   */
  private eventTime(name: string, depth = 0): number | undefined {
    if (name === this.trig.start) return this.startT;
    if (name === this.trig.end) return this.endT;
    const e = this.action.events?.[name];
    if (!e || depth > 4) return undefined;
    if (e.detector === 'rise') {
      const a = this.ref(e.after, depth + 1);
      if (a === undefined) return undefined;
      const base = this.valueAt(e.metric, a, this.opts.minConfidence);
      if (base === undefined) return undefined;
      const lim = a + (e.within ?? 3000);
      const ss = this.samples(a, lim, e.metric);
      const sign = e.delta >= 0 ? 1 : -1, d = Math.abs(e.delta);
      // 連續兩幀超過門檻才算，避免單幀雜訊
      for (let i = 1; i < ss.length; i++) {
        const dv = (x: Sample) => sign * (x.values[e.metric]! - base);
        if (dv(ss[i]) > d && dv(ss[i - 1]) > d) {
          let k = i - 1;
          while (k > 0 && dv(ss[k - 1]) > d / 3) k--;
          // 用剛開始上升的兩幀畫直線，往回推到基準線：比「第一幀超過」早、可到幀以內的精度
          const a1 = ss[k], a2 = ss[Math.min(k + 1, ss.length - 1)];
          const slope = (dv(a2) - dv(a1)) / Math.max(1, a2.t - a1.t);
          if (slope > 0) {
            const t0 = a1.t - dv(a1) / slope;
            const lo = k > 0 ? ss[k - 1].t : a;
            return Math.min(a1.t, Math.max(lo, t0));
          }
          return a1.t;
        }
      }
      return undefined;
    }
    if (e.detector === 'peak' || e.detector === 'trough') {
      const a = this.ref(e.within[0], depth + 1), b = this.ref(e.within[1], depth + 1);
      if (a === undefined || b === undefined) return undefined;
      let best: Sample | undefined;
      const ss = this.samples(a, b, e.metric);
      for (const s of ss) {
        const v = s.values[e.metric]!;
        if (!best || (e.detector === 'peak' ? v > best.values[e.metric]! : v < best.values[e.metric]!)) best = s;
      }
      // 最高（最低）點必須前後都有資料；落在最後一筆（例：球還在往上就飛出畫面）代表沒看到真正的頂點，不給值
      if (best && e.peakStrict) {
        if (best === ss[ss.length - 1] || best === ss[0]) return undefined;
        // 頂點的前一幀和後一幀都要有值：中間斷掉（球飛出畫面又回來）代表真正的頂點沒拍到
        const i = this.buf.indexOf(best);
        if (this.buf[i - 1]?.values[e.metric] === undefined || this.buf[i + 1]?.values[e.metric] === undefined) return undefined;
      }
      return best?.t;
    }
    const lo = this.startT - this.trig.preRollMs, hi = this.endT + (this.trig.endPlusMs ?? 0);
    const cand = this.occurrences(name).filter((x) => x >= lo && x <= hi);
    if (!cand.length) return undefined;
    return cand.reduce((p, x) => (Math.abs(x - this.startT) < Math.abs(p - this.startT) ? x : p));
  }

  private ref(r: string, depth = 0): number | undefined {
    const p = parseEventRef(r);
    if (!p) return undefined;
    const t = this.eventTime(p.name, depth);
    return t === undefined ? undefined : t + p.offsetMs;
  }

  /** 時間範圍內、metric 有值且夠有把握的樣本 */
  private samples(a: number, b: number, metric: string, minConf = this.opts.minConfidence): Sample[] {
    return this.buf.filter((s) => s.t >= a && s.t <= b && s.values[metric] !== undefined && (s.conf[metric] ?? 1) >= minConf);
  }

  private valueAt(metric: string, t: number, minConf: number): number | undefined {
    let best: Sample | undefined;
    for (const s of this.buf) {
      if (s.values[metric] === undefined || (s.conf[metric] ?? 1) < minConf) continue;
      if (!best || Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
    }
    return best && Math.abs(best.t - t) <= CONFIG.trial.valueAtToleranceMs ? best.values[metric] : undefined;
  }

  // ───────────── 彙總量 ─────────────

  private featureCache = new Map<string, number | undefined>();
  /** coalesce 實際用了哪個來源 */
  private usedSource = new Map<FeatureDef, string>();

  /** 算一個 feature；資料不夠或沒把握時回傳 undefined */
  feature(name: string, minConf = this.opts.minConfidence, depth = 0): number | undefined {
    const key = `${name}@${minConf}`;
    if (this.featureCache.has(key)) return this.featureCache.get(key);
    const f = this.action.features?.[name];
    const v = f && depth < 5 ? this.computeFeature(f, minConf, depth) : undefined;
    const out = v !== undefined && Number.isFinite(v) ? v : undefined;
    this.featureCache.set(key, out);
    return out;
  }

  private computeFeature(f: FeatureDef, minConf: number, depth: number): number | undefined {
    const C = CONFIG.rules;
    switch (f.fn) {
      case 'min': case 'max': case 'mean': {
        if (f.window === 'rep') return undefined;
        const a = this.ref(f.window[0]), b = this.ref(f.window[1]);
        if (a === undefined || b === undefined) return undefined;
        const all = this.buf.filter((s) => s.t >= a && s.t <= b).length;
        const vs = this.samples(a, b, f.metric, minConf).map((s) => s.values[f.metric]!);
        if (vs.length < Math.min(C.minEvalSamples, all) || vs.length < C.minEvalCoverage * all || !vs.length) return undefined;
        return f.fn === 'min' ? Math.min(...vs) : f.fn === 'max' ? Math.max(...vs) : vs.reduce((x, y) => x + y, 0) / vs.length;
      }
      case 'duration': {
        if (f.window === 'rep') return undefined;
        const a = this.ref(f.window[0]), b = this.ref(f.window[1]);
        return a === undefined || b === undefined ? undefined : (b - a) / 1000;
      }
      case 'valueAt': { const t = this.ref(f.at); return t === undefined ? undefined : this.valueAt(f.metric, t, minConf); }
      case 'still': {
        const a = this.ref(f.window[0]), b = this.ref(f.window[1]);
        if (a === undefined || b === undefined) return undefined;
        const ok = (s: Sample) => (f.when ?? []).every((q) => { const v = s.values[q.metric]; return v !== undefined && (q.range[0] === null || v >= q.range[0]) && (q.range[1] === null || v <= q.range[1]); });
        const ss = this.samples(a, b, f.metric, minConf).filter(ok);
        // 從最後面往前找：第一段夠長、又不動的
        for (let j = ss.length - 1; j > 0; j--) {
          let lo = ss[j].values[f.metric]!, hi = lo;
          for (let i = j - 1; i >= 0; i--) {
            const v = ss[i].values[f.metric]!;
            lo = Math.min(lo, v); hi = Math.max(hi, v);
            if (hi - lo > f.within || ss[i + 1].t - ss[i].t > CONFIG.rules.maxRateGapMs) break;
            if (ss[j].t - ss[i].t < f.holdMs) continue;
            const vs = ss.slice(i, j + 1).map((s) => s.values[f.metric]!).sort((x, y) => x - y);
            return vs[Math.floor(vs.length / 2)];
          }
        }
        return undefined;
      }
      case 'rise': {
        const a = this.ref(f.window[0]), b = this.ref(f.window[1]);
        if (a === undefined || b === undefined) return undefined;
        const base = this.valueAt(f.metric, a, minConf);
        const vs = this.samples(a, b, f.metric, minConf).map((s) => s.values[f.metric]!);
        return base === undefined || !vs.length ? undefined : Math.max(...vs) - base;
      }
      case 'timeBetween': {
        const a = this.ref(f.from), b = this.ref(f.to);
        return a === undefined || b === undefined ? undefined : (b - a) / 1000;
      }
      case 'count': {
        const a = this.ref(f.window[0]), b = this.ref(f.window[1]);
        if (a === undefined || b === undefined) return undefined;
        return this.occurrences(f.event).filter((x) => x >= a && x <= b).length;
      }
      case 'interval': case 'deltaAt': {
        const before = this.ref(f.before);
        if (before === undefined) return undefined;
        const ts = this.occurrences(f.event).filter((x) => x >= this.startT - this.trig.preRollMs && x <= before + CONFIG.trial.beforeSlackMs).sort((x, y) => x - y);
        const k = ts.length + f.index; // index -1 → 最後一次
        if (k < 1) return undefined;
        if (f.fn === 'interval') return (ts[k] - ts[k - 1]) / 1000;
        const v1 = this.valueAt(f.metric, ts[k], minConf), v0 = this.valueAt(f.metric, ts[k - 1], minConf);
        if (v1 === undefined || v0 === undefined) return undefined;
        return f.abs ? Math.abs(v1 - v0) : v1 - v0;
      }
      case 'ratio': {
        const a = this.feature(f.a, minConf, depth + 1), b = this.feature(f.b, minConf, depth + 1);
        return a === undefined || b === undefined || b === 0 ? undefined : a / b;
      }
      case 'coalesce': {
        for (const n of f.of) { const v = this.feature(n, minConf, depth + 1); if (v !== undefined) { this.usedSource.set(f, n); return v; } }
        return undefined;
      }
      case 'diff': {
        const a = this.feature(f.a, minConf, depth + 1), b = this.feature(f.b, minConf, depth + 1);
        if (a === undefined || b === undefined) return undefined;
        return f.abs ? Math.abs(a - b) : a - b;
      }
      case 'range': case 'turn': {
        if (f.window === 'rep') return undefined;
        const a = this.ref(f.window[0]), b = this.ref(f.window[1]);
        if (a === undefined || b === undefined) return undefined;
        const vs = this.samples(a, b, f.metric, minConf).map((x) => x.values[f.metric]!);
        if (vs.length < CONFIG.rules.minEvalSamples) return undefined;
        return f.fn === 'turn' ? axialTurn(vs) : Math.max(...vs) - Math.min(...vs);
      }
      case 'sameSide': {
        const e = this.action.events?.[f.event];
        const t = this.eventTime(f.event);
        if (!e || e.detector !== 'leaveGround' || t === undefined) return undefined;
        const foot = this.feet.get(e.metrics.join('|'))?.footAt(t) ?? -1;
        if (foot < 0) return undefined; // 分不出起跳腳：不判斷
        const domIdx = this.opts.hand === 'left' ? 0 : 1; // metrics 依 [左, 右] 的順序寫
        return foot === domIdx ? 1 : 0;
      }
      case 'vsClass': {
        const hist = (this.classHistory.get(f.class) ?? []).map((h) => h[f.feature]).filter((x): x is number => x !== undefined);
        const v = this.feature(f.feature, minConf, depth + 1);
        if (!hist.length || v === undefined) return undefined;
        return v - hist.reduce((a, b) => a + b, 0) / hist.length;
      }
    }
  }

  private range(c: CheckDef): Range {
    return effectiveRange(c, this.opts.tolerance, this.opts.overrides[c.id], this.action.tolerance);
  }

  /**
   * 分類：依序找第一個條件全部成立的類別。信心度 = 0.5 + 0.5 × min(1, 最小邊際 / 0.3)，
   * 邊際 = 離門檻多遠（以門檻大小正規化）。只寫進 console 與老師報告。
   */
  private classify(): { cls: string; conf: number } | undefined {
    const cd = this.action.classify;
    if (!cd) return undefined;
    const margin = (v: number, r: Range) => {
      const ds = [r[0], r[1]].filter((b): b is number => b !== null).map((b) => Math.abs(v - b) / Math.max(Math.abs(b), 1e-6));
      return ds.length ? Math.min(...ds) : 1;
    };
    let bestFail = 0;
    for (const rule of cd.rules) {
      const vals = rule.when.map((q) => ({ v: this.feature(q.feature), r: q.range as Range }));
      if (vals.some((x) => x.v === undefined)) continue;
      const ok = vals.every((x) => inRange(x.v!, x.r));
      const m = Math.min(...vals.map((x) => margin(x.v!, x.r)));
      if (ok) return { cls: rule.class, conf: 0.5 + 0.5 * Math.min(1, m / 0.3) };
      bestFail = Math.max(bestFail, Math.min(...vals.filter((x) => !inRange(x.v!, x.r)).map((x) => margin(x.v!, x.r))));
    }
    return { cls: cd.default, conf: 0.5 + 0.5 * Math.min(1, bestFail / 0.3) };
  }

  /** 結算一次評量 */
  private finalize(t: number, events: EngineEvent[]): void {
    this.featureCache.clear();
    const cls = this.classify();
    this.currentClass = cls?.cls;
    const evaluated = new Set<string>(), failed = new Set<string>();
    const features: Record<string, number | undefined> = {};
    const viol: { check: CheckDef; value: number }[] = [];
    // 只檢查適用這個類別的項目（例：殺球才看甩臂速度）
    const active = this.checks.filter((c) => !c.onlyFor || (cls && c.onlyFor.includes(cls.cls)));
    for (const c of active) {
      const v = this.feature(c.feature!, c.minConfidence ?? this.opts.minConfidence);
      features[c.feature!] = v;
      if (v === undefined) continue;
      evaluated.add(c.id);
      if (!inRange(v, this.range(c))) { failed.add(c.id); viol.push({ check: c, value: v }); }
    }
    // 沒有檢查用到、但老師報告想看的量（例：起跳高度）也一併算出來
    for (const name of Object.keys(this.action.features ?? {})) if (!(name in features)) features[name] = this.feature(name);

    const trace: TrialTrace = { start: this.startT, end: this.endT, events: {} };
    for (const name of Object.keys(this.action.events ?? {})) trace.events[name] = this.eventTime(name);
    this.lastTrace = trace;

    const score = scoreRep(active, evaluated, failed);
    const ev = this.evidence();
    // 特徵看得到、只差一個就夠：說得出少了什麼 → 待改善，不計入次數（可能只是揮揮手）。看不到、或差很多：無法判定
    const lacking = ev && ev.met < ev.need && ev.known >= ev.need && ev.met >= Math.max(1, ev.need - 1) ? ev.lacking.slice(0, 2) : [];
    const kind: AttemptKind = ev && ev.met < ev.need ? 'unconfirmed' : 'recognized';
    const verdict = judge(kind, score, active, lacking.length > 0);
    const sources = Object.fromEntries(Object.entries(this.action.features ?? {}).filter(([, f]) => f.fn === 'coalesce' && this.usedSource.has(f)).map(([n, f]) => [n, this.usedSource.get(f)!]));
    if (kind === 'recognized') this.trials++;
    const o: RepOutcome = {
      partial: kind === 'unconfirmed', kind, verdict, grade: gradeRep(verdict, score.items, kind === 'unconfirmed'), ...(kind === 'unconfirmed' ? { reason: 'evidence' as const } : {}),
      ...(ev ? { evidence: { known: ev.known, met: ev.met, need: ev.need } } : {}), ...(lacking.length ? { lacking } : {}),
      ...(Object.keys(sources).length ? { sources } : {}), failed: [...failed], skipped: active.filter((c) => !evaluated.has(c.id)).map((c) => c.id),
      score, durationMs: this.endT - this.startT, features, rejectedBy: [],
      measured: Object.fromEntries(active.filter((c) => evaluated.has(c.id)).map((c) => [c.id, [features[c.feature!]!, features[c.feature!]!]])),
      ...(cls ? { class: cls.cls, classConf: +cls.conf.toFixed(2) } : {}),
    };
    if (cls) {
      const h = this.classHistory.get(cls.cls) ?? [];
      h.push(features);
      this.classHistory.set(cls.cls, h.slice(-10));
    }
    // 違規事件依嚴重度排序：coach 只講第一個
    viol.sort((x, y) => SEVERITY_RANK[x.check.severity] - SEVERITY_RANK[y.check.severity]);
    // 無法判定時不糾正動作，只記在 failed 給老師看
    if (verdict !== 'undetermined' && !lacking.length) for (const x of viol) events.push({ type: 'violation', check: x.check, value: x.value, t });
    this.lastRep = o;
    this.attempts.push({ kind, verdict, grade: o.grade });
    if (kind === 'unconfirmed') { events.push({ type: 'partial', t, ...o }); return; }
    events.push({ type: 'rep', count: this.trials, t, ...o });
    this.scores.push(score);
    this.setScore = summarizeSet(this.scores);
  }

  private evidence(): { known: number; met: number; need: number; lacking: string[] } | undefined {
    const d = this.action.identify;
    if (!d) return undefined;
    let known = 0, met = 0;
    const lacking: string[] = [];
    for (const q of d.evidence) {
      const v = this.feature(q.feature);
      if (v === undefined) continue;
      known++;
      if (inRange(v, q.range)) met++; else lacking.push(q.label);
    }
    return { known, met, need: d.need, lacking };
  }

  /** 被 trigger.accept 丟掉的次數（開發驗證與測試用） */
  rejected: { t: number; by: { feature: string; value: number }[] }[] = [];

  /** trigger.accept 不符合的項目；算不出來的不擋 */
  private rejectedBy(): { feature: string; value: number }[] {
    this.featureCache.clear();
    const out: { feature: string; value: number }[] = [];
    for (const q of this.trig.accept ?? []) {
      const v = this.feature(q.feature);
      if (v !== undefined && !inRange(v, q.range)) out.push({ feature: q.feature, value: +v.toFixed(3) });
    }
    return out;
  }

  private startOk(t: number): boolean {
    for (const q of this.trig.requires ?? []) {
      const v = this.valueAt(q.metric, t, this.opts.minConfidence);
      if (v !== undefined && !inRange(v, q.range)) return false; // 沒把握時不擋
    }
    return true;
  }

  /** 目前時間（計時事件用） */
  private nowT = 0;

  update(t: number, values: Record<string, number | undefined>, missing: string[] = [], conf: Record<string, number> = {}): FrameResult {
    const events: EngineEvent[] = [];
    this.nowT = t;
    this.buf.push({ t, values, conf });
    const keep = this.trig.preRollMs + (this.trig.maxMs ?? CONFIG.trial.defaultMaxMs) + (this.trig.endPlusMs ?? 0) + 1000;
    while (this.buf.length && t - this.buf[0].t > keep) this.buf.shift();
    this.feet.forEach((f) => { f.update(t, values); f.prune(t - keep); });
    this.plants.forEach((f) => { f.update(t, values); f.prune(t - keep); });
    this.cross.forEach((c) => { c.update(t, values); c.prune(t - keep); });
    // 計時事件：after 是線上事件（例：球往上穿過頭頂之後 1.5 秒）時，在這裡排時間
    for (const [n, e] of Object.entries(this.action.events ?? {})) {
      if (e.detector !== 'timer' || this.action.events?.[e.after]?.detector === 'system') continue;
      const done = this.timerSeen.get(n) ?? -Infinity;
      for (const x of this.occurrences(e.after).filter((y) => y > done)) {
        const l = this.sys.get(n) ?? []; l.push(x + e.ms); this.sys.set(n, l); this.timerSeen.set(n, x);
      }
    }

    // 開始事件
    for (const ts of this.occurrences(this.trig.start).filter((x) => x > this.lastStartSeen)) {
      this.lastStartSeen = ts;
      if (this.state === 'waiting' && ts >= this.cooldownUntil && this.startOk(ts)) { this.state = 'inTrial'; this.startT = ts; }
      else if (this.state === 'inTrial' && this.nextStart === null && ts - this.startT >= (this.trig.restartMs ?? Infinity) && this.startOk(ts)) this.nextStart = ts;
    }

    if (this.state === 'inTrial') {
      const ends = [this.trig.end, ...(this.trig.orEnd ? [this.trig.orEnd] : [])].flatMap((n) => {
        // 從開始事件起算的計時：只看這一次的（連續做的時候，上一次的計時會落在這一次裡面）
        const e = this.action.events?.[n], from = e?.detector === 'timer' && e.after === this.trig.start ? this.startT + e.ms : this.startT;
        return this.occurrences(n).filter((x) => x >= from);
      });
      if (this.nextStart !== null) ends.push(this.nextStart);
      if (ends.length) { this.endT = Math.min(...ends); this.state = 'closing'; }
      else if (t - this.startT > (this.trig.maxMs ?? CONFIG.trial.defaultMaxMs)) {
        this.state = 'waiting'; this.cooldownUntil = t; // 等不到結束：這次不算，也不說話
      }
    }
    if (this.state === 'closing' && t >= this.endT + (this.trig.endPlusMs ?? 0)) {
      const notIt = this.rejectedBy();
      this.state = 'waiting';
      this.cooldownUntil = this.endT + this.trig.cooldownMs;
      if (notIt.length) {
        // 不像這個動作（例：波比跳趴下時手往下放）：不算、不講話，只記在 console
        this.featureCache.clear();
        this.rejected.push({ t: this.startT, by: notIt });
        if (this.rejected.length > 50) this.rejected.shift();
        events.push({ type: 'rejected', t, by: notIt.map((x) => x.feature), features: Object.fromEntries(notIt.map((x) => [x.feature, x.value])) });
        log.info('切出的動作不符合 trigger.accept，這次不算', { action: this.action.id, start: Math.round(this.startT), by: notIt });
      } else {
        this.finalize(t, events);
        this.reviewUntil = t + CONFIG.trial.reviewMs;
      }
      if (this.nextStart !== null && this.nextStart >= this.cooldownUntil) { this.state = 'inTrial'; this.startT = this.nextStart; }
      this.nextStart = null;
    }

    const phase = this.state === 'waiting' ? (t < this.reviewUntil ? 'review' : 'waiting') : 'inTrial';
    const label = this.action.phases.find((p) => p.id === phase)?.label ?? phase;
    const checks = this.action.checks.filter((c) => this.checks.includes(c)).map((c) => {
      const st = this.lastRep?.score.items.find((x) => x.id === c.id)?.status;
      return { id: c.id, label: c.label, severity: c.severity, status: st ?? 'idle' as const, value: this.lastRep?.features[c.feature!] };
    });
    return {
      phase, phaseLabel: label, repCount: this.trials, holdSeconds: 0, metrics: values, violations: [], checks, missing, events,
      lastRep: this.lastRep, set: this.setScore, counts: countAttempts(this.attempts), grades: gradeCounts(this.attempts),
    };
  }
}

/** 給 app：依動作模式建立對應的引擎 */
export type AnyEngine = { readonly action: ActionDef; update: TrialEngine['update']; reset(): void; interrupt(): void; setOptions(o: Partial<EngineOptions>): void };

export type { EventDef };
