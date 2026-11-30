import { describe, expect, it } from 'vitest';
import approachFront from '../actions/vb_approach_front.json';
import approachSide from '../actions/vb_approach_side.json';
import spike from '../actions/vb_spike_jump.json';
import { Coach, type Voice } from '../coach/coach';
import { createEngine } from './createEngine';
import type { EngineEvent, FrameResult } from './engine';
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

describe('攻擊步伐', () => {
  it('三步助跑、最後一步短而快、雙腳併上：步數 3，100 分', () => {
    const { trials } = run(SIDE, GOOD);
    const t = trials[0];
    if (t.type !== 'rep') throw new Error();
    expect(t.features.steps).toBe(3);
    expect(t.features.tempo!).toBeLessThan(0.9);
    expect(t.features.penult_len!).toBeCloseTo(0.45, 2);
    expect(t.score.score).toBe(100);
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
