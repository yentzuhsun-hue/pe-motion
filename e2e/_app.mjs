// 暫時：App 的程式一開頭做的哪一件事，讓 Linux 版 WebKit 的影片停在 0 秒。一次只做一件。試完就刪掉
import { readFileSync } from 'node:fs';
import { webkit } from '@playwright/test';
const base = 'http://localhost:4173/', film = 'dev/videos/kb_goblet_squat.webm';
const run = async (name, { ctx = {}, open, blob = 'file', launch = {}, before, act }) => {
  const b = await webkit.launch(launch), c = await b.newContext(ctx), page = await c.newPage(), t0 = Date.now();
  try {
    if (before) await before(page, c);
    await open(page);
    if (act) await page.evaluate(act);
    await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = '_f'; document.body.append(i); });
    await page.setInputFiles('#_f', film);
    const r = await page.evaluate(async (blob) => {
      const wait = (ms) => new Promise((k) => setTimeout(k, ms)), v = document.createElement('video'), f = document.getElementById('_f').files[0];
      v.muted = true; v.playsInline = true; document.body.append(v);
      v.src = URL.createObjectURL(blob === 'file' ? f : new Blob([await f.arrayBuffer()], { type: 'video/webm' }));
      let n = 0, last = null; const cb = (_t, m) => { n++; last = m.mediaTime; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback?.(cb);
      const said = await Promise.race([v.play().then(() => '好', (e) => e.name), wait(5000).then(() => '逾時')]); await wait(2500);
      const q = v.getVideoPlaybackQuality?.();
      return { said, 走到: +v.currentTime.toFixed(2), 新畫面: n, 畫面時間: last, 畫了: q?.totalVideoFrames, 看得到: document.visibilityState, 焦點: document.hasFocus(), 隔離: self.crossOriginIsolated };
    }, blob);
    console.log(`結果 ${r.走到 > 1 ? '會動' : '不動'} ${name}`, JSON.stringify(r), `${Date.now() - t0} 毫秒`);
  } catch (e) { console.log(`結果 出錯 ${name}`, String(e).slice(0, 160)); }
  await b.close();
};
const plain = (p) => p.setContent('<!doctype html><title>x</title><body>'), go = (path) => (p) => p.goto(base + path);
const noLose = (p) => p.addInitScript(() => { const g = WebGL2RenderingContext.prototype.getExtension; WebGL2RenderingContext.prototype.getExtension = function (n) { return n === 'WEBGL_lose_context' ? null : g.call(this, n); }; });
await run('什麼都不做', { open: plain });
await run('開一個 WebGL2', { open: plain, act: () => { window.g = document.createElement('canvas').getContext('webgl2'); } });
await run('開一個 WebGL2 就關掉', { open: plain, act: () => { document.createElement('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); } });
await run('開一個 WebGL2，一秒後才關掉', { open: plain, act: async () => { const g = document.createElement('canvas').getContext('webgl2'); await new Promise((k) => setTimeout(k, 1000)); g.getExtension('WEBGL_lose_context').loseContext(); } });
await run('關掉後再開一個新的', { open: plain, act: () => { document.createElement('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); window.g = document.createElement('canvas').getContext('webgl2'); } });
await run('查語音', { open: plain, act: () => { speechSynthesis?.getVoices(); } });
await run('查鏡頭', { open: go('nothing-here'), act: () => navigator.mediaDevices.enumerateDevices().then((d) => d.length) });
await run('檢查 WebAssembly', { open: plain, act: () => { WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); } });
await run('首頁，不關 WebGL2', { open: go(''), before: noLose });
await run('診斷頁，不關 WebGL2', { open: go('diag.html'), before: noLose });
await run('首頁，照原來', { open: go('') });
// 不關 WebGL2 時，上課畫面數不數得到
const light = { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'pe-motion.device', value: JSON.stringify({ gpuFailures: 1, lastFailureAt: Date.now() }) }] }] };
for (const n of ['kb_goblet_squat', 'squat_demo_side']) {
  const b = await webkit.launch(), page = await (await b.newContext({ storageState: light, serviceWorkers: 'block' })).newPage(); await noLose(page);
  await page.goto(base); await page.click('#go-live'); await page.setInputFiles('#video-file', `dev/videos/${n}.webm`); const out = [];
  await page.waitForFunction(() => document.getElementById('btn-primary').getAttribute('aria-disabled') === 'false', null, { timeout: 60000 }).catch(() => out.push('等不到可以開始'));
  await page.click('#btn-primary', { timeout: 5000 }).catch((e) => out.push(String(e).slice(0, 80)));
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(2000); out.push(await page.evaluate(() => `${document.getElementById('video').currentTime.toFixed(1)}秒 ${document.getElementById('reps').textContent}下 ${document.body.dataset.state}`)); }
  console.log(`結果 上課 ${n}`, JSON.stringify(out)); await b.close();
}
