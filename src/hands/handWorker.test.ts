import { describe, expect, it, vi } from 'vitest';

vi.mock('@mediapipe/tasks-vision', () => ({ HandLandmarker: {} }));
vi.mock('../objects/netGuard', () => ({}));
vi.stubGlobal('self', globalThis);
const { INNER, toHits, unturn } = await import('./handWorker');

describe('轉過的方圖 → 原本那張方圖', () => {
  it('中心不動；沒轉時只是放大', () => {
    for (const d of [0, 45, -45, 130]) expect(unturn({ x: 0.5, y: 0.5 }, d)).toEqual({ x: 0.5, y: 0.5 });
    expect(unturn({ x: 1, y: 0.5 }, 0).x).toBeCloseTo(0.5 + INNER / 2, 9);
  });
  it('畫的時候順時針轉 90 度：畫面右邊的點，原本在上面', () => {
    const p = unturn({ x: 1, y: 0.5 }, 90);
    expect(p.x).toBeCloseTo(0.5, 9);
    expect(p.y).toBeCloseTo(0.5 - INNER / 2, 9);
  });
  it('和畫圖用的矩陣互為反運算，四個角轉 45 度也沒有超出原圖', () => {
    for (const deg of [-45, 0, 17, 45, 120]) for (const [x, y] of [[0, 0], [1, 0], [0.3, 0.8], [1, 1]]) {
      const o = unturn({ x, y }, deg), r = (deg * Math.PI) / 180, u = (o.x - 0.5) / INNER, v = (o.y - 0.5) / INNER;
      expect(0.5 + u * Math.cos(r) - v * Math.sin(r)).toBeCloseTo(x, 9);
      expect(0.5 + u * Math.sin(r) + v * Math.cos(r)).toBeCloseTo(y, 9);
    }
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const o = unturn({ x, y }, 45); expect(Math.min(o.x, o.y)).toBeGreaterThanOrEqual(-1e-9); expect(Math.max(o.x, o.y)).toBeLessThanOrEqual(1 + 1e-9); }
  });
});

it('模型輸出：左右手、分數照模型給的', () => {
  const l = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 })), c = (categoryName: string, score: number) => [{ categoryName, score, index: 0, displayName: '' }];
  expect(toHits({ landmarks: [l, l], handedness: [c('Left', 0.7), c('Right', 0.95)] }).map((h) => [h.side, h.score])).toEqual([['left', 0.7], ['right', 0.95]]);
});
