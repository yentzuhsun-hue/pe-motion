// 負責：把標準示範的一幀畫在畫布上（地面、影子、火柴人、球、球拍、接力棒）。身體的形狀和「怎麼做」的說明圖是同一套（figure.ts 的 bodyShapes）。
// 不負責：姿勢怎麼算（stdDemo.ts）、播放（demoPlayer.ts、analysis.ts）。顏色只從 tokens.css 讀，這裡不寫色碼。
import { bodyShapes, racketPts, type Shape } from './figure';
import type { DemoFrame, Stage, StdDemo } from './stdDemo';
import { palette, type Palette } from './theme/theme';

/** 兩個顏色混在一起：a 佔 pct%（tokens.css 的顏色都是 #rrggbb）。讀不懂就用 a */
export function mix(a: string, b: string, pct: number): string {
  const parse = (c: string) => { const m = /^#([0-9a-f]{6})$/i.exec(c.trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
  const x = parse(a), y = parse(b);
  return x && y ? `#${x.map((v, i) => Math.round((v * pct + y[i] * (100 - pct)) / 100).toString(16).padStart(2, '0')).join('')}` : a;
}

function colorOf(q: Shape, p: Palette): string {
  if (q.cls.startsWith('pf-gap')) return p['surface-2'];
  return q.far ? mix(p.text, p['surface-2'], 100 - 68 * q.far) : p.text;
}

/** 畫一幀。畫布已經是 w × h；mirror = 左右翻轉（慣用左手、或要和學生同方向） */
export function paintDemo(g: CanvasRenderingContext2D, f: DemoFrame, d: StdDemo, s: Stage, w: number, h: number, mirror: boolean): void {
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
  const body = bodyShapes(f.figs);
  g.globalAlpha = 0.09; g.fillStyle = p.text;
  for (const q of body.shadows) { g.beginPath(); g.ellipse(q.cx, 0, q.rx, 0.035, 0, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 1;
  const draw = (q: Shape) => {
    const c = colorOf(q, p);
    g.fillStyle = c;
    if ('d' in q) {
      const path = new Path2D(q.d);
      g.fill(path);
      if (q.sw) { g.strokeStyle = c; g.lineWidth = q.sw; g.stroke(path); }
    } else { dot(q.c.x, q.c.y, q.r); g.fill(); }
  };
  for (const it of body.items) it.shapes.forEach(draw);
  if (d.move.marks?.racket) {
    for (const fig of f.figs) {
      const [wr, tip, c] = racketPts(fig, d.move.marks.racket);
      line(wr, tip, p.muted, 0.03);
      g.beginPath(); g.ellipse(c.x, c.y, 0.075, 0.105, Math.atan2(c.y - wr.y, c.x - wr.x) - Math.PI / 2, 0, Math.PI * 2);
      g.globalAlpha = 0.14; g.fillStyle = p.muted; g.fill(); g.globalAlpha = 1; g.strokeStyle = p.muted; g.lineWidth = 0.022; g.stroke();
    }
  }
  if (f.baton) line(f.baton[0], f.baton[1], p['c-bb'], 0.05);
  if (f.ball) {
    const { x, y } = f.ball, r = 0.11, edge = mix(p['c-bb'], p.text, 60);
    dot(x, y, r); g.fillStyle = mix(p['c-bb'], p.surface, 85); g.fill(); g.strokeStyle = edge; g.lineWidth = 0.018; g.stroke();
    g.globalAlpha = 0.7; line({ x: x - r, y }, { x: x + r, y }, edge, 0.012); line({ x, y: y - r }, { x, y: y + r }, edge, 0.012); g.globalAlpha = 1;
  }
  g.restore();
}
