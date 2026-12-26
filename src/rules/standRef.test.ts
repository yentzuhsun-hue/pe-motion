// 深蹲的膝角改從畫面上「髖部比腳踝高多少」換算（AUDIT.md 第 58 節）：角度對不對、什麼時候不該給、左右認反、走動、停在底下。
import { describe, expect, it } from 'vitest';
import lunge from '../actions/lunge.json';
import squat from '../actions/squat.json';
import { CONFIG } from '../config';
import { LANDMARK_NAMES } from '../pose/landmarks';
import { REP_NUMBER } from '../ui/repNumbers';
import { squatFrame, type SquatPose } from './fixtures/squatPose';
import { computeMetrics, MetricComputer, usesImagePosition, type PoseFrame } from './metrics';
import { metricRefs, validateAction, type ActionDef } from './schema';
import { StandRef, type Legs } from './standRef';

const SQUAT = squat as unknown as ActionDef, DT = 1000 / 30;
/** 只看換算本身：換算不出來就不給值 */
const PURE: ActionDef['metrics'] = { ...SQUAT.metrics, knee_h: { fn: 'kneeByHeight', of: 'knee_3d' } };
const still = (n: number, o: Partial<SquatPose> = {}): SquatPose[] => Array.from({ length: n }, () => ({ knee: 172, ...o }));
/** 跑一串姿勢，回傳最後一格的膝角（畫面換算、立體） */
function last(poses: SquatPose[], edit: (f: PoseFrame, i: number) => PoseFrame = (f) => f, metrics = SQUAT.metrics) {
  const m = new MetricComputer(metrics);
  let v: Record<string, number | undefined> = {};
  poses.forEach((p, i) => { v = m.compute(edit(squatFrame(p), i), CONFIG.pose.minVisibility, i * DT).values; });
  return v;
}

describe('深蹲的膝角：從畫面上髖部的高度換算', () => {
  it('站直不動之後蹲到 50–115 度：正面、斜 45 度、側面都差不到 8 度', () => {
    for (const yaw of [0, 45, 90]) for (const knee of [50, 70, 90, 100, 115]) {
      const v = last([...still(12, { yaw }), { knee, yaw }]);
      expect(Math.abs(v.knee_h! - knee), `轉 ${yaw} 度、${knee} 度 → ${v.knee_h?.toFixed(1)}`).toBeLessThan(8);
      expect(v.knee).toBe(v.knee_h);
    }
  });
  it('立體座標整段少彎 20 度（模型的偏差）時，換算出來的不受影響', () => {
    const bias = (f: PoseFrame, k: number) => ({ ...f, world: squatFrame({ knee: k, yaw: 45 }).world });
    const a = last([...still(12), { knee: 80 }]), b = last([...still(12), { knee: 80 }], (f, i) => (i === 12 ? bias(f, 100) : f));
    expect(b.knee_3d! - a.knee_3d!).toBeCloseTo(20, 0);
    expect(b.knee_h).toBeCloseTo(a.knee_h!, 5);
  });
  it('還沒看過站直：換算不出來；計次照立體座標，深度不給（其他運動才不會被說成「已達成」）', () => {
    const p = [{ knee: 100 }, { knee: 100 }, { knee: 100 }];
    expect(last(p, undefined, PURE).knee_h).toBeUndefined();
    const v = last(p);
    expect(v.knee).toBe(v.knee_3d);
    expect(v.knee_h).toBeUndefined();
  });
  it('腿打直時用立體角度，不會因為站寬一點、髖部低 2% 就變成彎 20 度', () => {
    const r = new StandRef(), L = (h: number): Legs => [{ h, y: 0.9, vis: 1 }, { h, y: 0.9, vis: 1 }];
    for (let i = 0; i < 12; i++) r.push(i * DT, L(0.4), 172);
    expect(r.push(12 * DT, L(0.4 * 0.97), 168)!).toBeGreaterThan(160);
  });
  it('走近鏡頭之後先不給，重新站好就用新的高度', () => {
    const near = { scale: 1.12, shiftX: 0.1 };
    const away = last([...still(12), { knee: 90, scale: 0.8 }]);
    expect(away.knee_h, '腳踝已經不在原來的高度').toBeDefined(); // 站的地方（畫面高 0.95）沒變：只有縮放時腳踝不動，仍然用舊的
    const r = new StandRef(), L = (h: number, y: number): Legs => [{ h, y, vis: 1 }, { h, y, vis: 1 }];
    for (let i = 0; i < 12; i++) r.push(i * DT, L(0.4, 0.9), 172);
    expect(r.push(12 * DT, L(0.3, 0.96), 100)).toBeUndefined();
    for (let i = 13; i < 25; i++) r.push(i * DT, L(0.45, 0.96), 172);
    const half = r.push(25 * DT, L(0.45 * 0.75, 0.96), 100)!;
    expect(half).toBeGreaterThan(90); expect(half).toBeLessThan(105);
    const v = last([...still(12), ...still(20, near), { knee: 90, ...near }]);
    expect(Math.abs(v.knee_h! - 90)).toBeLessThan(8);
  });
  it('蹲著停 10 秒：不會把蹲著的高度當成站直', () => {
    const v = last([...still(12), ...Array.from({ length: 300 }, () => ({ knee: 85 }))]);
    expect(Math.abs(v.knee_h! - 85)).toBeLessThan(8);
  });
  it('一開始膝蓋微彎站著，後來才站直：基準會往上修', () => {
    const v = last([...still(12, { knee: 158 }), ...still(5, { knee: 172 }), { knee: 90 }]);
    expect(Math.abs(v.knee_h! - 90)).toBeLessThan(8);
  });
  it('左右腳被認反的那一格：角度不跳', () => {
    const swap = (f: PoseFrame): PoseFrame => {
      const im = f.image!.map((p) => ({ ...p }));
      for (const [a, b] of [[23, 24], [25, 26], [27, 28]]) { const t = im[a]; im[a] = im[b]; im[b] = t; }
      // 兩側的高度本來就差一點（斜拍時近的那條腿比較長）
      return { ...f, image: im };
    };
    const lean = (f: PoseFrame): PoseFrame => ({ ...f, image: f.image!.map((p, i) => ([24, 26, 28].includes(i) ? { ...p, y: 0.95 - (0.95 - p.y) * 0.94 } : p)) });
    const seq = [...still(12), { knee: 90 }], a = last(seq, lean), b = last(seq, (f, i) => (i === 12 ? swap(lean(f)) : lean(f)));
    expect(Math.abs(a.knee_h! - b.knee_h!)).toBeLessThan(1);
  });
  it('只看得清楚一條腿時只用那條', () => {
    const hide = { visibility: { left_hip: 0.52, left_knee: 0.52, left_ankle: 0.52 } }, junk = (f: PoseFrame): PoseFrame => ({ ...f, image: f.image!.map((p, i) => (i === 27 ? { ...p, y: p.y - 0.08 } : p)) });
    const v = last([...still(12, hide), { knee: 90, ...hide }], (f, i) => (i === 12 ? junk(f) : f));
    expect(Math.abs(v.knee_h! - 90)).toBeLessThan(8);
  });
  it('鏡頭動過：以前記的站直高度不能再用；計次、深度先用扣掉偏差的立體座標，重新站好才換算', () => {
    const cam = (from: number, to: number) => (f: PoseFrame, i: number) => (i >= from && i <= to ? { ...f, cameraMoving: true } : f);
    for (const poses of [[...still(12), { knee: 100 }], [...still(12), { knee: 160 }, { knee: 100 }]]) { // 正在動、剛停下來
      expect(last(poses, cam(12, 12), PURE).knee_h).toBeUndefined();
      const v = last(poses, cam(12, 12));
      expect(v.knee).toBe(v.knee_h); expect(v.knee!).toBeCloseTo(v.knee_3d! - CONFIG.standing.biasDeg, 5);
    }
    const again = last([...still(12), { knee: 160 }, ...still(12), { knee: 100 }], cam(12, 12), PURE);
    expect(Math.abs(again.knee_h! - 100)).toBeLessThan(8);
    expect(usesImagePosition(SQUAT)).toBe(true); expect(usesImagePosition(lunge as unknown as ActionDef)).toBe(true);
  });
  it('換算不出來時用的角度：站直的人不扣，免得站起來也不算站直；最低一樣只給到 45 度', () => {
    const r = new StandRef();
    r.moved();
    expect(r.fallback(152, true)).toBe(152); expect(r.fallback(128, true)).toBe(106); expect(r.fallback(60, false)).toBe(CONFIG.standing.minDeg);
    expect(r.fallback(undefined, true)).toBeUndefined();
    const fresh = new StandRef(); // 鏡頭沒動過、只是還沒看過站直：計次用原本的角度，深度不給
    expect([fresh.fallback(110, true), fresh.fallback(110, false)]).toEqual([110, undefined]);
    const f = [130, 135, 140, 145, 150].map((x) => r.fallback(x, false)!);
    for (let i = 1; i < f.length; i++) expect(f[i]).toBeGreaterThan(f[i - 1]); // 一路往上，不會倒退
  });
  it('最低只給到 45 度，畫面上寫「≤ 45°」用的是同一個數字', () => {
    expect(last([...still(12), { knee: 30 }]).knee_h).toBe(CONFIG.standing.minDeg);
    expect(REP_NUMBER.squat.floor).toBe(CONFIG.standing.minDeg);
  });
  it('換人、重新對位會忘掉上一位的高度', () => {
    const r = new StandRef(), L: Legs = [{ h: 0.4, y: 0.9, vis: 1 }, { h: 0.4, y: 0.9, vis: 1 }];
    for (let i = 0; i < 12; i++) r.push(i * DT, L, 172);
    r.reset();
    expect(r.push(13 * DT, [{ h: 0.3, y: 0.9, vis: 1 }, null], 110)).toBeUndefined();
  });
});

describe('弓箭步的膝角：只看一條腿、用髖到腳踝的直線距離', () => {
  const LUNGE = lunge as unknown as ActionDef, P = (x: number, y: number) => ({ x, y, z: 0 }), aspect = 9 / 16;
  /** 側面的弓箭步（畫面高 = 1、腿長 0.4）：兩條腿各自從髖部往前、往後張開，膝蓋彎到 deg 度；heel = 後腳跟抬高多少 */
  function frame(front: number, rear: number, o: { swing?: number; heel?: number; floor?: number; hips?: number } = {}): PoseFrame {
    const L = 0.2, floor = o.floor ?? 0.95, sw = ((o.swing ?? 0) * Math.PI) / 180, image = LANDMARK_NAMES.map(() => P(0.5, 0.5)), world = LANDMARK_NAMES.map(() => P(0, 0));
    const dF = 2 * L * Math.sin((front * Math.PI) / 360), dR = 2 * L * Math.sin((rear * Math.PI) / 360);
    const hipY = floor - dF * Math.cos(sw), put = (s: 'left' | 'right', d: number, dir: number, deg: number, y: number) => {
      const dx = Math.sqrt(Math.max(0, d * d - (y - hipY) ** 2)) * dir;
      image[LANDMARK_NAMES.indexOf(`${s}_hip`)] = P(0.5, hipY); image[LANDMARK_NAMES.indexOf(`${s}_ankle`)] = P(0.5 + dx / aspect, y);
      // 立體座標故意少彎 12 度：換算不能受它影響
      const t = (((180 - Math.min(180, deg + 12)) * Math.PI) / 180), k = P(0, 0.45);
      world[LANDMARK_NAMES.indexOf(`${s}_hip`)] = P(0, 0); world[LANDMARK_NAMES.indexOf(`${s}_knee`)] = k; world[LANDMARK_NAMES.indexOf(`${s}_ankle`)] = { x: 0.45 * Math.sin(t), y: k.y + 0.45 * Math.cos(t), z: 0 };
    };
    put('left', dF, 1, front, floor); put('right', dR, -1, rear, floor - (o.heel ?? 0));
    // 肩膀在髖部上面 0.25；hips = 兩髖在畫面上的左右距離（軀幹長的幾倍），側面拍約 0.08、正面約 0.4
    for (const s of ['left', 'right'] as const) { image[LANDMARK_NAMES.indexOf(`${s}_shoulder`)] = P(0.5, hipY - 0.25); const h = image[LANDMARK_NAMES.indexOf(`${s}_hip`)]; h.x += ((o.hips ?? 0.08) * 0.25 * (s === 'left' ? 0.5 : -0.5)) / aspect; }
    return { world, image, visibility: LANDMARK_NAMES.map(() => 0.9), hand: 'right', aspect } as PoseFrame;
  }
  const run = (frames: PoseFrame[]) => { const m = new MetricComputer(LUNGE.metrics); let v: Record<string, number | undefined> = {}; frames.forEach((f, i) => { v = m.compute(f, 0.5, i * DT).values; }); return v; };
  const stand = () => Array.from({ length: 12 }, () => frame(172, 172));
  it('前後腳張開、各彎到 70–110 度（後腳要踩得到地）：兩邊都差不到 4 度，不受立體座標少彎影響', () => {
    for (const [f, r] of [[90, 85], [110, 100], [70, 95]]) {
      const v = run([...stand(), frame(f, r, { swing: 28 })]);
      expect(Math.abs(v.knee_lh! - f), `前腳 ${f} → ${v.knee_lh}`).toBeLessThan(4); expect(Math.abs(v.knee_rh! - r), `後腳 ${r} → ${v.knee_rh}`).toBeLessThan(4);
      expect(v.knee_front).toBe(Math.min(v.knee_lh!, v.knee_rh!));
    }
  });
  it('後腳跟抬起來：照樣算；往鏡頭走近（踩的地方變低）就改用立體角度', () => {
    expect(run([...stand(), frame(95, 88, { swing: 28, heel: 0.05 })]).knee_rh).toBeDefined();
    const near = run([...stand(), frame(95, 88, { swing: 28, floor: 0.99 })]);
    expect([near.knee_lh, near.knee_rh]).toEqual([undefined, undefined]);
    expect(near.knee_front).toBeCloseTo(100, 0);
  });
  it('鏡頭動過、人在畫面上變小：不會把變小當成膝蓋彎下去（真人影片：投手投完球，鏡頭一直跟著動）', () => {
    const small = (f: PoseFrame, k: number): PoseFrame => ({ ...f, image: f.image!.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * k, y: 0.95 - (0.95 - p.y) * k })) });
    const pose = [...stand(), small(frame(172, 172), 0.85), small(frame(135, 140, { swing: 10 }), 0.85)];
    expect(run(pose).knee_lh!, '沒有鏡頭移動的資訊時會算錯').toBeLessThan(110);
    const v = run(pose.map((f, i) => (i === 12 ? { ...f, cameraMoving: true } : f)));
    expect(v.knee_lh).toBeUndefined(); expect(v.knee_front).toBeCloseTo(147, 0); // 立體座標（這裡故意少彎 12 度）
  });
  it('正面或斜前方拍（兩髖在畫面上分開）：不換算，用立體角度', () => {
    const v = run([...stand(), frame(95, 88, { swing: 28, hips: 0.32 })]);
    expect([v.knee_lh, v.knee_rh]).toEqual([undefined, undefined]);
    expect(v.knee_front).toBeCloseTo(100, 0);
  });
});

describe('膝蓋往內靠：畫面上兩膝、兩踝的左右距離比', () => {
  const ratio = (o: SquatPose) => computeMetrics({ w: { fn: 'imgSpread', points: ['left_knee', 'right_knee', 'left_ankle', 'right_ankle'] } }, squatFrame(o), 0.5).w;
  it('正面、斜 45 度一樣；膝蓋往內 6 公分約 0.54', () => {
    for (const yaw of [0, 30, 45]) { expect(ratio({ knee: 90, yaw })).toBeCloseTo(1, 2); expect(ratio({ knee: 90, yaw, valgus: 0.06 })).toBeCloseTo(0.54, 1); }
  });
  it('側面拍時兩腳疊在一起：不給值', () => expect(ratio({ knee: 90, yaw: 85 })).toBeUndefined());
});

describe('規則檔', () => {
  it('kneeByHeight、coalesce、imgSpread 可以寫在自訂規則裡，參照錯了會被擋下', () => {
    expect(validateAction(SQUAT)).toEqual([]);
    expect(metricRefs({ fn: 'kneeByHeight', of: 'knee_3d' })).toEqual(['knee_3d']);
    expect(metricRefs({ fn: 'coalesce', of: ['a', 'b'] })).toEqual(['a', 'b']);
    expect(validateAction({ ...SQUAT, metrics: { ...SQUAT.metrics, knee_h: { fn: 'kneeByHeight', of: 'nope' } } }).join()).toMatch(/nope/);
  });
});
