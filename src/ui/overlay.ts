// 負責：Canvas 疊圖——畫鏡頭畫面（或「只看骨架」的底色）、骨架、要修正的部位、對位取景框。
// 不負責：文字與數值（DOM，見 app.ts）、顏色定義（tokens.css；這裡透過 theme.ts 讀取，不寫色碼）。
//
// 骨架樣式：骨線、關節點都是白色；要修正的部位琥珀黃、加粗，關節多一圈；安全問題紅色，關節換成驚嘆號。不發光。
// 角度扇形（angleArc.ts）：藍色扇形 = 目標範圍，一條線 = 目前幾度，旁邊一張小卡寫度數與目標。

import { CONFIG } from '../config';
import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_INDEX, SKELETON, type LandmarkName } from '../pose/landmarks';
import type { Tone } from '../coach/coach';
import { inRange } from '../rules/engine';
import { correction, rayAt, targetText, type AngleArc } from './angleArc';
import { palette, type Palette } from './theme/theme';
import type { EdgeHits, Placement } from '../pose/calibration';

/** 畫在影像上的顏色：每組主題都一樣（影像不會跟著主題變亮變暗） */
function toneColor(t: Tone, p: Palette): string {
  return { safety: p['ov-alert'], form: p['ov-fix'], polish: p['ov-fix'], good: p['ov-ok'], info: p['ov-info'] }[t];
}

/** mid_x / best_x / dom_x / off_x 這類虛擬點展開成實際的點 */
function expandParts(parts: string[], hand: 'right' | 'left'): Set<LandmarkName> {
  const out = new Set<LandmarkName>();
  const other = hand === 'right' ? 'left' : 'right';
  for (const p of parts) {
    const m = /^(mid|best|dom|off)_(.+)$/.exec(p);
    if (!m) { out.add(p as LandmarkName); continue; }
    if (m[1] === 'dom') out.add(`${hand}_${m[2]}` as LandmarkName);
    else if (m[1] === 'off') out.add(`${other}_${m[2]}` as LandmarkName);
    else { out.add(`left_${m[2]}` as LandmarkName); out.add(`right_${m[2]}` as LandmarkName); }
  }
  return out;
}

export interface DrawOptions {
  mirror: boolean;
  skeletonOnly: boolean;
  minVisibility: number;
  highlight: string[];
  highlightTone: Tone;
  hand: 'right' | 'left';
  showGuide: boolean;
  guide: 'tall' | 'wide';
  guideReady: boolean;
  /** 取景框（站著的）上緣，0–1；上面留給指示 */
  guideTop?: number;
  /** 多人時其他人的骨架（不套用變色，只畫出來讓老師看得到有追到） */
  others?: PosePoint[][];
  /** 偵測到的球（正規化座標） */
  ball?: { x: number; y: number; r: number } | null;
  /** 重播時要畫的畫面：undefined = 即時鏡頭；null = 沒有畫面（只看骨架、或還在解碼），畫底色 */
  source?: CanvasImageSource | null;
  /** 骨架上的角度扇形 */
  arcs?: AngleArc[];
  /** 畫布大小；省略 = 影片大小（片段用自己的大小） */
  size?: { w: number; h: number };
  /** 對位時的站位指引：身體貼到的邊畫一條琥珀黃粗線、左右移動畫箭頭（座標已經是顯示的方向） */
  placement?: { cue: Placement | null; edges: EdgeHits; center: { x: number; y: number } } | null;
}

interface Box2 { x: number; y: number; w: number; h: number }

export class Overlay {
  private ctx: CanvasRenderingContext2D;
  /** 畫布在螢幕上的大小（CSS 像素）：手機直放看橫的影片時，影像被縮得很小，字和箭頭要跟著放大才看得清楚 */
  private css = { w: 0, h: 0 };
  constructor(private canvas: HTMLCanvasElement, private video: HTMLVideoElement | null = null) {
    this.ctx = canvas.getContext('2d')!;
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(([e]) => { this.css = { w: e.contentRect.width, h: e.contentRect.height }; }).observe(canvas);
  }

  /**
   * 「跟著人放大」的倍數（autoFrame.ts，用 CSS transform 放大整張畫布）。
   * 線寬、字的大小要除掉這個倍數：放大時人變大，但骨架線、度數小卡在螢幕上的大小不變。
   */
  zoom = 1;

  /** 畫布 1 像素在螢幕上是幾個 CSS 像素（還沒算放大）。畫布用 object-fit: contain：寬、高兩個比例裡小的那個 */
  private cssRatio(h: number): number {
    const w = this.canvas.width || 1;
    return this.css.h > 0 ? Math.min(this.css.w / w, this.css.h / h) : 1;
  }

  /**
   * 字、箭頭用的比例：平常跟著影片高度（scale），但在螢幕上縮太小時放大，
   * 讓度數小卡的大字至少 16 個 CSS 像素（26 × ui × 螢幕比例 ≥ 16）。
   */
  private uiScale(h: number, scale: number): number {
    return Math.max(scale, 16 / 26 / this.cssRatio(h)) / this.zoom;
  }

  /**
   * 骨架線、關節點、取景框的比例：螢幕上骨線至少約 3.6 個 CSS 像素（4 × 0.9）、關節點半徑至少約 4 個。
   * 手機直放看橫的影像時，以前骨線只剩 1 個多像素，幾乎看不到。
   */
  private boneScale(h: number, scale: number): number {
    return Math.max(scale, 0.9 / this.cssRatio(h)) / this.zoom;
  }

  draw(pose: PosePoint[] | null, o: DrawOptions): void {
    const { canvas, ctx, video } = this;
    const p = palette();
    const w = o.size?.w || video?.videoWidth || 1280, h = o.size?.h || video?.videoHeight || 720;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const scale = h / 720;

    ctx.save();
    if (o.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    const img = o.source === undefined ? video : o.source;
    if (o.skeletonOnly || !img) {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
      g.addColorStop(0, p['skeleton-bg-a']); g.addColorStop(1, p['skeleton-bg-b']);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    } else {
      ctx.drawImage(img, 0, 0, w, h);
      ctx.fillStyle = p['video-dim']; ctx.fillRect(0, 0, w, h);
    }
    const bs = this.boneScale(h, scale);
    if (o.showGuide) this.drawGuide(w, h, bs, o.guide, o.guideReady, p, o.guideTop ?? 0.14);
    for (const other of o.others ?? []) this.drawSkeleton(other, w, h, bs, { ...o, highlight: [] }, p);
    if (pose) this.drawSkeleton(pose, w, h, bs, o, p);
    if (o.ball) {
      ctx.beginPath();
      ctx.arc(o.ball.x * w, o.ball.y * h, Math.max(6 * bs, o.ball.r * w), 0, Math.PI * 2);
      ctx.lineWidth = 3 * bs; ctx.strokeStyle = p['ov-info']; ctx.stroke();
    }
    const ui = this.uiScale(h, scale);
    for (const a of o.arcs ?? []) this.drawArc(a, bs, p, ui);
    ctx.restore();
    // 文字不能跟著鏡像翻轉：在翻轉之外畫，位置自己換算；幾張小卡互相避開
    const placed: Box2[] = [];
    for (const a of o.arcs ?? []) this.drawArcLabel(a, ui, p, o.mirror ? w : null, placed);
    if (o.placement) this.drawPlacement(o.placement, w, h, ui, p);
  }

  /**
   * 站位指引（在鏡像之外畫，座標已經是顯示的方向）：
   * 身體貼到的那一邊畫一條琥珀黃粗線（「腳被切掉」一看就懂）；要往左右移時，在身體旁邊畫一個大箭頭。
   */
  private drawPlacement(pl: NonNullable<DrawOptions['placement']>, w: number, h: number, scale: number, p: Palette): void {
    const { ctx } = this;
    const t = 10 * scale;
    ctx.save();
    ctx.fillStyle = p['ov-fix'];
    ctx.globalAlpha = 0.9;
    if (pl.edges.top) ctx.fillRect(0, 0, w, t);
    if (pl.edges.bottom) ctx.fillRect(0, h - t, w, t);
    if (pl.edges.left) ctx.fillRect(0, 0, t, h);
    if (pl.edges.right) ctx.fillRect(w - t, 0, t, h);
    ctx.globalAlpha = 1;
    if (pl.cue === 'left' || pl.cue === 'right') {
      const dir = pl.cue === 'right' ? 1 : -1;
      const L = 0.12 * h, head = 0.06 * h;
      // 箭頭從身體旁邊往要移的方向指，留在畫面裡
      const cy = Math.min(h - head * 2, Math.max(head * 2, pl.center.y * h));
      const x0 = Math.min(w - L - head * 2, Math.max(L + head * 2, pl.center.x * w + dir * 0.12 * h));
      const x1 = x0 + dir * L;
      const shape = () => {
        ctx.beginPath();
        ctx.moveTo(x0, cy); ctx.lineTo(x1, cy);
        ctx.moveTo(x1 - dir * head, cy - head); ctx.lineTo(x1, cy); ctx.lineTo(x1 - dir * head, cy + head);
      };
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.lineWidth = 22 * scale; ctx.strokeStyle = p['bone-outline']; shape(); ctx.stroke();
      ctx.lineWidth = 13 * scale; ctx.strokeStyle = p['ov-info']; shape(); ctx.stroke();
    }
    ctx.restore();
  }

  /** 停相機、清掉片段時：畫面上不留任何影像 */
  clear(): void { this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); }

  /** 扇形半徑：跟著骨頭長度，但人在畫面上很小時也至少有畫面高的 7%，太大時最多 15% */
  private arcRadius(a: AngleArc, ui = 0): number {
    const h = this.canvas.height;
    // 螢幕上縮很小時，扇形至少約 21 個 CSS 像素（34 × ui），箭頭才看得到
    return Math.min(Math.max(0.15 * h, 34 * ui), Math.max(0.07 * h, 34 * ui, a.r));
  }

  /** 扇形本身（在鏡像翻轉之內畫，和骨架同一個座標） */
  private drawArc(a: AngleArc, scale: number, p: Palette, ui = scale): void {
    const { ctx } = this;
    const r = this.arcRadius(a, ui);
    const ok = !a.range || inRange(a.value, a.range);
    const cur = ok ? p['ov-ok'] : a.goal ? p['ov-info'] : toneColor(a.tone, p);
    ctx.save();
    ctx.lineCap = 'round';
    // 目標範圍：藍色扇形
    if (a.range) {
      const a0 = rayAt(a, a.range[0] ?? 0), a1 = rayAt(a, a.range[1] ?? 180);
      ctx.beginPath(); ctx.moveTo(a.vx, a.vy); ctx.arc(a.vx, a.vy, r, a0, a1, a.sign < 0); ctx.closePath();
      ctx.globalAlpha = 0.34; ctx.fillStyle = p['ov-ok']; ctx.fill();
      ctx.globalAlpha = 0.9; ctx.lineWidth = 2 * scale; ctx.strokeStyle = p['ov-ok']; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // 和垂直線比的角度：畫一條虛線當起點
    if (a.ref === -Math.PI / 2) {
      ctx.setLineDash([6 * scale, 6 * scale]);
      ctx.lineWidth = 2.5 * scale; ctx.strokeStyle = p['bone-outline'];
      ctx.beginPath(); ctx.moveTo(a.vx, a.vy); ctx.lineTo(a.vx, a.vy - r * 1.3); ctx.stroke();
      ctx.lineWidth = 1.5 * scale; ctx.strokeStyle = p.joint; ctx.stroke();
      ctx.setLineDash([]);
    }
    // 從起點轉到目前角度的小弧線
    const end = rayAt(a, a.value);
    ctx.lineWidth = 3 * scale; ctx.strokeStyle = cur;
    ctx.beginPath(); ctx.arc(a.vx, a.vy, r * 0.5, a.ref, end, a.sign < 0); ctx.stroke();
    // 目前角度的線：先描邊再上色，亮底暗底都看得到
    const ex = a.vx + Math.cos(end) * r * 1.3, ey = a.vy + Math.sin(end) * r * 1.3;
    ctx.lineWidth = 8 * scale; ctx.strokeStyle = p['bone-outline'];
    ctx.beginPath(); ctx.moveTo(a.vx, a.vy); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.lineWidth = 4.5 * scale; ctx.strokeStyle = cur; ctx.stroke();
    if (a.arrow) this.drawCorrection(a, r, ui, p);
    ctx.restore();
  }

  /**
   * 修正方向的箭頭：在扇形外圈，從目前角度沿著弧線指向目標範圍（「再彎一點」「站直一點」看箭頭就懂）。
   * 已經在範圍內就不畫。和扇形同一個座標系（鏡像時跟著翻）。
   */
  private drawCorrection(a: AngleArc, r: number, scale: number, p: Palette): void {
    const d = correction(a.value, a.range);
    if (!d) return;
    const { ctx } = this;
    // 差一點點時箭頭也至少畫 25 度長，方向才看得出來（箭頭是「往哪邊」，不是「差幾度」；差幾度看小卡）
    const sweep = Math.sign(d) * Math.max(25, Math.abs(d));
    const R = r * 1.22, a0 = rayAt(a, a.value), a1 = rayAt(a, a.value + sweep);
    const ccw = (a.sign > 0) !== (sweep > 0);
    // 箭頭頭：弧線終點的切線方向
    const tx = -Math.sin(a1) * (ccw ? -1 : 1), ty = Math.cos(a1) * (ccw ? -1 : 1);
    const hx = a.vx + Math.cos(a1) * R, hy = a.vy + Math.sin(a1) * R, L = 16 * scale;
    const shape = () => {
      ctx.beginPath(); ctx.arc(a.vx, a.vy, R, a0, a1, ccw);
      ctx.moveTo(hx - tx * L - ty * L * 0.7, hy - ty * L + tx * L * 0.7); ctx.lineTo(hx, hy); ctx.lineTo(hx - tx * L + ty * L * 0.7, hy - ty * L - tx * L * 0.7);
    };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = 11 * scale; ctx.strokeStyle = p['bone-outline']; shape(); ctx.stroke();
    ctx.lineWidth = 6 * scale; ctx.strokeStyle = p['ov-info']; shape(); ctx.stroke();
  }

  /** 度數小卡：放在角度的另一側（不壓到兩根骨頭）。mirrorW = 鏡像時的畫面寬，null = 沒鏡像 */
  private drawArcLabel(a: AngleArc, scale: number, p: Palette, mirrorW: number | null, placed: Box2[]): void {
    const { ctx } = this;
    const r = this.arcRadius(a, scale);
    const ok = !a.range || inRange(a.value, a.range);
    // 往角度的另一側放（不壓到兩根骨頭）；鏡像時方向的 x 也要翻
    const away = rayAt(a, a.value / 2) + Math.PI;
    let dx = Math.cos(away), dy = Math.sin(away);
    let vx = a.vx;
    if (mirrorW !== null) { vx = mirrorW - vx; dx = -dx; }
    const line1 = `${a.label} ${a.low ? '≤ ' : ''}${Math.round(a.value)}°`;
    const line2 = a.range ? `目標 ${targetText(a.range)}` : '';
    const f1 = 26 * scale, f2 = 19 * scale, pad = 10 * scale;
    ctx.save();
    ctx.font = `800 ${f1}px system-ui, sans-serif`;
    const w1 = ctx.measureText(line1).width;
    ctx.font = `600 ${f2}px system-ui, sans-serif`;
    const w2 = line2 ? ctx.measureText(line2).width : 0;
    const bw = Math.max(w1, w2) + pad * 2 + 5 * scale, bh = f1 + (line2 ? f2 + 6 * scale : 0) + pad * 1.6;
    // 小卡最靠近關節的那一邊在扇形外面
    const off = r * 1.1 + (Math.abs(dx) * bw + Math.abs(dy) * bh) / 2;
    const x = vx + dx * off, y = a.vy + dy * off;
    // 不要超出畫面，也不要壓到前面已經放好的小卡（往下挪）
    const cw = this.canvas.width, ch = this.canvas.height;
    const bx = Math.min(cw - bw - 4, Math.max(4, x - bw / 2));
    let by = Math.min(ch - bh - 4, Math.max(4, y - bh / 2));
    for (let i = 0; i < 6; i++) {
      const hit = placed.find((q) => bx < q.x + q.w && bx + bw > q.x && by < q.y + q.h && by + bh > q.y);
      if (!hit) break;
      by = hit.y + hit.h + 6 * scale;
      if (by + bh > ch - 4) by = Math.max(4, hit.y - bh - 6 * scale);
    }
    placed.push({ x: bx, y: by, w: bw, h: bh });
    // 細線連回關節：小卡被擠開時也看得出是哪個關節
    ctx.save();
    ctx.lineWidth = 2 * scale; ctx.strokeStyle = p.surface; ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.moveTo(vx, a.vy); ctx.lineTo(bx + bw / 2, by + bh / 2); ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 0.94; ctx.fillStyle = p.surface;
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 10 * scale); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = ok ? p['ov-ok'] : a.goal ? p['ov-info'] : toneColor(a.tone, p);
    ctx.fillRect(bx, by + 8 * scale, 5 * scale, bh - 16 * scale);
    ctx.textBaseline = 'top'; ctx.fillStyle = p.text;
    ctx.font = `800 ${f1}px system-ui, sans-serif`;
    ctx.fillText(line1, bx + pad + 5 * scale, by + pad * 0.8);
    if (line2) { ctx.font = `600 ${f2}px system-ui, sans-serif`; ctx.fillStyle = p.muted; ctx.fillText(line2, bx + pad + 5 * scale, by + pad * 0.8 + f1 + 6 * scale); }
    ctx.restore();
  }

  private drawSkeleton(pose: PosePoint[], w: number, h: number, scale: number, o: DrawOptions, p: Palette): void {
    const { ctx } = this;
    const hl = expandParts(o.highlight, o.hand);
    const hot = toneColor(o.highlightTone, p), alert = o.highlightTone === 'safety';
    const pt = (n: LandmarkName) => pose[LANDMARK_INDEX[n]];
    const ok = (q: PosePoint) => q.visibility >= o.minVisibility;
    const xy = (n: LandmarkName) => [pt(n).x * w, pt(n).y * h] as const;
    const lw = CONFIG.ui.skeletonWidth * scale, thick = lw * 1.6;
    ctx.lineCap = 'round';

    const segs = SKELETON.filter(([a, b]) => ok(pt(a)) && ok(pt(b))), isHot = ([a, b]: (typeof SKELETON)[number]) => hl.has(a) || hl.has(b);
    const lines = (list: typeof segs, width: number, color: string) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
      for (const [a, b] of list) { ctx.moveTo(...xy(a)); ctx.lineTo(...xy(b)); }
      ctx.stroke();
    };
    const plain = segs.filter((q) => !isHot(q)), marked = segs.filter(isHot);
    // 1. 深色描邊：讓骨架在亮背景上也看得到
    lines(plain, lw + 3 * scale, p['bone-outline']);
    lines(marked, thick + 3 * scale, p['bone-outline']);
    // 2. 骨線：白色；要修正、有安全問題的部位換顏色而且加粗
    lines(plain, lw, p.bone);
    lines(marked, thick, hot);

    // 3. 關節：白色小圓點；要修正的加一圈；安全問題的主要關節（規則寫在最前面的那個）換成驚嘆號（左右對稱，畫面鏡像時不會變形）
    const r = CONFIG.ui.jointRadius * scale;
    const disc = (x: number, y: number, rad: number, color: string) => { ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); };
    const main = alert ? /^(?:left|right|mid|best|dom|off)_(.+)$/.exec(o.highlight[0] ?? '')?.[1] : undefined;
    const alerts: LandmarkName[] = [];
    for (const n of new Set(SKELETON.flat())) {
      const q = pt(n);
      if (!ok(q)) continue;
      const [x, y] = xy(n);
      if (!hl.has(n)) { disc(x, y, r + 1.5 * scale, p['joint-ring']); disc(x, y, r, p.joint); continue; }
      if (main && n.endsWith(`_${main}`)) { alerts.push(n); continue; }
      disc(x, y, r * 1.9 + 1.5 * scale, p['joint-ring']); disc(x, y, r * 1.9, hot);
      disc(x, y, r * 1.2, p['ov-ink']); disc(x, y, r * 0.75, hot);
    }
    // 側面看時左右兩邊疊在一起：只畫看得比較清楚的那一個
    const R = r * 2.4, drawn: (readonly [number, number])[] = [];
    for (const n of alerts.sort((a, b) => pt(b).visibility - pt(a).visibility)) {
      const [x, y] = xy(n);
      if (drawn.some(([u, v]) => Math.hypot(u - x, v - y) < R * 2)) continue;
      drawn.push([x, y]);
      disc(x, y, R + 1.5 * scale, p['joint-ring']); disc(x, y, R, hot);
      ctx.strokeStyle = p['ov-ink']; ctx.lineWidth = R * 0.27;
      ctx.beginPath(); ctx.moveTo(x, y - R * 0.55); ctx.lineTo(x, y + R * 0.1); ctx.stroke();
      disc(x, y + R * 0.53, R * 0.17, p['ov-ink']);
    }
    const nose = pose[LANDMARK_INDEX.nose];
    if (ok(nose)) {
      ctx.beginPath(); ctx.arc(nose.x * w, nose.y * h, r * 1.8, 0, Math.PI * 2);
      ctx.lineWidth = 2 * scale; ctx.strokeStyle = p.joint; ctx.stroke();
    }
  }

  /** 相機取景框：四角白色括號，對位完成時變藍色（旁邊的指示卡同時會寫「好了」） */
  private drawGuide(w: number, h: number, scale: number, shape: 'tall' | 'wide', ready: boolean, p: Palette, top: number): void {
    const { ctx } = this;
    // 站著的框：腳在畫面的 96%，上緣排在指示卡下面
    const [gw, gh] = shape === 'wide' ? [w * 0.86, h * 0.5] : [w * 0.46, h * (0.96 - top)];
    const x = (w - gw) / 2;
    const y = shape === 'wide' ? h - gh - h * 0.06 : h * top;
    const len = Math.min(gw, gh) * 0.14;
    ctx.save();
    ctx.fillStyle = p['guide-scrim'];
    ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.rect(x, y, gw, gh); ctx.fill('evenodd');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const corner = (cx: number, cy: number, dx: number, dy: number) => {
      ctx.beginPath(); ctx.moveTo(cx, cy + dy * len); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * len, cy); ctx.stroke();
    };
    const corners = () => { corner(x, y, 1, 1); corner(x + gw, y, -1, 1); corner(x, y + gh, 1, -1); corner(x + gw, y + gh, -1, -1); };
    // 先畫一層描邊（與骨架描邊同色），取景框在亮底、暗底、真實影像上都看得到
    ctx.strokeStyle = p['bone-outline'];
    ctx.lineWidth = 9 * scale;
    corners();
    ctx.strokeStyle = ready ? p['ov-ok'] : p['guide-line'];
    ctx.lineWidth = 5 * scale;
    corners();
    // 地面參考線（腳踩在這條虛線上）＋站的位置（兩個腳印，站著的動作才有）：不用讀字也知道站哪裡
    // 大小用 ui（手機上縮小顯示時放大），腳印在手機上約 30 個 CSS 像素寬
    const ui = this.uiScale(h, h / 720); // scale 參數是骨架比例（boneScale）；腳印、地面線照字的比例，大小和以前一樣
    const gy = y + gh * 0.97, col = ready ? p['ov-ok'] : p['guide-line'];
    ctx.setLineDash([16 * ui, 11 * ui]);
    ctx.beginPath(); ctx.moveTo(x + gw * 0.06, gy); ctx.lineTo(x + gw * 0.94, gy);
    ctx.strokeStyle = p['bone-outline']; ctx.lineWidth = 8 * ui; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 4 * ui; ctx.stroke();
    ctx.setLineDash([]);
    if (shape === 'tall') {
      for (const dx of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(x + gw / 2 + dx * gw * 0.17, gy - 9 * ui, 17 * ui, 8 * ui, 0, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.strokeStyle = p['bone-outline']; ctx.lineWidth = 3 * ui; ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }
}
