// 負責：Canvas 疊圖——畫鏡頭畫面（或「只看骨架」的底色）、骨架、被檢查部位的發光、對位取景框。
// 不負責：文字與數值（DOM，見 app.ts）、顏色定義（tokens.css；這裡透過 theme.ts 讀取，不寫色碼）。
//
// 骨架樣式：關節是小圓點，骨線從軀幹往四肢漸層，被檢查到的部位用該 severity 的顏色加柔和發光。

import { CONFIG } from '../config';
import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_INDEX, SKELETON, type LandmarkName } from '../pose/landmarks';
import type { Tone } from '../coach/coach';
import { palette, type Palette } from './theme/theme';

export function toneColor(t: Tone, p: Palette = palette()): string {
  return { safety: p.safety, form: p.form, polish: p.polish, good: p.pass, info: p.info }[t];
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

/** 骨線漸層的方向：靠近軀幹的一端用 bone-a，往四肢末端漸變成 bone-b */
const DEPTH: Partial<Record<LandmarkName, number>> = {
  left_shoulder: 0, right_shoulder: 0, left_hip: 0, right_hip: 0,
  left_elbow: 1, right_elbow: 1, left_knee: 1, right_knee: 1,
  left_wrist: 2, right_wrist: 2, left_ankle: 2, right_ankle: 2,
  left_heel: 3, right_heel: 3, left_foot_index: 3, right_foot_index: 3,
};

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
  /** 多人時其他人的骨架（不套用變色，只畫出來讓老師看得到有追到） */
  others?: PosePoint[][];
  /** 偵測到的球（正規化座標） */
  ball?: { x: number; y: number; r: number } | null;
}

export class Overlay {
  private ctx: CanvasRenderingContext2D;
  constructor(private canvas: HTMLCanvasElement, private video: HTMLVideoElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  draw(pose: PosePoint[] | null, o: DrawOptions): void {
    const { canvas, ctx, video } = this;
    const p = palette();
    const w = video.videoWidth || 1280, h = video.videoHeight || 720;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const scale = h / 720;

    ctx.save();
    if (o.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    if (o.skeletonOnly) {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
      g.addColorStop(0, p['skeleton-bg-a']); g.addColorStop(1, p['skeleton-bg-b']);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    } else {
      ctx.drawImage(video, 0, 0, w, h);
      ctx.fillStyle = p['video-dim']; ctx.fillRect(0, 0, w, h);
    }
    if (o.showGuide) this.drawGuide(w, h, scale, o.guide, o.guideReady, p);
    for (const other of o.others ?? []) this.drawSkeleton(other, w, h, scale, { ...o, highlight: [] }, p);
    if (pose) this.drawSkeleton(pose, w, h, scale, o, p);
    if (o.ball) {
      ctx.beginPath();
      ctx.arc(o.ball.x * w, o.ball.y * h, Math.max(6 * scale, o.ball.r * w), 0, Math.PI * 2);
      ctx.lineWidth = 3 * scale; ctx.strokeStyle = p.info; ctx.stroke();
    }
    ctx.restore();
  }

  private drawSkeleton(pose: PosePoint[], w: number, h: number, scale: number, o: DrawOptions, p: Palette): void {
    const { ctx } = this;
    const hl = expandParts(o.highlight, o.hand);
    const hot = toneColor(o.highlightTone, p);
    const pt = (n: LandmarkName) => pose[LANDMARK_INDEX[n]];
    const ok = (q: PosePoint) => q.visibility >= o.minVisibility;
    const lw = CONFIG.ui.skeletonWidth * scale;
    ctx.lineCap = 'round';

    const segs = SKELETON.filter(([a, b]) => ok(pt(a)) && ok(pt(b)));
    const xy = (n: LandmarkName) => [pt(n).x * w, pt(n).y * h] as const;

    // 1. 細描邊：讓骨架在亮背景上也看得到
    ctx.strokeStyle = p['bone-outline'];
    ctx.lineWidth = lw + 3 * scale;
    for (const [a, b] of segs) { const [ax, ay] = xy(a), [bx, by] = xy(b); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }

    // 2. 漸層骨線
    ctx.lineWidth = lw;
    for (const [a, b] of segs) {
      if (hl.has(a) || hl.has(b)) continue;
      const [ax, ay] = xy(a), [bx, by] = xy(b);
      const [near, far] = (DEPTH[a] ?? 0) <= (DEPTH[b] ?? 0) ? [[ax, ay], [bx, by]] : [[bx, by], [ax, ay]];
      const g = ctx.createLinearGradient(near[0], near[1], far[0], far[1]);
      g.addColorStop(0, p['bone-a']); g.addColorStop(1, p['bone-b']);
      ctx.strokeStyle = g;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }

    // 3. 被檢查到的部位：同色系漸層 + 柔和發光
    ctx.save();
    ctx.shadowColor = hot;
    ctx.shadowBlur = 18 * scale;
    ctx.lineWidth = lw * 1.25;
    ctx.strokeStyle = hot;
    for (const [a, b] of segs) {
      if (!hl.has(a) && !hl.has(b)) continue;
      const [ax, ay] = xy(a), [bx, by] = xy(b);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }
    ctx.restore();

    // 4. 關節小圓點
    const r = CONFIG.ui.jointRadius * scale;
    for (const n of new Set(SKELETON.flat())) {
      const q = pt(n);
      if (!ok(q)) continue;
      const bad = hl.has(n);
      const [x, y] = xy(n);
      ctx.beginPath(); ctx.arc(x, y, r + 1.5 * scale, 0, Math.PI * 2); ctx.fillStyle = p['joint-ring']; ctx.fill();
      ctx.save();
      if (bad) { ctx.shadowColor = hot; ctx.shadowBlur = 14 * scale; }
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = bad ? hot : p.joint; ctx.fill();
      ctx.restore();
    }
    const nose = pose[LANDMARK_INDEX.nose];
    if (ok(nose)) {
      ctx.beginPath(); ctx.arc(nose.x * w, nose.y * h, r * 1.8, 0, Math.PI * 2);
      ctx.lineWidth = 2 * scale; ctx.strokeStyle = p.joint; ctx.stroke();
    }
  }

  /** 相機取景框：四角括號，對位完成時變主色 */
  private drawGuide(w: number, h: number, scale: number, shape: 'tall' | 'wide', ready: boolean, p: Palette): void {
    const { ctx } = this;
    const [gw, gh] = shape === 'wide' ? [w * 0.86, h * 0.5] : [w * 0.46, h * 0.86];
    const x = (w - gw) / 2;
    const y = shape === 'wide' ? h - gh - h * 0.06 : (h - gh) / 2 + h * 0.03;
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
    ctx.strokeStyle = ready ? p.pass : p['guide-line'];
    ctx.lineWidth = 5 * scale;
    corners();
    ctx.restore();
  }
}
