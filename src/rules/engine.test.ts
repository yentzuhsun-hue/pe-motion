import { describe, expect, it } from 'vitest';
import squat from '../actions/squat.json';
import pushup from '../actions/pushup.json';
import plank from '../actions/plank.json';
import lunge from '../actions/lunge.json';
import { RuleEngine, effectiveRange, type EngineEvent, type FrameResult } from './engine';
import { validateAction, type ActionDef } from './schema';

const SQUAT = squat as unknown as ActionDef;
const PLANK = plank as unknown as ActionDef;
const DT = 33; // ~30 FPS

/** 給一串膝角，其他 metric 用正常值，回傳所有事件 */
function runSquat(knees: number[], extra: (i: number) => Record<string, number> = () => ({}), eng = new RuleEngine(SQUAT, { tolerance: 'normal' })) {
  const events: EngineEvent[] = [];
  let last;
  knees.forEach((k, i) => {
    last = eng.update(i * DT, { knee: k, knee_h: k, knee_3d: k, knee_l: k, knee_r: k, knee_diff: 0, trunk: 20, knee_width: 1.0, ...extra(i) });
    events.push(...last.events);
  });
  return { events, eng, last: last! };
}

/** 一次深蹲：170 → minAngle → 170，分 n 幀 */
function rep(minAngle: number, n = 40): number[] {
  return Array.from({ length: n }, (_, i) => {
    const p = (1 - Math.cos((2 * Math.PI * i) / n)) / 2; // 0→1→0
    return 170 - (170 - minAngle) * p;
  }).concat([170, 170]);
}

/** 小型可重現亂數 */
function rng(seed: number) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5; }

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

describe('動作定義檔', () => {
  it.each([['squat', squat], ['pushup', pushup], ['plank', plank], ['lunge', lunge]])('%s 通過驗證', (_n, a) => {
    expect(validateAction(a)).toEqual([]);
  });
  it.each(Object.entries(ALL))('%s 通過驗證', (_p, a) => {
    expect(validateAction(a)).toEqual([]);
  });
  it('四種球類都有收錄', () => {
    const cats = new Set(Object.values(ALL).map((a) => (a as ActionDef).category));
    for (const c of ['籃球', '排球', '桌球', '羽球']) expect(cats.has(c as ActionDef['category'])).toBe(true);
  });
  it('往上型的遲滯順序錯誤會被擋下', () => {
    const shot = ALL['../actions/basketball_shot.json'] as ActionDef;
    const bad = { ...shot, repRule: { type: 'cycle', direction: 'up', metric: 'hand_h', startAbove: 0.3, enterAbove: 0.2, exitBelow: -0.4 } };
    expect(validateAction(bad).join()).toMatch(/遲滯/);
  });
  it('違反遲滯順序會被擋下', () => {
    const bad = { ...SQUAT, repRule: { type: 'cycle', metric: 'knee', startBelow: 150, enterBelow: 160, exitAbove: 155 } };
    expect(validateAction(bad).join()).toMatch(/遲滯/);
  });
  it('turn 只能用在方向角（yaw）metric', () => {
    const bad = { ...SQUAT, features: { ...SQUAT.features, hip_turn: { fn: 'turn', metric: 'knee', window: 'rep' } } };
    expect(validateAction(bad).join()).toMatch(/turn 只能用在 yaw/);
  });
  it('參照不存在的 metric 會被擋下', () => {
    const bad = { ...SQUAT, checks: [{ ...SQUAT.checks[0], metric: 'nope' }] };
    expect(validateAction(bad).length).toBeGreaterThan(0);
  });
});

describe('深蹲計數', () => {
  it('連做 10 次，計數誤差為 0', () => {
    const seq = [170, 170, ...Array.from({ length: 10 }, () => rep(85)).flat()];
    const { last } = runSquat(seq);
    expect(last.repCount).toBe(10);
  });

  it('加上 ±4 度雜訊仍然是 10 次', () => {
    const r = rng(42);
    const seq = [170, 170, ...Array.from({ length: 10 }, () => rep(85)).flat()].map((k) => k + r() * 8);
    expect(runSquat(seq).last.repCount).toBe(10);
  });

  it('慢慢在下門檻邊緣上下抖動，不會多計', () => {
    // 蹲到 112–118 之間來回 60 幀，再站起：只能算 1 次
    const r = rng(7);
    const seq = [170, 170, ...rep(115, 20).slice(0, 10), ...Array.from({ length: 60 }, () => 115 + r() * 6), 140, 165, 170];
    expect(runSquat(seq).last.repCount).toBe(1);
  });

  it('在上門檻邊緣抖動，不會多計', () => {
    const r = rng(3);
    const seq = [170, ...rep(85, 40).slice(0, 30), ...Array.from({ length: 60 }, () => 160 + r() * 6), 170];
    expect(runSquat(seq).last.repCount).toBe(1);
  });

  it('慢速（每次 6 秒）與快速（每次 1 秒）都正確', () => {
    expect(runSquat([170, ...Array.from({ length: 3 }, () => rep(85, 180)).flat()]).last.repCount).toBe(3);
    expect(runSquat([170, ...Array.from({ length: 5 }, () => rep(85, 30)).flat()]).last.repCount).toBe(5);
  });

  it('蹲得不夠低仍然是一次下蹲：有效辨識、判為待改善（深度）', () => {
    const { last, events } = runSquat([170, ...rep(112), ...rep(112)]);
    expect(last.counts).toEqual({ attempts: 2, recognized: 2, achieved: 0, improve: 2, undetermined: 0 });
    expect(events.filter((e) => e.type === 'violation' && e.check.id === 'depth')).toHaveLength(2);
  });

  it('只微微彎膝：不算次數，說沒做完整（待改善、沒有等第），不糾正其他項目', () => {
    const { last, events } = runSquat([170, ...rep(125, 70)]);
    expect(last.counts).toEqual({ attempts: 1, recognized: 0, achieved: 0, improve: 1, undetermined: 0 });
    expect(last.repCount).toBe(0);
    expect(events.find((e) => e.type === 'partial')).toMatchObject({ reason: 'small', verdict: 'improve', grade: null });
    expect(events.some((e) => e.type === 'violation')).toBe(false);
  });

  it('只微微彎膝、而且有兩成以上的時間沒拍到全身：不知道是沒做還是沒拍到，仍然是無法判定', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    let last;
    [170, ...rep(125, 70)].forEach((k, i) => { last = eng.update(i * DT, { knee: k, knee_l: k, knee_r: k, knee_diff: 0, trunk: 20, knee_width: 1 }, i % 3 === 0 ? ['left_ankle'] : []); });
    expect(last!.counts).toMatchObject({ attempts: 1, improve: 0, undetermined: 1 });
  });

  it('有計次但不夠深（105 度）：算一次並回報深度不足', () => {
    const { last, events } = runSquat([170, ...rep(108)]);
    expect(last.repCount).toBe(1);
    const r = events.find((e) => e.type === 'rep');
    expect(r && r.type === 'rep' && r.failed).toContain('depth');
  });

  it('還沒站好（一開始就蹲著）不會亂計', () => {
    expect(runSquat([100, 100, 120, 100, 120]).last.repCount).toBe(0);
  });

  it('人離開畫面（metric 缺值）後回來可繼續計數', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    runSquat([170, ...rep(85)], undefined, eng);
    for (let i = 0; i < 30; i++) eng.update(5000 + i * DT, {});
    eng.interrupt();
    const { last } = runSquat([170, ...rep(85)], undefined, eng);
    expect(last.repCount).toBe(2);
  });
});

describe('深蹲檢查', () => {
  it('膝蓋內夾：下蹲中持續內夾才觸發，且排在最前面', () => {
    const seq = [170, ...rep(85)];
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    let firstFail = -1;
    seq.forEach((k, i) => {
      const r = eng.update(i * DT, { knee: k, knee_l: k, knee_r: k, knee_diff: 0, trunk: 60, knee_width: k < 150 ? 0.6 : 1 });
      if (firstFail < 0 && r.violations.length) {
        firstFail = i;
        expect(r.violations[0].check.id).toBe('knee_valgus');
      }
    });
    expect(firstFail).toBeGreaterThan(0);
  });

  it('單幀雜訊不會觸發', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    eng.update(0, { knee: 170 }); eng.update(33, { knee: 130 });
    const r = eng.update(66, { knee: 130, knee_width: 0.5, trunk: 10 });
    expect(r.violations).toHaveLength(0);
  });

  it('站立時不檢查軀幹前傾', () => {
    const { last } = runSquat([170, 170, 170, 170, 170, 170], () => ({ trunk: 80 }));
    expect(last.violations).toHaveLength(0);
  });

  it('關鍵點缺值時 check 安靜跳過而不是報錯', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    eng.update(0, { knee: 170 });
    const r = eng.update(33, { knee: 130 });
    expect(r.checks.find((c) => c.id === 'knee_valgus')!.status).toBe('skipped');
  });
});

describe('設定', () => {
  it('overrides 傳 undefined 不會壞（設定裡沒有微調時）', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal', overrides: undefined });
    const { last } = runSquat([170, ...rep(85)], undefined, eng);
    expect(last.repCount).toBe(1);
    eng.setOptions({ tolerance: 'beginner', overrides: undefined });
    expect(runSquat([170, ...rep(85)], undefined, eng).last.repCount).toBe(2);
  });
});

describe('寬鬆度', () => {
  const c = SQUAT.checks.find((x) => x.id === 'trunk_lean')!;
  it('初學放寬、進階收緊', () => {
    expect(effectiveRange(c, 'normal')[1]).toBe(50);
    expect(effectiveRange(c, 'beginner')[1]!).toBeGreaterThan(50);
    expect(effectiveRange(c, 'advanced')[1]!).toBeLessThan(50);
  });
  it('老師微調門檻優先於定義檔', () => {
    expect(effectiveRange(c, 'normal', [null, 30])[1]).toBe(30);
  });
});

describe('棒式（維持型）', () => {
  it('塌腰仍然在做棒式：秒數照算，但那幾秒是待改善', () => {
    const eng = new RuleEngine(PLANK, { tolerance: 'normal' });
    let r;
    for (let i = 0; i <= 150; i++) r = eng.update(i * 20, { body_incline: 80, body_offset: 0 }); // 3 秒
    expect(r!.repCount).toBe(3);
    for (let i = 151; i <= 300; i++) r = eng.update(i * 20, { body_incline: 80, body_offset: 0.3 }); // 塌腰 3 秒
    expect(r!.repCount).toBe(6);
    expect(r!.counts).toMatchObject({ recognized: 6, achieved: 3, improve: 3 });
    expect(r!.violations[0].check.id).toBe('hip_sag');
  });
});

describe('往上型動作（籃球投籃）', () => {
  const SHOT = ALL['../actions/basketball_shot.json'] as ActionDef;
  /** 手從腰部舉到頭上再放下，搭配屈膝 */
  function shot(peak: number, kneeMin: number, elbowMax: number, n = 40) {
    return Array.from({ length: n }, (_, i) => {
      const p = (1 - Math.cos((2 * Math.PI * i) / n)) / 2;
      return { hand_h: -0.6 + (peak + 0.6) * p, knee: 170 - (170 - kneeMin) * Math.sin(Math.PI * Math.min(1, p * 1.5)), elbow: 90 + (elbowMax - 90) * p, elbow_h: 0.1 * p, trunk: 5 };
    }).concat([{ hand_h: -0.6, knee: 170, elbow: 90, elbow_h: 0, trunk: 5 }]);
  }
  it('完整出手 5 次就是 5 下', () => {
    const eng = new RuleEngine(SHOT, { tolerance: 'normal' });
    let last; let t = 0;
    for (let k = 0; k < 5; k++) for (const m of shot(0.35, 140, 170)) last = eng.update((t += DT), m);
    expect(last!.repCount).toBe(5);
  });
  it('出手點低（手只比鼻子高一點）仍然算一次，手臂沒伸直、沒屈膝會被記下', () => {
    const eng = new RuleEngine(SHOT, { tolerance: 'normal' });
    const events: EngineEvent[] = []; let t = 0;
    for (const m of shot(0.05, 165, 120)) events.push(...eng.update((t += DT), m).events);
    const r = events.find((e) => e.type === 'rep');
    expect(r).toMatchObject({ verdict: 'improve', failed: expect.arrayContaining(['knee_dip', 'arm_extend']) });
  });
  // 學生常把球停在胸前，投完手也只放到胸前（真人投籃影片裡，手最低常常只到鼻子下 40 公分）。這裡是合成數據，只檢查計數邏輯
  it('球一直在胸前、連投 4 次，手沒有放到腰：4 次都算，不會多算', () => {
    const eng = new RuleEngine(SHOT, { tolerance: 'normal' }), events: EngineEvent[] = []; let t = 0;
    const n = 40, chest = -0.38;
    for (let k = 0; k < 4; k++) for (let i = 0; i <= n; i++) { const p = (1 - Math.cos((2 * Math.PI * i) / n)) / 2; events.push(...eng.update((t += DT), { hand_h: chest + (0.3 - chest) * p, knee: 170 - 50 * Math.sin(Math.PI * p), elbow: 80 + 90 * p, elbow_h: 0.15 * p, trunk: 5 }).events); }
    expect(events.filter((e) => e.type === 'rep')).toHaveLength(4);
    expect(events.filter((e) => e.type === 'partial')).toEqual([]);
  });
  it('舉球前手在胸口和下巴之間上下晃：不會切成好幾下', () => {
    const eng = new RuleEngine(SHOT, { tolerance: 'normal' }), events: EngineEvent[] = []; let t = 0;
    const path = [-0.4, -0.35, -0.2, -0.12, -0.2, -0.33, -0.38, -0.2, -0.12, -0.25, -0.35, -0.1, 0.1, 0.3, 0.3, 0.1, -0.2, -0.4, -0.5];
    for (let k = 1; k < path.length; k++) for (let i = 0; i < 6; i++) events.push(...eng.update((t += DT), { hand_h: path[k - 1] + (path[k] - path[k - 1]) * (i / 6), knee: 130, elbow: path[k] > 0 ? 170 : 90, elbow_h: 0.1, trunk: 5 }).events);
    expect(events.filter((e) => e.type === 'rep')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'partial')).toEqual([]);
  });
  it('先蹲、手才往上：蹲最低那一刻在這一下開始之前，還是算有屈膝；1 秒以前、上一下的屈膝不算', () => {
    const run = (dipMs: number, between = 0) => {
      const eng = new RuleEngine(SHOT, { tolerance: 'normal' }), events: EngineEvent[] = []; let t = 0;
      const feed = (ms: number, m: (u: number) => Record<string, number>) => { for (let q = 0; q < ms; q += DT) events.push(...eng.update((t += DT), { elbow: 90, elbow_h: 0, trunk: 5, ...m(q / ms) }).events); };
      feed(500, () => ({ hand_h: -0.5, knee: 172 })); feed(200, () => ({ hand_h: -0.4, knee: 115 })); feed(dipMs, () => ({ hand_h: -0.4, knee: 170 }));
      feed(300, (u) => ({ hand_h: -0.4 + 0.7 * u, knee: 170, elbow: 90 + 80 * u, elbow_h: 0.15 * u })); feed(300, () => ({ hand_h: 0.3, knee: 172, elbow: 170, elbow_h: 0.15 })); feed(300, (u) => ({ hand_h: 0.3 - 0.8 * u, knee: 172 }));
      if (between) { feed(between, () => ({ hand_h: -0.5, knee: 172 })); feed(300, (u) => ({ hand_h: -0.5 + 0.8 * u, knee: 170, elbow: 170, elbow_h: 0.15 })); feed(300, () => ({ hand_h: 0.3, knee: 172, elbow: 170, elbow_h: 0.15 })); feed(300, (u) => ({ hand_h: 0.3 - 0.8 * u, knee: 172 })); }
      return events.flatMap((e) => (e.type === 'rep' ? [e.failed.includes('knee_dip')] : []));
    };
    expect(run(400)).toEqual([false]);
    expect(run(1500)).toEqual([true]);
    expect(run(200, 100)).toEqual([false, true]);
  });
  it('手沒舉到頭的高度：無法判定，不糾正', () => {
    const eng = new RuleEngine(SHOT, { tolerance: 'normal' });
    const events: EngineEvent[] = []; let t = 0;
    for (const m of shot(-0.08, 165, 120)) events.push(...eng.update((t += DT), m).events);
    expect(events.filter((e) => e.type === 'rep' || e.type === 'violation')).toEqual([]);
    expect(events.find((e) => e.type === 'partial')).toMatchObject({ reason: 'small' });
  });
});

import { upgradeAction } from './schema';

describe('v2 schema', () => {
  /** 舊版（v1）深蹲：沒有 schemaVersion，深度檢查寫成 evaluate: repMin */
  function v1Squat() {
    const a = structuredClone(SQUAT) as unknown as Record<string, unknown>;
    delete a.schemaVersion; delete a.mode; delete a.features; delete a.reportFields;
    a.repRule = { ...SQUAT.repRule, requires: undefined };
    a.checks = SQUAT.checks.map((c) => {
      if (!c.feature) return c;
      const { feature: _f, ...rest } = c;
      return { ...rest, metric: 'knee', evaluate: 'repMin' };
    });
    return a;
  }

  it('舊版定義檔自動升級後通過驗證，計數與判定結果相同', () => {
    const up = upgradeAction(v1Squat()) as ActionDef;
    expect(validateAction(up)).toEqual([]);
    expect(up.features).toEqual({ knee_min: { fn: 'min', metric: 'knee', window: 'rep' } });
    const a = runSquat([170, ...rep(85), ...rep(108), ...rep(125, 70)], undefined, new RuleEngine(up, { tolerance: 'normal' }));
    const b = runSquat([170, ...rep(85), ...rep(108), ...rep(125, 70)]);
    const brief = (es: EngineEvent[]) => es.filter((e) => e.type === 'rep' || e.type === 'partial').map((e) => `${e.type}:${'failed' in e ? e.failed.join() : ''}`);
    expect(brief(a.events)).toEqual(brief(b.events));
    expect(brief(b.events)).toEqual(['rep:', 'rep:depth', 'partial:depth']);
  });

  it('已經是 v2 的不會被改動', () => {
    expect(upgradeAction(SQUAT)).toBe(SQUAT);
  });

  it('check 必須在 metric 與 feature 之間二選一', () => {
    const both = { ...SQUAT, checks: [{ ...SQUAT.checks[0], feature: 'depth' }] };
    expect(validateAction(both).join()).toMatch(/metric 或 feature/);
    const none = { ...SQUAT, checks: [{ ...SQUAT.checks[0], metric: undefined }] };
    expect(validateAction(none).join()).toMatch(/metric 或 feature/);
  });

  it('參照不存在的 feature、錯誤的 minConfidence、未支援的 mode 都會被擋下', () => {
    const depth = SQUAT.checks.find((c) => c.feature)!;
    expect(validateAction({ ...SQUAT, checks: [{ ...depth, feature: 'nope' }] }).join()).toMatch(/feature nope/);
    expect(validateAction({ ...SQUAT, checks: [{ ...depth, minConfidence: 2 }] }).join()).toMatch(/minConfidence/);
    expect(validateAction({ ...SQUAT, mode: 'jump' }).join()).toMatch(/mode/);
    expect(validateAction({ ...SQUAT, schemaVersion: 1 }).join()).toMatch(/schemaVersion/);
  });

  it('動作定義可以覆寫寬鬆度倍率', () => {
    const c = SQUAT.checks.find((x) => x.id === 'trunk_lean')!;
    expect(effectiveRange(c, 'beginner', undefined, { beginner: 2 })[1]).toBe(60); // 50 + (2 − 1) × 10
  });
});

describe('信心度不足時跳過', () => {
  it('可信度低於 minConfidence：那一幀跳過，不會變成違規', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    let r: FrameResult | undefined;
    for (let i = 0; i < 20; i++) r = eng.update(i * DT, { knee: i ? 130 : 170, knee_width: 0.5, trunk: 20 }, [], { knee_width: 0.4 });
    expect(r!.violations).toHaveLength(0);
    expect(r!.checks.find((c) => c.id === 'knee_valgus')!.status).toBe('skipped');
  });

  it('長時間看不清楚會中斷連續違規的計數', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    eng.update(0, { knee: 170 });
    const confs = [1, 1, 0.3, 0.3, 0.3, 0.3, 0.3, 1, 1]; // 兩段各 2 幀，中間隔 5 幀看不清楚
    let r: FrameResult | undefined;
    eng.update(DT, { knee: 130 });
    confs.forEach((c, i) => { r = eng.update((i + 2) * DT, { knee: 110, knee_width: 0.5, trunk: 20 }, [], { knee_width: c }); });
    expect(r!.violations).toHaveLength(0);
  });

  it('每秒只分析 10 張：中間隔兩格看不清楚的兩格做錯，不會被當成一直做錯', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' }), seen: string[] = [];
    [[170, 1], [130, 1], [110, 1], [105, 0.3], [100, 0.3], [105, 1], [125, 1], [150, 1]].forEach(([knee, conf], i) => {
      const r = eng.update(i * 100, { knee, knee_h: knee, knee_width: i === 2 || i === 5 ? 0.5 : 1, trunk: 20 }, [], { knee_width: conf });
      seen.push(...r.violations.map((v) => v.check.id));
    });
    expect(seen).toEqual([]);
  });

  it('偶爾看不清楚不會打斷連續違規的計數（不當證據也不當反證）', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    eng.update(0, { knee: 170 });
    const confs = [1, 1, 0.3, 1, 0.3, 1]; // 4 幀有把握的違規，中間夾 2 幀看不清楚
    let r: FrameResult | undefined;
    eng.update(DT, { knee: 130 });
    confs.forEach((c, i) => { r = eng.update((i + 2) * DT, { knee: 110, knee_width: 0.5, trunk: 20 }, [], { knee_width: c }); });
    expect(r!.violations.map((v) => v.check.id)).toEqual(['knee_valgus']);
  });

  it('一次動作中有把握的幀數不夠，那一項不計分', () => {
    const { events } = runSquat([170, ...rep(85)], (i) => ({ knee_width: i % 5 === 0 ? 1 : 0.5 }));
    // 沒有可信度資料時視為有把握：內夾被判定
    const r1 = events.find((e) => e.type === 'rep')!;
    expect(r1.type === 'rep' && r1.failed).toContain('knee_valgus');
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
    const ev2: EngineEvent[] = [];
    // 只有 1/4 的幀有把握（而且那幾幀都正常），其餘看不清楚：資料不夠，這項整次跳過
    [170, ...rep(85)].forEach((k, i) => ev2.push(...eng.update(i * DT, { knee: k, knee_l: k, knee_r: k, knee_diff: 0, trunk: 20, knee_width: i % 4 === 0 ? 1 : 0.5 }, [], { knee_width: i % 4 === 0 ? 0.9 : 0.3 }).events));
    const r2 = ev2.find((e) => e.type === 'rep')!;
    expect(r2.type === 'rep' && r2.skipped).toContain('knee_valgus');
    expect(r2.type === 'rep' && r2.failed).not.toContain('knee_valgus');
  });
});

describe('弓箭步：只靠一份 JSON', () => {
  const LUNGE = lunge as unknown as ActionDef;
  it('通過驗證，用同一個引擎計數與判定', () => {
    const eng = new RuleEngine(LUNGE, { tolerance: 'normal' });
    const events: EngineEvent[] = [];
    let last;
    let t = 0;
    for (let k = 0; k < 6; k++) for (const kf of [...rep(k === 5 ? 140 : k === 4 ? 118 : 88, 50)]) {
      // 計次看骨盆高度（站直 1）：真人影片裡膝角 88 度約 0.6、118 度約 0.75、140 度約 0.86
      last = eng.update((t += DT), { knee_front: kf, knee_l: kf, knee_r: 175, trunk: 10, feet_gap: 0.6, stance_h: Math.min(1, 0.6 + (kf - 88) * 0.005) });
      events.push(...last.events);
    }
    expect(last!.counts).toMatchObject({ attempts: 6, recognized: 5, improve: 2, undetermined: 0 }); // 118 度：有效但不夠低；140 度：幅度太小、不算次數
    expect(events.filter((e) => e.type === 'partial')).toHaveLength(1);
  });
});

describe('棒式分數（每秒一個評分區間）', () => {
  it('姿勢正確每秒 100 分；塌腰的那幾秒扣分', () => {
    const eng = new RuleEngine(PLANK, { tolerance: 'normal' });
    let r;
    for (let i = 0; i <= 150; i++) r = eng.update(i * 20, { body_incline: 80, body_offset: 0 });          // 3 秒正確
    for (let i = 151; i <= 175; i++) r = eng.update(i * 20, { body_incline: 80, body_offset: 0.3 });      // 塌腰 0.5 秒
    for (let i = 176; i <= 300; i++) r = eng.update(i * 20, { body_incline: 80, body_offset: 0 });        // 再撐 2.5 秒
    const scores = r!.set;
    expect(r!.repCount).toBe(6);
    expect(scores.scored).toBe(6);
    expect(scores.score).toBeLessThan(100);
    expect(scores.items.find((x) => x.id === 'hip_sag')!.failed).toBe(1);
  });
});

describe('老師設定', () => {
  it('關掉的檢查：不判斷、不提示、不計分', () => {
    const eng = new RuleEngine(SQUAT, { tolerance: 'normal', disabled: ['knee_valgus'] });
    const { events, last } = runSquat([170, ...rep(85)], () => ({ knee_width: 0.4 }), eng);
    expect(last.violations).toHaveLength(0);
    const r = events.find((e) => e.type === 'rep')!;
    expect(r.type === 'rep' && r.score.items.map((x) => x.id)).not.toContain('knee_valgus');
    expect(r.type === 'rep' && r.score.score).toBe(100);
  });

  it('可信度門檻可由設定頁調整；check 自己寫的 minConfidence 優先', () => {
    const strict = new RuleEngine(SQUAT, { tolerance: 'normal', minConfidence: 0.95 });
    let r: FrameResult | undefined;
    for (let i = 0; i < 10; i++) r = strict.update(i * DT, { knee: i === 0 ? 170 : i === 1 ? 130 : 110, trunk: 70 }, [], { trunk: 0.9 });
    expect(r!.violations).toHaveLength(0);             // 軀幹前傾沒寫 minConfidence → 用 0.95，0.9 不夠
    const loose = new RuleEngine(SQUAT, { tolerance: 'normal', minConfidence: 0.5 });
    for (let i = 0; i < 10; i++) r = loose.update(i * DT, { knee: i === 0 ? 170 : i === 1 ? 130 : 110, trunk: 70 }, [], { trunk: 0.9 });
    expect(r!.violations.map((v) => v.check.id)).toEqual(['trunk_lean']);
  });
});

describe('伏地挺身', () => {
  const PUSHUP = pushup as unknown as ActionDef;
  /** 一下伏地挺身：肘角 160 → bottom → 160 */
  const push = (bottom: number, extra: Record<string, number | undefined>, n = 40) => Array.from({ length: n }, (_, i) => ({
    elbow: 160 - (160 - bottom) * (1 - Math.cos((2 * Math.PI * i) / n)) / 2, body_offset: 0, neck: 145, ...extra,
  })).concat([{ elbow: 160, body_offset: 0, neck: 145, ...extra }]);
  const runPush = (frames: Record<string, number | undefined>[]) => {
    const eng = new RuleEngine(PUSHUP, { tolerance: 'normal' });
    const events: EngineEvent[] = []; let last: FrameResult | undefined;
    frames.forEach((m, i) => { last = eng.update(i * DT, m); events.push(...last.events); });
    return { events, last: last! };
  };
  it('身體是橫的：5 下就是 5 下，好的動作 100 分', () => {
    const { last, events } = runPush(Array.from({ length: 5 }, () => push(80, { body_incline: 75 })).flat());
    expect(last.repCount).toBe(5);
    expect(events.filter((e) => e.type === 'rep').every((e) => e.type === 'rep' && e.score.score === 100)).toBe(true);
  });
  it('站著推牆（身體幾乎直立）：明確不是伏地挺身，不算嘗試', () => {
    const { last, events } = runPush(Array.from({ length: 3 }, () => push(80, { body_incline: 10 })).flat());
    expect(last.counts.attempts).toBe(0);
    expect(events.filter((e) => e.type === 'rejected')).toHaveLength(3);
  });
  it('看不到腳、無法確認身體是橫的：算嘗試、列為無法判定（ifUnknown: reject）', () => {
    const { last, events } = runPush(Array.from({ length: 3 }, () => push(80, { body_incline: undefined })).flat());
    expect(last.repCount).toBe(0);
    const p = events.find((e) => e.type === 'partial');
    expect(p && p.type === 'partial' && p.rejectedBy).toEqual(['incline_min']);
  });
  it('正常的頭頸角（約 145 度）不會被當成低頭', () => {
    const { last } = runPush(Array.from({ length: 3 }, () => push(80, { body_incline: 75, neck: 140 })).flat());
    expect(last.set.items.find((x) => x.id === 'head_drop')!.failed).toBe(0);
  });
});
