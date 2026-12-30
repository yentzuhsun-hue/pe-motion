// 負責：首頁卡片的圖（使用者給的四張以外的 24 個動作）：從標準示範的動畫挑最好認的一格，加上標誌那種黃色弧線，寫成 SVG。
//   網頁不載入這個檔案：scripts/cards.mjs 用它產生 public/brand/moves/*.svg，cardArt.test.ts 核對檔案和現在的火柴人一樣。
// 不負責：身體怎麼畫（figure.ts）、姿勢怎麼算（stdDemo.ts）。顏色只從 tokens.css 讀，這裡不寫色碼。
import { DEMO_MOVES } from './demoMoves';
import { bodyShapes, racketOf, seamPath, shuttlePaths, BALL_R, type Shape, type View } from './figure';
import { ALPHA, colorOf } from './figurePaint';
import { buildDemo, sceneOf, tableOf, type DemoFrame, type StdDemo } from './stdDemo';
import type { Palette } from './theme/theme';

/** 卡片圖的大小：和使用者給的四張一樣 */
const W = 600, H = 340;
/** 黃色弧線。path = 真的走過的路（毫秒）；ring = 繞著身體的一圈（轉體）、地上的一圈；sweep = 身體後面的一道弧，角度 0 在右邊、順時針；toBall = 像標誌那樣掃到球上：起點和兩個控制點離球多遠（卡片的點） */
type Arc = { path: 'hand' | 'racket' | 'ball' | 'baton'; from: number; to: number; wide?: number } | { ring: 'hips' | 'chest' | 'floor'; /** 前面往畫面右邊轉（省略 = 往左） */ right?: boolean } | { sweep: [number, number]; r?: [number, number]; at?: [number, number] } | { toBall: [[number, number], [number, number], [number, number]] };
interface Card { /** 哪一刻（毫秒）；沒寫就是這個動作的關鍵姿勢 */ t?: number; view?: View; arc?: Arc; /** 圖上不畫球 */ noBall?: boolean; /** 球畫在離左手多遠的地方（公尺）：真的位置太高，照著畫人會縮得很小 */ ballBy?: [number, number]; /** 人在卡片裡往右、往下移幾點 */ shift?: [number, number]; /** 最高幾點 */ tall?: number }

export const CARDS: Record<string, Card> = {
  squat: {}, lunge: {},
  pushup: { arc: { sweep: [196, 300], r: [235, 96], at: [-14, 0] } },
  plank: { arc: { sweep: [196, 300], r: [235, 96], at: [-14, 0] } },
  vertical_jump: { arc: { sweep: [140, 285], r: [125, 146] } },
  kinetic_chain: { t: 1500, tall: 296, shift: [0, -12], arc: { ring: 'hips', right: true } },
  twist_hips: { tall: 296, shift: [0, -12], arc: { ring: 'hips' } },
  twist_shoulders: { tall: 296, shift: [0, -12], arc: { ring: 'chest' } },
  bb_dribble: { t: 315, tall: 296, shift: [0, -12], arc: { path: 'ball', from: 120, to: 315 } },
  basketball_shot: { t: 1210, tall: 288, shift: [0, -4], arc: { toBall: [[-160, 130], [-160, 20], [-75, -50]] } },
  basketball_defense: { arc: { ring: 'floor' } },
  vb_approach_front: { t: 1250 },
  vb_approach_side: { t: 1240 },
  vb_set_height: { t: 1000, tall: 296, shift: [0, -12], arc: { path: 'ball', from: 930, to: 1000, wide: 18 } },
  volleyball_bump: { t: 1110, tall: 296, shift: [0, -12], arc: { path: 'ball', from: 1000, to: 1110, wide: 18 } },
  volleyball_set: { t: 880, tall: 282, shift: [-10, -2], arc: { toBall: [[190, 70], [170, -20], [80, -60]] } },
  vb_serve_under: { t: 1330, tall: 296, shift: [0, -12], arc: { path: 'hand', from: 950, to: 1330 } },
  vb_serve_over: { tall: 286, shift: [0, -4], arc: { toBall: [[-190, 120], [-170, 10], [-80, -45]] } },
  bs_pitch: { t: 1900, arc: { path: 'hand', from: 1710, to: 1900 } },
  bd_ready: { view: 'side', arc: { sweep: [198, 296] } },
  bd_clear: { t: 1500, tall: 286, shift: [0, -4], ballBy: [0.3, -0.35], arc: { toBall: [[-210, 120], [-190, 0], [-90, -50]] } },
  tt_ready: { view: 'side' },
  tt_forehand: { t: 1140, view: 'side', arc: { toBall: [[-250, 50], [-180, 130], [-60, 80]] } },
  relay_downsweep: { t: 2050, arc: { sweep: [198, 297], r: [230, 154] } },
  relay_upsweep: { t: 2050, arc: { sweep: [198, 297], r: [215, 154] } },
};

/** tokens.css 裡的顏色（第一次出現的，就是一般主題的） */
export function paletteFrom(css: string): Palette {
  const all: Record<string, string> = {};
  for (const m of css.matchAll(/--([\w-]+):\s*([^;]+);/g)) all[m[1]] ??= m[2].trim();
  const value = (k: string): string => { const m = /^var\(--([\w-]+)\)$/.exec(all[k] ?? ''); return m ? value(m[1]) : all[k] ?? ''; };
  return Object.fromEntries(Object.keys(all).map((k) => [k, value(k)])) as Palette;
}

const n = (v: number) => String(+v.toFixed(2)), n3 = (v: number) => String(+v.toFixed(3));
type P = { x: number; y: number };
/** 頭粗尾細的一條弧：ps 從尾巴到頭 */
function taper(ps: P[], wide: number): string {
  const L: string[] = [], R: string[] = [];
  ps.forEach((q, i) => {
    const a = ps[Math.max(0, i - 1)], b = ps[Math.min(ps.length - 1, i + 1)], m = Math.hypot(b.x - a.x, b.y - a.y) || 1, w = (wide / 2) * (i / (ps.length - 1)) ** 0.9;
    L.push(`${n(q.x - ((b.y - a.y) / m) * w)} ${n(q.y + ((b.x - a.x) / m) * w)}`); R.push(`${n(q.x + ((b.y - a.y) / m) * w)} ${n(q.y - ((b.x - a.x) / m) * w)}`);
  });
  // 粗的那一頭收成圓的
  return `M${L.join('L')}A${n(wide / 2)} ${n(wide / 2)} 0 0 0 ${R[R.length - 1]}L${R.reverse().slice(1).join('L')}Z`;
}
const ellipse = (c: P, rx: number, ry: number, a0: number, a1: number, k = 48): P[] => Array.from({ length: k + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / k) * Math.PI) / 180; return { x: c.x + Math.cos(a) * rx, y: c.y + Math.sin(a) * ry }; });

const FPS = 60, frameAt = (d: StdDemo, t: number): DemoFrame => d.frames[Math.max(0, Math.min(d.frames.length - 1, Math.round((t / 1000) * FPS)))];

export function cardSvg(id: string, p: Palette, card: Card = CARDS[id]): string {
  const m = DEMO_MOVES[id], d = buildDemo(m, card.view ?? m.view, FPS), f = frameAt(d, card.t ?? m.keyAt), racket = m.marks?.racket, bat = m.marks?.bat;
  const hand = f.figs[0].left_index, ball = card.noBall ? null : card.ballBy ? { x: hand.x + card.ballBy[0], y: hand.y + card.ballBy[1], z: hand.z } : sceneOf(d, f).ball, kind = m.ballKind ?? 'bb', r = m.ballR ?? BALL_R[kind];
  const body = bodyShapes(f.figs, undefined, { racket, bat, glove: m.marks?.glove }), table = tableOf(d);
  // 人、球、拍子佔的範圍（公尺）→ 在卡片裡放多大、放哪裡
  const pts = body.bones.flatMap(({ a, b, w }) => [a, b].flatMap((q) => [{ x: q.x - w / 2, y: q.y - w / 2 }, { x: q.x + w / 2, y: q.y + w / 2 }]));
  if (ball) pts.push({ x: ball.x - r, y: ball.y - r }, { x: ball.x + r, y: ball.y + r });
  const x0 = Math.min(...pts.map((q) => q.x)), x1 = Math.max(...pts.map((q) => q.x)), y0 = Math.min(...pts.map((q) => q.y)), y1 = Math.max(...pts.map((q) => q.y));
  const k = Math.min((card.tall ?? 264) / (y1 - y0), 470 / (x1 - x0), 215), [sx, sy] = card.shift ?? [0, 0], ox = W / 2 + sx - ((x0 + x1) / 2) * k, oy = H / 2 + 14 + sy - ((y0 + y1) / 2) * k;
  const at = (q: P): P => ({ x: ox + q.x * k, y: oy + q.y * k }), box = { x: W / 2 + sx, y: H / 2 + 14 + sy, w: (x1 - x0) * k, h: (y1 - y0) * k };

  let behind = '', front = '';
  const arc = card.arc ?? { sweep: [198, 312] as [number, number] }, yellow = (path: string) => `<path d="${path}" fill="${p['fig-trim']}"/>`;
  if ('path' in arc) {
    const ps: P[] = [];
    for (let t = arc.from; t <= arc.to + 1; t += 1000 / FPS) {
      const q = frameAt(d, t), s = arc.path === 'ball' ? sceneOf(d, q).ball : arc.path === 'racket' ? racketOf(q.figs[0], racket!, bat).c : arc.path === 'baton' ? { x: (q.baton![0].x + q.baton![1].x) / 2, y: (q.baton![0].y + q.baton![1].y) / 2 } : q.figs[0].right_index;
      if (s) ps.push(at(s));
    }
    // 兩格中間補點（Catmull–Rom），弧線才順
    const c: P[] = [];
    for (let i = 0; i < ps.length - 1; i++) { const a = ps[Math.max(0, i - 1)], b = ps[i], e = ps[i + 1], g = ps[Math.min(ps.length - 1, i + 2)], mix = (u: number, q0: number, q1: number, q2: number, q3: number) => q1 + 0.5 * u * (q2 - q0 + u * (2 * q0 - 5 * q1 + 4 * q2 - q3 + u * (3 * (q1 - q2) + q3 - q0))); for (let u = 0; u < 1; u += 0.25) c.push({ x: mix(u, a.x, b.x, e.x, g.x), y: mix(u, a.y, b.y, e.y, g.y) }); }
    c.push(ps[ps.length - 1]);
    behind = yellow(taper(c, arc.wide ?? 15));
  } else if ('toBall' in arc) {
    const e = at(ball!), [a, b, c] = arc.toBall.map(([x, y]) => ({ x: e.x + x, y: e.y + y }));
    behind = yellow(taper(Array.from({ length: 49 }, (_, i) => { const u = i / 48, w = 1 - u, z = (k: 'x' | 'y') => w ** 3 * a[k] + 3 * w * w * u * b[k] + 3 * w * u * u * c[k] + u ** 3 * e[k]; return { x: z('x'), y: z('y') }; }), 14));
  } else if ('ring' in arc) {
    // 繞著身體的一圈：後半圈在人的後面，前半圈在人的前面。轉體的在前面加箭頭；地上的那一圈都在腳的後面
    const g = f.figs[0], chest = arc.ring === 'chest', floor = arc.ring === 'floor', [a, b] = chest ? [g.left_shoulder, g.right_shoulder] : [g.left_hip, g.right_hip];
    const c = at({ x: (a.x + b.x) / 2, y: floor ? -0.03 : (a.y + b.y) / 2 + (chest ? 0.1 : -0.02) }), [rx, ry] = floor ? [box.w / 2 + 46, 26] : [0.44 * k, 0.12 * k], ring = ellipse(c, rx, ry, floor ? 20 : arc.right ? 325 : 215, floor ? 330 : arc.right ? 40 : 500, 96);
    if (floor) behind = yellow(taper(ring, 13));
    else {
      const e = ring[ring.length - 1], o = ring[ring.length - 6], m = Math.hypot(e.x - o.x, e.y - o.y), ux = (e.x - o.x) / m, uy = (e.y - o.y) / m, whole = taper(ring, 14), tip = `M${n(e.x + ux * 24)} ${n(e.y + uy * 24)}L${n(e.x - uy * 17)} ${n(e.y + ux * 17)}L${n(e.x + uy * 17)} ${n(e.y - ux * 17)}Z`;
      behind = yellow(whole);
      // 前半圈：從右邊繞到前面。底色描一圈邊，和衣服分得開
      front = `<clipPath id="f"><rect y="${n(c.y)}" width="${W}" height="${H}"/></clipPath><g clip-path="url(#f)" stroke="${p['fig-ink']}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"><path d="${whole}" fill="${p['fig-trim']}"/></g><path d="${tip}" fill="${p['fig-trim']}" stroke="${p['fig-ink']}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"/>`;
    }
  } else {
    const [rx, ry] = arc.r ?? [box.w / 2 + 40, box.h / 2 + 22], [dx, dy] = arc.at ?? [0, 0];
    behind = yellow(taper(ellipse({ x: box.x + dx, y: box.y + dy }, rx, ry, ...arc.sweep), 15));
  }

  const draw = (q: Shape): string => {
    const cls = q.cls.split(' ')[0], gap = cls === 'pf-gap', c = gap ? 'url(#g)' : colorOf(q, p), only = q.cls.includes('pf-ln') || cls === 'pf-string', a = ALPHA[cls] ?? 1, head = cls === 'pf-prop-head';
    if (!('d' in q)) return `<circle cx="${n3(q.c.x)}" cy="${n3(q.c.y)}" r="${n3(q.r)}" fill="${c}"/>`;
    const line = q.sw ? ` stroke="${head ? p['fig-skin'] : c}" stroke-width="${n3(q.sw)}"` : '';
    return `<path d="${q.d}" fill="${only ? 'none' : c}"${line}${a < 1 ? (head ? ` fill-opacity="${a}"` : ` opacity="${a}"`) : ''}/>`;
  };
  const line = (a: P, b: P, c: string, w: number) => `<path d="M${n3(a.x)} ${n3(a.y)}L${n3(b.x)} ${n3(b.y)}" stroke="${c}" stroke-width="${w}"/>`;
  const desk = table ? `<g${table.front ? ' opacity="0.5"' : ''}>${table.legs.map((x) => line({ x, y: 0 }, { x, y: table.y }, p['fig-line'], 0.03)).join('')}${line({ x: table.x0, y: table.y + 0.015 }, { x: table.x1, y: table.y + 0.015 }, p['fig-note'], 0.035)}</g>` : '';
  let toy = f.baton ? line(f.baton[0], f.baton[1], p.baton, 0.05) : '';
  if (ball && kind === 'sc') { const q = shuttlePaths({ ...ball }, f.aim ?? { x: 0, y: 1, z: 0 }, r * 1.6), s = p['ball-seam']; toy += `<path d="${q.skirt}" fill="${p['ball-sc']}"/><path d="${q.ribs}" stroke="${s}" stroke-width="0.008"/><path d="${q.cork}" fill="${p['ball-bb']}" stroke="${s}" stroke-width="0.008"/>`; }
  else if (ball) toy += `<circle cx="${n3(ball.x)}" cy="${n3(ball.y)}" r="${r}" fill="${p[`ball-${kind}`]}" stroke="${p['ball-seam']}" stroke-width="${n3(Math.min(0.016, r * 0.25))}"/><path d="${seamPath(kind, ball.x, ball.y, r)}" stroke="${p['ball-seam']}" stroke-width="${n3(Math.min(0.01, r * 0.2))}"/>`;

  // 手腳之間的縫用底色填：同一個漸層，換成公尺的座標，才看不出是補上去的
  const stops = `<stop stop-color="${p['fig-bg-a']}"/><stop offset=".55" stop-color="${p['fig-bg']}"/><stop offset="1" stop-color="${p['fig-bg-b']}"/>`, fit = (a: number, b: number, e: number, c: number) => `gradientTransform="matrix(${n3(a)} 0 0 ${n3(b)} ${n3(e)} ${n3(c)})"`;
  const grad = (name: string, t: string) => `<linearGradient id="${name}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="1" ${t}>${stops}</linearGradient>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${grad('h', fit(W, H, 0, 0))}${grad('g', fit(W / k, H / k, -ox / k, -oy / k))}</defs><rect width="${W}" height="${H}" fill="url(#h)"/>${behind}`
    + `<g transform="matrix(${n3(k)} 0 0 ${n3(k)} ${n(ox)} ${n(oy)})" fill="none" stroke-linecap="round" stroke-linejoin="round">${table?.front ? '' : desk}${body.items.map((it) => it.shapes.map(draw).join('')).join('')}${table?.front ? desk : ''}${toy}</g>${front}</svg>\n`;
}
