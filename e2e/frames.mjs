// 開發用：從影片抽幾個時間點拼成一張，人工核對次數。用法：node e2e/frames.mjs <輸出.jpg> <影片檔名> <秒,秒,…> [每張寬]（要開著 npm run dev）
import { chromium } from 'playwright';
const [out, f, ts, w = '230'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1900, height: 400 } });
await p.goto('http://localhost:5174/package.json');
await p.evaluate(async ([src, times, W]) => {
  document.body.innerHTML = ''; document.body.style.cssText = 'margin:4px;display:flex;flex-wrap:wrap;gap:4px;font:600 13px sans-serif;background:#fff';
  const v = document.createElement('video'); v.src = src; v.muted = true; await new Promise((r) => { v.onloadeddata = r; });
  for (const t of times) {
    v.currentTime = t; await new Promise((r) => { v.onseeked = r; setTimeout(r, 2500); });
    const c = document.createElement('canvas'); c.width = W; c.height = Math.round((W * v.videoHeight) / v.videoWidth); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const d = document.createElement('div'); d.append(t.toFixed(1) + 's', document.createElement('br'), c); document.body.append(d);
  }
}, ['/dev/videos/' + f, ts.split(',').map(Number), Number(w)]);
await p.screenshot({ path: out, fullPage: true, type: 'jpeg', quality: 80 });
await b.close();
