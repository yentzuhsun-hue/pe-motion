// 標準示範：每個動作的動畫都用系統自己的量法和規則跑一次，要「已達成」、沒有一項沒做到，才算能放。
// 這只證明「示範符合系統的要求」，不證明它是專家認證的標準動作，也不能代替真人測試。
import { describe, expect, it } from 'vitest';
import { normalizeAction, type ActionDef } from '../rules/schema';
import { LANDMARK_NAMES } from '../pose/landmarks';
import { compareBlockers, facingSign } from './compareTools';
import type { Clip } from './clips';
import { DEMO_MOVES } from './demoMoves';
import { handFrame, LEN, racketOf, seamPath, turnArrow, type Figure } from './figure';
import { footTags, mix, tagSizeAt, tagSpot } from './figurePaint';
import { pchip } from './pchip';
import { buildDemo, nameAt, stageOf, type StdDemo, netOf, sceneOf, type DemoFrame } from './stdDemo';
import { stdClip } from './stdClip';
import { runDemo } from './stdDemoRun';

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const ACTIONS = Object.values(ALL).map(normalizeAction);
const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];
const demos = new Map<string, StdDemo>();
const demoOf = (id: string) => { if (!demos.has(id)) { const m = DEMO_MOVES[id]; demos.set(id, buildDemo(m, m.cam ?? m.view)); } return demos.get(id)!; };
type V = { x: number; y: number; z: number };
const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('標準示範', () => {
  it('內建動作每一個都有', () => expect(ACTIONS.filter((a) => !DEMO_MOVES[a.id]).map((a) => a.id)).toEqual([]));

  it.each(ACTIONS.map((a) => [a.name, a] as const))('%s：系統辨識得出來，已達成、評 A、沒有一項沒做到', (_n, a) => {
    const r = runDemo(demoOf(a.id), a), reps = r.events.flatMap((e) => (e.type === 'rep' ? [e] : []));
    expect(reps.length).toBeGreaterThan(0);
    expect(r.rep, '要有一下是「已達成」').not.toBeNull();
    expect(reps.map((e) => [e.verdict, e.grade, e.failed])).toEqual(reps.map(() => ['achieved', 'A', []]));
    expect(r.events.filter((e) => e.type === 'rejected' || e.type === 'violation')).toEqual([]);
  });

  it('深蹲、弓箭步示範標的膝角就是畫的角度，不用給真人影像的換算；用系統的量法跑時，每一項都有評到', () => {
    const of = (id: string) => ACTIONS.find((x) => x.id === id)!, vals = (id: string) => stdClip(of(id))!.frames.map((f) => f.values!);
    const sq = vals('squat'), lu = vals('lunge');
    expect(Math.min(...sq.map((x) => x.knee_h!))).toBeCloseTo(90, 0);
    for (const x of sq) { expect(x.knee_h).toBe(x.knee_3d); expect(x.knee).toBe(x.knee_3d); }
    for (const x of lu) expect(x.knee_front).toBe(Math.min(x.knee_l3!, x.knee_r3!));
    for (const id of ['squat', 'lunge']) expect(runDemo(demoOf(id), of(id)).rep!.e.skipped, id).toEqual([]);
  });

  it.each(Object.keys(DEMO_MOVES))('%s：骨頭長度不變、不會瞬間跳動、腳不會陷進地面', (id) => {
    const d = demoOf(id);
    for (const who of d.frames[0].figs.keys()) {
      const bad: string[] = [];
      let last: Figure | null = null;
      for (const f of d.frames) {
        const g = f.figs[who], at = `${Math.round(f.t)} 毫秒`;
        for (const s of ['left', 'right'] as const) {
          for (const [a, b, l] of [['hip', 'knee', LEN.thigh], ['knee', 'ankle', LEN.shank], ['shoulder', 'elbow', LEN.upper], ['elbow', 'wrist', LEN.fore]] as const) {
            if (Math.abs(dist(g[`${s}_${a}`], g[`${s}_${b}`]) - l) > 0.005) bad.push(`${at} ${s}_${a} 到 ${b} 長度變了`);
          }
        }
        for (const n of LANDMARK_NAMES) {
          if (g[n].y > 0.03) bad.push(`${at} ${n} 陷進地面`); // y 朝下，地面 = 0
          // 一格（1/30 秒）最多移動 0.75 公尺：揮拍、投球的手最快大約每秒 20 公尺
          if (last && dist(g[n], last[n]) > 0.75) bad.push(`${at} ${n} 跳動 ${dist(g[n], last[n]).toFixed(2)} 公尺`);
        }
        last = g;
      }
      expect(bad).toEqual([]);
    }
  });

  it('站在原地的動作：腳尖固定在地上不滑動', () => {
    for (const id of ['squat', 'pushup', 'basketball_defense', 'tt_forehand', 'twist_hips', 'volleyball_bump']) {
      const fs = demoOf(id).frames.map((f) => f.figs[0]);
      for (const n of ['left_foot_index', 'right_foot_index'] as const) {
        const xs = fs.map((g) => g[n].x), zs = fs.map((g) => g[n].z);
        expect(Math.max(...xs) - Math.min(...xs), id).toBeLessThan(0.03);
        expect(Math.max(...zs) - Math.min(...zs), id).toBeLessThan(0.03);
      }
    }
    const hands = demoOf('pushup').frames.map((f) => f.figs[0].right_wrist);
    expect(Math.max(...hands.map((h) => dist(h, hands[0])))).toBeLessThan(0.03);
  });

  it('接力：交棒那一刻兩隻手在同一根棒子上（差 20 公分以內）', () => {
    for (const id of ['relay_downsweep', 'relay_upsweep']) {
      const d = demoOf(id), f = d.frames[Math.round((d.move.keyAt / 1000) * 30)];
      expect(dist(f.figs[0].right_wrist, f.figs[1].left_wrist)).toBeLessThan(0.2);
    }
  });

  it.each(['side', 'front', 'oblique'] as const)('整段動作都在畫面裡（從 %s 看）', { timeout: 60_000 }, (v) => {
    for (const [id, m] of Object.entries(DEMO_MOVES)) {
      const d = buildDemo(m, v), s = stageOf(d);
      const out = d.frames.flatMap((f) => f.figs.flatMap((g) => LANDMARK_NAMES.filter((n) => !(g[n].x > s.x0 && g[n].x < s.x0 + s.w && g[n].y > s.y0 && g[n].y < s.y0 + s.h))));
      expect(out, `${id} ${v}`).toEqual([]);
    }
  });

  it('每個動作都有開頭的名稱；用字給高中生看', () => {
    for (const [id, m] of Object.entries(DEMO_MOVES)) {
      expect(nameAt(m, 0), id).not.toBe('');
      const all = m.keys.map((k) => k.name ?? '').join('');
      for (const w of BANNED) expect(all, id).not.toContain(w);
      // 慣用左手時示範會左右翻轉，名稱不能寫死左右
      expect(all, id).not.toMatch(/[左右]/);
      const at = m.keys.map((k) => k.at);
      expect([...at].sort((x, y) => x - y), id).toEqual(at);
      expect(m.keyAt).toBeLessThanOrEqual(at[at.length - 1]);
    }
  });
});

describe('手腕和手臂的轉動', () => {
  const dotOf = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;
  const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
  const unit = (a: V): V => { const n = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / n, y: a.y / n, z: a.z / n }; };
  /** a 繞著 axis 轉到 b 轉了幾度（右手定則，正的是往 axis 方向看順時針） */
  const roll = (axis: V, a: V, b: V) => {
    const flat = (v: V) => { const k = dotOf(v, axis); return unit({ x: v.x - axis.x * k, y: v.y - axis.y * k, z: v.z - axis.z * k }); };
    const p = flat(a), q = flat(b);
    return (Math.atan2(dotOf(cross(p, q), axis), dotOf(p, q)) * 180) / Math.PI;
  };
  const MOVES = Object.entries(DEMO_MOVES);

  it('掌心不會瞬間翻面：每一格手掌的方向最多轉 95 度，手掌的三個方向一直互相垂直', () => {
    const bad: string[] = [];
    for (const [id] of MOVES) for (const s of ['left', 'right'] as const) for (const who of demoOf(id).frames[0].figs.keys()) {
      let last: ReturnType<typeof handFrame> | null = null;
      for (const f of demoOf(id).frames) {
        const q = handFrame(f.figs[who], s);
        if (Math.abs(dotOf(q.h, q.t)) + Math.abs(dotOf(q.h, q.n)) + Math.abs(dotOf(q.t, q.n)) > 0.01) bad.push(`${id} ${s} ${f.t} 不垂直`);
        for (const k of ['h', 'n'] as const) if (last && dotOf(last[k], q[k]) < Math.cos((95 * Math.PI) / 180)) bad.push(`${id} ${s} ${Math.round(f.t)} 毫秒 ${k} 一格轉太多`);
        last = q;
      }
    }
    expect(bad).toEqual([]);
  });

  it('寫「外旋」「內旋」的那段時間，標的那一段（上臂或前臂）真的往那邊轉 40 度以上', () => {
    let n = 0;
    for (const [id, m] of MOVES) for (const { from, to, turn } of m.turns ?? []) {
      const s = turn[0][0] === 'l' ? 'left' : 'right', upper = turn[0].endsWith('Upper'), fs = buildDemo(m, m.view, 120).frames.filter((f) => f.t >= from && f.t <= to).map((f) => f.figs[0]);
      let sum = 0;
      const seg = (g: Figure) => {
        // 換成胸口的座標：身體轉動不算手臂的內旋、外旋
        const r = unit(sub(g.right_shoulder, g.left_shoulder)), up = unit(sub({ x: 0, y: g.left_shoulder.y + g.right_shoulder.y, z: 0 }, { x: 0, y: g.left_shoulder.y + g.right_shoulder.y + 1, z: 0 }));
        const u = unit(sub(up, { x: r.x * dotOf(up, r), y: r.y * dotOf(up, r), z: r.z * dotOf(up, r) })), f = cross(u, r), inChest = (v: V): V => ({ x: dotOf(v, r), y: -dotOf(v, u), z: dotOf(v, f) });
        return { up: unit(inChest(sub(g[`${s}_elbow`], g[`${s}_shoulder`]))), fo: unit(inChest(sub(g[`${s}_wrist`], g[`${s}_elbow`]))), n: inChest(handFrame(g, s).n) };
      };
      // v0 先跟著軸 a0 → a1 揮過來（不扭轉），和 v1 還差幾度，就是繞著這個軸轉了幾度
      const twist = (a0: V, a1: V, v0: V, v1: V) => { const w = cross(a0, a1), c = dotOf(a0, a1), wx = cross(w, v0), wwx = cross(w, wx), k = 1 / (1 + c); return roll(a1, { x: v0.x + wx.x + wwx.x * k, y: v0.y + wx.y + wwx.y * k, z: v0.z + wx.z + wwx.z * k }, v1); };
      for (let i = 1; i < fs.length; i++) {
        const a = seg(fs[i - 1]), b = seg(fs[i]), bent = Math.min(dotOf(a.up, a.fo), dotOf(b.up, b.fo)) < Math.cos((20 * Math.PI) / 180);
        // 手肘彎著：上臂的轉動看前臂繞著上臂轉多少；前臂的轉動看掌心和手肘彎的那個平面差多少。手肘打直時兩個分不開，一起算
        if (!bent) sum += twist(a.fo, b.fo, a.n, b.n);
        else if (upper) sum += twist(a.up, b.up, a.fo, b.fo);
        else { const d = roll(b.fo, b.up, b.n) - roll(a.fo, a.up, a.n); sum += ((d + 540) % 360) - 180; }
      }
      // 外旋：右手是繞著「往手的方向」正轉
      const want = (turn[1] === 'out' ? 1 : -1) * (s === 'right' ? 1 : -1);
      if (process.env.DEMO_REPORT) console.log(id, turn.join(' '), Math.round(sum * want));
      expect(sum * want, `${id} ${turn.join(' ')}`).toBeGreaterThan(40);
      n++;
    }
    expect(n).toBeGreaterThanOrEqual(12);
  });

  it('箭頭往近的那一側該動的方向指', () => {
    // 右手往前伸、從右側看（畫面右 = 前）：內旋時近的那一側往上，外旋往下
    const g = demoOf('volleyball_bump').frames[0].figs[0], f = { ...g, right_elbow: { x: 0, y: -1, z: 0 }, right_wrist: { x: 0.25, y: -1, z: 0 } } as Figure;
    const dir = (way: 'in' | 'out') => { const p = turnArrow(f, ['rFore', way]).line.slice(1).split('L').map((q) => Number(q.split(' ')[1])); return Math.sign(p[9] - p[7]); };
    expect(dir('in')).toBe(-1);
    expect(dir('out')).toBe(1);
  });

  it('扣球：球離開舉球員的手之後，人才開始往前走', () => {
    const d = demoOf('vb_spike_jump'), hip = (f: DemoFrame) => (f.figs[0].left_hip.x + f.figs[0].right_hip.x) / 2;
    const out = d.frames.find((f) => { const m = f.mate!; return f.t > 300 && f.ball && Math.min(dist(f.ball, m.left_index), dist(f.ball, m.right_index)) > 0.45; })!;
    const go = d.frames.find((f) => Math.abs(hip(f) - hip(d.frames[0])) > 0.05)!;
    expect(d.frames[0].ball, '一開始就看得到球').not.toBeNull();
    expect(out.t).toBeLessThan(go.t);
    expect(d.move.keys.find((k) => k.name === '開始助跑')!.at).toBeGreaterThan(d.move.keys.find((k) => k.name === '球舉出來了')!.at);
    // 球打到的那一刻，球在手上
    const hit = d.frames.reduce((a, b) => (Math.abs(b.t - d.move.keyAt) < Math.abs(a.t - d.move.keyAt) ? b : a));
    expect(dist(hit.ball!, hit.figs[0].right_index)).toBeLessThan(0.25);
  });

  it('扣球：舉球員在右手扣球手的右邊、同一側的球網前；球過得了網，人不碰網', () => {
    const d = demoOf('vb_spike_jump'), key = d.frames.find((f) => f.t >= d.move.keyAt)!, net = netOf(d)!, hips = (f: Figure) => ({ x: (f.left_hip.x + f.right_hip.x) / 2, z: (f.left_hip.z + f.right_hip.z) / 2 });
    // 側面：往右跑，鏡頭在扣球手的右邊（z 小 = 靠近鏡頭）
    expect(hips(key.mate!).z).toBeLessThan(hips(key.figs[0]).z - 2);
    expect(hips(key.mate!).x).toBeLessThan(net.foot.x - 0.3);
    // 畫在靠近鏡頭這一側：腳比較低、人比較大
    const s = sceneOf(d, key).mate!;
    expect(s.left_heel.y).toBeGreaterThan(0.1);
    expect(s.left_heel.y - s.head.y).toBeGreaterThan(key.mate!.left_heel.y - key.mate!.head.y);
    for (const f of d.frames) for (const n of LANDMARK_NAMES) expect(f.figs[0][n].x, `${Math.round(f.t)} 毫秒 ${n} 碰到網`).toBeLessThan(net.foot.x);
    const after = d.frames.filter((f) => f.t > d.move.keyAt && f.ball), over = after.find((f) => f.ball!.x > net.foot.x - 0.15)!;
    expect(-over.ball!.y - 0.11, '球的下緣要高過網').toBeGreaterThan(d.move.net!.top);
  });

  it('扣球助跑：步伐由慢到快、第二步最大，踩著的腳不滑動', () => {
    for (const id of ['vb_spike_jump', 'vb_approach_side', 'vb_approach_front']) {
      const d = demoOf(id), [a, b, c] = d.move.plant!, near = (t: number) => d.frames.reduce((p, q) => (Math.abs(q.t - t) < Math.abs(p.t - t) ? q : p));
      const off = d.move.jump![1].from, go = d.move.keys.find((k) => k.name === '開始助跑')!.at, close = d.move.keys.find((k) => k.name === '最後一步：馬上併上')!.at;
      const steps = [a.to - go, b.to - b.from, close - c.from];
      expect(steps[1], id).toBeLessThan(steps[0] * 0.8);
      expect(steps[2], id).toBeLessThan(steps[1] * 0.6);
      expect(off - c.from, `${id} 倒數第二步踩地到離地：研究平均 380 毫秒`).toBeCloseTo(380, 0);
      const ahead = (f: Figure, s: 'left' | 'right') => { const y = (d.yaw * Math.PI) / 180, p = f[`${s}_foot_index`]; return p.x * Math.cos(y) + p.z * Math.sin(y); };
      const first = ahead(near(b.from).figs[0], 'left') - ahead(near(go).figs[0], 'right'), second = ahead(near(c.from).figs[0], 'right') - ahead(near(b.from).figs[0], 'left');
      expect(second, id).toBeGreaterThan(first * 1.5);
      for (const q of [a, b, c]) {
        const hop = d.move.jump![0], fs = d.frames.filter((f) => f.t >= q.from + 20 && f.t <= Math.min(q.to, q === b ? hop.from : off) - 20).map((f) => ahead(f.figs[0], q.foot));
        expect(Math.max(...fs) - Math.min(...fs), `${id} ${q.foot} 滑動`).toBeLessThan(0.03);
      }
    }
  });

  it('高手發球：擊球手先拉好才拋；手在肩膀的高度離手；球不拋高，一直在擊球手和頭的前面；左腳踏一步，在頭的前上方打到', () => {
    const m = DEMO_MOVES.vb_serve_over, d = buildDemo(m, 'side', 120), at = (t: number) => d.frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    // 離手 = 球開始離開左手的那一格
    const gap = (f: DemoFrame) => (f.ball ? dist(f.ball, f.figs[0].left_index) : 0), rel = d.frames.find((f) => gap(f) > gap(d.frames[0]) + 0.04)!, g = rel.figs[0], hit = at(m.keyAt), h = hit.figs[0];
    expect(Math.abs(g.left_shoulder.y - g.left_wrist.y), '離手時，手和肩膀差不多高').toBeLessThan(0.2);
    expect(dist(g.left_shoulder, g.left_wrist), '拋球的手臂是直的').toBeGreaterThan((LEN.upper + LEN.fore) * 0.97);
    expect(g.right_elbow.y, '擊球手的手肘已經在肩膀的高度').toBeLessThan(g.right_shoulder.y + 0.03);
    expect(g.right_wrist.y, '擊球手已經舉在頭的旁邊').toBeLessThan(g.nose.y);
    const air = d.frames.filter((f) => f.t >= rel.t && f.t <= m.keyAt), peak = Math.min(...air.map((f) => f.ball!.y));
    for (const f of air) { expect(f.ball!.x - f.figs[0].head.x, `${Math.round(f.t)} 毫秒：球在頭的前面`).toBeGreaterThan(0.2); expect(f.ball!.x - f.figs[0].right_shoulder.x).toBeGreaterThan(0.2); }
    // 球往上，不是往前丟；最高只比打到的地方高一顆球左右
    expect(Math.abs(hit.ball!.x - rel.ball!.x)).toBeLessThan(0.12);
    expect(hit.ball!.y - peak).toBeGreaterThan(0.05); expect(hit.ball!.y - peak).toBeLessThan(0.3);
    expect(hit.ball!.y, '在頭的上面打到').toBeLessThan(h.head.y - 0.3);
    expect(h.left_foot_index.x - g.left_foot_index.x, '左腳往前踏').toBeGreaterThan(0.2);
    expect(Math.abs(h.right_foot_index.x - g.right_foot_index.x), '右腳尖沒有滑').toBeLessThan(0.05);
  });

  it('壓腕看得出來：投籃、扣球出手後，手腕往掌心彎 60 度以上；出手前往手背彎', () => {
    const bent = (id: string, t: number) => { const f = demoOf(id).frames[Math.round((t / 1000) * 30)].figs[0], q = handFrame(f, 'right'), a = unit(sub(f.right_wrist, f.right_elbow)); return (Math.sign(dotOf(a, q.n)) * -1 * Math.acos(Math.min(1, dotOf(a, q.h))) * 180) / Math.PI; };
    expect(bent('basketball_shot', 1300)).toBeGreaterThan(60);
    expect(bent('basketball_shot', 700)).toBeLessThan(-50);
    expect(bent('vb_spike_jump', DEMO_MOVES.vb_spike_jump.keyAt + 93)).toBeGreaterThan(45);
    // 排球發球要「手腕固定」
    expect(Math.abs(bent('vb_serve_over', 1433))).toBeLessThan(12);
  });

  it('球拍整段都在畫面裡；「內旋」「外旋」的字不擋到人和球拍', { timeout: 60_000 }, () => {
    for (const [id, m] of MOVES) for (const v of ['side', 'front', 'oblique'] as const) {
      if (m.second && v === 'front') continue;
      const d = buildDemo(m, v), s = stageOf(d), rk = m.marks?.racket;
      if (rk) for (const f of d.frames) for (const p of racketOf(f.figs[0], rk, m.marks!.bat).rim) expect(p.x > s.x0 && p.x < s.x0 + s.w && p.y > s.y0, `${id} ${v} 球拍跑出畫面`).toBe(true);
      for (const q of m.turns ?? []) {
        const at = tagSpot(d, s, q), hw = Math.max(0.125, s.w * 0.042) * 1.45, hh = hw * 0.53;
        expect(at.x - hw >= s.x0 && at.x + hw <= s.x0 + s.w && at.y - hh >= s.y0 && at.y + hh < 0, `${id} ${v} 字跑出畫面`).toBe(true);
        for (const f of d.frames.filter((x) => x.t >= q.from && x.t <= q.to)) for (const n of LANDMARK_NAMES) {
          const p = f.figs[0][n];
          expect(Math.abs(p.x - at.x) < hw && Math.abs(p.y - at.y) < hh, `${id} ${v} ${Math.round(f.t)}：字蓋到 ${n}`).toBe(false);
        }
      }
    }
  });

  it('動作比較的小畫面：姿勢的名稱不蓋到腳；「外旋」「舉球員」「球網」夠大、不擋到人、不互相碰到', { timeout: 60_000 }, () => {
    // 參考畫面的寬 × 高（手機直放、橫放，看即時、看片段）。和 styles.css 的 .pane-phase 一致：畫布比畫面矮 60 點、離底 12 點，名稱的字在最下面 16 點
    for (const [W, H] of [[374, 312], [374, 241], [344, 190], [338, 202], [250, 165]]) for (const [id, m] of MOVES) {
      const d = buildDemo(m, m.cam ?? m.view), s = stageOf(d), k = Math.min(W / s.w, (H - 60) / s.h), who = `${W}×${H} ${id}`;
      const x = (v: number) => W / 2 + (v - s.x0 - s.w / 2) * k, up = (y: number) => 12 + (H - 60 - s.h * k) / 2 + (s.y0 + s.h - y) * k;
      for (const f of d.frames) {
        const half = (nameAt(m, f.t).length * 14) / 2, at = `${who} ${Math.round(f.t)}`, tags = footTags(d, s, sceneOf(d, f).mate, k);
        for (const g of f.figs) for (const n of LANDMARK_NAMES) if (Math.abs(x(g[n].x) - W / 2) < half) expect(up(g[n].y + 0.045), `${at}：名稱蓋到 ${n}`).toBeGreaterThan(15);
        for (const q of tags) {
          const hw = (q.word.length * q.size * k) / 2;
          expect(q.size * k, `${at}：${q.word}太小`).toBeGreaterThanOrEqual(9);
          expect(x(q.x) - hw >= 0 && x(q.x) + hw <= W, `${at}：${q.word}跑出畫面`).toBe(true);
          if (Math.abs(x(q.x) - W / 2) < half + hw) expect(up(q.y + q.size / 2), `${at}：${q.word}碰到名稱`).toBeGreaterThan(15);
          for (const r of tags) if (r !== q) expect(Math.abs(q.x - r.x) >= (q.word.length * q.size + r.word.length * r.size) / 2 || Math.abs(q.y - r.y) >= (q.size + r.size) / 2, `${at}：${q.word}碰到${r.word}`).toBe(true);
        }
      }
      const fs = tagSizeAt(s, k);
      for (const q of m.turns ?? []) {
        const at = tagSpot(d, s, q, fs), hw = fs * 1.45, hh = fs * 0.775;
        for (const f of d.frames.filter((v) => v.t >= q.from && v.t <= q.to)) for (const n of LANDMARK_NAMES) expect(Math.abs(f.figs[0][n].x - at.x) < hw && Math.abs(f.figs[0][n].y - at.y) < hh, `${who} ${Math.round(f.t)}：「${q.turn[1]}」蓋到 ${n}`).toBe(false);
      }
    }
  });
});

describe('內插', () => {
  it('經過每個點、不超過最大最小、頭尾停住', () => {
    const xs = [0, 100, 300, 400], ys = [0, 10, 10, 2], at = Array.from({ length: 401 }, (_, i) => pchip(xs, ys, i));
    xs.forEach((x, i) => expect(at[x]).toBeCloseTo(ys[i]));
    expect(Math.max(...at)).toBeLessThanOrEqual(10 + 1e-9);
    expect(Math.min(...at)).toBeGreaterThanOrEqual(-1e-9);
    expect(at[1] - at[0]).toBeLessThan(0.05);
    expect(pchip(xs, ys, -50)).toBe(0);
    expect(pchip(xs, ys, 999)).toBe(2);
  });
});

describe('和學生的片段比較', () => {
  const clip = (dir: 1 | -1, over: Partial<Clip> = {}): Clip => {
    const p = LANDMARK_NAMES.map((n) => ({ x: 0.5 + (n.endsWith('foot_index') ? 0.05 * dir : 0), y: n.endsWith('shoulder') ? 0.3 : n.endsWith('hip') ? 0.5 : 0.9, z: 0, visibility: 1 }));
    return { actionId: 'squat', frames: Array.from({ length: 5 }, (_, i) => ({ t: i * 33, img: null, pose: p, highlight: [], tone: 'info' })), w: 720, h: 720, ...over } as Clip;
  };
  it('看得出面向哪一邊；正面看不出來', () => {
    expect(facingSign(clip(1).frames)).toBe(1);
    expect(facingSign(clip(-1).frames)).toBe(-1);
    expect(facingSign([{ pose: null }])).toBe(0);
  });
  it('標準示範的度數不和學生並列', () => {
    expect(compareBlockers(clip(1, { std: true }), clip(1))).toEqual(['標準示範是電腦畫的，度數只是示意']);
  });
  it('球照動作畫：排球、籃球、棒球、桌球、羽球都不一樣', () => {
    const kinds = Object.entries(DEMO_MOVES).filter(([, m]) => m.ball).map(([id, m]) => [id, m.ballKind]);
    expect(Object.fromEntries(kinds)).toEqual({ basketball_shot: 'bb', bb_dribble: 'bb', bb_layup: 'bb', bd_clear: 'sc', bd_overhead: 'sc', bs_pitch: 'bs', tt_forehand: 'tt', vb_serve_over: 'vb', vb_serve_under: 'vb', vb_set_height: 'vb', vb_spike_jump: 'vb', volleyball_bump: 'vb', volleyball_set: 'vb' });
    expect(new Set(['vb', 'bb', 'bs'].map((k) => seamPath(k as 'vb', 0, 0, 0.1))).size).toBe(3);
  });
  it('顏色混合：讀得懂 #rrggbb，讀不懂就用原來的', () => {
    expect(mix('#000000', '#ffffff', 50)).toBe('#808080');
    expect(mix('red', '#ffffff', 50)).toBe('red');
  });
});

// 2026-12-31 使用者回報「腳壞掉了」：動力鏈的示範，骨盆一轉身體就飄走、兩隻腳釘在原地，從側面看整個人往前倒
describe('站著做的動作：人要站得住', () => {
  /** 兩隻腳從頭到尾都踩在原地的動作（跑、跳、跨步、手撐地的不算） */
  const STANDING = Object.entries(DEMO_MOVES).filter(([, m]) => !m.jump && !m.second && !m.follow && m.lock?.length === 1 && m.lock[0].from === 0 && m.lock[0].to >= 9999 && !m.lock[0].parts.includes('hands')).map(([id]) => id);
  type H = { x: number; z: number };
  const at = (a: V, b: V, u: number): H => ({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u });
  /** 全身重心的水平位置：各段重量用常見的人體分段比例（頭 8、軀幹 50、上臂 2.7、前臂連手 2.3、大腿 10、小腿連腳 6 %） */
  const centre = (g: Figure): H => {
    const mid = (a: V, b: V): V => ({ x: (a.x + b.x) / 2, y: 0, z: (a.z + b.z) / 2 }), parts: [number, H][] = [[8, g.head], [50, at(mid(g.left_shoulder, g.right_shoulder), mid(g.left_hip, g.right_hip), 0.45)]];
    for (const s of ['left', 'right'] as const) parts.push([2.7, at(g[`${s}_shoulder`], g[`${s}_elbow`], 0.44)], [2.3, at(g[`${s}_elbow`], g[`${s}_wrist`], 0.6)], [10, at(g[`${s}_hip`], g[`${s}_knee`], 0.43)], [6, at(g[`${s}_knee`], g[`${s}_ankle`], 0.6)]);
    const w = parts.reduce((a, [k]) => a + k, 0);
    return { x: parts.reduce((a, [k, q]) => a + k * q.x, 0) / w, z: parts.reduce((a, [k, q]) => a + k * q.z, 0) / w };
  };
  /** 重心離「四個腳尖、腳跟圍起來的範圍」多遠：從每個方向看，最多超出多少 */
  const outside = (g: Figure): number => {
    const c = centre(g), feet = [g.left_heel, g.left_foot_index, g.right_heel, g.right_foot_index];
    return Math.max(...Array.from({ length: 36 }, (_, i) => { const a = (i * Math.PI) / 18, d = (p: H) => p.x * Math.cos(a) + p.z * Math.sin(a); return d(c) - Math.max(...feet.map(d)); }));
  };
  it('有在檢查動力鏈、轉髖、轉肩、桌球正手', () => { for (const id of ['kinetic_chain', 'twist_hips', 'twist_shoulders', 'tt_forehand']) expect(STANDING).toContain(id); });
  it.each(STANDING)('%s：重心在腳底範圍內、腳尖不滑、做完回到原來的位置', (id) => {
    const f = demoOf(id).frames.map((x) => x.figs[0]), a = f[0], z = f[f.length - 1];
    expect(Math.max(...f.map(outside))).toBeLessThan(0.05);
    for (const s of ['left_foot_index', 'right_foot_index'] as const) expect(Math.max(...f.map((g) => Math.hypot(g[s].x - a[s].x, g[s].z - a[s].z)))).toBeLessThan(0.01);
    const ks = DEMO_MOVES[id].keys; if (JSON.stringify(ks[0].pose) === JSON.stringify(ks[ks.length - 1].pose)) expect(Math.hypot(z.left_hip.x - a.left_hip.x, z.left_hip.z - a.left_hip.z)).toBeLessThan(0.02);
  });
});
