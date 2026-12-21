// 跟著人放大的數學：放大倍數、位移、不露出空白、平滑跟上。只證明幾何算得對，不代表實機上看起來舒服（要看截圖、實機）。
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_INDEX, LANDMARK_NAMES } from '../pose/landmarks';
import { aimFor, AutoFrame, bodyBox, IDENTITY, viewOf, type NBox, type Size, type View } from './autoFrame';

const PHONE: Size = { w: 374, h: 600 }; // 手機直放的影像區
const WIDE: Size = { w: 1280, h: 720 }; // 橫的鏡頭畫面
const O = CONFIG.framing;

/** 一個站著的人：x 在 [x0, x1]、y 在 [y0, y1] 之間（鼻子在上、腳踝在下） */
function person(x0: number, y0: number, x1: number, y1: number, vis = 0.9): PosePoint[] {
  const pts = LANDMARK_NAMES.map(() => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: 0, visibility: vis }));
  const at = (n: (typeof LANDMARK_NAMES)[number], x: number, y: number) => { pts[LANDMARK_INDEX[n]] = { x, y, z: 0, visibility: vis }; };
  const h = y1 - y0;
  at('nose', (x0 + x1) / 2, y0 + 0.07 * h);
  at('left_shoulder', x1 - 0.2 * (x1 - x0), y0 + 0.2 * h); at('right_shoulder', x0 + 0.2 * (x1 - x0), y0 + 0.2 * h);
  at('left_wrist', x1, y0 + 0.5 * h); at('right_wrist', x0, y0 + 0.5 * h);
  at('left_ankle', x1 - 0.3 * (x1 - x0), y1); at('right_ankle', x0 + 0.3 * (x1 - x0), y1);
  return pts;
}

/** 畫布上的正規化點 (x, y) 放大後在影像區的哪裡 */
function onScreen(stage: Size, video: Size, v: View, x: number, y: number) {
  const k = Math.min(stage.w / video.w, stage.h / video.h), dw = video.w * k, dh = video.h * k;
  const px = (stage.w - dw) / 2 + x * dw, py = (stage.h - dh) / 2 + y * dh;
  return { x: px * v.s + v.tx, y: py * v.s + v.ty };
}

describe('人的範圍', () => {
  it('看得到的點至少 4 個才算；頭頂比鼻子再高一點；鏡像時左右翻', () => {
    expect(bodyBox(null, 0.5, false)).toBeNull();
    expect(bodyBox(person(0.4, 0.2, 0.6, 0.9, 0.2), 0.5, false)).toBeNull();
    const b = bodyBox(person(0.4, 0.2, 0.6, 0.9), 0.5, false)!;
    expect(b.x0).toBeCloseTo(0.4); expect(b.x1).toBeCloseTo(0.6); expect(b.y1).toBeCloseTo(0.9);
    expect(b.y0).toBeLessThan(0.2); // 頭頂在最高的點（鼻子附近）上面
    const m = bodyBox(person(0.1, 0.2, 0.3, 0.9), 0.5, true)!;
    expect(m.x0).toBeCloseTo(0.7); expect(m.x1).toBeCloseTo(0.9);
  });

  it('有球的動作：球也框進來', () => {
    const b = bodyBox(person(0.4, 0.3, 0.6, 0.9), 0.5, false, { x: 0.8, y: 0.1, r: 0.02 })!;
    expect(b.x1).toBeCloseTo(0.82); expect(b.y0).toBeCloseTo(0.08);
  });
});

describe('放大倍數與位移', () => {
  it('沒有人：整個畫面（不放大、不移動）', () => {
    expect(viewOf(PHONE, WIDE, aimFor(PHONE, WIDE, null, 60, O), 60)).toEqual(IDENTITY);
  });

  it('手機直放看橫的畫面：人放大到影像區的 fill，但不超過 maxZoom', () => {
    const box: NBox = { x0: 0.45, y0: 0.25, x1: 0.55, y1: 0.85 };
    const a = aimFor(PHONE, WIDE, box, 60, O);
    expect(a.s).toBe(O.maxZoom); // 橫的畫面在直的手機上很矮，放到最大也還不到 fill
    const small = aimFor({ w: 1200, h: 800 }, WIDE, { x0: 0.4, y0: 0.05, x1: 0.6, y1: 0.95 }, 0, O);
    // 影像 1200×675 放在 1200×800 裡；人高 0.9 × 675 → 放大到佔 800 的 fill
    expect(small.s).toBeCloseTo((O.fill * 800) / (0.9 * 675), 3);
  });

  it('人在畫面中間：放大後人在影像區的水平中間、在字幕下面；影像不露出左右空白', () => {
    const box: NBox = { x0: 0.45, y0: 0.25, x1: 0.55, y1: 0.85 };
    const top = 60;
    const v = viewOf(PHONE, WIDE, aimFor(PHONE, WIDE, box, top, O), top);
    const c = onScreen(PHONE, WIDE, v, 0.5, 0.55);
    expect(c.x).toBeCloseTo(PHONE.w / 2, 0);
    // 影像左右邊緣在影像區外面（放大後比影像區寬）
    expect(onScreen(PHONE, WIDE, v, 0, 0.5).x).toBeLessThanOrEqual(0.01);
    expect(onScreen(PHONE, WIDE, v, 1, 0.5).x).toBeGreaterThanOrEqual(PHONE.w - 0.01);
  });

  it('人站在畫面最邊邊：影像邊緣貼齊影像區，不露出空白（人就不會在正中間）', () => {
    const box: NBox = { x0: 0.0, y0: 0.2, x1: 0.1, y1: 0.9 };
    const v = viewOf(PHONE, WIDE, aimFor(PHONE, WIDE, box, 0, O), 0);
    expect(onScreen(PHONE, WIDE, v, 0, 0.5).x).toBeCloseTo(0, 5);
    // 人整個看得到
    expect(onScreen(PHONE, WIDE, v, 0.1, 0.5).x).toBeLessThan(PHONE.w);
  });

  it('人整個都在放大後的畫面裡（含頭頂、腳、手）', () => {
    for (const [x0, x1] of [[0.3, 0.42], [0.45, 0.55], [0.6, 0.75]]) {
      const box: NBox = { x0, y0: 0.15, x1, y1: 0.9 };
      for (const stage of [PHONE, { w: 820, h: 920 }, { w: 1416, h: 720 }, { w: 680, h: 330 }]) {
        const top = 50;
        const v = viewOf(stage, WIDE, aimFor(stage, WIDE, box, top, O), top);
        const tl = onScreen(stage, WIDE, v, box.x0, box.y0), br = onScreen(stage, WIDE, v, box.x1, box.y1);
        expect(tl.x).toBeGreaterThanOrEqual(-0.5); expect(br.x).toBeLessThanOrEqual(stage.w + 0.5);
        expect(tl.y).toBeGreaterThanOrEqual(-0.5); expect(br.y).toBeLessThanOrEqual(stage.h + 0.5);
      }
    }
  });
});

describe('平滑跟上', () => {
  const box: NBox = { x0: 0.45, y0: 0.25, x1: 0.55, y1: 0.85 };
  const run = (f: AutoFrame, from: number, to: number, b: NBox | null, active = true) => {
    let v: View = IDENTITY;
    for (let t = from; t <= to; t += 33) v = f.update(t, b, active, PHONE, WIDE, 60);
    return v;
  };

  it('開始練習後慢慢放大（不會一下子跳過去），約 3 秒內到位', () => {
    const f = new AutoFrame(O);
    const early = run(f, 0, 300, box);
    expect(early.s).toBeGreaterThan(1); expect(early.s).toBeLessThan(1.5);
    const later = run(f, 333, 4000, box);
    expect(later.s).toBeGreaterThan(O.maxZoom * 0.95);
  });

  it('跳起來、走出去（範圍變大）時很快拉遠', () => {
    const f = new AutoFrame(O);
    run(f, 0, 5000, box);
    const big: NBox = { x0: 0.2, y0: 0.05, x1: 0.8, y1: 0.95 };
    const goal = aimFor(PHONE, WIDE, big, 60, O).s;
    const v = run(f, 5033, 5400, big); // 0.37 秒
    expect((O.maxZoom - v.s) / (O.maxZoom - goal)).toBeGreaterThan(0.85);
  });

  it('蹲下站起（範圍在動作範圍裡變來變去）時畫面不跟著一縮一放', () => {
    const f = new AutoFrame(O);
    run(f, 0, 9000, box);
    const stand = run(f, 9033, 9033, box).s;
    const squat: NBox = { ...box, y0: 0.45 };
    let lo = Infinity, hi = 0;
    for (let t = 9066; t < 16000; t += 33) {
      const v = f.update(t, Math.floor(t / 1000) % 2 ? squat : box, true, PHONE, WIDE, 60);
      lo = Math.min(lo, v.s); hi = Math.max(hi, v.s);
    }
    expect(hi - lo).toBeLessThan(0.02);
    expect(Math.abs(hi - stand)).toBeLessThan(0.02);
  });

  it('人不見了：過一陣子回到整個畫面；不在練習（對位、看片段）時也回到整個畫面', () => {
    const f = new AutoFrame(O);
    run(f, 0, 5000, box);
    expect(run(f, 5033, 9000, null).s).toBeCloseTo(1, 2);
    const g = new AutoFrame(O);
    run(g, 0, 5000, box);
    expect(run(g, 5033, 6000, box, false).s).toBeCloseTo(1, 2);
    g.reset();
    expect(g.zoom).toBe(1);
  });
});
