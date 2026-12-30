// 負責：動作片段（學生最近幾次、老師示範）的暫存與清除，以及片段裡的關鍵時刻、曲線資料。
// 隱私：只在記憶體。學生片段在換人、換動作、停相機、離開頁面時全部丟掉；老師示範留到停相機、按「清除示範」或離開頁面。
//       開「只看骨架」時，所有片段的影像立刻丟掉，只留骨架座標。
// 不負責：播放與畫面（analysis.ts）、存成影片（exportClip.ts、videoDialog.ts，只有使用者自己按才會發生）。
import type { ReplayFrame } from '../capture/replay';
import type { Range } from '../rules/engine';
import type { ActionDef } from '../rules/schema';
import type { TrialTrace } from '../rules/trial';
import type { UnconfirmedReason, Verdict } from '../rules/verdict';

export interface Mark { t: number; label: string }
export interface Clip {
  id: number;
  owner: 'student' | 'demo';
  actionId: string;
  /** 例：第 3 次、老師示範 1 */
  label: string;
  n: number;
  frames: ReplayFrame[];
  /** 影像寬高（像素），畫骨架用 */
  w: number; h: number;
  hand: 'right' | 'left';
  verdict: Verdict;
  failed: string[];
  /** 這一次每項有評到的檢查：通過或沒通過、量到的值、當時用的範圍（重看時說出「哪裡要改、差多少」） */
  checks?: ClipCheck[];
  /** 無法判定的原因（沒有確認是這個動作時） */
  reason?: UnconfirmedReason;
  /** 這個角度沒評到的檢查 */
  skipped?: string[];
  marks: Mark[];
  /** 對齊用的關鍵時刻（拍攝時間） */
  keyT: number;
  /** 規則指紋：不同設定的片段可以一起看，但判定結果不能直接比 */
  ruleKey: string;
  /** 拍攝條件：不同的片段可以並排看畫面，但數值不並列（compareTools.ts 的 compareBlockers） */
  ctx?: ClipCtx;
  /** 標準示範（電腦畫的動畫，不是拍的；stdClip.ts） */
  std?: true;
  /** 第 i 幀在做哪個姿勢（標準示範才有）。播放器用一般文字寫在畫面下面，不會跟著畫布縮小 */
  phase?: (i: number) => string;
  /** 沒有影像、自己畫的片段：把第 i 幀畫在 w × h 的畫布上。shown = 畫布 1 像素在螢幕上是幾個像素；沒給 = 要存成影片，姿勢的名稱也畫進去 */
  paint?: (g: CanvasRenderingContext2D, i: number, w: number, h: number, mirror: boolean, shown?: number) => void;
}

export interface ClipCheck {
  id: string;
  status: 'pass' | 'fail';
  /** 量到的值；沒通過時是超過最多的那一端 */
  value?: number;
  /** 判定當時的範圍（已套用寬鬆度與老師調整） */
  range: Range;
}

export interface ClipCtx {
  /** 模型（含 +cpu） */
  model: string;
  /** 第幾次身高校正（0 = 沒有校正） */
  calib: number;
  /** 第幾次開鏡頭／換影片；鏡頭被移動過也會加一 */
  camera: number;
  /** 這個動作的數值會用到畫面位置或身高校正 */
  usesPosition: boolean;
}

export const MAX_STUDENT_CLIPS = 6;
export const MAX_DEMO_CLIPS = 3;

export class ClipStore {
  private list: Clip[] = [];
  private seq = 0;
  onChange: () => void = () => {};

  add(c: Omit<Clip, 'id'>): Clip {
    const clip = { ...c, id: ++this.seq };
    this.list.push(clip);
    const max = c.owner === 'student' ? MAX_STUDENT_CLIPS : MAX_DEMO_CLIPS;
    const same = this.list.filter((x) => x.owner === c.owner);
    if (same.length > max) this.drop(same.slice(0, same.length - max));
    this.onChange();
    return clip;
  }
  private drop(xs: Clip[]): void { for (const x of xs) x.frames = []; this.list = this.list.filter((x) => !xs.includes(x)); }

  get(id: number): Clip | undefined { return this.list.find((c) => c.id === id); }
  of(owner: Clip['owner'], actionId: string): Clip[] { return this.list.filter((c) => c.owner === owner && c.actionId === actionId); }
  get size(): number { return this.list.length; }

  clearStudent(): void { this.drop(this.list.filter((c) => c.owner === 'student')); this.onChange(); }
  clearAll(): void { this.drop([...this.list]); this.onChange(); }
  /** 只看骨架：影像全部丟掉 */
  stripImages(): void { for (const c of this.list) for (const f of c.frames) f.img = null; this.onChange(); }
  /** 影像佔用的位元組（同一張圖在多個片段裡只算一次） */
  bytes(): number {
    const seen = new Set<Blob>();
    for (const c of this.list) for (const f of c.frames) if (f.img) seen.add(f.img);
    return [...seen].reduce((s, b) => s + b.size, 0);
  }
}

type RepTimes = { t: number; durationMs: number; features?: Record<string, number | undefined> };
/** 來回的動作有寫 eventLabels 時：這一下量到的幾個時刻（feature = 從這一下開始算的秒數），照先後排 */
export function repMarks(a: ActionDef, e: RepTimes): Mark[] {
  if (a.repRule?.type !== 'cycle') return [];
  return Object.entries(a.eventLabels ?? {}).flatMap(([k, label]) => { const s = e.features?.[k]; return s === undefined ? [] : [{ t: e.t - e.durationMs + s * 1000, label }]; }).sort((x, y) => x.t - y.t);
}

/** 片段的動作階段和對齊用的關鍵時刻。一次一次做的動作用事件；來回的動作用計次那個量最低（往下型）或最高（往上型）的那一刻，再加上 phases（逐幀記下的階段）。
 * 來回的動作有寫 eventLabels 時（例：動力鏈的髖、肩、手），用量到的那幾個時刻（feature，從這一下開始算的秒數），對齊最早寫的那一個 */
export function clipMarks(a: ActionDef, trace: TrialTrace | null, frames: ReplayFrame[], e: RepTimes, phases: Mark[]): { marks: Mark[]; keyT: number } {
  const t0 = frames[0].t, t1 = frames[frames.length - 1].t, marks: Mark[] = [], rule = a.repRule;
  let keyT = e.t;
  if (trace) {
    const L = a.eventLabels ?? {};
    for (const [k, t] of Object.entries(trace.events)) if (t !== undefined && L[k] && t >= t0 && t <= t1) marks.push({ t, label: L[k] });
    keyT = trace.events[a.trigger?.keyEvent ?? ''] ?? trace.start;
  } else if (rule?.type === 'cycle') {
    const sign = rule.direction === 'up' ? -1 : 1;
    let best = Infinity;
    for (const f of frames) { const x = f.values?.[rule.metric]; if (x !== undefined && f.t >= e.t - e.durationMs && f.t <= e.t && sign * x < best) { best = sign * x; keyT = f.t; } }
    const at = repMarks(a, e).filter((m) => m.t >= t0 && m.t <= t1);
    if (at.length) return { marks: at, keyT: at.find((m) => m.label === Object.values(a.eventLabels!)[0])?.t ?? at[0].t };
    marks.push({ t: keyT, label: rule.direction === 'up' ? '最高點' : '最低點' });
    for (const q of phases) if (q.t >= t0 && q.t <= t1 && Math.abs(q.t - keyT) > 150 && q.label !== marks[0].label) marks.push(q);
  }
  return { marks: marks.sort((x, y) => x.t - y.t), keyT };
}

/** 某個量的曲線：時間以關鍵時刻為 0（毫秒） */
export function curve(c: Clip, metric: string): { t: number; v: number }[] {
  return c.frames.flatMap((f) => { const v = f.values?.[metric]; return v === undefined || !Number.isFinite(v) ? [] : [{ t: f.t - c.keyT, v }]; });
}

/** 時間軸上的標籤排成一列不重疊：at = 想放的中心、w = 字寬，回傳每個的左邊界。太近就往右推，超出右邊再一起往左退；真的放不下才會超出左邊 */
export function spreadLabels(items: readonly { at: number; w: number }[], width: number, gap = 8): number[] {
  const order = items.map((_, i) => i).sort((a, b) => items[a].at - items[b].at), left: number[] = items.map(() => 0);
  let edge = 2 - gap;
  for (const i of order) { left[i] = Math.max(edge + gap, items[i].at - items[i].w / 2); edge = left[i] + items[i].w; }
  edge = width - 2 + gap;
  for (const i of [...order].reverse()) { left[i] = Math.min(left[i], edge - gap - items[i].w); edge = left[i]; }
  return left;
}

/** 依時間找最近的一幀（索引） */
export function frameIndexAt(frames: { t: number }[], t: number): number {
  let best = 0;
  for (let i = 1; i < frames.length; i++) if (Math.abs(frames[i].t - t) < Math.abs(frames[best].t - t)) best = i;
  return best;
}

/** 對齊方式：關鍵時刻、開頭、或某個動作階段（例：mark:出手） */
export type Align = 'key' | 'start' | `mark:${string}`;

/** 對齊點（拍攝時間）：指定的階段這一段沒有時，退回關鍵時刻 */
export function alignPoint(c: Clip, align: Align): number {
  if (align === 'start') return c.frames[0]?.t ?? 0;
  if (align.startsWith('mark:')) { const m = c.marks.find((x) => x.label === align.slice(5)); if (m) return m.t; }
  return c.keyT;
}

/**
 * 兩段片段的共同時間軸（毫秒，0 = 對齊點）。
 * align = key：關鍵時刻對齊；start：開頭對齊；mark:階段名稱：該階段對齊。範圍取聯集，短的那一段在範圍外停在頭或尾。
 * nudge = 手動微調（逐格只動一邊時累積的位移，毫秒）
 */
export function timeline(clips: Clip[], align: Align, nudge: (c: Clip) => number = () => 0): { from: number; to: number; offset: (c: Clip) => number } {
  const offset = (c: Clip) => alignPoint(c, align) + nudge(c);
  const ok = clips.filter((c) => c.frames.length);
  if (!ok.length) return { from: 0, to: 0, offset };
  return { from: Math.min(...ok.map((c) => c.frames[0].t - offset(c))), to: Math.max(...ok.map((c) => c.frames[c.frames.length - 1].t - offset(c))), offset };
}
