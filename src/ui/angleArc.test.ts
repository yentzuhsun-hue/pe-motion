// 角度扇形：找出檢查量的關節角、扇形方向、看不清楚時不畫
import { describe, expect, it } from 'vitest';
import squat from '../actions/squat.json';
import lunge from '../actions/lunge.json';
import pushup from '../actions/pushup.json';
import volleySet from '../actions/volleyball_set.json';
import { CONFIG } from '../config';
import { LANDMARK_INDEX, type LandmarkName } from '../pose/landmarks';
import type { PosePoint } from '../pose/landmarker';
import { checkMetric, type ActionDef } from '../rules/schema';
import { angleGeom, buildArc, correction, inclineGeom, rayAt, resolveAngleMetric } from './angleArc';

const A = (x: unknown) => x as ActionDef;

function pose(pts: Partial<Record<LandmarkName, [number, number, number?]>>): PosePoint[] {
  const out: PosePoint[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  for (const [n, [x, y, v]] of Object.entries(pts)) out[LANDMARK_INDEX[n as LandmarkName]] = { x, y, z: 0, visibility: v ?? 0.9 };
  return out;
}

describe('找出關節角', () => {
  it('深蹲膝角、軀幹前傾', () => {
    expect(resolveAngleMetric(A(squat), 'knee')).toMatchObject({ kind: 'angle', points: ['best_hip', 'best_knee', 'best_ankle'] });
    expect(resolveAngleMetric(A(squat), 'trunk')).toMatchObject({ kind: 'incline', points: ['mid_hip', 'mid_shoulder'] });
  });

  it('深蹲：位置照膝蓋畫，度數用換算過的那個（和判定同一個數字）；還沒換算時用立體角度', () => {
    const side = pose({ left_hip: [0.4, 0.5], left_knee: [0.5, 0.6], left_ankle: [0.45, 0.8], right_hip: [0.4, 0.5, 0.2], right_knee: [0.5, 0.6, 0.2], right_ankle: [0.45, 0.8, 0.2] });
    const o = { w: 600, h: 900, hand: 'right' as const, minVis: 0.5, range: [null, 100] as [null, number], label: '膝角', tone: 'form' as const };
    for (const m of ['knee', 'knee_h', checkMetric(A(squat), A(squat).checks.find((c) => c.id === 'depth')!)!]) {
      expect(buildArc(A(squat), m, side, { knee: 88, knee_h: 88, knee_3d: 110 }, o)?.value, m).toBe(88);
    }
    expect(buildArc(A(squat), 'knee', side, { knee: 110, knee_3d: 110 }, o)?.value).toBe(110);
  });

  it('換算量到底（45 度）的寫「≤」，其他的不寫；上身前傾沒有這回事', () => {
    const p = pose({ left_hip: [0.4, 0.5], left_knee: [0.5, 0.6], left_ankle: [0.45, 0.8], left_shoulder: [0.5, 0.2], right_shoulder: [0.5, 0.2], right_hip: [0.4, 0.5] });
    const o = { w: 600, h: 900, hand: 'right' as const, minVis: 0.5, range: null, label: '膝角', tone: 'form' as const }, low = CONFIG.standing.minDeg;
    expect(buildArc(A(squat), 'knee_h', p, { knee_h: low, knee_3d: 60 }, o)).toMatchObject({ value: low, low: true });
    expect(buildArc(A(squat), 'knee_h', p, { knee_h: low + 1, knee_3d: 60 }, o)).toMatchObject({ value: low + 1, low: false });
    expect(buildArc(A(squat), 'trunk', p, { trunk: 30 }, o)).toMatchObject({ value: 30, low: false });
  });

  it('距離、比例不是角度：不畫', () => {
    expect(resolveAngleMetric(A(squat), 'knee_width')).toBeNull();
    expect(resolveAngleMetric(A(pushup), 'body_offset')).toBeNull();
    expect(resolveAngleMetric(A(squat), 'knee_diff')).toBeNull();
  });

  it('弓箭步前腳（左右取小的）：看這一幀是哪一腳', () => {
    const at = (v: Record<string, number>) => { const m = resolveAngleMetric(A(lunge), 'knee_front', v)!; return [m.points[1], m.metric]; };
    // 度數用換算過的（knee_lh、knee_rh）；還沒換算時用立體角度
    expect(at({ knee_front: 95, knee_l: 95, knee_lh: 95, knee_l3: 106, knee_r: 160, knee_r3: 160 })).toEqual(['left_knee', 'knee_lh']);
    expect(at({ knee_front: 92, knee_l: 150, knee_l3: 150, knee_r: 92, knee_r3: 92 })).toEqual(['right_knee', 'knee_r3']);
  });

  // 計次看兩手平均（不是某一個關節，畫不出來），所以提示要另外看其中一隻手，不然角度和箭頭會不見
  it('上手傳球提示「推球沒伸直」「直臂接球」時，都找得到要畫的手肘', () => {
    const v = { elbow: 150, elbow_lo: 120, elbow_l: 120, elbow_r: 150 }, set = A(volleySet);
    const joint = (id: string) => resolveAngleMetric(set, checkMetric(set, set.checks.find((c) => c.id === id)!)!, v)?.metric;
    expect(joint('extend')).toBe('elbow_r');
    expect(joint('shape')).toBe('elbow_l');
    expect(resolveAngleMetric(set, 'elbow_avg', v)).toBeNull();
  });
});

describe('扇形方向', () => {
  it('關節角：從第一根骨頭轉到第二根骨頭', () => {
    // 髖在膝上方、踝在膝右邊：90 度那條線要指向踝
    const g = angleGeom({ x: 0, y: -100 }, { x: 0, y: 0 }, { x: 100, y: 0 });
    expect(rayAt(g, 90)).toBeCloseTo(0);
    const g2 = angleGeom({ x: 0, y: -100 }, { x: 0, y: 0 }, { x: -100, y: 0 });
    expect(Math.abs(rayAt(g2, 90))).toBeCloseTo(Math.PI);
  });

  it('一根骨頭在畫面上縮得很短（朝向鏡頭）：從另一根骨頭起算', () => {
    // 大腿只剩 5 像素、小腿 100 像素朝下：起點是小腿，90 度那條線轉向大腿那一側
    const g = angleGeom({ x: 5, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 100 });
    expect(g.ref).toBeCloseTo(Math.PI / 2);
    expect(rayAt(g, 90)).toBeCloseTo(0);
    expect(g.r).toBeCloseTo(40);
  });

  it('和垂直線的夾角：從正上方轉向肩膀那一側', () => {
    const g = inclineGeom({ x: 0, y: 0 }, { x: 100, y: -100 });
    expect(rayAt(g, 0)).toBeCloseTo(-Math.PI / 2);
    expect(rayAt(g, 45)).toBeCloseTo(-Math.PI / 4);
    expect(inclineGeom({ x: 0, y: 0 }, { x: -50, y: -100 }).sign).toBe(-1);
  });
});

describe('從骨架算出扇形', () => {
  const o = { w: 1000, h: 1000, hand: 'right' as const, minVis: 0.5, range: [null, 100] as [null, number], label: '膝角', tone: 'form' as const };
  const side = pose({ left_hip: [0.5, 0.4], left_knee: [0.5, 0.6], left_ankle: [0.7, 0.6], right_hip: [0.5, 0.4, 0.2], right_knee: [0.5, 0.6, 0.2], right_ankle: [0.6, 0.8, 0.2] });

  it('頂點在看得清楚那一側的膝蓋，度數用引擎的值', () => {
    const arc = buildArc(A(squat), 'knee', side, { knee: 112 }, o)!;
    expect(arc).toMatchObject({ vx: 500, vy: 600, value: 112, label: '膝角' });
    expect(arc.r).toBeCloseTo(80);
  });

  it('看不清楚或沒有數值：不畫', () => {
    const dim = pose({ left_hip: [0.5, 0.4, 0.2], left_knee: [0.5, 0.6, 0.2], left_ankle: [0.7, 0.6, 0.2] });
    expect(buildArc(A(squat), 'knee', dim, { knee: 112 }, o)).toBeNull();
    expect(buildArc(A(squat), 'knee', side, {}, o)).toBeNull();
    expect(buildArc(A(squat), 'knee_width', side, { knee_width: 0.7 }, o)).toBeNull();
  });
});

describe('修正方向的箭頭（學生畫面）', () => {
  it('在目標範圍內不畫；不夠時往目標轉，最多畫 60 度', () => {
    expect(correction(90, [null, 100])).toBe(0);
    expect(correction(120, [null, 100])).toBe(-20); // 膝角要變小：再蹲低一點
    expect(correction(30, [45, null])).toBe(15); // 角度要變大
    expect(correction(170, [null, 100])).toBe(-60);
    expect(correction(50, [60, 80])).toBe(10);
    expect(correction(50, null)).toBe(0);
  });
});
