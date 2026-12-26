// 負責：教師模式右側面板——這一組的計數、階段與數值、最近一次每項檢查（含無法判定與原因）、
//       教師評分與判定覆蓋率、量測來源、規則版本、追蹤品質、效能、規則依據。
// 不負責：判斷（rules/）與片段播放（analysis.ts）。只給老師看，學生模式整塊不顯示。
import { html, resetHtml, safeHttps, setHtml, type SafeHtml } from './html';
import { CONFIG } from '../config';
import type { PerfSnapshot } from '../perf/monitor';
import type { EngineEvent, FrameResult, Range, RepOutcome } from '../rules/engine';
import { INFO_LABEL, INFO_NOTE, infoTypeOf, SEVERITY_LABEL, VALIDATION_LABEL, type ActionDef, type CheckDef } from '../rules/schema';
import { atLowest } from '../rules/standRef';
import { REASON_LABEL, VERDICT_LABEL } from '../rules/verdict';
import { countsText, gradeSet } from '../rules/grade';
import { ICON } from './icons';
import { SOURCE_LABEL } from './report';
import { JOINT_NOTE, jointTable } from './jointTable';
import { rangeText, unitOf } from './settingsDialog';
import { palette } from './theme/theme';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const set = (id: string, h: SafeHtml) => { setHtml($(id), h); };

export interface TeacherData {
  action: ActionDef;
  result: FrameResult | null;
  /** 這一刻的全身關節角度（那一區打開時才算） */
  joints: () => Record<string, number>;
  running: boolean;
  disabled: Set<string>;
  range: (c: CheckDef) => Range;
  band: (metric: string) => Range | null;
  ruleVersion: string; ruleKey: string; toleranceLabel: string;
  quality: { points: { label: string; vis: number }[]; switches: number; cameraMoving: boolean; calibrated: boolean | null; people: number };
  perf: PerfSnapshot;
  /** 鏡頭實際給的值：前或後、解析度、每秒幾張、縮放 */
  camera: string;
  model: string;
  rejected: Extract<EngineEvent, { type: 'rejected' }> | null;
  tooSlow: { need: number; got: number } | null;
}

const fmt = (v: number, unit: string) => (unit === '°' ? `${Math.round(v)}` : unit === '×' ? v.toFixed(1) : v.toFixed(2));

function checksHtml(d: TeacherData, o: RepOutcome | null): SafeHtml {
  const a = d.action;
  return html`${a.checks.filter((c) => !d.disabled.has(c.id)).map((c) => {
    const it = o?.score.items.find((x) => x.id === c.id);
    const st = !o ? 'idle' : !it ? 'na' : it.status;
    const m = o?.measured?.[c.id], r = d.range(c), u = unitOf(a, c);
    // 沒通過時顯示最超過的那一端
    const v = !m ? null : st === 'fail' && r[0] !== null && m[0] < r[0] ? m[0] : st === 'fail' && r[1] !== null ? m[1] : (m[0] + m[1]) / 2;
    const mk = st === 'pass' ? ICON.check : st === 'fail' ? (c.severity === 'safety' ? ICON.cross : ICON.bang) : st === 'idle' ? ICON.dash : ICON.question;
    const text = st === 'pass' ? '符合' : st === 'fail' ? '待改善' : st === 'idle' ? '' : st === 'na' ? '這次不適用' : '無法判定';
    return html`<li class="${st} ${c.severity}"><span class="mk">${mk}</span><span class="lbl">${c.label}<small>${rangeText(r, u)}</small></span>
      <span class="val">${v === null ? '' : `${fmt(v, u.trim())}${u}`}</span><span class="sev">${text || SEVERITY_LABEL[c.severity]}</span></li>`;
  })}`;
}

export class TeacherPanel {
  private hist: { t: number; v: number | undefined; phase: string }[] = [];
  private ruleFor = '';
  private ro: ResizeObserver | null = null;
  private liveBox: { width: number; height: number } = { width: 0, height: 0 };
  private joints: TeacherData['joints'] = () => ({});
  private jointsBound = false;

  /** 每一幀收一點，給即時曲線用 */
  push(t: number, v: number | undefined, phase: string): void {
    this.hist.push({ t, v, phase });
    while (this.hist.length && t - this.hist[0].t > 8000) this.hist.shift();
  }
  reset(): void { this.hist = []; }

  /** 全身關節角度：那一區打開時才算 */
  private renderJoints(): void {
    const box = $('t-joints').closest('details')!;
    // 暫停時面板不會更新：打開的那一下要自己填，不然是空的
    if (!this.jointsBound) { this.jointsBound = true; box.addEventListener('toggle', () => this.renderJoints()); }
    if (box.open) set('t-joints', html`${jointTable([{ now: this.joints() }], '現在這一刻')}<p class="note">${JOINT_NOTE}</p>`);
  }

  render(d: TeacherData): void {
    const r = d.result, a = d.action, c = r?.counts;
    set('t-counts', html`${([['嘗試', c?.attempts ?? 0, ''], ['有效辨識', c?.recognized ?? 0, ''], ['已達成', c?.achieved ?? 0, 'ok'], ['待改善', c?.improve ?? 0, 'im'], ['無法判定', c?.undetermined ?? 0, 'un']] as const)
      .map(([l, n, k]) => html`<div class="${k}"><b>${n}</b><span>${l}</span></div>`)}`);
    set('phases', html`${a.phases.map((p) => html`<span class="${d.running && r?.phase === p.id ? 'on' : ''}">${p.label}</span>`)}`);
    set('gauges', html`${a.display.map(([m, label, unit, lo, hi]) => {
      const min = lo ?? (unit === '°' ? 0 : -1), max = hi ?? (unit === '°' ? 180 : 1);
      const pos = (x: number) => Math.max(0, Math.min(100, ((x - min) / (max - min)) * 100));
      const v = r?.metrics[m], b = d.band(m);
      return html`<div class="gauge"><div class="g-head"><span class="g-label">${label}</span><span class="g-val">${v === undefined ? '—' : `${atLowest(a, m, v) ? '≤ ' : ''}${fmt(v, unit)}`}<small>${v === undefined ? '' : unit === '°' ? '°' : ` ${unit}`}</small></span></div>
        <div class="g-track">${b ? html`<i class="g-band" data-css="left:${pos(b[0] ?? min)}%;width:${pos(b[1] ?? max) - pos(b[0] ?? min)}%"></i>` : ''}${v === undefined ? '' : html`<i class="g-mark" data-css="left:${pos(v)}%"></i>`}</div></div>`;
    })}`);
    const o = r?.lastRep ?? null;
    const ev = o?.evidence;
    set('t-last', !o ? html`<p class="muted">做完一次就會出現</p>` : html`<div class="t-verdict ${o.verdict}">${VERDICT_LABEL[o.verdict]}</div>
      <p class="note">${o.kind === 'recognized' ? '有效辨識' : `無法確認是不是${a.name}：${REASON_LABEL[o.reason ?? 'evidence']}`}${ev ? `・動作特徵 ${ev.met}／${ev.known} 項成立（至少 ${ev.need} 項）` : ''}${o.lacking ? `・少了：${o.lacking.join('、')}` : ''}${o.sources ? `・量測來源：${Object.values(o.sources).map((x) => SOURCE_LABEL[x] ?? x).join('、')}` : ''}</p>`);
    set('checks', checksHtml(d, o));
    const cov = o ? Math.round(o.score.coverage * 100) : null;
    const miss = o ? o.skipped.map((id) => a.checks.find((x) => x.id === id)?.label ?? id) : [];
    const sg = r ? gradeSet(r.grades, r.counts.attempts) : null;
    set('t-score', html`<div class="score-row"><span>這一次</span><b>${o && !o.partial ? o.score.score ?? '—' : '—'}</b><span>這組平均</span><b>${r?.set.score ?? '—'}</b>
      <span>評等</span><b>${o?.grade ?? '—'}</b><span>這組</span><b>${sg?.grade ?? '—'}</b></div>
      ${sg?.graded ? html`<p class="note">每一下：${countsText(sg.counts)}。評等看哪一類項目沒做到、幾項，不是從分數換算。</p>` : ''}
      <div class="cov"><span>判定覆蓋率</span><div class="bar"><i class="${cov === null ? '' : cov >= 70 ? 'hi' : cov >= 50 ? 'mid' : 'lo'}" data-css="width:${cov ?? 0}%"></i></div><b>${cov === null ? '—' : `${cov}%`}</b></div>
      ${miss.length ? html`<p class="note">沒有資料：${miss.join('、')}</p>` : ''}
      <p class="note">分數只給老師參考：看得清楚的項目裡，通過的權重比例。覆蓋率低於 ${CONFIG.score.minCoverage * 100}% 不給分。</p>
      <p class="note">規則 ${d.ruleVersion}・設定指紋 <b>${d.ruleKey}</b>・寬鬆度${d.toleranceLabel}。指紋不同的分數不能比較。</p>`);
    set('t-quality', html`${d.quality.points.map((p) => html`<div class="cov"><span>${p.label}</span><div class="bar"><i class="${p.vis >= 0.65 ? 'hi' : p.vis >= 0.5 ? 'mid' : 'lo'}" data-css="width:${Math.round(p.vis * 100)}%"></i></div><b>${p.vis >= 0.65 ? '清楚' : p.vis >= 0.5 ? '勉強' : '看不清'}</b></div>`)}
      <p class="note">這是「點看不看得清楚」，不是「判定準不準」。${d.quality.people > 1 ? `同時追蹤 ${d.quality.people} 人。` : ''}${d.quality.switches ? `追蹤對象換過 ${d.quality.switches} 次，換人那一刻的動作已中斷不計。` : ''}${d.quality.cameraMoving ? '鏡頭在動，位置類的量暫停計算。' : ''}${d.quality.calibrated === null ? '' : d.quality.calibrated ? '身高校正完成。' : '還沒完成身高校正。'}</p>
      ${d.rejected ? html`<p class="note">最近略過一個不是${a.name}的動作（${d.rejected.by.join('、')} 不符），不算嘗試。</p>` : ''}`);
    const p = d.perf, n = (x: number | null, u = '') => (x === null ? '—' : `${x}${u}`);
    set('t-perf', html`<table><tbody>
      <tr><td>相機</td><td>${n(p.cameraFps, ' FPS')}</td><td>姿態推論</td><td>${n(p.poseFps, ' FPS')}</td></tr>
      <tr><td>畫面</td><td>${n(p.renderFps, ' FPS')}</td><td>球體推論</td><td>${n(p.ballFps, ' FPS')}</td></tr>
      <tr><td>姿態耗時</td><td>${n(p.inferMs)}／${n(p.inferP95, ' 毫秒')}</td><td>球體耗時</td><td>${n(p.ballMs, ' 毫秒')}</td></tr>
      <tr><td>回饋延遲</td><td>${n(p.latencyMs, ' 毫秒')}</td><td>記憶體</td><td>${n(p.heapMb, ' MB')}＋影像 ${p.bufferMb} MB</td></tr></tbody></table>
      ${d.tooSlow ? html`<p class="warn-box">⚠ ${a.name}每秒至少要分析 ${d.tooSlow.need} 張，現在只有 ${d.tooSlow.got} 張，會漏掉動作。請換較快的裝置${/full/.test(d.model) ? '，或在設定把模型改成 lite' : ''}。</p>` : ''}
      ${d.camera ? html`<p class="note">${d.camera}</p>` : ''}
      <p class="note">${d.model}。姿態耗時是中位數／95 百分位。${p.latencyBasis === 'capture' ? '延遲從鏡頭拍下算到畫面更新。' : '瀏覽器沒有提供拍攝時間，延遲從畫面送到網頁開始算，實際會更長。'}</p>`);
    this.joints = d.joints;
    this.renderJoints();
    if (this.ruleFor !== a.id) { this.ruleFor = a.id; set('t-rules', rulesHtml(a)); }
    this.drawLive(d);
  }

  /** 主要量最近 8 秒的曲線 */
  private drawLive(d: TeacherData): void {
    const cv = $<HTMLCanvasElement>('t-live');
    // 大小只在變動時量：每次更新都 getBoundingClientRect 會強迫重排，慢的電腦上佔 8%
    if (!this.ro) { this.ro = new ResizeObserver(([e]) => { this.liveBox = e.contentRect; }); this.ro.observe(cv); this.liveBox = cv.getBoundingClientRect(); }
    const r = this.liveBox;
    if (!r.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext('2d')!, p = palette();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.width, r.height);
    const vs = this.hist.map((x) => x.v).filter((x): x is number => x !== undefined);
    if (vs.length < 2) return;
    const [, , unit, lo0, hi0] = d.action.display[0];
    const lo = lo0 ?? (unit === '°' ? 40 : Math.min(...vs)), hi = hi0 ?? (unit === '°' ? 180 : Math.max(...vs) + 0.01);
    const t1 = this.hist[this.hist.length - 1].t, X = (t: number) => r.width - ((t1 - t) / 8000) * r.width, Y = (v: number) => r.height - 4 - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (r.height - 8);
    const b = d.band(d.action.display[0][0]);
    if (b) { g.globalAlpha = 0.15; g.fillStyle = p.pass; const y = Y(b[1] ?? hi); g.fillRect(0, y, r.width, Y(b[0] ?? lo) - y); g.globalAlpha = 1; }
    g.strokeStyle = p.info; g.lineWidth = 2; g.beginPath();
    let pen = false;
    for (const q of this.hist) { if (q.v === undefined) { pen = false; continue; } if (pen) g.lineTo(X(q.t), Y(q.v)); else g.moveTo(X(q.t), Y(q.v)); pen = true; }
    g.stroke();
  }
}

/** 規則依據（教學要點、量測、文獻、限制、驗證程度） */
export function rulesHtml(a: ActionDef): SafeHtml {
  const s = a.science;
  const kinds = html`<h5>每一項回饋是哪一種資訊</h5><ul>${a.checks.map((c) => { const t = infoTypeOf(c); return html`<li><b>${c.label}</b>：<span class="tag info-${t}">${INFO_LABEL[t]}</span></li>`; })}</ul>
    <p class="note">直接量測：${INFO_NOTE.measured}模型推估：${INFO_NOTE.estimated}教學觀察提示：${INFO_NOTE.observe}無法判定：${INFO_NOTE.undetermined}</p>
    ${a.cannot?.length ? html`<h5>系統不會判定的事</h5><ul>${a.cannot.map((x) => html`<li>${x}</li>`)}</ul>` : ''}`;
  if (!s) return html`<p class="note">這個動作還沒有整理規則依據，門檻是教學慣例的初值，請以老師觀察為準。</p>${kinds}`;
  const ul = (xs: string[]) => html`<ul>${xs.map((x) => html`<li>${x}</li>`)}</ul>`;
  const B = { literature: '文獻', teaching: '教學慣例', video: '影片調整' };
  return html`<p class="note"><b>驗證程度：</b>${VALIDATION_LABEL[s.validation.level]}。${s.validation.note}</p>
    <h5>教學要點</h5>${ul(s.teaching)}<h5>系統量什麼</h5>${ul(s.measures)}${kinds}
    <h5>門檻從哪裡來</h5><ul>${s.thresholds.map((t) => html`<li><b>${a.checks.find((c) => c.id === t.check)?.label ?? t.check}</b>（${B[t.basis]}）：${t.note}</li>`)}</ul>
    <h5>限制</h5>${ul(s.limits)}<h5>初學者</h5><p class="note">${s.novice}</p>
    ${s.sources.length ? html`<h5>參考資料</h5><ul>${s.sources.map((x) => { const u = safeHttps(x.url); return html`<li>${u ? html`<a href="${u}" target="_blank" rel="noreferrer noopener">${x.title}</a>` : x.title}</li>`; })}</ul>` : ''}`;
}
