import { describe, expect, it } from 'vitest';
import approachFront from '../actions/vb_approach_front.json';
import approachSide from '../actions/vb_approach_side.json';
import spike from '../actions/vb_spike_jump.json';
import { Coach, type Voice } from '../coach/coach';
import { createEngine } from './createEngine';
import type { EngineEvent, FrameResult } from './engine';
import { FeetState, PlantState } from './events';
import { jumpSeries, type JumpPlan } from './fixtures/jumpSeries';
import { rng } from './fixtures/squatPose';
import { normalizeAction, validateAction, type ActionDef } from './schema';
import { TrialEngine } from './trial';

const SPIKE = normalizeAction(spike as unknown as ActionDef);
const SIDE = normalizeAction(approachSide as unknown as ActionDef);
const FRONT = normalizeAction(approachFront as unknown as ActionDef);

function run(action: ActionDef, plan: JumpPlan) {
  const eng = createEngine(action, { tolerance: 'normal' }) as TrialEngine;
  const events: EngineEvent[] = []; let last: FrameResult | undefined;
  for (const f of jumpSeries(plan)) { last = eng.update(f.t, f.values); events.push(...last.events); }
  const trials = events.filter((e) => e.type === 'rep');
  return { eng, events, last: last!, trials };
}
/** 標準的一次起跳扣球：三步助跑（最後一步短）、起跳前雙臂上擺、落地彎膝 */
const GOOD: JumpPlan = { strikes: [600, 1100, 1350], takeoff: 1500, airMs: 520, jump: 0.14, armUp: 1440, landKnee: 118, hitH: 0.32, airLean: 20, feetGap: 0.08, stepLen: [0.3, 0.45, 0.15], durationMs: 3500 };

describe('trial 定義檔', () => {
  it.each([['起跳扣球', spike], ['攻擊步伐（側面）', approachSide], ['攻擊步伐（正面）', approachFront]])('%s 通過驗證', (_n, a) => {
    expect(validateAction(a)).toEqual([]);
  });
});

describe('起跳扣球：自動切出一次評量', () => {
  it('做一次起跳扣球，不用按任何按鈕就切出一次、而且只有一次', () => {
    const { trials, last } = run(SPIKE, GOOD);
    expect(trials).toHaveLength(1);
    expect(last.repCount).toBe(1);
  });

  it('起跳、著地時間與滯空時間誤差在兩幀（67 毫秒）以內（與真實影片實測的誤差範圍一致）', () => {
    const { eng } = run(SPIKE, GOOD);
    const tr = eng.lastTrace!;
    expect(Math.abs(tr.start - 1500)).toBeLessThanOrEqual(67);
    expect(Math.abs(tr.end - 2020)).toBeLessThanOrEqual(67);
    expect(Math.abs(eng.feature('air_time')! - 0.52)).toBeLessThanOrEqual(0.067);
  });

  it('起跳高度、擺臂時序、擊球點、落地膝角都算得出來，標準動作 100 分', () => {
    const { trials } = run(SPIKE, GOOD);
    const t = trials[0];
    if (t.type !== 'rep') throw new Error();
    expect(t.features.jump!).toBeCloseTo(0.14, 1);
    expect(t.features.arm_lead!).toBeCloseTo(0.06, 1);
    expect(t.features.contact_h!).toBeCloseTo(0.32, 2);
    expect(t.features.land_knee!).toBeLessThan(125);
    expect(t.score.score).toBe(100);
  });

  it('落地直膝：判為安全問題，coach 只講這一句', () => {
    const { events } = run(SPIKE, { ...GOOD, landKnee: 168, armUp: 1600 }); // 同時擺臂太晚
    const viol = events.filter((e) => e.type === 'violation').map((e) => e.type === 'violation' && e.check.id);
    expect(viol).toEqual(['stiff_landing', 'arm_late']);
    const coach = new Coach({ voice: false, formTiming: 'live' }, { say() {} } as Voice, '次');
    const byId = new Map(SPIKE.checks.map((c) => [c.id, c]));
    const out = coach.onFrame(5000, { events, violations: [] } as unknown as FrameResult, byId);
    expect(out.text).toBe('落地時膝蓋彎曲，順勢緩衝');
  });

  it('擊球點太低、空中過度後仰會被記下', () => {
    const { trials } = run(SPIKE, { ...GOOD, hitH: 0.05, airLean: 60 });
    const t = trials[0];
    expect(t.type === 'rep' && t.failed).toEqual(expect.arrayContaining(['low_contact', 'over_arch']));
  });

  it('只走路、沒有跳：一次都不切', () => {
    expect(run(SPIKE, { strikes: [500, 900, 1300, 1700, 2100, 2500], durationMs: 3500 }).trials).toHaveLength(0);
  });

  it('身體是橫的（波比跳趴下時腳離地）：不算起跳扣球', () => {
    expect(run(SPIKE, { ...GOOD, trunk: 85, airLean: 85 }).trials).toHaveLength(0);
  });

  it('連續兩跳間隔太短：第二跳在冷卻時間內不另算', () => {
    // 第一跳 2.02 秒著地，冷卻到 3.52 秒；第二跳在 2.8 秒起跳 → 不另算
    const a = jumpSeries({ ...GOOD, durationMs: 2400 });
    const b = jumpSeries({ takeoff: 400, airMs: 500, jump: 0.12, armUp: 350, durationMs: 2000 }).map((f) => ({ ...f, t: f.t + 2400 + 1000 / 30 }));
    const eng = createEngine(SPIKE, { tolerance: 'normal' });
    let n = 0;
    for (const f of [...a, ...b]) n += eng.update(f.t, f.values).events.filter((e) => e.type === 'rep').length;
    expect(n).toBe(1);
  });

  it('腳的高度有 ±0.4% 身高的雜訊：仍然剛好一次，起跳時間誤差 ≤ 2 幀', () => {
    const r = rng(17);
    for (let k = 0; k < 20; k++) {
      const { trials, eng } = run(SPIKE, { ...GOOD, noise: 0.008, rand: r });
      expect(trials).toHaveLength(1);
      expect(Math.abs(eng.lastTrace!.start - 1500)).toBeLessThanOrEqual(67);
    }
  });

  it('看不到腳：不會亂切', () => {
    const eng = createEngine(SPIKE, { tolerance: 'normal' });
    let n = 0;
    for (const f of jumpSeries(GOOD)) n += eng.update(f.t, { ...f.values, foot_l: undefined, foot_r: undefined }).events.length;
    expect(n).toBe(0);
  });
});

describe('still：最後一段不動的高度', () => {
  const DEF = normalizeAction({ ...(spike as unknown as ActionDef), features: { ...(spike as unknown as ActionDef).features, stand: { fn: 'still', metric: 'hip', window: ['takeoff-3000ms', 'takeoff'], holdMs: 300, within: 0.02, when: [{ metric: 'knee', range: [155, null] }] } } } as ActionDef);
  /** hip、knee 是時間（相對起跳，毫秒）→ 值；起跳前 1200 毫秒開始有資料 */
  const go = (hip: (t: number) => number, knee: (t: number) => number, gap = (_t: number) => false) => {
    const eng = createEngine(DEF, { tolerance: 'normal' }) as TrialEngine; let out: number | undefined, n = 0;
    for (const f of jumpSeries({ ...GOOD, strikes: [] })) {
      const t = f.t - 1500;
      if (gap(t)) continue;
      for (const e of eng.update(f.t, { ...f.values, ...(t < 0 ? { hip: hip(t), knee: knee(t) } : {}) }).events) if (e.type === 'rep' || e.type === 'partial') { out = e.features.stand; n++; }
    }
    return { out, n };
  };

  it('站直不動 → 蹲 → 跳：拿站直那一段，不是蹲的', () => {
    const r = go((t) => (t < -400 ? 0.5 : 0.5 - 0.1 * (1 + t / 400)), (t) => (t < -400 ? 172 : 100));
    expect(r.n).toBe(1);
    expect(r.out).toBeCloseTo(0.5, 2);
  });
  it('蹲著停住不算站直：膝蓋要直', () => expect(go(() => 0.4, () => 100)).toEqual({ out: undefined, n: 1 }));
  it('一直在動、沒有停：沒有值，不拿動作中的高度代替', () => expect(go((t) => 0.5 + 0.1 * Math.sin(t / 60), () => 172)).toEqual({ out: undefined, n: 1 }));
  it('中間斷掉的畫面不能接起來當成「不動」', () => expect(go(() => 0.5, () => 172, (t) => t < -1250 || (t > -1000 && t < -150)).out).toBeUndefined());
});

describe('攻擊步伐', () => {
  it('三步助跑、最後一步短而快、雙腳併上：步數 3，100 分', () => {
    const { trials } = run(SIDE, GOOD);
    const t = trials[0];
    if (t.type !== 'rep') throw new Error();
    expect(t.features.steps).toBe(3);
    expect(t.features.tempo!).toBeLessThan(0.9);
    expect(t.features.penult_len!).toBeCloseTo(0.45, 1);
    expect(t.score.score).toBe(100);
  });

  it('最後兩步只差約 0.1 秒（正確的併步）：還是算 3 步，不會說最後一步太慢', () => {
    for (const fps of [30, 60]) for (const gap of [70, 100, 130]) {
      const { trials } = run(SIDE, { ...GOOD, fps, strikes: [500, 1100, 1100 + gap] }), t = trials[0];
      if (t.type !== 'rep') throw new Error();
      expect(t.features.steps, `${fps} FPS，差 ${gap} 毫秒`).toBe(3);
      expect(t.failed, `${fps} FPS，差 ${gap} 毫秒`).toEqual([]);
    }
  });

  it('兩腳同時踩地：算一步', () => {
    const { trials } = run(SIDE, { ...GOOD, strikes: [500, 1100, 1110] });
    expect(trials[0].type === 'rep' && trials[0].features.steps).toBe(2);
  });

  it('只踏兩步就起跳：提示步數不足', () => {
    const { trials } = run(SIDE, { ...GOOD, strikes: [1100, 1350] });
    expect(trials[0].type === 'rep' && trials[0].failed).toContain('too_few_steps');
  });

  it('最後兩步一樣慢：提示最後一步要短而快', () => {
    const { trials } = run(SIDE, { ...GOOD, strikes: [400, 850, 1300] });
    expect(trials[0].type === 'rep' && trials[0].failed).toContain('last_step_slow');
  });

  it('側面：起跳時兩腳一前一後 → 雙腳沒併上；倒數第二步太小 → 提示', () => {
    const { trials } = run(SIDE, { ...GOOD, feetGap: 0.45, stepLen: [0.3, 0.15, 0.15] });
    expect(trials[0].type === 'rep' && trials[0].failed).toEqual(expect.arrayContaining(['feet_apart', 'short_penult']));
  });

  it('正面：起跳時兩腳與肩同寬 → 通過；併成一點 → 提示', () => {
    expect(run(FRONT, { ...GOOD, feetGap: 0.2 }).trials[0].type === 'rep' && run(FRONT, { ...GOOD, feetGap: 0.2 }).trials[0]).toMatchObject({ failed: [] });
    expect(run(FRONT, { ...GOOD, feetGap: 0.02 }).trials[0].type === 'rep' && run(FRONT, { ...GOOD, feetGap: 0.02 }).trials[0]).toMatchObject({ failed: ['stance_width'] });
  });
});

describe('踏步（footPlant）：看腳在畫面上停住了沒', () => {
  /** 每 40 毫秒一幀；左、右腳的 [水平, 垂直] 位置 */
  const go = (l: (t: number) => [number, number], r: (t: number) => [number, number], ms = 3000, start = Infinity) => {
    const p = new PlantState([['xl', 'yl'], ['xr', 'yr']], 0.2);
    for (let t = 0; t <= ms; t += 40) { const [xl, yl] = l(t), [xr, yr] = r(t); p.update(t, { xl, yl, xr, yr }); }
    return p.strikes(start);
  };
  /** 踩著不動，在 at 到 at+240 毫秒之間移到下一個落點 */
  const walk = (moves: [at: number, x: number][]) => (t: number): [number, number] => {
    let x = 0, y = 0;
    for (const [at, to] of moves) { const k = (t - at) / 240; if (k >= 1) x = to; else if (k > 0) { x += (to - x) * k; y = 0.1 * Math.sin(Math.PI * k); } }
    return [x, y];
  };

  it('左右左三步：3 步，時間差在一幀內', () => {
    const s = go(walk([[200, 0.4], [1000, 1.2]]), walk([[700, 0.9]]));
    expect(s).toHaveLength(3);
    [440, 940, 1240].forEach((t, i) => expect(Math.abs(s[i] - t)).toBeLessThanOrEqual(40));
  });
  it('人往鏡頭靠近，地面在畫面上一直往下移：不會因此多一步', () => {
    expect(go((t) => [0, -t / 20000], (t) => [0.3, -t / 20000])).toEqual([]);
  });
  it('站著調整腳的位置（移動不到 0.2 個身高）：不算一步', () => {
    expect(go(walk([[500, 0.15]]), walk([[1200, 0.12]]))).toEqual([]);
  });
  it('走回起點再助跑：只算最後這一趟', () => {
    const s = go(walk([[200, -0.5], [1200, 0.1], [2000, 0.9]]), walk([[600, -0.6], [1600, 0.5]]));
    expect(s).toHaveLength(3);
    expect(s[0]).toBeGreaterThan(1200);
  });
  it('起跳之後，跳到最高點時腳在畫面上停了一下：不算一步', () => {
    const jump = (x: number) => (t: number): [number, number] => t < 2000 ? walk([[200, x]])(t) : [x, t < 2200 ? (t - 2000) / 800 : 0.25];
    expect(go(jump(0.5), jump(0.6), 3000, 2000)).toHaveLength(1);
  });
  it('第一步很慢（每 0.08 秒移動不到 0.05 個身高）：還是算一步', () => {
    const slow = (t: number): [number, number] => { const k = Math.min(1, Math.max(0, (t - 200) / 520)); return [0.32 * k, 0.05 * Math.sin(Math.PI * k)]; };
    const last = walk([[1150, 0.9]]);
    expect(go((t) => (t < 1150 ? slow(t) : [0.32 + last(t)[0], last(t)[1]]), walk([[900, 0.9]]))).toHaveLength(3);
  });
  it('最後一步之後很快就起跳，在最高點又停了一下：最後一步還在', () => {
    // 離最後一步不到 sameFootMs：不能當成「前一次是擺動到一半停了一下」而蓋掉
    const up = (f: ReturnType<typeof walk>) => (t: number): [number, number] => (t < 1500 ? f(t) : [f(1500)[0], Math.min(0.25, (t - 1500) / 700)]);
    const s = go(up(walk([[200, 0.4], [1000, 1.2]])), up(walk([[700, 0.9]])), 1900, 1500);
    expect(s).toHaveLength(3);
    expect(Math.abs(s[2] - 1240)).toBeLessThanOrEqual(40);
  });
  it('踩住的時候有一幀看錯、兩腳靠近時左右對調一幀：步數不變', () => {
    const l = walk([[200, 0.4], [1000, 1.2]]), r = walk([[700, 0.9]]);
    const glitch = (f: typeof l, at: number) => (t: number): [number, number] => { const [x, y] = f(t); return Math.abs(t - at) < 20 ? [x + 0.07, y] : [x, y]; };
    expect(go(glitch(l, 1320), r)).toHaveLength(3);
    const swap = (t: number) => Math.abs(t - 1600) < 20;
    expect(go((t) => (swap(t) ? r(t) : l(t)), (t) => (swap(t) ? l(t) : r(t)))).toHaveLength(3);
  });
});

describe('起跳：兩隻腳各自都要在短時間內往上升', () => {
  const go = (l: (t: number) => number, r: (t: number) => number) => {
    const f = new FeetState(['l', 'r']);
    for (let t = 0; t <= 3000; t += 33) f.update(t, { l: l(t), r: r(t) });
    return f.takeoffs.length;
  };
  it('一腳本來就比較遠（在畫面上比較高），近的那隻腳往後退一步：不算起跳', () => {
    expect(go(() => 0.12, (t) => (t < 1500 ? 0 : Math.min(0.1, (t - 1500) / 2000)))).toBe(0);
  });
  it('真的跳起來：算一次', () => {
    const jump = (t: number) => (t > 1500 && t < 2000 ? 0.12 * Math.sin((Math.PI * (t - 1500)) / 500) : 0);
    expect(go((t) => 0.12 + jump(t), jump)).toBe(1);
  });
});
