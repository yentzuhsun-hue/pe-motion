// 已達成／待改善／無法判定，與嘗試、有效辨識的計數
import { describe, expect, it } from 'vitest';
import squat from '../actions/squat.json';
import { ruleKey } from './ruleKey';
import type { ActionDef } from './schema';
import { scoreRep } from './score';
import { countAttempts, judge } from './verdict';

const A = squat as unknown as ActionDef, ids = A.checks.map((c) => c.id);
const j = (seen: string[], failed: string[] = [], kind: 'recognized' | 'unconfirmed' = 'recognized') => judge(kind, scoreRep(A.checks, new Set(seen), new Set(failed)), A.checks);

describe('判定', () => {
  it('全部看得清楚而且都做到：已達成；有一項沒做到：待改善', () => {
    expect(j(ids)).toBe('achieved');
    expect(j(ids, ['depth'])).toBe('improve');
  });
  it('照看得到的項目判：看到一半以上而且都做到就是達成，不到一半才是無法判定', () => {
    // 只算「安全＋動作」：膝蓋內夾 30、前傾 20、深度 20；左右不對稱是「細節」，看不看得到都不影響
    expect(j(['depth', 'asymmetry'])).toBe('undetermined');
    expect(j(['trunk_lean', 'depth'])).toBe('achieved');              // 40 / 70：側面拍看不到兩邊膝蓋，照看得到的判（沒評到的另外寫出來）
    expect(j(['trunk_lean', 'depth'], ['depth'])).toBe('improve');
    expect(j(['depth'], ['depth'])).toBe('improve');                  // 20 / 70：看得到的那一項沒做到，不需要看到其他項目才能說
    expect(j(['knee_valgus', 'depth', 'trunk_lean'])).toBe('achieved'); // 70 / 70
  });
  it('不能確認是這個動作：無法判定，不管項目過不過', () => expect(j(ids, [], 'unconfirmed')).toBe('undetermined'));
  it('整個人都拍到了、只是沒做完整：待改善', () => expect(judge('unconfirmed', scoreRep(A.checks, new Set(ids), new Set()), A.checks, true)).toBe('improve'));
  it('只有「細節」沒做到：仍然是已達成', () => {
    const checks = A.checks.map((c) => (c.id === 'depth' ? { ...c, severity: 'polish' as const } : c));
    expect(judge('recognized', scoreRep(checks, new Set(ids), new Set(['depth'])), checks)).toBe('achieved');
  });
  it('嘗試 = 有效 + 無法確認；無法判定 = 嘗試 − 達成 − 待改善', () => {
    const c = countAttempts([{ kind: 'recognized', verdict: 'achieved' }, { kind: 'recognized', verdict: 'improve' }, { kind: 'recognized', verdict: 'undetermined' }, { kind: 'unconfirmed', verdict: 'undetermined' }]);
    expect(c).toEqual({ attempts: 4, recognized: 3, achieved: 1, improve: 1, undetermined: 2 });
  });
});

describe('規則指紋', () => {
  const base = { tolerance: 'normal' as const, overrides: {}, disabled: [], minConfidence: 0.65 };
  it('換寬鬆度、改門檻、關掉檢查、改規則版本，指紋都不同；寫成和預設一樣的門檻不算改', () => {
    const k = ruleKey(A, base);
    expect(ruleKey(A, { ...base, tolerance: 'beginner' })).not.toBe(k);
    expect(ruleKey(A, { ...base, overrides: { depth: [null, 110] } })).not.toBe(k);
    expect(ruleKey(A, { ...base, disabled: ['asymmetry'] })).not.toBe(k);
    expect(ruleKey({ ...A, ruleVersion: '9' }, base)).not.toBe(k);
    expect(ruleKey(A, base, 'full'), '不同姿態模型').not.toBe(k);
    expect(ruleKey(A, { ...base, overrides: { depth: [null, 100] } })).toBe(k);
  });
});

describe('每個動作的「身分條件」不能偷用品質門檻', () => {
  const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
  it.each(Object.values(ALL).map((a) => [a.id, a] as const))('%s：身分條件比品質門檻寬', (_id, a) => {
    const reqs = [...(a.repRule?.type === 'cycle' ? a.repRule.requires ?? [] : []), ...(a.trigger?.accept ?? [])];
    for (const q of reqs) for (const c of a.checks.filter((x) => x.feature === q.feature)) {
      // 同一個量又當身分、又當品質時，身分範圍必須包住品質範圍，做不好才不會消失
      if (q.range[0] !== null) expect(c.range[0], `${a.id} ${c.id}`).toBeGreaterThan(q.range[0]);
      if (q.range[1] !== null) expect(c.range[1], `${a.id} ${c.id}`).toBeLessThan(q.range[1]);
    }
    const r = a.repRule;
    if (r?.type === 'cycle') for (const c of a.checks) {
      const f = c.feature ? a.features?.[c.feature] : undefined;
      if (!f || !('metric' in f) || f.metric !== r.metric) continue;
      if (r.direction !== 'up' && c.range[1] !== null) expect(r.enterBelow, `${a.id} 計次門檻要比品質門檻寬`).toBeGreaterThan(c.range[1] + 10);
    }
    expect(a.ruleVersion).toBeTruthy();
  });
});
