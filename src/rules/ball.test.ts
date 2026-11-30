// 舉球高度與球的軌跡（合成資料）
import { describe, expect, it } from 'vitest';
import setHeight from '../actions/vb_set_height.json';
import { BallTrack } from '../objects/ballTrack';
import { createEngine } from './createEngine';
import type { EngineEvent } from './engine';
import { normalizeAction, validateAction, type ActionDef } from './schema';

const SET = normalizeAction(setHeight as unknown as ActionDef);

/** 舉球：球從手上（高於鼻子 0.1 身高）往上拋到 apex，再落下；ball = undefined 代表偵測不到（例：飛出畫面） */
function toss(apex: number, opts: { outAbove?: number } = {}) {
  const eng = createEngine(SET, { tolerance: 'normal' });
  const ev: EngineEvent[] = [];
  const T0 = 1000, up = 1200; // 球從 T0 離手，1.2 秒後回到手上
  for (let t = 0; t <= 4000; t += 33) {
    let ball: number | undefined = 0.0;
    if (t >= T0 && t <= T0 + up) { const x = (t - T0) / up; ball = 0.1 + 4 * (apex - 0.1) * x * (1 - x); }
    else if (t < T0) ball = -0.1 + 0.2 * Math.max(0, (t - (T0 - 300)) / 300);
    if (opts.outAbove !== undefined && ball > opts.outAbove) ball = undefined;
    ev.push(...eng.update(t, { ball_head: ball, hand_l: 0.1, hand_r: 0.1, hands_h: t > T0 - 300 && t < T0 + 100 ? 0.1 : -0.3 }).events);
  }
  return ev.filter((e) => e.type === 'rep');
}

describe('舉球高度', () => {
  it('定義檔通過驗證', () => expect(validateAction(setHeight)).toEqual([]));
  it('球被往上舉就自動切出一次，量出最高點比出手點高多少', () => {
    const r = toss(1.1);
    expect(r).toHaveLength(1);
    const t = r[0]; if (t.type !== 'rep') throw new Error();
    expect(t.features.set_height!).toBeCloseTo(1.0, 1);
    expect(t.score.score).toBe(100);
  });
  it('舉太低：提示', () => {
    const t = toss(0.4)[0];
    expect(t.type === 'rep' && t.failed).toContain('low_set');
  });
  it('球飛出畫面上緣（沒看到真正的最高點）：舉球高度不判斷、不亂報', () => {
    const t = toss(1.5, { outAbove: 1.0 })[0];
    expect(t.type === 'rep' && t.skipped).toContain('low_set');
  });
});

describe('球的軌跡', () => {
  it('兩次偵測之間外插；太久沒看到就當作沒有球', () => {
    const b = new BallTrack();
    b.push({ x: 0.5, y: 0.5, w: 0.04, h: 0.04, score: 0.5, t: 0 });
    b.push({ x: 0.5, y: 0.4, w: 0.04, h: 0.04, score: 0.5, t: 100 });
    expect(b.at(150)!.y).toBeCloseTo(0.35);
    expect(b.at(1000)).toBeNull();
  });
});
