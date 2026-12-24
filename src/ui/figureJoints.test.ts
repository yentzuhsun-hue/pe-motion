// 火柴人的關節要像真人：腳踝不會折過頭、手腳不會浮起來或滑走、該轉的髖和肩有轉。
// 這裡只檢查「畫得合不合理」，不證明示範是專家認證的標準動作。
import { describe, expect, it } from 'vitest';
import { DEMO_MOVES } from './demoMoves';
import { ANKLE, bodyShapes, buildFigure, handFrame, inPalm, type Figure } from './figure';
import { HOW_TO_POSES } from './howToPoses';
import { buildDemo } from './stdDemo';

type V = { x: number; y: number; z: number };
const SIDES = ['left', 'right'] as const;
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const angle = (a: V, b: V) => (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z))))) * 180) / Math.PI;
/** 腳踝：0 = 腳掌和小腿垂直，正 = 腳尖往小腿正面勾，負 = 腳尖往下壓 */
const ankle = (f: Figure, s: 'left' | 'right') => angle(sub(f[`${s}_ankle`], f[`${s}_knee`]), sub(f[`${s}_foot_index`], f[`${s}_heel`])) - 90;
/** 側面看、面向畫面右邊時，兩髖（兩肩）往右轉幾度：0 = 正對前方 */
const turn = (f: Figure, part: 'hip' | 'shoulder') => { const d = sub(f[`right_${part}`], f[`left_${part}`]); return (Math.atan2(-d.x, -d.z) * 180) / Math.PI; };
const demo = (id: string) => buildDemo(DEMO_MOVES[id], 'side');
const at = (d: ReturnType<typeof demo>, t: number) => d.frames[Math.min(d.frames.length - 1, Math.round((t * d.frames.length) / d.ms))].figs[0];

describe('火柴人的關節像真人', () => {
  it('腳踝：每張圖、示範的每一格都在真人做得到的範圍（多留 5 度給固定腳的計算）', () => {
    const bad: string[] = [];
    const chk = (f: Figure, name: string) => { for (const s of SIDES) { const a = ankle(f, s); if (a > ANKLE.up + 5 || a < ANKLE.down - 5) bad.push(`${name} ${s} ${Math.round(a)}`); } };
    for (const [id, ks] of Object.entries(HOW_TO_POSES)) for (const k of ks) for (const p of [k.pose].flat()) chk(buildFigure(p), `${id} ${k.name}`);
    for (const id of Object.keys(DEMO_MOVES)) for (const q of demo(id).frames) for (const f of q.figs) chk(f, `${id} ${Math.round(q.t)}`);
    expect(bad).toEqual([]);
  });

  // 大腿投影到小腿的正面 = 膝蓋彎的方向。負的 = 往後折（真人做不到）
  const kneeBend = (f: Figure, s: 'left' | 'right') => {
    const T = sub(f[`${s}_knee`], f[`${s}_hip`]), S = sub(f[`${s}_ankle`], f[`${s}_knee`]), toe = sub(f[`${s}_foot_index`], f[`${s}_heel`]);
    const dot = (p: V, q: V) => p.x * q.x + p.y * q.y + p.z * q.z, k = dot(toe, S) / dot(S, S), front = { x: toe.x - S.x * k, y: toe.y - S.y * k, z: toe.z - S.z * k };
    return (Math.atan2(dot(T, front) / Math.hypot(front.x, front.y, front.z), dot(T, S) / Math.hypot(S.x, S.y, S.z)) * 180) / Math.PI;
  };
  it('膝蓋：每張圖、示範的每一格都不會往後折', () => {
    const bad: string[] = [];
    const chk = (f: Figure, name: string) => { for (const s of SIDES) { const a = kneeBend(f, s); if (a < -3) bad.push(`${name} ${s} ${Math.round(a)}`); } };
    for (const [id, ks] of Object.entries(HOW_TO_POSES)) for (const k of ks) for (const p of [k.pose].flat()) chk(buildFigure(p), `${id} ${k.name}`);
    for (const id of Object.keys(DEMO_MOVES)) for (const q of demo(id).frames) for (const f of q.figs) chk(f, `${id} ${Math.round(q.t)}`);
    expect(bad).toEqual([]);
  });

  it('過肩投球的抬腿：膝蓋往胸前抬，不是往目標那邊張開；腳留在膝蓋下面；兩手合在胸前', () => {
    const d = demo('bs_pitch'), k = DEMO_MOVES.bs_pitch.keys.filter((q) => q.name === '抬腿')[0].at;
    for (const f of [at(d, k), buildFigure({ ...[HOW_TO_POSES.bs_pitch.find((q) => q.name === '抬腿')!.pose].flat()[0], view: 'side' })]) {
      // 側面看、面向右邊：x = 身體前方，z 小 = 身體右邊。目標在身體左邊（z 大的那一側）
      const thigh = sub(f.left_knee, f.left_hip);
      expect(thigh.x, '膝蓋在身體前面').toBeGreaterThan(0.3);
      expect(thigh.z, '沒有往目標張開').toBeLessThan(0.05);
      expect(f.left_knee.y, '膝蓋抬到腰的高度').toBeLessThanOrEqual(f.left_hip.y);
      expect(Math.hypot(f.left_ankle.x - f.left_knee.x, f.left_ankle.z - f.left_knee.z), '腳在膝蓋下面').toBeLessThan(0.12);
      expect(Math.hypot(f.left_index.x - f.right_index.x, f.left_index.y - f.right_index.y, f.left_index.z - f.right_index.z), '兩手合在一起').toBeLessThan(0.12);
    }
  });

  it('投籃：舉球時輔助手貼著球的側面，球在額頭前上方', () => {
    const f = at(demo('basketball_shot'), DEMO_MOVES.basketball_shot.keys.find((q) => q.name === '屈膝舉球')!.at), ball = inPalm(f, 'right', 0.11), h = handFrame(f, 'left');
    const palm = { x: (f.left_wrist.x + f.left_index.x) / 2, y: (f.left_wrist.y + f.left_index.y) / 2, z: (f.left_wrist.z + f.left_index.z) / 2 }, to = sub(ball, palm);
    expect(Math.hypot(to.x, to.y, to.z)).toBeLessThan(0.17);
    // 掌心朝著球
    expect(angle(h.n, to)).toBeLessThan(60);
    expect(ball.x).toBeGreaterThan(f.nose.x - 0.06);
    expect(ball.y + 0.11).toBeLessThan(f.nose.y);
  });

  it('扣球：側身起跳，擊球時轉正，落地面向球網', () => {
    const d = demo('vb_spike_jump'), m = DEMO_MOVES.vb_spike_jump, key = (re: RegExp) => m.keys.find((k) => re.test(k.name ?? ''))!.at;
    const off = at(d, key(/側身起跳/)), hit = at(d, m.keyAt), land = d.frames[d.frames.length - 1].figs[0];
    for (const p of ['hip', 'shoulder'] as const) {
      expect(turn(off, p), `起跳 ${p}`).toBeGreaterThan(30);
      expect(Math.abs(turn(hit, p)), `擊球 ${p}`).toBeLessThan(15);
      expect(Math.abs(turn(land, p)), `落地 ${p}`).toBeLessThan(15);
    }
  });

  it('助跑起跳：最後一步併上來時身體側開', () => {
    for (const id of ['vb_approach_side', 'vb_approach_front']) expect(Math.max(...demo(id).frames.map((q) => turn(q.figs[0], 'hip'))), id).toBeGreaterThan(30);
  });

  it('投球：骨盆比胸口先轉過去', () => {
    const fs = demo('bs_pitch').frames, k = DEMO_MOVES.bs_pitch.keyAt, first = (p: 'hip' | 'shoulder') => { const xs = fs.filter((q) => q.t <= k), top = xs.reduce((a, b) => (turn(b.figs[0], p) > turn(a.figs[0], p) ? b : a)); return xs.find((q) => q.t > top.t && turn(q.figs[0], p) < turn(top.figs[0], p) / 2)?.t ?? Infinity; };
    expect(first('hip')).toBeLessThan(first('shoulder'));
  });

  it('轉骨盆：骨盆轉、肩膀不動', () => {
    const fs = demo('twist_hips').frames, range = (p: 'hip' | 'shoulder') => { const v = fs.map((q) => turn(q.figs[0], p)); return Math.max(...v) - Math.min(...v); };
    expect(range('hip')).toBeGreaterThan(50);
    expect(range('shoulder')).toBeLessThan(10);
  });

  it('上籃：出手時掌心朝上，球在手的上面', () => {
    const m = DEMO_MOVES.bb_layup, d = demo('bb_layup');
    // 掌心的方向：y 往下是正，所以朝上是負的
    for (const t of [1330, 1400, 1480, m.keyAt]) expect(handFrame(at(d, t), 'right').n.y, `${t} 毫秒`).toBeLessThan(-0.85);
    expect(handFrame(buildFigure([HOW_TO_POSES.bb_layup.find((k) => k.name === '出手')!.pose].flat()[0]), 'right').n.y).toBeLessThan(-0.85);
  });

  it('起跑：從「各就位」到「預備」，手和兩腳尖固定在地上，手臂保持打直', () => {
    const fs = demo('track_crouch_start').frames.filter((q) => q.t <= 3000).map((q) => q.figs[0]), a = fs[0];
    for (const n of ['left_wrist', 'right_wrist', 'left_foot_index', 'right_foot_index'] as const) {
      expect(Math.max(...fs.map((f) => Math.hypot(f[n].x - a[n].x, f[n].y - a[n].y, f[n].z - a[n].z))), n).toBeLessThan(0.02);
      expect(Math.max(...fs.map((f) => -f[n].y)), n).toBeLessThan(0.06);
    }
    for (const f of fs) for (const s of SIDES) expect(angle(sub(f[`${s}_shoulder`], f[`${s}_elbow`]), sub(f[`${s}_wrist`], f[`${s}_elbow`]))).toBeGreaterThan(155);
  });

  it('看得出臉朝哪邊：正面看得到臉（頭髮不到一半），背面整個都是頭髮，側面在中間', () => {
    const area = (d: string) => { const p = d.slice(1, -1).split('L').map((q) => q.trim().split(' ').map(Number)); return Math.abs(p.reduce((t, a, i) => { const b = p[(i + 1) % p.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2; };
    const hair = (yaw: number) => { const s = bodyShapes([buildFigure({ view: 'side', yaw })]).items.flatMap((i) => i.shapes).find((q) => q.cls === 'pf-hair')!; return area((s as { d: string }).d) / (Math.PI * 0.106 ** 2); };
    const [side, front, away, back] = [0, 90, 180, 270].map(hair);
    // 正面、背面各是 90 度、270 度其中一個
    const [face, nape] = front < back ? [front, back] : [back, front];
    expect(face).toBeGreaterThan(0.08); expect(face).toBeLessThan(0.45);
    expect(nape).toBeGreaterThan(0.75);
    for (const v of [side, away]) { expect(v).toBeGreaterThan(face); expect(v).toBeLessThan(nape); }
  });

  it('衣服分色：上衣、短褲、鞋子各有一塊；要看的部位整段塗色，不被衣服蓋住；小圖示不畫衣服和頭髮', () => {
    const f = buildFigure({ view: 'side' }), cls = (hi: string[] = [], icon = false) => bodyShapes([f], new Set(hi) as never, { icon }).items.flatMap((i) => i.shapes.map((s) => s.cls));
    for (const c of ['pf-shirt', 'pf-shorts', 'pf-shoe', 'pf-hair']) expect(cls().filter((x) => x.startsWith(c)).length, c).toBeGreaterThan(0);
    const count = (list: string[], c: string) => list.filter((x) => x.startsWith(c)).length;
    expect(count(cls(['rUpper']), 'pf-shirt')).toBe(count(cls(), 'pf-shirt') - 1);
    expect(count(cls(['rThigh']), 'pf-shorts')).toBe(count(cls(), 'pf-shorts') - 1);
    expect(count(cls([], true), 'pf-hair')).toBe(0);
  });
});
