// 暫時：同一支影片，在小測試頁會動、在 App 的頁面不動（時間停在 0）。一次只換一個條件，找出差在哪。試完就刪掉
import { readFileSync } from 'node:fs';
import { webkit } from '@playwright/test';
const base = 'http://localhost:4173/', film = 'dev/videos/kb_goblet_squat.webm';
const run = async (name, { ctx = {}, open, blob = 'file', launch = {}, before }) => {
  const b = await webkit.launch(launch), c = await b.newContext(ctx), page = await c.newPage(), t0 = Date.now();
  try {
    if (before) await before(page, c);
    await open(page);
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
const html = readFileSync('dist/diag.html', 'utf8'), swap = (f) => async (p) => p.route((u) => u.pathname === '/diag.html', (r) => r.fulfill({ contentType: 'text/html', body: f(html) }));
const csp = /<meta http-equiv="Content-Security-Policy"[^>]*>/, noJs = (h) => h.replace(/<script[^>]*><\/script>/g, '').replace(/<link rel="modulepreload"[^>]*>/g, '');
await run('空白頁', { open: plain });
await run('同一台伺服器的純文字頁', { open: go('manifest.webmanifest') });
await run('診斷頁', { open: go('diag.html') });
await run('診斷頁、不擋 Service Worker', { open: go('diag.html') });
await run('診斷頁、記憶體裡的影片', { open: go('diag.html'), blob: 'memory' });
await run('診斷頁、略過安全政策', { open: go('diag.html'), ctx: { bypassCSP: true } });
await run('診斷頁、拿掉安全政策', { open: go('diag.html'), before: swap((h) => h.replace(csp, '')) });
await run('診斷頁、拿掉程式', { open: go('diag.html'), before: swap(noJs) });
await run('診斷頁、拿掉程式和安全政策', { open: go('diag.html'), before: swap((h) => noJs(h).replace(csp, '')) });
await run('只有安全政策', { open: go('diag.html'), before: swap((h) => `<!doctype html><head>${h.match(csp)?.[0] ?? '沒找到'}</head><body>`) });
await run('空白頁再一次', { open: plain });
await run('首頁', { open: go('') });
await run('首頁、記憶體裡的影片', { open: go(''), blob: 'memory' });
console.log('安全政策', html.match(csp)?.[0]);
