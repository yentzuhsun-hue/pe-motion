// 負責：關鍵姿勢之間怎麼平滑地走（示範動畫用）。

/** 單調三次內插（Fritsch–Carlson）：ys 在 xs 的值，取 x 的值。極值的地方斜率是 0，不會超過關鍵姿勢 */
export function pchip(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (n === 1 || x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let i = 0;
  while (x > xs[i + 1]) i++;
  const h = (k: number) => xs[k + 1] - xs[k], d = (k: number) => (ys[k + 1] - ys[k]) / h(k);
  const slope = (k: number) => {
    if (k === 0 || k === n - 1) return 0; // 頭尾是停著的
    const a = d(k - 1), b = d(k);
    if (a * b <= 0) return 0;
    const w1 = 2 * h(k) + h(k - 1), w2 = h(k) + 2 * h(k - 1);
    return (w1 + w2) / (w1 / a + w2 / b);
  };
  const H = h(i), s = (x - xs[i]) / H, m0 = slope(i) * H, m1 = slope(i + 1) * H, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) * ys[i + 1] + (s3 - s2) * m1;
}
