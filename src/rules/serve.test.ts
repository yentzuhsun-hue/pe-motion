// 驗收：排球低手發球、高手發球（合成資料，以 metric 數值直接餵給引擎）。
// 不負責：關鍵點偵測的準確度（那要用影片驗證，見 dev/videoBench.js）。
//
// 合成方式：手臂當成長 0.6 公尺的擺錘，用關鍵影格（時間 → 角度）做平滑內插，
// 再由手腕位置算出 front_w / dom_up / hit_h 等數值，速度用相鄰兩幀位置差。
import { describe, expect, it } from 'vitest';
import under from '../actions/vb_serve_under.json';
import over from '../actions/vb_serve_over.json';
import { createEngine } from './createEngine';
import type { EngineEvent } from './engine';
import { normalizeAction, validateAction, type ActionDef } from './schema';

const UNDER = normalizeAction(under as unknown as ActionDef);
const OVER = normalizeAction(over as unknown as ActionDef);
const DT = 33;
const ARM = 0.6;

type Values = Record<string, number | undefined>;
type Key = [number, number];

/** 關鍵影格之間用餘弦平滑內插 */
function interp(keys: Key[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
    if (t <= t1) { const u = (1 - Math.cos((Math.PI * (t - t0)) / (t1 - t0))) / 2; return v0 + (v1 - v0) * u; }
  }
  return keys[keys.length - 1][1];
}

function run(a: ActionDef, frames: Values[]): Extract<EngineEvent, { type: 'rep' }>[] {
  const eng = createEngine(a, { tolerance: 'normal', hand: 'right' });
  const out: EngineEvent[] = [];
  frames.forEach((v, i) => out.push(...eng.update(1000 + i * DT, v).events));
  return out.filter((e): e is Extract<EngineEvent, { type: 'rep' }> => e.type === 'rep');
}

interface UnderPlan {
  /** 擺臂角度關鍵影格（度，0 = 手臂垂直往下，正 = 往前） */
  swing: Key[];
  elbow: number;
  stance: number;
  /** 擊球前手臂先往前抬再擊球（常見錯誤：手先抬到胸口） */
  lift?: number;
  ms?: number;
}
const UNDER_GOOD: UnderPlan = { swing: [[0, 0], [300, 0], [900, -40], [1450, 75], [2200, 60], [3000, 0]], elbow: 170, stance: 0.25 };

/** 低手發球的 metric 序列 */
function underSeries(p: UnderPlan): Values[] {
  const out: Values[] = [];
  let prev: [number, number] | null = null;
  for (let t = 0; t <= (p.ms ?? 3500); t += DT) {
    const th = (interp(p.swing, t) * Math.PI) / 180;
    const fw = ARM * Math.sin(th), up = -ARM * Math.cos(th) + (p.lift ?? 0);
    const speed = prev ? Math.hypot(fw - prev[0], up - prev[1]) / (DT / 1000) : 0;
    prev = [fw, up];
    out.push({ wrist_speed: speed, speed_m: speed, front_w: fw, dom_up: up, elbow_up: up / 2, elbow: p.elbow, stance: p.stance });
  }
  return out;
}

interface OverPlan {
  /** 手腕相對肩膀：[時間, 往上公尺, 往前公尺] */
  path: [number, number, number][];
  elbowUp: number;
  tossUp: number;
  contactElbow: number;
  stance: number;
}
const OVER_GOOD: OverPlan = {
  path: [[0, -0.55, 0], [400, -0.4, 0.05], [1100, 0.15, -0.2], [1300, 0.15, -0.2], [1550, 0.55, 0.15], [1850, -0.3, 0.4], [2600, -0.55, 0]],
  elbowUp: 0.08, tossUp: 0.3, contactElbow: 170, stance: 0.25,
};

/** 高手發球的 metric 序列 */
function overSeries(p: OverPlan): Values[] {
  const out: Values[] = [];
  const ups: Key[] = p.path.map(([t, u]) => [t, u]), fws: Key[] = p.path.map(([t, , f]) => [t, f]);
  let prev: [number, number] | null = null;
  for (let t = 0; t <= 3200; t += DT) {
    const up = interp(ups, t), fw = interp(fws, t);
    const speed = prev ? Math.hypot(fw - prev[0], up - prev[1]) / (DT / 1000) : 0;
    prev = [fw, up];
    out.push({
      wrist_speed: speed, speed_m: speed, dom_up: up, hit_h: up - 0.2, front: fw,
      elbow_up: interp([[0, -0.3], [1000, p.elbowUp], [1400, p.elbowUp], [1600, 0.3], [2000, -0.2]], t),
      off_up: interp([[0, -0.5], [500, -0.5], [900, p.tossUp], [1300, p.tossUp], [1700, -0.4]], t),
      elbow: interp([[0, 170], [1100, 90], [1300, 90], [1550, p.contactElbow], [2000, 160]], t),
      stance: p.stance,
    });
  }
  return out;
}

describe('定義檔', () => {
  it.each([['低手發球', under], ['高手發球', over]])('%s 通過驗證', (_n, a) => expect(validateAction(a)).toEqual([]));
  it('都不需要身高校正（不用先站好對位）', () => {
    expect(UNDER.needs?.calibration).toBeFalsy();
    expect(OVER.needs?.calibration).toBeFalsy();
  });
});

describe('低手發球', () => {
  it('標準動作：切出一次、100 分', () => {
    const [t, ...rest] = run(UNDER, underSeries(UNDER_GOOD));
    expect(rest).toHaveLength(0);
    expect(t.failed).toEqual([]);
    expect(t.score.score).toBe(100);
  });

  it('連續發三球：三次', () => {
    const one = underSeries(UNDER_GOOD);
    expect(run(UNDER, [...one, ...one, ...one])).toHaveLength(3);
  });

  it('手臂微彎擊球：提示打直', () => {
    const [t] = run(UNDER, underSeries({ ...UNDER_GOOD, elbow: 140 }));
    expect(t.failed).toContain('bent_arm');
  });

  it('手肘彎很多（像運球、拍球）：不算發球，不講話', () => {
    expect(run(UNDER, underSeries({ ...UNDER_GOOD, elbow: 100 }))).toHaveLength(0);
  });

  it('手很久以前放在身後、之後才往前：不算（後擺要在 1 秒內）', () => {
    const swing: [number, number][] = [[0, 0], [300, -40], [600, -40], [900, 0], [2500, 0], [2900, 60], [3300, 0]];
    expect(run(UNDER, underSeries({ ...UNDER_GOOD, swing, ms: 4000 }))).toHaveLength(0);
  });

  it('沒有往後擺、直接往前推：不算一球（擺錘沒有經過身體後面）', () => {
    expect(run(UNDER, underSeries({ ...UNDER_GOOD, swing: [[0, 0], [600, 0], [1000, 40], [1400, 0]] }))).toHaveLength(0);
  });

  it('只往後擺一點點：切得出來，但提示後擺不足', () => {
    const [t] = run(UNDER, underSeries({ ...UNDER_GOOD, swing: [[0, 0], [300, 0], [800, -12], [1150, 75], [2200, 0]] }));
    expect(t.failed).toContain('no_backswing');
  });

  it('擊球後手就停住：提示往前送', () => {
    const [t] = run(UNDER, underSeries({ ...UNDER_GOOD, swing: [[0, 0], [300, 0], [900, -40], [1250, 30], [2200, 0]] }));
    expect(t.failed).toContain('no_follow');
  });

  it('兩腳併排站：提示前後站', () => {
    const [t] = run(UNDER, underSeries({ ...UNDER_GOOD, stance: 0 }));
    expect(t.failed).toContain('feet_square');
  });

  it('走路時手臂自然擺動：不算發球', () => {
    const walk: Values[] = [];
    for (let i = 0; i < 150; i++) {
      const th = 0.45 * Math.sin((2 * Math.PI * i * DT) / 1100);   // 前後約 ±25 度、1.1 秒一個週期
      const sp = ARM * 0.45 * ((2 * Math.PI) / 1.1) * Math.abs(Math.cos((2 * Math.PI * i * DT) / 1100));
      walk.push({ elbow_up: -0.3, wrist_speed: sp, speed_m: sp, front_w: ARM * Math.sin(th), dom_up: -ARM * Math.cos(th), elbow: 165, stance: 0.1 });
    }
    expect(run(UNDER, walk)).toHaveLength(0);
  });

  it('彎腰（像波比跳、運球）或兩腳在跑動：不算發球', () => {
    expect(run(UNDER, underSeries(UNDER_GOOD).map((v) => ({ ...v, trunk: 100 })))).toHaveLength(0);
    expect(run(UNDER, underSeries(UNDER_GOOD).map((v) => ({ ...v, feet_speed: 4 })))).toHaveLength(0);
  });

  it('大部分項目看不清楚（不給分）：就算有一項沒做到也不講話', () => {
    const eng = createEngine(UNDER, { tolerance: 'normal', hand: 'right' });
    const ev: EngineEvent[] = [];
    // 手腕、手肘的位置可信度很低，只剩前後腳看得清楚（而且沒做到）
    const low = { front_w: 0.1, dom_up: 0.1, elbow: 0.1, elbow_up: 0.1 };
    underSeries({ ...UNDER_GOOD, stance: 0 }).forEach((v, i) => ev.push(...eng.update(1000 + i * DT, v, [], { ...low, stance: 0.9 }).events));
    const e = ev.find((x) => x.type === 'rep' || x.type === 'partial');
    expect(e).toMatchObject({ kind: 'unconfirmed', verdict: 'undetermined', reason: 'evidence' });
    expect(ev.filter((e) => e.type === 'violation')).toHaveLength(0);
  });

  it('把高手發球餵給低手發球：不會切出', () => {
    expect(run(UNDER, overSeries(OVER_GOOD).map((v) => ({ ...v, front_w: v.front })))).toHaveLength(0);
  });
});

describe('高手發球', () => {
  it('標準動作：切出一次、100 分', () => {
    const [t, ...rest] = run(OVER, overSeries(OVER_GOOD));
    expect(rest).toHaveLength(0);
    expect(t.failed).toEqual([]);
    expect(t.score.score).toBe(100);
    expect(t.features.contact_top).toBeGreaterThan(0.3);
  });

  it('彎手臂在額頭前擊球：提示擊球點太低', () => {
    const p = { ...OVER_GOOD, path: OVER_GOOD.path.map(([t, u, f]) => [t, t === 1550 ? 0.25 : u, f] as [number, number, number]), contactElbow: 110 };
    const [t] = run(OVER, overSeries(p));
    expect(t.failed).toContain('low_contact');
  });

  it('球拋到頭後面：提示在身體前面擊球', () => {
    const p = { ...OVER_GOOD, path: OVER_GOOD.path.map(([t, u, f]) => [t, u, t === 1550 ? -0.2 : f] as [number, number, number]) };
    const [t] = run(OVER, overSeries(p));
    expect(t.failed).toContain('behind');
  });

  it('手肘沒抬到肩膀：提示拉弓', () => {
    const [t] = run(OVER, overSeries({ ...OVER_GOOD, elbowUp: -0.2 }));
    expect(t.failed).toContain('low_elbow');
  });

  it('拋球手沒抬起來：提示拋球', () => {
    const [t] = run(OVER, overSeries({ ...OVER_GOOD, tossUp: -0.3 }));
    expect(t.failed).toContain('low_toss');
  });

  it('彎腰或兩腳在跑動：不算發球', () => {
    expect(run(OVER, overSeries(OVER_GOOD).map((v) => ({ ...v, trunk: 100 })))).toHaveLength(0);
    expect(run(OVER, overSeries(OVER_GOOD).map((v) => ({ ...v, feet_speed: 4 })))).toHaveLength(0);
  });

  it('把低手發球餵給高手發球：不會切出（揮臂開始時手在肩膀以下）', () => {
    expect(run(OVER, underSeries(UNDER_GOOD).map((v) => ({ ...v, hit_h: (v.dom_up ?? 0) - 0.2, front: v.front_w })))).toHaveLength(0);
  });
});
