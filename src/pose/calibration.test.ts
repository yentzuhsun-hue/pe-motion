import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import type { Vec3 } from '../kinematics';
import { computeMetrics } from '../rules/metrics';
import { rng, squatFrame } from '../rules/fixtures/squatPose';
import { Calibrator, placementCue, placementHint, SteadyCue, type CalibInput } from './calibration';
import { LANDMARK_INDEX } from './landmarks';

const W = 1280, H = 720;
/** 合成一位站在畫面中的人：世界座標由 squatFrame 產生，畫面座標 = 正面投影（每公尺 k 個正規化高度） */
function person(o: { knee?: number; cx?: number; cy?: number; k?: number; jitter?: number; rand?: () => number; vis?: Record<string, number> } = {}): CalibInput {
  const f = squatFrame({ knee: o.knee ?? 176, yaw: 0, trunk: 0, visibility: o.vis });
  const k = o.k ?? 0.45, cx = o.cx ?? 0.5, cy = o.cy ?? 0.5, j = o.jitter ?? 0, r = o.rand ?? Math.random;
  const image = f.world!.map((p): Vec3 => ({ x: cx + (p.x * k * H) / W + j * r(), y: cy + p.y * k + j * r(), z: 0 }));
  return { image, world: f.world!, visibility: f.visibility };
}
const noseToHeelPx = (p: CalibInput) => {
  const n = p.image[LANDMARK_INDEX.nose], h = p.image[LANDMARK_INDEX.left_heel];
  return Math.hypot((h.x - n.x) * W, (h.y - n.y) * H);
};

describe('身高像素比校正', () => {
  it('站直不動 0.8 秒完成；一個身高 = 鼻到腳跟像素 ÷ 0.9', () => {
    const cal = new Calibrator();
    const p = person();
    let st;
    for (let t = 0; t <= CONFIG.calibration.holdMs + 33; t += 33) st = cal.push(t, p, W, H);
    expect(st!.phase).toBe('done');
    const res = st!.phase === 'done' ? st!.result : null;
    expect(res!.pxPerHeight).toBeCloseTo(noseToHeelPx(p) / CONFIG.calibration.noseToHeelRatio, 0);
  });

  it('量測中回報進度（0 → 1），畫面才能顯示進度條', () => {
    const cal = new Calibrator();
    const p = person();
    let st = cal.push(0, p, W, H);
    for (let t = 40; t <= 400; t += 40) st = cal.push(t, p, W, H);
    expect(st.phase === 'measuring' && st.progress).toBeCloseTo(0.5);
  });

  it('關鍵點有 ±0.3% 的抖動時，結果誤差 < 1%，變異係數很小', () => {
    const r = rng(3);
    const cal = new Calibrator();
    const truth = noseToHeelPx(person()) / CONFIG.calibration.noseToHeelRatio;
    let st;
    for (let t = 0; t <= 3100; t += 33) st = cal.push(t, person({ jitter: 0.003, rand: r }), W, H);
    const res = st!.phase === 'done' ? st!.result : null;
    expect(Math.abs(res!.pxPerHeight - truth) / truth).toBeLessThan(0.01);
    expect(res!.cv).toBeLessThan(0.01);
  });

  it('膝蓋彎著不算站直：不計時', () => {
    const cal = new Calibrator();
    for (let t = 0; t <= 4000; t += 33) expect(cal.push(t, person({ knee: 130 }), W, H)).toEqual({ phase: 'waiting', reason: 'notStraight' });
  });

  it('真的走到別的地方：從新位置重新量，量出來的是新位置的比例', () => {
    const cal = new Calibrator();
    for (let t = 0; t < 600; t += 33) cal.push(t, person(), W, H);
    const far = person({ cx: 0.6, k: 0.35 }); // 往旁邊、往後走：人變小
    let st, done = 0;
    for (let t = 600; t < 3000 && !done; t += 33) { st = cal.push(t, far, W, H); if (st.phase === 'done') done = t; }
    expect(done).toBeGreaterThan(600 + CONFIG.calibration.holdMs - 40);
    expect(st!.phase === 'done' && st!.result.pxPerHeight).toBeCloseTo(noseToHeelPx(far) / CONFIG.calibration.noseToHeelRatio, 0);
  });

  it('一直走動：量不完', () => {
    const cal = new Calibrator();
    for (let t = 0; t <= 5000; t += 33) expect(cal.push(t, person({ cx: 0.2 + t / 10000 }), W, H).phase).not.toBe('done');
  });

  it('一張看不清楚、一張跳掉：不重來，結果也不受影響（以前會從頭算 3 秒）', () => {
    const cal = new Calibrator(), p = person();
    let st, done = 0;
    for (let i = 0, t = 0; t < 3000 && !done; i++, t += 33) {
      const q = i === 8 ? person({ vis: { nose: 0.1 } }) : i === 14 ? person({ cx: 0.65 }) : p;
      st = cal.push(t, q, W, H); if (st.phase === 'done') done = t;
    }
    expect(done).toBeLessThan(CONFIG.calibration.holdMs + 100);
    expect(st!.phase === 'done' && st!.result.pxPerHeight).toBeCloseTo(noseToHeelPx(p) / CONFIG.calibration.noseToHeelRatio, 0);
  });

  it('側面站：被身體擋住的那側肩、髖看不清楚，照樣量得到', () => {
    const cal = new Calibrator(), p = person({ vis: { left_shoulder: 0.3, left_hip: 0.3, left_knee: 0.2, left_ankle: 0.2, left_heel: 0.2 } });
    let st;
    for (let t = 0; t <= 900; t += 33) st = cal.push(t, p, W, H);
    expect(st!.phase).toBe('done');
  });

  it('每秒只分析 3 張的慢裝置也量得完', () => {
    const cal = new Calibrator(), p = person();
    let st, done = 0;
    for (let t = 0; t < 6000 && !done; t += 333) { st = cal.push(t, p, W, H); if (st.phase === 'done') done = t; }
    expect(done).toBeGreaterThan(0);
    expect(done).toBeLessThan(2500);
  });

  it('趴著、平躺：身體雖然直，但不是身高的方向，不量', () => {
    const cal = new Calibrator(), p = person();
    const lying = { ...p, image: p.image.map((q): Vec3 => ({ x: 0.5 + ((q.y - 0.5) * H) / W, y: 0.5 + ((q.x - 0.5) * W) / H, z: 0 })) };
    for (let t = 0; t <= 2000; t += 33) expect(cal.push(t, lying, W, H)).toEqual({ phase: 'waiting', reason: 'notStraight' });
  });

  it('看不到鼻子或腳跟時等待，不會用殘缺的資料', () => {
    const cal = new Calibrator();
    const p = person({ vis: { nose: 0.2 } });
    expect(cal.push(0, p, W, H)).toEqual({ phase: 'waiting', reason: 'notVisible' });
  });
});

describe('對位指引', () => {
  it('站在中間、夠大：沒有指引', () => {
    const p = person();
    expect(placementHint(p.image, p.visibility)).toBeNull();
  });
  it('太遠（人在畫面裡太小）→ 往前', () => {
    const p = person({ k: 0.15 });
    expect(placementHint(p.image, p.visibility)).toBe('closer');
  });
  it('偏到畫面邊邊 → 往中間', () => {
    const p = person({ cx: 0.9 });
    expect(placementHint(p.image, p.visibility)).toBe('center');
  });
});

describe('站位指引（往哪裡移、手機怎麼調）', () => {
  const need = { feet: true, head: true };
  const cue = (p: CalibInput, mirror = false, wide = false) => placementCue(p.image, p.visibility, { need, mirror, wide });
  it('站在中間、夠大：沒有指引、沒有貼邊', () => {
    const r = cue(person());
    expect(r.cue).toBeNull();
    expect(r.edges).toEqual({ top: false, bottom: false, left: false, right: false });
  });
  it('太小 → 往前；趴姿（橫的）不說往前', () => {
    expect(cue(person({ k: 0.15 })).cue).toBe('forward');
    expect(cue(person({ k: 0.15 }), false, true).cue).toBeNull();
  });
  it('偏左 → 往畫面右邊；鏡像時同一個畫面方向對調', () => {
    expect(cue(person({ cx: 0.15 })).cue).toBe('right');
    expect(cue(person({ cx: 0.15 }), true).cue).toBe('left');
    expect(cue(person({ cx: 0.85 })).cue).toBe('left');
  });
  it('腳出下緣、頭上面有空間、人不大 → 手機放低；下緣標紅', () => {
    const r = cue(person({ cy: 0.85, k: 0.4 }));
    expect(r.cue).toBe('lower');
    expect(r.edges.bottom).toBe(true);
  });
  it('頭出上緣、腳下面有空間 → 手機放高', () => {
    expect(cue(person({ cy: 0.15, k: 0.4 })).cue).toBe('higher');
  });
  it('人比畫面還高（上下都出去，或斜手機也放不下）→ 往後退', () => {
    expect(cue(person({ k: 1.1 })).cue).toBe('back');
    expect(cue(person({ cy: 0.75, k: 0.8 })).cue).toBe('back');
  });
  it('這個動作用不到腳：腳出去不提醒', () => {
    expect(placementCue(person({ cy: 0.85, k: 0.4 }).image, person().visibility, { need: { feet: false, head: true }, mirror: false, wide: false }).cue).toBeNull();
  });
  it('提示要連續出現 0.6 秒才換：一幀一變的不會跳來跳去', () => {
    const st = new SteadyCue<string>(600);
    expect(st.push(0, 'back')).toBeNull();
    expect(st.push(700, 'back')).toBe('back');
    expect(st.push(733, 'lower')).toBe('back');
    expect(st.push(766, 'back')).toBe('back');
    expect(st.push(800, 'lower')).toBe('back');
    expect(st.push(1500, 'lower')).toBe('lower');
    expect(st.push(1533, null)).toBe('lower');
    expect(st.push(2200, null)).toBeNull();
  });
  it('站好了就快點收掉：「沒問題」只要 0.2 秒', () => {
    const st = new SteadyCue<string>(600, 200);
    st.push(0, 'back'); expect(st.push(600, 'back')).toBe('back');
    expect(st.push(700, null)).toBe('back');
    expect(st.push(900, null)).toBeNull();
  });
});

describe('以身高為單位的垂直距離（vertical）', () => {
  it('手腕比鼻子高 0.1 個身高', () => {
    const p = person();
    const pxPerHeight = noseToHeelPx(p) / CONFIG.calibration.noseToHeelRatio;
    const image = p.image.map((q) => ({ ...q }));
    image[LANDMARK_INDEX.right_wrist] = { x: 0.5, y: image[LANDMARK_INDEX.nose].y - (0.1 * pxPerHeight) / H, z: 0 };
    const defs = { h: { fn: 'vertical' as const, points: ['right_wrist', 'nose'] as [string, string] } };
    const frame = { world: p.world, image, visibility: p.visibility, scale: { pxPerHeight, videoW: W, videoH: H } };
    expect(computeMetrics(defs, frame, 0.5).h).toBeCloseTo(0.1, 3);
  });
  it('還沒校正時不給值（下游檢查會安靜跳過）', () => {
    const p = person();
    const defs = { h: { fn: 'vertical' as const, points: ['right_wrist', 'nose'] as [string, string] } };
    expect(computeMetrics(defs, { world: p.world, image: p.image, visibility: p.visibility }, 0.5).h).toBeUndefined();
  });
});
