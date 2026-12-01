// 畫面外的點當作看不到：腿出了畫面時模型猜出來的膝蓋、腳踝不拿來計算
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { frameVisibility } from './landmarker';

describe('畫面外的點', () => {
  it('畫面內照原本的可見度；貼著邊緣（4% 以內）也算', () => {
    expect(frameVisibility({ x: 0.5, y: 0.5, visibility: 0.9 })).toBe(0.9);
    expect(frameVisibility({ x: 0.5, y: 1.03, visibility: 0.8 })).toBe(0.8);
    expect(frameVisibility({ x: -0.02, y: 0.5, visibility: 0.7 })).toBe(0.7);
  });

  it('超出畫面：可見度當 0（實測鏡頭拉近時膝蓋 y = 1.4、可見度 0.84）', () => {
    expect(frameVisibility({ x: 0.5, y: 1.43, visibility: 0.84 })).toBe(0);
    expect(frameVisibility({ x: 0.5, y: -0.2, visibility: 0.9 })).toBe(0);
    expect(frameVisibility({ x: 1.1, y: 0.5, visibility: 0.9 })).toBe(0);
  });

  it('關掉時（量測對照用）照原本的值', () => {
    const pose = CONFIG.pose as { offFrameMargin: number | null };
    const m = pose.offFrameMargin;
    pose.offFrameMargin = null;
    try { expect(frameVisibility({ x: 0.5, y: 1.43, visibility: 0.84 })).toBe(0.84); }
    finally { pose.offFrameMargin = m; }
  });
});
