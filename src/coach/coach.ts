// 負責：把規則引擎的 violations 與事件，轉成「一句話 + 語音 + 要變色的部位」，含節流、優先序與正向回饋。
// 不負責：判斷對錯（rules/）與繪圖（ui/）。引擎沒把握而跳過的檢查不會出現在 violations 裡，這裡也就不會講。
//
// 教學原則：
// - 同一時間只講一件事（取 severity 最高者）；同一句至少隔 2 秒才重複。
// - 安全類一律即時講；形式類可選「做完一組再講」。
// - 完成與進步要有正向回饋：做到的一下報數、上一下的問題這一下改正了就稱讚；
//   同一項檢查在兩組都評到夠多次、而且規則設定相同，達成率明顯提高才說進步（不比總分）。
// - 看不清楚就說「無法判定」，不猜、不糾正。整個人都拍到了、只是幅度太小：說「這下沒算，動作再做完整一點」。
// - 用具體動作語言，不評論身體；學生看得到的字不提信心度、推估、偵測。

import { CONFIG } from '../config';
import type { EngineEvent, FrameResult } from '../rules/engine';
import { SEVERITY_RANK, type CheckDef, type Severity } from '../rules/schema';
import type { SetScore } from '../rules/score';

export type Tone = Severity | 'good' | 'info';

export interface CoachOutput {
  text: string;
  tone: Tone;
  /** 要變色的骨架部位（關鍵點名稱，可含 mid_/best_） */
  highlight: string[];
  /** 這句話是哪一項檢查的提示（學生畫面只在骨架上畫這一項的角度和修正方向） */
  check?: string;
}

export interface CoachOptions {
  voice: boolean;
  /** live = 形式類即時講；setEnd = 形式類做完一組再講 */
  formTiming: 'live' | 'setEnd';
}

/** 語音輸出。正式版是 Web Speech（Speaker），測試時換成假的 */
export interface Voice { say(text: string, urgent?: boolean): void; stop?(): void }

export const GENERIC_PRAISE = '修正了，很好！';

/**
 * 只用裝置上的中文語音。Chrome 的「Google 國語」這類雲端語音會把要唸的文字送到 Google，離線也不能用。
 * 清單還沒載入（空的）時先不指定，等 voiceschanged 再選。
 */
export function pickVoice(vs: readonly SpeechSynthesisVoice[]): { voice: SpeechSynthesisVoice | null; noLocal: boolean } {
  const zh = vs.filter((v) => v.localService && v.lang.toLowerCase().startsWith('zh'));
  const norm = (l: string) => l.replace('_', '-').toLowerCase();
  const voice = zh.find((v) => norm(v.lang) === CONFIG.coach.speechLang.toLowerCase()) ?? zh[0] ?? null;
  return { voice, noLocal: vs.length > 0 && !voice };
}

/** 給設定頁：現在用哪個語音，是不是在這台裝置上合成 */
export function voiceStatus(): string {
  if (typeof speechSynthesis === 'undefined') return '這個瀏覽器不能唸出提示，只會顯示文字。';
  const vs = speechSynthesis.getVoices(), r = pickVoice(vs);
  if (r.voice) return `用這台裝置上的「${r.voice.name}」，文字不會送到網路上。`;
  return r.noLocal ? '這台裝置沒有本機的中文語音，所以不出聲（雲端語音會把文字送出去，不使用）。可以在系統設定下載中文語音。' : '語音清單還沒載入。';
}

/** 整個人都拍到了、但這一下沒做完整時，說怎麼改 */
export const shortText = (lacking?: readonly string[]): string => (lacking?.length ? `要做到：${lacking.join('、')}` : '動作再做完整一點');

export class Speaker implements Voice {
  enabled = true;
  /** 語音速度（設定的「慢／一般／快」） */
  rate: number = CONFIG.coach.speechRate;
  private voice: SpeechSynthesisVoice | null = null;
  /** 瀏覽器有給語音清單，但沒有裝置上的中文語音：不出聲（不能退回雲端語音） */
  private noLocal = false;
  constructor() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) { this.enabled = false; return; }
    const pick = () => { const r = pickVoice(speechSynthesis.getVoices()); this.voice = r.voice; this.noLocal = r.noLocal; };
    pick();
    speechSynthesis.addEventListener?.('voiceschanged', pick);
  }
  stop(): void { if (typeof window !== 'undefined' && 'speechSynthesis' in window) speechSynthesis.cancel(); }
  say(text: string, urgent = false): void {
    if (!this.enabled || this.noLocal || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (urgent) speechSynthesis.cancel();
    else if (speechSynthesis.pending) return; // 不排隊，避免連珠炮
    const u = new SpeechSynthesisUtterance(text);
    u.lang = CONFIG.coach.speechLang;
    u.rate = this.rate;
    if (this.voice) u.voice = this.voice;
    speechSynthesis.speak(u);
  }
}

type RepEvent = Extract<EngineEvent, { type: 'rep' | 'partial' }>;

export class Coach {
  private lastSaid = new Map<string, number>();
  private lastCueAt = -Infinity;
  /** 這組沒做完整、不算次數的那幾下：要怎麼改 → 幾次；算次數的有幾下 */
  private shortTally = new Map<string, number>();
  private counted = 0;
  /** 連續幾下無法判定 */
  private unclear = 0;
  private current: CoachOutput = { text: '', tone: 'info', highlight: [] };
  private currentUntil = 0;
  private setTally = new Map<string, { check: CheckDef; n: number }>();
  /** 上一下沒通過的檢查（用來判斷「這一下改正了」） */
  private prevFailed = new Set<string>();
  /** 上一組每一項的評到次數與未達成次數，以及當時的規則指紋（用來說「進步了」）；換下一位學生時清掉 */
  private prevSet: { key: string; items: SetScore['items'] } | null = null;

  constructor(public opts: CoachOptions, private speaker: Voice, private unit = '下',
    /** trial 動作每次評量後要報的量（例：反應 0.18 秒） */
    private announce?: { feature: string; label: string; unit: string; digits?: number },
    /** 連續看不清楚時要提醒的站位（例：斜 45 度） */
    private view = '',
    /** 每一次做完要報的一句話，代替報次數（例：原地跳高的「約 36 公分」）；沒有就回傳 undefined */
    private repNote?: (e: RepEvent) => string | undefined,
    /** 證據一項都量不到時，要學生怎麼做（動作定義的 identify.hint）；省略 = 請他全身入鏡 */
    private hint = '') {}
  /** 這一幀做完的那一次要報的話；和動作提示合成一句唸，不然後面那句會被丟掉（speaker 不排隊） */
  private note: string | undefined;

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
      this.say(`${this.note ? `${this.note}。` : ''}${c.cue}`, c.severity === 'safety');
      this.note = undefined;
    }
    this.current = { text: c.cue, tone: c.severity, highlight: c.parts, check: c.id };
    this.currentUntil = t + CONFIG.coach.repeatCueMs;
    return true;
  }

  /** 好的回饋：不蓋掉還在顯示的安全提示 */
  private good(t: number, text: string): void {
    if (this.current.tone === 'safety' && t < this.currentUntil) return;
    this.current = { text, tone: 'good', highlight: [] };
    this.currentUntil = t + CONFIG.coach.goodCueMs;
  }

  /**
   * 不算進評等的提醒（例：手腕）。動作提示、安全提示還在顯示時不插隊；設定「做完一組再講」時不講。
   * 回傳有沒有講。
   */
  remind(t: number, text: string): boolean {
    if (this.opts.formTiming !== 'live' || (t < this.currentUntil && this.current.tone !== 'good')) return false;
    this.current = { text, tone: 'info', highlight: [] };
    this.currentUntil = t + CONFIG.coach.repeatCueMs;
    this.say(text);
    return true;
  }

  private onRep(t: number, e: RepEvent, checksById: Map<string, CheckDef>): void {
    if (e.type === 'partial') {
      const how = e.verdict === 'improve' ? shortText(e.lacking) : '';
      if (how) this.shortTally.set(how, (this.shortTally.get(how) ?? 0) + 1);
      if (t >= this.currentUntil) {
        const text = how ? `這${this.unit === '秒' ? '次' : this.unit}沒算，${how}` : e.reason === 'small' ? '無法判定，動作再做完整一點'
          : this.hint && e.evidence?.known === 0 ? `這${this.unit}沒算，${this.hint}` : '無法判定，全身入鏡再做一次';
        this.current = { text, tone: 'info', highlight: [] };
        this.currentUntil = t + CONFIG.coach.goodCueMs;
      }
      return;
    }
    this.counted++;
    this.unclear = e.verdict === 'undetermined' ? this.unclear + 1 : 0;
    if (e.verdict !== 'undetermined') for (const id of e.failed) { const c = checksById.get(id); if (c) this.tally(c); }
    // 上一下沒做到、這一下有評到而且通過 → 稱讚那一項
    const fixed = e.score.items.filter((it) => it.status === 'pass' && this.prevFailed.has(it.id)).map((it) => checksById.get(it.id)!).filter(Boolean)
      .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    this.prevFailed = new Set(e.failed);

    const note = this.repNote?.(e);
    if (note) {
      const text = fixed.length ? `${note}。${fixed[0].praise ?? GENERIC_PRAISE}` : note;
      if (this.note) { this.say(text); this.note = undefined; }
      if (!e.failed.some((id) => { const c = checksById.get(id); return !!c && this.isLive(c); })) this.good(t, text);
      return;
    }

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
    } else if (e.verdict === 'achieved' && t >= this.currentUntil) {
      this.good(t, this.unit === '秒' ? `撐住！${e.count} 秒` : `好！第 ${e.count} ${this.unit}`);
    } else if (e.verdict === 'undetermined' && this.unit !== '秒' && t >= this.currentUntil) {
      // 連續兩下都看不全：告訴學生怎麼站才看得到，而不是一直說無法判定
      const text = this.unclear >= 2 && this.view ? `動作無法判定，請${this.view}站、全身入鏡` : `第 ${e.count} ${this.unit}，動作無法判定`;
      this.current = { text, tone: 'info', highlight: [] };
      this.currentUntil = t + CONFIG.coach.goodCueMs;
    }
  }

  onFrame(t: number, r: FrameResult, checksById: Map<string, CheckDef>): CoachOutput {
    // 1. 一次動作結束（含 feature 彙總檢查的結算違規）：同一幀只講第一個（引擎已依嚴重度排序）
    let cued = false;
    const done = r.events.find((e): e is RepEvent => e.type === 'rep');
    this.note = done && this.repNote?.(done);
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
   * key = 規則指紋：和上一組不同（換了寬鬆度、做過校正）就不比。achieved = 這組有幾次已達成。
   */
  endSet(setNo: number, o: { set?: SetScore; key?: string; achieved?: number; checks?: Map<string, CheckDef> } = {}): string {
    const items = [...this.setTally.values()].filter((x) => x.n >= CONFIG.coach.setTipMinCount)
      .sort((a, b) => SEVERITY_RANK[a.check.severity] - SEVERITY_RANK[b.check.severity] || b.n - a.n);
    const progress = this.progress(o.set?.items ?? [], o.key ?? '', o.checks);
    // 幾乎都無法判定時不說「很穩」：不知道就不評
    const steady = o.achieved === undefined || o.achieved > 0 ? '動作很穩，繼續保持！' : '';
    // 沒做完整的比算次數的還多：先講這個（安全的還是最先）。只有一兩下不講，可能只是在調整站姿
    const short = [...this.shortTally].filter(([, n]) => n >= CONFIG.coach.setTipMinCount && n > this.counted).sort((a, b) => b[1] - a[1])[0]?.[0];
    const tip = short && items[0]?.check.severity !== 'safety' ? `下一組注意：${short}` : items.length ? `下一組注意：${items[0].check.cue}` : progress ? '' : steady;
    const msg = [progress, tip].filter(Boolean).join('');
    if (o.set) this.prevSet = { key: o.key ?? '', items: o.set.items };
    this.setTally.clear(); this.shortTally.clear(); this.counted = 0;
    this.prevFailed.clear();
    this.say(`第 ${setNo} 組完成。${msg}`, true);
    this.current = { text: '', tone: 'good', highlight: [] };
    this.currentUntil = 0;
    return msg;
  }

  /** 同一項檢查兩組都評到夠多次、規則相同，達成率明顯提高 → 講那一項（取進步最多的） */
  private progress(items: SetScore['items'], key: string, checks?: Map<string, CheckDef>): string {
    const prev = this.prevSet;
    if (!prev || prev.key !== key) return '';
    const C = CONFIG.coach;
    let best: { gain: number; id: string } | null = null;
    for (const it of items) {
      const p = prev.items.find((x) => x.id === it.id);
      if (!p || p.evaluated < C.progressMinEvaluated || it.evaluated < C.progressMinEvaluated) continue;
      const gain = p.failed / p.evaluated - it.failed / it.evaluated;
      if (gain >= C.progressMinGain && (!best || gain > best.gain)) best = { gain, id: it.id };
    }
    return best ? `比上一組進步：${checks?.get(best.id)?.praise ?? GENERIC_PRAISE}` : '';
  }

  /** 重設這組（R）或重新對位：清掉提示與本組統計，保留上一組的結果 */
  reset(): void {
    this.unclear = 0; this.lastSaid.clear(); this.setTally.clear(); this.shortTally.clear(); this.counted = 0; this.prevFailed.clear(); this.lastCueAt = -Infinity;
    this.current = { text: '', tone: 'info', highlight: [] }; this.currentUntil = 0;
  }

  /** 換下一位學生：連上一組結果也清掉，不拿別人的成績比；還在唸的話也停掉 */
  newStudent(): void { this.reset(); this.prevSet = null; this.speaker.stop?.(); }
}
