// 暫時：在 GitHub 的電腦上看 App 裡的影片為什麼不往前走。試完就刪掉
import { webkit } from '@playwright/test';
const base = 'http://localhost:4173/', film = (n) => `dev/videos/${n}.webm`;
const light = { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'pe-motion.device', value: JSON.stringify({ gpuFailures: 1, lastFailureAt: Date.now() }) }] }] };
const line = (n, x) => console.log(`結果 ${n}`, JSON.stringify(x));
const S = (sel) => `(() => { const v = document.querySelector('${sel}'); return { t: +v.currentTime.toFixed(2), 停: v.paused, 完: v.ended, 備: v.readyState, 網: v.networkState, 長: +(v.duration || 0).toFixed(1), 緩: v.buffered.length ? +v.buffered.end(v.buffered.length - 1).toFixed(1) : null, 錯: v.error && v.error.message, 找: v.seeking }; })()`;
async function open(path = '') {
  const b = await webkit.launch(), ctx = await b.newContext({ storageState: light, serviceWorkers: 'block' }), page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('頁面錯誤', String(e).slice(0, 200)));
  await page.goto(base + path); return [b, page];
}
// 1. 同一頁（有網站自己的安全政策），不跑模型：哪一種設定會停
for (const n of ['kb_goblet_squat', 'cdc_half_squat']) for (const [name, o] of Object.entries({ 單純: {}, 重複播: { loop: true }, 藏起來: { hide: true }, 每格讀出來: { draw: true }, 重複播又讀: { loop: true, draw: true }, 忙: { busy: true }, 不放進網頁: { off: true } })) {
  const [b, page] = await open('diag.html');
  await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = '_f'; document.body.append(i); });
  await page.setInputFiles('#_f', film(n));
  line(`單獨 ${n} ${name}`, await page.evaluate(async (o) => {
    const v = document.createElement('video'), out = []; v.muted = true; v.playsInline = true; if (o.loop) v.loop = true; if (!o.off) document.body.append(v); if (o.hide) v.style.cssText = 'opacity:0;position:absolute;width:1px';
    v.src = URL.createObjectURL(document.getElementById('_f').files[0]);
    const said = await Promise.race([v.play().then(() => '好', (e) => e.name), new Promise((k) => setTimeout(() => k('逾時'), 5000))]);
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); let go = true, seen = new Set();
    const step = () => { if (!go) return; seen.add(v.currentTime); if (o.draw && v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; g.drawImage(v, 0, 0); g.getImageData(0, 0, c.width, c.height); } if (o.busy) { const t = performance.now(); while (performance.now() - t < 120); } requestAnimationFrame(step); };
    requestAnimationFrame(step);
    for (let i = 0; i < 10; i++) { await new Promise((k) => setTimeout(k, 500)); out.push(+v.currentTime.toFixed(2)); }
    go = false; return { said, 每半秒: out, 不同時間: seen.size };
  }, o));
  await b.close();
}
// 2. 診斷頁的短測試
for (const n of ['kb_goblet_squat', 'cdc_half_squat']) {
  const [b, page] = await open('diag.html'); await page.selectOption('#d-delegate', 'CPU'); await page.setInputFiles('#d-file-input', film(n));
  const out = []; for (let i = 0; i < 14; i++) { await page.waitForTimeout(800); out.push(await page.evaluate(S('#d-video'))); }
  line(`診斷 ${n}`, out); line('診斷文字', (await page.locator('#d-result').textContent()).replace(/\s+/g, ' ').slice(0, 200)); await b.close();
}
// 3. 上課畫面
for (const n of ['kb_goblet_squat', 'cdc_half_squat']) {
  const [b, page] = await open(); await page.click('#go-live'); await page.setInputFiles('#video-file', film(n)); const out = [];
  await page.waitForFunction(() => document.getElementById('btn-primary').getAttribute('aria-disabled') === 'false', null, { timeout: 60000 }).catch(() => out.push('等不到可以開始'));
  out.push(await page.evaluate(S('#video'))); await page.click('#btn-primary', { timeout: 5000 }).catch((e) => out.push(String(e).slice(0, 80)));
  for (let i = 0; i < 20; i++) { await page.waitForTimeout(1000); out.push({ ...(await page.evaluate(S('#video'))), 態: await page.evaluate(() => document.body.dataset.state), 次: await page.evaluate(() => document.getElementById('reps').textContent) }); }
  line(`上課 ${n}`, out); await b.close();
}
