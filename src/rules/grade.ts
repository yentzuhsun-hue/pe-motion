// 負責：動作評等 A／B／C——每一下一個等第，一組一個等第。
// 不負責：判斷每項檢查是否通過（engine.ts、trial.ts）、已達成／待改善／無法判定（verdict.ts）、0–100 分數（score.ts）。
//
// 為什麼不用分數切等第：每個動作的檢查項目數量和權重不同，同樣「一項動作要求沒做到」，
// 弓箭步（2 項）是 50 分、蹲踞式起跑（9 項）是 85 分。用分數切，同一件事在不同動作會拿到不同等第。
// 所以看「哪一類項目沒做到、幾項」：
//   A 到位：看得到的項目全部做到。
//   B 大致做到：安全項目都做到，最多一項動作要求沒做到（細節沒做到也算 B）。
//   C 再練習：有安全項目沒做到，或兩項以上動作要求沒做到。
//   沒有等第：這一次「無法判定」（看不到、不確定是不是這個動作）——不猜；
//   動作沒做完整、不計入次數的那幾下也不給（調整站姿時的小動作會被切出來，給 C 會拉低整組）。
// 一組的等第（不用平均：平均會讓一半以上有安全問題的一組還拿 B）：
//   C：有等第的次數裡，一半以上是 C（CONFIG.grade.setCShare）。
//   A：一個 C 都沒有，而且一半以上是 A（setAShare）。安全要求一次沒做到，這組就不是 A。
//   其餘 B。
// 有等第的次數太少（不到 minReps，或不到嘗試次數的 minShare）這組不給等第。
// 這只是練習用的回饋，不是體育成績；只跟自己比，不跟別人比。

import { CONFIG } from '../config';
import type { ScoreItem } from './score';
import type { Verdict } from './verdict';

export type Grade = 'A' | 'B' | 'C';
export const GRADES: readonly Grade[] = ['A', 'B', 'C'];

/** 學生畫面上的說法（高中生看得懂、不打擊人） */
export const GRADE_LABEL: Record<Grade, string> = { A: '到位', B: '大致做到', C: '再練習' };
/** 每一下的等第是什麼意思 */
export const GRADE_REP_NOTE: Record<Grade, string> = {
  A: '看得到的要求全部做到',
  B: '還有一個地方可以更好',
  C: '安全要求沒做到，或兩個以上地方要改',
};
/** 一組的等第是什麼意思 */
export const GRADE_SET_NOTE: Record<Grade, string> = {
  A: '這組大多數都做到位',
  B: '大致做到，還有地方可以更好',
  C: '這組有一半以上要再練習',
};

/** 一下的等第。看得不夠清楚、不確定是不是這個動作（無法判定），或沒做完整、不計入次數（partial）時是 null */
export function gradeRep(verdict: Verdict, items: Pick<ScoreItem, 'severity' | 'status'>[], partial = false): Grade | null {
  if (partial || verdict === 'undetermined') return null;
  const fails = items.filter((i) => i.status === 'fail');
  if (fails.some((i) => i.severity === 'safety')) return 'C';
  const form = fails.filter((i) => i.severity === 'form').length;
  if (form >= 2) return 'C';
  return fails.length ? 'B' : 'A';
}

export type GradeCounts = Record<Grade, number>;

export function gradeCounts(list: { grade?: Grade | null }[]): GradeCounts {
  const c: GradeCounts = { A: 0, B: 0, C: 0 };
  for (const x of list) if (x.grade) c[x.grade]++;
  return c;
}

export interface SetGrade {
  /** 這組的等第；有等第的次數太少時是 null */
  grade: Grade | null;
  counts: GradeCounts;
  /** 有等第的次數 */
  graded: number;
  /** 不給等第的原因：few = 有等第的次數太少 */
  why?: 'few';
}

/**
 * 一組的等第。
 * @param attempts 這組的嘗試次數（含無法判定）
 * @param target   這組的目標次數：目標本來就少於 minReps（例：一組 2 次）時，做滿就可以給等第
 */
export function gradeSet(counts: GradeCounts, attempts: number, target = Infinity): SetGrade {
  const G = CONFIG.grade;
  const graded = counts.A + counts.B + counts.C;
  const need = Math.max(1, Math.min(G.minReps, target));
  if (graded < need || graded < attempts * G.minShare) return { grade: null, counts, graded, why: 'few' };
  const grade: Grade = counts.C >= graded * G.setCShare ? 'C' : counts.C === 0 && counts.A >= graded * G.setAShare ? 'A' : 'B';
  return { grade, counts, graded };
}

/** 「A 3・B 1・C 0」（字母和數字之間是不換行空白，折行時不會把「A」和「3」拆開） */
export function countsText(c: GradeCounts): string {
  return GRADES.map((g) => `${g}\u00a0${c[g]}`).join('・');
}
