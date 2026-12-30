// 評等規則的單元測試。能證明的：等第照 grade.ts 寫的規則算、每個動作同一種錯拿到同一個等第、和「無法判定」一致。
// 不能證明的：A／B／C 和老師打的等第一致（沒有老師評分可比），也不代表動作品質判定有科學效度。
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { countsText, gradeCounts, gradeRep, gradeSet, GRADE_LABEL, GRADE_REP_NOTE, GRADE_SET_NOTE, type Grade } from './grade';
import { RuleEngine } from './engine';
import { normalizeAction, type ActionDef, type CheckDef } from './schema';
import { scoreRep } from './score';
import { judge, type Verdict } from './verdict';

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const ACTIONS = Object.values(ALL).map((a) => normalizeAction(a));
const act = (id: string) => ACTIONS.find((a) => a.id === id)!;

/** 用真的動作定義算一下：全部評到，failed 這幾項沒做到 */
function repOf(checks: CheckDef[], failed: string[]): { verdict: Verdict; grade: Grade | null } {
  const score = scoreRep(checks, new Set(checks.map((c) => c.id)), new Set(failed));
  const verdict = judge('recognized', score, checks);
  return { verdict, grade: gradeRep(verdict, score.items) };
}

describe('每一下的等第', () => {
  const it2 = (severity: 'safety' | 'form' | 'polish', status: 'pass' | 'fail' | 'skipped' = 'fail') => ({ severity, status });

  it('無法判定不給等第', () => {
    expect(gradeRep('undetermined', [])).toBeNull();
    expect(gradeRep('undetermined', [it2('safety')])).toBeNull();
  });

  it('看得到的全部做到 → A；看不到（跳過）的項目不算錯', () => {
    expect(gradeRep('achieved', [it2('safety', 'pass'), it2('form', 'pass'), it2('polish', 'skipped')])).toBe('A');
  });

  it('只有細節沒做到 → B；一項動作要求沒做到 → B', () => {
    expect(gradeRep('achieved', [it2('form', 'pass'), it2('polish')])).toBe('B');
    expect(gradeRep('achieved', [it2('form', 'pass'), it2('polish'), it2('polish')])).toBe('B');
    expect(gradeRep('improve', [it2('form'), it2('form', 'pass'), it2('polish')])).toBe('B');
  });

  it('安全項目沒做到 → C（其他都做到也是）；兩項動作要求沒做到 → C', () => {
    expect(gradeRep('improve', [it2('safety'), it2('form', 'pass'), it2('polish', 'pass')])).toBe('C');
    expect(gradeRep('improve', [it2('form'), it2('form')])).toBe('C');
  });

  it('每個動作：全部做到是 A、只錯一項細節或一項動作要求是 B、錯一項安全是 C（同一種錯，不同動作同一個等第）', () => {
    expect(ACTIONS.length).toBe(29);
    for (const a of ACTIONS) {
      expect(repOf(a.checks, []), a.id).toEqual({ verdict: 'achieved', grade: 'A' });
      for (const c of a.checks) {
        const want = c.severity === 'safety' ? 'C' : 'B';
        expect(repOf(a.checks, [c.id]).grade, `${a.id}・${c.id}`).toBe(want);
      }
    }
  });

  it('等第和「已達成／待改善」對得起來：已達成只會是 A 或 B，安全沒做到一定不是已達成', () => {
    for (const a of ACTIONS) for (const c of a.checks) {
      const r = repOf(a.checks, [c.id]);
      if (r.verdict === 'achieved') expect(['A', 'B']).toContain(r.grade);
      if (c.severity === 'safety') expect(r.verdict).toBe('improve');
    }
  });

  it('深蹲：膝蓋內夾（安全）→ C；蹲不夠低（動作）→ B；蹲不夠低又前傾 → C', () => {
    const sq = act('squat');
    expect(repOf(sq.checks, ['knee_valgus']).grade).toBe('C');
    expect(repOf(sq.checks, ['depth']).grade).toBe('B');
    expect(repOf(sq.checks, ['depth', 'trunk_lean']).grade).toBe('C');
  });
});

describe('一組的等第', () => {
  const c = (A: number, B: number, C: number) => ({ A, B, C });

  it('一半以上是 C → C；沒有 C 而且一半以上是 A → A；其餘 B', () => {
    expect(CONFIG.grade).toMatchObject({ setCShare: 0.5, setAShare: 0.5 });
    expect(gradeSet(c(3, 0, 0), 3).grade).toBe('A');
    expect(gradeSet(c(2, 2, 0), 4).grade).toBe('A'); // 剛好一半是 A
    expect(gradeSet(c(1, 2, 0), 3).grade).toBe('B');
    expect(gradeSet(c(9, 0, 1), 10).grade).toBe('B'); // 有一下安全沒做到：這組不是 A
    expect(gradeSet(c(0, 3, 0), 3).grade).toBe('B');
    expect(gradeSet(c(2, 1, 1), 4).grade).toBe('B');
    expect(gradeSet(c(0, 2, 2), 4).grade).toBe('C'); // 剛好一半是 C
    expect(gradeSet(c(4, 2, 7), 16).grade).toBe('C'); // 棒式真人影片：13 秒裡 7 秒塌腰（平均算會是 B）
  });

  it('有等第的次數不到 3 下、或不到嘗試次數的一半：不給等第', () => {
    expect(gradeSet(c(2, 0, 0), 2)).toMatchObject({ grade: null, why: 'few', graded: 2 });
    expect(gradeSet(c(3, 0, 0), 7)).toMatchObject({ grade: null, why: 'few' });
    expect(gradeSet(c(3, 0, 0), 6).grade).toBe('A'); // 剛好一半
    expect(gradeSet(c(0, 0, 0), 0).grade).toBeNull();
  });

  it('目標本來就少於 3 下（例：一組 2 次）：做滿就給等第', () => {
    expect(gradeSet(c(1, 1, 0), 2, 2).grade).toBe('A');
    expect(gradeSet(c(1, 0, 0), 2, 2).grade).toBeNull(); // 另一下無法判定：有等第的只有 1 下，不到目標的 2 下
  });

  it('文字', () => {
    expect(countsText(c(3, 1, 0))).toBe('A\u00a03・B\u00a01・C\u00a00');
    expect(gradeCounts([{ grade: 'A' }, { grade: null }, { grade: 'C' }, {}])).toEqual(c(1, 0, 1));
  });
});

describe('引擎：每一下帶等第，FrameResult 有這組的等第統計', () => {
  const SQUAT = act('squat');
  /** 一次深蹲：170 → minAngle → 170（和 engine.test.ts 一樣的合成膝角） */
  const repSeq = (minAngle: number, n = 40) => Array.from({ length: n }, (_, i) => 170 - (170 - minAngle) * (1 - Math.cos((2 * Math.PI * i) / n)) / 2).concat([170, 170]);

  it('只有算次數、判得出來的有等第；沒做完整的那一下是待改善、沒有等第；蹲不夠低是 B', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    const seq = [170, ...repSeq(85), ...repSeq(112), ...repSeq(125, 70)];
    let last;
    const reps: (Grade | null)[] = [];
    seq.forEach((k, i) => {
      last = eng.update(i * 33, { knee: k, knee_h: k, knee_l: k, knee_r: k, knee_diff: 0, trunk: 20, knee_width: 1.0 });
      for (const e of last.events) if (e.type === 'rep' || e.type === 'partial') reps.push(e.grade);
    });
    const g = last!.grades, n = last!.counts;
    expect(n.attempts).toBe(3);
    expect(n).toMatchObject({ recognized: 2, improve: 2, undetermined: 0 });
    expect(g.A + g.B + g.C).toBe(2);
    expect(reps).toEqual(['A', 'B', null]);
    eng.reset();
    expect(eng.update(99_999, {}).grades).toEqual({ A: 0, B: 0, C: 0 });
  });
});

describe('學生畫面用字', () => {
  it('不出現推估、信心、偵測失敗等字', () => {
    const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];
    const all = [...Object.values(GRADE_LABEL), ...Object.values(GRADE_REP_NOTE), ...Object.values(GRADE_SET_NOTE)].join('');
    for (const w of BANNED) expect(all).not.toContain(w);
  });
});
