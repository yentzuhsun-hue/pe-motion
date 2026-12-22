// 驗收：棒壘球過肩投球（合成資料，以 metric 數值直接餵給引擎）。
// 不負責：關鍵點偵測的準確度（那要用影片驗證，見 dev/videoBench.js 與 README）。
//
// 合成方式：每個 metric 用關鍵影格（時間 → 值）做餘弦平滑內插。
// 好的投球：抬腿 → 投球手往後拉、前腳跨出 → 手肘抬到肩膀高度 → 出手 → 手往下揮到另一側、身體前壓。
import { describe, expect, it } from 'vitest';
import pitch from '../actions/bs_pitch.json';
import { createEngine } from './createEngine';
import type { EngineEvent } from './engine';
import { normalizeAction, validateAction, type ActionDef } from './schema';

const PITCH = normalizeAction(pitch as unknown as ActionDef);
const DT = 33;

type Values = Record<string, number | undefined>;
type Key = [number, number];

function interp(keys: Key[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
    if (t <= t1) { const u = (1 - Math.cos((Math.PI * (t - t0)) / (t1 - t0))) / 2; return v0 + (v1 - v0) * u; }
  }
  return keys[keys.length - 1][1];
}

/** 一次投球各 metric 的關鍵影格（出手約在 1500 毫秒） */
interface Plan { [metric: string]: Key[] | undefined }

const GOOD: Plan = {
  // 手腕在肩膀前方多少（公尺，往投球方向為正）：先往後拉，出手時到前面
  front: [[0, 0], [600, -0.05], [1150, -0.35], [1380, -0.2], [1500, 0.3], [1900, 0.2], [2600, 0]],
  // 手腕比肩膀高多少：拉到頭後、出手在頭的前上方，之後往下揮
  dom_up: [[0, -0.45], [600, -0.4], [1150, -0.1], [1380, 0.2], [1480, 0.15], [1650, -0.4], [1900, -0.6], [2600, -0.5]],
  // 手肘比肩膀高多少
  elbow_up: [[0, -0.3], [1150, -0.12], [1380, 0.03], [1500, -0.02], [1700, -0.25], [2600, -0.3]],
  // 前腳膝蓋比髖低多少（抬腿時接近 0）
  knee_up: [[0, -0.42], [400, -0.42], [750, -0.06], [950, -0.08], [1300, -0.4], [2600, -0.4]],
  // 兩腳前後距離（公尺，不分哪一腳在前：側面拍時模型偶爾把左右腳對調）
  stride: [[0, 0.05], [800, 0], [1300, 0.7], [2600, 0.7]],
  leg: [[0, 0.85]],
  // 投球手手腕比另一側髖部高多少：揮到另一側腰旁接近 0
  wrist_hip: [[0, 0.1], [1380, 0.75], [1650, 0.1], [1900, -0.05], [2600, 0]],
  trunk: [[0, 4], [1300, 8], [1600, 30], [1900, 38], [2600, 15]],
};

function series(p: Plan, ms = 3200): Values[] {
  const out: Values[] = [];
  for (let t = 0; t <= ms; t += DT) {
    const v: Values = {};
    for (const [k, keys] of Object.entries(p)) if (keys) v[k] = interp(keys, t);
    // 手臂高度 = 手腕、手肘取高的那個（手腕在快速揮臂時常常看不清楚）
    v.arm_h = Math.max(v.dom_up ?? -Infinity, v.elbow_up ?? -Infinity);
    out.push(v);
  }
  return out;
}

function run(frames: Values[], hand: 'right' | 'left' = 'right'): Extract<EngineEvent, { type: 'rep' }>[] {
  const eng = createEngine(PITCH, { tolerance: 'normal', hand });
  const out: EngineEvent[] = [];
  frames.forEach((v, i) => out.push(...eng.update(1000 + i * DT, v).events));
  return out.filter((e): e is Extract<EngineEvent, { type: 'rep' }> => e.type === 'rep');
}

const with_ = (patch: Plan): Plan => ({ ...GOOD, ...patch });

describe('過肩投球', () => {
  it('定義檔通過驗證', () => expect(validateAction(pitch)).toEqual([]));

  it('好的投球：切出一球、全部做到', () => {
    const r = run(series(GOOD));
    expect(r).toHaveLength(1);
    expect(r[0].failed).toEqual([]);
  });

  it('連投三球：三球', () => {
    const one = series(GOOD);
    expect(run([...one, ...one, ...one])).toHaveLength(3);
  });

  it('手肘沒抬到肩膀', () => {
    const r = run(series(with_({ elbow_up: [[0, -0.3], [1380, -0.2], [1500, -0.22], [1700, -0.3]], dom_up: [[0, -0.45], [1150, -0.1], [1380, 0.12], [1650, -0.4], [1900, -0.6]] })));
    expect(r).toHaveLength(1);
    expect(r[0].failed).toContain('low_elbow');
  });

  it('沒有跨步', () => {
    const r = run(series(with_({ stride: [[0, 0.05], [2600, 0.08]] })));
    expect(r[0].failed).toContain('short_stride');
  });

  it('手沒往後拉', () => {
    const r = run(series(with_({ front: [[0, 0], [1150, 0.02], [1380, 0.05], [1500, 0.3], [1900, 0.2]] })));
    expect(r[0].failed).toContain('no_arm_back');
  });

  it('投完手停在前面、沒往下揮', () => {
    const r = run(series(with_({ dom_up: [[0, -0.45], [1150, -0.1], [1380, 0.2], [1650, -0.2], [2600, -0.25]], wrist_hip: [[0, 0.1], [1380, 0.75], [1650, 0.45], [2600, 0.45]] })));
    expect(r).toHaveLength(1);
    expect(r[0].failed).toContain('no_follow');
  });

  it('沒抬腿：只是小提醒（polish），不算動作錯', () => {
    const r = run(series(with_({ knee_up: [[0, -0.42], [2600, -0.4]] })));
    expect(r[0].failed).toContain('no_leg_lift');
  });

  it('看不到臉（從背後拍）：要靠方向的項目跳過，不亂講', () => {
    const r = run(series(with_({ front: undefined, stride: undefined })));
    expect(r).toHaveLength(1);
    expect(r[0].failed).not.toContain('no_arm_back');
    expect(r[0].failed).not.toContain('short_stride');
    expect(r[0].skipped).toEqual(expect.arrayContaining(['no_arm_back', 'short_stride']));
  });

  it('波比跳：手往下放的同時整個人趴下（前傾超過 90 度）：不算、不講話', () => {
    const r = run(series(with_({ trunk: [[0, 4], [1300, 10], [1700, 80], [2000, 115], [2600, 115]] })));
    expect(r).toHaveLength(0);
  });

  it('本來就彎著腰（運球、防守）手往下：不算', () => {
    const r = run(series(with_({ trunk: [[0, 45], [2600, 45]] })));
    expect(r).toHaveLength(0);
  });

  it('身體完全沒前壓（揮臂後上身仍直立）：其他投球特徵都在，仍然是一次投球', () => {
    const r = run(series(with_({ trunk: [[0, 4], [2600, 12]] })));
    expect(r).toHaveLength(1);
    expect(r[0].evidence).toMatchObject({ known: 5, met: 4 });
  });

  it('只是把手舉起來很快放下（沒後拉、沒跨步、沒抬腿、沒前壓、手肘沒抬）：無法確認是投球，列為無法判定', () => {
    const eng = createEngine(PITCH, { tolerance: 'normal', hand: 'right' });
    const ev: EngineEvent[] = [];
    const frames = series(with_({ front: [[0, 0.1], [1500, 0.3], [2600, 0.1]], stride: [[0, 0.05]], knee_up: [[0, -0.42]], trunk: [[0, 4]], elbow_up: [[0, -0.3], [1380, -0.1], [1700, -0.3]] }));
    let last;
    frames.forEach((v, i) => { last = eng.update(1000 + i * DT, v); ev.push(...last.events); });
    expect(last!.counts).toEqual({ attempts: 1, recognized: 0, achieved: 0, improve: 0, undetermined: 1 });
    expect(ev.some((e) => e.type === 'violation')).toBe(false);
  });

  it('五個特徵都看得到、只做到一個：說出少了什麼（待改善），不算次數、不給等第、不糾正其他項目', () => {
    const eng = createEngine(PITCH, { tolerance: 'normal', hand: 'right' }), ev: EngineEvent[] = [];
    let last;
    series(with_({ front: [[0, 0.1], [1500, 0.3], [2600, 0.1]], stride: [[0, 0.05]], knee_up: [[0, -0.42]], trunk: [[0, 4]] })).forEach((v, i) => { last = eng.update(1000 + i * DT, v); ev.push(...last.events); });
    expect(last!.counts).toEqual({ attempts: 1, recognized: 0, achieved: 0, improve: 1, undetermined: 0 });
    const e = ev.find((x) => x.type === 'partial');
    expect(e).toMatchObject({ kind: 'unconfirmed', verdict: 'improve', grade: null, evidence: { known: 5, met: 1, need: 2 } });
    expect(e && 'lacking' in e && e.lacking).toHaveLength(2);
    expect(ev.some((x) => x.type === 'violation')).toBe(false);
  });

  it('手舉高再放下（2.5 秒放下，不是投球）：不算', () => {
    const r = run(series({ dom_up: [[0, -0.45], [800, 0.3], [1600, 0.3], [4100, -0.45]], elbow_up: [[0, -0.3], [800, 0.1], [1600, 0.1], [4100, -0.3]], leg: [[0, 0.85]], trunk: [[0, 4]] }, 4500));
    expect(r).toHaveLength(0);
  });
});
