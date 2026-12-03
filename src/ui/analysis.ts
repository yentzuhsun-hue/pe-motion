// 負責：教師分析與動作比較——逐格、時間軸、慢速播放、關鍵時刻標記、角度變化曲線，
//       以及兩段片段（示範／學生、前一次／這一次、左手／右手鏡像）對齊後同步播放。
// 不負責：片段的保存與清除（clips.ts）、即時畫面（app.ts）。畫面只來自記憶體裡的片段，不連網、不寫檔。
import type { ActionDef } from '../rules/schema';
import { VERDICT_LABEL } from '../rules/verdict';
import { curve, frameIndexAt, timeline, type Clip } from './clips';
import { ICON } from './icons';
import { Overlay } from './overlay';
import { palette } from './theme/theme';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** 一個片段畫面：解碼目前這一幀、疊骨架 */
class ClipPane {
  private overlay: Overlay;
  clip: Clip | null = null;
  mirror = false;
  private idx = -1;
  private bm: ImageBitmap | null = null;
  private token = 0;
  constructor(private canvas: HTMLCanvasElement) { this.overlay = new Overlay(canvas); }

  set(clip: Clip | null): void {
    this.clip = clip; this.idx = -1; this.token++;
    this.bm?.close(); this.bm = null;
    if (!clip) this.overlay.clear();
  }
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
    this.overlay.draw(f.pose, {
      mirror: this.mirror, skeletonOnly: !f.img, minVisibility: 0.5, highlight: f.highlight, highlightTone: f.tone, hand: c.hand,
      showGuide: false, guide: 'tall', guideReady: false, source: this.bm, size: { w: c.w, h: c.h },
    });
    this.canvas.setAttribute('aria-label', `${c.label}，第 ${this.idx + 1} 格，共 ${c.frames.length} 格`);
  }
}

export interface AnalysisHost {
  action(): ActionDef;
  clips(): { student: Clip[]; demo: Clip[] };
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
  private a = new ClipPane($<HTMLCanvasElement>('ref-canvas'));
  private b = new ClipPane($<HTMLCanvasElement>('clip-canvas'));
  private playing = false;
  private speed = 0.5;
  private align: 'key' | 'start' = 'key';
  /** 共同時間軸上的位置（毫秒，0 = 對齊點） */
  private pos = 0;
  private lastWall = 0;
  private metric = '';
  private raf = 0;
  private aId: number | null = null;
  private bId: number | null = null;
  /** 使用者自己按過鏡像就不再自動改 */
  private mirrorTouched = { a: false, b: false };

  constructor(private host: AnalysisHost) {
    $('an-play').addEventListener('click', () => this.toggle());
    $('an-prev').addEventListener('click', () => this.step(-1));
    $('an-next').addEventListener('click', () => this.step(1));
    $('an-close').addEventListener('click', () => this.open(null));
    $('an-save').addEventListener('click', () => { const c = this.b.clip ?? this.a.clip; if (c) this.host.onSave(c, c === this.b.clip ? this.b.mirror : this.a.mirror); });
    $<HTMLInputElement>('an-seek').addEventListener('input', (e) => { this.playing = false; this.seek(Number((e.target as HTMLInputElement).value)); this.syncButtons(); });
    $<HTMLSelectElement>('an-speed').addEventListener('change', (e) => { this.speed = Number((e.target as HTMLSelectElement).value); });
    $<HTMLSelectElement>('an-align').addEventListener('change', (e) => { this.align = (e.target as HTMLSelectElement).value as 'key' | 'start'; this.pos = this.range().from; this.render(); });
    $<HTMLSelectElement>('an-metric').addEventListener('change', (e) => { this.metric = (e.target as HTMLSelectElement).value; this.drawChart(); });
    $<HTMLSelectElement>('ref-pick').addEventListener('change', (e) => this.pick('a', (e.target as HTMLSelectElement).value));
    $<HTMLSelectElement>('clip-pick').addEventListener('change', (e) => this.pick('b', (e.target as HTMLSelectElement).value));
    $('ref-mirror').addEventListener('click', () => { this.mirrorTouched.a = true; this.a.mirror = !this.a.mirror; this.render(true); });
    $('clip-mirror').addEventListener('click', () => { this.mirrorTouched.b = true; this.b.mirror = !this.b.mirror; this.render(true); });
    const chart = $<HTMLCanvasElement>('an-chart');
    const scrub = (e: PointerEvent) => { const r = chart.getBoundingClientRect(); const { from, to } = this.range(); this.playing = false; this.seek(from + ((e.clientX - r.left) / Math.max(1, r.width)) * (to - from)); this.syncButtons(); };
    chart.addEventListener('pointerdown', (e) => { chart.setPointerCapture(e.pointerId); scrub(e); });
    chart.addEventListener('pointermove', (e) => { if (chart.hasPointerCapture(e.pointerId)) scrub(e); });
    new ResizeObserver(() => this.drawChart()).observe(chart);
  }

  /** 學生畫面（右邊）正在看片段，不是即時 */
  get showingClip(): boolean { return this.b.clip !== null; }
  get active(): boolean { return this.a.clip !== null || this.b.clip !== null; }

  /** 打開一個學生片段；null = 回到即時 */
  open(id: number | null): void { this.bId = id; this.refresh(); this.pos = this.range().from; this.playing = id !== null; this.render(true); this.tick(); }
  openRef(id: number | null): void { this.aId = id; this.refresh(); this.pos = this.range().from; this.render(true); }

  private pick(side: 'a' | 'b', v: string): void { const id = v ? Number(v) : null; if (side === 'a') this.openRef(id); else this.open(id); }

  /** 片段清單變了（做完一次、換人清掉）：更新選單，已經不存在的片段關掉 */
  refresh(): void {
    const { student, demo } = this.host.clips();
    const all = [...demo, ...student], compare = this.host.compare();
    const find = (id: number | null) => all.find((c) => c.id === id) ?? null;
    const a = compare ? find(this.aId) : null, b = find(this.bId);
    if (!a) this.aId = null;
    if (!b) this.bId = null;
    if (this.a.clip !== a) this.a.set(a);
    if (this.b.clip !== b) this.b.set(b);
    // 自動鏡像：示範和學生慣用手不同時，把示範左右翻轉，兩邊方向才一致
    if (a && !this.mirrorTouched.a) this.a.mirror = this.host.mirrorLive() !== (!!b && a.hand !== b.hand);
    if (b && !this.mirrorTouched.b) this.b.mirror = this.host.mirrorLive();
    const opts = (cur: number | null, first: string) => `<option value="">${first}</option>`
      + (demo.length ? `<optgroup label="老師示範">${demo.map((c) => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</optgroup>` : '')
      + (student.length ? `<optgroup label="這位同學">${[...student].reverse().map((c) => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(c.label)}・${VERDICT_LABEL[c.verdict]}</option>`).join('')}</optgroup>` : '');
    $('ref-pick').innerHTML = opts(this.aId, all.length ? '選一段當參考' : '還沒有片段');
    $('clip-pick').innerHTML = opts(this.bId, '即時畫面');
    const act = this.host.action();
    const keys = act.display.map(([m]) => m);
    if (!keys.includes(this.metric)) this.metric = keys[0] ?? '';
    $('an-metric').innerHTML = act.display.map(([m, l]) => `<option value="${m}" ${m === this.metric ? 'selected' : ''}>${esc(l)}</option>`).join('');
    $('ref').classList.toggle('empty', !this.a.clip);
    $('clip-layer').classList.toggle('hidden', !this.b.clip);
    $('transport').classList.toggle('hidden', !this.active);
    $('clip-tools').classList.toggle('hidden', !(this.b.clip || compare || (this.host.teacher() && all.length > 0)));
    this.render(true);
    this.host.onChange();
  }

  private clipsNow(): Clip[] { return [this.a.clip, this.b.clip].filter((c): c is Clip => !!c && c.frames.length > 0); }
  private range() { return timeline(this.clipsNow(), this.align); }

  seek(p: number): void { const { from, to } = this.range(); this.pos = Math.max(from, Math.min(to, p)); this.render(); }

  /** 逐格：以正在看的片段（右邊優先）的下一張影格為準，兩邊一起走 */
  step(d: 1 | -1): void {
    this.playing = false;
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
    const { from, to } = this.range();
    if (this.playing && this.pos >= to - 1) this.pos = from;
    this.tick(); this.syncButtons();
  }

  private tick(): void {
    cancelAnimationFrame(this.raf);
    this.lastWall = performance.now();
    const run = (now: number) => {
      if (!this.playing || !this.active) { this.syncButtons(); return; }
      const { to } = this.range();
      this.pos += (now - this.lastWall) * this.speed;
      this.lastWall = now;
      if (this.pos >= to) { this.pos = to; this.playing = false; }
      this.render();
      if (this.playing) this.raf = requestAnimationFrame(run); else this.syncButtons();
    };
    this.raf = requestAnimationFrame(run);
  }

  private render(force = false): void {
    const tl = this.range();
    for (const p of [this.a, this.b]) if (p.clip?.frames.length) p.show(frameIndexAt(p.clip.frames, this.pos + tl.offset(p.clip)), force);
    const seek = $<HTMLInputElement>('an-seek');
    seek.min = String(Math.floor(tl.from)); seek.max = String(Math.ceil(tl.to)); seek.value = String(Math.round(this.pos));
    seek.setAttribute('aria-valuetext', `${(this.pos / 1000).toFixed(2)} 秒`);
    $('an-time').textContent = `${this.pos >= 0 ? '+' : '−'}${Math.abs(this.pos / 1000).toFixed(2)} 秒`;
    this.drawChart();
    this.syncButtons();
  }

  private syncButtons(): void {
    $('an-play').innerHTML = `<span data-icon>${this.playing ? ICON.pause : ICON.play}</span>${this.playing ? '暫停' : '播放'}`;
    $('ref-mirror').setAttribute('aria-pressed', String(this.a.mirror));
    $('clip-mirror').setAttribute('aria-pressed', String(this.b.mirror));
  }

  /** 角度變化曲線：實線 = 右邊（學生），虛線 = 左邊（參考），直線 = 目前位置，三角 = 關鍵時刻 */
  private drawChart(): void {
    const cv = $<HTMLCanvasElement>('an-chart');
    const r = cv.getBoundingClientRect();
    if (!r.width || !this.active) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext('2d')!, p = palette(), tl = this.range();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = r.width, h = r.height, top = 22, bottom = h - 18;
    g.clearRect(0, 0, w, h);
    const series = [this.a.clip, this.b.clip].map((c) => (c ? curve({ ...c, keyT: tl.offset(c) } as Clip, this.metric) : []));
    const vs = series.flat().map((x) => x.v);
    const d = this.host.action().display.find(([m]) => m === this.metric);
    g.font = '600 12px system-ui, sans-serif'; g.fillStyle = p.muted;
    if (!vs.length) { g.fillText('這一段看不到這個量', 8, h / 2); return; }
    const band = this.host.band(this.metric);
    const bs = [band?.[0], band?.[1]].filter((x): x is number => typeof x === 'number');
    let lo = Math.min(...vs, ...bs), hi = Math.max(...vs, ...bs);
    const pad = Math.max(1e-3, (hi - lo) * 0.08); lo -= pad; hi += pad;
    const X = (t: number) => ((t - tl.from) / Math.max(1, tl.to - tl.from)) * w, Y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
    if (band) {
      g.globalAlpha = 0.14; g.fillStyle = p.pass;
      const y1 = Y(band[1] ?? hi), y0 = Y(band[0] ?? lo);
      g.fillRect(0, y1, w, y0 - y1); g.globalAlpha = 1;
    }
    series.forEach((s, i) => {
      g.beginPath(); g.setLineDash(i === 0 ? [6, 5] : []); g.lineWidth = i === 0 ? 2 : 2.5; g.strokeStyle = i === 0 ? p.polish : p.info;
      s.forEach((q, k) => (k && q.t - s[k - 1].t < 200 ? g.lineTo(X(q.t), Y(q.v)) : g.moveTo(X(q.t), Y(q.v)))); g.stroke();
    });
    g.setLineDash([]);
    // 關鍵時刻
    g.font = '600 11px system-ui, sans-serif';
    [this.a.clip, this.b.clip].forEach((c, i) => c?.marks.forEach((m) => {
      const x = X(m.t - tl.offset(c));
      g.fillStyle = i === 0 ? p.polish : p.info;
      g.beginPath(); g.moveTo(x, bottom + 2); g.lineTo(x - 5, bottom + 11); g.lineTo(x + 5, bottom + 11); g.closePath(); g.fill();
      if (i === 1 || !this.b.clip) { const tw = g.measureText(m.label).width; g.fillStyle = p.muted; g.fillText(m.label, Math.max(2, Math.min(w - tw - 2, x - tw / 2)), 12); }
    }));
    // 目前位置與數值
    const x = X(this.pos);
    g.strokeStyle = p.text; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, top - 4); g.lineTo(x, bottom); g.stroke();
    const unit = d?.[2] ?? '';
    const val = (s: { t: number; v: number }[]) => { const q = s.reduce<{ t: number; v: number } | null>((b, y) => (!b || Math.abs(y.t - this.pos) < Math.abs(b.t - this.pos) ? y : b), null); return q && Math.abs(q.t - this.pos) < 120 ? `${unit === '°' ? Math.round(q.v) : q.v.toFixed(2)}${unit === '°' ? '°' : ` ${unit}`}` : '—'; };
    $('an-values').innerHTML = `${this.a.clip ? `<span class="ln ref">參考 <b>${val(series[0])}</b></span>` : ''}${this.b.clip ? `<span class="ln me">這一次 <b>${val(series[1])}</b></span>` : ''}`;
    cv.setAttribute('aria-label', `${d?.[1] ?? ''}變化曲線，${this.clipsNow().map((c) => c.label).join('與')}`);
  }

  /** 換人、停相機：清掉畫面 */
  reset(): void { this.playing = false; this.aId = null; this.bId = null; this.mirrorTouched = { a: false, b: false }; this.refresh(); }
}
