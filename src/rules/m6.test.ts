// 里程碑 6：上籃、運球、羽球頭頂擊球（合成資料）
import { describe, expect, it } from 'vitest';
import layup from '../actions/bb_layup.json';
import dribble from '../actions/bb_dribble.json';
import clear from '../actions/bd_clear.json';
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
const CLEAR = normalizeAction(clear as unknown as ActionDef);

function runTrial(a: ActionDef, frames: { t: number; values: Record<string, number | undefined> }[], eng = createEngine(a, { tolerance: 'normal', hand: 'right' })) {
  const events: EngineEvent[] = [];
  for (const f of frames) events.push(...eng.update(f.t, f.values).events);
  return { eng: eng as TrialEngine, trials: events.filter((e) => e.type === 'rep') };
}
const one = (r: ReturnType<typeof runTrial>) => { const t = r.trials[0]; if (!t || t.type !== 'rep') throw new Error('沒有切出評量'); return t; };

/** 右手上籃標準動作：收球後右、左兩步，左腳起跳，右手高點出手 */
const GOOD: LayupPlan = { gather: 1500, steps: [1800, 2150], takeoff: 2300, takeoffFoot: 'l', durationMs: 4000 };

describe('定義檔', () => {
  it.each([['上籃', layup], ['運球', dribble], ['高遠球揮拍', clear], ['切球與殺球', overhead]])('%s 通過驗證', (_n, a) => expect(validateAction(a)).toEqual([]));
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

const shift = (fr: ReturnType<typeof swingSeries>, ms: number) => fr.map((f) => ({ ...f, t: f.t + ms }));

// 高遠球、切球與殺球用同一套量法：手舉到頭的高度開始算，放到胸口高結束，中間肩膀要有轉
describe.each([['高遠球揮拍', CLEAR], ['切球與殺球', OVERHEAD]])('羽球：%s', (_n, action) => {
  it('側身引拍、轉身揮到最高、手放下 → 剛好 1 次，每一項都做到', () => {
    const r = runTrial(action, swingSeries({ contact: 1800, durationMs: 3500 }));
    expect(r.trials).toHaveLength(1);
    expect(one(r)).toMatchObject({ verdict: 'achieved', failed: [], skipped: [] });
  });

  it('連續揮兩次 → 2 次', () => {
    const a = swingSeries({ contact: 1800, durationMs: 3000 });
    expect(runTrial(action, [...a, ...shift(a, 3030)]).trials).toHaveLength(2);
  });

  it('手先舉在頭旁邊等球 4 秒、老師喊停檢查引拍 12 秒，再揮 → 都是 1 次', () => {
    expect(runTrial(action, swingSeries({ contact: 6000, holdMs: 4000, durationMs: 7500 })).trials).toHaveLength(1);
    expect(runTrial(action, swingSeries({ contact: 14_000, holdMs: 12_000, durationMs: 15_500 })).trials).toHaveLength(1);
  });

  // 重看時的標記。以前抓「兩隻手裡比較高的」，常常標到非持拍手指著球的那一刻，早了約 0.4 秒
  it('「揮到最高」標在持拍手最高的時候，不是非持拍手指著球的時候', () => {
    const fr = swingSeries({ contact: 2500, holdMs: 800, durationMs: 4200 }).map((f) => ({ ...f, values: { ...f.values, hand: f.t > 1200 && f.t < 1700 ? 0.5 : f.values.hand } }));
    const { eng, trials } = runTrial(action, fr);
    expect(trials).toHaveLength(1);
    expect(Math.abs(eng.lastTrace!.events.contact! - 2500)).toBeLessThan(120);
  });

  // 真人影片（BadminSense）看到的：打完手已經放下，模型又把手臂畫到頭的高度，閃一下就沒了
  it('打完之後手閃到頭的高度 0.15 秒（骨架抓錯）→ 不會多算一次', () => {
    const fr = swingSeries({ contact: 1800, durationMs: 4500 }).map((f) => ({ ...f, values: { ...f.values, hand: f.t > 3000 && f.t < 3150 ? 0.1 : f.values.hand } }));
    expect(runTrial(action, fr).trials).toHaveLength(1);
  });

  it('引拍時骨架有半秒上下顛倒 → 照樣算；手放下時身體是橫的（趴下）→ 不算', () => {
    const lean = (from: number, to: number, deg: number) => swingSeries({ contact: 1800, durationMs: 3500 }).map((f) => ({ ...f, values: { ...f.values, trunk: f.t > from && f.t < to ? deg : 12 } }));
    expect(runTrial(action, lean(1200, 1700, 172)).trials).toHaveLength(1);
    expect(runTrial(action, lean(1700, 3500, 85)).trials).toHaveLength(0);
  });

  it('肩膀沒有轉、只用手臂打 → 不算次數，告訴學生少了什麼', () => {
    const eng = createEngine(action, { tolerance: 'normal', hand: 'right' }), ev: EngineEvent[] = [];
    for (const f of swingSeries({ contact: 1800, rotation: 15, durationMs: 3500 })) ev.push(...eng.update(f.t, f.values).events);
    expect(ev.filter((e) => e.type === 'rep')).toHaveLength(0);
    expect(ev.filter((e) => e.type === 'partial')).toEqual([expect.objectContaining({ lacking: ['肩膀有轉動'], verdict: 'improve' })]);
  });

  it('手臂彎著、手肘太低、肩膀轉太少、非持拍手沒舉：照樣算 1 次，各自提示', () => {
    const t = one(runTrial(action, swingSeries({ contact: 1800, elbow: 125, elbowLift: -0.1, rotation: 60, offRaise: -0.2, durationMs: 3500 })));
    expect(t.verdict).toBe('improve');
    expect([...t.failed].sort()).toEqual(action.checks.map((c) => c.id).sort());
  });

  it('手只舉到肩膀高、揮動一下：一次都不切', () => {
    const fr = swingSeries({ contact: 1800, durationMs: 3500 }).map((f) => ({ ...f, values: { ...f.values, hand: f.values.hand! - 0.35 } }));
    expect(runTrial(action, fr).trials).toHaveLength(0);
  });
});

// 內建動作現在沒有用到分類（殺球、切球分不出來，見 AUDIT.md 58）；匯入的規則還可以用，所以拿過頭揮拍加上分類來測引擎
describe('一次一評的分類（classify、onlyFor、vsClass）', () => {
  const base = overhead as unknown as ActionDef;
  const extra = { label: '測試用', cue: '測試用', severity: 'polish' as const, infoType: 'observe' as const, parts: [] };
  const CLASSY = normalizeAction({
    ...base,
    metrics: { ...base.metrics, forearm_w: { fn: 'angSpeed', points: ['dom_elbow', 'dom_wrist'] } },
    features: { ...base.features, fa_peak: { fn: 'max', metric: 'forearm_w', window: ['swing-200ms', 'settle'] }, turn_vs_fast: { fn: 'vsClass', feature: 'turn', class: 'fast' } },
    classify: { rules: [{ class: 'fast', when: [{ feature: 'fa_peak', range: [900, null] }] }], default: 'slow', labels: { fast: '快', slow: '慢' } },
    checks: [...base.checks, { ...extra, id: 'soft', feature: 'fa_peak', range: [1500, null], onlyFor: ['fast'] }, { ...extra, id: 'tells', feature: 'turn_vs_fast', range: [-15, null], onlyFor: ['slow'] }],
  } as ActionDef);
  const swing = (faPeak: number, rotation = 110) => swingSeries({ contact: 1800, faPeak, rotation, durationMs: 3000 });

  it('規則寫法正確', () => expect(validateAction(CLASSY)).toEqual([]));

  it('依特徵分成兩類，類別與信心度在結果裡', () => {
    const f = one(runTrial(CLASSY, swing(2200)));
    expect(f.class).toBe('fast');
    expect(f.classConf!).toBeGreaterThan(0.8);
    expect(one(runTrial(CLASSY, swing(400))).class).toBe('slow');
  });

  it('只有那一類才檢查的項目，別類不檢查也不計分', () => {
    expect(one(runTrial(CLASSY, swing(1000))).failed).toContain('soft');
    expect(one(runTrial(CLASSY, swing(400))).score.items.map((x) => x.id)).not.toContain('soft');
  });

  it('和自己前幾次的另一類比；還沒有另一類時不判斷', () => {
    const eng = createEngine(CLASSY, { tolerance: 'normal', hand: 'right' });
    expect(one(runTrial(CLASSY, swing(400, 80), eng)).skipped).toContain('tells');
    runTrial(CLASSY, shift(swing(2200, 150), 3100), eng);
    const t = one(runTrial(CLASSY, shift(swing(400, 80), 6200), eng));
    expect(t.class).toBe('slow');
    expect(t.failed).toContain('tells');
  });
});
