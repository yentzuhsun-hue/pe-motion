// 負責：老師示範校正的計算——拿老師做的幾次標準動作，找出「標準動作也會被判錯」的檢查，
//       算出剛好讓示範通過的新門檻；放寬幅度太大的建議關掉（代表這一項在這個場地量不準）。
//       只會放寬、不會收緊：示範只能證明「這樣做是對的」，不能證明「更嚴才對」。
//       安全類檢查（膝蓋內夾、塌腰、落地直膝）一律不放寬也不建議關掉：示範沒過時只提醒老師檢查動作和鏡頭角度。
// 不負責：錄示範（ui/app.ts）、結果畫面（ui/demoDialog.ts）、儲存（ui/settings.ts）。

import { CONFIG, type ToleranceLevel } from '../config';
import { effectiveRange, type Range, type RepOutcome } from './engine';
import type { ActionDef } from './schema';

export type TuneStatus = 'ok' | 'widened' | 'off' | 'unseen' | 'safety';

export interface TuneItem {
  id: string;
  label: string;
  status: TuneStatus;
  /** 幾次示範有量到這一項 / 這一項適用的示範次數 */
  seen: number;
  applicable: number;
  /** 示範量到的最低、最高值 */
  measured?: [number, number];
  /** 原本的實際門檻（已套寬鬆度） */
  before: Range;
  /** 放寬後的實際門檻（status = widened 時） */
  after?: Range;
}

export interface TuneResult {
  attempts: number;
  items: TuneItem[];
  /** 要寫進 settings.overrides[actionId] 的值（未放寬的項目保留原值） */
  overrides: Record<string, Range>;
  /** 建議關掉的檢查 */
  disable: string[];
}

const round = (x: number) => Math.round(x * 1000) / 1000;

export function tuneFromDemo(
  action: ActionDef,
  outcomes: RepOutcome[],
  tolerance: ToleranceLevel,
  overrides: Record<string, Range> = {},
  disabled: string[] = [],
): TuneResult {
  const D = CONFIG.demo;
  const done = outcomes.filter((o) => !o.partial);
  const items: TuneItem[] = [];
  const newOv: Record<string, Range> = { ...overrides };
  const disable: string[] = [];
  const off = new Set(disabled);

  for (const c of action.checks) {
    if (off.has(c.id)) continue;
    // 只看這一項適用的示範（例：殺球才看甩臂速度）
    const appl = done.filter((o) => !c.onlyFor || (o.class !== undefined && c.onlyFor.includes(o.class)));
    const vals = appl.map((o) => o.measured?.[c.id]).filter((v): v is [number, number] => !!v);
    const before = effectiveRange(c, tolerance, overrides[c.id], action.tolerance);
    const item: TuneItem = { id: c.id, label: c.label, status: 'ok', seen: vals.length, applicable: appl.length, before };
    items.push(item);
    // 一半以上的示範都量不到：這個鏡頭位置看不清楚這一項，上課時它本來就會安靜跳過，不動它
    if (!vals.length || vals.length * 2 < appl.length) { item.status = 'unseen'; continue; }
    const lo = Math.min(...vals.map((v) => v[0]));
    const hi = Math.max(...vals.map((v) => v[1]));
    item.measured = [lo, hi];

    const base: Range = [...(overrides[c.id] ?? c.range)] as Range;
    const slack = c.slack ?? CONFIG.rules.defaultSlack;
    const margin = D.marginSlack * slack;
    const shift = [0, 0];
    if (before[0] !== null && lo < before[0]) shift[0] = before[0] - lo + margin;
    if (before[1] !== null && hi > before[1]) shift[1] = hi - before[1] + margin;
    if (!shift[0] && !shift[1]) continue;
    if (c.severity === 'safety') { item.status = 'safety'; continue; }

    const limit = (b: number | null) => Math.max(D.maxShiftSlack * slack, D.maxShiftRel * Math.abs(b ?? 0));
    if (shift[0] > limit(base[0]) || shift[1] > limit(base[1])) { item.status = 'off'; disable.push(c.id); continue; }
    if (shift[0]) base[0] = round(base[0]! - shift[0]);
    if (shift[1]) base[1] = round(base[1]! + shift[1]);
    newOv[c.id] = base;
    item.status = 'widened';
    item.after = effectiveRange(c, tolerance, base, action.tolerance);
  }
  return { attempts: done.length, items, overrides: newOv, disable };
}
