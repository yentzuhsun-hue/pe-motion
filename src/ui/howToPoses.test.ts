// 關鍵姿勢圖：用系統自己的量法（rules/metrics.ts）量圖上的姿勢，數值要在每個動作的目標範圍內。
// 這只證明「圖和系統的判斷一致」，不證明姿勢是專家認可的標準動作。
import { describe, expect, it } from 'vitest';
import { buildFigure, figureSvg, markedAngles, toPoseFrame, type PoseSpec, turnArrow } from './figure';
import { HOW_TO_POSES, type KeyPose } from './howToPoses';
import { MetricComputer } from '../rules/metrics';
import { normalizeAction, type ActionDef, type CheckDef } from '../rules/schema';

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const ACTIONS = Object.values(ALL).map(normalizeAction);
const byId = Object.fromEntries(ACTIONS.map((a) => [a.id, a]));
const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];

/** 靜態的圖量得到的檢查：逐幀的 metric、某一刻的值（valueAt）、整次動作的最小／最大／平均／範圍。其他（次數、時間、速度）看不出來 */
function howToMeasure(a: ActionDef, c: CheckDef): { metric: string; agg?: 'min' | 'max' | 'mean' | 'range' } | null {
  if (c.metric) return { metric: c.metric };
  const f = c.feature ? a.features?.[c.feature] : undefined;
  if (!f) return null;
  if (f.fn === 'valueAt') return { metric: f.metric };
  if (f.fn === 'min' || f.fn === 'max' || f.fn === 'mean' || f.fn === 'range') return { metric: f.metric, agg: f.fn };
  if (f.fn === 'turn') return { metric: f.metric, agg: 'range' }; // 轉了幾度：兩張圖的方向相減
  return null;
}

const frameOf = (k: KeyPose) => toPoseFrame(((Array.isArray(k.pose) ? k.pose : [k.pose]) as PoseSpec[]).map(buildFigure), k.roles ?? []);

/**
 * 照順序把每張圖當成連續的畫面跑一遍（30 fps；第一張停 2 秒、之後每張 0.4 秒），取每張圖最後一幀的值。
 * 和 App 一樣經過 MetricComputer：中位數平滑、「和剛才的自己比」（detrend，轉體用）都照算，只是動作是一格一格的。
 */
function series(a: ActionDef, keys: KeyPose[]): Record<string, number | undefined>[] {
  const mc = new MetricComputer(a.metrics);
  let t = 0;
  return keys.map((k, i) => {
    const frame = frameOf(k);
    let v: Record<string, number | undefined> = {};
    for (let j = 0; j < (i === 0 ? 60 : 12); j++, t += 1000 / 30) v = mc.compute(frame, 0.5, t).values;
    return v;
  });
}

/** 量一個檢查：逐幀的每張圖都要在範圍內；彙總的先把列了它的幾張圖合起來（「不要這樣」的圖不算） */
function measured(a: ActionDef, checkId: string): number[] {
  const c = a.checks.find((x) => x.id === checkId)!, m = howToMeasure(a, c)!;
  const keys = HOW_TO_POSES[a.id].filter((k) => !k.wrong), all = series(a, keys);
  const vs = keys.flatMap((k, i) => (k.verify?.includes(checkId) ? [all[i][m.metric]] : []));
  if (vs.some((v) => v === undefined)) return [NaN];
  const n = vs as number[];
  if (!m.agg) return n;
  if (m.agg === 'min') return [Math.min(...n)];
  if (m.agg === 'max') return [Math.max(...n)];
  if (m.agg === 'mean') return [n.reduce((s, v) => s + v, 0) / n.length];
  return [Math.max(...n) - Math.min(...n)];
}
const inRange = (v: number, [lo, hi]: [number | null, number | null]) => Number.isFinite(v) && (lo === null || v >= lo) && (hi === null || v <= hi);

describe('關鍵姿勢圖', () => {
  it('只有內建動作；每個動作 1–4 張圖，每張「身體怎麼擺」2–4 行（「不要這樣」1–2 行）、每行不超過 26 字、沒有禁用字', () => {
    for (const [id, keys] of Object.entries(HOW_TO_POSES)) {
      expect(byId[id], id).toBeDefined();
      expect(keys.length, id).toBeGreaterThanOrEqual(1);
      expect(keys.length, id).toBeLessThanOrEqual(4);
      for (const k of keys) {
        // 「不要這樣」的圖只寫要怎麼改（1–2 行）
        expect(k.body.length, `${id} ${k.name}`).toBeGreaterThanOrEqual(k.wrong ? 1 : 2);
        expect(k.body.length, `${id} ${k.name}`).toBeLessThanOrEqual(k.wrong ? 2 : 4);
        for (const [part, how] of k.body) {
          expect((part + how).length, `${id} ${part}${how}`).toBeLessThanOrEqual(26);
          for (const w of BANNED) expect(part + how + k.name).not.toContain(w);
        }
      }
    }
  });

  it('列在 verify 的檢查都存在，而且是靜態的圖量得到的', () => {
    for (const [id, keys] of Object.entries(HOW_TO_POSES)) {
      const a = byId[id];
      for (const k of keys) for (const c of k.verify ?? []) {
        const check = a.checks.find((x) => x.id === c);
        expect(check, `${id}.${c}`).toBeDefined();
        expect(howToMeasure(a, check!), `${id}.${c} 要看連續動作，圖上量不到`).not.toBeNull();
      }
    }
  });

  it('用系統的量法量圖上的姿勢：每一項都在目標範圍內', () => {
    const bad: string[] = [];
    for (const [id, keys] of Object.entries(HOW_TO_POSES)) {
      const a = byId[id];
      const ids = [...new Set(keys.flatMap((k) => k.verify ?? []))];
      for (const c of ids) {
        const range = a.checks.find((x) => x.id === c)!.range;
        const vs = measured(a, c);
        if (process.env.HOWTO_REPORT) console.log(`${id}.${c}\t${vs.map((v) => v.toFixed(3)).join(', ')}\t${JSON.stringify(range)}`);
        if (!vs.every((v) => inRange(v, range))) bad.push(`${id}.${c} = ${vs.map((v) => v.toFixed(3)).join(', ')}，目標 ${JSON.stringify(range)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('「不要這樣」的圖：列在 fails 的檢查，量起來真的沒做到', () => {
    const bad: string[] = [];
    for (const [id, keys] of Object.entries(HOW_TO_POSES)) for (const k of keys.filter((x) => x.wrong)) {
      const a = byId[id], [v] = series(a, [k]);
      expect(k.fails?.length, `${id} ${k.name}`).toBeGreaterThan(0);
      expect(k.verify, `${id} ${k.name}`).toBeUndefined();
      for (const c of k.fails!) {
        const check = a.checks.find((x) => x.id === c)!, m = howToMeasure(a, check)!;
        const x = v[m.metric] ?? NaN;
        if (process.env.HOWTO_REPORT) console.log(`${id}.${c}（不要這樣）\t${x.toFixed(3)}\t${JSON.stringify(check.range)}`);
        if (!Number.isFinite(x) || inRange(x, check.range)) bad.push(`${id} ${k.name}：${c} = ${x.toFixed(3)}，應該在 ${JSON.stringify(check.range)} 以外`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('畫得出來：每張圖都是 SVG、沒有算不出來的座標', () => {
    for (const keys of Object.values(HOW_TO_POSES)) for (const k of keys) {
      const poses = (Array.isArray(k.pose) ? k.pose : [k.pose]) as PoseSpec[];
      const svg = figureSvg(poses.map(buildFigure), k.marks, 2.3, k.name).toString();
      expect(svg).toMatch(/^<svg /);
      expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  const svgOf = (id: string, name: string) => {
    const k = HOW_TO_POSES[id].find((x) => x.name === name)!;
    const poses = (Array.isArray(k.pose) ? k.pose : [k.pose]) as PoseSpec[];
    return figureSvg(poses.map(buildFigure), k.marks, 2.3, k.name).toString();
  };
  const degs = (svg: string) => [...svg.matchAll(/class="pf-arc-t">(\d+)°/g)].map((m) => Number(m[1]));

  it('度數：標了顏色的部位旁邊自動標角度，最多 3 個，標籤都在圖裡、不在地面下', { timeout: 20_000 }, () => {
    let total = 0;
    for (const [id, keys] of Object.entries(HOW_TO_POSES)) for (const k of keys) {
      const svg = svgOf(id, k.name), d = degs(svg);
      total += d.length;
      expect(d.length, `${id} ${k.name}`).toBeLessThanOrEqual(Array.isArray(k.pose) ? 4 : 3);
      const [x0, y0, w, h] = /viewBox="([^"]+)"/.exec(svg)![1].split(' ').map(Number);
      const ground = Number(/class="pf-ground"/.test(svg) && /<line x1="[^"]+" y1="([^"]+)"[^>]*class="pf-ground"/.exec(svg)![1]);
      for (const m of svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"[^>]*class="pf-tag"/g)) {
        const [x, y, rw, rh] = m.slice(1).map(Number);
        expect(x >= x0 && y >= y0 && x + rw <= x0 + w && y + rh <= y0 + h, `${id} ${k.name}：標籤跑出圖外`).toBe(true);
        expect(y + rh, `${id} ${k.name}：標籤在地面下`).toBeLessThanOrEqual(ground);
      }
    }
    // 67 張圖裡，原本只有 16 張有度數。扣球、助跑改成側身起跳之後，斜斜看的膝蓋角度會失真，那幾個就不標（90 → 87）
    expect(total).toBeGreaterThanOrEqual(85);
  });

  // 手機上的字夠不夠大要看實際排版（小圖、整排寬的圖不一樣），在 e2e/layout.spec.ts 量；看不清楚可以點圖放大
  const JOINTS = (['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'foot_index'] as const).flatMap((j) => [`left_${j}`, `right_${j}`] as const);
  it('度數標籤：互相不重疊、不蓋住關節（肩、肘、腕、髖、膝、踝、腳跟、腳尖）', () => {
    const bad: string[] = [];
    for (const [id, keys] of Object.entries(HOW_TO_POSES)) for (const k of keys) {
      const svg = svgOf(id, k.name);
      const tags = [...svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"[^>]*class="pf-tag"/g)].map((m) => m.slice(1).map(Number));
      // 關節：圖上的座標就是關鍵點的公尺座標（沒有另外縮放）
      const figs = ((Array.isArray(k.pose) ? k.pose : [k.pose]) as PoseSpec[]).map(buildFigure);
      const joints = figs.flatMap((f) => JOINTS.map((n) => [f[n].x, f[n].y]));
      for (let i = 0; i < tags.length; i++) {
        const [x, y, w, h] = tags[i];
        for (let j = i + 1; j < tags.length; j++) {
          const [x2, y2, w2, h2] = tags[j];
          if (x < x2 + w2 && x2 < x + w && y < y2 + h2 && y2 < y + h) bad.push(`${id} ${k.name}：兩個度數標籤重疊`);
        }
        // 關節點落在標籤裡（留 0.01 的邊）：標籤蓋住了關節
        if (joints.some(([jx, jy]) => jx > x + 0.01 && jx < x + w - 0.01 && jy > y + 0.01 && jy < y + h - 0.01)) bad.push(`${id} ${k.name}：度數標籤蓋住關節`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('旋轉箭頭（內旋、外旋）不切到任何標籤的字', () => {
    const bad: string[] = [];
    let n = 0;
    for (const [id, keys] of Object.entries(HOW_TO_POSES)) for (const k of keys) {
      if (!k.marks?.turn) continue;
      const f = buildFigure((Array.isArray(k.pose) ? k.pose[0] : k.pose) as PoseSpec);
      const tags = [...svgOf(id, k.name).matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"[^>]*class="pf-tag"/g)].map((m) => m.slice(1).map(Number));
      for (const t of k.marks.turn) {
        n++;
        // 箭頭的線有寬度（連外圈底色大約 0.03），離標籤的邊要更遠才不會切到
        for (const q of turnArrow(f, t).pts) if (tags.some(([x, y, w, h]) => q.x > x - 0.01 && q.x < x + w + 0.01 && q.y > y - 0.01 && q.y < y + h + 0.01)) { bad.push(`${id} ${k.name}`); break; }
      }
    }
    expect(bad).toEqual([]);
    expect(n).toBeGreaterThanOrEqual(10);
  });

  it('度數：圖上看起來的角度和真的角度差太多時不標（正面看蹲下的膝蓋）；一直線的身體標 180 度', () => {
    expect(degs(svgOf('squat', '最低點（正面）'))).toEqual([]);
    expect(degs(svgOf('squat', '最低點'))).toEqual(expect.arrayContaining([90, 35]));
    expect(degs(svgOf('pushup', '撐起來'))).toContain(180);
    expect(degs(svgOf('pushup', '不要：屁股翹太高'))[0]).toBeLessThan(150);
    // 站著時膝蓋本來就是直的，不標
    expect(degs(svgOf('squat', '站好'))).toEqual([]);
  });

  const figsOf = (k: KeyPose) => ((Array.isArray(k.pose) ? k.pose : [k.pose]) as PoseSpec[]).map(buildFigure);
  const EACH = Object.entries(HOW_TO_POSES).flatMap(([id, keys]) => keys.map((k) => ({ id, k, at: `${id} ${k.name}` })));

  it('標的度數＝圖上畫的角度（差 1.5 度以內）＝身體真的角度（差 2.5 度以內）；指定要標的一個都不能少', () => {
    const bad: string[] = [];
    for (const { id, k, at } of EACH) {
      const m = markedAngles(figsOf(k), k.marks);
      expect(degs(svgOf(id, k.name)), at).toEqual(m.map((x) => x.label));
      for (const x of m) if (Math.abs(x.label - x.drawn) > 1.5 || Math.abs(x.label - x.real) > 2.5) bad.push(`${at} ${x.key}：標 ${x.label}，圖上 ${x.drawn.toFixed(1)}，真的 ${x.real.toFixed(1)}`);
      for (const [, b] of k.marks?.arc ?? []) if (!m.some((x) => x.key === b)) bad.push(`${at} ${b}：指定要標，但圖上看到的和真的角度不一樣，沒標出來（要調姿勢）`);
      if (k.marks?.lean && !m.some((x) => x.key === 'lean')) bad.push(`${at}：指定要標上身前傾，沒標出來`);
    }
    expect(bad).toEqual([]);
  });

  // 直接量 SVG 裡畫出來的扇形，不靠程式自己報的數字
  const wedges = (svg: string) => [...svg.matchAll(/<g class="pf-angle[^"]*">(.*?)<\/g>/gs)].map(([, g]) => {
    const w = /<path d="M(\S+) (\S+) L(\S+) (\S+) A(\S+) \S+ 0 0 \d (\S+) ([-\d.]+)Z" class="pf-wedge"/.exec(g)?.slice(1).map(Number);
    const r = /<rect x="(\S+)" y="(\S+)" width="(\S+)" height="(\S+)"/.exec(g)!.slice(1).map(Number);
    const tag = { x: r[0] + r[2] / 2, y: r[1] + r[3] / 2 }, label = Number(/>(\d+)°</.exec(g)![1]);
    if (!w) return { label, tag, b: null, drawn: NaN, pts: [] as { x: number; y: number }[] };
    const [bx, by, x1, y1, R, x2, y2] = w, a1 = Math.atan2(y1 - by, x1 - bx);
    let d = Math.atan2(y2 - by, x2 - bx) - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const pts = [0, 0.25, 0.5, 0.75, 1].map((t) => ({ x: bx + R * Math.cos(a1 + d * t), y: by + R * Math.sin(a1 + d * t) }));
    return { label, tag, b: { x: bx, y: by }, drawn: (Math.abs(d) * 180) / Math.PI, pts: [...pts, { x: bx, y: by }] };
  });
  it('拿量角器量 SVG 的扇形，和旁邊的數字一樣；標籤離自己的角最近，不會看成別的關節', () => {
    const bad: string[] = [];
    let n = 0;
    for (const { id, k, at } of EACH) {
      const ws = wedges(svgOf(id, k.name));
      for (const w of ws.filter((x) => x.b)) {
        n++;
        if (Math.abs(w.drawn - w.label) > 2) bad.push(`${at}：標 ${w.label}，扇形是 ${w.drawn.toFixed(1)} 度`);
        const near = (o: typeof w) => Math.min(...o.pts.map((p) => Math.hypot(p.x - w.tag.x, p.y - w.tag.y)));
        for (const o of ws) if (o !== w && o.b && near(o) < near(w)) bad.push(`${at}：${w.label}° 的標籤離 ${o.label}° 的角比較近`);
      }
    }
    expect(bad).toEqual([]);
    expect(n).toBeGreaterThanOrEqual(60);
  });

  it('文字寫的度數和圖上標的一樣：「約 90 度」圖上就要有 90（範圍的在範圍內），「不超過 50 度」圖上不能超過', () => {
    const bad: string[] = [];
    let n = 0;
    for (const { k, at } of EACH) for (const [part, how] of k.body) {
      const m = markedAngles(figsOf(k), k.marks), about = /約 (\d+)(?:–(\d+))? 度/.exec(how), max = /不超過 (\d+) 度/.exec(how);
      if (about) { n++; const lo = Number(about[1]), hi = Number(about[2] ?? about[1]); if (!m.some((x) => x.label >= lo && x.label <= hi)) bad.push(`${at}：${part}${how}，圖上標 ${m.map((x) => x.label).join('、')}`); }
      if (max && m.some((x) => x.key === 'lean' && x.label > Number(max[1]))) bad.push(`${at}：${part}${how}`);
    }
    expect(bad).toEqual([]);
    expect(n).toBeGreaterThanOrEqual(5);
  });
});
