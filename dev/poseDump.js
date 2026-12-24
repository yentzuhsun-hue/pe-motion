// 開發用：把一支影片逐幀跑姿態模型，存下關鍵點（不含任何影像），之後改規則時可以離線重跑、結果可比對。
// 用法見 scripts/dump-poses.mjs。只在 npm run dev 時可用，不會進到 dist/。
// numPoses = 2（接力）：每幀存 [毫秒, [每個人的關鍵點…]]，和一個人時的格式不同。
// crop = [x, y, 寬, 高]（0–1）：只把畫面的這一塊交給模型（影片拍得太遠、旁邊有別人時用；等於把鏡頭靠近，不改動作）。存下來的座標是裁切後的。
// stepFps > 0：不播放，每秒停 stepFps 格、一格一格算（不用顯示卡時很慢，播放會漏格）。
export async function dump(src, { model = 'lite', maxSec = 45, rate = 0.5, startSec = 0, numPoses = 1, delegate = 'GPU', stepFps = 0, crop = null } = {}) {
  const { PoseTracker } = await import('/src/pose/landmarker.ts');
  const { CONFIG } = await import('/src/config.ts');
  const tr = new PoseTracker(CONFIG.smoothing);
  await tr.load(model, numPoses, delegate);
  tr.maxFps = 0;
  const v = document.createElement('video');
  v.src = src; v.muted = true; v.preload = 'auto';
  Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '320px', opacity: '0.01' });
  document.body.appendChild(v);
  await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('無法解碼 ' + src)); setTimeout(() => j(new Error('載入逾時 ' + src)), 30000); });
  if (startSec) { v.currentTime = startSec; await new Promise((r) => { v.onseeked = r; }); }
  v.playbackRate = rate;
  const frames = [];
  const end = Math.min(v.duration, startSec + maxSec);
  const I = (x, k) => Math.round(x * k);
  // 裁切後放大到短邊至少 480，和手機拍全身時的大小接近
  const cut = crop && document.createElement('canvas');
  if (cut) { const k = Math.max(1, 480 / Math.min(crop[2] * v.videoWidth, crop[3] * v.videoHeight)); cut.width = Math.round(crop[2] * v.videoWidth * k); cut.height = Math.round(crop[3] * v.videoHeight * k); }
  const ctx = cut && cut.getContext('2d');
  if (cut) Object.assign(cut, { readyState: 4, videoWidth: cut.width, videoHeight: cut.height }); // 偵測程式認的是影片的這幾個欄位
  const add = (t) => {
    if (cut) ctx.drawImage(v, crop[0] * v.videoWidth, crop[1] * v.videoHeight, crop[2] * v.videoWidth, crop[3] * v.videoHeight, 0, 0, cut.width, cut.height), cut.currentTime = t;
    // 時間戳用影片時間：和即時執行時「牆上時間」的意義相同，且不受播放速度影響
    const res = tr.detect(cut ?? v, t * 1000 + 1);
    if (numPoses > 1) { if (res !== 'same') frames.push([I(t, 1000), (res?.people ?? []).map((p) => [...p.world.flatMap((q) => [I(q.x, 1000), I(q.y, 1000), I(q.z, 1000)]), ...p.image.flatMap((q) => [I(q.x, 1e4), I(q.y, 1e4)]), ...p.visibility.map((x) => I(x, 100))])]); return; }
    if (res !== 'same') frames.push(res ? [I(t, 1000), ...res.raw.world.flatMap((p) => [I(p.x, 1000), I(p.y, 1000), I(p.z, 1000)]), ...res.raw.image.flatMap((p) => [I(p.x, 1e4), I(p.y, 1e4)]), ...res.visibility.map((x) => I(x, 100))] : [I(t, 1000)]);
  };
  if (stepFps) for (let t = startSec; t < end - 0.02; t += 1 / stepFps) {
    v.currentTime = t; await new Promise((r) => { v.onseeked = r; });
    add(t); window.__countProgress = `${src} ${t.toFixed(1)} / ${end.toFixed(1)}`;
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
  return { src, model, w: cut?.width ?? v.videoWidth, h: cut?.height ?? v.videoHeight, ...(crop ? { crop } : {}), frames };
}
