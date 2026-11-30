// 鏡頭移動偵測的核心：在背景上找整體平移。人（遮罩區）怎麼動都不影響；背景整體平移要找得到。
import { describe, expect, it } from 'vitest';
import { estimateShift } from './cameraMotion';

const W = 96, H = 54;
/** 有紋理的背景（像體育館牆上的肋木與門），可整體平移 */
function scene(dx: number, dy: number, seed = 3): Uint8Array {
  const img = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = x - dx, Y = y - dy;
    img[y * W + x] = 120 + 50 * Math.sin(X * 0.7 + seed) * Math.cos(Y * 0.5) + (((X * 7 + Y * 13) % 11) - 5) * 4;
  }
  return img;
}
const fullMask = () => new Uint8Array(W * H).fill(1);

describe('鏡頭移動：背景平移估計', () => {
  it('鏡頭固定：位移 0', () => {
    const r = estimateShift(scene(0, 0), scene(0, 0), fullMask(), W, H, 3);
    expect([r.dx, r.dy]).toEqual([0, 0]);
  });
  it('鏡頭往左轉（背景往右 2 像素、往下 1 像素）：找得到', () => {
    const r = estimateShift(scene(0, 0), scene(2, 1), fullMask(), W, H, 3);
    expect([r.dx, r.dy]).toEqual([-2, -1]);
    expect(r.sadBest).toBeLessThan(0.5 * r.sad0);
  });
  it('鏡頭固定、人在動：人被遮掉，不會被當成鏡頭在動', () => {
    const ref = scene(0, 0), cur = scene(0, 0);
    const mask = fullMask();
    // 人在畫面中間 30% 寬：目前這一幀那裡整塊換成別的圖案
    for (let y = 5; y < 50; y++) for (let x = 35; x < 64; x++) { cur[y * W + x] = (x * 31 + y * 17) % 255; mask[y * W + x] = 0; }
    const r = estimateShift(ref, cur, mask, W, H, 3);
    expect([r.dx, r.dy]).toEqual([0, 0]);
  });
});
