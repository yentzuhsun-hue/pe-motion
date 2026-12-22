// 標準示範：每個動作的動畫都用系統自己的量法和規則跑一次，要「已達成」、沒有一項沒做到，才算能放。
// 這只證明「示範符合系統的要求」，不證明它是專家認證的標準動作，也不能代替真人測試。
import { describe, expect, it } from 'vitest';
import { normalizeAction, type ActionDef } from '../rules/schema';
import { LANDMARK_NAMES } from '../pose/landmarks';
import { compareBlockers, facingSign } from './compareTools';
import type { Clip } from './clips';
import { DEMO_MOVES } from './demoMoves';
import { LEN, type Figure } from './figure';
import { mix } from './figurePaint';
import { buildDemo, nameAt, pchip, stageOf, type StdDemo } from './stdDemo';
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

  it.each(['side', 'front', 'oblique'] as const)('整段動作都在畫面裡（從 %s 看）', { timeout: 20_000 }, (v) => {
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
      const at = m.keys.map((k) => k.at);
      expect([...at].sort((x, y) => x - y), id).toEqual(at);
      expect(m.keyAt).toBeLessThanOrEqual(at[at.length - 1]);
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
  it('顏色混合：讀得懂 #rrggbb，讀不懂就用原來的', () => {
    expect(mix('#000000', '#ffffff', 50)).toBe('#808080');
    expect(mix('red', '#ffffff', 50)).toBe('red');
  });
});
