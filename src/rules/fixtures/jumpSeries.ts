// 負責：單元測試用的合成 trial 資料——助跑踏步、起跳、空中、擊球、落地，直接產生逐幀 metric 數值
// （腳與髖的高度以「身高」為單位，跟 elev metric 一樣）。不給正式版使用。

export interface JumpPlan {
  /** 踏步（腳跟著地）的時間（毫秒），依序左右腳交替 */
  strikes?: number[];
  /** 起跳時間與滯空時間（毫秒）；省略 = 不跳 */
  takeoff?: number;
  airMs?: number;
  /** 髖部最高點比起跳時高多少（身高） */
  jump?: number;
  /** 雙臂越過肩膀的時間（毫秒） */
  armUp?: number;
  /** 落地後最低膝角 */
  landKnee?: number;
  /** 擊球點：手腕比鼻子高幾個身高 */
  hitH?: number;
  /** 空中軀幹最大傾斜 */
  airLean?: number;
  /** 一般時候的軀幹傾斜（波比跳趴下時接近 90） */
  trunk?: number;
  /** 起跳時兩腳前後（側面）或左右（正面）距離 */
  feetGap?: number;
  /** 每一步髖部前進多少（身高） */
  stepLen?: number[];
  /** 雜訊振幅（身高）與亂數 */
  noise?: number;
  rand?: () => number;
  /** 總長度（毫秒） */
  durationMs: number;
  fps?: number;
}

const SWING_MS = 260, SWING_H = 0.07;

export function jumpSeries(p: JumpPlan): { t: number; values: Record<string, number | undefined> }[] {
  const fps = p.fps ?? 30, dt = 1000 / fps, out = [];
  const strikes = p.strikes ?? [];
  const r = p.rand ?? Math.random, n = p.noise ?? 0;
  const air = p.airMs ?? 500, T0 = p.takeoff;
  for (let t = 0; t <= p.durationMs; t += dt) {
    // 每隻腳：著地前 SWING_MS 抬起（半個正弦）
    const foot = [0, 0];
    strikes.forEach((s, i) => {
      const k = i % 2;
      if (t > s - SWING_MS && t < s) foot[k] = Math.max(foot[k], SWING_H * Math.sin((Math.PI * (t - (s - SWING_MS))) / SWING_MS));
    });
    let hip = 0.5, inAir = false;
    if (T0 !== undefined && t >= T0 && t <= T0 + air) {
      inAir = true;
      const x = (t - T0) / air;                       // 拋物線
      const h = 4 * (p.jump ?? 0.12) * x * (1 - x);
      hip += h; foot[0] = Math.max(foot[0], h + 0.04 * Math.sin(Math.PI * x)); foot[1] = Math.max(foot[1], h + 0.04 * Math.sin(Math.PI * x));
    }
    const land = T0 !== undefined ? T0 + air : Infinity;
    const knee = t >= land && t <= land + 400 ? 172 - (172 - (p.landKnee ?? 120)) * Math.sin((Math.PI * (t - land)) / 400) : 172;
    const armsH = p.armUp !== undefined && t >= p.armUp ? 0.25 : -0.4;
    const contactT = T0 !== undefined ? T0 + air * 0.45 : -1;
    const wrist = T0 !== undefined && inAir ? 2 + 10 * Math.exp(-(((t - contactT) / 40) ** 2)) : 1;
    let hipX = 0;
    // 兩隻腳的水平位置：踩著不動，著地前 SWING_MS 從上一個落點擺到下一個落點
    const footX = [0, 0];
    strikes.forEach((s, i) => {
      const next = strikes.slice(0, i + 1).reduce((q, _, j) => q + (p.stepLen?.[j] ?? 0.4), 0), k = i % 2;
      if (t >= s) { hipX = next; footX[k] = next; } else if (t > s - SWING_MS) footX[k] += (next - footX[k]) * ((t - (s - SWING_MS)) / SWING_MS);
      // 髖部在兩次踏步之間連續往前（第一步從 0.4 秒前開始）
      const from = i ? strikes[i - 1] : s - 400, step = p.stepLen?.[i] ?? 0.4;
      if (t < s && t > from) hipX = next - step * ((s - t) / (s - from));
    });
    const gap = T0 !== undefined && t >= T0 - 300 ? (p.feetGap ?? 0.1) : 0.3;
    const z = () => n * r();
    out.push({ t, values: {
      foot_l: foot[0] + z(), foot_r: foot[1] + z(), hip: hip + z(), arms_h: armsH, arm_l: armsH, arm_r: armsH,
      hit_h: t >= contactT - 100 && t <= contactT + 100 ? (p.hitH ?? 0.3) : Math.min(0.1, p.hitH ?? 0.3), // 其他時間不會比揮擊時高
      dom_up: inAir ? 0.3 : armsH,
      wrist_speed: wrist, trunk: inAir && t - (T0 ?? 0) > air * 0.3 ? (p.airLean ?? 15) : (p.trunk ?? 10), knee, knee_l: knee, knee_r: knee,
      x_l: footX[0], x_r: footX[1], feet_gap: gap, hip_x: hipX,
    } });
  }
  return out;
}

export interface LayupPlan {
  /** 收球（雙手合在一起）的時間 */
  gather: number;
  /** 收球後的踏步時間（左右交替，第一步是右腳） */
  steps: number[];
  /** 起跳時間、起跳腳（最後離地）、滯空 */
  takeoff: number;
  takeoffFoot: 'l' | 'r';
  airMs?: number;
  /** 出手點：手腕比鼻子高幾個身高 */
  releaseH?: number;
  /** 起跳到出手之間髖部往前移動多少（身高） */
  carry?: number;
  durationMs: number;
}

/** 合成上籃：運球跑動 → 收球 → 兩步（或三步）→ 單腳起跳（另一腳先抬膝）→ 出手 → 落地 */
export function layupSeries(p: LayupPlan): { t: number; values: Record<string, number | undefined> }[] {
  const dt = 1000 / 30, air = p.airMs ?? 550, out = [];
  // 收球前的運球跑步：每 330 毫秒一步
  const before = [p.gather - 990, p.gather - 660, p.gather - 330];
  const strikes = [...before, ...p.steps];
  for (let t = 0; t <= p.durationMs; t += dt) {
    const foot = [0, 0];
    strikes.forEach((s, i) => {
      const k = (i + (p.steps.length % 2 === 0 ? 1 : 0) + before.length) % 2; // 讓最後一步落在起跳腳
      if (t > s - 260 && t < s) foot[k] = Math.max(foot[k], 0.07 * Math.sin((Math.PI * (t - (s - 260))) / 260));
    });
    // 起跳：擺動腳提前 150 毫秒抬膝離地，起跳腳在 takeoff 離地
    const tk = p.takeoffFoot === 'l' ? 0 : 1, sw = 1 - tk;
    if (t >= p.takeoff - 150 && t <= p.takeoff + air) foot[sw] = Math.max(foot[sw], 0.12);
    let rise = 0;
    if (t >= p.takeoff && t <= p.takeoff + air) { const x = (t - p.takeoff) / air; rise = 4 * 0.12 * x * (1 - x); foot[tk] = Math.max(foot[tk], rise); foot[sw] = Math.max(foot[sw], rise + 0.1); }
    const release = p.takeoff + air * 0.5;
    const relH = t > release - 120 && t < release + 120 ? (p.releaseH ?? 0.35) * (1 - Math.abs(t - release) / 240) : -0.2;
    const hipX = t < p.takeoff ? t / 1000 * 1.2 : p.takeoff / 1000 * 1.2 + Math.min(1, (t - p.takeoff) / (release - p.takeoff)) * (p.carry ?? 0.12);
    out.push({ t, values: {
      foot_l: foot[0], foot_r: foot[1], hip_x: hipX, hands_gap: t >= p.gather && t < release ? 0.15 : 0.6,
      release_h: relH, dom_up: relH + 0.3, trunk: 10, knee_l: 165, knee_r: 165, knee_max: 165,
    } });
  }
  return out;
}

export interface SwingPlan {
  /** 手舉到最高的時間 */
  contact: number;
  /** 肩線轉了幾度 */
  rotation?: number;
  /** 手最高時比鼻子高多少（公尺） */
  top?: number;
  /** 持拍手的手肘最直幾度 */
  elbow?: number;
  /** 手肘比肩膀高多少（公尺） */
  elbowLift?: number;
  /** 非持拍手比肩膀高多少（公尺） */
  offRaise?: number;
  /** 揮拍前手先舉在頭旁邊多久 */
  holdMs?: number;
  /** 前臂角速度峰值（度/秒）：只有測分類時用 */
  faPeak?: number;
  durationMs: number;
}

/** 合成羽球過頭揮拍：側身引拍（手舉到頭旁邊）→ 轉肩揮到最高 → 手放下 */
export function swingSeries(p: SwingPlan): { t: number; values: Record<string, number | undefined> }[] {
  const dt = 1000 / 30, out = [], up = p.contact - 700 - (p.holdMs ?? 0), top = p.top ?? 0.2;
  const ramp = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
  for (let t = 0; t <= p.durationMs; t += dt) {
    const raised = t >= up && t <= p.contact + 100, u = (t - p.contact) / 120;
    const hand = t < p.contact ? -0.4 + 0.42 * ramp(t, up, up + 250) + (top - 0.02) * ramp(t, p.contact - 200, p.contact) : top - (top + 0.5) * ramp(t, p.contact + 50, p.contact + 350);
    out.push({ t, values: {
      hand, dom_hand: hand, elbow: 90 + ((p.elbow ?? 160) - 90) * Math.exp(-u * u), elbow_lift: raised ? (p.elbowLift ?? 0.12) : -0.2,
      shoulder_yaw: 60 + (p.rotation ?? 110) * ramp(t, p.contact - 250, p.contact + 100), off_hand: raised ? (p.offRaise ?? 0.25) : -0.4,
      trunk: 12, forearm_w: 100 + (p.faPeak ?? 1000) * Math.exp(-u * u),
    } });
  }
  return out;
}
