// 負責：0–100 動作分數與扣分明細。一次動作一個分數，一組取平均。
// 不負責：判斷每項檢查是否通過（engine.ts）與畫面呈現（ui/）。
//
// 計分規則：
// - 分數 = round(100 × 通過的權重 ÷ 有評到的權重)。被跳過（看不清楚）的檢查不算在分母裡。
// - 有評到的權重不到總權重的 CONFIG.score.minCoverage，這次不給分（score = null），學生畫面上什麼都不說。
// - 每項失敗的扣分 = 100 × 該項權重 ÷ 有評到的權重，所以扣分加總 = 100 − 分數。

import { CONFIG } from '../config';
import type { CheckDef, Severity } from './schema';

export type ItemStatus = 'pass' | 'fail' | 'skipped';

export interface ScoreItem {
  id: string;
  label: string;
  severity: Severity;
  weight: number;
  status: ItemStatus;
  /** 這項扣了幾分（未四捨五入） */
  deduction: number;
}

export interface RepScore {
  /** 0–100；評到的項目太少時為 null */
  score: number | null;
  /** 有評到的權重 ÷ 總權重 */
  coverage: number;
  items: ScoreItem[];
}

export interface SetScoreItem {
  id: string;
  label: string;
  severity: Severity;
  /** 有評到這項的次數 */
  evaluated: number;
  /** 這項沒通過的次數 */
  failed: number;
  /** 平均每次扣幾分（未四捨五入）；各項加總 = 100 − 平均分數 */
  deduction: number;
}

export interface SetScore {
  score: number | null;
  /** 有分數的次數 */
  scored: number;
  items: SetScoreItem[];
}

export function checkWeight(c: CheckDef): number {
  return c.weight ?? CONFIG.score.weights[c.severity];
}

export function scoreRep(checks: CheckDef[], evaluated: Set<string>, failed: Set<string>): RepScore {
  const total = checks.reduce((s, c) => s + checkWeight(c), 0);
  const evalW = checks.filter((c) => evaluated.has(c.id)).reduce((s, c) => s + checkWeight(c), 0);
  const passW = checks.filter((c) => evaluated.has(c.id) && !failed.has(c.id)).reduce((s, c) => s + checkWeight(c), 0);
  const coverage = total > 0 ? evalW / total : 0;
  const score = evalW > 0 && coverage >= CONFIG.score.minCoverage ? Math.round((100 * passW) / evalW) : null;
  const items: ScoreItem[] = checks.map((c) => {
    const status: ItemStatus = !evaluated.has(c.id) ? 'skipped' : failed.has(c.id) ? 'fail' : 'pass';
    return {
      id: c.id, label: c.label, severity: c.severity, weight: checkWeight(c), status,
      deduction: status === 'fail' && score !== null ? (100 * checkWeight(c)) / evalW : 0,
    };
  });
  return { score, coverage, items };
}

export function summarizeSet(reps: RepScore[]): SetScore {
  const scored = reps.filter((r) => r.score !== null);
  const score = scored.length ? Math.round(scored.reduce((s, r) => s + r.score!, 0) / scored.length) : null;
  const byId = new Map<string, SetScoreItem>();
  for (const r of scored) for (const it of r.items) {
    const e = byId.get(it.id) ?? { id: it.id, label: it.label, severity: it.severity, evaluated: 0, failed: 0, deduction: 0 };
    if (it.status !== 'skipped') e.evaluated++;
    if (it.status === 'fail') e.failed++;
    e.deduction += it.deduction / scored.length;
    byId.set(it.id, e);
  }
  return { score, scored: scored.length, items: [...byId.values()] };
}
