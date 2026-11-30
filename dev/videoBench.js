// 開發用：拿本機影片檔取代鏡頭，跑整條流程做可行性驗證。只在 npm run dev 時可用，不會進到 dist/。
//
// 用法（瀏覽器 console）：
//   const b = await import('/dev/videoBench.js')
//   await b.live('/dev/videos/squat_demo_side.webm')         // 把影片當鏡頭，整個 App 照常跑
//   await b.measure('/dev/videos/squats_wikipedia_480p.webm', { model: 'lite' })  // 逐幀量推論耗時與偵測率
//
// measure 用「跳到指定時間 → 推論」的方式逐幀處理，不受分頁是否在前景影響，結果可重現。

/** 把影片接成假鏡頭，啟動 App */
export async function live(src, { rate = 1 } = {}) {
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.loop = true; v.playbackRate = rate; v.playsInline = true;
  await v.play();
  navigator.mediaDevices.getUserMedia = async () => v.captureStream();
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'file', label: src }];
  const { App } = await import('/src/ui/app.ts');
  for (const id of ['btn-action', 'btn-settings', 'btn-report', 'btn-skeleton', 'btn-help', 'student', 'hand']) {
    const el = document.getElementById(id); el?.replaceWith(el.cloneNode(true));
  }
  const app = new App();
  await Promise.race([app.init(), new Promise((r) => setTimeout(r, 30000))]);
  window.__benchApp = app;
  return { app, video: v };
}

/** 跳到 t 秒。無頭 Chrome 偶爾不送 seeked 事件，所以加逾時，並回傳是否真的跳到了 */
const seek = (v, t) => new Promise((res) => {
  const done = (ok) => { clearTimeout(timer); v.removeEventListener('seeked', onSeeked); res(ok); };
  const onSeeked = () => done(true);
  const timer = setTimeout(() => done(false), 3000);
  v.addEventListener('seeked', onSeeked);
  v.currentTime = t;
});
/** 影片掛在頁面上才會解碼出畫面（無頭 Chrome 尤其如此） */
const attach = (v) => { Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '320px', opacity: '0.01', pointerEvents: 'none' }); document.body.appendChild(v); };

/**
 * 逐幀推論，回傳：每幀推論耗時（中位數 / p90）、有偵測到人的比例、各關鍵點平均可信度。
 * fps：取樣幀率（預設 30）；maxSec：最多處理幾秒。
 */
export async function measure(src, { model = 'lite', fps = 30, maxSec = 20, onFrame } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load(model);
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
  const dur = Math.min(v.duration, maxSec);
  const times = []; let found = 0; let n = 0;
  const visSum = new Array(33).fill(0);
  // 暖機：前 10 幀不計時
  for (let i = 0; i < Math.ceil(dur * fps); i++) {
    await seek(v, i / fps);
    const t0 = performance.now();
    const res = tr.detect(v, i * (1000 / fps) + 1);
    const ms = performance.now() - t0;
    if (res === 'same') continue;
    n++;
    if (i >= 10) times.push(ms);
    if (res) { found++; res.visibility.forEach((x, k) => (visSum[k] += x)); }
    onFrame?.(i, res);
  }
  times.sort((a, b) => a - b);
  const q = (p) => +times[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(1);
  return {
    src, model, delegate: tr.delegate, frames: n, size: `${v.videoWidth}×${v.videoHeight}`,
    inferMs: { median: q(0.5), p90: q(0.9) },
    estFps: Math.round(1000 / q(0.5)),
    detectRate: +(found / Math.max(1, n)).toFixed(2),
    meanVisibility: { knee: +((visSum[25] + visSum[26]) / 2 / Math.max(1, found)).toFixed(2), ankle: +((visSum[27] + visSum[28]) / 2 / Math.max(1, found)).toFixed(2), wrist: +((visSum[15] + visSum[16]) / 2 / Math.max(1, found)).toFixed(2) },
  };
}

/**
 * 把影片逐幀跑完整條規則管線（姿態 → metrics → 引擎），回傳計數結果，供和人工計數比對。
 * 回傳：每次動作的時間、分數、未通過與跳過的項目、計數用 metric 的時間序列（每 0.1 秒一點）、
 * 以及各關鍵點 visibility 的分布（決定 minConfidence 門檻用）。
 */
export async function count(src, { actionId = 'squat', model = 'lite', fps = 30, maxSec = 120, tolerance = 'normal', hand = 'right', startSec = 0, extra = [] } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const { MetricComputer, missingPoints } = await import('/src/rules/metrics.ts');
  const { RuleEngine } = await import('/src/rules/engine.ts');
  const { listActions } = await import('/src/rules/registry.ts');
  const { LANDMARK_NAMES } = await import('/src/pose/landmarks.ts');
  const action = listActions().find((a) => a.id === actionId);
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load(model);
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  attach(v);
  await new Promise((r, j) => {
    v.addEventListener('loadeddata', r, { once: true });
    v.addEventListener('error', () => j(new Error(`無法解碼 ${src}`)), { once: true });
    setTimeout(() => j(new Error(`載入逾時 ${src}`)), 15000);
  });
  let seekTimeouts = 0;
  const end = Math.min(v.duration, startSec + maxSec);
  const mc = new MetricComputer(action.metrics);
  const eng = new RuleEngine(action, { tolerance });
  const repMetric = action.repRule?.metric ?? null;
  const reps = [], series = [], lostSpans = [];
  const visAll = LANDMARK_NAMES.map(() => []);
  let lastSeen = -Infinity, lost = true, frames = 0, found = 0;
  for (let i = Math.round(startSec * fps); i < Math.ceil(end * fps); i++) {
    const t = i / fps;
    if (!(await seek(v, t))) seekTimeouts++;
    window.__countProgress = `${t.toFixed(1)} / ${end.toFixed(1)} 秒`;
    const ms = i * (1000 / fps) + 1;
    const res = tr.detect(v, ms);
    if (res === 'same') continue;
    frames++;
    if (res) { found++; lastSeen = ms; res.visibility.forEach((x, k) => visAll[k].push(x)); }
    const nowLost = ms - lastSeen > CONFIG.pose.lostAfterMs;
    if (nowLost && !lost) { eng.interrupt(); mc.reset(); lostSpans.push(+t.toFixed(2)); }
    lost = nowLost;
    if (!res) continue;
    const frame = { world: res.world, visibility: res.visibility, hand };
    const s = mc.compute(frame, CONFIG.pose.minVisibility, ms);
    const missing = missingPoints(action.landmarksRequired, frame, CONFIG.pose.minVisibility);
    const r = eng.update(ms, s.values, missing, s.conf);
    // extra：另外記錄的 metric（值, 可信度），用來決定門檻
    if (i % Math.max(1, Math.round(fps / 10)) === 0 && (repMetric || extra.length)) series.push([+t.toFixed(1), !repMetric || s.values[repMetric] === undefined ? null : Math.round(s.values[repMetric]),
      ...extra.map((m) => s.values[m] === undefined ? null : [+s.values[m].toFixed(2), +(s.conf[m] ?? 0).toFixed(2)]), r.phase]);
    for (const e of r.events) {
      if (e.type !== 'rep' && e.type !== 'partial') continue;
      reps.push({ type: e.type, t: +t.toFixed(2), dur: +(e.durationMs / 1000).toFixed(2), score: e.score.score, failed: e.failed, skipped: e.skipped, features: e.features });
    }
  }
  const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
  const visSummary = Object.fromEntries(['left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle', 'left_shoulder', 'right_shoulder'].map((n) => {
    const k = LANDMARK_NAMES.indexOf(n);
    return [n, { p10: pct(visAll[k], 0.1), p50: pct(visAll[k], 0.5) }];
  }));
  return {
    src, actionId, model, frames, seekTimeouts, detectRate: +(found / Math.max(1, frames)).toFixed(2), duration: +v.duration.toFixed(1),
    repCount: reps.filter((r) => r.type === 'rep').length, partials: reps.filter((r) => r.type === 'partial').length,
    reps, lostAt: lostSpans, visibility: visSummary, series,
  };
}

/**
 * 產生一張縮圖總表（每 step 秒一格，左上角標時間），放在頁面最上層，給人工數次數用。
 * 回傳 canvas；再呼叫一次會換掉前一張。
 */
export async function contactSheet(src, { from = 0, to = 30, step = 0.5, cols = 10, w = 160, crop = [0, 0, 1, 1] } = {}) {
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
  to = Math.min(to, v.duration);
  // crop：[x0, y0, x1, y1]，0–1 的比例，只截取畫面中人所在的區域
  const sx = crop[0] * v.videoWidth, sy = crop[1] * v.videoHeight;
  const sw = (crop[2] - crop[0]) * v.videoWidth, sh = (crop[3] - crop[1]) * v.videoHeight;
  const h = Math.round((w * sh) / sw);
  const n = Math.floor((to - from) / step) + 1;
  const rows = Math.ceil(n / cols);
  const c = document.createElement('canvas');
  c.width = cols * w; c.height = rows * h;
  const g = c.getContext('2d');
  for (let i = 0; i < n; i++) {
    const t = from + i * step;
    await seek(v, t);
    const x = (i % cols) * w, y = Math.floor(i / cols) * h;
    g.drawImage(v, sx, sy, sw, sh, x, y, w, h);
    g.font = 'bold 14px system-ui'; g.lineWidth = 3; g.strokeStyle = 'black'; g.fillStyle = 'white';
    g.strokeText(t.toFixed(1), x + 4, y + 16); g.fillText(t.toFixed(1), x + 4, y + 16);
  }
  document.getElementById('__sheet')?.remove();
  c.id = '__sheet';
  Object.assign(c.style, { position: 'fixed', inset: '0', zIndex: '9999', width: '100vw', height: 'auto', background: 'black' });
  document.body.appendChild(c);
  return { width: c.width, height: c.height, frames: n, duration: +v.duration.toFixed(1) };
}

/**
 * 和 count 相同，但用「慢速播放 + requestVideoFrameCallback」逐幀處理，不用 seek。
 * 關鍵影格很稀的影片（seek 一次要解碼好幾秒）用這個快很多。rate 越低越不會漏幀。
 * 回傳 framesSeen / framesExpected，可確認有沒有漏幀。
 */
export async function countPlay(src, { actionId = 'squat', model = 'lite', rate = 0.35, tolerance = 'normal', hand = 'right', maxSec = 600 } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const { MetricComputer, missingPoints } = await import('/src/rules/metrics.ts');
  const { RuleEngine } = await import('/src/rules/engine.ts');
  const { listActions } = await import('/src/rules/registry.ts');
  const { LANDMARK_NAMES } = await import('/src/pose/landmarks.ts');
  const action = listActions().find((a) => a.id === actionId);
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load(model);
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto'; v.playsInline = true;
  // Chrome 已不支援 Theora（.ogv），這類檔案永遠不會 loadeddata：逾時就丟錯，不要卡住整批
  await new Promise((r, j) => {
    v.addEventListener('loadeddata', r, { once: true });
    v.addEventListener('error', () => j(new Error(`無法解碼 ${src}`)), { once: true });
    setTimeout(() => j(new Error(`載入逾時 ${src}`)), 15000);
  });
  const end = Math.min(v.duration, maxSec);
  const mc = new MetricComputer(action.metrics);
  const eng = new RuleEngine(action, { tolerance });
  const repMetric = action.repRule?.metric ?? null;
  const reps = [], series = [], lostSpans = [];
  const visAll = LANDMARK_NAMES.map(() => []);
  let lastSeen = -Infinity, lost = true, frames = 0, found = 0, lastSeries = -1, stalls = 0;
  // 影片要掛在頁面上才會真的繪製，requestVideoFrameCallback 才會每幀觸發（無頭 Chrome 尤其如此）
  Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '320px', opacity: '0.01', pointerEvents: 'none' });
  document.body.appendChild(v);
  v.playbackRate = rate;
  await v.play();
  await new Promise((done) => {
    const onFrame = (_now, meta) => {
      const t = meta.mediaTime;
      window.__countProgress = `${t.toFixed(1)} / ${end.toFixed(1)} 秒`;
      if (t >= end || v.ended) { v.pause(); done(); return; }
      const ms = t * 1000 + 1;
      const res = tr.detect(v, ms);
      if (res !== 'same') {
        frames++;
        if (res) { found++; lastSeen = ms; res.visibility.forEach((x, k) => visAll[k].push(x)); }
        const nowLost = ms - lastSeen > CONFIG.pose.lostAfterMs;
        if (nowLost && !lost) { eng.interrupt(); mc.reset(); lostSpans.push(+t.toFixed(2)); }
        lost = nowLost;
        if (res) {
          const frame = { world: res.world, visibility: res.visibility, hand };
          const s = mc.compute(frame, CONFIG.pose.minVisibility, ms);
          const missing = missingPoints(action.landmarksRequired, frame, CONFIG.pose.minVisibility);
          const r = eng.update(ms, s.values, missing, s.conf);
          if (repMetric && t - lastSeries >= 0.1) { lastSeries = t; series.push([+t.toFixed(1), s.values[repMetric] === undefined ? null : Math.round(s.values[repMetric])]); }
          for (const e of r.events) {
            if (e.type !== 'rep' && e.type !== 'partial') continue;
            reps.push({ type: e.type, t: +t.toFixed(2), dur: +(e.durationMs / 1000).toFixed(2), score: e.score.score, failed: e.failed, skipped: e.skipped, features: e.features });
          }
        }
      }
      v.requestVideoFrameCallback(onFrame);
    };
    v.requestVideoFrameCallback(onFrame);
    v.addEventListener('ended', () => done(), { once: true });
    // 看門狗：無頭 Chrome 偶爾會停止送幀，3 秒沒有新幀就暫停再播放一次
    let lastT = -1;
    const dog = setInterval(() => {
      if (v.ended || v.currentTime >= end) { clearInterval(dog); return; }
      if (v.currentTime === lastT) { stalls++; v.pause(); v.play().catch(() => {}); }
      lastT = v.currentTime;
    }, 3000);
    v.addEventListener('ended', () => clearInterval(dog), { once: true });
  });
  v.remove();
  const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
  const visSummary = Object.fromEntries(['left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle', 'left_shoulder', 'right_shoulder'].map((n) => {
    const k = LANDMARK_NAMES.indexOf(n);
    return [n, { p10: pct(visAll[k], 0.1), p50: pct(visAll[k], 0.5) }];
  }));
  return {
    src, actionId, model, rate, stalls, framesSeen: frames, framesExpected: Math.round(end * 30), detectRate: +(found / Math.max(1, frames)).toFixed(2), duration: +v.duration.toFixed(1),
    repCount: reps.filter((r) => r.type === 'rep').length, partials: reps.filter((r) => r.type === 'partial').length,
    reps, lostAt: lostSpans, visibility: visSummary, series,
  };
}

/**
 * 身高校正的可重複性：整段影片持續餵給 Calibrator，每完成一次就記下結果並重來。
 * 同一個人、同一個距離的多次校正彼此差多少，就是校正的重複誤差。
 * 另外記錄蹲下時「目前軀幹像素 ÷ 校正時軀幹像素」的範圍，評估之後用軀幹長度修正距離變化是否可行。
 */
export async function calibrateRun(src, { fps = 15, maxSec = 200 } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const { Calibrator } = await import('/src/pose/calibration.ts');
  const { angle } = await import('/src/kinematics/index.ts');
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load('lite');
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  attach(v);
  await new Promise((r, j) => { v.addEventListener('loadeddata', r, { once: true }); setTimeout(() => j(new Error('載入逾時')), 15000); });
  const W = v.videoWidth, H = v.videoHeight;
  const end = Math.min(v.duration, maxSec);
  const cal = new Calibrator();
  const results = [];
  const diag = {}; const straightSamples = []; let lastProg = 0, maxProg = 0;
  const torsoRatios = [];
  let last = null;
  for (let i = 0; i < Math.ceil(end * fps); i++) {
    const t = i / fps;
    await seek(v, t);
    window.__countProgress = `${t.toFixed(1)} / ${end.toFixed(1)} 秒`;
    const res = tr.detect(v, i * (1000 / fps) + 1);
    if (!res || res === 'same') continue;
    const st = cal.push(t * 1000, res, W, H);
    const key = st.phase === 'waiting' ? st.reason : st.phase;
    diag[key] = (diag[key] ?? 0) + 1;
    if (st.phase === 'measuring') { if (st.progress < lastProg) diag.restarts = (diag.restarts ?? 0) + 1; lastProg = st.progress; maxProg = Math.max(maxProg, st.progress); }
    else lastProg = 0;
    if (st.phase === 'waiting') {
      const vv = (k) => res.visibility[k];
      if (st.reason === 'notVisible') for (const [n, k] of [['nose', 0], ['heelL', 29], ['heelR', 30], ['kneeL', 25], ['kneeR', 26], ['ankleL', 27], ['ankleR', 28]]) if (vv(k) < 0.6) diag['低:' + n] = (diag['低:' + n] ?? 0) + 1;
      if (st.reason === 'notStraight') { const w = res.world; const hipA = Math.round(Math.max(angle(w[11], w[23], w[25]) ?? 0, angle(w[12], w[24], w[26]) ?? 0)); const kA = Math.round(Math.max(angle(w[23], w[25], w[27]) ?? 0, angle(w[24], w[26], w[28]) ?? 0)); straightSamples.push([hipA, kA]); }
    }
    if (st.phase === 'done') {
      last = st.result;
      results.push({ t: +t.toFixed(1), pxPerHeight: Math.round(st.result.pxPerHeight), torsoPx: Math.round(st.result.torsoPx), cv: +st.result.cv.toFixed(4), n: st.result.samples });
      cal.reset();
    }
    // 蹲下時軀幹像素長度相對校正值的比例
    if (last) {
      const w = res.world, P = (k) => ({ x: res.image[k].x * W, y: res.image[k].y * H });
      const knee = angle(w[23], w[25], w[27]);
      if (knee !== undefined && knee < 140) {
        const ms = { x: (P(11).x + P(12).x) / 2, y: (P(11).y + P(12).y) / 2 }, mh = { x: (P(23).x + P(24).x) / 2, y: (P(23).y + P(24).y) / 2 };
        torsoRatios.push(Math.hypot(ms.x - mh.x, ms.y - mh.y) / last.torsoPx);
      }
    }
  }
  const s = [...torsoRatios].sort((a, b) => a - b);
  const q = (p) => (s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(3) : null);
  const px = results.map((r) => r.pxPerHeight);
  const mean = px.reduce((a, b) => a + b, 0) / Math.max(1, px.length);
  return {
    src, size: `${W}×${H}`, calibrations: results, diag, maxProgress: +maxProg.toFixed(2),
    notStraightSample: straightSamples.filter((_, i) => i % Math.max(1, Math.floor(straightSamples.length / 12)) === 0),
    spread: px.length > 1 ? +((Math.max(...px) - Math.min(...px)) / mean).toFixed(4) : null,
    torsoRatioWhileSquatting: { p05: q(0.05), p50: q(0.5), p95: q(0.95), n: s.length },
  };
}

/**
 * trial 動作的可行性驗證：先用影片開頭站著的那段做身高校正（holdMs 可縮短），
 * 再整段跑 trial 引擎，回傳每次評量的事件時間、features，以及腳的高度軌跡（看離地判斷對不對）。
 */
export async function trialRun(src, { actionId = 'vb_spike_jump', fps = 30, maxSec = 120, calibHoldMs = 400, hand = 'right', autoScale = false, startSec = 0, dumpMetrics = [], play = 0, guard = false } = {}) {
  // play > 0：用慢速播放 + requestVideoFrameCallback 逐幀處理（關鍵影格稀的 mp4 用 seek 一幀要好幾秒）
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const { Calibrator } = await import('/src/pose/calibration.ts');
  const { MetricComputer, missingPoints } = await import('/src/rules/metrics.ts');
  const { createEngine } = await import('/src/rules/createEngine.ts');
  const { listActions } = await import('/src/rules/registry.ts');
  const action = listActions().find((a) => a.id === actionId);
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load('lite');
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  attach(v);
  await new Promise((r, j) => { v.addEventListener('loadeddata', r, { once: true }); setTimeout(() => j(new Error('載入逾時')), 15000); });
  const W = v.videoWidth, H = v.videoHeight, end = Math.min(v.duration, maxSec);
  const hold = CONFIG.calibration.holdMs; CONFIG.calibration.holdMs = calibHoldMs;
  const cal = new Calibrator();
  const mc = new MetricComputer(action.metrics);
  const eng = createEngine(action, { tolerance: 'normal' });
  let scale = null; const trials = []; const feet = []; const calibLog = []; const dump = [];
  // autoScale：網路影片的人一開始就在跑、鏡頭還會跟拍，沒有「站直三秒」可用。
  // 改成每幀用最近 1.5 秒內「膝蓋伸直的幀」的鼻到腳跟像素距離中位數 ÷ 比例估計（只供開發驗證）。
  const lens = [];
  const { angle } = await import('/src/kinematics/index.ts');
  const { CameraMotion, boxOf } = await import('/src/capture/cameraMotion.ts');
  const cam = new CameraMotion(); let movingFrames = 0;
  const step = (t) => {
    window.__countProgress = `${t.toFixed(1)} / ${end.toFixed(1)} 秒`;
    const ms = t * 1000 + 1;
    const res = tr.detect(v, ms);
    if (!res || res === 'same') return;
    if (autoScale) {
      const im = res.raw.image, wd = res.raw.world;
      for (const [hp, kn, an, he] of [[23, 25, 27, 29], [24, 26, 28, 30]]) {
        if (im[0].visibility < 0.5 || im[he].visibility < 0.5 || im[kn].visibility < 0.5) continue;
        const k = angle(wd[hp], wd[kn], wd[an]);
        if (k === undefined || k < 155) continue;
        lens.push({ t: ms, v: Math.hypot((im[0].x - im[he].x) * W, (im[0].y - im[he].y) * H) });
      }
      while (lens.length && ms - lens[0].t > 1500) lens.shift();
      if (lens.length) {
        const sv = lens.map((x) => x.v).sort((a, b) => a - b);
        scale = { pxPerHeight: sv[sv.length >> 1] / CONFIG.calibration.noseToHeelRatio, videoW: W, videoH: H, auto: true };
      }
      if (!scale) return;
    } else if (!scale && action.needs?.calibration) {
      const st = cal.push(ms, res, W, H);
      if (calibLog.length < 40) calibLog.push([+t.toFixed(2), st.phase === 'waiting' ? st.reason : st.phase, st.phase === 'measuring' ? +st.progress.toFixed(2) : null]);
      if (st.phase === 'done') scale = { pxPerHeight: st.result.pxPerHeight, videoW: W, videoH: H, at: +t.toFixed(2), cv: +st.result.cv.toFixed(3) };
      return;
    }
    const frame = { world: res.raw.world, image: res.raw.image, visibility: res.visibility, hand, scale };
    if (guard) { frame.cameraMoving = cam.update(v, ms, res.people.map((p) => boxOf(p.image)).filter(Boolean)); if (frame.cameraMoving) movingFrames++; }
    const s = mc.compute(frame, CONFIG.pose.minVisibility, ms);
    const r = eng.update(ms, s.values, missingPoints(action.landmarksRequired, frame, CONFIG.pose.minVisibility), s.conf);
    if (dumpMetrics.length) dump.push([+t.toFixed(3), ...dumpMetrics.map((k) => s.values[k] === undefined ? null : +s.values[k].toFixed(3))]);
    feet.push([+t.toFixed(3), s.values.foot_l === undefined ? null : +s.values.foot_l.toFixed(3), s.values.foot_r === undefined ? null : +s.values.foot_r.toFixed(3), s.values.trunk === undefined ? null : Math.round(s.values.trunk)]);
    for (const e of r.events) if (e.type === 'rep') {
      const trc = eng.lastTrace;
      trials.push({ n: e.count, score: e.score.score, failed: e.failed, skipped: e.skipped, cls: e.class, classConf: e.classConf, measured: e.measured,
        takeoff: +(trc.start / 1000).toFixed(3), landing: +(trc.end / 1000).toFixed(3),
        events: Object.fromEntries(Object.entries(trc.events).map(([k, x]) => [k, x === undefined ? null : +(x / 1000).toFixed(3)])),
        features: Object.fromEntries(Object.entries(e.features).map(([k, x]) => [k, x === undefined ? null : +x.toFixed(3)])) });
    }
  };
  if (play > 0) {
    if (startSec) await seek(v, startSec);
    v.playbackRate = play;
    await v.play();
    let lastT = startSec, lastWall = performance.now(), nudges = 0;
    await new Promise((done) => {
      const finish = () => { clearInterval(dog); v.pause(); done(); };
      const onFrame = (_now, meta) => {
        if (meta.mediaTime >= end || v.ended) { finish(); return; }
        lastT = meta.mediaTime; lastWall = performance.now();
        // 播放中跑模型會讓無頭 Chrome 的播放卡住：每幀先暫停、算完再繼續（往前連續解碼，不用 seek）
        v.pause();
        step(meta.mediaTime);
        v.requestVideoFrameCallback(onFrame);
        void v.play().catch(() => {});
      };
      // 無頭 Chrome 播放偶爾卡住不再送幀：2 秒沒新幀就往後跳一點、重新播放
      const dog = setInterval(() => {
        if (performance.now() - lastWall < 2000) return;
        if (++nudges > 50) { finish(); return; }
        lastWall = performance.now();
        v.pause(); v.currentTime = Math.min(end, lastT + 0.02); void v.play().catch(() => {});
      }, 500);
      v.requestVideoFrameCallback(onFrame);
      v.addEventListener('ended', finish, { once: true });
    });
    window.__nudges = nudges;
  } else {
    for (let i = Math.floor(startSec * fps); i < Math.ceil(end * fps); i++) {
      await seek(v, i / fps);
      step(i / fps);
    }
  }
  CONFIG.calibration.holdMs = hold;
  v.remove();
  return { src, actionId, size: `${W}×${H}`, scale, calibLog, trials, feet: dumpMetrics.length ? undefined : feet, dump, movingFrames };
}

/** 原始軌跡：每幀左右腳踝、腳跟、腳尖、髖部的高度（身高單位）與 visibility，給離線分析偵測器用 */
export async function footTrace(src, { fps = 30, maxSec = 60, calibHoldMs = 300, raw = false } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const { Calibrator } = await import('/src/pose/calibration.ts');
  const { angle } = await import('/src/kinematics/index.ts');
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load('lite');
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  attach(v);
  await new Promise((r, j) => { v.addEventListener('loadeddata', r, { once: true }); setTimeout(() => j(new Error('載入逾時')), 15000); });
  const W = v.videoWidth, H = v.videoHeight, end = Math.min(v.duration, maxSec);
  const hold = CONFIG.calibration.holdMs; CONFIG.calibration.holdMs = calibHoldMs;
  const cal = new Calibrator(); let px = null; const rows = [];
  const K = { la: 27, ra: 28, lh: 29, rh: 30, lt: 31, rt: 32, hip: 23, hip2: 24, sh: 11, sh2: 12 };
  for (let i = 0; i < Math.ceil(end * fps); i++) {
    const t = i / fps;
    await seek(v, t);
    window.__countProgress = `${t.toFixed(1)} / ${end.toFixed(1)} 秒`;
    const res = tr.detect(v, i * (1000 / fps) + 1);
    if (!res || res === 'same') continue;
    if (!px) { const st = cal.push(i * (1000 / fps), res, W, H); if (st.phase === 'done') px = st.result.pxPerHeight; continue; }
    const src2 = raw ? res.raw : res;
    const e = (k) => +(-src2.image[k].y * H / px).toFixed(4), vis = (k) => +res.visibility[k].toFixed(2);
    const w = src2.world;
    const trunk = Math.round(Math.acos(Math.min(1, Math.max(-1, -((w[11].y + w[12].y) / 2 - (w[23].y + w[24].y) / 2) / Math.hypot((w[11].x + w[12].x) / 2 - (w[23].x + w[24].x) / 2, (w[11].y + w[12].y) / 2 - (w[23].y + w[24].y) / 2, (w[11].z + w[12].z) / 2 - (w[23].z + w[24].z) / 2)))) * 180 / Math.PI);
    rows.push({ t: +t.toFixed(3), la: e(27), ra: e(28), lh: e(29), rh: e(30), lt: e(31), rt: e(32), hip: +((e(23) + e(24)) / 2).toFixed(4),
      v: [vis(27), vis(28), vis(29), vis(30), vis(31), vis(32)], trunk, knee: Math.round(Math.min(angle(w[23], w[25], w[27]) ?? 180, angle(w[24], w[26], w[28]) ?? 180)) });
  }
  CONFIG.calibration.holdMs = hold; v.remove();
  return { src, pxPerHeight: px, rows };
}

/** 兩人追蹤的可行性：每段時間內偵測到 2 人的比例、身分切換次數（角色對調）、接棒者鼻子 visibility 的變化 */
export async function peopleRun(src, { segments = [[0, 10]], fps = 15 } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { PeopleTracker } = await import('/src/pose/people.ts');
  const { CONFIG } = await import('/src/config.ts');
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load('lite', 2);
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  attach(v);
  await new Promise((r, j) => { v.addEventListener('loadeddata', r, { once: true }); setTimeout(() => j(new Error('載入逾時')), 15000); });
  const out = [];
  for (const [a, b] of segments) {
    const pt = new PeopleTracker(['near', 'far'], 'nearFirst');
    let frames = 0, two = 0, roleFlips = 0, prev = null; const noseFar = [];
    for (let t = a; t < b; t += 1 / fps) {
      await seek(v, t);
      const res = tr.detect(v, t * 1000 + 1);
      if (!res || res === 'same') { frames++; continue; }
      frames++;
      if (res.people.length >= 2) two++;
      pt.update(res.people, t * 1000);
      const roles = pt.byRole(t * 1000);
      const ids = pt.active.map((x) => x.id).join(',');
      if (prev !== null && roles.near && roles.far) {
        // 角色對調：近的人突然變成遠的人（畫面大小反轉）
        const sz = (p) => Math.abs(p.image[11].y - p.image[23].y);
        if (sz(roles.near) < sz(roles.far) * 0.8) roleFlips++;
      }
      prev = ids;
      if (roles.far) noseFar.push([+t.toFixed(1), +roles.far.visibility[0].toFixed(2)]);
    }
    out.push({ seg: [a, b], frames, twoPeopleRate: +(two / Math.max(1, frames)).toFixed(2), roleFlips, noseFar: noseFar.filter((_, i) => i % 3 === 0) });
  }
  v.remove();
  return out;
}

/** 球體偵測對效能的影響：姿態單獨、姿態 + 每幀球、姿態 + 每 3 幀球的平均耗時，以及抓到球的比例 */
export async function ballBench(src, { from = 0, to = 10, fps = 15 } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { BallDetector } = await import('/src/objects/detector.ts');
  const { CONFIG } = await import('/src/config.ts');
  const tr = new PoseTracker(CONFIG.smoothing); await tr.load('lite');
  const bd = new BallDetector(); await bd.load();
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  attach(v);
  await new Promise((r, j) => { v.addEventListener('loadeddata', r, { once: true }); setTimeout(() => j(new Error('載入逾時')), 15000); });
  const poseMs = [], ballMs = []; let found = 0, n = 0; const balls = [];
  let i = 0;
  for (let t = from; t < to; t += 1 / fps, i++) {
    await seek(v, t);
    const t0 = performance.now(); tr.detect(v, t * 1000 + 1); poseMs.push(performance.now() - t0);
    const b = bd.detect(v, t * 1000 + 1, true); n++;
    if (i > 3) ballMs.push(bd.lastMs);
    if (b && b !== 'skip') { found++; if (balls.length < 40) balls.push([+t.toFixed(2), +b.x.toFixed(2), +b.y.toFixed(2), +b.score.toFixed(2)]); }
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length / 2)].toFixed(1); };
  v.remove();
  const p = med(poseMs.slice(4)), bm = med(ballMs);
  return { src, delegate: bd.delegate, poseMs: p, ballMs: bm, estFps: { poseOnly: Math.round(1000 / p), ballEveryFrame: Math.round(1000 / (p + bm)), ballEvery3: Math.round(1000 / (p + bm / 3)) }, ballFoundRate: +(found / n).toFixed(2), balls };
}

/** 球體偵測模型本身：比較 GPU / CPU 速度、看偵測到哪些類別（不限 sports ball） */
export async function detProbe(src, times, { delegate = 'CPU', threshold = 0.1, model = 'efficientdet_lite0.tflite' } = {}) {
  const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  const det = await ObjectDetector.createFromOptions(fileset, { baseOptions: { modelAssetPath: '/models/' + model, delegate }, runningMode: 'IMAGE', scoreThreshold: threshold, maxResults: 8 });
  const v = document.createElement('video'); v.src = src; v.muted = true; v.preload = 'auto'; attach(v);
  await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
  const out = []; const ms = [];
  for (const t of times) {
    await seek(v, t);
    const t0 = performance.now(); const r = det.detect(v); ms.push(performance.now() - t0);
    out.push([t, r.detections.map((d) => `${d.categories[0].categoryName}:${d.categories[0].score.toFixed(2)}`).join(' ')]);
  }
  det.close(); v.remove();
  const s = [...ms].sort((a, b) => a - b);
  return { delegate, model, medianMs: +s[Math.floor(s.length / 2)].toFixed(1), out };
}

/**
 * 鏡頭移動偵測的實測：逐幀（慢速播放、每幀暫停）跑姿態取得人的方框，再跑 CameraMotion。
 * 回傳每 0.5 秒一格的「判定在動」比例，與整段的比例。
 */
export async function motionBench(src, { maxSec = 30, rate = 0.3 } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const { CameraMotion, boxOf } = await import('/src/capture/cameraMotion.ts');
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load('lite', 2);
  const cam = new CameraMotion();
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto'; v.playsInline = true;
  attach(v);
  await new Promise((r, j) => { v.addEventListener('loadeddata', r, { once: true }); setTimeout(() => j(new Error('載入逾時')), 15000); });
  const end = Math.min(v.duration, maxSec);
  const rows = [];
  v.playbackRate = rate;
  void v.play().catch(() => {}); // play() 的 promise 在無頭 Chrome 偶爾永遠不回來：不等它，靠下面的看門狗
  const t0 = performance.now();
  let lastT = 0, lastWall = performance.now(), nudges = 0;
  await new Promise((done) => {
    const finish = () => { clearInterval(dog); v.pause(); done(); };
    // 播放卡住（2 秒沒新幀）就往後跳一點再播
    const dog = setInterval(() => {
      if (performance.now() - t0 > 240000) { finish(); return; } // 單段最多 4 分鐘
      if (performance.now() - lastWall < 2000) return;
      if (++nudges > 60) { finish(); return; }
      lastWall = performance.now();
      v.pause(); v.currentTime = Math.min(end, lastT + 0.04); void v.play().catch(() => {});
    }, 500);
    const onFrame = (_n, meta) => {
      const t = meta.mediaTime;
      if (t >= end || v.ended) { finish(); return; }
      lastT = t; lastWall = performance.now();
      v.pause();
      window.__countProgress = `${t.toFixed(1)} / ${end.toFixed(1)} 秒`;
      const res = tr.detect(v, t * 1000 + 1);
      const boxes = res && res !== 'same' ? res.people.map((p) => boxOf(p.image)).filter(Boolean) : [];
      const m = cam.update(v, t * 1000, boxes);
      rows.push([+t.toFixed(2), m ? 1 : 0, cam.last.dx, cam.last.dy, +cam.last.sad0.toFixed(1), +cam.last.sadBest.toFixed(1)]);
      v.requestVideoFrameCallback(onFrame);
      void v.play().catch(() => {});
    };
    v.requestVideoFrameCallback(onFrame);
    v.addEventListener('ended', finish, { once: true });
  });
  v.remove();
  const bins = [];
  for (const r of rows) { const k = Math.floor(r[0] * 2); (bins[k] ??= []).push(r[1]); }
  return {
    src, frames: rows.length, nudges, movingRatio: +(rows.filter((r) => r[1]).length / Math.max(1, rows.length)).toFixed(3),
    timeline: bins.map((b, k) => `${(k / 2).toFixed(1)}:${b ? Math.round((100 * b.reduce((x, y) => x + y, 0)) / b.length) : '-'}`).join(' '),
    rows,
  };
}

/** 開發用的 IndexedDB 小工具（姿勢快取太大，localStorage 放不下） */
function idb(op, key, val) {
  return new Promise((res, rej) => {
    const r = indexedDB.open('pe-bench', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('poses');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const st = r.result.transaction('poses', op === 'get' ? 'readonly' : 'readwrite').objectStore('poses');
      const q = op === 'get' ? st.get(key) : st.put(val, key);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    };
  });
}

/**
 * 逐幀（seek）跑一次姿勢偵測並存起來：同一段影片要用多個動作定義比較時，結果可重現、不用重跑模型。
 * 回傳幀數；資料放在 window.__poseCache[src]。
 */
export async function cachePoses(src, { fps = 30, maxSec = 30, from = 0 } = {}) {
  // 存在 localStorage（無頭 Chrome 用固定的暫存設定檔，下次開頁還在），同一段影片不用重跑模型
  const key = `pose:${src}:${fps}:${maxSec}:${from}`;
  const saved = await idb('get', key);
  if (saved?.length) { (window.__poseCache ??= {})[src] = saved; return saved.length; }
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load('lite');
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  attach(v);
  await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
  const end = Math.min(v.duration, maxSec), frames = [];
  for (let i = Math.floor(from * fps); i < Math.ceil(end * fps); i++) {
    const t = i / fps;
    window.__countProgress = `${t.toFixed(1)} / ${end.toFixed(1)} 秒`;
    await seek(v, t);
    const res = tr.detect(v, t * 1000 + 1);
    if (!res || res === 'same') continue;
    frames.push({ t, world: res.raw.world, image: res.raw.image, visibility: res.visibility });
  }
  v.remove();
  (window.__poseCache ??= {})[src] = frames;
  if (frames.length) await idb('put', key, frames).catch(() => {});
  return frames.length;
}

/** 用 cachePoses 存好的姿勢跑 trial 動作（不需要身高校正的動作才適用） */
export async function evalCached(src, actionId, { hand = 'right', tolerance = 'normal', dumpMetrics = [] } = {}) {
  const { CONFIG } = await import('/src/config.ts');
  const { MetricComputer, missingPoints } = await import('/src/rules/metrics.ts');
  const { createEngine } = await import('/src/rules/createEngine.ts');
  const { listActions } = await import('/src/rules/registry.ts');
  const action = listActions().find((a) => a.id === actionId);
  const mc = new MetricComputer(action.metrics);
  const eng = createEngine(action, { tolerance, hand });
  const trials = [], dump = [];
  for (const f of window.__poseCache[src]) {
    const ms = f.t * 1000 + 1;
    const frame = { world: f.world, image: f.image, visibility: f.visibility, hand, scale: null };
    const s = mc.compute(frame, CONFIG.pose.minVisibility, ms);
    const r = eng.update(ms, s.values, missingPoints(action.landmarksRequired, frame, CONFIG.pose.minVisibility), s.conf);
    if (dumpMetrics.length) dump.push([+f.t.toFixed(3), ...dumpMetrics.map((k) => s.values[k] === undefined ? null : +s.values[k].toFixed(3))]);
    for (const e of r.events) if (e.type === 'rep') {
      const trc = eng.lastTrace;
      trials.push({ score: e.score.score, failed: e.failed, skipped: e.skipped,
        events: Object.fromEntries(Object.entries(trc.events).map(([k, x]) => [k, x === undefined ? null : +(x / 1000).toFixed(3)])),
        features: Object.fromEntries(Object.entries(e.features).map(([k, x]) => [k, x === undefined ? null : +x.toFixed(3)])) });
    }
  }
  return { trials, dump };
}
