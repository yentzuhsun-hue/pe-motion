// 舉球高度的規則（合成資料；真人影片的比對在 realVideo.test.ts，球的軌跡在 objects/ball.test.ts）
import { describe, expect, it } from 'vitest';
import squat from '../actions/squat.json';
import setHeight from '../actions/vb_set_height.json';
import { createEngine } from './createEngine';
import type { EngineEvent } from './engine';
import { normalizeAction, validateAction, type ActionDef } from './schema';

const SET = normalizeAction(setHeight as unknown as ActionDef);
type Rep = Extract<EngineEvent, { type: 'rep' }>;

/** 一球：from = 離手時球比鼻子高幾個身高，apex = 最高點，hands = 離手前後手多高 */
interface Flight { apex: number; from?: number; hands?: number }

/**
 * 一球接一球：拿著球 1 秒 → 每一球照重力（每平方秒 5.8 個身高）飛上去、落回手上，碰球 0.1 秒再推出去 → 最後接住 1 秒。
 * outAbove：球高過這裡就飛出畫面、看不到；hideTouch：碰球前後 0.15 秒被手擋住；gone：第幾球（0 起）飛出去就不見了；
 * seenFrom：離手後要飛過這個高度才看得到（被身體擋住）；shake：最高點附近那一次偵測偏高多少
 */
function play(flights: Flight[], o: { outAbove?: number; hideTouch?: boolean; gone?: number; seenFrom?: number; shake?: number } = {}): { reps: Rep[]; rejected: number } {
  const eng = createEngine(SET, { tolerance: 'normal' }), ev: EngineEvent[] = [];
  const G = 5.8, segs: { a: number; b: number; f: Flight; i: number }[] = [];
  let t0 = 1000;
  flights.forEach((f, i) => { const d = f.apex - (f.from ?? 0.1), b = t0 + 2000 * Math.sqrt((2 * d) / G); segs.push({ a: t0, b, f, i }); t0 = b + 100; });
  let prev: { t: number; v: number } | null = null;
  for (let t = 0; t <= t0 + 1000; t += 33) {
    const s = segs.find((q) => t >= q.a && t <= q.b), next = segs.find((q) => q.a > t), near = segs.find((q) => t >= q.a - 260 && t <= q.a + 130);
    const from = s?.f.from ?? next?.f.from ?? segs.at(-1)!.f.from ?? 0.1;
    let ball: number | undefined = from;
    if (s) { const x = (t - s.a) / 1000; ball = from + Math.sqrt(2 * G * (s.f.apex - from)) * x - (G * x * x) / 2; }
    if (o.outAbove !== undefined && ball > o.outAbove) ball = undefined;
    if (s && o.seenFrom !== undefined && ball !== undefined && ball < o.seenFrom) ball = undefined;
    if (s && o.shake && ball !== undefined && Math.abs(t - (s.a + s.b) / 2) < 50) ball += o.shake * (1 - Math.abs(t - (s.a + s.b) / 2) / 50);
    if (o.hideTouch && segs.some((q) => Math.abs(t - q.a) < 150 || Math.abs(t - q.b) < 150)) ball = undefined;
    if (o.gone !== undefined && s?.i === o.gone && t > s.a + 250) ball = undefined;
    const hands = near ? near.f.hands ?? 0.1 : -0.1;
    const ballV = ball !== undefined && prev && t - prev.t < 40 ? ((ball - prev.v) * 1000) / (t - prev.t) : undefined;
    prev = ball === undefined ? null : { t, v: ball };
    ev.push(...eng.update(t, { ball_head: ball, ball_v: ballV, hand_l: hands, hand_r: hands, hands_h: hands }).events);
  }
  return { reps: ev.filter((e): e is Rep => e.type === 'rep'), rejected: ev.filter((e) => (e as { type: string }).type === 'rejected').length };
}

describe('舉球高度', () => {
  it('定義檔通過驗證；寫錯的會擋下來', () => {
    expect(validateAction(setHeight)).toEqual([]);
    const bad = (t: object, needs: object = {}) => validateAction({ ...setHeight, needs: { ...setHeight.needs, ...needs }, trigger: { ...setHeight.trigger, ...t } }).join();
    expect(bad({ orEnd: 'nope' })).toMatch(/orEnd nope/);
    expect(bad({ restartMs: 0 })).toMatch(/restartMs/);
    expect(bad({ endPlusMs: 200 }), '下一次已經開始了，不能再等').toMatch(/restartMs/);
    expect(bad({}, { objects: undefined })).toMatch(/ballAbove/);
    expect(validateAction({ ...squat, needs: { overheadBall: true } }).join()).toMatch(/overheadBall/);
  });
  it('球被往上舉就自動切出一次，量出最高點比出手點高多少', () => {
    const { reps } = play([{ apex: 1.1 }]);
    expect(reps).toHaveLength(1);
    expect(reps[0].features.set_height!).toBeCloseTo(1.0, 1);
    expect(reps[0].score.score).toBe(100);
  });
  it('舉太低：提示', () => expect(play([{ apex: 0.45 }]).reps[0].failed).toContain('low_set'));
  it('球飛出畫面上緣（沒看到真正的最高點）：照樣算一次，舉球高度不判斷、不亂報', () => {
    const { reps } = play([{ apex: 1.5 }], { outAbove: 1.0 });
    expect(reps).toHaveLength(1);
    expect(reps[0].skipped).toContain('low_set');
    expect(reps[0].features.set_height).toBeUndefined();
  });
  it('連續舉 8 次就是 8 次；碰球那一下被手擋住也一樣。2.1.0 每一次要等 2.8 秒，連續舉會漏掉一半以上', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ apex: 0.9 + (i % 3) * 0.2 }));
    expect(play(many).reps).toHaveLength(8);
    expect(play(many, { hideTouch: true }).reps).toHaveLength(8);
    expect(play(many, { outAbove: 1.0 }).reps).toHaveLength(8);
  });
  it('從腰前自己拋球不是舉球：一路看得到球、或球過了頭才看到，都不算', () => {
    expect(play([{ apex: 0.9, from: -0.4, hands: -0.4 }]).reps).toHaveLength(0);
    const late = play([{ apex: 0.9, from: -0.4, hands: -0.4 }], { seenFrom: 0 });
    expect(late.reps).toHaveLength(0);
    expect(late.rejected, '有切出來，但手太低').toBe(1);
  });
  it('球在手上輕輕彈一下（不到 0.25 個身高）不算', () => expect(play([{ apex: 0.25 }, { apex: 0.2 }]).reps).toHaveLength(0));
  it('最高點附近球框跳一下：不會被當成又推了一次', () => {
    const { reps } = play([{ apex: 1.0 }, { apex: 1.2 }, { apex: 1.0 }], { shake: 0.15 });
    expect(reps).toHaveLength(3);
  });
  it('有一球飛出去就沒再看到：下一次碰球就算那一次結束，後面的都不會漏', () => {
    const { reps } = play([{ apex: 1.1 }, { apex: 1.3 }, { apex: 1.1 }, { apex: 1.1 }], { gone: 1 });
    expect(reps).toHaveLength(4);
    expect(reps[1].skipped).toContain('low_set');
    expect(reps[2].features.set_height!).toBeCloseTo(1.0, 1);
    expect(reps[3].features.set_height!).toBeCloseTo(1.0, 1);
  });
});
