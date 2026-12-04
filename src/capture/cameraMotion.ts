// 負責：偵測鏡頭本身在動（手持、跟拍、被碰到）。鏡頭在動時，「畫面上的位置」類數值（腳離地高度、水平位置）
//       會把鏡頭的移動誤當成人的移動，例如把手機往下傾斜看成學生跳起來。這時這些數值一律不算，相關檢查安靜跳過。
// 不負責：決定要提示什麼（ui/app.ts）、角度類數值（用世界座標，不受鏡頭平移影響，照常計算）。
//
// 方法：每幀把畫面縮成 96×54 灰階，把人（和球）所在的方框遮掉，只看背景；
// 跟約 0.25 秒前的參考畫面比對，試 ±R 像素的平移，找差異最小的位移。
// 背景整體有位移、而且比「不位移」明顯吻合 → 鏡頭在動。背景裡有別人走動只會造成局部差異，不會讓整張背景一起平移。
// 實測（dev/videoBench.js motionBench）見 README。

import { CONFIG } from '../config';

export interface Box { x0: number; y0: number; x1: number; y1: number }

/**
 * 在 ±r 像素內找讓背景最吻合的平移。mask = 1 的像素才比較。
 * 回傳最佳位移與「不位移」「最佳位移」的平均絕對差。
 */
export function estimateShift(ref: Uint8Array, cur: Uint8Array, mask: Uint8Array, w: number, h: number, r: number): { dx: number; dy: number; sad0: number; sadBest: number } {
  let best = { dx: 0, dy: 0, sad: Infinity }, sad0 = Infinity;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    let sum = 0, n = 0;
    for (let y = r; y < h - r; y++) {
      const row = y * w, rowRef = (y + dy) * w;
      for (let x = r; x < w - r; x++) {
        const i = row + x, j = rowRef + x + dx;
        if (!mask[i] || !mask[j]) continue;
        sum += Math.abs(cur[i] - ref[j]); n++;
      }
    }
    if (n < (w * h) / 8) continue; // 背景太少（人佔滿畫面）不比
    const sad = sum / n;
    if (dx === 0 && dy === 0) sad0 = sad;
    if (sad < best.sad || (sad === best.sad && dx * dx + dy * dy < best.dx * best.dx + best.dy * best.dy)) best = { dx, dy, sad };
  }
  return { dx: best.dx, dy: best.dy, sad0, sadBest: best.sad };
}

export class CameraMotion {
  private canvas: HTMLCanvasElement | null = null;
  private refs: { t: number; img: Uint8Array; mask: Uint8Array }[] = [];
  private movingUntil = -Infinity;
  private lastAt = -Infinity;
  private hits: { t: number; v: number }[] = [];
  /** 最近一次估到的位移（像素，96 寬）與吻合程度，給 console 除錯 */
  last = { dx: 0, dy: 0, sad0: 0, sadBest: 0 };
  moving = false;

  reset(): void { this.refs = []; this.hits = []; this.movingUntil = -Infinity; this.lastAt = -Infinity; this.moving = false; }

  /** 每幀呼叫。boxes = 人與球的方框（0–1 正規化座標），會被遮掉不比。回傳鏡頭是否在動。 */
  update(video: HTMLVideoElement, t: number, boxes: Box[]): boolean {
    const C = CONFIG.cameraMotion;
    if (t - this.lastAt < C.everyMs && t >= this.lastAt) { this.moving = t < this.movingUntil; return this.moving; }
    this.lastAt = t;
    const w = C.width, h = Math.round((C.width * (video.videoHeight || 9)) / (video.videoWidth || 16));
    this.canvas ??= document.createElement('canvas');
    const c = this.canvas;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; this.refs = []; }
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(video, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    const img = new Uint8Array(w * h), mask = new Uint8Array(w * h).fill(1);
    for (let i = 0; i < w * h; i++) img[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
    for (const b of boxes) {
      const pad = C.maskPad;
      const x0 = Math.max(0, Math.floor((b.x0 - pad) * w)), x1 = Math.min(w, Math.ceil((b.x1 + pad) * w));
      const y0 = Math.max(0, Math.floor((b.y0 - pad) * h)), y1 = Math.min(h, Math.ceil((b.y1 + pad) * h));
      for (let y = y0; y < y1; y++) mask.fill(0, y * w + x0, y * w + x1);
    }
    // 參考畫面：約 refAgeMs 之前的那一幀
    while (this.refs.length > 1 && t - this.refs[1].t >= C.refAgeMs) this.refs.shift();
    const ref = this.refs[0];
    this.refs.push({ t, img, mask });
    if (!ref || t - ref.t < C.refAgeMs * 0.5) return this.moving;
    const both = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) both[i] = mask[i] & ref.mask[i];
    const s = estimateShift(ref.img, img, both, w, h, C.searchPx);
    this.last = s;
    const shifted = (s.dx !== 0 || s.dy !== 0) && s.sadBest < C.matchRatio * s.sad0 && s.sad0 - s.sadBest > C.minGain;
    this.hits.push({ t, v: shifted ? 1 : 0 });
    while (this.hits.length && t - this.hits[0].t > C.voteMs) this.hits.shift();
    // 最近 voteMs 內有一半以上看到平移才算在動；停下後再維持 holdMs，避免一停一動之間誤判
    if (this.hits.length >= 2 && this.hits.reduce((a, b) => a + b.v, 0) * 2 > this.hits.length) this.movingUntil = t + C.holdMs;
    this.moving = t < this.movingUntil;
    return this.moving;
  }
}

/** 由關鍵點算出人的方框（正規化座標）；看不到的點不算 */
export function boxOf(points: { x: number; y: number; visibility?: number }[], minVis = 0.3): Box | null {
  const ps = points.filter((p) => (p.visibility ?? 1) >= minVis);
  if (!ps.length) return null;
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  // 關鍵點只到頭頂附近與腳尖，頭髮、衣服、手上的東西會超出：上下多留一些
  return { x0: Math.min(...xs) - 0.05, x1: Math.max(...xs) + 0.05, y0: Math.min(...ys) - 0.12, y1: Math.max(...ys) + 0.05 };
}
