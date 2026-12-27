// 暫時：影片在畫面外、被蓋住、透明、沒放進網頁時，Linux 版 WebKit 會不會停在 0 秒。試完就刪掉
import { readFileSync } from 'node:fs';
import { webkit } from '@playwright/test';
const base = 'http://localhost:4173/', film = 'dev/videos/kb_goblet_squat.webm';
const run = async (name, { ctx = {}, open, blob = 'file', launch = {}, before, act, css = '', put = 'body' }) => {
  const b = await webkit.launch(launch), c = await b.newContext(ctx), page = await c.newPage(), t0 = Date.now();
  try {
    if (before) await before(page, c);
    await open(page);
    if (act) await page.evaluate(act);
    await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = '_f'; document.body.append(i); });
    await page.setInputFiles('#_f', film);
    const r = await page.evaluate(async ([blob, css, put]) => {
      const wait = (ms) => new Promise((k) => setTimeout(k, ms)), v = document.createElement('video'), f = document.getElementById('_f').files[0];
      v.muted = true; v.playsInline = true; v.style.cssText = css; if (put === 'body') document.body.append(v); else if (put) document.querySelector(put).append(v);
      v.src = URL.createObjectURL(blob === 'file' ? f : new Blob([await f.arrayBuffer()], { type: 'video/webm' }));
      let n = 0, last = null; const cb = (_t, m) => { n++; last = m.mediaTime; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback?.(cb);
      const said = await Promise.race([v.play().then(() => '好', (e) => e.name), wait(5000).then(() => '逾時')]); await wait(2500);
      const q = v.getVideoPlaybackQuality?.();
      return { said, 走到: +v.currentTime.toFixed(2), 新畫面: n, 畫面時間: last, 畫了: q?.totalVideoFrames, 看得到: document.visibilityState, 焦點: document.hasFocus(), 隔離: self.crossOriginIsolated };
    }, [blob, css, put]);
    console.log(`結果 ${r.走到 > 1 ? '會動' : '不動'} ${name}`, JSON.stringify(r), `${Date.now() - t0} 毫秒`);
  } catch (e) { console.log(`結果 出錯 ${name}`, String(e).slice(0, 160)); }
  await b.close();
};
const plain = (p) => p.setContent('<!doctype html><title>x</title><body>'), go = (path) => (p) => p.goto(base + path);
const CORNER = 'position:fixed;left:0;top:0;width:2px;height:2px;z-index:2147483647';
await run('空白頁：看得到', { open: plain });
await run('空白頁：透明', { open: plain, css: 'opacity:0' });
await run('空白頁：幾乎透明', { open: plain, css: 'opacity:0.01' });
await run('空白頁：visibility hidden', { open: plain, css: 'visibility:hidden' });
await run('空白頁：display none', { open: plain, css: 'display:none' });
await run('空白頁：沒放進網頁', { open: plain, put: '' });
await run('空白頁：在畫面下面', { open: plain, css: 'position:absolute;top:5000px' });
await run('空白頁：被別的東西蓋住', { open: plain, css: 'position:fixed;left:0;top:0;z-index:1', act: () => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:5'; document.body.append(d); } });
await run('空白頁：角落 2 點', { open: plain, css: CORNER });
await run('首頁：原樣', { open: go('') });
await run('首頁：角落 2 點', { open: go(''), css: CORNER });
await run('診斷頁：角落 2 點', { open: go('diag.html'), css: CORNER });
await run('診斷頁：角落 2 點、幾乎透明', { open: go('diag.html'), css: CORNER + ';opacity:0.01' });
// App 自己的影片搬到角落（一直看得到），數不數得到
const light = { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'pe-motion.device', value: JSON.stringify({ gpuFailures: 1, lastFailureAt: Date.now() }) }] }] };
for (const [n, fix] of [['kb_goblet_squat', true], ['squat_demo_side', true], ['kb_goblet_squat', false]]) {
  const b = await webkit.launch(), page = await (await b.newContext({ storageState: light, serviceWorkers: 'block' })).newPage();
  if (fix) await page.addInitScript((css) => { const f = () => { for (const v of document.querySelectorAll('video')) if (!v.dataset.pin) { v.dataset.pin = '1'; for (const q of css.split(';')) { const [k, x] = q.split(':'); v.style.setProperty(k, x, 'important'); } v.style.setProperty('opacity', '0.01', 'important'); v.style.setProperty('visibility', 'visible', 'important'); } }; new MutationObserver(f).observe(document, { childList: true, subtree: true }); document.addEventListener('DOMContentLoaded', f); }, CORNER);
  await page.goto(base); await page.click('#go-live'); await page.setInputFiles('#video-file', `dev/videos/${n}.webm`); const out = [];
  await page.waitForFunction(() => document.getElementById('btn-primary').getAttribute('aria-disabled') === 'false', null, { timeout: 45000 }).catch(() => out.push('等不到可以開始'));
  await page.click('#btn-primary', { timeout: 5000 }).catch((e) => out.push(String(e).slice(0, 80)));
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(2000); out.push(await page.evaluate(() => { const v = document.getElementById('video'), r = v.getBoundingClientRect(); return `${v.currentTime.toFixed(1)}秒 ${document.getElementById('reps').textContent}下 ${document.body.dataset.state} ${Math.round(r.width)}×${Math.round(r.height)}`; })); }
  console.log(`結果 上課 ${n} ${fix ? '搬到角落' : '原樣'}`, JSON.stringify(out)); await b.close();
}
