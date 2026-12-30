// 負責：教師分析與動作比較——逐格、時間軸、慢速播放、關鍵時刻標記、角度變化曲線，
//       兩段片段（示範／學生、前一次／這一次、左手／右手鏡像）對齊後同步或分開播放、依動作階段對齊，
//       畫面上量線與量角（2D）、關節軌跡、疊上參考骨架、同一階段的數值。
//       拍攝條件（模型、規則、校正、鏡頭位置、拍攝方向）不同的兩段，畫面可以並排，數值不並列。
// 不負責：片段的保存與清除（clips.ts）、即時畫面（app.ts）。畫面只來自記憶體裡的片段，不連網、不寫檔。
import { html, resetHtml, safeHttps, setHtml, type SafeHtml } from './html';
import { JOINT_CURVES } from '../kinematics/joints';
import type { ActionDef, DisplayDef } from '../rules/schema';
import { atLowest } from '../rules/standRef';
import { VERDICT_LABEL } from '../rules/verdict';
import { alignPoint, curve, frameIndexAt, timeline, type Align, type Clip, spreadLabels } from './clips';
import { clipFeedback, fitLines, type FeedbackLine } from './clipFeedback';
import { angle3, compareBlockers, facingSign, fmt, ghostPose, lineAngle, phaseRows, snap, toCanvas, trackPoints, type Pt, type TrackJoint } from './compareTools';
import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_INDEX, SKELETON } from '../pose/landmarks';
import { ICON } from './icons';
import { JOINT_NOTE, jointTable } from './jointTable';
import { Overlay } from './overlay';
import { palette } from './theme/theme';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** 一個片段畫面：解碼目前這一幀、疊骨架 */
/** 畫面上的標註：量線（2 點）或量角（3 點，第 2 點是頂點）；畫布像素座標（已鏡像後的畫面） */
export interface Note { kind: 'line' | 'angle'; pts: Pt[] }
export const noteValue = (n: Note): number => (n.kind === 'line' ? lineAngle(n.pts[0], n.pts[1]) : angle3(n.pts[0], n.pts[1], n.pts[2]));
export const noteText = (n: Note): string => (n.kind === 'line' ? `線與水平 ${Math.round(noteValue(n))}°` : `角 ${Math.round(noteValue(n))}°`);
const MAX_NOTES = 6;

class ClipPane {
  private overlay: Overlay;
  clip: Clip | null = null;
  mirror = false;
  private idx = -1;
  private bm: ImageBitmap | null = null;
  private token = 0;
  /** 標註、還沒點完的點、軌跡關節、疊上的參考骨架（目標畫面的正規化座標） */
  notes: Note[] = [];
  pending: Pt[] = [];
  track: TrackJoint | '' = '';
  ghost: PosePoint[] | null = null;
  private trackCache: { clip: Clip; joint: TrackJoint; pts: (Pt | null)[] } | null = null;
  /** cap = 寫「現在做到哪個姿勢」的地方（標準示範才有） */
  constructor(readonly canvas: HTMLCanvasElement, private cap: HTMLElement | null = null) {
    this.overlay = new Overlay(canvas);
    // 有字畫在畫布上時（自己畫的片段、量到的度數）：畫面大小變了就重畫，字才會照新的大小寫
    new ResizeObserver(() => { if (this.clip?.paint || this.notes.length || this.track) this.draw(); }).observe(canvas);
  }

  set(clip: Clip | null): void {
    this.clip = clip; this.idx = -1; this.token++;
    this.bm?.close(); this.bm = null;
    this.notes = []; this.pending = []; this.trackCache = null;
    this.cap?.classList.toggle('hidden', !clip?.phase);
    if (!clip) this.overlay.clear();
  }
  get frame() { return this.clip?.frames[this.idx] ?? null; }
  redraw(): void { this.draw(); }
  get index(): number { return this.idx; }

  show(i: number, force = false): void {
    const c = this.clip;
    if (!c?.frames.length) return;
    const k = Math.max(0, Math.min(c.frames.length - 1, i));
    if (k === this.idx && !force) return;
    this.idx = k;
    const f = c.frames[k], token = ++this.token;
    if (!f.img) { this.bm?.close(); this.bm = null; this.draw(); return; }
    // 解碼完才換畫面：骨架和影像永遠是同一幀
    createImageBitmap(f.img).then((bm) => {
      if (token !== this.token) { bm.close(); return; }
      this.bm?.close(); this.bm = bm; this.draw();
    }, () => { if (token === this.token) { this.bm = null; this.draw(); } });
  }

  private draw(): void {
    const c = this.clip, f = c?.frames[this.idx];
    if (!c || !f) return;
    if (c.paint) {
      if (this.canvas.width !== c.w || this.canvas.height !== c.h) { this.canvas.width = c.w; this.canvas.height = c.h; }
      c.paint(this.canvas.getContext('2d')!, this.idx, c.w, c.h, this.mirror, Math.min(this.canvas.clientWidth / c.w, this.canvas.clientHeight / c.h) || 1);
      const n = c.phase?.(this.idx) ?? '';
      if (this.cap && this.cap.textContent !== n) this.cap.textContent = n;
    } else this.overlay.draw(f.pose, {
      mirror: this.mirror, skeletonOnly: !f.img, minVisibility: 0.5, highlight: f.highlight, highlightTone: f.tone, hand: c.hand,
      showGuide: false, guide: 'tall', guideReady: false, source: this.bm, size: { w: c.w, h: c.h },
    });
    this.drawExtras(c);
    this.canvas.setAttribute('aria-label', `${c.label}，第 ${this.idx + 1} 格，共 ${c.frames.length} 格${this.notes.length ? `；標註：${this.notes.map(noteText).join('、')}` : ''}`);
  }

  /** 軌跡、參考骨架（跟著影像鏡像）與標註（畫在鏡像後的畫面上，文字不翻轉） */
  private drawExtras(c: Clip): void {
    // 線、點、字跟著影像縮放，但在螢幕上至少有一半大：手機上兩格並排時影像只有 109–190 高，照比例縮，量到的度數會只剩 4–6 點
    const shown = Math.min(this.canvas.clientWidth / c.w, this.canvas.clientHeight / c.h) || 1;
    const g = this.canvas.getContext('2d')!, p = palette(), w = c.w, h = c.h, k = Math.max(h / 720, 0.5 / shown);
    g.save();
    if (this.mirror) { g.translate(w, 0); g.scale(-1, 1); }
    if (this.track) {
      if (this.trackCache?.clip !== c || this.trackCache.joint !== this.track) this.trackCache = { clip: c, joint: this.track, pts: trackPoints(c.frames, this.track, c.hand) };
      const pts = this.trackCache.pts;
      g.lineCap = 'round'; g.lineJoin = 'round';
      // 整段淡淡的，走過的部分實線；底下墊一層深色，亮的背景上也看得到
      for (const [upto, alpha, lw, color] of [[pts.length - 1, 0.28, 3, p['ov-info']], [this.idx, 0.7, 8, p['bone-outline']], [this.idx, 0.95, 5, p['ov-info']]] as const) {
        g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = lw * k; g.beginPath();
        let pen = false;
        for (let i = 0; i <= upto; i++) { const q = pts[i]; if (!q) { pen = false; continue; } if (pen) g.lineTo(q.x * w, q.y * h); else { g.moveTo(q.x * w, q.y * h); pen = true; } }
        g.stroke();
      }
      g.globalAlpha = 1;
      const cur = pts[this.idx];
      if (cur) { g.fillStyle = p['ov-info']; g.beginPath(); g.arc(cur.x * w, cur.y * h, 7 * k, 0, Math.PI * 2); g.fill(); }
    }
    if (this.ghost) {
      const q = this.ghost, ok = (i: number) => q[i] && q[i].visibility >= 0.5;
      g.setLineDash([10 * k, 7 * k]); g.lineWidth = 4 * k; g.strokeStyle = p['ov-ok']; g.globalAlpha = 0.95; g.lineCap = 'round';
      for (const [a, b] of SKELETON) {
        const ia = LANDMARK_INDEX[a], ib = LANDMARK_INDEX[b];
        if (!ok(ia) || !ok(ib)) continue;
        g.beginPath(); g.moveTo(q[ia].x * w, q[ia].y * h); g.lineTo(q[ib].x * w, q[ib].y * h); g.stroke();
      }
      g.setLineDash([]); g.globalAlpha = 1;
    }
    g.restore();
    // 標註：已經是畫面座標
    const label = (text: string, x: number, y: number) => {
      g.font = `800 ${Math.round(24 * k)}px system-ui, sans-serif`;
      const tw = g.measureText(text).width, pad = 8 * k, bh = 34 * k;
      const bx = Math.max(2, Math.min(w - tw - pad * 2 - 2, x - tw / 2 - pad)), by = Math.max(2, Math.min(h - bh - 2, y - bh - 12 * k));
      g.fillStyle = p.text; g.globalAlpha = 0.86; g.beginPath(); g.roundRect(bx, by, tw + pad * 2, bh, 8 * k); g.fill(); g.globalAlpha = 1;
      g.fillStyle = p.bg; g.textBaseline = 'middle'; g.fillText(text, bx + pad, by + bh / 2);
    };
    const dot = (q: Pt) => { g.fillStyle = p['ov-info']; g.beginPath(); g.arc(q.x, q.y, 7 * k, 0, Math.PI * 2); g.fill(); g.lineWidth = 2 * k; g.strokeStyle = p['ov-ink']; g.stroke(); };
    g.lineCap = 'round';
    for (const n of this.notes) {
      g.strokeStyle = p['ov-info']; g.lineWidth = 4 * k; g.beginPath(); n.pts.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.stroke();
      if (n.kind === 'line') { const [a, b] = n.pts; g.setLineDash([6 * k, 6 * k]); g.lineWidth = 2 * k; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x + Math.sign(b.x - a.x || 1) * Math.max(40 * k, Math.abs(b.x - a.x)), a.y); g.stroke(); g.setLineDash([]); }
      n.pts.forEach(dot);
      const at = n.kind === 'line' ? { x: (n.pts[0].x + n.pts[1].x) / 2, y: Math.min(n.pts[0].y, n.pts[1].y) } : n.pts[1];
      label(n.kind === 'line' ? `${Math.round(noteValue(n))}°（與水平）` : `${Math.round(noteValue(n))}°`, at.x, at.y);
    }
    this.pending.forEach(dot);
  }

  /** 點一下：加一個點；點滿就成為一個標註 */
  addPoint(tool: Note['kind'], clientX: number, clientY: number): Note | null {
    const c = this.clip;
    if (!c) return null;
    const raw = toCanvas(this.canvas.getBoundingClientRect(), this.canvas.width, this.canvas.height, clientX, clientY);
    if (!raw) return null;
    this.pending.push(snap(raw, this.frame?.pose ?? null, c.w, c.h, this.mirror, 0.045 * c.h));
    let done: Note | null = null;
    if (this.pending.length >= (tool === 'line' ? 2 : 3)) { done = { kind: tool, pts: this.pending }; this.notes = [...this.notes, done].slice(-MAX_NOTES); this.pending = []; }
    this.draw();
    return done;
  }
  clearNotes(): void { this.notes = []; this.pending = []; this.draw(); }
}

/** 選單裡的寫法短一點：「第1組第10下 無法判定」。手機上旁邊還有三個按鈕，寫成「第 1 組第 10 下・無法判定」最後兩個字會被切掉 */
const shortName = (c: Clip): string => `${c.label.replace(/\s/g, '')} ${VERDICT_LABEL[c.verdict]}`;

export interface AnalysisHost {
  action(): ActionDef;
  clips(): { student: Clip[]; demo: Clip[] };
  /** 這個動作的標準示範（電腦畫的動畫），沒有就 null */
  std(): Clip | null;
  /** 這位同學的慣用手（動作用不到慣用手時是 right）：標準示範跟著左右翻轉 */
  hand(): 'right' | 'left';
  /** 比較模式（兩個畫面）或教師模式（一個畫面） */
  compare(): boolean;
  teacher(): boolean;
  mirrorLive(): boolean;
  /** 開始看、換一段、關掉片段：主畫面要跟著更新（收起暫停卡、提示） */
  onChange(): void;
  onSave(c: Clip, mirror: boolean): void;
  band(metric: string): [number | null, number | null] | null;
}

export class Analysis {
  private a = new ClipPane($<HTMLCanvasElement>('ref-canvas'), $('ref-phase'));
  private b = new ClipPane($<HTMLCanvasElement>('clip-canvas'));
  private playing = false;
  private speed = 0.5;
  private align: Align = 'key';
  /** 逐格／播放只動一邊時的手動位移（毫秒）；換對齊方式、換片段就歸零 */
  private nudge = { a: 0, b: 0 };
  private target: 'both' | 'a' | 'b' = 'both';
  private tool: Note['kind'] | null = null;
  private ghostOn = false;
  /** 兩段數值不能並列的原因 */
  private blockers: string[] = [];
  /** 共同時間軸上的位置（毫秒，0 = 對齊點） */
  private pos = 0;
  private lastWall = 0;
  private metric = '';
  private raf = 0;
  private aId: number | null = null;
  private bId: number | null = null;
  /** 使用者自己按過鏡像就不再自動改 */
  private mirrorTouched = { a: false, b: false };
  private placeRaf = 0;
  /** 參考畫面自動放標準示範（沒有自己選過參考、也沒有錄老師示範時） */
  private refAuto = true;
  /** 自動放的標準示範正在重複播；使用者按暫停就不再自動播 */
  private loopOff = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private host: AnalysisHost) {
    $('an-play').addEventListener('click', () => this.toggle());
    $('an-prev').addEventListener('click', () => this.step(-1));
    $('an-next').addEventListener('click', () => this.step(1));
    $('ref-loop').addEventListener('click', () => { this.loopOff = this.playing; this.toggle(); });
    $('an-close').addEventListener('click', () => this.open(null));
    $('an-save').addEventListener('click', () => { const c = this.b.clip ?? this.a.clip; if (c) this.host.onSave(c, c === this.b.clip ? this.b.mirror : this.a.mirror); });
    $<HTMLInputElement>('an-seek').addEventListener('input', (e) => { this.playing = false; this.seek(Number((e.target as HTMLInputElement).value)); this.syncButtons(); });
    $<HTMLSelectElement>('an-speed').addEventListener('change', (e) => { this.speed = Number((e.target as HTMLSelectElement).value); });
    $<HTMLSelectElement>('an-align').addEventListener('change', (e) => { this.align = (e.target as HTMLSelectElement).value as Align; this.nudge = { a: 0, b: 0 }; this.pos = this.alignZero(); this.render(true); });
    $('an-more').addEventListener('click', () => { const open = $('an-tools').classList.toggle('hidden') === false; $('transport').classList.toggle('more', open); $('an-more').setAttribute('aria-expanded', String(open)); if (open) this.renderPhases(); else this.setTool(null); this.host.onChange(); });
    $('an-tools').querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => this.setTool(this.tool === b.dataset.tool ? null : (b.dataset.tool as Note['kind']))));
    $('an-clear').addEventListener('click', () => { this.a.clearNotes(); this.b.clearNotes(); this.renderNotes(); });
    $<HTMLSelectElement>('an-track').addEventListener('change', (e) => { const j = (e.target as HTMLSelectElement).value as TrackJoint | ''; this.a.track = j; this.b.track = j; this.a.redraw(); this.b.redraw(); });
    $('an-ghost').addEventListener('click', () => { this.ghostOn = !this.ghostOn; $('an-ghost').setAttribute('aria-pressed', String(this.ghostOn)); this.render(true); });
    $<HTMLSelectElement>('an-target').addEventListener('change', (e) => { this.target = (e.target as HTMLSelectElement).value as 'both' | 'a' | 'b'; this.playing = false; this.syncButtons(); });
    $('an-unnudge').addEventListener('click', () => { this.nudge = { a: 0, b: 0 }; this.render(true); });
    for (const pane of [this.a, this.b]) {
      pane.canvas.addEventListener('pointerdown', (e) => {
        if (!this.tool || !pane.clip) return;
        e.preventDefault();
        this.playing = false;
        if (pane.addPoint(this.tool, e.clientX, e.clientY)) this.renderNotes();
      });
    }
    $<HTMLSelectElement>('an-metric').addEventListener('change', (e) => { this.metric = (e.target as HTMLSelectElement).value; this.drawChart(); });
    $<HTMLSelectElement>('ref-pick').addEventListener('change', (e) => this.pick('a', (e.target as HTMLSelectElement).value));
    $<HTMLSelectElement>('clip-pick').addEventListener('change', (e) => this.pick('b', (e.target as HTMLSelectElement).value));
    $('an-joints').parentElement!.addEventListener('toggle', () => this.renderJoints());
    $('ref-mirror').addEventListener('click', () => { this.mirrorTouched.a = true; this.a.mirror = !this.a.mirror; this.render(true); });
    $('clip-mirror').addEventListener('click', () => { this.mirrorTouched.b = true; this.b.mirror = !this.b.mirror; this.render(true); });
    const chart = $<HTMLCanvasElement>('an-chart');
    const scrub = (e: PointerEvent) => { const r = chart.getBoundingClientRect(); const { from, to } = this.range(); this.playing = false; this.seek(from + ((e.clientX - r.left) / Math.max(1, r.width)) * (to - from)); this.syncButtons(); };
    chart.addEventListener('pointerdown', (e) => { chart.setPointerCapture(e.pointerId); scrub(e); });
    chart.addEventListener('pointermove', (e) => { if (chart.hasPointerCapture(e.pointerId)) scrub(e); });
    new ResizeObserver(() => this.drawChart()).observe(chart);
    // 轉向、開關詳細數字：重新決定建議放影像旁邊還是下面
    new ResizeObserver(() => this.placeFeedback()).observe($('clip-tools').parentElement!);
  }

  /** 學生畫面（右邊）正在看片段，不是即時 */
  get showingClip(): boolean { return this.b.clip !== null; }
  /** 參考畫面自動重複播標準示範，學生這邊是即時畫面 */
  private get looping(): boolean { return this.refAuto && !!this.a.clip?.std && !this.b.clip; }
  get active(): boolean { return this.a.clip !== null || this.b.clip !== null; }

  /** 打開一個學生片段；null = 回到即時 */
  open(id: number | null): void { this.bId = id; this.nudge = { a: 0, b: 0 }; this.refresh(); this.pos = this.range().from; this.playing = id !== null || (this.looping && !this.loopOff); this.render(true); this.tick(); }
  openRef(id: number | null): void { if (this.looping) this.playing = false; this.refAuto = false; this.aId = id; this.nudge = { a: 0, b: 0 }; this.refresh(); this.pos = this.range().from; this.render(true); }

  /** 量線／量角工具；null = 關掉（畫面恢復可以拖曳曲線、播放） */
  private setTool(t: Note['kind'] | null): void {
    this.tool = t;
    $('an-tools').querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tool === t)));
    document.body.classList.toggle('annotating', !!t);
    if (!t) { this.a.pending = []; this.b.pending = []; this.a.redraw(); this.b.redraw(); }
  }

  /** 標註的文字版（給螢幕閱讀器，也讓老師抄下來） */
  private renderNotes(): void {
    const part = (name: string, p: ClipPane) => (p.clip && p.notes.length ? `${name}：${p.notes.map(noteText).join('、')}` : '');
    $('an-notes').textContent = [part('參考', this.a), part('這一次', this.b)].filter(Boolean).join('；');
  }

  /** 對齊點在共同時間軸上的位置（對齊點 = 0；只有一段時也是 0） */
  private alignZero(): number { const { from, to } = this.range(); return Math.max(from, Math.min(to, 0)); }

  /** 參考畫面要不要左右翻轉（使用者自己按過就不動） */
  private mirrorRef(): void {
    const a = this.a.clip, b = this.b.clip;
    if (!a || this.mirrorTouched.a) return;
    const other = b ?? (a.std ? { hand: this.host.hand() } : null);
    let m = this.host.mirrorLive() !== (!!other && a.hand !== other.hand);
    // 標準示範：側面看時轉成和同學面向同一邊
    const fa = a.std && b ? facingSign(a.frames, a.w, a.h) : 0, fb = fa && b ? facingSign(b.frames, b.w, b.h) : 0;
    if (fa && fb) m = fa !== (this.b.mirror ? -fb : fb);
    if (m === this.a.mirror) return;
    this.a.mirror = m;
    $('ref-mirror').setAttribute('aria-pressed', String(m));
    this.a.redraw();
  }

  private pick(side: 'a' | 'b', v: string): void { const id = v ? Number(v) : null; if (side === 'a') this.openRef(id); else this.open(id); }

  /** 片段清單變了（做完一次、換人清掉）：更新選單，已經不存在的片段關掉 */
  refresh(): void {
    const { student, demo } = this.host.clips(), compare = this.host.compare(), std = compare ? this.host.std() : null;
    const all = [...(std ? [std] : []), ...demo, ...student];
    // 沒選過參考：先放標準示範，不用等老師錄
    if (compare && std && this.refAuto) this.aId = std.id;
    const find = (id: number | null) => all.find((c) => c.id === id) ?? null;
    const a = compare ? find(this.aId) : null, b = find(this.bId);
    // 選的參考不在了（清除示範）：下次回到標準示範
    if (!a) { if (this.aId !== null && compare) this.refAuto = true; this.aId = null; }
    if (!b) this.bId = null;
    if (this.a.clip !== a) this.a.set(a);
    if (this.b.clip !== b) this.b.set(b);
    // 自動鏡像：示範和學生慣用手不同時，把示範左右翻轉，兩邊方向才一致
    if (b && !this.mirrorTouched.b) this.b.mirror = this.host.mirrorLive();
    this.mirrorRef();
    const opts = (cur: number | null, first: string, withStd: boolean) => html`<option value="">${first}</option>${
      std && withStd ? html`<optgroup label="電腦畫的動畫"><option value="${std.id}" ${std.id === cur ? 'selected' : ''}>${std.label}</option></optgroup>` : ''}${
      demo.length ? html`<optgroup label="老師示範">${demo.map((c) => html`<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${c.label}</option>`)}</optgroup>` : ''}${
      student.length ? html`<optgroup label="這位同學">${[...student].reverse().map((c) => html`<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${shortName(c)}</option>`)}</optgroup>` : ''}`;
    resetHtml($('ref-pick'), opts(this.aId, all.length ? '選一段當參考' : '還沒有片段', true));
    resetHtml($('clip-pick'), opts(this.bId, '即時畫面', false));
    // 對齊方式：關鍵時刻、開頭，加上兩段都有的動作階段
    const both = [this.a.clip, this.b.clip].filter((c): c is Clip => !!c);
    const phases = both.length ? both[0].marks.map((m) => m.label).filter((l, i, xs) => xs.indexOf(l) === i && both.every((c) => c.marks.some((m) => m.label === l))) : [];
    if (this.align.startsWith('mark:') && !phases.includes(this.align.slice(5))) this.align = 'key';
    resetHtml($('an-align'), html`<option value="key" ${this.align === 'key' ? 'selected' : ''}>關鍵時刻</option><option value="start" ${this.align === 'start' ? 'selected' : ''}>開頭</option>${phases.map((l) => html`<option value="${`mark:${l}`}" ${this.align === `mark:${l}` ? 'selected' : ''}>階段：${l}</option>`)}`);
    this.blockers = this.a.clip && this.b.clip && compare ? compareBlockers(this.a.clip, this.b.clip) : [];
    const warn = $('an-warn');
    // 標準示範本來就只看姿勢：不多佔一列（影像會變小），說明寫在「工具」的數值表上
    const std2 = !!(this.a.clip?.std || this.b.clip?.std);
    warn.textContent = this.blockers.length && !std2 ? `這兩段的數值不並列比較：${this.blockers.join('；')}。畫面可以並排看，數值請各自看。` : '';
    warn.classList.toggle('hidden', !this.blockers.length || std2);
    const twoUp = !!(this.a.clip && this.b.clip);
    if (!twoUp) { this.target = 'both'; $<HTMLSelectElement>('an-target').value = 'both'; }
    $<HTMLSelectElement>('an-target').disabled = !twoUp;
    $<HTMLButtonElement>('an-ghost').disabled = !twoUp;
    const act = this.host.action();
    const keys = [...act.display.map(([m]) => m), ...JOINT_CURVES.map((j) => j.key)];
    if (!keys.includes(this.metric)) this.metric = keys[0] ?? '';
    resetHtml($('an-metric'), html`${act.display.map(([m, l]) => html`<option value="${m}" ${m === this.metric ? 'selected' : ''}>${l}</option>`)}<optgroup label="全身關節">${JOINT_CURVES.map((j) => html`<option value="${j.key}" ${j.key === this.metric ? 'selected' : ''}>${j.label}</option>`)}</optgroup>`);
    $('ref').classList.toggle('empty', !this.a.clip);
    $('ref').classList.toggle('std', !!this.a.clip?.std);
    $('clip-layer').classList.toggle('hidden', !this.b.clip);
    // 標準示範自己重複播的時候不佔版面：影像區和還沒有參考時一樣大；暫停鈕在參考畫面的上面
    $('transport').classList.toggle('hidden', !this.active || this.looping);
    // 選片段的那一列放在影像下面（不蓋在影像上：腳、起跳的那一刻常常就在畫面最下面）
    const tools = !!(this.b.clip || compare || (this.host.teacher() && all.length > 0));
    $('ref-loop').classList.toggle('hidden', !this.looping);
    $('clip-tools').classList.toggle('hidden', !tools);
    $('clip-tools').parentElement!.classList.toggle('tools-on', tools);
    $('an-close').classList.toggle('hidden', !this.b.clip);
    $('an-save').classList.toggle('hidden', !this.active || this.looping);
    document.body.classList.toggle('clip-open', !!this.b.clip);
    this.renderFeedback();
    if (!this.active) this.setTool(null);
    this.renderNotes();
    this.render(true);
    if (this.looping && !this.playing && !this.loopOff) { this.pos = this.range().from; this.playing = true; this.tick(); this.syncButtons(); }
    this.host.onChange();
  }

  /** 重看學生的一次：哪一項沒做到、下一次怎麼做、量到多少；做到的項目；手機的位置 */
  private renderFeedback(): void {
    const el = $('an-feedback'), c = this.b.clip;
    const lines = c && c.owner === 'student' ? clipFeedback(this.host.action(), c) : [];
    el.classList.toggle('hidden', !lines.length);
    const mark = (l: FeedbackLine) => (l.kind === 'pass' ? ICON.check : l.kind === 'framing' ? ICON.camera : l.kind === 'none' || l.kind === 'unseen' ? ICON.question : l.tone === 'safety' ? ICON.bang : ICON.up);
    // 最需要改善的那一項分三行：哪一項 → 下一次怎麼做 → 量到多少、目標多少
    const body = (l: FeedbackLine) => l.kind === 'focus'
      ? html`<span class="fb-step">最需要改善</span><b>${l.title}</b><span class="fb-next">下一次：${l.text}</span>${l.detail ? html`<small>${l.detail}</small>` : ''}`
      : html`${l.title ? html`<b>${l.title}</b>` : ''}<span>${l.text}</span>${l.detail ? html`<small>${l.detail}</small>` : ''}`;
    setHtml(el, html`${lines.map((l) => html`<li class="fb-line ${l.kind} ${l.tone}"><span class="fb-mk" aria-hidden="true">${mark(l)}</span><span class="fb-body">${body(l)}</span></li>`)}`);
    el.scrollTop = 0; // 換了一次：從最上面看起
    this.placeFeedback();
  }

  /**
   * 影像框比片段寬（例：手機直著拍的片段、橫放的手機）時左右會空出一大塊：建議放到影像旁邊那塊空白，下面的播放區變矮、影像就變大。
   * 旁邊放不下（寬度不到 160）就放回播放區上面。每次都用「建議不在上面」的高度來決定，和現在放在哪裡無關，所以不會來回跳。
   */
  private placeFeedback(): void {
    cancelAnimationFrame(this.placeRaf);
    this.placeRaf = requestAnimationFrame(() => {
      const c = this.b.clip, fb = $('an-feedback'), tr = $('transport'), stage = $('clip-tools').parentElement!;
      const inSide = fb.parentElement === stage, scrolled = fb.scrollTop;
      let fbw = 0;
      if (c && !fb.classList.contains('hidden') && getComputedStyle(fb).display !== 'none') {
        // 放在旁邊時影像會多高：先收起來直接量。用估的不準（上下兩格時，讓出來的高度兩格各分一半）
        fb.style.display = 'none';
        const r = stage.getBoundingClientRect(), h = r.height - $('clip-tools').offsetHeight - 12;
        fb.style.display = '';
        if (r.width > 0) fbw = Math.floor(r.width - (h * c.w) / c.h - 8);
      }
      const side = fbw >= 160;
      if (side && !inSide) stage.append(fb);
      if (!side && inSide) tr.prepend(fb);
      stage.classList.toggle('fb-side', side);
      if (side) stage.style.setProperty('--fbw', `${fbw}px`);
      this.fitFeedback(fb, side);
      fb.scrollTop = scrolled; // 量的時候收起來過，捲到哪裡會歸零
    });
  }

  /** 建議放不下要捲的時候：高度停在完整的一項下面，最上面那一項的右上角寫還有幾項 */
  private fitFeedback(fb: HTMLElement, side: boolean): void {
    fb.querySelector('.fb-more')?.remove();
    fb.style.maxHeight = '';
    fb.style.removeProperty('--fill');
    fb.removeAttribute('tabindex');
    fb.classList.toggle('tight', !side); // 在播放列上面：排緊一點，影像才不會變小
    const items = Array.from(fb.children) as HTMLElement[];
    const boxes = () => {
      const y = fb.getBoundingClientRect().top + fb.clientTop - fb.scrollTop;
      return items.map((li) => { const r = li.getBoundingClientRect(); return { top: r.top - y, bottom: r.bottom - y }; });
    };
    if (!fb.clientHeight || !items.length) return; // 沒有顯示
    if (side && fitLines(boxes(), fb.clientHeight)) fb.classList.add('tight'); // 在旁邊：放不下才排緊
    // 影像至少留三分之一，小手機上播放區會被壓扁，最下面「膝角 這一次」那一列只露出半截：多出來的高度從建議裡扣
    const tr = $('transport'), over = side ? 0 : Math.max(0, tr.scrollHeight - tr.clientHeight);
    const now = boxes(), room = fb.clientHeight - over;
    if (!fitLines(now, room)) return;
    // 放了「還有幾項」可能會多換一行：先放再量
    const more = document.createElement('span');
    more.className = 'fb-more';
    more.setAttribute('aria-hidden', 'true');
    const top = Math.min(...now.map((b) => b.top));
    items[now.findIndex((b) => b.top === top)].querySelector('.fb-body')?.prepend(more);
    const say = (n: number) => { more.textContent = `還有 ${n} 項${side ? '' : ' ↓'}`; }; // 旁邊比較窄，省下箭頭才不會多一行
    // 數字寬窄不同（「1」比「9」窄），換了數字可能少一行：寫上去的和量的要是同一個數字，不然會露出下一項的半截
    let n = items.length - 1, fit: ReturnType<typeof fitLines> = null;
    for (let i = 0; i < 4; i++) {
      say(n);
      fit = fitLines(boxes(), room);
      if (!fit || !fit.hidden || fit.hidden === n) break;
      n = fit.hidden;
    }
    if (!fit) { more.remove(); return; }
    if (fit.hidden) fb.tabIndex = 0; else more.remove();
    const h = Math.ceil(fit.height);
    // 在旁邊時整塊要蓋住後面的影像：外框不變矮，多的用下框線填滿
    if (side) fb.style.setProperty('--fill', `${Math.max(0, room - h)}px`);
    else fb.style.maxHeight = `${h + fb.offsetHeight - fb.clientHeight}px`;
  }

  private clipsNow(): Clip[] { return [this.a.clip, this.b.clip].filter((c): c is Clip => !!c && c.frames.length > 0); }
  private range() { return timeline(this.clipsNow(), this.align, (c) => (c === this.a.clip ? this.nudge.a : c === this.b.clip ? this.nudge.b : 0)); }
  /** 只動一邊時，被動的那一邊 */
  private solo(): ClipPane | null { return this.target === 'a' && this.a.clip ? this.a : this.target === 'b' && this.b.clip ? this.b : null; }

  seek(p: number): void { const { from, to } = this.range(); this.pos = Math.max(from, Math.min(to, p)); this.render(); }

  /** 逐格：以正在看的片段（右邊優先）的下一張影格為準，兩邊一起走 */
  step(d: 1 | -1): void {
    this.playing = false;
    const solo = this.solo();
    if (solo?.clip) {
      // 只動一邊：時間軸位置不變，改這一邊的位移
      const c = solo.clip, tl = this.range();
      const i = frameIndexAt(c.frames, this.pos + tl.offset(c)) + d;
      if (i >= 0 && i < c.frames.length) this.nudge[solo === this.a ? 'a' : 'b'] = c.frames[i].t - this.pos - alignPoint(c, this.align);
      this.render(); this.syncButtons();
      return;
    }
    const lead = this.b.clip ?? this.a.clip;
    if (!lead) return;
    const tl = this.range();
    const i = frameIndexAt(lead.frames, this.pos + tl.offset(lead)) + d;
    if (i >= 0 && i < lead.frames.length) this.pos = lead.frames[i].t - tl.offset(lead);
    this.render(); this.syncButtons();
  }

  toggle(): void {
    if (!this.active) return;
    this.playing = !this.playing;
    const solo = this.solo();
    if (solo?.clip) {
      // 只播一邊：到尾巴就從頭
      const c = solo.clip, side = solo === this.a ? 'a' : 'b', at = this.pos + this.range().offset(c);
      if (this.playing && at >= c.frames[c.frames.length - 1].t - 1) this.nudge[side] = c.frames[0].t - this.pos - alignPoint(c, this.align);
    } else {
      const { from, to } = this.range();
      if (this.playing && this.pos >= to - 1) this.pos = from;
    }
    this.tick(); this.syncButtons();
  }

  private tick(): void {
    cancelAnimationFrame(this.raf);
    this.lastWall = performance.now();
    const run = (now: number) => {
      if (!this.playing || !this.active) { this.syncButtons(); return; }
      const dt = (now - this.lastWall) * this.speed, solo = this.solo();
      this.lastWall = now;
      if (solo?.clip) {
        const c = solo.clip, side = solo === this.a ? 'a' : 'b';
        this.nudge[side] += dt;
        const end = c.frames[c.frames.length - 1].t;
        if (this.pos + this.range().offset(c) >= end) { this.nudge[side] = end - this.pos - alignPoint(c, this.align); this.playing = false; }
      } else {
        const { to } = this.range();
        this.pos += dt;
        if (this.looping) {
          // 重複播：播完停一下再從頭。只換參考畫面，不重畫時間軸和曲線（藏著的），把運算留給骨架辨識
          if (this.pos > to + 700 * this.speed) this.pos = this.range().from;
          this.mirrorRef(); // 換鏡頭、換成影片、改慣用手時跟著變
          this.a.show(frameIndexAt(this.a.clip!.frames, this.pos + this.range().offset(this.a.clip!)));
          this.raf = requestAnimationFrame(run);
          return;
        }
        if (this.pos >= to) { this.pos = to; this.playing = false; }
      }
      this.render();
      if (this.playing) this.raf = requestAnimationFrame(run); else this.syncButtons();
    };
    this.raf = requestAnimationFrame(run);
  }

  private render(force = false): void {
    const tl = this.range();
    const ia = this.a.clip?.frames.length ? frameIndexAt(this.a.clip.frames, this.pos + tl.offset(this.a.clip)) : -1;
    const ib = this.b.clip?.frames.length ? frameIndexAt(this.b.clip.frames, this.pos + tl.offset(this.b.clip)) : -1;
    const aMoved = ia !== this.a.index;
    if (ia >= 0) this.a.show(ia, force);
    // 疊上參考骨架：參考那一格的骨架，髖部對齊、依軀幹縮放到這一次的畫面
    const a = this.a.clip, b = this.b.clip;
    const ghostWas = this.b.ghost;
    this.b.ghost = this.ghostOn && a && b && ia >= 0 && ib >= 0 ? ghostPose(a.frames[ia].pose, a.w, a.h, this.a.mirror !== this.b.mirror, b.frames[ib].pose, b.w, b.h) : null;
    if (ib >= 0) this.b.show(ib, force || (this.ghostOn && aMoved) || ghostWas !== this.b.ghost);
    const seek = $<HTMLInputElement>('an-seek');
    seek.min = String(Math.floor(tl.from)); seek.max = String(Math.ceil(tl.to)); seek.value = String(Math.round(this.pos));
    seek.setAttribute('aria-valuetext', `${(this.pos / 1000).toFixed(2)} 秒`);
    const nud = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n / 1000).toFixed(2)} 秒`;
    const moved = [this.nudge.a && this.a.clip ? `參考 ${nud(this.nudge.a)}` : '', this.nudge.b && this.b.clip ? `這一次 ${nud(this.nudge.b)}` : ''].filter(Boolean);
    $('an-time').textContent = `${nud(this.pos)}${moved.length ? `（手動移過：${moved.join('、')}）` : ''}`;
    $('an-unnudge').classList.toggle('hidden', !moved.length);
    this.drawChart();
    this.renderPhases();
    this.renderJoints();
    this.syncButtons();
  }

  /** 同一階段的數值：一列一個階段、一欄一個量；每格「參考｜這一次」。不能並列時只列這一次 */
  private renderPhases(): void {
    const el = $('an-phase');
    if (el.closest('.hidden')) return;
    const act = this.host.action(), blocked = this.blockers.length > 0;
    const rows = phaseRows(this.a.clip, this.b.clip, act.display, blocked);
    if (!rows.length) { setHtml(el, html`<p class="note">這一段沒有標出動作階段，看不到同一階段的數值。</p>`); return; }
    const showA = !!this.a.clip && (!this.b.clip || !blocked), showB = !!this.b.clip;
    const phases = [...new Set(rows.map((r) => r.phase))], metrics = act.display.filter(([m]) => rows.some((r) => r.metric === m));
    const cell = (phase: string, m: string) => {
      const r = rows.find((x) => x.phase === phase && x.metric === m);
      if (!r) return '—';
      const show = (v: number | null) => `${v !== null && atLowest(act, m, v) ? '≤ ' : ''}${fmt(v, r.unit)}`;
      return [showA ? show(r.a) : '', showB ? show(r.b) : ''].filter(Boolean).join(' ｜ ');
    };
    const order = showA && showB ? '每格：參考 ｜ 這一次' : showB ? '只列這一次' : '只列參考';
    setHtml(el, html`<table class="an-phase-t"><caption>同一階段的數值（${order}）${blocked ? (this.a.clip?.std ? '：標準示範是電腦畫的，度數只是示意，不並列' : '：拍攝條件不同，不並列') : ''}</caption>
      <thead><tr><th scope="col">階段</th>${metrics.map(([, l]) => html`<th scope="col">${l}</th>`)}</tr></thead>
      <tbody>${phases.map((ph) => html`<tr><th scope="row">${ph}</th>${metrics.map(([m]) => html`<td>${cell(ph, m)}</td>`)}</tr>`)}</tbody></table>`);
  }

  /** 全身關節角度：現在這一格，加上整段最小到最大。兩段能並列時每格「參考｜這一次」 */
  private renderJoints(): void {
    const el = $('an-joints');
    if (!(el.parentElement as HTMLDetailsElement).open || el.closest('.hidden')) return;
    const a = this.a.clip, b = this.b.clip, both = !!a && !!b && !this.blockers.length, main = b ? this.b : this.a;
    if (!main.clip) return;
    const col = (p: ClipPane) => ({ now: p.clip!.frames[p.index]?.values, frames: p.clip!.frames });
    setHtml(el, html`${jointTable(both ? [col(this.a), col(this.b)] : [col(main)], `大字是這一格，小字是整段最小到最大${both ? '（參考｜這一次）' : ''}`)}<p class="note">${main.clip.std ? '這是電腦畫的動畫，度數只是示意。' : JOINT_NOTE}</p>`);
  }

  private syncButtons(): void {
    $('ref-loop').setAttribute('aria-label', this.playing ? '暫停標準示範' : '播放標準示範');
    setHtml($('ref-loop'), html`<span data-icon>${this.playing ? ICON.pause : ICON.play}</span>`);
    const solo = this.solo();
    setHtml($('an-play'), html`<span data-icon>${this.playing ? ICON.pause : ICON.play}</span>${this.playing ? '暫停' : solo ? `播放${solo === this.a ? '參考' : '這一次'}` : '播放'}`);
    $('ref-mirror').setAttribute('aria-pressed', String(this.a.mirror));
    $('clip-mirror').setAttribute('aria-pressed', String(this.b.mirror));
  }

  /** 角度變化曲線：實線 = 右邊（學生），虛線 = 左邊（參考），直線 = 目前位置，三角 = 關鍵時刻 */
  private drawChart(): void {
    if (!this.active) return;
    const tl = this.range();
    // 不能並列時只畫這一次（右邊）的曲線、只列這一次的數值
    const blocked = this.blockers.length > 0;
    const series = [blocked ? null : this.a.clip, this.b.clip].map((c) => (c ? curve({ ...c, keyT: tl.offset(c) } as Clip, this.metric) : []));
    const jc = JOINT_CURVES.find((j) => j.key === this.metric), d: DisplayDef | undefined = jc ? [jc.key, jc.label, '°'] : this.host.action().display.find(([m]) => m === this.metric);
    // 目前位置的數值：在時間軸下面一直看得到；曲線收在「工具」裡時也照樣更新
    const unit = d?.[2] ?? '';
    const val = (s: { t: number; v: number }[]) => { const q = s.reduce<{ t: number; v: number } | null>((b, y) => (!b || Math.abs(y.t - this.pos) < Math.abs(b.t - this.pos) ? y : b), null); return q && Math.abs(q.t - this.pos) < 120 ? `${atLowest(this.host.action(), this.metric, q.v) ? '≤ ' : ''}${unit === '°' ? Math.round(q.v) : q.v.toFixed(2)}${unit === '°' ? '°' : ` ${unit}`}` : '—'; };
    setHtml($('an-values'), html`${d ? html`<span class="an-vname">${d[1]}</span>` : ''}${this.a.clip && !blocked ? html`<span class="ln ref">參考 <b>${val(series[0])}</b></span>` : ''}${this.b.clip ? html`<span class="ln me">這一次 <b>${val(series[1])}</b></span>` : ''}`);
    const cv = $<HTMLCanvasElement>('an-chart');
    const r = cv.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext('2d')!, p = palette();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = r.width, h = r.height, top = 22, bottom = h - 18;
    g.clearRect(0, 0, w, h);
    const vs = series.flat().map((x) => x.v);
    g.font = '600 12px system-ui, sans-serif'; g.fillStyle = p.muted;
    if (!vs.length) { g.fillText('這一段看不到這個量', 8, h / 2); return; }
    const band = this.host.band(this.metric);
    const bs = [band?.[0], band?.[1]].filter((x): x is number => typeof x === 'number');
    let lo = Math.min(...vs, ...bs), hi = Math.max(...vs, ...bs);
    const pad = Math.max(1e-3, (hi - lo) * 0.08); lo -= pad; hi += pad;
    const X = (t: number) => ((t - tl.from) / Math.max(1, tl.to - tl.from)) * w, Y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
    if (band) {
      g.globalAlpha = 0.14; g.fillStyle = p.good;
      const y1 = Y(band[1] ?? hi), y0 = Y(band[0] ?? lo);
      g.fillRect(0, y1, w, y0 - y1); g.globalAlpha = 1;
    }
    series.forEach((s, i) => {
      g.beginPath(); g.setLineDash(i === 0 ? [6, 5] : []); g.lineWidth = i === 0 ? 2 : 2.5; g.strokeStyle = i === 0 ? p.info : p.primary;
      s.forEach((q, k) => (k && q.t - s[k - 1].t < 200 ? g.lineTo(X(q.t), Y(q.v)) : g.moveTo(X(q.t), Y(q.v)))); g.stroke();
    });
    g.setLineDash([]);
    // 關鍵時刻
    g.font = '600 11px system-ui, sans-serif';
    [blocked ? null : this.a.clip, this.b.clip].forEach((c, i) => {
      if (!c) return;
      const ws = c.marks.map((m) => g.measureText(m.label).width), lefts = spreadLabels(c.marks.map((m, k) => ({ at: X(m.t - tl.offset(c)), w: ws[k] })), w);
      c.marks.forEach((m, k) => {
        const x = X(m.t - tl.offset(c));
        g.fillStyle = i === 0 ? p.info : p.primary;
        g.beginPath(); g.moveTo(x, bottom + 2); g.lineTo(x - 5, bottom + 11); g.lineTo(x + 5, bottom + 11); g.closePath(); g.fill();
        if (i === 1 || !this.b.clip) { g.fillStyle = p.muted; g.fillText(m.label, lefts[k], 12); }
      });
    });
    // 目前位置與數值
    const x = X(this.pos);
    g.strokeStyle = p.text; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, top - 4); g.lineTo(x, bottom); g.stroke();
    cv.setAttribute('aria-label', `${d?.[1] ?? ''}變化曲線，${this.clipsNow().map((c) => `${c.label}${c.marks.length ? `（${c.marks.map((m) => m.label).join('、')}）` : ''}`).join('與')}`);
  }

  /** 換人、停相機：清掉畫面 */
  reset(): void { this.playing = false; this.refAuto = true; this.aId = null; this.bId = null; this.mirrorTouched = { a: false, b: false }; this.nudge = { a: 0, b: 0 }; this.refresh(); }
}
