// 負責：老師改了某一項的門檻之後，提示句裡寫死的度數跟著換，不讓「說的」和「判斷的」互相矛盾。
// 例：深蹲「再蹲低一點，膝蓋彎到約 90 度」，老師把門檻改成 ≤ 110 度 →「再蹲低一點，膝蓋彎到 110 度以內」。
// 不負責：寬鬆度（初學／一般／進階）造成的小幅放寬——那時提示裡的「約 90 度」仍是教學目標，不改。
import type { Range } from './engine';
import type { ActionDef, CheckDef } from './schema';

/** 「（約／至少）N 度（以內／以上）」，連同前面的空白 */
const DEG = /\s*(?:約|至少)?\s*\d+(?:\.\d+)?\s*度(?:以內|以上)?/;
const n = (x: number) => String(Math.round(x * 10) / 10);

/** 把提示裡第一個「（約）N 度」換成老師的門檻；提示裡沒有度數、或門檻兩邊都沒設，原句不動 */
export function teacherCue(cue: string, r: Range): string {
  if (!DEG.test(cue)) return cue;
  const [lo, hi] = r;
  const phrase = lo !== null && hi !== null ? `${n(lo)}–${n(hi)} 度` : hi !== null ? `${n(hi)} 度以內` : lo !== null ? `至少 ${n(lo)} 度` : null;
  if (!phrase) return cue;
  // 中文和數字之間空一格（「彎到 110 度」）；接在標點後面不空（「，至少 150 度」）
  return cue.replace(DEG, (_m: string, at: number) => (at > 0 && !/[，、。：；（「]/.test(cue[at - 1]) ? ' ' : '') + phrase);
}

/** 這個動作套上老師的門檻之後的提示句（只換有被老師改過的那幾項；其他項目、判斷規則都不動） */
export function withTeacherCues(a: ActionDef, overrides: Record<string, Range> | undefined): ActionDef {
  if (!overrides || !a.checks.some((c) => overrides[c.id])) return a;
  return { ...a, checks: a.checks.map((c): CheckDef => (overrides[c.id] ? { ...c, cue: teacherCue(c.cue, overrides[c.id]) } : c)) };
}
