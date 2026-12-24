import { describe, expect, it } from 'vitest';
import { buildFigure, markedAngles, toPoseFrame, type PoseSpec } from '../ui/figure';
import { HOW_TO_POSES } from '../ui/howToPoses';
import { LANDMARK_INDEX } from '../pose/landmarks';
import { deg5, JOINT_CURVES, jointAngles, jointKey, jointRange, JOINTS } from './joints';

const of = (p: PoseSpec) => { const f = toPoseFrame(buildFigure(p)); return jointAngles(f.world, f.visibility, 0.5); };

describe('全身關節角度', () => {
  it('站直：髖、膝、頭頸 180，踝 90，上身 0', () => {
    const v = of({ view: 'side' });
    for (const s of ['left', 'right'] as const) {
      expect(v[jointKey('knee', s)]).toBeCloseTo(180, 0); expect(v[jointKey('hip', s)]).toBeGreaterThan(170); expect(v[jointKey('ankle', s)]).toBeCloseTo(90, 0);
    }
    expect(v[jointKey('trunk')]).toBeCloseTo(0, 0); expect(v[jointKey('neck')]).toBeGreaterThan(170);
  });
  it('寫進去彎幾度就量到幾度：平舉的肩 90、手肘 90、膝 90、腳踝往上勾 20', () => {
    const v = of({ view: 'side', lArm: [[90, 0], [180, 0]], rArm: [[90, 0], [90, 0]], lLeg: [[90, 0], [0, 0]], rLeg: [[0, 0], [0, 0], [110, 0]] });
    expect(v[jointKey('shoulder', 'left')]).toBeCloseTo(90, 0); expect(v[jointKey('elbow', 'left')]).toBeCloseTo(90, 0); expect(v[jointKey('elbow', 'right')]).toBeCloseTo(180, 0);
    expect(v[jointKey('knee', 'left')]).toBeCloseTo(90, 0); expect(v[jointKey('ankle', 'right')]).toBeCloseTo(70, 0);
  });
  it('說明圖上標的膝、肘、髖、肩度數，和這張表一樣（取到 5 度）', () => {
    let n = 0;
    for (const keys of Object.values(HOW_TO_POSES)) for (const k of keys) {
      if (Array.isArray(k.pose)) continue;
      const v = of(k.pose);
      for (const m of markedAngles([buildFigure(k.pose)], k.marks)) {
        const q = /^([lr])?.*?(knee|elbow|hip|shoulder)/.exec(m.key); if (!q?.[1]) continue;
        const x = v[jointKey(q[2] as 'knee', q[1] === 'l' ? 'left' : 'right')]; if (x === undefined) continue;
        n++; expect(Math.abs(m.label - x), `${k.name} ${m.key}`).toBeLessThanOrEqual(5);
      }
    }
    expect(n).toBeGreaterThan(12);
  });
  it('有一個點看不到，那個關節就沒有數字，其他的照給', () => {
    const f = toPoseFrame(buildFigure({ view: 'front' })), vis = [...f.visibility]; vis[LANDMARK_INDEX.left_ankle] = 0.3;
    const v = jointAngles(f.world, vis, 0.5);
    expect(v[jointKey('knee', 'left')]).toBeUndefined(); expect(v[jointKey('ankle', 'left')]).toBeUndefined(); expect(v[jointKey('hip', 'left')]).toBeDefined(); expect(v[jointKey('knee', 'right')]).toBeDefined();
    expect(jointAngles(null, [], 0.5)).toEqual({});
  });
  it('每個關節都能畫曲線，名字不重複；量不準的手腕不在裡面', () => {
    expect(JOINT_CURVES).toHaveLength(JOINTS.filter((j) => j.sides).length * 2 + JOINTS.filter((j) => !j.sides).length);
    expect(new Set(JOINT_CURVES.map((j) => j.key)).size).toBe(JOINT_CURVES.length); expect(JOINT_CURVES.some((j) => /腕/.test(j.label))).toBe(false);
    expect(Object.keys(of({ view: 'front' })).sort()).toEqual(JOINT_CURVES.map((j) => j.key).sort());
  });
  it('最小到最大：前後各去掉 2%，一格認錯不會撐大範圍', () => {
    const frames = Array.from({ length: 100 }, (_, i) => ({ values: { k: i === 50 ? 5 : 90 + (i % 10) } }));
    expect(jointRange(frames, 'k')).toEqual([90, 99]); expect(jointRange(frames.slice(0, 2), 'k')).toBeNull(); expect(jointRange(frames, 'x')).toBeNull();
    expect(deg5(92.6)).toBe(95);
  });
});
