// 往上型動作看「相對變化」（repRule.relative）：手臂不用放到固定的低點也數得到。數值是合成的，只驗證切次的邏輯，不代表真人準確度。
import { describe, expect, it } from 'vitest';
import { createEngine } from './createEngine';
import { normalizeAction, validateAction, type ActionDef } from './schema';
import bump from '../actions/volleyball_bump.json';
import volleySet from '../actions/volleyball_set.json';
import forehand from '../actions/tt_forehand.json';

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

describe('相對變化切次：上手傳球', () => {
  const setDef = normalizeAction(volleySet as unknown as ActionDef);
  it('權重的個數和量的個數不一樣，會擋下來', () => {
    const bad = { ...setDef, metrics: { ...setDef.metrics, push: { ...setDef.metrics.push, weights: [1] } } } as ActionDef;
    expect(validateAction(bad).join()).toContain('weights');
    expect(validateAction(setDef)).toEqual([]);
  });
  const [wHand, wElbow] = (volleySet.metrics.push as { weights: number[] }).weights;
  /** 手抬得越高，手肘張得越開：離鼻子 10 公分以下 115 度，35 公分以上 160 度 */
  const bend = (h: number) => 115 + 45 * Math.min(1, Math.max(0, (h - 0.1) / 0.25));
  /** 依序走過這些「雙手比鼻子高多少」（公尺），每段 0.4 秒、每秒 25 張 */
  function sets(heights: number[], extra: Record<string, number> = {}, elbowOf = bend) {
    const eng = createEngine(setDef, { tolerance: 'normal' });
    let t = 1000, last = eng.update(t, {});
    const phases: string[] = [];
    for (let i = 1; i < heights.length; i++) for (let k = 1; k <= 10; k++) {
      t += 40;
      const h = heights[i - 1] + ((heights[i] - heights[i - 1]) * k) / 10;
      const elbow = elbowOf(h);
      last = eng.update(t, { hands_h: h, hands_low: h - 0.02, hand_level: 0.03, elbow, elbow_lo: elbow, elbow_avg: elbow, push: h * wHand + elbow * wElbow, knee: h > 0.25 ? 170 : 140, hands_d: 0.3, trunk: 10, ...extra });
      if (phases.at(-1) !== last.phase) phases.push(last.phase);
    }
    return { n: last.counts.recognized, c: last.counts, phases };
  }
  it('每傳一下手就放回身體旁邊：傳 3 下 → 3 下', () => expect(sets([-0.55, 0.38, -0.55, 0.38, -0.55, 0.38, -0.55]).n).toBe(3));
  it('連續自傳，手一直舉在頭上，只彎手肘接球再推：傳 4 下 → 4 下，階段會回到「準備」', () => {
    const r = sets([0.35, 0.08, 0.38, 0.1, 0.36, 0.08, 0.4, 0.1, 0.38, -0.55]);
    expect(r.n).toBe(4);
    expect(r.phases.filter((p) => p === 'ready').length).toBeGreaterThanOrEqual(4);
  });
  it('第一下從身體旁邊舉上來，後面手都沒放下：傳 3 下 → 3 下，不會全部黏成 1 下', () => expect(sets([-0.55, 0.38, 0.1, 0.38, 0.1, 0.38, -0.55]).n).toBe(3));
  // 1962 年教學片的 4 號選手：手只抬高 9 公分，但手肘從 118 度推到 160 度，球真的傳出去了
  it('手只抬高 9 公分、手肘推直：算 1 下；手肘沒有張開、只是手上下晃：不算', () => {
    const small = [0.25, 0.16, 0.25, 0.16, 0.25, 0.16];
    expect(sets(small, {}, (h) => 118 + ((h - 0.16) / 0.09) * 42).n).toBe(2);
    expect(sets(small, {}, () => 118).c.attempts).toBe(0);
  });
  it('只舉一隻手（另一手垂著）、雙手張得很開，都不算有效', () => {
    expect(sets([-0.3, 0.1, -0.3], { hands_low: -0.5 }).n).toBe(0);
    expect(sets([-0.55, 0.38, -0.55], { hands_d: 0.9 }).n).toBe(0);
  });
});

describe('相對變化切次：桌球正手', () => {
  const def = normalizeAction(forehand as unknown as ActionDef);
  /** 持拍手比肩膀高多少（公尺），依序走過；每段 [到哪裡, 幾秒]，每秒 25 張 */
  function strokes(path: [number, number][], extra: Record<string, number> = {}) {
    const eng = createEngine(def, { tolerance: 'normal' });
    let t = 1000, last = eng.update(t, {}), from = -0.45;
    const failed: string[] = [];
    for (const [to, sec] of path) {
      const n = Math.round(sec * 25);
      for (let k = 1; k <= n; k++) {
        t += 40;
        const lift = from + ((to - from) * k) / n;
        last = eng.update(t, { lift, finish_h: lift - 0.22, elbow: 100, knee: 150, off_h: -0.3, trunk: 15, ...extra });
        for (const e of last.events) if (e.type === 'rep') failed.push(...e.failed);
      }
      from = to;
    }
    return { n: last.counts.recognized, failed };
  }
  const one: [number, number][] = [[-0.45, 0.3], [0, 0.25], [-0.45, 0.6]];
  it('揮 3 下 → 3 下；收拍時兩隻手靠在一起也照樣算（以前規定要分開 12 公分，真人影片因此漏掉 50 下）', () => {
    expect(strokes([...one, ...one, ...one], { gap: 0.03 }).n).toBe(3);
  });
  it('打完球拍一直舉著 8 秒，手放下的時候才算這 1 下', () => {
    const held: [number, number][] = [[-0.45, 0.3], [0, 0.25], [0, 8]];
    expect(strokes(held).n).toBe(0);
    expect(strokes([...held, [-0.45, 0.6]]).n).toBe(1);
  });
  it('收拍時手腕到肩膀的高度（球拍在臉前面）不提醒；手停在肩膀下面 15 公分才說收拍太低', () => {
    expect(strokes(one).failed).not.toContain('finish');
    expect(strokes([[-0.45, 0.3], [-0.15, 0.25], [-0.45, 0.6]]).failed).toContain('finish');
  });
});
