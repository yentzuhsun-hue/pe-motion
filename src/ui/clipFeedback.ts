// 負責：重看一次片段時，把「這一次做得怎樣」說具體，順序固定：
//       做得好（最多兩句，其他合成一句）→ 最需要改善的一項 → 下一次怎麼做 → 量到多少、目標多少；
//       人沒有整個拍進畫面時，說手機怎麼放；其他沒做到的項目排在最後（一次只專心改一項）。
// 文字來源：動作定義裡每項檢查的 label、cue、praise（老師看得到、可以改），加上拍攝位置的固定句子（framing.ts）。
// 不負責：判定（引擎已經判完，存在片段裡）、畫面（analysis.ts）。
// 學生畫面不出現「推估」「信心」「偵測失敗」「看不清楚」。結果只看拍得到的項目，所以沒評到的（細節類除外）要寫出來，不能讓人以為也做到了。
import { gapText, isGap } from './chainTimes';
import type { Clip } from './clips';
import { FRAMING_TEXT, framingIssues } from './framing';
import { atFloor, REP_NUMBER } from './repNumbers';
import { rangeText, unitOf } from './units';
import { needsStanding, SEVERITY_RANK, VIEW_LABEL, type ActionDef, type CheckDef, type Severity } from '../rules/schema';

export interface FeedbackLine {
  /** focus = 最需要改善的那一項、fail = 其他沒做到的、pass = 做到了、framing = 手機的位置、none = 這一次沒有結果、unseen = 沒評到的 */
  kind: 'focus' | 'fail' | 'pass' | 'framing' | 'none' | 'unseen';
  /** 顏色與圖示：safety／form／polish = 沒做到（依嚴重程度），good = 做到了，info = 拍攝位置或沒有結果 */
  tone: Severity | 'good' | 'info';
  title: string;
  text: string;
  /** 量到多少、目標多少（小字） */
  detail?: string;
}

/** 無法判定時給學生的一句話（不用「看不清楚」這類字）；view = 拍攝方向（例：斜 45 度） */
const NO_RESULT = (reason: string, view: string): string => ({
  small: '動作再做完整一點，系統才會給結果。',
  unseen: `${view}站、整個人都在畫面裡，系統才會給結果。`,
  evidence: '照動作要點完整做一次，系統才會給結果。',
}[reason] ?? `能評的項目太少：${view}站、整個人都在畫面裡，再做一次。`);

/** 值的寫法：有寫在報告欄位的用那裡的單位與小數位，角度取整數，其他兩位 */
function valueText(a: ActionDef, c: CheckDef, v: number): { v: string; unit: string } {
  const rf = c.feature ? a.reportFields?.find((r) => r.feature === c.feature) : undefined;
  const unit = rf ? (rf.unit === '°' ? '°' : rf.unit ? ` ${rf.unit}` : '') : unitOf(a, c);
  const digits = rf?.digits ?? (unit === '°' ? 0 : 2);
  // 量到底的角度（深蹲最低只給到 45 度）：寫「≤ 45°」，不裝成剛好 45 度
  const rn = REP_NUMBER[a.id], low = rn && rn.feature === c.feature && atFloor(v, rn);
  return { v: `${low ? '≤ ' : ''}${Number(v.toFixed(digits))}`, unit };
}

/** 沒評到的項目：拍的角度看不到的，和還沒看過這個人站直、量不到蹲多深的，下一次要做的事不一樣，分開寫 */
export function unseenNotes(a: ActionDef, checks: CheckDef[]): { title: string; text: string }[] {
  const names = (l: CheckDef[]) => l.map((c) => c.label).join('、'), stand = checks.filter((c) => needsStanding(a, c)), angle = checks.filter((c) => !stand.includes(c));
  return [
    ...(angle.length ? [{ title: '這個角度沒評到', text: `${names(angle)}。想看這${angle.length > 1 ? '幾' : ''}項：${VIEW_LABEL[a.view]}站、全身入鏡。` }] : []),
    ...(stand.length ? [{ title: '還沒評到', text: `${names(stand)}。想看這項：先站直停一下，再往下蹲。` }] : []),
  ];
}

/** 做得好最多列幾句（其他合成「另外 N 項也做到了」），重看時字不要太多 */
const MAX_PRAISE = 2;

export function clipFeedback(a: ActionDef, clip: Pick<Clip, 'verdict' | 'checks' | 'reason' | 'frames' | 'keyT' | 'skipped'>): FeedbackLine[] {
  const byId = new Map(a.checks.map((c) => [c.id, c]));
  const items = (clip.checks ?? []).map((x) => ({ x, c: byId.get(x.id) })).filter((y): y is { x: NonNullable<Clip['checks']>[number]; c: CheckDef } => !!y.c);
  const detail = (c: CheckDef, value: number | undefined, range: [number | null, number | null], fail: boolean) => {
    if (value === undefined) return undefined;
    if (isGap(a.id, c.feature)) return `這一次${gapText(value)}${fail && range[0] !== null ? `，目標晚 ${Number(range[0].toFixed(2))} 秒以上` : ''}`;
    const { v, unit } = valueText(a, c, value);
    if (fail) return `這一次 ${v}${unit}，目標 ${rangeText(range, unit)}`;
    // 做到的項目：沒有單位的比值（例：膝寬比 1.27）對學生沒有意義，不寫
    return unit ? `這一次 ${v}${unit}` : undefined;
  };
  const lines: FeedbackLine[] = [];
  // 沒做到的：最嚴重的在前
  const fails = clip.verdict === 'undetermined' ? [] : items.filter((y) => y.x.status === 'fail').sort((p, q) => SEVERITY_RANK[p.c.severity] - SEVERITY_RANK[q.c.severity]);
  if (clip.verdict === 'undetermined' && !fails.length) lines.push({ kind: 'none', tone: 'info', title: '這一次沒有結果', text: clip.reason === 'evidence' && a.identify?.hint ? `${a.identify.hint}，系統才會給結果。` : NO_RESULT(clip.reason ?? '', VIEW_LABEL[a.view]) });
  // 1. 做得好：先說（檢查名稱寫的是問題「助跑步數不足」，所以不當標題，只說稱讚的話）；優先的在前，最多兩句
  if (clip.verdict !== 'undetermined') {
    const passes = items.filter((y) => y.x.status === 'pass').sort((p, q) => SEVERITY_RANK[p.c.severity] - SEVERITY_RANK[q.c.severity]);
    for (const { x, c } of passes.slice(0, MAX_PRAISE)) lines.push({ kind: 'pass', tone: 'good', title: '', text: c.praise ?? `沒有「${c.label}」的問題`, detail: detail(c, x.value, x.range, false) });
    if (passes.length > MAX_PRAISE) lines.push({ kind: 'pass', tone: 'good', title: '', text: `另外 ${passes.length - MAX_PRAISE} 項也做到了` });
  }
  // 2–4. 最需要改善的一項：名稱、下一次怎麼做、量到多少和目標
  const [worst, ...rest] = fails;
  if (worst) lines.push({ kind: 'focus', tone: worst.c.severity, title: worst.c.label, text: worst.c.cue, detail: detail(worst.c, worst.x.value, worst.x.range, true) });
  const unseen = clip.verdict === 'undetermined' ? [] : a.checks.filter((c) => c.severity !== 'polish' && clip.skipped?.includes(c.id));
  for (const n of unseenNotes(a, unseen)) lines.push({ kind: 'unseen', tone: 'info', ...n });
  // 拍攝位置：下一次拍的時候手機怎麼放（拍不好，結果也不準）
  for (const f of framingIssues(clip.frames, a, clip.keyT)) lines.push({ kind: 'framing', tone: 'info', title: '手機的位置', text: FRAMING_TEXT[f.issue] });
  // 其他沒做到的：放最後，一次只專心改一項
  for (const { x, c } of rest) lines.push({ kind: 'fail', tone: c.severity, title: c.label, text: c.cue, detail: detail(c, x.value, x.range, true) });
  return lines;
}

/** 清單裡一項的上緣、下緣：畫面上的位置，從清單最上面算起（像素） */
export interface LineBox { top: number; bottom: number }

/**
 * 建議放不下要捲的時候，清單停在哪個高度、還有幾項沒露出來；全部放得下是 null。
 * 停在完整的一項下面，不會露出半行字或半個圖示；最上面那一項（手機上是「最需要改善」）一定看得完整，給的高度不夠就加高。
 */
export function fitLines(lines: LineBox[], room: number): { height: number; hidden: number } | null {
  if (lines.every((l) => l.bottom <= room + 0.5)) return null;
  const first = Math.min(...lines.map((l) => l.top));
  // 寬的畫面一排有好幾項：最上面那一排一起算
  const must = Math.max(...lines.filter((l) => l.top < first + 1).map((l) => l.bottom));
  const height = Math.max(must, ...lines.map((l) => l.bottom).filter((b) => b <= room + 0.5));
  return { height, hidden: lines.filter((l) => l.bottom > height + 0.5).length };
}
