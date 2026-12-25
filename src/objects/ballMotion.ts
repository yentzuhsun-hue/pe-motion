// 負責：用「哪裡在動」找飛在頭上方的球。
//   找球模型常常認不出白色、灰色的排球（docs/BALL.md：6 位舉球的人，有 3 位幾乎整段都認不出來）。
//   舉球時鏡頭是固定的，頭上方除了手臂，會動的圓東西就只有球，用這個補。
// 做法：每個像素取最近約 3 秒的中位數當背景；和背景差很多、連成一塊、大小和形狀像一顆球的，就是候選。
// 鏡頭要固定：手拿著拍、鏡頭慢慢移動時，整片都和背景不同，門檻會跟著變高，等於找不到（不會亂認）。
// 不負責：選哪一顆是練習的球（ballTrack.ts）。球在手上、在身體前面時看不到，那時靠找球模型。
// 隱私：背景用的是最近約 3 秒的灰階小圖（高 180 點），只在背景執行緒的記憶體；換同學、換動作、停相機、開「只看骨架」就丟掉。

/** 送給背景執行緒的人：33 個關鍵點（0–1，佔送去的那張圖）、身高佔圖高的比例。看不到人、還沒對好位時 h = 0：只記背景，不找 */
export interface BodyHint { p: { x: number; y: number }[]; h: number }
/** 小圖上的人（像素）：鼻子、身高，和要遮掉的手臂、頭 [x0, y0, x1, y1, 半徑] */
export interface MotionBody { x: number; y: number; h: number; limbs: [number, number, number, number, number][] }
/** 找到的一塊：中心、寬、高（像素）、像不像一顆球（0–1） */
export interface MotionBlob { x: number; y: number; w: number; h: number; score: number }

const C = {
  /** 球的直徑是幾個身高：排球 21 公分 ÷ 高中生平均約 168 公分 */
  ball: 0.125,
  /** 背景：每隔多久留一張、留多久（毫秒）、至少幾張才開始找 */
  everyMs: 180, keepMs: 3000, minFrames: 5,
  /** 和背景差幾階灰階以上算在動；雜訊大的畫面用「平均差的幾倍」 */
  minDiff: 14, noiseK: 4,
  /** 左右各看幾個身高；最低看到比鼻子高幾個身高 */
  side: 0.9, above: 0.1,
  /** 要看的範圍有這麼多和背景不同：鏡頭動了、燈變了，只留最近 minFrames 張重新認 */
  maxMoving: 0.3,
  /** 遮掉的粗細（幾個身高）：上臂、前臂、手掌、頭 */
  arm: [0.06, 0.05, 0.05, 0.1],
} as const;

/** 關鍵點 → 小圖（w × h）上的人 */
export function motionBody({ p, h: height }: BodyHint, w: number, h: number): MotionBody | null {
  if (!height || p.length < 33) return null;
  const at = (i: number): [number, number] => [p[i].x * w, p[i].y * h], H = height * h, limbs: MotionBody['limbs'] = [];
  for (const [s, e, r, f] of [[11, 13, 15, 19], [12, 14, 16, 20]]) {
    const S = at(s), E = at(e), W = at(r), F = at(f);
    // 食指根部再往外一點，才蓋得到指尖
    limbs.push([...S, ...E, C.arm[0] * H], [...E, ...W, C.arm[1] * H], [...W, W[0] + (F[0] - W[0]) * 1.4, W[1] + (F[1] - W[1]) * 1.4, C.arm[2] * H]);
  }
  const l = at(7), r = at(8), x = (l[0] + r[0]) / 2, y = (l[1] + r[1]) / 2;
  limbs.push([x, y, x, y, C.arm[3] * H]);
  const n = at(0);
  return { x: n[0], y: n[1], h: H, limbs };
}

export class BallMotion {
  private past: { t: number; img: Uint8Array }[] = [];
  private bg: Uint8Array | null = null;
  private w = 0;
  private h = 0;

  reset(): void { this.past = []; this.bg = null; }

  /** 一張灰階小圖 → 像球的那幾塊（像的在前）。背景還沒認好時是空的 */
  update(t: number, img: Uint8Array, w: number, h: number, body: MotionBody | null): MotionBlob[] {
    const last = this.past[this.past.length - 1];
    // 大小不同（換鏡頭、轉向）、時間倒退、停了很久：以前的背景不能用
    if (this.w !== w || this.h !== h || (last && (t < last.t || t - last.t > C.keepMs))) { this.reset(); this.w = w; this.h = h; }
    let out: MotionBlob[] | null = [];
    if (body && this.bg) {
      const x0 = Math.max(0, Math.floor(body.x - C.side * body.h)), x1 = Math.min(w, Math.ceil(body.x + C.side * body.h)), y1 = Math.min(h, Math.ceil(body.y - C.above * body.h));
      if (x1 - x0 > 4 && y1 > 4) out = this.blobs(img, this.bg, x0, x1, y1, body);
    }
    if (!out) { this.past = this.past.slice(-C.minFrames); this.bg = null; }
    const p = this.past[this.past.length - 1];
    if (!p || t - p.t >= C.everyMs) {
      this.past.push({ t, img });
      while (t - this.past[0].t > C.keepMs) this.past.shift();
      if (this.past.length >= C.minFrames) this.bg = median(this.past.map((q) => q.img), w * h);
    }
    return out ?? [];
  }

  /** 這一塊（中心、寬、高，像素）和背景一樣：沒有動過。背景還沒認好時一律當作不知道（false） */
  still(img: Uint8Array, x: number, y: number, bw: number, bh: number): boolean {
    if (!this.bg) return false;
    let sum = 0, n = 0;
    for (let Y = Math.max(0, Math.floor(y - bh / 2)); Y < Math.min(this.h, y + bh / 2); Y++) for (let X = Math.max(0, Math.floor(x - bw / 2)); X < Math.min(this.w, x + bw / 2); X++) {
      if (((X + 0.5 - x) / bw) ** 2 + ((Y + 0.5 - y) / bh) ** 2 > 0.25) continue;
      sum += Math.abs(img[Y * this.w + X] - this.bg[Y * this.w + X]); n++;
    }
    return n > 0 && sum / n < C.minDiff / 2;
  }

  /** null = 整片都在動，背景不能用了 */
  private blobs(img: Uint8Array, bg: Uint8Array, x0: number, x1: number, y1: number, body: MotionBody): MotionBlob[] | null {
    const W = x1 - x0, H = y1, n = W * H, diff = new Uint8Array(n), d = C.ball * body.h, area = (Math.PI / 4) * d * d;
    let sum = 0;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0, j = y * this.w + x0; x < W; x++, i++, j++) sum += diff[i] = Math.abs(img[j] - bg[j]);
    const min = Math.max(C.minDiff, (C.noiseK * sum) / n), on = new Uint8Array(n);
    let moving = 0;
    for (let i = 0; i < n; i++) {
      if (diff[i] > C.minDiff) moving++;
      if (diff[i] > min) { const x = i % W; if (!body.limbs.some((l) => near(x + x0 + 0.5, (i - x) / W + 0.5, l))) on[i] = 1; }
    }
    if (moving > n * C.maxMoving) return null;
    // 去掉零星的點：周圍 3×3 至少 5 格也在動才留
    const keep = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (on[i]) {
      const x = i % W, y = (i - x) / W;
      let c = 0;
      for (let Y = Math.max(0, y - 1); Y <= Math.min(H - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(W - 1, x + 1); X++) c += on[Y * W + X];
      if (c >= 5) keep[i] = 1;
    }
    const out: MotionBlob[] = [], todo: number[] = [];
    for (let s = 0; s < n; s++) {
      if (!keep[s]) continue;
      let m = 0, sx = 0, sy = 0, l = W, r = 0, u = H, b = 0;
      keep[s] = 0; todo.push(s);
      while (todo.length) {
        const i = todo.pop()!, x = i % W, y = (i - x) / W;
        m++; sx += x; sy += y; l = Math.min(l, x); r = Math.max(r, x); u = Math.min(u, y); b = Math.max(b, y);
        for (let Y = Math.max(0, y - 1); Y <= Math.min(H - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(W - 1, x + 1); X++) { const j = Y * W + X; if (keep[j]) { keep[j] = 0; todo.push(j); } }
      }
      const bw = r - l + 1, bh = b - u + 1, fill = m / (bw * bh);
      // 球快的時候會拖影、變長；太小、太大、太細長、中間空空的都不是球
      if (m < 0.3 * area || m > 3.2 * area || bw < 0.45 * d || bw > 1.9 * d || bh < 0.45 * d || bh > 3 * d || fill < 0.5) continue;
      // 橫的扁長一塊不是球（球只會上下拖影）；碰到畫面上緣、被切掉一半的除外
      if (u > 0 && bw > 1.6 * bh) continue;
      // 球（或手）停過的地方，走掉以後也和背景不同，是「留下來的影子」：真的東西在現在的畫面裡和周圍不一樣，影子是在背景裡和周圍不一樣
      if (this.contrast(img, x0 + l, x0 + r, u, b) < this.contrast(bg, x0 + l, x0 + r, u, b)) continue;
      out.push({ x: x0 + sx / m + 0.5, y: sy / m + 0.5, w: bw, h: bh, score: Math.min(1, fill * Math.min(1, m / area, area / m + 0.35)) });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 4);
  }

  /** 框裡面（內切橢圓）和外面一圈的平均亮度差多少 */
  private contrast(img: Uint8Array, l: number, r: number, u: number, b: number): number {
    const cx = (l + r) / 2, cy = (u + b) / 2, rx = (r - l + 1) / 2, ry = (b - u + 1) / 2, pad = 3;
    let si = 0, ni = 0, so = 0, no = 0;
    for (let y = Math.max(0, u - pad); y <= Math.min(this.h - 1, b + pad); y++) for (let x = Math.max(0, l - pad); x <= Math.min(this.w - 1, r + pad); x++) {
      const v = img[y * this.w + x], q = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2, o = ((x - cx) / (rx + pad)) ** 2 + ((y - cy) / (ry + pad)) ** 2;
      if (q <= 1) { si += v; ni++; } else if (q > 1.3 && o <= 1) { so += v; no++; }
    }
    return ni && no ? Math.abs(si / ni - so / no) : 0;
  }
}

/** 點離線段夠不夠近 */
function near(x: number, y: number, [x0, y0, x1, y1, r]: MotionBody['limbs'][number]): boolean {
  const dx = x1 - x0, dy = y1 - y0, q = dx * dx + dy * dy, k = q ? Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / q)) : 0;
  return (x - x0 - k * dx) ** 2 + (y - y0 - k * dy) ** 2 < r * r;
}

/** 每個像素的中位數 */
function median(imgs: Uint8Array[], n: number): Uint8Array {
  const out = new Uint8Array(n), k = imgs.length, v = new Uint8Array(k), mid = k >> 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < k; j++) { const a = imgs[j][i]; let p = j; while (p > 0 && v[p - 1] > a) { v[p] = v[p - 1]; p--; } v[p] = a; }
    out[i] = v[mid];
  }
  return out;
}
