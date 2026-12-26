// 開發用：把一支影片逐幀跑姿態模型，存下關鍵點（不含任何影像），之後改規則時可以離線重跑、結果可比對。
// 用法見 scripts/dump-poses.mjs。只在 npm run dev 時可用，不會進到 dist/。
// numPoses = 2（接力）：每幀存 [毫秒, [每個人的關鍵點…]]，和一個人時的格式不同。
// crop = [x, y, 寬, 高, 補黑邊後的寬／高（可省略）]（0–1）：只把畫面的這一塊交給模型（影片拍得太遠、旁邊有別人時用；等於把鏡頭靠近，不改動作）。存下來的座標是裁切後的。
// ball：同時找球（用網站本身的 BallDetector，最快每 0.1 秒一次），每次存 [毫秒, 每一顆候選的 x, y, 寬, 高, 分數…]（座標×10000、分數×100，分數高的在前；沒看到球只有毫秒；分數是負的 = 那一塊沒有動過）。
// bodyH > 0：身高佔畫面高的比例；球在頭上方飛的動作（舉球）要給，才會另外看「哪裡在動」。
// stepFps > 0：不播放，每秒停 stepFps 格、一格一格算（不用顯示卡時很慢，播放會漏格）。
// seq：mp4 改成依序解碼（見 seqFrames.js），關鍵格隔很遠的影片快很多；要和 stepFps 一起給。
export async function dump(src, { model = 'lite', maxSec = 45, rate = 0.5, startSec = 0, numPoses = 1, delegate = 'GPU', stepFps = 0, crop = null, ball = false, bodyH = 0, seq = false } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load(model, numPoses, delegate);
  tr.maxFps = 0;
  const findBall = ball ? await ballFinder(bodyH) : null, balls = [];
  if (seq) {
    const { openMp4, seqFrames } = await import('/dev/seqFrames.js'), m = await openMp4(src);
    crop ??= [0, 0, 1, 1];
    const run = dumper({ tr, crop, W: m.w, H: m.h, findBall, balls, numPoses }), to = Math.min(m.dur, startSec + maxSec);
    await seqFrames(m, { fps: stepFps, from: startSec, to: to - 0.02 }, async (t, f) => { await run.add(f, t); window.__countProgress = `${src} ${t.toFixed(1)} / ${to.toFixed(1)}`; });
    return { src, model, w: run.w, h: run.h, crop, frames: run.frames, ...(findBall ? { balls } : {}) };
  }
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '320px', opacity: '0.01' });
  document.body.appendChild(v);
  await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('無法解碼 ' + src)); setTimeout(() => j(new Error('載入逾時 ' + src)), 30000); });
  if (startSec) { v.currentTime = startSec; await new Promise((r) => { v.onseeked = r; }); }
  v.playbackRate = rate;
  const end = Math.min(v.duration, startSec + maxSec), run = dumper({ tr, crop, W: v.videoWidth, H: v.videoHeight, findBall, balls, numPoses }), add = (t) => run.add(v, t);
  if (stepFps) for (let t = startSec; t < end - 0.02; t += 1 / stepFps) {
    v.currentTime = t; await new Promise((r) => { v.onseeked = r; });
    await add(t); window.__countProgress = `${src} ${t.toFixed(1)} / ${end.toFixed(1)}`;
  } else await new Promise((resolve) => {
    let last = -1;
    const step = (_now, meta) => {
      const t = meta.mediaTime;
      if (t > last) {
        last = t;
        add(t);
      }
      window.__countProgress = `${src} ${t.toFixed(1)} / ${end.toFixed(1)}`;
      if (t >= end - 0.05 || v.ended) resolve(); else v.requestVideoFrameCallback(step);
    };
    v.onended = () => resolve();
    v.requestVideoFrameCallback(step);
    v.play();
  });
  v.pause(); v.remove();
  return { src, model, w: run.w, h: run.h, ...(crop ? { crop } : {}), frames: run.frames, ...(findBall ? { balls } : {}) };
}

/** 把一張畫面（<video> 或 VideoFrame）裁切後交給模型，存成一列數字 */
function dumper({ tr, crop, W, H, findBall, balls, numPoses }) {
  const frames = [], I = (x, k) => Math.round(x * k);
  // 裁切後放大到短邊至少 480，和手機拍全身時的大小接近
  const cut = crop && document.createElement('canvas');
  // crop 的第 5 個數 = 補黑邊後的寬／高（例：0.75 是手機直拍）：裁得很窄時，找球的模型會把畫面壓扁、認不出球
  let box = null;
  if (cut) {
    const k = Math.max(1, 480 / Math.min(crop[2] * W, crop[3] * H)), w = Math.round(crop[2] * W * k), h = Math.round(crop[3] * H * k);
    cut.width = Math.max(w, Math.round(h * (crop[4] ?? 0))); cut.height = h; box = [Math.round((cut.width - w) / 2), 0, w, h];
  }
  const ctx = cut && cut.getContext('2d');
  if (cut) Object.assign(cut, { readyState: 4, videoWidth: cut.width, videoHeight: cut.height }); // 偵測程式認的是影片的這幾個欄位
  const add = async (v, t) => {
    if (cut) ctx.drawImage(v, crop[0] * W, crop[1] * H, crop[2] * W, crop[3] * H, ...box), cut.currentTime = t;
    // 時間戳用影片時間：和即時執行時「牆上時間」的意義相同，且不受播放速度影響
    const res = tr.detect(cut ?? v, t * 1000 + 1);
    const seen = findBall && await findBall(cut ?? v, t * 1000 + 1, res === 'same' ? null : res);
    if (seen) balls.push([I(t, 1000), ...seen.flatMap((b) => [I(b.x, 1e4), I(b.y, 1e4), I(b.w, 1e4), I(b.h, 1e4), (b.still ? -1 : 1) * I(b.score, 100)])]);
    if (numPoses > 1) { if (res !== 'same') frames.push([I(t, 1000), (res?.people ?? []).map((p) => [...p.world.flatMap((q) => [I(q.x, 1000), I(q.y, 1000), I(q.z, 1000)]), ...p.image.flatMap((q) => [I(q.x, 1e4), I(q.y, 1e4)]), ...p.visibility.map((x) => I(x, 100))])]); return; }
    if (res !== 'same') frames.push(res ? [I(t, 1000), ...res.raw.world.flatMap((p) => [I(p.x, 1000), I(p.y, 1000), I(p.z, 1000)]), ...res.raw.image.flatMap((p) => [I(p.x, 1e4), I(p.y, 1e4)]), ...res.visibility.map((x) => I(x, 100))] : [I(t, 1000)]);
  };
  return { add, frames, w: cut?.width ?? W, h: cut?.height ?? H };
}

/** 找球：用網站本身的 BallDetector（同一個背景執行緒、同樣的裁切和間隔），一張算完才看下一張。回傳 null = 還沒到下一次看球的時間 */
async function ballFinder(bodyH) {
  const { BallDetector } = await import('/src/objects/detector.ts');
  let done = null;
  const d = new BallDetector((boxes) => done?.(boxes));
  await d.load();
  return (src, ms, res) => new Promise((r) => {
    done = r;
    setTimeout(() => r(null), 20000);
    d.offer(src, ms, res ? { image: res.raw.image, h: bodyH } : undefined, bodyH > 0);
    if (!d.pending) r(null);
  });
}
