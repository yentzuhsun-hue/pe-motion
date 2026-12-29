// 火柴人的動作要順：跑步時腳不滑、人會騰空；身體不會一格突然變速；黃色弧線只畫在真正揮出去的那一下。
// 這裡只檢查「動得順不順、畫得對不對」，不證明示範是專家認證的標準動作。
import { describe, expect, it } from 'vitest';
import { DEMO_MOVES } from './demoMoves';
import { bodyShapes, buildFigure, twistOf, type Figure } from './figure';
import { trails } from './figurePaint';
import { pchip } from './pchip';
import { buildDemo, poseAt, turnWord, widest, type StdDemo } from './stdDemo';

type V = { x: number; y: number; z: number };
const FPS = 90;
const demos = new Map<string, StdDemo>();
const demo = (id: string): StdDemo => { const d = demos.get(id) ?? buildDemo(DEMO_MOVES[id], 'side', FPS); demos.set(id, d); return d; };
const hip = (f: Figure): V => ({ x: (f.left_hip.x + f.right_hip.x) / 2, y: (f.left_hip.y + f.right_hip.y) / 2, z: (f.left_hip.z + f.right_hip.z) / 2 });
/** 每一格的速度突然變多少（公尺／秒） */
const jolts = (ps: V[]): number[] => ps.slice(1, -1).map((p, i) => Math.hypot(ps[i].x - 2 * p.x + ps[i + 2].x, ps[i].y - 2 * p.y + ps[i + 2].y, ps[i].z - 2 * p.z + ps[i + 2].z) * FPS);
const low = (f: Figure, s: 'left' | 'right') => -Math.max(f[`${s}_heel`].y, f[`${s}_foot_index`].y);

describe('跑步（接力）', () => {
  const RELAYS = ['relay_downsweep', 'relay_upsweep'];

  it('踩著的腳跟著地面一起往後走，不會滑', { timeout: 60_000 }, () => {
    for (const id of RELAYS) for (const who of [0, 1]) {
      const d = demo(id), v = d.move.follow!, fs = d.frames.map((q) => q.figs[who]), run: number[] = [];
      const dir = Math.sign(fs[0].nose.x - fs[0].left_ear.x);
      for (let i = 1; i < fs.length; i++) for (const s of ['left', 'right'] as const) {
        const a = fs[i - 1], b = fs[i], n = `${s}_foot_index` as const;
        // 腳尖貼著地面的兩格之間，相對於髖部往後走多快
        if (-a[n].y < 0.003 && -b[n].y < 0.003) run.push(((a[n].x - hip(a).x) - (b[n].x - hip(b).x)) * dir * FPS);
      }
      expect(run.length, id).toBeGreaterThan(80);
      expect(run.reduce((a, x) => a + x, 0) / run.length / v, `${id} ${who}`).toBeCloseTo(1, 1);
      const off = run.filter((x) => Math.abs(x / v - 1) > 0.2).length / run.length;
      expect(off, `${id} 第 ${who + 1} 個人滑動的格數`).toBeLessThan(0.1);
    }
  });

  it('每一步都有兩腳離地的時候；髖部上下不超過 7 公分', () => {
    for (const id of RELAYS) for (const who of [0, 1]) {
      const fs = demo(id).frames.map((q) => q.figs[who]), air = fs.map((f) => Math.min(low(f, 'left'), low(f, 'right')) > 0.01), h = fs.map((f) => -hip(f).y);
      const flights = air.filter((x, i) => x && !air[i - 1]).length;
      // 3.3 秒 ÷ 每步 0.3 秒 = 11 步
      expect(flights, id).toBeGreaterThanOrEqual(10); expect(flights, id).toBeLessThanOrEqual(12);
      expect(Math.max(...h) - Math.min(...h), id).toBeLessThan(0.07);
      expect(Math.max(...h) - Math.min(...h), id).toBeGreaterThan(0.03);
    }
  });

  it('兩個人步伐一樣，手和腳相反：右腳在前面時，左手在前面', () => {
    for (const id of RELAYS) {
      const fs = demo(id).frames.filter((q) => q.t < 900), ahead = (f: Figure, a: V, b: V) => (a.x - b.x) * Math.sign(f.nose.x - f.left_ear.x);
      const same = fs.filter(({ figs: [f] }) => { const leg = ahead(f, f.right_ankle, f.left_ankle), arm = ahead(f, f.left_wrist, f.right_wrist); return Math.abs(leg) < 0.25 || leg * arm > 0; });
      expect(same.length / fs.length, id).toBeGreaterThan(0.95);
    }
  });
});

describe('動作順不順', () => {
  it('身體不會一格突然變速（起跳、落地、換腳踩的時候也一樣）', { timeout: 60_000 }, () => {
    const bad: string[] = [];
    for (const id of Object.keys(DEMO_MOVES)) for (const who of demo(id).frames[0].figs.keys()) {
      const d = demo(id), most = Math.max(...jolts(d.frames.map((q) => hip(q.figs[who]))));
      // 磨順之前，上籃、扣球的助跑會到 2.9–3.9
      if (most > 1.4) bad.push(`${id} ${most.toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  });

  it('膝蓋不會在腿打直的那一格彈一下', { timeout: 60_000 }, () => {
    const bad: string[] = [];
    for (const id of Object.keys(DEMO_MOVES)) for (const n of ['left_knee', 'right_knee'] as const) {
      const js = jolts(demo(id).frames.map((q) => q.figs[0][n])), most = Math.max(...js);
      if (most > 3.5) bad.push(`${id} ${n} ${Math.round((js.indexOf(most) + 1) * (1000 / FPS))} 毫秒 ${most.toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  });

  it('伏地挺身：手肘一直往腳那一側彎，撐起來時不會反折', () => {
    for (const { t, figs: [f] } of demo('pushup').frames) for (const s of ['left', 'right'] as const) {
      const a = f[`${s}_shoulder`], b = f[`${s}_wrist`], e = f[`${s}_elbow`], u = (e.y - a.y) / (b.y - a.y), back = Math.sign(f[`${s}_ankle`].x - a.x);
      expect((e.x - (a.x + (b.x - a.x) * u)) * back, `${Math.round(t)} 毫秒 ${s}`).toBeGreaterThan(-0.005);
    }
  });

  it('呼吸很小：站著的時候上身的角度變化不到 1 度，跑步時不加', () => {
    const lean = (id: string) => demo(id).frames.map((q) => poseAt(DEMO_MOVES[id], q.t).trunk![0]);
    const still = lean('twist_hips'), first = still[0];
    expect(Math.max(...still.map((x) => Math.abs(x - first)))).toBeLessThan(1);
    expect(Math.max(...still.map((x) => Math.abs(x - first)))).toBeGreaterThan(0.2);
    expect(new Set(lean('relay_downsweep').map((x) => x.toFixed(3))).size).toBe(1);
  });
});

describe('黃色弧線', () => {
  const swings = Object.entries(DEMO_MOVES).filter(([, m]) => m.trail).map(([id]) => id);

  it('只有要揮的動作才有；每一個都畫得出來', { timeout: 60_000 }, () => {
    expect(swings.sort()).toEqual(['bd_clear', 'bd_overhead', 'bs_pitch', 'tt_forehand', 'vb_serve_over', 'vb_serve_under', 'vb_spike_jump']);
    for (const id of swings) expect(demo(id).frames.some((f) => trails(demo(id), f).length > 0), id).toBe(true);
    for (const id of ['squat', 'plank', 'lunge', 'vertical_jump', 'twist_hips', 'relay_downsweep']) expect(demo(id).frames.flatMap((f) => trails(demo(id), f)), id).toEqual([]);
  });

  it('準備的時候、往後拉的時候不畫：只在擊球（出手）前後', { timeout: 60_000 }, () => {
    for (const id of swings) {
      const d = demo(id), noBall = { ...d, move: { ...d.move, ball: undefined } }, on = d.frames.filter((f) => trails(noBall, f).length > 0).map((f) => f.t);
      expect(on.length, id).toBeGreaterThan(5);
      expect(Math.min(...on), id).toBeGreaterThan(d.move.keyAt - 260);
      expect(Math.max(...on), id).toBeLessThan(d.move.keyAt + 500);
      // 是連續的一段，不會閃
      expect(Math.max(...on) - Math.min(...on), id).toBeCloseTo((on.length - 1) * (1000 / FPS), -1);
    }
  });
});

describe('球衣（標誌裡的人）', () => {
  const shapes = (icon: boolean) => bodyShapes([buildFigure({ view: 'side' })], undefined, { icon }).items.flatMap((q) => q.shapes.map((x) => x.cls));

  it('大圖有白色前片、黃色滾邊、袖子和襪子的條紋；小圖示只有一種顏色', () => {
    const big = shapes(false).join(' '), small = shapes(true).join(' ');
    for (const c of ['pf-trim', 'pf-stripe', 'pf-neck', 'pf-edge']) { expect(big, c).toContain(c); expect(small, c).not.toContain(c); }
  });
});

describe('肩髖分離', () => {
  const swings = Object.entries(DEMO_MOVES).filter(([, m]) => m.top?.go).map(([id]) => id);
  /** 沿著往前揮的那一段，骨盆、肩膀各在什麼時候轉最快 */
  const fastest = (id: string, a: 'left_hip' | 'left_shoulder', b: 'right_hip' | 'right_shoulder') => {
    const d = demo(id), go = d.move.top!.go!, yaw = (i: number) => { const f = d.frames[i].figs[0]; return Math.atan2(f[b].z - f[a].z, f[b].x - f[a].x); };
    let best = { v: 0, t: 0 };
    for (let i = 1; i < d.frames.length; i++) { const t = d.frames[i].t; if (t < go[0] || t > go[1]) continue; const v = Math.abs(Math.atan2(Math.sin(yaw(i) - yaw(i - 1)), Math.cos(yaw(i) - yaw(i - 1)))); if (v > best.v) best = { v, t }; }
    return best.t;
  };

  it('揮拍、投球、扣球、發球：髖部先轉，肩膀晚一點才跟上', () => {
    expect(swings.sort()).toEqual(['bd_clear', 'bd_overhead', 'bs_pitch', 'tt_forehand', 'vb_serve_over', 'vb_spike_jump']);
    for (const id of swings) { const hip = fastest(id, 'left_hip', 'right_hip'), sh = fastest(id, 'left_shoulder', 'right_shoulder'); expect(sh - hip, id).toBeGreaterThan(50); expect(sh, id).toBeLessThan(demo(id).move.keyAt); }
  });

  it('差最多的角度和查到的研究差不多；打到的時候已經轉回來', () => {
    // 研究的平均 ± 標準差寫在 docs/HOWTO-SOURCES.md。桌球、站著發飄球沒有查到度數，是畫的，這裡只防改壞
    for (const [id, deg] of [['bd_clear', 33], ['bd_overhead', 33], ['bs_pitch', 48], ['vb_spike_jump', 34], ['vb_serve_over', 27], ['tt_forehand', 25]] as const) {
      const d = demo(id), w = widest(d)!, hit = d.frames.reduce((a, f) => (Math.abs(f.t - d.move.keyAt) < Math.abs(a.t - d.move.keyAt) ? f : a));
      expect(Math.abs(w.deg - deg), id).toBeLessThan(5);
      expect(w.t, id).toBeLessThan(d.move.keyAt - 80);
      expect(Math.abs(twistOf(hit.figs[0])), id).toBeLessThan(13);
    }
  });

  it('轉體的時間線和關鍵姿勢接得起來，不會跳一下', () => {
    for (const [id, m] of Object.entries(DEMO_MOVES)) for (const q of m.twist ? [m.twist[0], m.twist[m.twist.length - 1]] : []) {
      const x = m.keys.map((k) => k.at), at = (n: 'hips' | 'chest') => pchip(x, m.keys.map((k) => k.pose[n] ?? 0), q[0]);
      expect(at('hips'), `${id} ${q[0]} 髖部`).toBeCloseTo(q[1], 1); expect(at('chest'), `${id} ${q[0]} 肩膀`).toBeCloseTo(q[2], 1);
    }
  });

  it('旁邊的字：先「髖部先轉」、再「肩膀跟上」，其他時間不寫', () => {
    for (const id of swings) {
      const d = demo(id), at = widest(d)!.t, said = d.frames.map((f) => turnWord(d, f.t, at)), order = said.filter((w, i) => w !== said[i - 1]);
      expect(order, id).toEqual(['', '髖部先轉', '肩膀跟上', '']);
    }
    expect(widest(demo('twist_hips'))).toBeNull(); expect(turnWord(demo('squat'), 500, undefined)).toBe('');
  });
});
