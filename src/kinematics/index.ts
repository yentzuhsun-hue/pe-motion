// 負責：純函式的運動學計算——三點夾角、軀幹傾角、左右對稱差、比例、偏離直線量、角速度、速度。
// 不負責：DOM、關鍵點來源、平滑、門檻判斷。所有輸入是座標，輸出是數字或 undefined。
//
// 座標選擇：預設用 MediaPipe 的「世界座標」（worldLandmarks，單位公尺、以髖部為原點、三維）。
// 理由：正規化座標的 x、y 以畫面寬高分別縮放，非 1:1 畫面時角度會被拉歪；
// 而且正規化座標只有平面，學生沒有剛好正對或正側對鏡頭時，夾角會被投影壓扁。
// 世界座標三維、單位一致，對站位角度與畫面比例都比較穩。
// 世界座標的軸向與相機對齊：y 軸朝下，因此「垂直」= y 軸。
// 限制：世界座標的原點固定在髖部中心，所以整個人的位移（跑、跳）在世界座標裡看不到，
// 速度只代表「肢體相對髖部」的速度（揮臂、擺腿）。整體位移要用畫面座標加身高像素比（里程碑 3）。

import { CONFIG } from '../config';

export interface Vec3 { x: number; y: number; z: number }

const RAD2DEG = 180 / Math.PI;

function sub(a: Vec3, b: Vec3): Vec3 { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function dot(a: Vec3, b: Vec3): number { return a.x * b.x + a.y * b.y + a.z * b.z; }
function norm(a: Vec3): number { return Math.sqrt(dot(a, a)); }

/** 以 b 為頂點的夾角（度，0–180）。任一向量長度為 0 時回傳 undefined。 */
export function angle(a: Vec3, b: Vec3, c: Vec3): number | undefined {
  const ba = sub(a, b), bc = sub(c, b);
  const n = norm(ba) * norm(bc);
  if (n === 0) return undefined;
  const cos = Math.min(1, Math.max(-1, dot(ba, bc) / n));
  return Math.acos(cos) * RAD2DEG;
}

/** 線段 from→to 與垂直線的夾角（度，0 = 直立，90 = 水平）。用於軀幹前傾。 */
export function inclineFromVertical(from: Vec3, to: Vec3): number | undefined {
  const v = sub(to, from);
  const n = norm(v);
  if (n === 0) return undefined;
  // 垂直向量 (0,-1,0)：y 朝下，所以朝上是 -y
  const cos = Math.min(1, Math.max(-1, -v.y / n));
  return Math.acos(cos) * RAD2DEG;
}

/** 兩點水平距離（只看 x、z，忽略高度）。 */
export function horizontalDistance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * dist(a,b) / dist(c,d) 的水平距離比。例：雙膝距 / 雙踝距，小於 1 代表膝蓋往內夾。
 * 分母太小（例如雙腳併攏）時比值會把雜訊放大好幾倍，回傳 undefined 讓下游安靜跳過。
 */
export function distanceRatio(a: Vec3, b: Vec3, c: Vec3, d: Vec3, minDen: number = CONFIG.kinematics.minRatioDenominator): number | undefined {
  const den = horizontalDistance(c, d);
  if (den < minDen || den === 0) return undefined;
  return horizontalDistance(a, b) / den;
}

/**
 * 膝蓋有沒有往內靠：兩膝距離 ÷（兩髖距離與兩踝距離的平均）。
 * 腿打直時膝蓋在髖和腳踝的中間，剛好是 1；往內靠會小於 1。
 * 「雙膝距 ÷ 雙踝距」在腳張很開時，腿沒歪也會小於 0.75，所以寬站姿要用這個。
 */
export function kneeLine(hipL: Vec3, hipR: Vec3, kneeL: Vec3, kneeR: Vec3, ankleL: Vec3, ankleR: Vec3, minDen: number = CONFIG.kinematics.minRatioDenominator): number | undefined {
  const den = (horizontalDistance(hipL, hipR) + horizontalDistance(ankleL, ankleR)) / 2;
  if (den < minDen || den === 0) return undefined;
  return horizontalDistance(kneeL, kneeR) / den;
}

/**
 * 點 p 偏離 a→c 直線的「垂直方向」量，以 a–c 長度正規化。
 * 正值 = p 在直線下方（y 較大，例如棒式塌腰），負值 = 在上方（臀部翹高）。
 * 只在 x–y 平面計算，適用側面站位的身體直線檢查；與身體朝左或朝右無關。
 */
export function lineOffset(a: Vec3, p: Vec3, c: Vec3): number | undefined {
  const dx = c.x - a.x;
  const len = Math.hypot(dx, c.y - a.y);
  if (len === 0 || Math.abs(dx) < 1e-6) return undefined;
  const t = (p.x - a.x) / dx;
  const lineY = a.y + t * (c.y - a.y);
  return (p.y - lineY) / len;
}

/** a 比 b 高多少（公尺）。正值 = a 在 b 上方。y 軸朝下，所以是 b.y − a.y。 */
export function heightAbove(a: Vec3, b: Vec3): number {
  return b.y - a.y;
}

/**
 * p 相對 origin 往「慣用側」偏多少，以 domRef→offRef 的水平距離（通常是肩寬）正規化。
 * 正值 = 往慣用手那一側，0.5 ≈ 到慣用側肩膀，負值 = 越過身體中線到另一側。
 * 用左右肩自己的位置決定方向，所以不受鏡像或面向影響。肩寬投影太小（側身）時回傳 undefined。
 */
export function lateralOffset(p: Vec3, origin: Vec3, domRef: Vec3, offRef: Vec3): number | undefined {
  const den = domRef.x - offRef.x;
  if (Math.abs(den) < 0.05) return undefined;
  return (p.x - origin.x) / den;
}

/** 左右差的絕對值，任一缺值就回傳 undefined。 */
export function absDiff(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined || b === undefined) return undefined;
  return Math.abs(a - b);
}

export function minOf(vals: (number | undefined)[]): number | undefined {
  const v = vals.filter((x): x is number => x !== undefined);
  return v.length ? Math.min(...v) : undefined;
}

export function maxOf(vals: (number | undefined)[]): number | undefined {
  const v = vals.filter((x): x is number => x !== undefined);
  return v.length ? Math.max(...v) : undefined;
}

export function avgOf(vals: (number | undefined)[]): number | undefined {
  const v = vals.filter((x): x is number => x !== undefined);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : undefined;
}

/** 角速度（度/秒），也可用於任何 metric 的變化率。dtMs 為 0 或缺值時回傳 undefined。 */
export function angularVelocity(prev: number | undefined, cur: number | undefined, dtMs: number): number | undefined {
  if (prev === undefined || cur === undefined || dtMs <= 0) return undefined;
  return ((cur - prev) / dtMs) * 1000;
}

/** 兩幀之間的速度向量（座標單位/秒，世界座標即公尺/秒）。dtMs ≤ 0 回傳 undefined。 */
export function velocity(prev: Vec3, cur: Vec3, dtMs: number): Vec3 | undefined {
  if (dtMs <= 0) return undefined;
  const k = 1000 / dtMs;
  return { x: (cur.x - prev.x) * k, y: (cur.y - prev.y) * k, z: (cur.z - prev.z) * k };
}

/**
 * 從速度向量取出要的分量：
 * any = 三維速率；h = 水平速率（x、z）；up = 垂直速度，往上為正（y 軸朝下，所以是 −y）。
 */
export function speedAlong(v: Vec3, axis: 'any' | 'h' | 'up'): number {
  if (axis === 'h') return Math.hypot(v.x, v.z);
  if (axis === 'up') return -v.y;
  return norm(v);
}

/** 兩點三維距離 */
export function distance(a: Vec3, b: Vec3): number { return norm(sub(a, b)); }

/**
 * p 在 origin 前方多少（沿相機水平軸 x），「前」由臉朝的方向決定：鼻子在耳朵中點的哪一側。
 * 適用側面拍攝；臉正對或背對鏡頭時（鼻子與耳朵 x 幾乎相同）回傳 undefined。
 */
export function forwardOf(p: Vec3, origin: Vec3, nose: Vec3, earMid: Vec3, minFace = 0.02): number | undefined {
  const face = nose.x - earMid.x;
  if (Math.abs(face) < minFace) return undefined;
  return (p.x - origin.x) * Math.sign(face);
}

/** a→b 在水平面（x–z）上的方向角，折成 0–180 度（線段不分頭尾） */
export function yawOf(a: Vec3, b: Vec3): number | undefined {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (Math.hypot(dx, dz) < 1e-6) return undefined;
  const d = (Math.atan2(dz, dx) * RAD2DEG + 360) % 180;
  return d;
}

/** 角度差折成 −90 到 90 度（線段不分頭尾，差 180 度等於沒轉） */
export function wrapHalfTurn(d: number): number {
  const x = ((d % 180) + 180) % 180;
  return x > 90 ? x - 180 : x;
}

/**
 * a→b 在水平面上偏離「和鏡頭平行」幾度（−90 到 90）：正對或背對鏡頭是 0，轉成側面接近 ±90。
 * 和 yawOf 同一個方向角，只是把 0／180 的交界移到側面，正面拍時才不會在交界上跳。
 */
export function frontYaw(a: Vec3, b: Vec3): number | undefined {
  const y = yawOf(a, b);
  return y === undefined ? undefined : wrapHalfTurn(y);
}

/**
 * 兩條線段在水平面上的夾角（−90 到 90 度），例：肩線相對髖線轉了多少（肩髖分離）。
 * 正負只表示往哪一邊轉。深度（z）是單一鏡頭推估的，數值是「模型推估」。
 */
export function twistOf(a: Vec3, b: Vec3, c: Vec3, d: Vec3): number | undefined {
  const top = yawOf(a, b), bottom = yawOf(c, d);
  return top === undefined || bottom === undefined ? undefined : wrapHalfTurn(top - bottom);
}

/**
 * 一串 0–180 度的方向角（yawOf）實際轉過的範圍（度）。
 * 相鄰兩個值取 ±90 度內最短的轉法再接起來，所以在 0／180 交界來回跳、或左右點被模型認反（差 180 度）都不算轉動；
 * 直接用「最大 − 最小」的話，正面拍時線段在 0／180 附近抖動會被算成轉了將近 180 度。
 * 相鄰兩個值之間真的轉超過 90 度（幀率太低）會被低估。
 */
export function axialTurn(values: number[]): number | undefined {
  if (!values.length) return undefined;
  let u = values[0], min = u, max = u;
  for (let i = 1; i < values.length; i++) {
    u += ((((values[i] - values[i - 1]) % 180) + 270) % 180) - 90;
    min = Math.min(min, u); max = Math.max(max, u);
  }
  return max - min;
}

/** 線段方向在 dtMs 內轉了多少度，換成每秒（不分方向） */
export function segmentAngularSpeed(a0: Vec3, b0: Vec3, a1: Vec3, b1: Vec3, dtMs: number): number | undefined {
  if (dtMs <= 0) return undefined;
  const u = sub(b0, a0), v = sub(b1, a1);
  const n = norm(u) * norm(v);
  if (n === 0) return undefined;
  const cos = Math.min(1, Math.max(-1, dot(u, v) / n));
  return (Math.acos(cos) * RAD2DEG * 1000) / dtMs;
}
