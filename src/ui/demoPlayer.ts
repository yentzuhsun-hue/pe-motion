// 負責：「怎麼做」最上面的標準示範動畫：重複播放、暫停、慢動作、換角度看。不用開相機、不用先錄影片。
// 不負責：動畫怎麼算（stdDemo.ts）、怎麼畫（figurePaint.ts）。
import { DEMO_MOVES } from './demoMoves';
import { paintDemo, paintTop } from './figurePaint';
import { html, setHtml, type SafeHtml } from './html';
import { ICON } from './icons';
import { buildDemo, demoPoseFrame, nameAt, stageOf, turnWord, widest, type Stage, type StdDemo } from './stdDemo';
import { twistOf, type View } from './figure';
import { jointAngles } from '../kinematics/joints';
import { jointTable } from './jointTable';

const VIEWS: [View, string][] = [['side', '側面'], ['front', '正面'], ['oblique', '斜 45 度']];
/** 播放用每秒 90 幀算：慢動作時才不會一格一格跳 */
const PLAY_FPS = 90;
/** 揮拍、投球最快的那一段（Move.slow），慢動作時再放慢到這個速度 */
const SWING_SPEED = 0.16;
/** 播完停一下再從頭（毫秒） */
const REST_MS = 700;

export const hasDemo = (id: string): boolean => id in DEMO_MOVES;

export function demoHtml(id: string, name: string, mirrored: boolean): SafeHtml | '' {
  const m = DEMO_MOVES[id];
  if (!m) return '';
  const names = [...new Set(m.keys.flatMap((k) => (k.name ? [k.name] : [])))];
  // 兩個人一前一後，正面看會疊在一起
  const views = VIEWS.filter(([v]) => !(m.second && v === 'front'));
  return html`<section class="howto-std">
    <h3>標準示範（動畫）</h3>
    <div class="std-stage${m.top ? ' has-top' : ''}"><canvas id="std-canvas" role="img" aria-label="${name}的標準示範動畫。順序：${names.join('、')}"></canvas>${m.top ? html`<div class="std-top"><canvas id="std-top" role="img" aria-label="從上面看：肩膀和髖部各轉到哪裡"></canvas><p><small>從上面看</small><span><i class="sh">肩膀</i><i class="hip">髖部</i></span><b id="std-twist"></b><em id="std-turn"></em></p></div>` : ''}<p id="std-phase" class="std-phase"></p></div>
    <div class="std-ctl">
      <button type="button" class="btn" id="std-play"></button>
      <button type="button" class="btn" id="std-slow" aria-pressed="true">慢動作</button>
      <span class="seg" role="radiogroup" aria-label="從哪邊看">${views.map(([v, t]) => html`<button type="button" role="radio" data-view="${v}" aria-checked="${v === m.view}">${t}</button>`)}</span>
    </div>
    <details class="std-joints" id="std-joints"><summary>關節角度</summary><div></div></details>
    <p class="note">電腦照這個動作的要點畫的動畫，${mirrored ? '已經換成左手的方向' : '不是真人'}；也不是專家認證的標準動作，老師說的不一樣時聽老師的。手上淡黃色的那一面是掌心。</p>
  </section>`;
}

/** 開始播。回傳停止的函式（關視窗時呼叫） */
export function playDemo(root: HTMLElement, id: string, mirrored: boolean): () => void {
  const m = DEMO_MOVES[id], cv = root.querySelector<HTMLCanvasElement>('#std-canvas');
  if (!m || !cv) return () => {};
  const g = cv.getContext('2d')!, phase = root.querySelector<HTMLElement>('#std-phase')!, play = root.querySelector<HTMLButtonElement>('#std-play')!, slow = root.querySelector<HTMLButtonElement>('#std-slow')!;
  let d: StdDemo, stage: Stage, speed = 0.5, t = 0, last = 0, raf = 0, seen = true, stopped = false, shown = '';
  // 系統設定成「減少動態效果」：先停在關鍵的那一刻，按了才播
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!playing) t = m.keyAt;

  const box = root.querySelector<HTMLDetailsElement>('#std-joints')!, list = box.querySelector('div')!;
  const top = root.querySelector<HTMLCanvasElement>('#std-top'), twist = root.querySelector<HTMLElement>('#std-twist'), turn = root.querySelector<HTMLElement>('#std-turn');
  let listed = 0, most: number | undefined;
  const above = (i: number) => {
    if (!top || !twist || !turn) return;
    const px = Math.max(1, Math.round(top.clientWidth * Math.min(2, devicePixelRatio || 1))), f = d.frames[i];
    if (top.width !== px) top.width = top.height = px;
    paintTop(top.getContext('2d')!, f.figs[0], px, mirrored);
    // 取到 5 度：數字不會一直跳
    const deg = `差 ${Math.round(Math.abs(twistOf(f.figs[0])) / 5) * 5} 度`, word = turnWord(d, f.t, most);
    if (twist.textContent !== deg) twist.textContent = deg;
    if (turn.textContent !== word) turn.textContent = word;
  };
  /** 關節角度表：播放時每 0.15 秒換一次數字就好，太快看不清楚 */
  const angles = (i: number, now: number) => {
    if (!box.open || (playing && now - listed < 150)) return;
    listed = now;
    const { world, visibility } = demoPoseFrame(d.frames[i], stage), v = jointAngles(world, visibility, 0.5);
    // 左撇子：畫面左右翻轉，數字也要換邊
    const now2 = mirrored ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.includes('left_') ? k.replace('left_', 'right_') : k.replace('right_', 'left_'), x])) : v;
    setHtml(list, jointTable([{ now: now2 }], m.second ? '接棒的人，跟著動畫變' : '跟著動畫變'));
  };
  const draw = () => {
    const i = Math.min(d.frames.length - 1, Math.max(0, Math.round((t / d.ms) * (d.frames.length - 1))));
    const w = Math.max(1, Math.round(cv.clientWidth * Math.min(2, devicePixelRatio || 1))), h = Math.round((w * stage.h) / stage.w), key = `${i}|${w}|${d.view}|${box.open}`;
    angles(i, performance.now());
    if (key === shown) return;
    shown = key;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    paintDemo(g, d.frames[i], d, stage, w, h, mirrored, 1, box.open, true);
    above(i);
    const n = nameAt(m, d.frames[i].t);
    if (phase.textContent !== n) phase.textContent = n;
  };
  const label = () => { setHtml(play, html`<span data-icon>${playing ? ICON.pause : ICON.play}</span>${playing ? '暫停' : '播放'}`); };
  const run = (now: number) => {
    if (stopped || !playing || !seen) return;
    const fast = speed !== 1 && m.slow && t >= m.slow[0] && t < m.slow[1];
    t += Math.min(100, now - last) * (fast ? SWING_SPEED : speed); last = now;
    if (t > d.ms + REST_MS * speed) t = 0;
    draw();
    raf = requestAnimationFrame(run);
  };
  const go = () => { cancelAnimationFrame(raf); last = performance.now(); if (playing && seen && !stopped) raf = requestAnimationFrame(run); };
  const view = (v: View) => {
    d = buildDemo(m, v, PLAY_FPS); stage = stageOf(d); most = widest(d)?.t; shown = '';
    cv.style.aspectRatio = `${stage.w} / ${stage.h}`;
    cv.style.setProperty('--ratio', String(stage.w / stage.h));
    draw();
  };
  play.addEventListener('click', () => { playing = !playing; if (playing && t >= d.ms) t = 0; label(); go(); });
  box.addEventListener('toggle', () => { listed = 0; draw(); });
  slow.addEventListener('click', () => { speed = speed === 1 ? 0.5 : 1; slow.setAttribute('aria-pressed', String(speed !== 1)); });
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('.std-ctl [data-view]')];
  tabs.forEach((b) => b.addEventListener('click', () => { tabs.forEach((x) => x.setAttribute('aria-checked', String(x === b))); view(b.dataset.view as View); }));
  // 捲到看不見就不畫（手機一邊開著相機一邊看時省電）
  const io = new IntersectionObserver(([e]) => { const was = seen; seen = e.isIntersecting; if (seen && !was) go(); });
  io.observe(cv);
  const ro = new ResizeObserver(() => draw());
  view(m.view); label(); ro.observe(cv); go();
  return () => { stopped = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); };
}
