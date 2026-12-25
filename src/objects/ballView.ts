// 負責：決定送畫面的哪一塊給找球模型。
// 模型會把送來的圖壓成 320×320 的正方形：橫的 16:9 畫面整張壓下去，球變成窄窄的橢圓、只剩十幾點寬，幾乎認不出來。
// 所以橫的畫面只送以人為中心的正方形（高度全留）；直的畫面照舊整張送，左右補黑邊沒有比較好。怎麼比的見 docs/BALL.md。

/** 送哪一塊：左緣與寬（0–1，佔畫面寬）。高度一律全留 */
export interface BallView { x: number; w: number }

/** aspect = 畫面寬 ÷ 高；personX = 人在哪裡（0–1）。prev：上一次送的那一塊，人還在中間一半時不換（換了，背景就要重新認） */
export function ballView(aspect: number, personX?: number, prev?: BallView | null): BallView {
  const w = aspect > 1 ? 1 / aspect : 1;
  if (prev && prev.w === w && (personX === undefined || Math.abs(personX - prev.x - w / 2) <= w / 4)) return prev;
  return { x: Math.min(1 - w, Math.max(0, (personX ?? 0.5) - w / 2)), w };
}

/** 整張畫面的位置 → 在那一塊裡的位置 */
export const toView = (p: { x: number; y: number }, v: BallView): { x: number; y: number } => ({ x: (p.x - v.x) / v.w, y: p.y });
/** 在那一塊裡的位置 → 整張畫面的位置 */
export const fromView = <T extends { x: number; w: number }>(b: T, v: BallView): T => ({ ...b, x: v.x + b.x * v.w, w: b.w * v.w });
