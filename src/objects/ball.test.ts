// 找球：送哪一塊畫面、「哪裡在動」、哪一顆才是練習的球（都是合成資料；真人影片的比對在 rules/realVideo.test.ts）
import { describe, expect, it } from 'vitest';
import { BallMotion, motionBody, type BodyHint } from './ballMotion';
import { BallTrack, type BallOwner } from './ballTrack';
import { ballView, fromView, toView } from './ballView';
import type { BallBox } from './detector';

describe('送哪一塊畫面給找球模型', () => {
  it('直的畫面整張送；橫的只送以人為中心的正方形，不會超出畫面', () => {
    expect(ballView(9 / 16, 0.2)).toEqual({ x: 0, w: 1 });
    const v = ballView(16 / 9, 0.5);
    expect(v.w).toBeCloseTo(0.5625);
    expect(v.x + v.w / 2).toBeCloseTo(0.5);
    expect(ballView(16 / 9, 0.05).x).toBe(0);
    expect(ballView(16 / 9, 0.98).x).toBeCloseTo(1 - 0.5625);
  });
  it('人在中間一半裡走動時不換；走出去才換。看不到人時沿用上一次', () => {
    const a = ballView(16 / 9, 0.5);
    expect(ballView(16 / 9, 0.6, a)).toBe(a);
    expect(ballView(16 / 9, undefined, a)).toBe(a);
    expect(ballView(16 / 9, 0.7, a).x).toBeGreaterThan(a.x);
    expect(ballView(9 / 16, 0.5, a), '手機轉直：重新算').toEqual({ x: 0, w: 1 });
  });
  it('位置換過去再換回來是同一點', () => {
    const v = ballView(16 / 9, 0.7), p = toView({ x: 0.66, y: 0.3 }, v), q = fromView({ ...p, w: 0.1, h: 0.1 }, v);
    expect(q.x).toBeCloseTo(0.66);
    expect(q.w).toBeCloseTo(0.1 * v.w);
  });
});

// 每個測試要畫幾十張圖，平常 1–2 秒；電腦很忙時會超過預設的 5 秒。這裡看的是找不找得到，不是速度
describe('用「哪裡在動」找球', { timeout: 30_000 }, () => {
  const N = 180, H = 0.45 * N; // 身高佔畫面 45%
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const wall = Uint8Array.from({ length: N * N }, () => 100 + rnd() * 50);
  /** 站著、手舉到頭上的人：lift = 手比鼻子高幾個身高 */
  const person = (lift: number): BodyHint => {
    const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.6 })), set = (i: number, x: number, up: number) => { p[i] = { x: 0.5 + (x * H) / N, y: 0.55 - (up * H) / N }; };
    set(0, 0, 0); set(7, 0.04, 0.01); set(8, -0.04, 0.01);
    for (const [k, s] of [[0, 1], [1, -1]]) { set(11 + k, 0.1 * s, -0.12); set(13 + k, 0.16 * s, (lift - 0.12) / 2); set(15 + k, 0.08 * s, lift); set(19 + k, 0.06 * s, lift + 0.05); }
    return { p, h: 0.45 };
  };
  type Dot = { x: number; up: number; d: number; grey: number };
  const picture = (dots: Dot[], who: BodyHint | null, o: { shift?: number; light?: number } = {}) => {
    const img = new Uint8Array(N * N), b = who && motionBody(who, N, N)!;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = wall[y * N + ((x + (o.shift ?? 0)) % N)] + (o.light ?? 0) + (rnd() - 0.5) * 6;
      if (b?.limbs.some(([x0, y0, x1, y1, r]) => { const k = Math.min(1, Math.max(0, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2 || 1))); return Math.hypot(x - x0 - k * (x1 - x0), y - y0 - k * (y1 - y0)) < r * 0.8; })) v = 40;
      for (const q of dots) if (Math.hypot(x - (N / 2 + q.x * H), y - (0.55 * N - q.up * H)) < (q.d * H) / 2) v = q.grey;
      img[y * N + x] = Math.max(0, Math.min(255, v));
    }
    return img;
  };
  const ball = (up: number, x = 0): Dot => ({ x, up, d: 0.125, grey: 225 });
  const run = (m: BallMotion, t: number, img: Uint8Array, who: BodyHint | null) => m.update(t, img, N, N, who && motionBody(who, N, N));

  it('頭上方飛的球每一次都找得到，位置差不到 2 點；手臂上下動不會被當成球', () => {
    const m = new BallMotion(); let n = 0;
    for (let t = 0; t <= 3000; t += 100) {
      const s = ((t - 1200) % 900) / 1000, up = t < 1200 ? null : 0.35 + 2.6 * s - 2.9 * s * s, who = person(0.1 + 0.15 * Math.sin(t / 150));
      const got = run(m, t, picture(up === null ? [] : [ball(up, 0.1)], who), who);
      if (up === null) { expect(got, `${t} 毫秒還沒有球`).toEqual([]); continue; }
      expect(got, `${t} 毫秒`).toHaveLength(1);
      expect(Math.hypot(got[0].x - (N / 2 + 0.1 * H), got[0].y - (0.55 * N - up * H))).toBeLessThan(2);
      n++;
    }
    expect(n).toBeGreaterThan(15);
  });
  it('太小、太大、離人太遠、比鼻子低的不是球', () => {
    for (const q of [{ x: 0, up: 0.7, d: 0.04, grey: 225 }, { x: 0, up: 0.7, d: 0.35, grey: 225 }, { x: 1.0, up: 0.7, d: 0.125, grey: 225 }, { x: 0.3, up: -0.3, d: 0.125, grey: 225 }]) {
      const m = new BallMotion(), who = person(-0.3);
      for (let t = 0; t <= 1500; t += 100) run(m, t, picture([], who), who);
      expect(run(m, 1600, picture([q], who), who), JSON.stringify(q)).toEqual([]);
    }
  });
  it('鏡頭移動、燈光變亮：整片都在動，不亂認，重新認背景後又找得到', () => {
    for (const o of [{ shift: 9 }, { light: 40 }]) {
      const m = new BallMotion(), who = person(0.1);
      for (let t = 0; t <= 1500; t += 100) run(m, t, picture([], who), who);
      for (let t = 1600; t <= 2300; t += 100) expect(run(m, t, picture([ball(0.7)], who, o), who)).toEqual([]);
      for (let t = 2400; t <= 3600; t += 100) run(m, t, picture([], who, o), who);
      expect(run(m, 3700, picture([ball(0.7)], who, o), who)).toHaveLength(1);
    }
  });
  it('球停過的地方，走掉以後不會留下一顆假的球；牆上的東西一直沒動過', () => {
    const m = new BallMotion(), who = person(0.1), held = ball(0.5, 0.2);
    for (let t = 0; t <= 2000; t += 100) run(m, t, picture([held], who), who);
    let img = picture([held], who);
    const spot = (up: number, x: number) => [N / 2 + x * H, 0.55 * N - up * H, 0.125 * H, 0.125 * H] as const;
    expect(m.still(img, ...spot(0.5, 0.2)), '停在那裡的球：沒有動過').toBe(true);
    for (let t = 2100; t <= 2500; t += 100) {
      const up = 0.5 + (t - 2000) / 1000;
      img = picture([ball(up, 0.2)], who);
      const got = run(m, t, img, who).filter((b) => Math.abs(b.y - (0.55 * N - 0.5 * H)) < 4);
      if (up > 0.65) { expect(got, `${t} 毫秒，原來的地方`).toEqual([]); expect(m.still(img, ...spot(up, 0.2)), '飛走的球有動').toBe(false); }
    }
    expect(m.still(img, ...spot(0.8, -0.5)), '一直空著的牆').toBe(true);
    expect(new BallMotion().still(img, ...spot(0.8, -0.5)), '還沒認好背景：不知道').toBe(false);
  });
  it('看不到人時只記背景；停了很久、丟掉以後，要重新認過背景才找', () => {
    const m = new BallMotion(), who = person(0.1), warm = (from: number, p: BodyHint | null) => { for (let t = from; t <= from + 1200; t += 100) expect(run(m, t, picture([], p), p)).toEqual([]); };
    warm(0, null);
    expect(run(m, 1300, picture([ball(0.7)], null), null)).toEqual([]);
    expect(run(m, 1400, picture([ball(0.7)], who), who).length, '背景已經記好，看到人就找得到').toBeGreaterThan(0);
    expect(run(m, 9000, picture([ball(0.7)], who), who), '停了 7 秒多').toEqual([]);
    warm(9100, who);
    expect(run(m, 10400, picture([ball(0.7)], who), who)).toHaveLength(1);
    m.reset();
    expect(run(m, 10500, picture([ball(0.7)], who), who)).toEqual([]);
  });
});

describe('哪一顆是練習的球', () => {
  const who: BallOwner = { x: 0.5, y: 0.5, h: 0.4, aspect: 1 };
  const at = (t: number, up: number, side = 0, score = 0.3): BallBox => ({ x: 0.5 + side * 0.4, y: 0.5 - up * 0.4, w: 0.05, h: 0.05, score, t });
  const up = (b: { y: number } | null) => (b ? (0.5 - b.y) / 0.4 : null);
  /** 兩手舉在額頭前拿著球 */
  const holding: BallOwner = { ...who, hands: [{ x: 0.53, y: 0.47 }, { x: 0.47, y: 0.47 }] };
  /** 從 from 推出去、最高到 apex，s 秒後球比鼻子高幾個身高 */
  const fly = (from: number, apex: number, s: number) => from + Math.sqrt(2 * 5.8 * (apex - from)) * s - 2.9 * s * s;

  it('牆上的圓形標誌比較像球：拿著球、球飛出畫面、球掉回來，都不會跳過去', () => {
    const b = new BallTrack(), logo = (t: number) => at(t, 0.9, 0.5, 0.9);
    for (let t = 0; t <= 1500; t += 100) b.push([logo(t), at(t, 0.1)], holding);
    expect(up(b.at(1500))).toBeCloseTo(0.1);
    for (let s = 0.1; s <= 1.25; s += 0.1) {
      const t = 1500 + Math.round(s * 1000), h = fly(0.1, 1.7, s);
      b.push(h > 1.2 ? [logo(t)] : [logo(t), at(t, h)], who); // 1.2 以上就飛出畫面
      if (h <= 1.2) expect(up(b.at(t)), `${s.toFixed(1)} 秒`).toBeCloseTo(h, 5);
      else expect(b.at(t), `${s.toFixed(1)} 秒，球在畫面外`).toBeNull();
    }
  });
  it('拿著球準備、一直不動：還是他的球（推出去的第一球才接得上）；沒有拿著、一直不動的就不是', () => {
    for (const [p, seen] of [[holding, true], [who, false]] as const) {
      const b = new BallTrack();
      for (let t = 0; t <= 3000; t += 100) b.push([at(t, 0.1)], p);
      expect(b.at(3000) !== null, seen ? '在手上' : '不在手上').toBe(seen);
    }
  });
  it('頭上方的牆上剛好有圓形標誌：手舉到它旁邊時，不會被當成手上的球', () => {
    // 真人影片裡遇過：標誌在鼻子上方 0.32 個身高，手一舉高就在旁邊，球在手上時多算一次
    const low: BallOwner = { ...who, hands: [{ x: 0.53, y: 0.6 }, { x: 0.47, y: 0.6 }] };
    for (const still of [true, false]) {
      const b = new BallTrack(), logo = (t: number): BallBox => ({ ...at(t, 0.3, 0.08, 0.6), still });
      let t = 0;
      for (; t < 2000; t += 100) b.push([logo(t), at(t, -0.25)], low);
      for (; t < 2600; t += 100) { b.push([logo(t), at(t, 0.1, 0, 0.3)], holding); expect(up(b.at(t)), `${still ? '知道標誌沒動過' : '不知道'}，${t} 毫秒`).toBeCloseTo(0.1); }
    }
  });
  it('一開始就認錯的，對不上時馬上改認真正的球；接了三次以上的才會等它掉回來', () => {
    const b = new BallTrack();
    b.push([at(0, 0.05, 0.25, 0.16)], who); b.push([at(240, 1.38)], who); // 兩個不相干的東西，算出來的速度是假的
    for (let s = 0; s <= 0.4; s += 0.1) { const t = 360 + Math.round(s * 1000), h = 1.25 - 1.2 * s - 2.9 * s * s; b.push([at(t, h, 0, 0.7)], who); expect(up(b.at(t)), `${t} 毫秒`).toBeCloseTo(h, 5); }
  });
  it('隔壁同學的球：離太遠的不看；在旁邊飛過去的也不會接到自己的球上', () => {
    const b = new BallTrack();
    b.push([at(0, 0.1, 1.2, 0.9), at(0, 0.1)], who);
    expect(up(b.at(0))).toBeCloseTo(0.1);
    expect(b.at(0)!.x).toBeCloseTo(0.5);
    for (let s = 0.1; s <= 1; s += 0.1) {
      const t = Math.round(s * 1000);
      b.push([at(t, fly(0.3, 1.0, s), 0.85 - s * 0.3, 0.9), at(t, fly(0.1, 1.1, s))], who);
      expect(b.at(t)!.x, `${s.toFixed(1)} 秒`).toBeCloseTo(0.5);
    }
  });
  it('一直停在同一個地方的球（放在旁邊、架子上）不是正在用的球', () => {
    const b = new BallTrack();
    for (let t = 0; t <= 2000; t += 100) b.push([at(t, -0.2, 0.4, 0.9), at(t, 0.1 + 0.4 * Math.abs(Math.sin(t / 300)))], who);
    expect(b.at(2000)!.x).toBeCloseTo(0.5);
  });
  it('手伸直在頭上碰球（0.5 個身高）再推出去，接得上', () => {
    const b = new BallTrack();
    let t = 0;
    for (let k = 0; k < 3; k++) for (let s = 0; s <= 0.8; s += 0.1, t += 100) { const h = fly(0.5, 1.0, s); b.push(at(t, h), who); expect(up(b.at(t)), `第 ${k + 1} 球 ${s.toFixed(1)} 秒`).toBeCloseTo(h, 5); }
  });
  it('給規則用的位置只在兩次看到之間補，不往後猜：球飛出畫面時，不會有一個假的最高點', () => {
    const b = new BallTrack();
    b.push(at(0, 0.5), who); b.push(at(100, 0.8), who);
    expect(up(b.at(50))).toBeCloseTo(0.65);
    expect(b.at(150)).toBeNull();
    b.push(at(700, 0.5), who);
    expect(b.at(400), '隔 0.6 秒才又看到，中間當作沒有').toBeNull();
  });
  it('畫在螢幕上的球：往前推一小段；太久沒看到就不畫', () => {
    const b = new BallTrack();
    b.push({ x: 0.5, y: 0.5, w: 0.04, h: 0.04, score: 0.5, t: 0 });
    b.push({ x: 0.5, y: 0.4, w: 0.04, h: 0.04, score: 0.5, t: 100 });
    expect(b.now(150)!.y).toBeCloseTo(0.35);
    expect(b.now(1000)).toBeNull();
  });
});
