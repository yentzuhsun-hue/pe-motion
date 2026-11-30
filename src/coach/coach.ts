// 負責：把規則引擎的 violations 與事件，轉成「一句話 + 語音 + 要變色的部位」，含節流、優先序與正向回饋。
// 不負責：判斷對錯（rules/）與繪圖（ui/）。引擎沒把握而跳過的檢查不會出現在 violations 裡，這裡也就不會講。
//
// 教學原則：
// - 同一時間只講一件事（取 severity 最高者）；同一句至少隔 2 秒才重複。
// - 安全類一律即時講；形式類可選「做完一組再講」。
// - 完成與進步要有正向回饋：乾淨的一下報數、上一下的問題這一下改正了就稱讚、這組比上一組分數高就說進步。
// - 用具體動作語言，不評論身體；學生看得到的字不提信心度、推估、偵測。

import { CONFIG } from '../config';
import type { EngineEvent, FrameResult } from '../rules/engine';
import { SEVERITY_RANK, type CheckDef, type Severity } from '../rules/schema';

export type Tone = Severity | 'good' | 'info';

export interface CoachOutput {
  text: string;
  tone: Tone;
  /** 要變色的骨架部位（關鍵點名稱，可含 mid_/best_） */
  highlight: string[];
}

export interface CoachOptions {
  voice: boolean;
  /** live = 形式類即時講；setEnd = 形式類做完一組再講 */
  formTiming: 'live' | 'setEnd';
}

/** 語音輸出。正式版是 Web Speech（Speaker），測試時換成假的 */
export interface Voice { say(text: string, urgent?: boolean): void }

export const GENERIC_PRAISE = '修正了，很好！';

export class Speaker implements Voice {
  enabled = true;
  private voice: SpeechSynthesisVoice | null = null;
  constructor() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) { this.enabled = false; return; }
    const pick = () => {
      const vs = speechSynthesis.getVoices();
      this.voice = vs.find((v) => v.lang === CONFIG.coach.speechLang) ?? vs.find((v) => v.lang.startsWith('zh')) ?? null;
    };
    pick();
    speechSynthesis.addEventListener?.('voiceschanged', pick);
  }
  say(text: string, urgent = false): void {
    if (!this.enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (urgent) speechSynthesis.cancel();
    else if (speechSynthesis.pending) return; // 不排隊，避免連珠炮
    const u = new SpeechSynthesisUtterance(text);
    u.lang = CONFIG.coach.speechLang;
    u.rate = CONFIG.coach.speechRate;
    if (this.voice) u.voice = this.voice;
    speechSynthesis.speak(u);
  }
}

type RepEvent = Extract<EngineEvent, { type: 'rep' | 'partial' }>;

export class Coach {
  private lastSaid = new Map<string, number>();
  private lastCueAt = -Infinity;
  private current: CoachOutput = { text: '', tone: 'info', highlight: [] };
  private currentUntil = 0;
  private setTally = new Map<string, { check: CheckDef; n: number }>();
  /** 上一下沒通過的檢查（用來判斷「這一下改正了」） */
  private prevFailed = new Set<string>();
  /** 上一組的平均分數（用來說「進步了」）；換下一位學生時清掉 */
  private prevSetScore: number | null = null;

  constructor(public opts: CoachOptions, private speaker: Voice, private unit = '下',
    /** trial 動作每次評量後要報的量（例：反應 0.18 秒） */
    private announce?: { feature: string; label: string; unit: string; digits?: number }) {}

  setUnit(u: string): void { this.unit = u; }

  private isLive(c: CheckDef): boolean { return c.severity === 'safety' || this.opts.formTiming === 'live'; }

  private tally(c: CheckDef): void {
    const e = this.setTally.get(c.id);
    if (e) e.n++; else this.setTally.set(c.id, { check: c, n: 1 });
  }

  private say(text: string, urgent = false): void { if (this.opts.voice) this.speaker.say(text, urgent); }

  private cue(t: number, c: CheckDef): boolean {
    const last = this.lastSaid.get(c.cue) ?? -Infinity;
    const same = this.current.text === c.cue;
    if (!same && t - this.lastCueAt < CONFIG.coach.minCueGapMs && this.current.tone === 'safety' && t < this.currentUntil) return false;
    if (t - last >= CONFIG.coach.repeatCueMs) {
      this.lastSaid.set(c.cue, t);
      this.lastCueAt = t;
      this.say(c.cue, c.severity === 'safety');
    }
    this.current = { text: c.cue, tone: c.severity, highlight: c.parts };
    this.currentUntil = t + CONFIG.coach.repeatCueMs;
    return true;
  }

  /** 好的回饋：不蓋掉還在顯示的安全提示 */
  private good(t: number, text: string): void {
    if (this.current.tone === 'safety' && t < this.currentUntil) return;
    this.current = { text, tone: 'good', highlight: [] };
    this.currentUntil = t + CONFIG.coach.goodCueMs;
  }

  private onRep(t: number, e: RepEvent, checksById: Map<string, CheckDef>): void {
    for (const id of e.failed) { const c = checksById.get(id); if (c) this.tally(c); }
    if (e.type === 'partial') {
      if (!e.failed.length && t >= this.currentUntil) {
        this.current = { text: '這次不算，動作再完整一點', tone: 'form', highlight: [] };
        this.currentUntil = t + CONFIG.coach.goodCueMs;
      }
      return;
    }
    // 上一下沒做到、這一下有評到而且通過 → 稱讚那一項
    const fixed = e.score.items.filter((it) => it.status === 'pass' && this.prevFailed.has(it.id)).map((it) => checksById.get(it.id)!).filter(Boolean)
      .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    this.prevFailed = new Set(e.failed);

    if (this.unit === '秒') {
      if (e.count % 10 === 0) this.say(`${e.count} 秒`);
    } else this.say(String(e.count));

    const ann = this.announce ? e.features[this.announce.feature] : undefined;
    if (this.announce && ann !== undefined && !e.failed.length) {
      // 例：反應 0.18 秒——比「好！第 N 次」更有用的正向回饋
      const text = `${this.announce.label} ${ann.toFixed(this.announce.digits ?? 2)} ${this.announce.unit}`;
      this.good(t, text);
      this.say(text);
    } else if (fixed.length) {
      const text = fixed[0].praise ?? GENERIC_PRAISE;
      this.good(t, text);
      this.say(text);
    } else if (!e.failed.length && t >= this.currentUntil) {
      this.good(t, this.unit === '秒' ? `撐住！${e.count} 秒` : `好！第 ${e.count} ${this.unit}`);
    }
  }

  onFrame(t: number, r: FrameResult, checksById: Map<string, CheckDef>): CoachOutput {
    // 1. 一次動作結束（含 feature 彙總檢查的結算違規）：同一幀只講第一個（引擎已依嚴重度排序）
    let cued = false;
    for (const e of r.events) {
      if (e.type === 'violation' && this.isLive(e.check) && !cued) cued = this.cue(t, e.check);
      if (e.type === 'rep' || e.type === 'partial') this.onRep(t, e, checksById);
    }

    // 2. 進行中的違規：只講最高優先的那一個（violations 已依 severity 排序）
    const top = r.violations.find((v) => this.isLive(v.check));
    if (top) this.cue(t, top.check);
    else if (t >= this.currentUntil) {
      this.current = { text: r.violations.length ? '繼續，這組結束再提醒你' : '', tone: 'info', highlight: [] };
    }
    // 不即時講的違規仍要讓骨架變色，學生才看得到
    const hl = new Set(this.current.highlight);
    if (!top) for (const v of r.violations) v.check.parts.forEach((p) => hl.add(p));
    return { ...this.current, highlight: [...hl] };
  }

  /**
   * 一組結束：回傳畫面上要顯示的一句話並唸出來，清空本組統計。
   * 優先序：這組反覆出現的問題（安全 > 形式 > 細節，同級看次數）→ 比上一組進步 → 動作很穩。
   * 有問題又有進步時兩句都講：先肯定，再給下一組的一件事。
   */
  endSet(setNo: number, setScore: number | null = null): string {
    const items = [...this.setTally.values()].filter((x) => x.n >= CONFIG.coach.setTipMinCount)
      .sort((a, b) => SEVERITY_RANK[a.check.severity] - SEVERITY_RANK[b.check.severity] || b.n - a.n);
    const gain = setScore !== null && this.prevSetScore !== null ? setScore - this.prevSetScore : null;
    const progress = gain !== null && gain >= CONFIG.coach.progressMinPoints ? `比上一組進步 ${gain} 分！` : '';
    const tip = items.length ? `下一組注意：${items[0].check.cue}` : progress ? '' : '動作很穩，繼續保持！';
    const msg = [progress, tip].filter(Boolean).join('');
    if (setScore !== null) this.prevSetScore = setScore;
    this.setTally.clear();
    this.prevFailed.clear();
    this.say(`第 ${setNo} 組完成。${msg}`, true);
    this.current = { text: '', tone: 'good', highlight: [] };
    this.currentUntil = 0;
    return msg;
  }

  /** 重設這組（R）或重新對位：清掉提示與本組統計，保留上一組分數 */
  reset(): void {
    this.lastSaid.clear(); this.setTally.clear(); this.prevFailed.clear(); this.lastCueAt = -Infinity;
    this.current = { text: '', tone: 'info', highlight: [] }; this.currentUntil = 0;
  }

  /** 換下一位學生：連上一組分數也清掉，不拿別人的成績比 */
  newStudent(): void { this.reset(); this.prevSetScore = null; }
}
