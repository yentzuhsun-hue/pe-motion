// 比較工具：能不能並列數值、同一階段的數值、2D 角度、點擊換算、吸附、參考骨架疊合、拍攝方向粗分、階段對齊與手動位移
import { describe, expect, it } from 'vitest';
import { alignPoint, timeline, type Clip } from './clips';
import { angle3, compareBlockers, facingOf, ghostPose, lineAngle, phaseRows, snap, toCanvas, trackPoints, valueAt } from './compareTools';
import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_INDEX, type LandmarkName } from '../pose/landmarks';

/** 一個姿勢：只放用得到的關節（正規化座標） */
function pose(pts: Partial<Record<LandmarkName, [number, number]>>): PosePoint[] {
  const out: PosePoint[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  for (const [k, [x, y]] of Object.entries(pts)) out[LANDMARK_INDEX[k as LandmarkName]] = { x, y, z: 0, visibility: 0.9 };
  return out;
}
const FRONT = pose({ left_shoulder: [0.6, 0.3], right_shoulder: [0.4, 0.3], left_hip: [0.56, 0.6], right_hip: [0.44, 0.6], right_wrist: [0.3, 0.5] });
const SIDE = pose({ left_shoulder: [0.51, 0.3], right_shoulder: [0.49, 0.3], left_hip: [0.505, 0.6], right_hip: [0.495, 0.6] });

const clip = (o: Partial<Clip> = {}, p: PosePoint[] = FRONT, t0 = 0): Clip => ({
  id: 1, owner: 'student', actionId: 'squat', label: '第 1 次', n: 1, w: 1000, h: 1000, hand: 'right', verdict: 'achieved', failed: [], keyT: t0 + 500, ruleKey: 'A',
  marks: [{ t: t0 + 300, label: '下蹲' }, { t: t0 + 500, label: '最低點' }],
  frames: Array.from({ length: 11 }, (_, i) => ({ t: t0 + i * 100, img: null, pose: p, highlight: [], tone: 'info' as const, values: { knee: 170 - i * 10 } })),
  ctx: { model: 'full', calib: 1, camera: 1, usesPosition: false }, ...o,
});

describe('兩段能不能並列數值', () => {
  it('同一次開鏡頭、同模型、同規則、同方向：可以', () => expect(compareBlockers(clip(), clip())).toEqual([]));
  it('模型不同、規則不同、鏡頭重開、方向不同各自列出原因', () => {
    expect(compareBlockers(clip(), clip({ ruleKey: 'B', ctx: { model: 'lite', calib: 1, camera: 1, usesPosition: false } }))).toEqual(['用的模型不同']);
    expect(compareBlockers(clip(), clip({ ruleKey: 'B' }))).toEqual(['規則或門檻設定不同']);
    expect(compareBlockers(clip(), clip({ ctx: { model: 'full', calib: 1, camera: 2, usesPosition: false } }))[0]).toMatch(/拍攝位置可能不同/);
    expect(compareBlockers(clip(), clip({}, SIDE)).join()).toMatch(/拍攝方向看起來不同（正面／側面）/);
  });
  it('用到身高校正的動作：校正不是同一次就不並列；只用角度的動作不管校正', () => {
    expect(compareBlockers(clip({ ctx: { model: 'full', calib: 1, camera: 1, usesPosition: true } }), clip({ ctx: { model: 'full', calib: 2, camera: 1, usesPosition: true } }))).toEqual(['身高校正不是同一次']);
    expect(compareBlockers(clip(), clip({ ctx: { model: 'full', calib: 2, camera: 1, usesPosition: false } }))).toEqual([]);
  });
  it('沒有拍攝條件紀錄（舊片段）、不同動作：不並列', () => {
    expect(compareBlockers(clip({ ctx: undefined }), clip())).toContain('沒有拍攝條件紀錄');
    expect(compareBlockers(clip(), clip({ actionId: 'pushup' }))).toEqual(['不是同一個動作']);
  });
});

describe('拍攝方向粗分（肩寬 ÷ 軀幹長）', () => {
  it('正面、側面', () => {
    expect(facingOf([{ pose: FRONT }, { pose: FRONT }, { pose: FRONT }]).facing).toBe('front');
    expect(facingOf([{ pose: SIDE }, { pose: SIDE }, { pose: SIDE }]).facing).toBe('side');
  });
  it('看得到的幀太少：不判定', () => expect(facingOf([{ pose: FRONT }, { pose: null }]).facing).toBeNull());
});

describe('同一階段的數值', () => {
  it('兩段都有的階段，各取那一刻的值', () => {
    const a = clip(), b = clip({}, FRONT, 1000);
    b.frames.forEach((f, i) => { f.values = { knee: 150 - i * 5 }; });
    const rows = phaseRows(a, b, [['knee', '膝角', '°']], false);
    expect(rows).toEqual([
      { phase: '下蹲', metric: 'knee', label: '膝角', unit: '°', a: 140, b: 135 },
      { phase: '最低點', metric: 'knee', label: '膝角', unit: '°', a: 120, b: 125 },
    ]);
  });
  it('不能並列時，參考那一欄是空的', () => {
    const rows = phaseRows(clip(), clip(), [['knee', '膝角', '°']], true);
    expect(rows.every((r) => r.a === null && r.b !== null)).toBe(true);
  });
  it('只有參考一段：列在參考那一欄；離最近一幀超過 120 毫秒就不算', () => {
    expect(phaseRows(clip(), null, [['knee', '膝角', '°']], false)[0]).toMatchObject({ a: 140, b: null });
    expect(valueAt(clip(), 5000, 'knee')).toBeNull();
  });
});

describe('畫面上的 2D 角度', () => {
  it('三點角度（頂點在中間）', () => {
    expect(angle3({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(90);
    expect(angle3({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })).toBeCloseTo(180);
    expect(angle3({ x: 2, y: 1 }, { x: 0, y: 0 }, { x: 2, y: -1 })).toBeCloseTo(53.13, 1);
  });
  it('線段與水平：0–90 度，方向不影響', () => {
    expect(lineAngle({ x: 0, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(45);
    expect(lineAngle({ x: 1, y: 1 }, { x: 0, y: 0 })).toBeCloseTo(45);
    expect(lineAngle({ x: 0, y: 0 }, { x: 0, y: 5 })).toBeCloseTo(90);
  });
});

describe('點擊位置換算（contain 縮放）與吸附', () => {
  const r = { left: 100, top: 50, width: 800, height: 600 }; // 1280×720 縮到寬 800、上下留白
  it('螢幕座標 → 畫布像素；點在留白處回 null', () => {
    const s = 800 / 1280, oy = 50 + (600 - 720 * s) / 2;
    expect(toCanvas(r, 1280, 720, 100 + 640 * s, oy + 360 * s)).toEqual({ x: 640, y: 360 });
    expect(toCanvas(r, 1280, 720, 500, 55)).toBeNull();
  });
  it('靠近關節就吸附；鏡像時用翻過來的位置', () => {
    expect(snap({ x: 305, y: 498 }, FRONT, 1000, 1000, false, 20)).toEqual({ x: 300, y: 500 });
    expect(snap({ x: 400, y: 400 }, FRONT, 1000, 1000, false, 20)).toEqual({ x: 400, y: 400 });
    expect(snap({ x: 698, y: 502 }, FRONT, 1000, 1000, true, 20)).toEqual({ x: 700, y: 500 });
  });
});

describe('參考骨架疊合：髖部對齊、依軀幹長度縮放', () => {
  it('參考在左邊、比較小：疊到目標的髖部，大小跟目標一樣', () => {
    const ref = pose({ left_shoulder: [0.25, 0.4], right_shoulder: [0.15, 0.4], left_hip: [0.23, 0.55], right_hip: [0.17, 0.55], right_wrist: [0.1, 0.5] });
    const g = ghostPose(ref, 1000, 1000, false, FRONT, 1000, 1000)!;
    const I = LANDMARK_INDEX;
    expect(g[I.left_hip].y).toBeCloseTo(0.6); expect((g[I.left_hip].x + g[I.right_hip].x) / 2).toBeCloseTo(0.5);
    expect(g[I.left_shoulder].y).toBeCloseTo(0.3); // 軀幹 0.15 → 0.3，放大兩倍
  });
  it('兩邊鏡像不同：參考左右翻過來再疊', () => {
    const g = ghostPose(FRONT, 1000, 1000, true, FRONT, 1000, 1000)!;
    expect(g[LANDMARK_INDEX.right_wrist].x).toBeCloseTo(0.7);
  });
  it('看不到髖或肩：不疊', () => expect(ghostPose(pose({ nose: [0.5, 0.2] }), 1, 1, false, FRONT, 1, 1)).toBeNull());
});

describe('軌跡、階段對齊、只動一邊', () => {
  it('依慣用手取手腕；看不到的幀是空的', () => {
    const pts = trackPoints([{ pose: FRONT }, { pose: null }], 'wrist', 'right');
    expect(pts).toEqual([{ x: 0.3, y: 0.5 }, null]);
    expect(trackPoints([{ pose: FRONT }], 'hip', 'left')[0]).toEqual({ x: 0.5, y: 0.6 });
  });
  it('依某個階段對齊；這一段沒有那個階段就退回關鍵時刻', () => {
    expect(alignPoint(clip(), 'mark:下蹲')).toBe(300);
    expect(alignPoint(clip(), 'mark:出手')).toBe(500);
    expect(alignPoint(clip(), 'start')).toBe(0);
  });
  it('手動位移加在對齊點上', () => {
    const a = clip(), b = clip({ id: 2 }, FRONT, 2000);
    const tl = timeline([a, b], 'key', (c) => (c === b ? 200 : 0));
    expect(tl.offset(a)).toBe(500); expect(tl.offset(b)).toBe(2700);
    expect(tl.from).toBe(-700); expect(tl.to).toBe(500);
  });
});
