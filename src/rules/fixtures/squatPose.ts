// 負責：單元測試用的合成深蹲骨架——給定膝角、膝蓋內夾程度、軀幹前傾、站位角度與雜訊，
// 產生 33 點的世界座標（公尺，y 朝下，原點在髖部中心）、畫面座標（平行投影，腳踩在同一個地方）與 visibility，格式和 MediaPipe 輸出相同。
// 不負責：模擬模型本身的誤差特性（那要用真實影片量，見 dev/videoBench.js）。只給測試用，不會進到正式版。

import type { Vec3 } from '../../kinematics';
import { LANDMARK_INDEX, LANDMARK_NAMES, type LandmarkName } from '../../pose/landmarks';
import type { PoseFrame } from '../metrics';

export interface SquatPose {
  /** 膝角（度，180 = 站直） */
  knee: number;
  /** 左右膝角差（度），左膝比右膝彎得多為正 */
  kneeDiff?: number;
  /** 膝蓋往內收多少（公尺，每一側）。0.06 約使膝距/踝距 = 0.6 */
  valgus?: number;
  /** 軀幹與垂直線夾角（度）；省略 = 依膝角自然前傾 */
  trunk?: number;
  /** 身體相對鏡頭轉幾度（0 = 正面，45 = 斜 45 度，90 = 側面） */
  yaw?: number;
  /** 每個座標加上的均勻雜訊振幅（公尺） */
  noise?: number;
  rand?: () => number;
  /** 個別關鍵點的 visibility（其餘 0.95） */
  visibility?: Partial<Record<LandmarkName, number>>;
  /** 整個人在畫面上往右移多少、離鏡頭近多少（公尺、倍數）：走動、走近用 */
  shiftX?: number;
  scale?: number;
}

/** 畫面：直式 9:16，一公尺是畫面高的 0.5，站的地方在畫面高 0.95 */
export const VIEW = { aspect: 9 / 16, perMeter: 0.5, ground: 0.95 };

// 髖寬與站距相同，膝蓋沒內夾時腿在同一個平面上，膝角會精確等於指定值
const THIGH = 0.45, SHANK = 0.43, TRUNK = 0.5, FOOT_HALF = 0.13, HIP_HALF = 0.13, SHOULDER_HALF = 0.18;
const D2R = Math.PI / 180;

/** 一條腿：從踝往上推出膝與髖。脛骨前傾 s、大腿後傾 t，s + t = 180 − 膝角 */
function leg(side: 1 | -1, knee: number, valgus: number) {
  const bend = 180 - knee;
  const s = bend * 0.4 * D2R, t = bend * 0.6 * D2R;
  const ankle = { x: side * FOOT_HALF, y: 0, z: 0 };
  const kneeP = { x: side * (FOOT_HALF - valgus), y: -SHANK * Math.cos(s), z: SHANK * Math.sin(s) };
  const hip = { x: side * HIP_HALF, y: kneeP.y - THIGH * Math.cos(t), z: kneeP.z - THIGH * Math.sin(t) };
  return { ankle, knee: kneeP, hip };
}

/** 小型可重現亂數（−0.5 ～ 0.5） */
export function rng(seed: number): () => number {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) / 2147483647) - 0.5;
}

export function squatFrame(o: SquatPose): PoseFrame {
  const diff = o.kneeDiff ?? 0;
  const L = leg(1, o.knee - diff / 2, o.valgus ?? 0);   // 身體座標：x = 人的左側
  const R = leg(-1, o.knee + diff / 2, o.valgus ?? 0);
  // 兩腿算出的髖高略有不同（膝角不同時），取平均當骨盆高度，各自平移
  const hipY = (L.hip.y + R.hip.y) / 2, hipZ = (L.hip.z + R.hip.z) / 2;
  const shift = (p: Vec3, dy: number, dz: number) => ({ x: p.x, y: p.y - dy, z: p.z - dz });
  const pts: Partial<Record<LandmarkName, Vec3>> = {};
  for (const [side, g] of [['left', L], ['right', R]] as const) {
    const dy = g.hip.y - hipY, dz = g.hip.z - hipZ;
    pts[`${side}_ankle`] = shift(g.ankle, dy, dz);
    pts[`${side}_knee`] = shift(g.knee, dy, dz);
    pts[`${side}_hip`] = shift(g.hip, dy, dz);
    pts[`${side}_heel`] = { ...pts[`${side}_ankle`]!, z: pts[`${side}_ankle`]!.z - 0.06 };
    pts[`${side}_foot_index`] = { ...pts[`${side}_ankle`]!, z: pts[`${side}_ankle`]!.z + 0.15 };
  }
  const phi = (o.trunk ?? 15 + (180 - o.knee) * 0.25) * D2R;
  const sh = { y: hipY - TRUNK * Math.cos(phi), z: hipZ + TRUNK * Math.sin(phi) };
  pts.left_shoulder = { x: SHOULDER_HALF, ...sh };
  pts.right_shoulder = { x: -SHOULDER_HALF, ...sh };
  pts.nose = { x: 0, y: sh.y - 0.25, z: sh.z + 0.08 };
  for (const side of ['left', 'right'] as const) {
    const k = side === 'left' ? 1 : -1;
    pts[`${side}_elbow`] = { x: k * 0.2, y: sh.y + 0.05, z: sh.z + 0.25 }; // 雙手前平舉
    pts[`${side}_wrist`] = { x: k * 0.18, y: sh.y + 0.05, z: sh.z + 0.5 };
  }

  // 轉到相機座標：先把原點移到髖部中心，再繞 y 軸轉 yaw
  const yaw = (o.yaw ?? 45) * D2R;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const n = o.noise ?? 0, r = o.rand ?? Math.random;
  const world: Vec3[] = LANDMARK_NAMES.map((name) => {
    const p = pts[name] ?? pts.nose!;
    const x = p.x, y = p.y - hipY, z = p.z - hipZ;
    return { x: x * c - z * s + n * r(), y: y + n * r(), z: x * s + z * c + n * r() };
  });
  const visibility = LANDMARK_NAMES.map((name) => o.visibility?.[name] ?? 0.95);
  // 畫面座標：以腳踝的位置為準（不是髖部中心），蹲下去時髖部往下往後、腳不動
  const k = VIEW.perMeter * (o.scale ?? 1);
  const image: Vec3[] = LANDMARK_NAMES.map((name) => {
    const p = pts[name] ?? pts.nose!;
    return { x: 0.5 + (((p.x * c - p.z * s) + (o.shiftX ?? 0) + n * r()) * k) / VIEW.aspect, y: VIEW.ground + (p.y + n * r()) * k, z: (p.x * s + p.z * c) * k };
  });
  return { world, visibility, image, aspect: VIEW.aspect };
}

/** 一次深蹲的膝角序列：from → bottom → from，餘弦曲線，n 幀 */
export function squatCurve(bottom: number, n: number, from = 172): number[] {
  return Array.from({ length: n }, (_, i) => from - (from - bottom) * (1 - Math.cos((2 * Math.PI * i) / n)) / 2);
}

export const LM = LANDMARK_INDEX;
