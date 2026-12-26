// 深蹲驗收測試：合成骨架 → metrics（含可信度）→ 規則引擎 → coach，整條管線一起跑。
// 對應規格的驗收標準：10 次計數誤差 0、門檻邊緣不多計、膝蓋內夾 2 秒內只出現那一句、
// 遮住一隻腳時安靜跳過、走出畫面再回來自動恢復。

import { describe, expect, it } from 'vitest';
import squat from '../actions/squat.json';
import { Coach, type Speaker } from '../coach/coach';
import { CONFIG } from '../config';
import { RuleEngine, type EngineEvent, type FrameResult } from './engine';
import { squatCurve, squatFrame, rng, type SquatPose } from './fixtures/squatPose';
import { MetricComputer, missingPoints } from './metrics';
import type { ActionDef } from './schema';
import { scoreRep } from './score';
import { judge } from './verdict';

const SQUAT = squat as unknown as ActionDef;
const DT = 1000 / 30;
const VIS = CONFIG.pose.minVisibility;
const VALGUS_CUE = SQUAT.checks.find((c) => c.id === 'knee_valgus')!.cue;
const silentSpeaker = { say() {} } as unknown as Speaker;

interface Step { t: number; r: FrameResult; cue: { text: string; tone: string }; missing: string[] }

/** 整條管線跑一串姿勢；world = null 的幀代表人不在畫面裡 */
function run(poses: (SquatPose | null)[], engine = new RuleEngine(SQUAT, { tolerance: 'normal' })) {
  const mc = new MetricComputer(SQUAT.metrics);
  const coach = new Coach({ voice: false, formTiming: 'live' }, silentSpeaker, SQUAT.unit);
  const byId = new Map(SQUAT.checks.map((c) => [c.id, c]));
  const steps: Step[] = [];
  const events: EngineEvent[] = [];
  let lostFor = 0;
  poses.forEach((p, i) => {
    const t = i * DT;
    if (!p) {
      // 與 app.ts 相同：連續看不到超過 lostAfterMs 就中斷進行中的那一次
      lostFor += DT;
      if (lostFor > CONFIG.pose.lostAfterMs && lostFor - DT <= CONFIG.pose.lostAfterMs) { engine.interrupt(); mc.reset(); }
      return;
    }
    lostFor = 0;
    const f = squatFrame(p);
    const s = mc.compute(f, VIS, t);
    const missing = missingPoints(SQUAT.landmarksRequired, f, VIS);
    const r = engine.update(t, s.values, missing, s.conf);
    events.push(...r.events);
    steps.push({ t, r, cue: coach.onFrame(t, r, byId), missing });
  });
  const last = steps[steps.length - 1].r;
  return { steps, events, last, engine };
}

/** n 次深蹲的姿勢序列 */
function reps(n: number, o: { bottom?: number; frames?: number; extra?: (rep: number, i: number, knee: number) => Partial<SquatPose> } = {}): SquatPose[] {
  const r = rng(11);
  const out: SquatPose[] = Array.from({ length: 10 }, () => ({ knee: 172, noise: 0.01, rand: r }));
  for (let k = 0; k < n; k++) {
    squatCurve(o.bottom ?? 85, o.frames ?? 60).forEach((knee, i) => out.push({ knee, noise: 0.01, rand: r, ...o.extra?.(k, i, knee) }));
    for (let i = 0; i < 6; i++) out.push({ knee: 172, noise: 0.01, rand: r, ...o.extra?.(k, -1, 172) });
  }
  return out;
}

const correctionCues = (steps: Step[]) => new Set(steps.filter((s) => s.cue.text && ['safety', 'form', 'polish'].includes(s.cue.tone)).map((s) => s.cue.text));

describe('深蹲：計數', () => {
  it('連做 10 次，計數誤差為 0（斜 45 度、每點 ±1 公分雜訊）', () => {
    const { last } = run(reps(10));
    expect(last.repCount).toBe(10);
  });

  it('正面、斜 45 度、側面站位都一樣是 10 次', () => {
    for (const yaw of [0, 45, 80]) expect(run(reps(10, { extra: () => ({ yaw }) })).last.repCount).toBe(10);
  });

  it('隨機 200 組：深度、速度、底部停頓、雜訊都不同，次數都正確', () => {
    const r = rng(2024);
    for (let trial = 0; trial < 200; trial++) {
      const n = 1 + Math.floor((r() + 0.5) * 12);
      const poses: SquatPose[] = [{ knee: 172 }, { knee: 172 }];
      for (let k = 0; k < n; k++) {
        const bottom = 80 + (r() + 0.5) * 28;              // 80–108 度（都低於 115，必須算）
        const frames = Math.round(24 + (r() + 0.5) * 100);  // 0.8–4 秒
        const pause = Math.round((r() + 0.5) * 20);         // 底部停 0–0.7 秒
        const curve = squatCurve(bottom, frames);
        const half = Math.floor(frames / 2);
        const seq = [...curve.slice(0, half), ...Array(pause).fill(bottom), ...curve.slice(half), 172, 172];
        for (const knee of seq) poses.push({ knee: knee + r() * 6, noise: 0.008, rand: r }); // 膝角 ±3 度抖動
      }
      const got = run(poses).last.repCount;
      if (got !== n) throw new Error(`第 ${trial} 組：做了 ${n} 次，算成 ${got} 次`);
    }
  }, 120_000); // 約 18 萬幀，整條管線跑完要十幾秒

  it('蹲得淺（底部 102–114 度）：8 次都有效辨識、都是待改善（深度），不會消失', () => {
    const r = rng(5);
    const poses: SquatPose[] = Array.from({ length: 12 }, () => ({ knee: 172 }));
    for (let k = 0; k < 8; k++) squatCurve(102 + (r() + 0.5) * 12, 50).forEach((knee) => poses.push({ knee }));
    const { last } = run(poses);
    expect(last.counts).toEqual({ attempts: 8, recognized: 8, achieved: 0, improve: 8, undetermined: 0 });
  });

  it('做得快（一秒一下）、蹲得深或淺都數得到；一開始沒站好就蹲，次數照算，深度不評（不知道站直時多高）', () => {
    for (const yaw of [0, 45, 80]) for (const bottom of [60, 85, 105, 112]) expect(run(reps(8, { bottom, frames: 30, extra: () => ({ yaw }) })).last.repCount, `轉 ${yaw} 度、蹲到 ${bottom} 度`).toBe(8);
    const first = run(squatCurve(85, 60).slice(8).concat(172, 172).map((knee) => ({ knee }))), e = first.events.find((x) => x.type === 'rep')!;
    expect(first.last.repCount).toBe(1);
    expect(e.type === 'rep' && [e.skipped.includes('depth'), e.failed]).toEqual([true, []]);
  });

  it('原地踏步、走路（一次只彎一邊膝蓋、髖部沒往下）：不算嘗試，也不糾正', () => {
    const poses: SquatPose[] = [{ knee: 172 }];
    // 平均膝角 135、左右差 70：擺動腿 100 度、支撐腿 170 度
    for (let k = 0; k < 8; k++) for (let i = 0; i < 24; i++) {
      const p = Math.sin((Math.PI * i) / 24);
      poses.push({ knee: 172 - 37 * p, kneeDiff: (k % 2 ? -1 : 1) * 70 * p });
    }
    const { last, events } = run(poses);
    expect(last.counts.attempts).toBe(0);
    expect(events.some((e) => e.type === 'violation')).toBe(false);
  });

  it('在下門檻（115 度）邊緣慢慢上下 3 秒，只算 1 次', () => {
    const r = rng(8);
    const poses: SquatPose[] = [...squatCurve(118, 40).slice(0, 20).map((knee) => ({ knee }))];
    for (let i = 0; i < 90; i++) poses.push({ knee: 115 + 4 * Math.sin(i / 4) + r() * 3, noise: 0.008, rand: r });
    squatCurve(118, 40).slice(20).forEach((knee) => poses.push({ knee }));
    expect(run(poses).last.repCount).toBe(1);
  });

  it('在上門檻（142 度）邊緣慢慢上下 3 秒，只算 1 次', () => {
    const r = rng(9);
    const poses: SquatPose[] = [...squatCurve(85, 60).slice(0, 45).map((knee) => ({ knee }))];
    for (let i = 0; i < 90; i++) poses.push({ knee: 142 + 5 * Math.sin(i / 3) + r() * 3, noise: 0.008, rand: r });
    poses.push({ knee: 172 }, { knee: 172 });
    expect(run(poses).last.repCount).toBe(1);
  });

  it('人走出畫面 2 秒再走回來，自動恢復且次數保留', () => {
    const all = reps(10);
    const cut = 10 + 66 * 5 + 30;                  // 第 6 次蹲到一半時離開
    const poses = [...all.slice(0, cut), ...Array(60).fill(null), ...all.slice(cut)];
    const { last } = run(poses);
    // 中斷的那一次不算（回來時已經在半途），其他 9 次都要算到
    expect(last.repCount).toBe(9);
  });
});

describe('深蹲：不是深蹲的動作不算', () => {
  it('彎腰撿東西（軀幹前傾 75 度、膝角 110 度）不算一次', () => {
    const poses: SquatPose[] = [{ knee: 172 }, { knee: 172 }];
    squatCurve(110, 50).forEach((knee) => poses.push({ knee, trunk: 20 + (172 - knee) * 0.9 }));
    poses.push({ knee: 172 }, { knee: 172 });
    const { last, events } = run(poses);
    expect(last.repCount).toBe(0);
    expect(last.counts.attempts).toBe(0); // 明確不是深蹲：不算嘗試，也不給任何回饋
    const p = events.find((e) => e.type === 'rejected')!;
    expect(p.type === 'rejected' && p.by).toContain('trunk_max');
    expect(events.some((e) => e.type === 'violation')).toBe(false);
  });
  it('正常深蹲的軀幹前傾（≤ 40 度）照常計數', () => {
    expect(run(reps(5)).last.repCount).toBe(5);
  });
});

describe('深蹲：膝蓋內夾', () => {
  it('站寬時接近站直的膝距比踝距窄是正常的，不會被判成內夾', () => {
    // 膝角 145–172 之間（還沒真的蹲下）膝距 / 踝距 0.6，蹲下後正常
    const poses = reps(5, { extra: (_k, _i, knee) => ({ valgus: knee > 142 ? 0.06 : 0 }) });
    const { steps, last } = run(poses);
    expect(last.repCount).toBe(5);
    expect(correctionCues(steps).size).toBe(0);
  });

  it('2 秒內出現「膝蓋往外推」，而且整組只出現這一句修正提示', () => {
    const valgusReps = new Set([3, 4, 5, 6]);
    const poses = reps(10, { extra: (k, i) => ({ valgus: valgusReps.has(k) && i >= 0 ? 0.06 : 0 }) });
    const { steps, last } = run(poses);
    expect(last.repCount).toBe(10);

    // 內夾開始：第一次「在檢查階段內、且膝距/踝距低於門檻」的那一幀
    const onset = steps.find((s) => s.r.phase !== 'standing' && (s.r.metrics.knee_width ?? 1) < 0.75)!;
    const firstCue = steps.find((s) => s.cue.text === VALGUS_CUE)!;
    expect(firstCue.t - onset.t).toBeLessThanOrEqual(2000);
    expect(firstCue.t - onset.t).toBeLessThan(300); // 實際上約 4 幀（≈ 133 毫秒）的去抖動
    expect([...correctionCues(steps)]).toEqual([VALGUS_CUE]);
  });

  it('沒有內夾的 10 次完全不出現任何修正提示', () => {
    expect(correctionCues(run(reps(10)).steps).size).toBe(0);
  });

  it('膝蓋內夾的那幾次扣安全分，其他次 100 分', () => {
    const { events, last } = run(reps(4, { extra: (k, i) => ({ valgus: k === 1 && i >= 0 ? 0.06 : 0 }) }));
    const scores = events.filter((e) => e.type === 'rep').map((e) => e.type === 'rep' && e.score.score);
    // 權重：安全 30、形式 20 × 2、細節 10，總共 80；內夾那次 = 100 × 50 / 80
    expect(scores).toEqual([100, 63, 100, 100]);
    expect(last.set.score).toBe(91);
    const v = last.set.items.find((x) => x.id === 'knee_valgus')!;
    expect(v.failed).toBe(1);
    expect(v.deduction).toBeCloseTo(100 * 30 / 80 / 4);
  });
});

describe('深蹲：看不清楚時安靜跳過', () => {
  const hideLeftFoot = (vis: number): Partial<SquatPose> => ({ visibility: { left_ankle: vis, left_heel: vis, left_foot_index: vis } });

  it('遮住一隻腳：照常計數，相關檢查跳過，畫面上不出現任何指引或錯誤', () => {
    // 遮住的同時還做出內夾：系統看不到，就不能講
    const poses = reps(10, { extra: (k, i) => ({ ...hideLeftFoot(0.05), valgus: i >= 0 ? 0.06 : 0 }) });
    const { steps, events, last } = run(poses);
    expect(last.repCount).toBe(10);
    expect(steps.every((s) => s.missing.length === 0)).toBe(true);           // 不會跳出「請讓鏡頭看到」
    expect(steps.every((s) => s.r.violations.length === 0)).toBe(true);
    expect(steps.every((s) => !s.cue.text || s.cue.tone === 'good' || s.cue.tone === 'info')).toBe(true); // 看不到的不糾正
    expect(last.counts).toMatchObject({ recognized: 10, achieved: 10, undetermined: 0 }); // 照看得到的前傾、深度判；膝蓋對齊列為沒評到
    expect(steps.some((s) => s.r.checks.some((c) => c.id === 'knee_valgus' && c.status === 'fail'))).toBe(false);
    const rep = events.find((e) => e.type === 'rep')!;
    expect(rep.type === 'rep' && rep.skipped).toEqual(expect.arrayContaining(['knee_valgus', 'asymmetry']));
  });

  it('遮一隻腳只剩前傾與深度（覆蓋 40 / 80）：照這兩項判；只剩一項就不給分數、也不說達成', () => {
    const { last } = run(reps(3, { extra: () => hideLeftFoot(0.05) }));
    expect(last.lastRep!.verdict).toBe('achieved');
    expect(last.lastRep!.score.coverage).toBeCloseTo(0.5);
    const one = scoreRep(SQUAT.checks, new Set(['depth']), new Set());
    expect(one.score).toBeNull();
    expect(judge('recognized', one, SQUAT.checks)).toBe('undetermined');
  });

  it('可信度介於兩道門檻之間：算得出來、照常計數，但不拿來下判斷', () => {
    const poses = reps(10, { extra: (k, i) => ({ ...hideLeftFoot(0.58), valgus: i >= 0 ? 0.06 : 0 }) });
    const { steps, last } = run(poses);
    expect(last.repCount).toBe(10);
    expect(steps.some((s) => s.r.metrics.knee_width !== undefined)).toBe(true);
    expect(correctionCues(steps).size).toBe(0);
  });

  it('雙腳都看不到時才給具體指引', () => {
    const { steps } = run([{ knee: 172, visibility: { left_ankle: 0.1, right_ankle: 0.1 } }]);
    expect(steps[0].missing).toEqual(['best_ankle']);
  });
});
