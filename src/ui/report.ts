// 負責：課後報告的資料紀錄、統計（通過率、次數、前三名問題、時間軸）、CSV 與 PNG 匯出。
// 不負責：影像——報告只有數字與事件，不含任何畫面。學生只以座號或暱稱標示。

import { JUMP_ACTION } from './jumpHeight';
import type { ActionDef } from '../rules/schema';
import { WRIST_FEATURE, WRIST_FIELD } from '../hands/wrist';
import { REASON_LABEL, VERDICT_LABEL, type AttemptKind, type UnconfirmedReason, type Verdict } from '../rules/verdict';
import { gradeCounts, gradeSet, type Grade, type SetGrade } from '../rules/grade';
import { arr, bool, ident, IDENT, match, nullable, num, obj, one, orDefault, parseJson, rec, run, text, tuple, type Check } from '../security/guard';
import { VERSION } from '../version';
import { numCell, pctCell, toCsv, type Cell } from './csv';
import { atFloor, REP_NUMBER } from './repNumbers';
import { missingSeats, seatRanges, type ClassRoster } from './roster';
import { palette, paletteOf, type Palette } from './theme/theme';

export interface RepRecord {
  t: number; set: number; n: number;
  /** 無法確認是不是這個動作（kind = unconfirmed） */
  partial: boolean;
  failed: string[];
  kind?: AttemptKind;
  verdict?: Verdict;
  reason?: UnconfirmedReason;
  /** 看得到、但沒做出來的動作特徵 */
  lacking?: string[];
  /** 有評到的權重 ÷ 總權重（判定覆蓋率） */
  coverage?: number;
  /** 量測來源（例：運球高度用「球」還是「手」） */
  sources?: Record<string, string>;
  /** 看不清楚、沒評到的檢查。只用於老師報告附註，學生畫面不顯示 */
  skipped?: string[];
  /** 0–100，評到的項目太少或未完成時為 null */
  score?: number | null;
  /** 評等 A／B／C；無法判定、或舊版紀錄沒有 */
  grade?: Grade;
  /** trial 分類（例：殺球）與信心度——信心度只出現在老師報告附註 */
  cls?: string;
  classConf?: number;
  /** 動作定義 reportFields 列出的量（feature 名稱 → 值） */
  measures?: Record<string, number>;
}

/** 一組的狀態：complete = 做滿；ended = 按「結束這組」；saved = 換人或換動作時選擇保留（沒做完） */
export type SetStatus = 'running' | 'complete' | 'ended' | 'saved';
export const SET_STATUS_LABEL: Record<SetStatus, string> = { running: '進行中', complete: '做滿', ended: '提早結束', saved: '沒做完（保留）' };
export interface SetRecord { no: number; status: SetStatus; target: number }

/** 這份紀錄用的規則：版本與指紋。指紋不同的結果不能直接比較 */
export interface RuleInfo { version: string; key: string; tolerance: string }

export interface StudentRecord {
  label: string;
  hand?: 'right' | 'left';
  rule?: RuleInfo;
  sets: SetRecord[];
  /** 有選班級時：班級名稱與座號（標籤就是「101 5號」）；不分班時兩者都沒有 */
  klass?: string;
  seat?: number;
  actionId: string;
  actionName: string;
  unit: string;
  startedAt: number;
  reps: RepRecord[];
  /** 這個動作要在報告列出的量、分類名稱 */
  fields: NonNullable<ActionDef['reportFields']>;
  classLabels: Record<string, string>;
  /** observe = 老師觀察記錄（不開相機）：次數與結果是老師用眼睛看的，不是系統判定；不算進系統的合計與達成率 */
  source?: 'observe';
}
export const isObserved = (s: StudentRecord): boolean => s.source === 'observe';

const TOL: Record<string, string> = { beginner: '初學', normal: '一般', advanced: '進階' };
/** coalesce 的來源（feature 名稱）→ 給老師看的名稱 */
export const SOURCE_LABEL: Record<string, string> = { ball_top: '看到球，用球的位置', hand_top: '沒看到球，改用手的位置' };
/** 舊紀錄沒有 verdict 時，依失敗項目推得 */
export function verdictOf(r: RepRecord): Verdict { return r.verdict ?? (r.partial ? 'undetermined' : r.failed.length ? 'improve' : 'achieved'); }

export interface CheckStat { id: string; label: string; attempts: number; fails: number; passRate: number }

const STORE = 'pe-motion.session';
/** 按過「清除」的時間。重新打開已關閉的分頁、複製分頁時，瀏覽器會把舊的 sessionStorage 帶回來；比這個時間早的一律刪掉 */
const CLEARED = 'pe-motion.clearedAt';
/** 本堂紀錄最多留多久（從最後一次記錄算起）。時間到就刪掉，不只是不顯示 */
export const KEEP_MS = 8 * 3600_000;

const N = num(-1e9, 1e9), T = num(0, 4e12), L = text(60);
const ids = arr(ident, 40);
const repShape = obj({ t: T, set: num(1, 99, true), n: num(0, 9999, true), partial: bool, failed: ids }, {
  kind: one('recognized', 'unconfirmed'), verdict: one('achieved', 'improve', 'undetermined'), reason: one('small', 'unseen', 'evidence'), lacking: arr(text(40), 4), coverage: num(0, 1),
  sources: rec(IDENT, text(48), 20), skipped: ids, score: nullable(num(0, 100)), grade: one('A', 'B', 'C'), cls: ident, classConf: num(0, 1), measures: rec(IDENT, N, 40),
});
const studentShape = obj({
  label: text(24, 1), actionId: ident, actionName: text(40), unit: text(12), startedAt: T, reps: arr(repShape, 3000), sets: arr(obj({ no: num(1, 99, true), status: one('running', 'complete', 'ended', 'saved'), target: num(1, 300, true) }), 99),
  fields: arr(obj({ feature: ident, label: text(40), unit: text(12) }, { digits: num(0, 4, true), heightCm: bool }), 16), classLabels: rec(IDENT, text(40), 8),
}, { hand: one('right', 'left'), rule: obj({ version: text(24), key: match(/^[0-9A-Z]{6}$/, '指紋格式錯誤'), tolerance: one('beginner', 'normal', 'advanced') }), klass: text(12, 1), seat: num(1, 99, true), source: one('observe') }) as unknown as Check<StudentRecord>;

const store = (f: () => void): void => { try { f(); } catch { /* 無痕視窗或空間不足：不影響上課 */ } };

export class SessionReport {
  startedAt = Date.now();
  /** 最後一次寫入的時間；0 = 還沒有任何紀錄 */
  savedAt = 0;
  /** 已經清除或換新的紀錄：晚到的寫入不能把它存回去 */
  private dead = false;

  /**
   * 存一份在這個分頁的 sessionStorage：只有數字與代號，沒有任何影像；關掉分頁就沒了。
   * 用途：不小心重新整理、或顯示卡當掉必須重新整理時，上課紀錄還在。
   */
  persist(now = Date.now()): void {
    if (this.dead) return;
    this.savedAt = now;
    store(() => sessionStorage.setItem(STORE, JSON.stringify({ at: now, startedAt: this.startedAt, students: this.students, classHeightCm: this.classHeightCm, labels: [...this.checkLabels], notes: this.extraNotes })));
  }

  /** 讀回同一個分頁的紀錄。過期、清除過、內容不對的都會真的從 storage 刪掉 */
  static restore(now = Date.now()): SessionReport {
    const r = new SessionReport();
    let raw: string | null = null, cleared = 0;
    store(() => { raw = sessionStorage.getItem(STORE); cleared = Number(localStorage.getItem(CLEARED)) || 0; });
    if (raw === null) return r;
    const p = parseJson(raw, { maxBytes: 5_000_000, maxDepth: 12 });
    const d = (p.ok && p.value && typeof p.value === 'object' ? p.value : {}) as Record<string, unknown>;
    const at = orDefault(T, d.at, 0);
    if (!at || at > now + 60_000 || now - at > KEEP_MS || at <= cleared) { SessionReport.wipe(); return r; }
    const list = Array.isArray(d.students) ? d.students.slice(0, 2000) : [];
    r.students = list.flatMap((x) => { const c = run(studentShape, x, 400_000); return c.ok && c.value.reps.length ? [c.value] : []; });
    // 重新整理當下還在做的那一組：標成「沒做完」
    for (const s of r.students) for (const x of s.sets) if (x.status === 'running') x.status = 'saved';
    r.startedAt = orDefault(T, d.startedAt, at); r.classHeightCm = orDefault(num(100, 200), d.classHeightCm, 160);
    r.checkLabels = new Map(orDefault(arr((v, q, c) => tuple<[string, string]>([match(/^[A-Za-z_]\w{0,47}:[A-Za-z_]\w{0,47}$/, '格式錯誤'), L])(v, q, c), 2000), d.labels, []));
    r.extraNotes = orDefault(arr(text(400), 60), d.notes, []);
    r.savedAt = at;
    if (!r.students.length) SessionReport.wipe();
    return r;
  }
  private static wipe(): void { store(() => sessionStorage.removeItem(STORE)); }

  /** 這份紀錄作廢：記憶體清空、storage 刪掉，之後任何 persist() 都不會再寫回去 */
  destroy(): void {
    this.dead = true;
    this.students = []; this.extraNotes = []; this.checkLabels.clear(); this.savedAt = 0;
    SessionReport.wipe();
  }
  /** 清除全部學生資料時：留下時間戳，其他分頁與之後還原的舊分頁也會刪掉 */
  static markCleared(now = Date.now()): void { store(() => localStorage.setItem(CLEARED, String(now))); }
  static readonly clearedKey = CLEARED;
  expiresAt(): number | null { return this.savedAt ? this.savedAt + KEEP_MS : null; }
  expired(now = Date.now()): boolean { return this.savedAt > 0 && now - this.savedAt > KEEP_MS; }
  get empty(): boolean { return !this.students.some((s) => s.reps.length); }

  students: StudentRecord[] = [];
  /** 全班平均身高（公分）：把「幾個身高」換算成公分，報告標為推估 */
  classHeightCm = 160;
  private checkLabels = new Map<string, string>();

  begin(label: string, action: ActionDef, who?: { klass: string; seat: number }, extra: { hand?: 'right' | 'left'; rule?: RuleInfo; source?: 'observe' } = {}): StudentRecord {
    action.checks.forEach((c) => this.checkLabels.set(`${action.id}:${c.id}`, c.label));
    const s: StudentRecord = {
      label, ...who, actionId: action.id, actionName: action.name, unit: action.unit, startedAt: Date.now(), reps: [],
      fields: [...(action.reportFields ?? []), ...(action.needs?.wristSnap ? [WRIST_FIELD] : [])], classLabels: action.classify?.labels ?? {}, sets: [], ...extra,
    };
    this.students.push(s);
    return s;
  }

  // ───────────── 組的紀錄 ─────────────

  startSet(r: StudentRecord, no: number, target: number): void {
    this.discardSet(r, no, true);
    r.sets.push({ no, status: 'running', target });
  }
  closeSet(r: StudentRecord, no: number, status: Exclude<SetStatus, 'running'>): void {
    const s = r.sets.find((x) => x.no === no);
    if (s) s.status = status;
  }
  /** 取消這一組：那一組的每次紀錄都刪掉；這位學生因此完全沒有紀錄時，整筆拿掉 */
  discardSet(r: StudentRecord, no: number, keepRecord = false): void {
    r.reps = r.reps.filter((x) => x.set !== no);
    r.sets = r.sets.filter((x) => x.no !== no);
    if (!keepRecord && !r.reps.length && !r.sets.length) this.students = this.students.filter((x) => x !== r);
  }

  /**
   * 這個班這個項目已經測過的座號。完成名單依「班級＋動作」分開：
   * 測過深蹲不代表測過投籃。省略 actionId = 任何項目。
   */
  doneSeats(klass: string, actionId?: string): Set<number> {
    return new Set(this.students.filter((s) => s.klass === klass && s.seat && s.reps.length && (!actionId || s.actionId === actionId)).map((s) => s.seat!));
  }
  /** 只做到一半（沒有任何一組做滿或主動結束）的座號 */
  partialSeats(klass: string, actionId: string): Set<number> {
    const done = new Set<number>(), some = new Set<number>();
    for (const s of this.students) {
      if (s.klass !== klass || s.actionId !== actionId || !s.seat || !s.reps.length) continue;
      (s.sets.length && !s.sets.some((x) => x.status === 'complete' || x.status === 'ended') ? some : done).add(s.seat);
    }
    return new Set([...some].filter((x) => !done.has(x)));
  }

  /** 這堂課出現過的「班級＋動作」，各自還沒測到的座號（名單裡找不到的班級略過） */
  missing(rosters: ClassRoster[]): { klass: string; actionId: string; actionName: string; seats: number[]; text: string; partial: string }[] {
    const used = new Map<string, StudentRecord>();
    for (const s of this.students) if (s.klass && s.reps.length) used.set(`${s.klass}\u0000${s.actionId}`, s);
    return [...used.values()]
      .sort((a, b) => a.klass!.localeCompare(b.klass!, 'zh-TW', { numeric: true }) || a.startedAt - b.startedAt)
      .flatMap((s) => {
        const r = rosters.find((c) => c.name === s.klass);
        if (!r) return [];
        const seats = missingSeats(r.size, this.doneSeats(s.klass!, s.actionId));
        return [{ klass: s.klass!, actionId: s.actionId, actionName: s.actionName, seats, text: seatRanges(seats), partial: seatRanges([...this.partialSeats(s.klass!, s.actionId)].sort((x, y) => x - y)) }];
      });
  }

  /** 依班級、座號排序（不分班的照開始時間排在後面）；給「每位學生」表格用 */
  sortedStudents(): StudentRecord[] {
    return [...this.students].sort((a, b) =>
      (a.klass === undefined ? 1 : 0) - (b.klass === undefined ? 1 : 0)
      || (a.klass ?? '').localeCompare(b.klass ?? '', 'zh-TW', { numeric: true })
      || (a.seat ?? 0) - (b.seat ?? 0)
      || a.startedAt - b.startedAt);
  }

  checkLabel(actionId: string, id: string): string { return this.checkLabels.get(`${actionId}:${id}`) ?? id; }

  /** 每項 check 的通過率：有評到這項的次數中，沒有觸發這項的比例（看不清楚而跳過的次數不算） */
  checkStats(): CheckStat[] {
    const map = new Map<string, CheckStat>();
    for (const s of this.students) for (const [key, label] of this.checkLabels) {
      if (!key.startsWith(`${s.actionId}:`) || isObserved(s)) continue; // 老師觀察的另外算（observedStats）
      const id = key.split(':')[1];
      const st = map.get(key) ?? { id: key, label: `${s.actionName}・${label}`, attempts: 0, fails: 0, passRate: 1 };
      // 無法確認是不是這個動作的不列入（那次的數值不代表這個動作做得好不好）
      const ok = s.reps.filter((r) => !r.partial);
      st.attempts += ok.filter((r) => !r.skipped?.includes(id)).length;
      st.fails += ok.filter((r) => r.failed.includes(id)).length;
      map.set(key, st);
    }
    for (const st of map.values()) st.passRate = st.attempts ? 1 - st.fails / st.attempts : 1;
    return [...map.values()].filter((s) => s.attempts > 0);
  }

  topProblems(n = 3): CheckStat[] {
    return this.checkStats().filter((s) => s.fails > 0).sort((a, b) => b.fails - a.fails).slice(0, n);
  }

  /** 嘗試、有效辨識、已達成、待改善、無法判定 */
  counts(reps: RepRecord[]): { attempts: number; recognized: number; achieved: number; improve: number; undetermined: number } {
    const v = reps.map(verdictOf);
    return {
      attempts: reps.length, recognized: reps.filter((r) => !r.partial).length,
      achieved: v.filter((x) => x === 'achieved').length, improve: v.filter((x) => x === 'improve').length, undetermined: v.filter((x) => x === 'undetermined').length,
    };
  }

  /** 系統判定的合計（老師觀察的不算進來，見 observedTotals） */
  totals(): ReturnType<SessionReport['counts']> & { students: number; minutes: number } {
    const sys = this.students.filter((s) => !isObserved(s));
    return {
      ...this.counts(sys.flatMap((s) => s.reps)),
      students: new Set(sys.filter((s) => s.reps.length).map((s) => s.label)).size,
      minutes: Math.round((Date.now() - this.startedAt) / 60000),
    };
  }

  /** 全部紀錄（系統判定＋老師觀察）的人數與次數：刪除、匯出前提醒用 */
  allTotals(): { students: number; attempts: number } {
    const xs = this.students.filter((s) => s.reps.length);
    return { students: new Set(xs.map((s) => s.label)).size, attempts: xs.reduce((n, s) => n + s.reps.length, 0) };
  }

  /** 老師觀察記錄（不開相機）的合計；沒有就是 null */
  observedTotals(): (ReturnType<SessionReport['counts']> & { students: number }) | null {
    const obs = this.students.filter(isObserved);
    if (!obs.some((s) => s.reps.length)) return null;
    return { ...this.counts(obs.flatMap((s) => s.reps)), students: new Set(obs.filter((s) => s.reps.length).map((s) => s.label)).size };
  }
  /** 老師觀察時勾的待改善項目（次數） */
  observedStats(): { label: string; fails: number }[] {
    const m = new Map<string, number>();
    for (const s of this.students.filter(isObserved)) for (const r of s.reps) for (const id of r.failed) { const k = `${s.actionName}・${this.checkLabel(s.actionId, id)}`; m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m].map(([label, fails]) => ({ label, fails })).sort((a, b) => b.fails - a.fails);
  }

  /** 平均判定覆蓋率（只算有效辨識的次數） */
  avgCoverage(s: StudentRecord): number | null {
    const v = s.reps.filter((r) => !r.partial && r.coverage !== undefined).map((r) => r.coverage!);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  /**
   * 這個動作出現過幾種規則設定（指紋）。超過一種時，分數與達成率不能互相比較。
   */
  ruleGroups(): { actionName: string; rules: RuleInfo[] }[] {
    const m = new Map<string, { actionName: string; rules: Map<string, RuleInfo> }>();
    for (const s of this.students) {
      if (!s.reps.length || !s.rule) continue;
      const e = m.get(s.actionId) ?? { actionName: s.actionName, rules: new Map() };
      e.rules.set(s.rule.key, s.rule);
      m.set(s.actionId, e);
    }
    return [...m.values()].map((e) => ({ actionName: e.actionName, rules: [...e.rules.values()] }));
  }

  /** 一位學生的平均分數（只算有分數的次數） */
  avgScore(s: StudentRecord): number | null {
    const sc = s.reps.map((r) => r.score).filter((x): x is number => typeof x === 'number');
    return sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null;
  }

  /** 一位學生這個動作的評等（每一組合起來算；規則同一組的評等） */
  gradeOf(s: StudentRecord): SetGrade {
    const target = s.sets.reduce((a, x) => a + x.target, 0) || Infinity;
    return gradeSet(gradeCounts(s.reps), s.reps.length, target);
  }

  /** 一位學生某個量的平均（只算有值的次數） */
  avgMeasure(s: StudentRecord, feature: string): number | null {
    const v = s.reps.map((r) => r.measures?.[feature]).filter((x): x is number => typeof x === 'number');
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  /** 有幾下量到底了（深蹲的膝角最低只給到 45 度，實際可能更低） */
  floorReps(actionId: string, feature: string, reps: RepRecord[]): number {
    const spec = REP_NUMBER[actionId];
    return spec?.feature === feature ? reps.filter((r) => { const v = r.measures?.[feature]; return typeof v === 'number' && atFloor(v, spec); }).length : 0;
  }

  /** 量的文字：例「0.21 個身高（約 34 公分，推估）」。low = 裡面有量到底的，平均是「這麼多或更低」 */
  fmtMeasure(f: StudentRecord['fields'][number], v: number | null, low = false): string {
    if (v === null) return '—';
    const base = `${low ? '≤ ' : ''}${v.toFixed(f.digits ?? 2)}${f.unit ? ' ' + f.unit : ''}`;
    return f.heightCm ? `${base}（約 ${Math.round(v * this.classHeightCm)} 公分，推估）` : base;
  }

  /**
   * 老師報告附註：誤差、信心度、推估方法只寫在這裡（與瀏覽器 console），不出現在學生畫面。
   */
  /** 不屬於某位學生的附註（例：老師示範校正改了哪些門檻） */
  private extraNotes: string[] = [];
  /** 喇叭延遲自我檢查的補償（毫秒）；null = 沒檢查過 */
  audioExtraMs: number | null = null;
  addNote(n: string): void { this.extraNotes.push(n); }
  /** 裝置太慢：快速動作會漏掉 */
  noteModelSwitch(): void { const n = '上課中裝置太慢，姿態模型由 full 換成 lite；換之前和之後的結果不能直接比較。'; if (!this.extraNotes.includes(n)) this.extraNotes.push(n); }
  noteSlow(action: string, need: number): void {
    const n = `${action}：這台裝置有一段時間每秒分析不到 ${need} 張，次數可能比實際少。`;
    if (!this.extraNotes.includes(n)) this.extraNotes.push(n);
  }
  /** 用錄好的影片分析過：附註寫一次 */
  noteVideoFile(): void {
    const n = '有使用錄好的影片分析，不是現場鏡頭；影片的拍攝角度和幀率會影響結果，請以老師觀察為準。';
    if (!this.extraNotes.includes(n)) this.extraNotes.push(n);
  }
  /** 畫過骨架上的角度扇形：附註寫一次度數怎麼來、誤差多大 */
  noteAngleArcs(): void {
    const n = '骨架上的角度扇形：度數是系統由 3D 關鍵點推估的角度，扇形和那條線依這個度數畫；斜角拍攝時可能和影像上看到的骨頭差幾度，請以老師觀察為準。';
    if (!this.extraNotes.includes(n)) this.extraNotes.push(n);
  }

  notes(): string[] {
    const out: string[] = [...this.extraNotes];
    out.push(`程式版本 ${VERSION.text}。`);
    for (const g of this.ruleGroups()) {
      out.push(g.rules.length > 1
        ? `${g.actionName}：這堂課用過 ${g.rules.length} 種規則設定（${g.rules.map((r) => `${r.key}：版本 ${r.version}、寬鬆度${TOL[r.tolerance] ?? r.tolerance}`).join('；')}）。設定不同，分數與達成比例不能直接比較。`
        : `${g.actionName}：規則版本 ${g.rules[0].version}，設定指紋 ${g.rules[0].key}。和其他堂課比較前，請確認兩邊指紋相同。`);
    }
    const byAction = new Map<string, StudentRecord[]>();
    for (const s of this.students) if (s.reps.length) byAction.set(s.actionId, [...(byAction.get(s.actionId) ?? []), s]);
    for (const [aid, list] of byAction) {
      const name = list[0].actionName;
      const all = list.flatMap((s) => s.reps);
      const un = all.filter((r) => r.partial);
      if (un.length) {
        const why = new Map<string, number>();
        un.forEach((r) => { const k = r.reason ? REASON_LABEL[r.reason] : '原因不明'; why.set(k, (why.get(k) ?? 0) + 1); });
        out.push(`${name}：${all.length} 次嘗試裡有 ${un.length} 次無法確認是不是這個動作（${[...why].map(([k, n]) => `${k} ${n} 次`).join('、')}），不列入達成率。`);
      }
      if (all.some((r) => r.measures?.[WRIST_FEATURE] !== undefined)) out.push(`${name}：手腕往前彎的度數只看平面，單格誤差中間約 8–14 度、有時到 28 度，彎得多時常量得比較少；${all.length} 次裡看清楚 ${all.filter((r) => r.measures?.[WRIST_FEATURE] !== undefined).length} 次；只當提醒，不算進評等。`);
      const spec = REP_NUMBER[aid], low = spec ? this.floorReps(aid, spec.feature, all) : 0;
      if (spec && low) out.push(`${name}・${spec.label}：最低只給到 ${spec.floor} 度。有 ${low} 下量到底，實際可能更低（匯出的 CSV 裡寫 ${spec.floor}）。`);
      const src = new Map<string, number>();
      all.forEach((r) => Object.values(r.sources ?? {}).forEach((x) => src.set(x, (src.get(x) ?? 0) + 1)));
      if (src.size) out.push(`${name}・量測來源：${[...src].map(([k, n]) => `${SOURCE_LABEL[k] ?? k} ${n} 次`).join('、')}。`);
      const reps = all.filter((r) => !r.partial);
      const skipped = new Map<string, number>();
      reps.forEach((r) => r.skipped?.forEach((id) => skipped.set(id, (skipped.get(id) ?? 0) + 1)));
      for (const [id, n] of [...skipped].sort((a, b) => b[1] - a[1])) {
        out.push(`${name}・${this.checkLabel(aid, id)}：${n} / ${reps.length} 次因為看不清楚（可信度不足或被擋住${aid.startsWith('squat') && id === 'depth' ? '，或蹲之前沒有先站直' : ''}）沒有評，也沒有計分。`);
      }
      const cls = reps.filter((r) => r.cls);
      if (cls.length) {
        const labels = list[0].classLabels;
        const counts = new Map<string, { n: number; conf: number }>();
        cls.forEach((r) => { const e = counts.get(r.cls!) ?? { n: 0, conf: 0 }; e.n++; e.conf += r.classConf ?? 0; counts.set(r.cls!, e); });
        out.push(`${name}・自動分類：${[...counts].map(([k, e]) => `${labels[k] ?? k} ${e.n} 次（平均信心度 ${(e.conf / e.n).toFixed(2)}）`).join('、')}。分類以前臂角速度等規則判斷，信心度低於 0.6 的請以老師觀察為準。`);
      }
      if (list[0].fields.some((f) => f.heightCm)) {
        out.push(`${name}：「個身高」是以學生對位時站直的身高像素比換算；公分 = 個身高 × 全班平均身高 ${this.classHeightCm} 公分，是推估值（個人身高差、鏡頭透視都會影響）。`);
      }
      if (aid === JUMP_ACTION) out.push(`${name}：學生畫面用學生自己填的身高換算公分，那個身高沒有存下來；這裡一律用全班平均身高，兩邊的公分可能不同。`);
      if (aid === 'track_crouch_start') {
        out.push('蹲踞式起跑・反應時間：以鏡頭拍攝時間與嗶聲實際輸出時間相減，誤差約一幀（30 FPS 約 ±0.033 秒、60 FPS 約 ±0.017 秒），未扣除鏡頭本身的感光延遲。');
        out.push(this.audioExtraMs === null
          ? '蹲踞式起跑・喇叭延遲：還沒做「設定 → 鏡頭 → 喇叭延遲 檢查」。藍牙喇叭可能比瀏覽器回報的晚 0.1–0.3 秒，這時反應時間會被算快。'
          : `蹲踞式起跑・喇叭延遲：已用麥克風自我檢查，額外補償 ${this.audioExtraMs} 毫秒（含約 10 毫秒的麥克風延遲假設）。`);
      }
    }
    return out;
  }

  /**
   * 匿名版：同一位學生給同一個隨機代號；拿掉班級、座號、暱稱、慣用手，時間改成「開始後第幾分鐘」。
   * 代號每次匯出都重新抽，兩份檔案對不起來，也不照座號排序。
   */
  anonymized(): SessionReport {
    const out = new SessionReport();
    out.dead = true; // 只用來產生檔案，不會存進 storage
    out.startedAt = this.startedAt; out.classHeightCm = this.classHeightCm; out.extraNotes = [...this.extraNotes]; out.audioExtraMs = this.audioExtraMs; out.checkLabels = new Map(this.checkLabels); out.anon = true;
    const who = (s: StudentRecord) => (s.klass !== undefined ? `${s.klass}\u0000${s.seat}` : `\u0001${s.label}`);
    const keys = [...new Set(this.students.filter((s) => s.reps.length).map(who))];
    const rnd = crypto.getRandomValues(new Uint32Array(keys.length));
    const code = new Map(keys.map((k, i) => [k, rnd[i]] as const).sort((x, y) => x[1] - y[1]).map(([k], i) => [k, `學生 ${String(i + 1).padStart(2, '0')}`]));
    out.students = this.students.filter((s) => s.reps.length).map((s) => { const { klass: _k, seat: _s, hand: _h, ...rest } = s; return { ...rest, label: code.get(who(s))! }; })
      .sort((x, y) => x.label.localeCompare(y.label) || x.actionId.localeCompare(y.actionId));
    return out;
  }
  private anon = false;

  toCSV(): string {
    // 所有動作出現過的量，各自一欄
    const fieldCols: { aid: string; f: StudentRecord['fields'][number] }[] = [];
    for (const s of this.students) for (const f of s.fields) if (!fieldCols.some((c) => c.aid === s.actionId && c.f.feature === f.feature)) fieldCols.push({ aid: s.actionId, f });
    const head: Cell[] = [...(this.anon ? ['學生代號'] : ['班級', '座號/代號']), '動作', '組', '組的狀態', '第幾次', this.anon ? '開始後第幾分鐘' : '時間', '有效辨識', '判定', '評等', '判定方式', '沒算或無法判定的原因', '待改善項目', '判定覆蓋率', '分數（教師參考）', '類別', '類別信心度（附註）', '沒評到的項目（附註）', '量測來源', ...(this.anon ? [] : ['慣用手']), '規則版本', '規則指紋', '寬鬆度', '程式版本'];
    for (const c of fieldCols) { head.push(`${c.f.label}${c.f.unit ? `（${c.f.unit}）` : ''}`); if (c.f.heightCm) head.push(`${c.f.label}（公分，推估）`); }
    const rows: Cell[][] = [head];
    for (const s of this.anon ? this.students : this.sortedStudents()) for (const r of s.reps) {
      const row: Cell[] = [
        ...(this.anon ? [s.label] : [s.klass ?? '', s.seat !== undefined ? numCell(s.seat) : s.label]), s.actionName, numCell(r.set), SET_STATUS_LABEL[s.sets.find((x) => x.no === r.set)?.status ?? 'running'], r.partial ? '' : numCell(r.n),
        this.anon ? numCell(Math.max(0, Math.floor((r.t - this.startedAt) / 60_000))) : new Date(r.t).toLocaleTimeString('zh-TW', { hour12: false }),
        r.partial ? '否' : '是', VERDICT_LABEL[verdictOf(r)], r.grade ?? '', isObserved(s) ? '老師觀察（不開相機）' : '系統', r.reason ? REASON_LABEL[r.reason] : '',
        [...(r.lacking ?? []).map((x) => `少了：${x}`), ...r.failed.map((id) => this.checkLabel(s.actionId, id))].join('、'),
        pctCell(r.coverage), numCell(r.score),
        r.cls ? s.classLabels[r.cls] ?? r.cls : '', numCell(r.classConf, 2),
        (r.skipped ?? []).map((id) => this.checkLabel(s.actionId, id)).join('、'),
        Object.values(r.sources ?? {}).map((x) => SOURCE_LABEL[x] ?? x).join('、'),
        ...(this.anon ? [] : [s.hand === 'left' ? '左手' : s.hand === 'right' ? '右手' : '']), s.rule?.version ?? '', s.rule?.key ?? '', TOL[s.rule?.tolerance ?? ''] ?? '', VERSION.text,
      ];
      for (const c of fieldCols) {
        const v = c.aid === s.actionId ? r.measures?.[c.f.feature] : undefined;
        row.push(numCell(v, c.f.digits ?? 2));
        if (c.f.heightCm) row.push(numCell(v === undefined ? undefined : Math.round(v * this.classHeightCm)));
      }
      rows.push(row);
    }
    return toCsv(rows);
  }

  /** 分享用摘要：只有全班合計，沒有任何一位學生的資料 */
  toSummaryCSV(): string {
    const t = this.totals();
    return toCsv([
      ['項目', '數量'], ['學生人數', numCell(t.students)], ['嘗試次數', numCell(t.attempts)], ['有效辨識', numCell(t.recognized)], ['已達成', numCell(t.achieved)], ['待改善', numCell(t.improve)], ['無法判定', numCell(t.undetermined)],
      [], ['檢查項目', '看得清楚的次數', '待改善次數', '達成率'],
      ...this.checkStats().map((s): Cell[] => [s.label, numCell(s.attempts), numCell(s.fails), pctCell(s.passRate)]),
      ...this.observedSummaryRows(),
      [], ['說明', '僅供學習參考，不是評分依據。'], ['程式版本', VERSION.text],
    ]);
  }
  /** 摘要裡老師觀察的那一段：和系統判定分開列 */
  private observedSummaryRows(): Cell[][] {
    const o = this.observedTotals();
    if (!o) return [];
    return [[], ['老師觀察記錄（不開相機，不是系統判定）', ''], ['學生人數', numCell(o.students)], ['記錄次數', numCell(o.attempts)], ['做到了', numCell(o.achieved)], ['待改善', numCell(o.improve)],
      ...this.observedStats().map((s): Cell[] => [`待改善：${s.label}`, numCell(s.fails)])];
  }

  /** 把報告畫成一張 PNG（不含任何影像）。一律用淺色配色：列印省墨，也配淺色底的標誌。logo = logo-light.png；沒載到就寫字 */
  toPNG(rosters: ClassRoster[] = [], o: { perStudent?: boolean; logo?: HTMLImageElement | null } = {}): HTMLCanvasElement {
    const per = o.perStudent ?? true;
    const p = paletteOf('light');
    const stats = this.checkStats();
    const top = this.topProblems();
    const tot = this.totals();
    const miss = per && !this.anon ? this.missing(rosters) : [];
    const W = 1200, rowH = 44;
    const H = 350 + stats.length * rowH + 80 + Math.max(1, top.length) * 40 + (miss.length ? 70 + miss.length * 36 : 0) + (per ? 120 + this.students.length * 36 : 0) + 80;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = p['chart-bg']; g.fillRect(0, 0, W, H);
    // 標誌：高 68，維持原比例，四周留白超過圖示高度的四分之一
    if (o.logo?.naturalWidth) { g.imageSmoothingQuality = 'high'; g.drawImage(o.logo, 48, 36, 68 * (o.logo.naturalWidth / o.logo.naturalHeight), 68); }
    else { g.fillStyle = p.primary; g.font = 'bold 48px system-ui, sans-serif'; g.fillText('PE MOTION', 48, 88); }
    g.fillStyle = p['chart-text']; g.font = 'bold 40px system-ui, sans-serif';
    g.fillText(!per ? '全班摘要' : this.anon ? '課後報告（匿名）' : '課後報告', 48, 168);
    g.font = '24px system-ui, sans-serif'; g.fillStyle = p['chart-muted'];
    g.fillText(`${this.anon || !per ? new Date(this.startedAt).toLocaleDateString('zh-TW') : new Date(this.startedAt).toLocaleString('zh-TW')}　${tot.students} 人・嘗試 ${tot.attempts} 次（有效 ${tot.recognized}）・已達成 ${tot.achieved}・待改善 ${tot.improve}・無法判定 ${tot.undetermined}`, 48, 212);
    g.fillText(`僅供學習參考，不是評分依據　${VERSION.text}`, 48, 248);

    let y = 310;
    g.fillStyle = p['chart-text']; g.font = 'bold 28px system-ui, sans-serif'; g.fillText('各項檢查達成率（只算看得清楚的次數）', 48, y); y += 20;
    g.font = '22px system-ui, sans-serif';
    for (const s of stats) {
      y += rowH;
      g.fillStyle = p['chart-text']; g.fillText(s.label, 48, y);
      g.fillStyle = p['chart-track']; g.fillRect(480, y - 24, 560, 28);
      g.fillStyle = s.passRate >= 0.8 ? p.good : s.passRate >= 0.5 ? p.form : p.safety;
      g.fillRect(480, y - 24, 560 * s.passRate, 28);
      g.fillStyle = p['chart-text']; g.fillText(`${Math.round(s.passRate * 100)}%`, 1060, y);
    }
    y += 70;
    g.font = 'bold 28px system-ui, sans-serif'; g.fillText('最常出現的問題', 48, y);
    g.font = '22px system-ui, sans-serif';
    if (!top.length) { y += 40; g.fillStyle = p['chart-muted']; g.fillText('沒有', 48, y); }
    top.forEach((s, i) => { y += 40; g.fillStyle = p.form; g.fillText(`${i + 1}. ${s.label}（${s.fails} 次）`, 48, y); });

    if (miss.length) {
      y += 70;
      g.fillStyle = p['chart-text']; g.font = 'bold 28px system-ui, sans-serif'; g.fillText('還沒測到的座號', 48, y);
      g.font = '22px system-ui, sans-serif';
      for (const m of miss) {
        y += 36;
        g.fillStyle = p['chart-text']; g.fillText(`${m.klass} ${m.actionName}`, 48, y);
        g.fillStyle = p['chart-muted']; g.fillText(m.seats.length ? `${m.text}（${m.seats.length} 人）` : '全班都測過了', 340, y);
      }
    }

    if (!per) return c;
    y += 70;
    g.fillStyle = p['chart-text']; g.font = 'bold 28px system-ui, sans-serif'; g.fillText('時間軸', 48, y);
    g.font = '18px system-ui, sans-serif'; g.fillStyle = p['chart-muted'];
    g.fillText('● 已達成　▲ 待改善　○ 無法判定', 200, y);
    y += 20;
    this.drawTimeline(g, 48, y, W - 96, 36, p);
    return c;
  }

  /**
   * 每位學生一列，每次動作一個記號。顏色之外也用形狀區分：
   * 實心圓 = 已達成、三角形 = 待改善、空心圓 = 無法判定（色盲也分得出來）。
   */
  drawTimeline(g: CanvasRenderingContext2D, x: number, y: number, w: number, rowH: number, p: Palette = palette()): void {
    const all = this.students.flatMap((s) => s.reps.map((r) => r.t));
    if (!all.length) return;
    const t0 = this.startedAt, t1 = Math.max(Date.now(), ...all);
    const labelW = 160;
    g.font = '20px system-ui, sans-serif';
    this.students.forEach((s, i) => {
      const yy = y + (i + 1) * rowH;
      g.fillStyle = p['chart-text']; g.fillText(s.label, x, yy);
      g.fillStyle = p['chart-track']; g.fillRect(x + labelW, yy - 6, w - labelW, 2);
      for (const r of s.reps) {
        const px = x + labelW + ((r.t - t0) / Math.max(1, t1 - t0)) * (w - labelW);
        const cy = yy - 5;
        g.beginPath();
        const v = verdictOf(r);
        if (v === 'undetermined') {
          g.arc(px, cy, 6, 0, Math.PI * 2); g.lineWidth = 2.5; g.strokeStyle = p['chart-partial']; g.stroke();
        } else if (v === 'improve') {
          g.moveTo(px, cy - 8); g.lineTo(px + 8, cy + 6); g.lineTo(px - 8, cy + 6); g.closePath(); g.fillStyle = p.form; g.fill();
        } else {
          g.arc(px, cy, 7, 0, Math.PI * 2); g.fillStyle = p.good; g.fill();
        }
      }
    });
  }
}

export function download(name: string, data: Blob): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
