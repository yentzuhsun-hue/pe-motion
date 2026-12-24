// 蹲踞式起跑：起跑口令、訊號、反應時間（合成資料）
import { describe, expect, it } from 'vitest';
import start from '../actions/track_crouch_start.json';
import { Starter, type Beeper } from '../coach/starter';
import { CONFIG } from '../config';
import { createEngine } from './createEngine';
import type { EngineEvent } from './engine';
import { rng } from './fixtures/squatPose';
import { normalizeAction, validateAction, type ActionDef } from './schema';
import { TrialEngine } from './trial';

const START = normalizeAction(start as unknown as ActionDef);

interface Plan {
  fps: number; signal: number; reaction: number;
  /** 手比腳晚幾秒離地（負 = 手先離地） */
  handL?: number; handR?: number;
  frontKnee?: number; rearKnee?: number; hipsAbove?: number; shoulderAhead?: number;
  leanGo?: number; headJerk?: number; firstStep?: number; noise?: number; rand?: () => number;
}

/** 模擬一次起跑：各就位（0 秒）→ 預備（3.5 秒）→ 訊號 → 出發 */
function runStart(p: Plan) {
  const eng = createEngine(START, { tolerance: 'normal' }) as TrialEngine;
  const dt = 1000 / p.fps, set = 3500, r = p.rand ?? Math.random, n = p.noise ?? 0;
  eng.notify('marks', 0); eng.notify('set', set); eng.notify('signal', p.signal);
  const go = p.signal + p.reaction * 1000;
  const events: EngineEvent[] = [];
  for (let t = 0; t <= p.signal + 2600; t += dt) {
    const s = Math.max(0, (t - go) / 1000);              // 出發後經過秒數
    const handT = (k: number | undefined) => p.signal + (p.reaction + (k ?? -0.04)) * 1000; // 真人三次起跑都是手先離地，早 0.04–0.07 秒
    const z = () => n * r();
    const v: Record<string, number> = {
      feet_top: -1 + Math.min(0.15, s * 1.2) + z(), hip_e: -0.55 + Math.min(0.2, s * 0.6) + z(), foot_l: -1, foot_r: -1,
      hand_l: -1 + (t > handT(p.handL) ? Math.min(0.2, (t - handT(p.handL)) / 1000 * 1.5) : 0) + z(),
      hand_r: -1 + (t > handT(p.handR) ? Math.min(0.2, (t - handT(p.handR)) / 1000 * 1.5) : 0) + z(),
      // 各就位時膝蓋彎得比較多（幾何計算約 45／61 度），不拿來評；預備時才量
      front_knee: t < set ? 45 : p.frontKnee ?? 90, rear_knee: t < set ? 61 : p.rearKnee ?? 120,
      shoulder_ahead: p.shoulderAhead ?? 0.08, hips_above: t >= set ? (p.hipsAbove ?? 0.05) : -0.1,
      trunk: s > 0 ? (p.leanGo ?? 50) : 80, head_rel: t > go + 100 ? (p.headJerk ?? 0) : 0,
      hip_x: s > 0 ? Math.min(p.firstStep ?? 0.35, s * 3) : 0,
    };
    v.hand = Math.max(v.hand_l, v.hand_r);             // 真實程式取看得最清楚的那隻手
    events.push(...eng.update(t, v).events);
  }
  const trial = events.find((e) => e.type === 'rep');
  if (!trial || trial.type !== 'rep') throw new Error('沒有切出評量');
  return trial;
}

describe('蹲踞式起跑定義檔', () => { it('通過驗證', () => expect(validateAction(start)).toEqual([])); });

describe('反應時間', () => {
  for (const fps of [30, 60]) {
    it(`${fps} FPS：隨機 50 次反應時間（0.12–0.35 秒），誤差 ≤ 一幀`, () => {
      const r = rng(fps);
      let worst = 0;
      for (let k = 0; k < 50; k++) {
        const reaction = 0.12 + (r() + 0.5) * 0.23;
        const signal = 5000 + (r() + 0.5) * 2000;          // 訊號不會剛好落在幀上
        const t = runStart({ fps, signal, reaction });
        worst = Math.max(worst, Math.abs(t.features.reaction! - reaction));
      }
      expect(worst).toBeLessThanOrEqual(1 / fps + 0.001);
      expect(worst).toBeLessThan(0.05);
    });
  }

  it('有 ±0.3% 身高的關鍵點雜訊（60 FPS）：誤差仍在 0.05 秒內', () => {
    const r = rng(9);
    for (let k = 0; k < 30; k++) {
      const reaction = 0.15 + (r() + 0.5) * 0.15;
      const t = runStart({ fps: 60, signal: 5300, reaction, noise: 0.006, rand: r });
      expect(Math.abs(t.features.reaction! - reaction)).toBeLessThan(0.05);
    }
  });

  it('反應快於 0.1 秒：判為搶跑', () => {
    const t = runStart({ fps: 60, signal: 5500, reaction: 0.05 });
    expect(t.failed).toContain('too_fast');
  });
});

describe('起跑姿勢', () => {
  it('標準起跑：100 分', () => {
    const t = runStart({ fps: 30, signal: 5500, reaction: 0.18 });
    expect(t.score.score).toBe(100);
  });
  it('臀部太低、過早直立、猛抬頭、雙手不同時離地、第一步過大：各自提示', () => {
    const t = runStart({ fps: 30, signal: 5500, reaction: 0.18, hipsAbove: -0.1, leanGo: 10, headJerk: 0.08, handL: 0, handR: 0.2, firstStep: 1.2 });
    expect(t.failed).toEqual(expect.arrayContaining(['hips_low', 'early_upright', 'head_up', 'hands_async', 'big_first_step']));
  });
  it('預備時膝角不對：提示；各就位時膝蓋彎得多不會被扣', () => {
    const t = runStart({ fps: 30, signal: 5500, reaction: 0.18, frontKnee: 140, rearKnee: 170 });
    expect(t.failed).toEqual(expect.arrayContaining(['set_front_knee', 'set_rear_knee']));
    expect(runStart({ fps: 30, signal: 5500, reaction: 0.18 }).failed).toEqual([]);
  });
});

describe('起跑口令', () => {
  class FakeBeeper implements Beeper { at = -1; cancelled = false; schedule(t: number) { this.at = t; return t + 20; } cancel() { this.cancelled = true; } }
  const say: string[] = [];
  const voice = { say: (t: string) => say.push(t) };

  it('各就位 → 預備 → 隨機 1–3 秒 → 嗶；訊號時間含喇叭延遲', () => {
    const b = new FakeBeeper();
    const st = new Starter(voice, b, () => 0.5);
    st.begin(0);
    const names: string[] = []; let sig = -1;
    for (let t = 0; t < 9000; t += 16) {
      const o = st.update(t, [-0.5, -1, -1]);
      for (const e of o.events) { names.push(e.name); if (e.name === 'signal') sig = e.t; }
    }
    expect(names).toEqual(['marks', 'set', 'signal']);
    const C = CONFIG.start;
    const expected = C.marksMs + C.setSettleMs + (C.minDelayMs + C.maxDelayMs) / 2;
    expect(Math.abs(b.at - expected)).toBeLessThan(20);
    expect(sig).toBe(b.at + 20);
  });

  it('預備後、嗶聲前動了：判搶跑，取消嗶聲，不發訊號', () => {
    const b = new FakeBeeper();
    const st = new Starter(voice, b, () => 0.9);
    st.begin(0);
    let signal = false, fs = false;
    for (let t = 0; t < 9000; t += 16) {
      const moving = t > CONFIG.start.marksMs + CONFIG.start.setSettleMs + 500;
      const o = st.update(t, [moving ? -0.45 : -0.5, -1, -1]);
      if (o.events.some((e) => e.name === 'signal')) signal = true;
      if (o.falseStart) fs = true;
    }
    expect(fs).toBe(true);
    expect(signal).toBe(false);
    expect(b.cancelled).toBe(true);
    expect(say).toContain('搶跑了，重來一次');
  });
});
