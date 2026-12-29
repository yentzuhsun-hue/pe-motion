// 負責：把標準示範的一幀畫在畫布上（地面、影子、火柴人、球、球拍、接力棒）。身體的形狀和「怎麼做」的說明圖是同一套（figure.ts 的 bodyShapes）。
// 不負責：姿勢怎麼算（stdDemo.ts）、播放（demoPlayer.ts、analysis.ts）。顏色只從 tokens.css 讀，這裡不寫色碼。
import { BALL_R, bodyShapes, racketOf, seamPath, segDist, shuttlePaths, TURN_NAME, turnArrow, type Figure, type Shape } from './figure';
import { netOf, sceneOf, tableOf, type DemoFrame, type Stage, type StdDemo } from './stdDemo';
import { palette, type Palette } from './theme/theme';

/** 兩個顏色混在一起：a 佔 pct%（tokens.css 的顏色都是 #rrggbb）。讀不懂就用 a */
export function mix(a: string, b: string, pct: number): string {
  const parse = (c: string) => { const m = /^#([0-9a-f]{6})$/i.exec(c.trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
  const x = parse(a), y = parse(b);
  return x && y ? `#${x.map((v, i) => Math.round((v * pct + y[i] * (100 - pct)) / 100).toString(16).padStart(2, '0')).join('')}` : a;
}

/** 每一塊是什麼顏色（和 styles.css 的 .pf-* 一樣）。沒列的是皮膚的白色 */
const WEAR: Record<string, keyof Palette> = {
  'pf-mitt': 'mitt', 'pf-mitt-web': 'mitt-web', 'pf-mitt-seam': 'mitt-web', 'pf-bat-fore': 'bat-fore', 'pf-bat-back': 'bat-back', 'pf-prop-head': 'fig-note', 'pf-string': 'fig-note',
  'pf-palm': 'fig-palm', 'pf-hair': 'fig-hair', 'pf-glint': 'fig-hair-line', 'pf-shirt': 'fig-cloth', 'pf-shorts': 'fig-cloth', 'pf-stripe': 'fig-cloth', 'pf-trim': 'fig-trim', 'pf-neck': 'fig-neck', 'pf-shoe': 'fig-shoe', 'pf-tone': 'fig-tone', 'pf-fold': 'fig-tone',
};
/** 半透明的：陰影、拍面、拍線 */
export const ALPHA: Record<string, number> = { 'pf-tone': 0.24, 'pf-fold': 0.5, 'pf-prop-head': 0.2, 'pf-string': 0.6 };
/** 遠的那一側往暗藍靠幾成：手套、掌心、黃色的邊淡一點點就好，太淡會變成灰土色 */
const FADE = 40;
export function colorOf(q: Shape, p: Palette): string {
  const c = p[WEAR[q.cls.split(' ')[0]] ?? 'fig-skin'];
  return q.far ? mix(c, p['fig-haze'], 100 - (/^pf-(mitt|palm|trim)/.test(q.cls) ? 14 : FADE) * q.far) : c;
}
/** 標誌的藍色漸層（和 --brand-gradient 同一個方向） */
function brandFill(g: CanvasRenderingContext2D, p: Palette, w: number, h: number): CanvasGradient {
  const q = g.createLinearGradient(0, 0, w, h);
  q.addColorStop(0, p['fig-bg-a']); q.addColorStop(0.55, p['fig-bg']); q.addColorStop(1, p['fig-bg-b']);
  return q;
}

/** 這個動作的球多大（公尺） */
const radiusOf = (d: StdDemo) => d.move.ballR ?? BALL_R[d.move.ballKind ?? 'bb'];
/** 「內旋」「外旋」標籤：字多大（公尺；畫面拍得寬時跟著放大）、框是字的幾倍寬、幾倍高 */
const TAG_W = 2.9, TAG_H = 1.55, /** 離身體至少留這麼多（公尺） */ ROOM = 0.03;
const tagSize = (s: Stage) => Math.max(0.125, s.w * 0.042);
/** 畫在小畫面上（手機的動作比較）：標籤反過來放大，在螢幕上至少 11 點；最大 0.26 公尺，再大會擋到人。perM = 1 公尺在螢幕上是幾點 */
export const tagSizeAt = (s: Stage, perM: number) => Math.max(tagSize(s), Math.min(0.26, Math.ceil(550 / perM) / 50));
/**
 * 寫在腳邊的字：隊友的稱呼、球網（從側面看才知道在哪裡）。只用腳下剩的空間，最下面 5 點留給姿勢的名稱；在螢幕上不到 9 點就不寫。
 * x、y = 字的中心（公尺）
 */
export function footTags(d: StdDemo, s: Stage, mate: ReturnType<typeof sceneOf>['mate'], perM: number): { word: string; x: number; y: number; size: number }[] {
  const fs = tagSizeAt(s, perM), net = netOf(d), out: { word: string; x: number; y: number; size: number }[] = [];
  const add = (word: string, x: number, foot: number) => {
    const size = Math.min(fs, s.y0 + s.h - foot - 0.07 - 5 / perM), half = (word.length * size) / 2 + 0.02;
    if (size * perM >= 9) out.push({ word, size, x: Math.max(s.x0 + half, Math.min(s.x0 + s.w - half, x)), y: foot + 0.06 + size * 0.55 });
  };
  const mx = mate ? (mate.left_hip.x + mate.right_hip.x) / 2 : null;
  if (mate) add(d.move.mate!.name, mx!, Math.max(mate.left_heel.y, mate.right_heel.y));
  // 球網寫在離隊友遠的那一邊，兩個字才不會碰在一起
  if (net && Math.abs(net.top[0].x - net.top[1].x) < 0.5) add('球網', net.foot.x + (mx === null ? 0 : Math.sign(net.foot.x - mx) * fs), 0.02);
  return out;
}
type TurnSpan = NonNullable<StdDemo['move']['turns']>[number];
const spots = new WeakMap<StdDemo, Map<string, { x: number; y: number }>>();
/**
 * 標籤放哪裡：整段轉動的過程都不擋到人、球拍，又離箭頭近的地方。算一次就固定住，不跟著手晃（字會動就讀不到）
 */
export function tagSpot(d: StdDemo, s: Stage, q: TurnSpan, fs = tagSize(s)): { x: number; y: number } {
  const known = spots.get(d) ?? new Map<string, { x: number; y: number }>(), key = `${q.from}|${q.turn}|${fs}`;
  spots.set(d, known);
  if (known.has(key)) return known.get(key)!;
  const hw = (fs * TAG_W) / 2, hh = (fs * TAG_H) / 2, on = d.frames.filter((f) => f.t >= q.from && f.t <= q.to), every = Math.max(1, Math.round(on.length / Math.max(8, Math.min(24, (q.to - q.from) / 16)))), some = on.filter((_, i) => i % every === 0 || i === on.length - 1);
  const rings = some.map((f) => turnArrow(f.figs[0], q.turn).c), bones = some.flatMap((f) => bodyShapes(f.figs, undefined, { racket: d.move.marks?.racket, bat: d.move.marks?.bat, glove: d.move.marks?.glove }).bones);
  for (const f of some) if (f.ball) bones.push({ a: f.ball, b: f.ball, w: radiusOf(d) * 2 });
  for (const c of rings) bones.push({ a: c, b: c, w: 0.22 });
  let best = { x: s.x0 + s.w / 2, y: s.y0 + hh }, top = -Infinity;
  const cand: { x: number; y: number; near: number }[] = [];
  for (let x = s.x0 + hw + 0.03; x <= s.x0 + s.w - hw - 0.03; x += 0.08) for (let y = s.y0 + hh + 0.03; y <= -hh - 0.05; y += 0.08) cand.push({ x, y, near: rings.reduce((t, c) => t + Math.hypot(c.x - x, c.y - y), 0) / rings.length });
  // 從最近的位置開始找
  for (const { x, y, near } of cand.sort((a, b) => a.near - b.near)) {
    if (ROOM * 60 - near <= top) break; // 再遠的就算完全不擋，也不會比較好
    // 離身體的線段多遠：用框上的點量。已經輸了就不用量完
    const pts = [-1, -0.5, 0, 0.5, 1].flatMap((u) => [-1, 0, 1].map((v) => ({ x: x + u * hw, y: y + v * hh })));
    let clear = ROOM;
    // 手掌很小，可能整個在框裡面、離框上的點都有一段距離：關節的位置另外量
    const outside = (q: { x: number; y: number }) => Math.max(Math.abs(q.x - x) - hw, Math.abs(q.y - y) - hh);
    for (const bn of bones) { clear = Math.min(clear, outside(bn.a) - bn.w / 2, outside(bn.b) - bn.w / 2); for (const q of pts) clear = Math.min(clear, segDist(q, bn.a, bn.b) - bn.w / 2); if (clear * 60 - near <= top) break; }
    const score = clear * 60 - near;
    if (score > top) { top = score; best = { x, y }; }
  }
  known.set(key, best);
  return best;
}

/** 弧線留多久（毫秒）；球多快才畫（公尺／秒：開始出現、完全出現）；手和拍子要到整段最快速度的幾成才畫，而且只畫最快那一刻的前後（往後拉、起跳舉手也很快，但不是要看的那一揮） */
const TRAIL_MS = 200, BALL_V = [2, 4] as const, SWING = [0.5, 0.75] as const, SWING_MS = [-70, 350] as const;
const peaks = new WeakMap<StdDemo, { v: number; t: number }>();
/** 標誌裡那條黃色弧線：手或拍子揮得很快時、球離手飛出去時，畫出剛剛走過的路。頭粗尾細，慢下來就變細、消失 */
export function trails(d: StdDemo, f: DemoFrame): string[] {
  const fs = d.frames, step = fs.length > 1 ? fs[1].t - fs[0].t : 33, now = Math.min(fs.length - 1, Math.round(f.t / step)), n = Math.max(3, Math.round(TRAIL_MS / step));
  const m = d.move, tip = m.trail === 'racket' ? (q: DemoFrame) => racketOf(q.figs[0], m.marks!.racket!, m.marks!.bat).c : m.trail ? (q: DemoFrame) => q.figs[0].right_index : null;
  const arc = (at: (q: DemoFrame) => { x: number; y: number; z: number } | null, wide: number, [v0, v1]: readonly [number, number]): string | null => {
    const ps: { x: number; y: number; z: number }[] = []; let v = 0, w0 = 0;
    for (let i = now; i >= Math.max(0, now - n); i--) { const q = at(fs[i]); if (!q) break; if (ps.length) { const o = ps[ps.length - 1], l = ps[ps.length - 2];
      // 被打到、彈起來：方向突然變，前面那一段是另一條。要用立體的方向：手繞過去時，在畫面上看起來也會折返
      if (l) { const ax = o.x - l.x, ay = o.y - l.y, az = o.z - l.z, bx = q.x - o.x, by = q.y - o.y, bz = q.z - o.z, m = Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz); if (m > 1e-4 && (ax * bx + ay * by + az * bz) / m < 0.35) break; }
      // 往回看，慢到只剩三成的地方就是這一揮的起點
      w0 = (Math.hypot(o.x - q.x, o.y - q.y, o.z - q.z) * 1000) / step; if (w0 < v * 0.3 && at === tip) break; v = Math.max(v, w0); } ps.push(q); }
    const k = Math.max(0, Math.min(1, (v - v0) / (v1 - v0)));
    if (ps.length < 3 || k <= 0.02) return null;
    // 兩格中間補幾點（Catmull–Rom），一秒只有 30 格時弧線也是順的
    const c: { x: number; y: number }[] = [];
    for (let i = 0; i < ps.length - 1; i++) { const a = ps[Math.max(0, i - 1)], b = ps[i], e = ps[i + 1], g = ps[Math.min(ps.length - 1, i + 2)]; for (let u = 0; u < 1; u += 0.25) { const m = (p0: number, p1: number, p2: number, p3: number) => p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0))); c.push({ x: m(a.x, b.x, e.x, g.x), y: m(a.y, b.y, e.y, g.y) }); } }
    c.push(ps[ps.length - 1]);
    const L: string[] = [], R: string[] = [];
    c.forEach((q, i) => { const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)], m = Math.hypot(b.x - a.x, b.y - a.y) || 1, w = (wide / 2) * Math.sqrt(k) * (1 - i / (c.length - 1)) ** 1.25, nx = (-(b.y - a.y) / m) * w, ny = ((b.x - a.x) / m) * w; L.push(`${(q.x + nx).toFixed(3)} ${(q.y + ny).toFixed(3)}`); R.push(`${(q.x - nx).toFixed(3)} ${(q.y - ny).toFixed(3)}`); });
    return `M${[...L, ...R.reverse()].join('L')}Z`;
  };
  // 球拿在手上（或貼著拍子）時不畫
  const free = (q: DemoFrame) => { const { ball, mate } = sceneOf(d, q); if (!ball) return null; const near = (g: DemoFrame['figs'][0] | null) => !!g && [g.left_index, g.right_index].some((h) => Math.hypot(h.x - ball.x, h.y - ball.y) < radiusOf(d) + 0.1); return q.figs.some(near) || near(mate) ? null : ball; };
  if (tip && !peaks.has(d)) peaks.set(d, fs.slice(1).reduce((best, q, i) => { const a = tip(fs[i]), b = tip(q), v = (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * 1000) / step; return v > best.v ? { v, t: q.t } : best; }, { v: 0, t: 0 }));
  const top = peaks.get(d), since = top ? f.t - top.t : 0;
  return [tip && top && since > SWING_MS[0] && since < SWING_MS[1] ? arc(tip, 0.06, [top.v * SWING[0], top.v * SWING[1]]) : null, m.ball ? arc(free, radiusOf(d) * 1.1, BALL_V) : null].filter((q) => q !== null);
}

/**
 * 畫一幀。畫布已經是 w × h；mirror = 左右翻轉（慣用左手、或要和學生同方向）；shown = 畫布在螢幕上縮成幾倍（字太小就不寫）；
 * open = 不塗底，讓後面的底色透出來（播放器整塊是同一個漸層，畫布只佔中間）
 */
export function paintDemo(g: CanvasRenderingContext2D, f: DemoFrame, d: StdDemo, s: Stage, w: number, h: number, mirror: boolean, shown = 1, joints = false, open = false): void {
  const p = palette(), k = Math.min(w / s.w, h / s.h);
  g.save();
  // 手腳之間的縫是「擦掉」，最後再把底塗在後面：底是漸層，用一個顏色補縫會看得出來
  g.clearRect(0, 0, w, h);
  if (mirror) { g.translate(w, 0); g.scale(-1, 1); }
  // 公尺 → 像素；範圍比畫布窄（高）時放在中間
  g.translate((w - s.w * k) / 2 - s.x0 * k, (h - s.h * k) / 2 - s.y0 * k); g.scale(k, k);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const line = (a: { x: number; y: number }, b: { x: number; y: number }, color: string, lw: number) => { g.strokeStyle = color; g.lineWidth = lw; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); };
  const dot = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); };
  line({ x: s.x0 + 0.1, y: 0 }, { x: s.x0 + s.w - 0.1, y: 0 }, p['fig-line'], 0.02);
  const v = d.move.second?.follow ?? d.move.follow;
  if (v) {
    // 鏡頭跟著跑：地上的記號往後退，看得出人在往前跑
    const gap = 1, off = ((v * Math.cos((d.yaw * Math.PI) / 180) * f.t) / 1000) % gap;
    for (let x = Math.ceil(s.x0 / gap) * gap - off; x < s.x0 + s.w; x += gap) if (x > s.x0 + 0.15) line({ x, y: 0.05 }, { x: x - 0.12, y: 0.05 }, p['fig-line'], 0.025);
  }
  const body = bodyShapes(f.figs, undefined, { racket: d.move.marks?.racket, bat: d.move.marks?.bat, glove: d.move.marks?.glove }), scene = sceneOf(d, f), ball = scene.ball, mate = scene.mate ? bodyShapes([scene.mate]) : null, net = netOf(d);
  const footY = scene.mate ? Math.max(scene.mate.left_heel.y, scene.mate.right_heel.y) : 0;
  g.fillStyle = p['fig-ink'];
  for (const q of mate?.shadows ?? []) { g.globalAlpha = 0.35 * q.k; g.beginPath(); g.ellipse(q.cx, footY, q.rx, 0.035, 0, 0, Math.PI * 2); g.fill(); }
  for (const q of body.shadows) { g.globalAlpha = 0.35 * q.k; g.beginPath(); g.ellipse(q.cx, 0, q.rx, 0.035, 0, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 1;
  const draw = (q: Shape) => {
    const c = colorOf(q, p), gap = q.cls.startsWith('pf-gap'), only = q.cls.includes('pf-ln') || q.cls === 'pf-string', a = ALPHA[q.cls.split(' ')[0]] ?? 1;
    if (gap) g.globalCompositeOperation = 'destination-out';
    g.fillStyle = c;
    if ('d' in q) {
      const path = new Path2D(q.d);
      g.globalAlpha = a;
      if (!only) g.fill(path);
      // 拍框是實心的白色，拍面半透明，看得到後面的東西
      if (q.cls === 'pf-prop-head') g.globalAlpha = 1;
      if (q.sw) { g.strokeStyle = q.cls === 'pf-prop-head' ? p['fig-skin'] : c; g.lineWidth = q.sw; g.stroke(path); }
      g.globalAlpha = 1;
    } else { dot(q.c.x, q.c.y, q.r); g.fill(); }
    if (gap) g.globalCompositeOperation = 'source-over';
  };
  if (net) {
    g.globalAlpha = 0.14; g.fillStyle = p['fig-note']; g.beginPath(); g.moveTo(net.top[0].x, net.top[0].y); g.lineTo(net.top[1].x, net.top[1].y); g.lineTo(net.low[1].x, net.low[1].y); g.lineTo(net.low[0].x, net.low[0].y); g.closePath(); g.fill();
    g.globalAlpha = 1; line(net.top[0], net.top[1], p['fig-note'], 0.045); line(net.low[0], net.low[1], p['fig-line'], 0.02);
    // 從側面看，球網只剩一條線：把柱子也畫出來
    if (Math.abs(net.top[0].x - net.top[1].x) < 0.5) line(net.foot, net.head, p['fig-note'], 0.045);
  }
  // 桌球桌：在人和鏡頭中間時（正面看）最後才畫，畫得淡一點，看得到後面的腿
  const tb = tableOf(d), table = () => { if (!tb) return; g.globalAlpha = tb.front ? 0.5 : 1; for (const x of tb.legs) line({ x, y: 0 }, { x, y: tb.y }, p['fig-line'], 0.03); line({ x: tb.x0, y: tb.y + 0.015 }, { x: tb.x1, y: tb.y + 0.015 }, p['fig-note'], 0.035); g.globalAlpha = 1; };
  if (!tb?.front) table();
  // 隊友先畫、整個人都用淡色：主角一定在最前面
  for (const it of mate?.items ?? []) it.shapes.forEach((q) => draw({ ...q, far: 0.85 }));
  // 揮臂、球飛過去的弧線：畫在人的後面
  g.fillStyle = p['fig-trim'];
  for (const q of trails(d, f)) g.fill(new Path2D(q));
  for (const it of body.items) it.shapes.forEach(draw);
  // 關節點：遠的那一側小一點、淡一點
  if (joints) for (const q of f.figs.slice(0, 1)) {
    const zm = (q.left_hip.z + q.right_hip.z) / 2, pts = [...(['left', 'right'] as const).flatMap((sd) => (['shoulder', 'elbow', 'hip', 'knee', 'ankle'] as const).map((n) => q[`${sd}_${n}`])), { x: (q.left_shoulder.x + q.right_shoulder.x) / 2, y: (q.left_shoulder.y + q.right_shoulder.y) / 2, z: zm }].sort((u, v) => v.z - u.z);
    for (const c of pts) { const away = c.z > zm + 0.06; g.globalAlpha = away ? 0.55 : 1; dot(c.x, c.y, away ? 0.017 : 0.023); g.fillStyle = p['fig-bg']; g.fill(); g.strokeStyle = p['fig-skin']; g.lineWidth = 0.013; g.stroke(); }
    g.globalAlpha = 1;
  }
  if (tb?.front) table();
  if (f.baton) line(f.baton[0], f.baton[1], p.baton, 0.05);
  if (ball) {
    const { x, y } = ball, r = radiusOf(d), kind = d.move.ballKind ?? 'bb';
    if (kind === 'sc') {
      const q = shuttlePaths(ball, f.aim ?? { x: 0, y: 1, z: 0 }, r), skirt = new Path2D(q.skirt), cork = new Path2D(q.cork);
      g.fillStyle = p['ball-sc']; g.fill(skirt); g.strokeStyle = p['ball-seam']; g.lineWidth = 0.008; g.stroke(new Path2D(q.ribs));
      g.fillStyle = p['ball-bb']; g.fill(cork); g.stroke(cork);
    } else {
    dot(x, y, r); g.fillStyle = p[`ball-${kind}`]; g.fill(); g.strokeStyle = p['ball-seam'];
    g.lineWidth = Math.min(0.01, r * 0.2); g.stroke(new Path2D(seamPath(kind, x, y, r)));
    g.lineWidth = Math.min(0.016, r * 0.25); dot(x, y, r); g.stroke();
    }
  }
  // 球飛得比畫面高：上緣畫一個小箭頭，看得出球在哪裡、還沒下來
  if (ball && scene.mate && ball.y < s.y0 - radiusOf(d)) {
    const x = ball.x, y = s.y0 + 0.07, r = 0.08;
    g.fillStyle = p['ball-vb']; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r, y + r * 1.2); g.lineTo(x - r, y + r * 1.2); g.closePath(); g.fill();
  }
  // 正在外旋、內旋：繞著手臂的箭頭慢慢畫出來，旁邊寫字
  const turns = (d.move.turns ?? []).filter((q) => f.t >= q.from && f.t <= q.to).map((q) => ({ q, a: turnArrow(f.figs[0], q.turn, Math.min(1, (f.t - q.from) / Math.min(160, (q.to - q.from) * 0.6))) }));
  for (const { a } of turns) {
    const arc = new Path2D(a.line), tip = new Path2D(a.tip);
    g.globalCompositeOperation = 'destination-out'; g.lineWidth = 0.075; g.stroke(arc); g.lineWidth = 0.045; g.stroke(tip); g.globalCompositeOperation = 'source-over';
    g.strokeStyle = g.fillStyle = p['fig-trim']; g.lineWidth = 0.034; g.stroke(arc); g.fill(tip);
  }
  g.restore();
  // 字不能跟著左右翻轉，所以放回原來的座標再寫
  const fs = tagSizeAt(s, k * shown), px = k * fs;
  for (const q of footTags(d, s, scene.mate, k * shown)) {
    const x0 = (w - s.w * k) / 2 + (q.x - s.x0) * k;
    g.save(); g.font = `700 ${q.size * k}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = p['fig-note'];
    g.fillText(q.word, mirror ? w - x0 : x0, (h - s.h * k) / 2 + (q.y - s.y0) * k); g.restore();
  }
  if (turns.length && px * shown >= 9) {
    g.save(); g.font = `800 ${px}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const { q } of turns) {
      const at = tagSpot(d, s, q, fs), x0 = (w - s.w * k) / 2 + (at.x - s.x0) * k, cx = mirror ? w - x0 : x0, cy = (h - s.h * k) / 2 + (at.y - s.y0) * k, tw = px * TAG_W, th = px * TAG_H;
      g.fillStyle = p['fig-trim']; g.beginPath(); g.roundRect(cx - tw / 2, cy - th / 2, tw, th, th / 2); g.fill();
      g.fillStyle = p['fig-ink']; g.fillText(TURN_NAME[q.turn[1]], cx, cy + px * 0.06);
    }
    g.restore();
  }
  if (!open) { g.save(); g.globalCompositeOperation = 'destination-over'; g.fillStyle = brandFill(g, p, w, h); g.fillRect(0, 0, w, h); g.restore(); }
}

/**
 * 「從上面看」的小圖：黃線是肩膀、淡藍線是髖部，中間塗的就是差幾度。畫面的左右照舊，離鏡頭近的在下面。
 * 鏡頭是平視的，繞著身體轉的動作從側面看不出來，所以另外畫。size = 畫布的邊長（像素）
 */
export function paintTop(g: CanvasRenderingContext2D, f: Figure, size: number, mirror: boolean): void {
  const p = palette(), c = size / 2, r = size * 0.47, flip = mirror ? -1 : 1;
  const way = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(-(b.z - a.z), (b.x - a.x) * flip);
  const hip = way(f.left_hip, f.right_hip), sh = way(f.left_shoulder, f.right_shoulder), diff = Math.atan2(Math.sin(sh - hip), Math.cos(sh - hip));
  const bar = (a: number, l: number, color: string) => { for (const [lw, col] of [[0.125, p['fig-ink']], [0.085, color]] as const) { g.strokeStyle = col; g.lineWidth = size * lw; g.beginPath(); g.moveTo(c - Math.cos(a) * l, c - Math.sin(a) * l); g.lineTo(c + Math.cos(a) * l, c + Math.sin(a) * l); g.stroke(); } };
  g.save(); g.clearRect(0, 0, size, size); g.lineCap = 'round';
  g.globalAlpha = 0.45; g.fillStyle = p['fig-ink']; g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 0.55; g.fillStyle = p['fig-trim'];
  for (const o of [0, Math.PI]) { g.beginPath(); g.moveTo(c, c); g.arc(c, c, r * 0.8, hip + o, hip + o + diff, diff < 0); g.closePath(); g.fill(); }
  g.globalAlpha = 1;
  bar(hip, r * 0.62, p['fig-note']); bar(sh, r * 0.82, p['fig-trim']);
  // 頭：鼻子那一邊是臉
  const nose = way({ x: (f.left_ear.x + f.right_ear.x) / 2, z: (f.left_ear.z + f.right_ear.z) / 2 }, f.nose), h = size * 0.115;
  g.fillStyle = p['fig-skin']; g.beginPath(); g.arc(c + Math.cos(nose) * h * 1.05, c + Math.sin(nose) * h * 1.05, h * 0.3, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(c, c, h, 0, Math.PI * 2); g.fill();
  g.fillStyle = p['fig-hair']; g.beginPath(); g.arc(c, c, h, nose + 1, nose - 1 + Math.PI * 2); g.closePath(); g.fill();
  g.restore();
}
