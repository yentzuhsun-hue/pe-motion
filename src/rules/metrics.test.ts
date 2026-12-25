import { describe, expect, it } from 'vitest';
import { LANDMARK_INDEX } from '../pose/landmarks';
import { computeMetrics, type PoseFrame } from './metrics';

function frame(hand?: 'right' | 'left'): PoseFrame {
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  world[LANDMARK_INDEX.right_wrist] = { x: -0.3, y: -0.9, z: 0 }; // 右手舉高
  world[LANDMARK_INDEX.left_wrist] = { x: 0.3, y: 0.1, z: 0 };    // 左手放下
  world[LANDMARK_INDEX.nose] = { x: 0, y: -0.6, z: 0 };
  return { world, visibility: world.map(() => 1), hand };
}

describe('慣用手（dom_ / off_）', () => {
  const defs = { h: { fn: 'height' as const, points: ['dom_wrist', 'nose'] as [string, string] } };
  it('預設右手', () => { expect(computeMetrics(defs, frame(), 0.5).h).toBeCloseTo(0.3); });
  it('切成左手就改看左手', () => { expect(computeMetrics(defs, frame('left'), 0.5).h).toBeCloseTo(-0.7); });
  it('看不清楚的點回傳 undefined', () => {
    const f = frame();
    f.visibility[LANDMARK_INDEX.right_wrist] = 0.1;
    expect(computeMetrics(defs, f, 0.5).h).toBeUndefined();
  });
});

import { computeMetricSample, MetricComputer } from './metrics';
import type { MetricDef } from './schema';

function stand(): PoseFrame {
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const set = (n: keyof typeof LANDMARK_INDEX, x: number, y: number, z = 0) => { world[LANDMARK_INDEX[n]] = { x, y, z }; };
  // 左腿打直，右腿彎 90 度
  set('left_hip', 0.1, 0); set('left_knee', 0.1, 0.45); set('left_ankle', 0.1, 0.9);
  set('right_hip', -0.1, 0); set('right_knee', -0.1, 0.45); set('right_ankle', -0.1, 0.45, 0.45);
  return { world, visibility: world.map(() => 0.9) };
}

describe('best_ 點', () => {
  const defs: Record<string, MetricDef> = { k: { fn: 'angle', points: ['best_hip', 'best_knee', 'best_ankle'] } };
  it('同一個 metric 的 best_ 點一律取同一側', () => {
    const f = stand();
    // 右髖比較清楚、但左膝左踝比較清楚：總和是左側高，三點都要取左側（打直 = 180）
    f.visibility[LANDMARK_INDEX.right_hip] = 0.99; f.visibility[LANDMARK_INDEX.left_hip] = 0.6;
    f.visibility[LANDMARK_INDEX.left_knee] = 0.95; f.visibility[LANDMARK_INDEX.right_knee] = 0.6;
    f.visibility[LANDMARK_INDEX.left_ankle] = 0.95; f.visibility[LANDMARK_INDEX.right_ankle] = 0.6;
    expect(computeMetrics(defs, f, 0.5).k).toBeCloseTo(180);
  });
  it('右側整體比較清楚就整組換成右側', () => {
    const f = stand();
    for (const n of ['left_hip', 'left_knee', 'left_ankle'] as const) f.visibility[LANDMARK_INDEX[n]] = 0.55;
    expect(computeMetrics(defs, f, 0.5).k).toBeCloseTo(90);
  });
});

describe('可信度', () => {
  const defs: Record<string, MetricDef> = {
    kl: { fn: 'angle', points: ['left_hip', 'left_knee', 'left_ankle'] },
    kr: { fn: 'angle', points: ['right_hip', 'right_knee', 'right_ankle'] },
    avg: { fn: 'avg', of: ['kl', 'kr'] },
    diff: { fn: 'absDiff', of: ['kl', 'kr'] },
    mix: { fn: 'mix', of: ['kl', 'kr'], weights: [1, 0.5] },
  };
  it('= 用到的關鍵點 visibility 的最小值', () => {
    const f = stand();
    f.visibility[LANDMARK_INDEX.left_ankle] = 0.7;
    const s = computeMetricSample(defs, f, 0.5);
    expect(s.conf.kl).toBeCloseTo(0.7);
    expect(s.conf.kr).toBeCloseTo(0.9);
    expect(s.conf.avg).toBeCloseTo(0.7);
    expect(s.conf.diff).toBeCloseTo(0.7);
    expect(s.values.mix).toBeCloseTo(s.values.kl! + s.values.kr! * 0.5);
    expect(s.conf.mix).toBeCloseTo(0.7);
  });
  it('一側低於門檻時，平均只用看得到的那一側，可信度也只看那一側', () => {
    const f = stand();
    f.visibility[LANDMARK_INDEX.left_ankle] = 0.2;
    const s = computeMetricSample(defs, f, 0.5);
    expect(s.values.kl).toBeUndefined();
    expect(s.values.avg).toBeCloseTo(90);
    expect(s.conf.avg).toBeCloseTo(0.9);
    expect(s.values.diff).toBeUndefined();
    expect('diff' in s.conf).toBe(false);
    expect(s.values.mix, '加權相加：少一個就不給值，不能拿一半的數字當全部').toBeUndefined();
  });
});

describe('變化率與速度（需要前一幀）', () => {
  const defs: Record<string, MetricDef> = {
    k: { fn: 'angle', points: ['left_hip', 'left_knee', 'left_ankle'] },
    kRate: { fn: 'rate', of: 'k' },
    wristUp: { fn: 'speed', point: 'left_wrist', axis: 'up' },
    wrist: { fn: 'speed', point: 'left_wrist' },
  };
  const at = (bend: number, wristY: number): PoseFrame => {
    const f = stand();
    const r = (bend * Math.PI) / 180;
    f.world![LANDMARK_INDEX.left_ankle] = { x: 0.1, y: 0.45 + 0.45 * Math.cos(r), z: 0.45 * Math.sin(r) };
    f.world![LANDMARK_INDEX.left_wrist] = { x: 0.3, y: wristY, z: 0 };
    return f;
  };
  it('膝角每秒變化量與手腕往上速度', () => {
    const mc = new MetricComputer(defs);
    expect(mc.compute(at(0, 0), 0.5, 0).values.kRate).toBeUndefined(); // 第一幀沒有前一幀
    const s = mc.compute(at(30, -0.05), 0.5, 100);                       // 0.1 秒內彎 30 度、手腕上升 5 公分
    expect(s.values.kRate).toBeCloseTo(-300);
    expect(s.values.wristUp).toBeCloseTo(0.5);
    expect(s.values.wrist).toBeCloseTo(0.5);
  });
  it('兩幀相隔太久（掉幀、離開畫面）就不算，避免假速度', () => {
    const mc = new MetricComputer(defs);
    mc.compute(at(0, 0), 0.5, 0);
    expect(mc.compute(at(30, -0.3), 0.5, 1000).values.kRate).toBeUndefined();
  });
});

describe('鏡頭在動時', () => {
  const img = () => Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: 0.3 + i * 0.01, z: 0 }));
  const base = (): PoseFrame => ({ ...frame(), image: img(), scale: { pxPerHeight: 500, videoW: 1280, videoH: 720 } });
  const defs = {
    foot: { fn: 'elev' as const, point: 'left_foot_index' },
    hx: { fn: 'xpos' as const, point: 'mid_hip' },
    rel: { fn: 'vertical' as const, points: ['nose', 'left_ankle'] as [string, string] },
  };
  it('畫面絕對位置（elev、xpos）不算；同一幀兩點的相對距離照常', () => {
    const still = computeMetrics(defs, base(), 0.5);
    expect(still.foot).toBeDefined(); expect(still.hx).toBeDefined();
    const moving = computeMetrics(defs, { ...base(), cameraMoving: true }, 0.5);
    expect(moving.foot).toBeUndefined(); expect(moving.hx).toBeUndefined();
    expect(moving.rel).toBeCloseTo(still.rel!);
  });
});

describe('median：濾掉單幀跳動', () => {
  // 右手腕比鼻子高 0.3；第 4 幀手腕被認錯（跳到很低），中位數應該不受影響
  const defs = {
    raw: { fn: 'height' as const, points: ['dom_wrist', 'nose'] as [string, string] },
    m: { fn: 'median' as const, of: 'raw' },
  };
  it('一幀跳動被濾掉，延遲不超過兩幀', async () => {
    const { MetricComputer } = await import('./metrics');
    const mc = new MetricComputer(defs);
    const out: (number | undefined)[] = [];
    for (let i = 0; i < 8; i++) {
      const f = frame();
      if (i === 4) f.world![LANDMARK_INDEX.right_wrist] = { x: -0.3, y: 0.5, z: 0 };
      out.push(mc.compute(f, 0.5, i * 33).values.m);
    }
    expect(out[4]).toBeCloseTo(0.3);
    expect(out[5]).toBeCloseTo(0.3);
  });
  it('一開始有效幀不到一半時不給值', async () => {
    const { MetricComputer } = await import('./metrics');
    const mc = new MetricComputer(defs);
    expect(mc.compute(frame(), 0.5, 0).values.m).toBeUndefined();
    mc.compute(frame(), 0.5, 33);
    expect(mc.compute(frame(), 0.5, 66).values.m).toBeCloseTo(0.3);
  });
  it('掉幀（間隔太久）後重新累積', async () => {
    const { MetricComputer } = await import('./metrics');
    const mc = new MetricComputer(defs);
    for (let i = 0; i < 5; i++) mc.compute(frame(), 0.5, i * 33);
    expect(mc.compute(frame(), 0.5, 5000).values.m).toBeUndefined();
  });
});

describe('detrend：和最近幾秒的自己比（肩髖分離）', () => {
  // 肩線轉 deg 度（髖不動）；固定偏差 bias 模擬手交叉在胸前時肩線方向被認偏
  const shoulders = (deg: number) => {
    const f = frame(); const r = (deg * Math.PI) / 180;
    f.world![LANDMARK_INDEX.left_shoulder] = { x: -0.2 * Math.cos(r), y: -0.5, z: -0.2 * Math.sin(r) };
    f.world![LANDMARK_INDEX.right_shoulder] = { x: 0.2 * Math.cos(r), y: -0.5, z: 0.2 * Math.sin(r) };
    f.world![LANDMARK_INDEX.left_hip] = { x: -0.15, y: 0, z: 0 }; f.world![LANDMARK_INDEX.right_hip] = { x: 0.15, y: 0, z: 0 };
    return f;
  };
  const defs: Record<string, MetricDef> = {
    sep: { fn: 'twist', points: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'] },
    rel: { fn: 'detrend', of: 'sep', ms: 3000, angle: true },
    turn: { fn: 'abs', of: 'rel' },
  };
  it('固定偏 20 度站著不動：差值是 0（扣掉固定偏差）', () => {
    const mc = new MetricComputer(defs);
    let last: Record<string, number | undefined> = {};
    for (let i = 0; i < 60; i++) last = mc.compute(shoulders(20), 0.5, i * 50).values;
    expect(last.sep).toBeCloseTo(20); expect(last.rel).toBeCloseTo(0); expect(last.turn).toBeCloseTo(0);
  });
  it('站穩後轉 40 度：差值約 40；轉回來又接近 0', () => {
    const mc = new MetricComputer(defs);
    for (let i = 0; i < 60; i++) mc.compute(shoulders(20), 0.5, i * 50);
    expect(mc.compute(shoulders(60), 0.5, 3050).values.turn).toBeCloseTo(40);
    expect(mc.compute(shoulders(-20), 0.5, 3100).values.rel).toBeCloseTo(-40);
    expect(mc.compute(shoulders(20), 0.5, 3150).values.turn).toBeCloseTo(0);
  });
  it('一開始沒有歷史：基準就是當下，不會一開始就算成轉了', () => {
    const mc = new MetricComputer(defs);
    expect(mc.compute(shoulders(50), 0.5, 0).values.turn).toBeCloseTo(0);
  });
  it('偶爾掉幀不清空基準；reset（人離開）才重來', () => {
    const mc = new MetricComputer(defs);
    for (let i = 0; i < 40; i++) mc.compute(shoulders(0), 0.5, i * 50);
    expect(mc.compute(shoulders(40), 0.5, 2000 + 600).values.turn).toBeCloseTo(40);
    mc.reset();
    expect(mc.compute(shoulders(40), 0.5, 3000).values.turn).toBeCloseTo(0);
  });
  it('看不到肩膀時不給值', () => {
    const mc = new MetricComputer(defs);
    const f = shoulders(30); f.visibility[LANDMARK_INDEX.left_shoulder] = 0.1;
    expect(mc.compute(f, 0.5, 0).values.turn).toBeUndefined();
  });
});
