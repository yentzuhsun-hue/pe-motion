// 負責：把一次動作的結果分成「已達成／待改善／無法判定」，以及嘗試、有效辨識、達成、待改善、無法判定的計數。
// 不負責：判斷是不是這個動作（engine.ts、trial.ts）與算分數（score.ts）。
//
// 兩個問題分開回答：
//   1. 這是不是一次目標動作？（kind：recognized = 有效辨識；unconfirmed = 像，但證據不夠）
//   2. 做得好不好？（verdict）看得到的項目就判；看得到的太少、不確定是不是這個動作，才是「無法判定」。
//      - 看得到的「安全＋動作」項目有一項沒做到 → 待改善（其他項目看不看得到都一樣）。
//      - 看得到的都做到，而且看到一半以上 → 已達成。沒評到的項目另外列出來，不當作做到。
//      - 整個人都拍到了，只是動作沒做完整（幅度太小、少了一個關鍵動作）→ 待改善，但不計入次數、不給等第。
// 動作做得不標準（蹲不夠低、投完沒前傾）只影響第 2 題，不能讓這一次消失。

import { CONFIG } from '../config';
import { checkWeight, type RepScore } from './score';
import type { CheckDef } from './schema';

export type AttemptKind = 'recognized' | 'unconfirmed';
export type Verdict = 'achieved' | 'improve' | 'undetermined';

export const VERDICT_LABEL: Record<Verdict, string> = { achieved: '已達成', improve: '待改善', undetermined: '無法判定' };

/** 為什麼不能確認是這個動作 */
export type UnconfirmedReason = 'small' | 'unseen' | 'evidence';
export const REASON_LABEL: Record<UnconfirmedReason, string> = {
  small: '動作幅度太小', unseen: '關鍵部位看不清楚', evidence: '動作特徵不足',
};

/**
 * 品質判定。
 * short = 整個人都拍到了、但動作沒做完整：幅度太小，或少了一個關鍵動作（例：揮拍手沒有高過鼻子）。由引擎決定；這一下不計入次數，也不給等第。
 */
export function judge(kind: AttemptKind, score: RepScore, checks: CheckDef[], short = false): Verdict {
  if (short) return 'improve';
  if (kind !== 'recognized') return 'undetermined';
  const major = checks.filter((c) => c.severity !== 'polish');
  // 只有「細節」類檢查的動作：用全部項目
  const pool = major.length ? major : checks;
  const st = new Map(score.items.map((i) => [i.id, i.status]));
  if (pool.some((c) => st.get(c.id) === 'fail')) return 'improve';
  if (score.score === null) return 'undetermined';
  const total = pool.reduce((s, c) => s + checkWeight(c), 0);
  const seen = pool.filter((c) => st.get(c.id) === 'pass').reduce((s, c) => s + checkWeight(c), 0);
  return total > 0 && seen / total >= CONFIG.score.achievedCoverage ? 'achieved' : 'undetermined';
}

export interface AttemptCounts {
  /** 嘗試次數 = 有效辨識 + 無法確認是不是這個動作的次數（明確不是這個動作的不算） */
  attempts: number;
  /** 有效辨識次數：確認是這個動作 */
  recognized: number;
  achieved: number;
  improve: number;
  /** 無法判定 = 嘗試 − 已達成 − 待改善 */
  undetermined: number;
}

export function countAttempts(list: { kind: AttemptKind; verdict: Verdict }[]): AttemptCounts {
  const n = (f: (x: { kind: AttemptKind; verdict: Verdict }) => boolean) => list.filter(f).length;
  return {
    attempts: list.length, recognized: n((x) => x.kind === 'recognized'),
    achieved: n((x) => x.verdict === 'achieved'), improve: n((x) => x.verdict === 'improve'), undetermined: n((x) => x.verdict === 'undetermined'),
  };
}
