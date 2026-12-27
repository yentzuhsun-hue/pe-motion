// 負責：裝置診斷頁（diag.html）——不載入模型就能看的裝置能力與相容性提醒、版本、這台裝置的顯示卡紀錄，
//   以及按了才跑的 10 秒短測試：分段量「下載核對模型／準備引擎／第一次推論」，之後量實際每秒分析幾張、每張多久。
// 原則：所有檢查都在這台裝置上做，不上傳、不存影像；顯示卡名稱只顯示在畫面上。測試出錯就停，不自動重試、不自動重新整理。
// 不負責：正式上課的流程（ui/app.ts）。
import lock from '../../assets.lock.json';
import pkg from '../../package.json';
import { CONFIG } from '../config';
import { capability, forgetDevice, LIGHT_MAX_FPS, readDevice, recentGpuTrouble, STAGE_LABEL, type EngineStage } from '../pose/device';
import { PoseTracker } from '../pose/landmarker';
import { builtinActions } from '../rules/registry';
import { html, setHtml, type SafeHtml } from '../ui/html';
import { loadSettings } from '../ui/settings';
import { syncLogos } from '../ui/brand';
import { skipOpening } from '../ui/opening';
import { applyTheme } from '../ui/theme/theme';
import { VERSION } from '../version';

const $ = (id: string) => document.getElementById(id)!;
const TEST_SEC = 10;
const fmtTime = (t: number) => (t ? new Date(t).toLocaleString('zh-TW', { hour12: false }) : '—');

interface TestResult {
  delegate: 'GPU' | 'CPU'; source: string; stage: EngineStage;
  timings: PoseTracker['timings']; fps: number | null; p50: number | null; p95: number | null;
  detectRate: number | null; lost: boolean; error: string | null; done: boolean;
}
let running = false;
let result: TestResult | null = null;

function staticPage(): SafeHtml {
  const cap = capability(), dev = readDevice();
  const model = lock.files.find((f) => f.path.endsWith('pose_landmarker_lite.task'));
  const sw = 'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? '有（離線快取接手中）' : '有，但這一頁還沒由它接手') : '沒有';
  return html`
  <header class="row"><h1>裝置診斷</h1><a class="btn ghost" href="./">回到上課畫面</a></header>
  <p class="note">這一頁的檢查都在這台裝置上做，不上傳、不存影像。顯示卡名稱只顯示在這裡，不會存下來。短測試要用到相機時，請先關掉上課畫面的相機。</p>
  <section aria-labelledby="h-warn"><h2 id="h-warn">相容性提醒</h2>
    ${cap.warnings.length ? cap.warnings.map((w) => html`<p class="warn-box">⚠ ${w}</p>`) : html`<p class="ok">沒有發現已知的問題。</p><p class="note">這只代表沒有符合已知問題的條件，不代表這台裝置一定順。請按下面的「開始測試」實際量一次。</p>`}
  </section>
  <section aria-labelledby="h-dev"><h2 id="h-dev">這台裝置</h2><table><tbody>
    <tr><th>WebGL2</th><td>${cap.webgl2 ? '有' : '沒有（無法分析）'}</td></tr>
    <tr><th>顯示卡</th><td>${cap.renderer ?? '瀏覽器沒有提供'}${cap.software ? '（軟體模擬）' : ''}</td></tr>
    <tr><th>WebAssembly SIMD</th><td>${cap.wasmSimd ? '有' : '沒有'}</td></tr>
    <tr><th>處理器核心</th><td>${cap.cores ?? '瀏覽器沒有提供'}</td></tr>
    <tr><th>記憶體（概略）</th><td>${cap.memoryGb ? `約 ${cap.memoryGb} GB` : '瀏覽器沒有提供'}</td></tr>
    <tr><th>OffscreenCanvas</th><td>${cap.offscreen ? '有' : '沒有'}</td></tr>
    <tr><th>Service Worker</th><td>${sw}</td></tr>
  </tbody></table></section>
  <section aria-labelledby="h-ver"><h2 id="h-ver">版本</h2><table><tbody>
    <tr><th>PE MOTION</th><td>${VERSION.text}</td></tr>
    <tr><th>姿態模型</th><td>MediaPipe Pose Landmarker lite（float16，第 ${model?.version ?? '?'} 版），SHA-256 ${model?.sha256.slice(0, 12) ?? '?'}…，${model ? (model.bytes / 1048576).toFixed(1) : '?'} MB</td></tr>
    <tr><th>推論程式</th><td>@mediapipe/tasks-vision ${pkg.dependencies['@mediapipe/tasks-vision']}</td></tr>
    <tr><th>動作規則</th><td>${[...builtinActions().values()].length} 個內建動作</td></tr>
  </tbody></table></section>
  <section aria-labelledby="h-test"><h2 id="h-test">短測試（${TEST_SEC} 秒）</h2>
    <p class="note">分段量：下載並核對檔案 → 準備推論引擎 → 第一次分析畫面 → 之後每秒分析幾張。開發用的 Intel Mac 上，顯示卡出問題都卡在「第一次分析畫面」。出錯就停下來，不會自動重試。</p>
    <div class="row">
      <label>分析方式 <select id="d-delegate"><option value="GPU">顯示卡</option><option value="CPU">輕量（CPU，每秒最多 ${LIGHT_MAX_FPS} 張）</option></select></label>
      <button class="btn primary" id="d-camera">用相機測</button>
      <button class="btn" id="d-file">選一支影片測</button>
      <input id="d-file-input" type="file" accept="video/*" class="hidden" aria-label="選一支影片" tabindex="-1" />
    </div>
    <video id="d-video" muted playsinline class="hidden" aria-label="測試畫面（只在這台裝置）"></video>
    <div id="d-result"></div>
  </section>
  <section aria-labelledby="h-rec"><h2 id="h-rec">這台裝置的紀錄</h2><div id="d-record"></div></section>`;
}

function renderRecord(): void {
  const d = readDevice();
  setHtml($('d-record'), html`<table><tbody>
    <tr><th>顯示卡出問題的次數</th><td>${d.gpuFailures}${d.gpuFailures ? `（最近一次 ${fmtTime(d.lastFailureAt)}）` : ''}</td></tr>
    <tr><th>上一次第一次分析</th><td>${d.lastFirst ? `${d.lastFirst.ms} 毫秒（${d.lastFirst.delegate === 'GPU' ? '顯示卡' : '輕量'}，${fmtTime(d.lastFirst.at)}）` : '—'}</td></tr>
    <tr><th>「自動」會用</th><td>${recentGpuTrouble(d) ? '輕量模式（最近顯示卡出過問題）' : '顯示卡'}</td></tr>
  </tbody></table>
  <p class="note">只記次數和時間，沒有任何學生資料。顯示卡或瀏覽器更新後，可以清除紀錄讓「自動」重新用顯示卡。</p>
  <button class="btn ghost" id="d-forget">清除這台裝置的紀錄</button>`);
  $('d-forget').addEventListener('click', () => { forgetDevice(); renderRecord(); });
}

function renderResult(): void {
  const r = result;
  if (!r) { setHtml($('d-result'), html``); return; }
  const ms = (x: number | undefined | null, u = ' 毫秒') => (x === undefined || x === null ? '—' : `${x}${u}`);
  const order: EngineStage[] = ['model', 'init', 'first', 'ready'];
  const at = order.indexOf(r.stage);
  const need = [...builtinActions().values()].map((a) => ({ name: a.name, fps: a.needs?.minFps ?? CONFIG.perf.minFps })).filter((a) => r.fps !== null && r.done && r.fps < a.fps);
  setHtml($('d-result'), html`
    <div class="stages">
      ${order.map((s, i) => html`<div class="stage ${i === at ? 'on' : ''}"><span>${STAGE_LABEL[s]}</span><b>${s === 'model' ? ms(r.timings.model) : s === 'init' ? ms(r.timings.init) : s === 'first' ? ms(r.timings.first) : r.fps === null ? '—' : `${r.fps} 張／秒`}</b></div>`)}
    </div>
    <table><tbody>
      <tr><th>方式／來源</th><td>${r.delegate === 'GPU' ? '顯示卡' : `輕量（CPU，每秒最多 ${LIGHT_MAX_FPS} 張）`}／${r.source}</td></tr>
      <tr><th>每張分析時間</th><td>中位數 ${ms(r.p50)}，95 百分位 ${ms(r.p95)}</td></tr>
      <tr><th>畫面裡有找到人</th><td>${r.detectRate === null ? '—' : `${Math.round(r.detectRate * 100)}% 的分析`}</td></tr>
      <tr><th>狀態</th><td>${r.error ? html`<b>停止：</b>${r.error}` : r.lost ? '顯示卡被收走，測試已停止（不自動重試）' : r.done ? '完成' : `${STAGE_LABEL[r.stage]}…`}</td></tr>
    </tbody></table>
    ${r.timings.first !== undefined && r.timings.first > 4000 ? html`<p class="warn-box">⚠ 第一次分析花了 ${(r.timings.first / 1000).toFixed(1)} 秒，顯示卡可能不穩。上課建議改用輕量模式。</p>` : ''}
    ${need.length ? html`<p class="warn-box">⚠ 用這種方式每秒只能分析約 ${r.fps} 張，下面這些動作建議至少 ${Math.min(...need.map((n) => n.fps))}–${Math.max(...need.map((n) => n.fps))} 張，可能漏掉動作：${need.map((n) => n.name).join('、')}</p>` : ''}
    <p class="note">這是這台裝置、這個瀏覽器、現在這個時候的一次量測；開著其他程式、電源模式不同時數字會變。</p>`);
}

async function runTest(source: 'camera' | File): Promise<void> {
  if (running) return;
  running = true;
  const delegate = ($('d-delegate') as HTMLSelectElement).value === 'CPU' ? 'CPU' : 'GPU';
  const video = $('d-video') as HTMLVideoElement;
  let stream: MediaStream | null = null, url = '';
  const tr = new PoseTracker(CONFIG.smoothing);
  tr.maxFps = delegate === 'CPU' ? LIGHT_MAX_FPS : 0;
  result = { delegate, source: source === 'camera' ? '相機' : '影片', stage: 'idle', timings: {}, fps: null, p50: null, p95: null, detectRate: null, lost: false, error: null, done: false };
  tr.onStage = (s) => { result!.stage = s; result!.timings = { ...tr.timings }; renderResult(); };
  for (const b of ['d-camera', 'd-file']) ($(b) as HTMLButtonElement).disabled = true;
  try {
    if (source === 'camera') { stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false }); video.srcObject = stream; }
    else { url = URL.createObjectURL(source); video.src = url; video.loop = true; }
    video.classList.remove('hidden');
    await video.play();
    await tr.load('lite', 1, delegate);
    const times: number[] = [];
    let found = 0, n = 0;
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const step = (now: number) => {
        if (tr.contextLost || now - t0 > TEST_SEC * 1000) { done(); return; }
        const s = performance.now(), r = tr.detect(video, now), dt = performance.now() - s;
        if (r !== 'same') { n++; if (r) found++; if (tr.stage === 'ready' && n > 1) times.push(dt); }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    const el = (performance.now() - t0) / 1000;
    times.sort((a, b) => a - b);
    Object.assign(result, {
      timings: { ...tr.timings }, lost: tr.contextLost, done: !tr.contextLost,
      fps: n > 1 ? Math.round(((n - 1) / el) * 10) / 10 : null,
      p50: times.length ? Math.round(times[times.length >> 1]) : null, p95: times.length ? Math.round(times[Math.floor(times.length * 0.95)]) : null,
      detectRate: n ? found / n : null,
    });
  } catch (e) {
    result.error = e instanceof Error ? `${e.name}：${e.message.slice(0, 160)}` : '未知的錯誤';
  } finally {
    tr.close();
    stream?.getTracks().forEach((t) => t.stop());
    video.pause(); video.removeAttribute('src'); video.srcObject = null; video.load(); video.classList.add('hidden');
    if (url) URL.revokeObjectURL(url);
    running = false;
    for (const b of ['d-camera', 'd-file']) ($(b) as HTMLButtonElement).disabled = false;
    renderResult(); renderRecord();
  }
}

applyTheme(loadSettings().theme);
syncLogos();
setHtml($('diag'), staticPage());
// 從這裡回到上課畫面：不用再按一次開場畫面
document.querySelectorAll('a[href="./"]').forEach((a) => a.addEventListener('click', () => skipOpening()));
renderRecord();
$('d-camera').addEventListener('click', () => void runTest('camera'));
$('d-file').addEventListener('click', () => ($('d-file-input') as HTMLInputElement).click());
$('d-file-input').addEventListener('change', (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void runTest(f); });
// 離開這一頁：相機一定關掉
window.addEventListener('pagehide', () => { const v = $('d-video') as HTMLVideoElement; (v.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop()); });
