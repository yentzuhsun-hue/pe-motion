// 往上型動作看「相對變化」（repRule.relative）：手臂不用放到固定的低點也數得到。數值是合成的，只驗證切次的邏輯，不代表真人準確度。
import { describe, expect, it } from 'vitest';
import { createEngine } from './createEngine';
import { normalizeAction, validateAction, type ActionDef } from './schema';
import bump from '../actions/volleyball_bump.json';

const act = normalizeAction(bump as unknown as ActionDef);
/** 依序走過這些手臂角度，每段 0.4 秒、每秒 25 張 */
function play(arms: number[], extra: Record<string, number> = {}) {
  const eng = createEngine(act, { tolerance: 'normal' });
  let t = 1000, last = eng.update(t, {});
  const phases: string[] = [];
  for (let i = 1; i < arms.length; i++) for (let k = 1; k <= 10; k++) {
    t += 40;
    last = eng.update(t, { arm: arms[i - 1] + ((arms[i] - arms[i - 1]) * k) / 10, elbow: 165, hands_gap: 0.2, knee: 130, trunk: 15, ...extra });
    if (phases.at(-1) !== last.phase) phases.push(last.phase);
  }
  return { n: last.counts.recognized, c: last.counts, phases };
}

describe('相對變化切次：低手傳球', () => {
  it('手臂一直伸在前面（最低 60 度）連續墊 3 下 → 3 下，階段會回到「準備」', () => {
    const r = play([75, 60, 90, 60, 88, 62, 92, 60]);
    expect(r.n).toBe(3);
    expect(r.phases.filter((p) => p === 'ready').length).toBeGreaterThanOrEqual(3);
  });
  it('每次都把手放到身體旁邊，一樣數得到', () => expect(play([20, 85, 20, 85, 20]).n).toBe(2));
  it('準備時手慢慢往前伸到 60 度、停住，再墊 1 下 → 1 下', () => expect(play([10, 60, 60, 60, 88, 60]).n).toBe(1));
  it('手舉在上面上下晃 20 度，不會多算', () => expect(play([75, 60, 130, 112, 130, 112, 130, 60]).n).toBe(1));
  it('準備時手上下晃 10 度，不算', () => expect(play([75, 60, 70, 60, 70, 60, 70, 60]).c.attempts).toBe(0));
  it('手肘彎著、雙手分開（像在胸前揮手）→ 算嘗試，不算有效', () => {
    const r = play([75, 60, 95, 60], { elbow: 85, hands_gap: 1 });
    expect(r.c.attempts).toBe(1); expect(r.n).toBe(0);
  });
  it('寫錯會擋下來：階段不存在、幅度是 0', () => {
    const bad = (rel: object) => validateAction({ ...act, repRule: { ...act.repRule, relative: rel } } as ActionDef).join();
    expect(bad({ rise: 15, fall: 10, phases: ['ready', 'swing', 'nope'] })).toContain('nope');
    expect(bad({ rise: 0, fall: 10, phases: ['ready', 'swing', 'contact'] })).toContain('大於 0');
  });
});
