// 里程碑 6：上籃、運球、羽球頭頂擊球（合成資料）
import { describe, expect, it } from 'vitest';
import layup from '../actions/bb_layup.json';
import dribble from '../actions/bb_dribble.json';
import overhead from '../actions/bd_overhead.json';
import { createEngine } from './createEngine';
import { RuleEngine, type EngineEvent } from './engine';
import { layupSeries, swingSeries, type LayupPlan } from './fixtures/jumpSeries';
import { rng } from './fixtures/squatPose';
import { normalizeAction, validateAction, type ActionDef } from './schema';
import { TrialEngine } from './trial';

const LAYUP = normalizeAction(layup as unknown as ActionDef);
const DRIBBLE = dribble as unknown as ActionDef;
const OVERHEAD = normalizeAction(overhead as unknown as ActionDef);

function runTrial(a: ActionDef, frames: { t: number; values: Record<string, number | undefined> }[], eng = createEngine(a, { tolerance: 'normal', hand: 'right' })) {
  const events: EngineEvent[] = [];
  for (const f of frames) events.push(...eng.update(f.t, f.values).events);
  return { eng: eng as TrialEngine, trials: events.filter((e) => e.type === 'rep') };
}
const one = (r: ReturnType<typeof runTrial>) => { const t = r.trials[0]; if (!t || t.type !== 'rep') throw new Error('沒有切出評量'); return t; };

/** 右手上籃標準動作：收球後右、左兩步，左腳起跳，右手高點出手 */
const GOOD: LayupPlan = { gather: 1500, steps: [1800, 2150], takeoff: 2300, takeoffFoot: 'l', durationMs: 4000 };

describe('定義檔', () => {
  it.each([['上籃', layup], ['運球', dribble], ['切球與殺球', overhead]])('%s 通過驗證', (_n, a) => expect(validateAction(a)).toEqual([]));
});

describe('上籃', () => {
  it('收球後兩步、左腳起跳、右手高點出手：自動切出一次、100 分', () => {
    const t = one(runTrial(LAYUP, layupSeries(GOOD)));
    expect(t.features.steps).toBe(2);
    expect(t.features.same_side).toBe(0);
    expect(t.score.score).toBe(100);
  });

  it('收球後走了三步才起跳：提示步數過多', () => {
    const t = one(runTrial(LAYUP, layupSeries({ ...GOOD, steps: [1750, 2000, 2250], takeoff: 2400, takeoffFoot: 'r' })));
    expect(t.features.steps).toBe(3);
    expect(t.failed).toContain('too_many_steps');
  });

  it('右手出手、右腳起跳：提示同手同腳', () => {
    const t = one(runTrial(LAYUP, layupSeries({ ...GOOD, takeoffFoot: 'r' })));
    expect(t.features.same_side).toBe(1);
    expect(t.failed).toContain('same_hand_foot');
  });

  it('左手上籃（慣用手設左手）、右腳起跳：不算同手同腳', () => {
    const eng = createEngine(LAYUP, { tolerance: 'normal', hand: 'left' });
    const t = one(runTrial(LAYUP, layupSeries({ ...GOOD, takeoffFoot: 'r' }), eng));
    expect(t.features.same_side).toBe(0);
  });

  it('出手點太低、起跳後停住才出手：都會被記下', () => {
    const t = one(runTrial(LAYUP, layupSeries({ ...GOOD, releaseH: 0.05, carry: 0 })));
    expect(t.failed).toEqual(expect.arrayContaining(['low_release', 'stopped']));
  });
});

describe('運球（rep）', () => {
  // hand_sw = 手的高度減掉最近 1 秒的中位數（MetricComputer 算；這裡直接給，等於手已經拍了一陣子）

  it('原地運球 20 下就是 20 下；手腕有 ±1.5 公分雜訊也一樣', () => {
    const r = rng(4);
    const eng = new RuleEngine(DRIBBLE, { tolerance: 'normal' });
    let last; let t = 0;
    for (let k = 0; k < 20; k++) for (let i = 0; i < 15; i++) {   // 每下 0.5 秒
      const h = -0.03 - 0.25 * (1 - Math.cos((2 * Math.PI * i) / 15)) / 2 + r() * 0.03;
      last = eng.update((t += 33), { hand_h: h, hand_sw: h + 0.155, hand_v: h, off_h: 0, head: -0.02, knee: 145, knee_l: 145, knee_r: 145 });
    }
    // 最後一下要等手往下壓回去才算完成
    for (const h of [-0.15, -0.25]) last = eng.update((t += 33), { hand_h: h, hand_sw: h + 0.155, hand_v: h, off_h: 0, head: -0.02, knee: 145, knee_l: 145, knee_r: 145 });
    expect(last!.repCount).toBe(20);
    expect(last!.violations).toHaveLength(0);
  });

  it('站直、低頭、運球拍到腰以上：各自提示', () => {
    const eng = new RuleEngine(DRIBBLE, { tolerance: 'normal' });
    const ev: EngineEvent[] = []; let t = 0; let last;
    for (let k = 0; k < 4; k++) for (let i = 0; i < 15; i++) {
      const h = 0.15 - 0.4 * (1 - Math.cos((2 * Math.PI * i) / 15)) / 2;
      last = eng.update((t += 33), { hand_h: h, hand_sw: h + 0.05, hand_v: h, off_h: -0.4, head: -0.12, knee: 175 });
      ev.push(...last.events);
    }
    const failed = new Set(ev.flatMap((e) => (e.type === 'rep' ? e.failed : [])));
    expect([...failed]).toEqual(expect.arrayContaining(['high_dribble', 'upright', 'head_down', 'no_guard']));
  });
});

describe('運球：手的高度不同、不是運球的動作', () => {
  const run = (hand: (x: number) => number, off: (x: number) => number, mid: number) => {
    const eng = new RuleEngine(DRIBBLE, { tolerance: 'normal' });
    const ev: EngineEvent[] = []; let t = 0;
    for (let k = 0; k < 5; k++) for (let i = 0; i < 15; i++) {
      const x = (1 - Math.cos((2 * Math.PI * i) / 15)) / 2, h = hand(x);
      ev.push(...eng.update((t += 33), { hand_h: h, hand_sw: h - mid, hand_v: h, off_h: off(x), head: -0.02, knee: 145, trunk: 20 }).events);
    }
    return { reps: ev.filter((e) => e.type === 'rep').length, rejected: ev.filter((e) => e.type === 'rejected').length };
  };
  it('手在腰上下 7 公分拍球（站得比較直）也算得到', () => expect(run((x) => 0.07 - 0.14 * x, () => 0.1, 0).reps).toBeGreaterThanOrEqual(4));
  it('兩手一起大幅擺動（跑步、轉體）不算運球', () => {
    const r = run((x) => 0.07 - 0.14 * x, (x) => 0.3 * x, 0);
    expect(r.reps).toBe(0);
    expect(r.rejected).toBeGreaterThan(0);
  });
  it('手一直在腰的上面揮（投籃、揮拍）不算運球', () => expect(run((x) => 0.6 - 0.3 * x, () => 0.1, 0.45).reps).toBe(0));
});

describe('運球高度：看得到球時用球，看不到用手', () => {
  const run = (ball: (h: number) => number | undefined) => {
    const eng = new RuleEngine(DRIBBLE, { tolerance: 'normal' });
    const ev: EngineEvent[] = []; let t = 0;
    for (let k = 0; k < 4; k++) for (let i = 0; i < 15; i++) {
      const h = -0.03 - 0.25 * (1 - Math.cos((2 * Math.PI * i) / 15)) / 2;
      ev.push(...eng.update((t += 33), { hand_h: h, hand_sw: h + 0.155, hand_v: h, ball_hip: ball(h), off_h: 0, head: -0.02, knee: 145 }).events);
    }
    return ev.filter((e) => e.type === 'rep').map((e) => e.type === 'rep' && e.features.dribble_top);
  };
  it('球彈到腰以上（手的高度正常）→ 用球判斷，提示運球太高', () => {
    expect(run((h) => h + 0.25)[0]).toBeCloseTo(0.22, 1);
  });
  it('看不到球 → 用手的高度', () => {
    expect(run(() => undefined)[0]).toBeCloseTo(-0.03, 2);
  });
});

describe('羽球：切球與殺球', () => {
  it('前臂甩得快 → 殺球；慢 → 切球（類別與信心度在結果裡）', () => {
    const s = one(runTrial(OVERHEAD, swingSeries({ contact: 1600, faPeak: 2200, durationMs: 3000 })));
    expect(s.class).toBe('smash');
    expect(s.classConf!).toBeGreaterThan(0.8);
    const d = one(runTrial(OVERHEAD, swingSeries({ contact: 1600, faPeak: 400, durationMs: 3000 })));
    expect(d.class).toBe('drop');
  });

  it('殺球才檢查甩臂速度；切球不檢查這項', () => {
    const s = one(runTrial(OVERHEAD, swingSeries({ contact: 1600, faPeak: 1000, durationMs: 3000 })));
    expect(s.class).toBe('smash');
    expect(s.failed).toContain('smash_soft');
    const d = one(runTrial(OVERHEAD, swingSeries({ contact: 1600, faPeak: 400, durationMs: 3000 })));
    expect(d.score.items.map((x) => x.id)).not.toContain('smash_soft');
  });

  it('切球的準備轉肩比自己的殺球少很多：提示動作露餡；還沒殺過球時不判斷', () => {
    const eng = createEngine(OVERHEAD, { tolerance: 'normal', hand: 'right' });
    const first = one(runTrial(OVERHEAD, swingSeries({ contact: 1600, faPeak: 400, rotation: 10, durationMs: 3000 }), eng));
    expect(first.skipped).toContain('drop_tells');
    const shift = (fr: ReturnType<typeof swingSeries>, ms: number) => fr.map((f) => ({ ...f, t: f.t + ms }));
    runTrial(OVERHEAD, shift(swingSeries({ contact: 1600, faPeak: 2200, rotation: 45, durationMs: 3000 }), 3100), eng);
    const r = runTrial(OVERHEAD, shift(swingSeries({ contact: 1600, faPeak: 400, rotation: 10, durationMs: 3000 }), 6200), eng);
    const drop = one(r);
    expect(drop.class).toBe('drop');
    expect(drop.failed).toContain('drop_tells');
  });

  it('擊球點在頭後面、沒轉肩、非持拍手沒抬、沒收拍：各自提示', () => {
    const t = one(runTrial(OVERHEAD, swingSeries({ contact: 1600, faPeak: 2200, front: -0.2, rotation: 5, offRaise: -0.3, recover: 0.3, durationMs: 3000 })));
    expect(t.failed).toEqual(expect.arrayContaining(['behind', 'no_rotation', 'no_point', 'no_recover']));
  });

  it('沒揮拍（手腕慢慢動）：一次都不切', () => {
    const eng = createEngine(OVERHEAD, { tolerance: 'normal' });
    let n = 0;
    for (let t = 0; t < 4000; t += 33) n += eng.update(t, { wrist_speed: 1.2 + Math.sin(t / 300), dom_up: 0.1 }).events.filter((e) => e.type === 'rep').length;
    expect(n).toBe(0);
  });
});
