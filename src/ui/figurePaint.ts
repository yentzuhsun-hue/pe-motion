// 負責：把標準示範的一幀畫在畫布上（地面、影子、火柴人、球、球拍、接力棒）。身體的形狀和「怎麼做」的說明圖是同一套（figure.ts 的 bodyShapes）。
// 不負責：姿勢怎麼算（stdDemo.ts）、播放（demoPlayer.ts、analysis.ts）。顏色只從 tokens.css 讀，這裡不寫色碼。
import { BALL_R, bodyShapes, seamPath, segDist, shuttlePaths, TURN_NAME, turnArrow, type Shape } from './figure';
import { netOf, sceneOf, tableOf, type DemoFrame, type Stage, type StdDemo } from './stdDemo';
import { palette, type Palette } from './theme/theme';

/** 兩個顏色混在一起：a 佔 pct%（tokens.css 的顏色都是 #rrggbb）。讀不懂就用 a */
export function mix(a: string, b: string, pct: number): string {
  const parse = (c: string) => { const m = /^#([0-9a-f]{6})$/i.exec(c.trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
  const x = parse(a), y = parse(b);
  return x && y ? `#${x.map((v, i) => Math.round((v * pct + y[i] * (100 - pct)) / 100).toString(16).padStart(2, '0')).join('')}` : a;
}

/** 每一塊是什麼顏色（和 styles.css 的 .pf-* 一樣） */
const WEAR = { 'pf-mitt': 'mitt', 'pf-mitt-web': 'mitt-web', 'pf-mitt-seam': 'mitt-web', 'pf-bat-fore': 'bat-fore', 'pf-bat-back': 'bat-back', 'pf-palm': 'fig-palm', 'pf-hair': 'fig-hair', 'pf-shirt': 'fig-shirt', 'pf-shorts': 'fig-shorts', 'pf-shoe': 'fig-shoe' } as const;
function colorOf(q: Shape, p: Palette): string {
  if (q.cls.startsWith('pf-prop') || q.cls === 'pf-string') return p.muted;
  if (q.cls.startsWith('pf-gap')) return p['surface-2'];
  const c = p[WEAR[q.cls.split(' ')[0] as keyof typeof WEAR] ?? 'fig-skin'];
  // 遠的那一側：往底色靠，越遠越淡
  return q.far ? mix(c, p['surface-2'], 100 - (q.cls.startsWith('pf-mitt') ? 30 : 58) * q.far) : c; // 手套淡一點點就好：太淡就認不出是手套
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
    for (const bn of bones) { for (const q of pts) clear = Math.min(clear, segDist(q, bn.a, bn.b) - bn.w / 2); if (clear * 60 - near <= top) break; }
    const score = clear * 60 - near;
    if (score > top) { top = score; best = { x, y }; }
  }
  known.set(key, best);
  return best;
}

/** 畫一幀。畫布已經是 w × h；mirror = 左右翻轉（慣用左手、或要和學生同方向）；shown = 畫布在螢幕上縮成幾倍（字太小就不寫） */
export function paintDemo(g: CanvasRenderingContext2D, f: DemoFrame, d: StdDemo, s: Stage, w: number, h: number, mirror: boolean, shown = 1, joints = false): void {
  const p = palette(), k = Math.min(w / s.w, h / s.h);
  g.save();
  g.fillStyle = p['surface-2']; g.fillRect(0, 0, w, h);
  if (mirror) { g.translate(w, 0); g.scale(-1, 1); }
  // 公尺 → 像素；範圍比畫布窄（高）時放在中間
  g.translate((w - s.w * k) / 2 - s.x0 * k, (h - s.h * k) / 2 - s.y0 * k); g.scale(k, k);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const line = (a: { x: number; y: number }, b: { x: number; y: number }, color: string, lw: number) => { g.strokeStyle = color; g.lineWidth = lw; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); };
  const dot = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); };
  line({ x: s.x0 + 0.1, y: 0 }, { x: s.x0 + s.w - 0.1, y: 0 }, p['line-2'], 0.02);
  const v = d.move.second?.follow ?? d.move.follow;
  if (v) {
    // 鏡頭跟著跑：地上的記號往後退，看得出人在往前跑
    const gap = 1, off = ((v * Math.cos((d.yaw * Math.PI) / 180) * f.t) / 1000) % gap;
    for (let x = Math.ceil(s.x0 / gap) * gap - off; x < s.x0 + s.w; x += gap) if (x > s.x0 + 0.15) line({ x, y: 0.05 }, { x: x - 0.12, y: 0.05 }, p['line-2'], 0.025);
  }
  const body = bodyShapes(f.figs, undefined, { racket: d.move.marks?.racket, bat: d.move.marks?.bat, glove: d.move.marks?.glove }), scene = sceneOf(d, f), ball = scene.ball, mate = scene.mate ? bodyShapes([scene.mate]) : null, net = netOf(d);
  const footY = scene.mate ? Math.max(scene.mate.left_heel.y, scene.mate.right_heel.y) : 0;
  g.globalAlpha = 0.09; g.fillStyle = p.text;
  for (const q of mate?.shadows ?? []) { g.beginPath(); g.ellipse(q.cx, footY, q.rx, 0.035, 0, 0, Math.PI * 2); g.fill(); }
  for (const q of body.shadows) { g.beginPath(); g.ellipse(q.cx, 0, q.rx, 0.035, 0, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 1;
  const draw = (q: Shape) => {
    const c = colorOf(q, p);
    g.fillStyle = c;
    if ('d' in q) {
      const path = new Path2D(q.d);
      // 拍面、拍線：半透明，看得到後面的東西
      if (q.cls === 'pf-prop-head') g.globalAlpha = 0.16;
      g.fill(path); g.globalAlpha = q.cls === 'pf-string' ? 0.55 : 1;
      if (q.sw) { g.strokeStyle = c; g.lineWidth = q.sw; g.stroke(path); g.globalAlpha = 1; }
    } else { dot(q.c.x, q.c.y, q.r); g.fill(); }
  };
  if (net) {
    g.globalAlpha = 0.1; g.fillStyle = p.text; g.beginPath(); g.moveTo(net.top[0].x, net.top[0].y); g.lineTo(net.top[1].x, net.top[1].y); g.lineTo(net.low[1].x, net.low[1].y); g.lineTo(net.low[0].x, net.low[0].y); g.closePath(); g.fill();
    g.globalAlpha = 1; line(net.top[0], net.top[1], p.muted, 0.045); line(net.low[0], net.low[1], p['line-2'], 0.02);
    // 從側面看，球網只剩一條線：把柱子也畫出來
    if (Math.abs(net.top[0].x - net.top[1].x) < 0.5) line(net.foot, net.head, p.muted, 0.045);
  }
  // 桌球桌：在人和鏡頭中間時（正面看）最後才畫，畫得淡一點，看得到後面的腿
  const tb = tableOf(d), table = () => { if (!tb) return; g.globalAlpha = tb.front ? 0.5 : 1; for (const x of tb.legs) line({ x, y: 0 }, { x, y: tb.y }, p['line-2'], 0.03); line({ x: tb.x0, y: tb.y + 0.015 }, { x: tb.x1, y: tb.y + 0.015 }, p.muted, 0.035); g.globalAlpha = 1; };
  if (!tb?.front) table();
  // 隊友先畫、整個人都用淡色：主角一定在最前面
  for (const it of mate?.items ?? []) it.shapes.forEach((q) => draw({ ...q, far: 0.85 }));
  for (const it of body.items) it.shapes.forEach(draw);
  // 關節點：遠的那一側小一點、淡一點
  if (joints) for (const q of f.figs.slice(0, 1)) {
    const zm = (q.left_hip.z + q.right_hip.z) / 2, pts = [...(['left', 'right'] as const).flatMap((sd) => (['shoulder', 'elbow', 'hip', 'knee', 'ankle'] as const).map((n) => q[`${sd}_${n}`])), { x: (q.left_shoulder.x + q.right_shoulder.x) / 2, y: (q.left_shoulder.y + q.right_shoulder.y) / 2, z: zm }].sort((u, v) => v.z - u.z);
    for (const c of pts) { const away = c.z > zm + 0.06; g.globalAlpha = away ? 0.55 : 1; dot(c.x, c.y, away ? 0.017 : 0.023); g.fillStyle = p.surface; g.fill(); g.strokeStyle = p.primary; g.lineWidth = 0.013; g.stroke(); }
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
    g.fillStyle = p.text; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r, y + r * 1.2); g.lineTo(x - r, y + r * 1.2); g.closePath(); g.fill();
  }
  // 正在外旋、內旋：繞著手臂的箭頭慢慢畫出來，旁邊寫字
  const turns = (d.move.turns ?? []).filter((q) => f.t >= q.from && f.t <= q.to).map((q) => ({ q, a: turnArrow(f.figs[0], q.turn, Math.min(1, (f.t - q.from) / Math.min(160, (q.to - q.from) * 0.6))) }));
  for (const { a } of turns) {
    const arc = new Path2D(a.line), tip = new Path2D(a.tip);
    g.strokeStyle = g.fillStyle = p['surface-2']; g.lineWidth = 0.075; g.stroke(arc); g.lineWidth = 0.045; g.stroke(tip);
    g.strokeStyle = g.fillStyle = p.primary; g.lineWidth = 0.034; g.stroke(arc); g.fill(tip);
  }
  g.restore();
  // 字不能跟著左右翻轉，所以放回原來的座標再寫
  const fs = tagSizeAt(s, k * shown), px = k * fs;
  for (const q of footTags(d, s, scene.mate, k * shown)) {
    const x0 = (w - s.w * k) / 2 + (q.x - s.x0) * k;
    g.save(); g.font = `700 ${q.size * k}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = p.muted;
    g.fillText(q.word, mirror ? w - x0 : x0, (h - s.h * k) / 2 + (q.y - s.y0) * k); g.restore();
  }
  if (turns.length && px * shown >= 9) {
    g.save(); g.font = `800 ${px}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const { q } of turns) {
      const at = tagSpot(d, s, q, fs), x0 = (w - s.w * k) / 2 + (at.x - s.x0) * k, cx = mirror ? w - x0 : x0, cy = (h - s.h * k) / 2 + (at.y - s.y0) * k, tw = px * TAG_W, th = px * TAG_H;
      g.fillStyle = p.primary; g.beginPath(); g.roundRect(cx - tw / 2, cy - th / 2, tw, th, th / 2); g.fill();
      g.fillStyle = p['primary-ink']; g.fillText(TURN_NAME[q.turn[1]], cx, cy + px * 0.06);
    }
    g.restore();
  }
}
