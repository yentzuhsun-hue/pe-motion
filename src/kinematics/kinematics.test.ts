import { describe, expect, it } from 'vitest';
import { absDiff, angle, angularVelocity, avgOf, axialTurn, distanceRatio, frontYaw, heightAbove, inclineFromVertical, kneeLine, lateralOffset, lineOffset, minOf, speedAlong, twistOf, velocity, wrapHalfTurn, yawOf } from './index';

const v = (x: number, y: number, z = 0) => ({ x, y, z });

describe('angle', () => {
  it('直角為 90 度', () => { expect(angle(v(1, 0), v(0, 0), v(0, 1))).toBeCloseTo(90); });
  it('打直為 180 度', () => { expect(angle(v(-1, 0), v(0, 0), v(1, 0))).toBeCloseTo(180); });
  it('重合為 0 度', () => { expect(angle(v(1, 1), v(0, 0), v(2, 2))).toBeCloseTo(0); });
  it('三維空間正確', () => { expect(angle(v(1, 0, 0), v(0, 0, 0), v(0, 0, 1))).toBeCloseTo(90); });
  it('零長度向量回傳 undefined', () => { expect(angle(v(0, 0), v(0, 0), v(1, 0))).toBeUndefined(); });
  it('浮點誤差不會讓 acos 出 NaN', () => {
    const r = angle(v(1e-9, 1), v(0, 0), v(1e-9, 1));
    expect(Number.isNaN(r)).toBe(false);
  });
});

describe('inclineFromVertical（y 軸朝下）', () => {
  it('直立 = 0', () => { expect(inclineFromVertical(v(0, 0), v(0, -1))).toBeCloseTo(0); });
  it('水平 = 90', () => { expect(inclineFromVertical(v(0, 0), v(1, 0))).toBeCloseTo(90); });
  it('前傾 45 度', () => { expect(inclineFromVertical(v(0, 0), v(1, -1))).toBeCloseTo(45); });
  it('長度 0 回傳 undefined', () => { expect(inclineFromVertical(v(1, 1), v(1, 1))).toBeUndefined(); });
});

describe('distanceRatio', () => {
  it('膝距是踝距一半', () => {
    expect(distanceRatio(v(-0.5, 0), v(0.5, 0), v(-1, 1), v(1, 1))).toBeCloseTo(0.5);
  });
  it('分母為 0 回傳 undefined', () => { expect(distanceRatio(v(0, 0), v(1, 0), v(0, 0), v(0, 5))).toBeUndefined(); });
  it('分母太小（雙腳併攏）回傳 undefined，不把雜訊放大', () => {
    expect(distanceRatio(v(0, 0), v(0.05, 0), v(0, 0), v(0.03, 0))).toBeUndefined();
    expect(distanceRatio(v(0, 0), v(0.05, 0), v(0, 0), v(0.03, 0), 0.01)).toBeCloseTo(5 / 3);
  });
  it('只看水平距離（x、z），不受高度影響', () => {
    expect(distanceRatio(v(0, 0, 0), v(0, 0, 0.3), v(0, 1, 0), v(0.3, 5, 0))).toBeCloseTo(1);
  });
});

describe('lineOffset', () => {
  it('在線上為 0', () => { expect(lineOffset(v(0, 0), v(1, 0), v(2, 0))).toBeCloseTo(0); });
  it('塌腰（往下）為正，與朝向無關', () => {
    expect(lineOffset(v(0, 0), v(1, 0.2), v(2, 0))).toBeCloseTo(0.1);
    expect(lineOffset(v(2, 0), v(1, 0.2), v(0, 0))).toBeCloseTo(0.1);
  });
  it('翹高為負', () => { expect(lineOffset(v(0, 0), v(1, -0.2), v(2, 0))!).toBeLessThan(0); });
  it('垂直線段無法判定時回傳 undefined', () => { expect(lineOffset(v(0, 0), v(0, 1), v(0, 2))).toBeUndefined(); });
});

describe('彙總函式', () => {
  it('absDiff 缺值回傳 undefined', () => {
    expect(absDiff(10, 25)).toBe(15);
    expect(absDiff(undefined, 5)).toBeUndefined();
  });
  it('min / avg 忽略缺值', () => {
    expect(minOf([3, undefined, 1])).toBe(1);
    expect(avgOf([2, undefined, 4])).toBe(3);
    expect(avgOf([undefined])).toBeUndefined();
  });
  it('角速度', () => {
    expect(angularVelocity(90, 100, 100)).toBeCloseTo(100);
    expect(angularVelocity(90, 100, 0)).toBeUndefined();
  });
});

describe('heightAbove（y 軸朝下）', () => {
  it('手腕在鼻子上方 0.2 公尺為 +0.2', () => { expect(heightAbove(v(0, -0.8), v(0, -0.6))).toBeCloseTo(0.2); });
  it('在下方為負', () => { expect(heightAbove(v(0, 0), v(0, -0.6))).toBeCloseTo(-0.6); });
});

describe('kneeLine（膝蓋有沒有往內靠）', () => {
  // 髖寬 0.2、腳踝寬 0.8（腳張很開）
  const legs = (knee: number) => kneeLine(v(0.1, 0), v(-0.1, 0), v(knee / 2, 0.4), v(-knee / 2, 0.4), v(0.4, 0.8), v(-0.4, 0.8));
  it('腿打直、膝蓋在髖和腳踝的中間 = 1（舊算法「膝距 ÷ 踝距」只有 0.63，會誤說往內靠）', () => {
    expect(legs(0.5)).toBeCloseTo(1);
    expect(distanceRatio(v(0.25, 0.4), v(-0.25, 0.4), v(0.4, 0.8), v(-0.4, 0.8))).toBeCloseTo(0.625);
  });
  it('膝蓋往內 < 1、往外 > 1；兩腳併攏太近就不判斷', () => {
    expect(legs(0.35)!).toBeLessThan(0.75); expect(legs(0.6)!).toBeGreaterThan(1);
    expect(kneeLine(v(0, 0), v(0, 0), v(0, 1), v(0, 1), v(0, 2), v(0, 2))).toBeUndefined();
  });
});

describe('lateralOffset', () => {
  // 右手為慣用手：右肩 x = -0.2，左肩 x = +0.2（相機視角），中點 0
  const dom = v(-0.2, 0), off = v(0.2, 0), mid = v(0, 0);
  it('在慣用側肩膀上 = 0.5', () => { expect(lateralOffset(v(-0.2, 0), mid, dom, off)).toBeCloseTo(0.5); });
  it('引拍到慣用側外側 > 1', () => { expect(lateralOffset(v(-0.5, 0), mid, dom, off)!).toBeGreaterThan(1); });
  it('越過中線為負', () => { expect(lateralOffset(v(0.1, 0), mid, dom, off)!).toBeLessThan(0); });
  it('鏡像（左右對調）結果相同', () => {
    expect(lateralOffset(v(0.2, 0), mid, v(0.2, 0), v(-0.2, 0))).toBeCloseTo(0.5);
  });
  it('側身肩寬太小回傳 undefined', () => { expect(lateralOffset(v(0, 0), mid, v(0.01, 0), v(-0.01, 0))).toBeUndefined(); });
});

describe('速度', () => {
  it('velocity：位移 ÷ 時間（公尺/秒）', () => {
    expect(velocity(v(0, 0, 0), v(0.1, -0.2, 0), 100)).toEqual({ x: 1, y: -2, z: 0 });
    expect(velocity(v(0, 0), v(1, 1), 0)).toBeUndefined();
  });
  it('speedAlong：三維速率、水平速率、往上為正的垂直速度', () => {
    const vel = { x: 3, y: -4, z: 4 };
    expect(speedAlong(vel, 'any')).toBeCloseTo(Math.hypot(3, 4, 4));
    expect(speedAlong(vel, 'h')).toBeCloseTo(5);
    expect(speedAlong(vel, 'up')).toBe(4);
  });
});

describe('對稱差', () => {
  it('左右膝角差', () => { expect(absDiff(92, 110)).toBe(18); expect(absDiff(110, 92)).toBe(18); });
});

describe('方向角實際轉過的範圍（axialTurn）', () => {
  it('一般轉動：最大減最小', () => { expect(axialTurn([30, 45, 60, 50])).toBeCloseTo(30); });
  it('在 0／180 交界來回抖動不算轉動（直接取最大減最小會得到 176）', () => { expect(axialTurn([2, 178, 3, 177, 1])).toBeCloseTo(6); });
  it('跨過交界的連續轉動照算', () => { expect(axialTurn([150, 170, 10, 40])).toBeCloseTo(70); });
  it('左右點被認反（方向差 180 度）不算轉動', () => { const l = v(0, 0, 0), r = v(1, 0, 0.8); expect(axialTurn([yawOf(l, r)!, yawOf(r, l)!, yawOf(l, r)!])).toBeCloseTo(0); });
  it('轉超過半圈也量得到（投球時骨盆轉 140 度以上）', () => { expect(axialTurn([0, 40, 80, 120, 160, 20])).toBeCloseTo(200); });
  it('沒有資料回傳 undefined', () => { expect(axialTurn([])).toBeUndefined(); });
});

describe('肩髖分離用的方向角（frontYaw、twistOf）', () => {
  // 水平面是 x–z；從左肩到右肩的線段。正對鏡頭時線段沿 x 軸
  const turned = (deg: number, half = 0.2) => { const r = (deg * Math.PI) / 180; return [v(-half * Math.cos(r), 0, -half * Math.sin(r)), v(half * Math.cos(r), 0, half * Math.sin(r))] as const; };
  it('折成 −90 到 90 度', () => {
    expect(wrapHalfTurn(0)).toBe(0); expect(wrapHalfTurn(100)).toBeCloseTo(-80); expect(wrapHalfTurn(-100)).toBeCloseTo(80);
    expect(wrapHalfTurn(180)).toBeCloseTo(0); expect(wrapHalfTurn(270)).toBeCloseTo(90); expect(wrapHalfTurn(-179)).toBeCloseTo(1);
  });
  it('正對鏡頭 = 0，往兩邊轉有正負', () => {
    expect(frontYaw(...turned(0))).toBeCloseTo(0);
    expect(frontYaw(...turned(40))).toBeCloseTo(40);
    expect(frontYaw(...turned(-40))).toBeCloseTo(-40);
  });
  it('背對鏡頭（左右點對調）也是 0，不會跳到 180', () => {
    const [l, r] = turned(5);
    expect(frontYaw(r, l)).toBeCloseTo(5);
  });
  it('肩線轉 45 度、髖線轉 10 度 → 分離 35 度；兩條一起轉不算分離', () => {
    const [ls, rs] = turned(45), [lh, rh] = turned(10, 0.15);
    expect(twistOf(ls, rs, lh, rh)).toBeCloseTo(35);
    const [ls2, rs2] = turned(60), [lh2, rh2] = turned(60, 0.15);
    expect(twistOf(ls2, rs2, lh2, rh2)).toBeCloseTo(0);
  });
  it('跨過側面（±90）也取最短的夾角', () => {
    const [ls, rs] = turned(85), [lh, rh] = turned(-85, 0.15);
    expect(Math.abs(twistOf(ls, rs, lh, rh)!)).toBeCloseTo(10);
  });
  it('只有上下差（俯視看是同一點）時不給值', () => {
    expect(frontYaw(v(0, 0, 0), v(0, 1, 0))).toBeUndefined();
    expect(twistOf(v(0, 0, 0), v(0, 1, 0), v(-0.1, 0, 0), v(0.1, 0, 0))).toBeUndefined();
  });
});
