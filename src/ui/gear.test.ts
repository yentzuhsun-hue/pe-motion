// 器材：什麼球類拿什麼東西、球和拍子有沒有真的碰到。只驗證畫面合理，不證明動作標準。
import { describe, expect, it } from 'vitest';
import { DEMO_MOVES } from './demoMoves';
import { bodyShapes, buildFigure, gloveTips, inGlove, racketOf, type Figure } from './figure';
import { HOW_TO_POSES } from './howToPoses';
import { buildDemo, stageOf, tableOf, type DemoFrame, type StdDemo } from './stdDemo';

type V = { x: number; y: number; z: number };
const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const demos = new Map<string, StdDemo>();
const demo = (id: string) => { if (!demos.has(id)) { const m = DEMO_MOVES[id]; demos.set(id, buildDemo(m, m.cam ?? m.view, 60)); } return demos.get(id)!; };
const near = (d: StdDemo, t: number): DemoFrame => d.frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));

describe('器材', () => {
  it('看什麼球類拿什麼：棒球戴手套、羽球拿球拍、桌球拿桌球拍加球桌', () => {
    const gear = (id: string) => { const m = DEMO_MOVES[id]; return [m.marks?.glove ? '手套' : '', m.marks?.racket ? (m.marks.bat ? '桌球拍' : '羽球拍') : '', m.table ? '球桌' : ''].filter(Boolean); };
    expect(gear('bs_pitch')).toEqual(['手套']);
    for (const id of ['bd_ready', 'bd_clear', 'bd_overhead']) expect(gear(id), id).toEqual(['羽球拍']);
    for (const id of ['tt_ready', 'tt_forehand']) expect(gear(id), id).toEqual(['桌球拍', '球桌']);
    for (const id of Object.keys(DEMO_MOVES).filter((i) => !/^(bs|bd|tt)_/.test(i))) expect(gear(id), id).toEqual([]);
    for (const k of HOW_TO_POSES.bs_pitch) expect(k.marks?.glove, k.name).toBe('left');
  });

  it('棒球：手套一直在左手上、不會跑出畫面；球一開始在手套裡，之後在右手', () => {
    const d = demo('bs_pitch'), s = stageOf(d);
    for (const f of d.frames) {
      const g = f.figs[0];
      for (const p of gloveTips(g, 'left')) {
        expect(dist(p, g.left_wrist), `${Math.round(f.t)} 毫秒`).toBeLessThan(0.4);
        expect(p.x, `${Math.round(f.t)} 毫秒`).toBeGreaterThan(s.x0); expect(p.x).toBeLessThan(s.x0 + s.w);
      }
    }
    expect(dist(d.frames[0].ball!, inGlove(d.frames[0].figs[0], 'left'))).toBeLessThan(0.08);
    const cocked = near(d, 1700); expect(dist(cocked.ball!, cocked.figs[0].right_wrist)).toBeLessThan(0.22);
  });

  it.each(['bd_clear', 'bd_overhead'])('%s：羽球掉下來剛好在擊球那一刻碰到拍面，球頭朝飛的方向', (id) => {
    const d = demo(id), hit = near(d, 1840);
    expect(dist(hit.ball!, racketOf(hit.figs[0], 'right_wrist').c)).toBeLessThan(0.12);
    const flying = d.frames.filter((f) => f.ball && f.aim);
    expect(flying.length).toBeGreaterThan(10);
    for (const [i, f] of flying.entries()) {
      const n = flying[i + 1]; if (!n || (f.t <= 1840 && n.t > 1840) || dist(n.ball!, f.ball!) < 0.01) continue;
      const v = { x: n.ball!.x - f.ball!.x, y: n.ball!.y - f.ball!.y, z: n.ball!.z - f.ball!.z }, L = Math.hypot(v.x, v.y, v.z);
      expect((v.x * f.aim!.x + v.y * f.aim!.y + v.z * f.aim!.z) / L / Math.hypot(f.aim!.x, f.aim!.y, f.aim!.z), `${Math.round(f.t)} 毫秒`).toBeGreaterThan(0.8);
    }
    // 打之前往下掉，打完往前飛
    expect(near(d, 1700).ball!.y).toBeLessThan(hit.ball!.y); expect(near(d, 1960).ball!.x).toBeGreaterThan(hit.ball!.x + 0.3);
  });

  it('桌球：在桌面的高度彈一下，再碰到拍子', () => {
    const d = demo('tt_forehand'), b = near(d, 900).ball!, hit = near(d, 1100);
    expect(-b.y).toBeGreaterThan(0.76); expect(-b.y).toBeLessThan(0.86);
    for (const f of d.frames) if (f.ball) expect(-f.ball.y, `${Math.round(f.t)} 毫秒`).toBeGreaterThan(0.75);
    expect(dist(hit.ball!, racketOf(hit.figs[0], 'right_wrist', true).c)).toBeLessThan(0.12);
    expect(tableOf(d)!.y).toBeCloseTo(-0.76, 1);
  });

  it('桌球拍：手心那一面紅色、手背那一面黑色', () => {
    const face = (g: Figure) => bodyShapes([g], new Set(), { racket: 'right_wrist', bat: true }).items.flatMap((i) => i.shapes).flatMap((s) => (/pf-bat-(fore|back)/.exec(s.cls) ?? []).slice(1));
    // 右手往前伸：手心朝鏡頭 / 手背朝鏡頭
    expect(face(buildFigure({ view: 'front', rArm: [[60, 0], [90, 0], [90, 0], [90, 0], 1] }))).not.toEqual([]);
    const seen = new Set([...demo('tt_forehand').frames].flatMap((f) => face(f.figs[0])));
    expect([...seen].sort()).toEqual(['back', 'fore']);
  });
});

describe('脊椎和脖子', () => {
  it('不寫就是直的；往後仰、往前彎是相反的兩邊，髖和肩的位置不變', () => {
    const flat = buildFigure({ view: 'side' }), arch = buildFigure({ view: 'side', spine: -20 }), curl = buildFigure({ view: 'side', spine: 20 });
    expect(Math.hypot(flat.spine.x, flat.spine.y, flat.spine.z)).toBeCloseTo(0, 6);
    expect(arch.spine.x).toBeGreaterThan(0.01); expect(curl.spine.x).toBeLessThan(-0.01);
    for (const g of [arch, curl]) for (const n of ['left_hip', 'right_hip', 'left_shoulder', 'right_shoulder'] as const) expect(dist(g[n], flat[n])).toBeLessThan(1e-9);
  });
  it('上身前傾還看前面時，脖子跟著抬起來，不會和背成一直線', () => {
    const g = buildFigure({ view: 'side', trunk: [50, 0] }), sh = { x: (g.left_shoulder.x + g.right_shoulder.x) / 2, y: (g.left_shoulder.y + g.right_shoulder.y) / 2 };
    const lean = (Math.atan2(g.head.x - sh.x, sh.y - g.head.y) * 180) / Math.PI;
    expect(lean).toBeGreaterThan(5); expect(lean).toBeLessThan(40);
  });
  it('拉弓往後仰、打完往前彎：扣球、發球、投球都有', () => {
    for (const id of ['vb_spike_jump', 'vb_serve_over', 'bs_pitch']) {
      const xs = DEMO_MOVES[id].keys.map((k) => k.pose.spine ?? 0);
      expect(Math.min(...xs), id).toBeLessThanOrEqual(-15); expect(Math.max(...xs), id).toBeGreaterThanOrEqual(10);
      expect(xs.indexOf(Math.min(...xs)), id).toBeLessThan(xs.indexOf(Math.max(...xs)));
    }
  });
});
