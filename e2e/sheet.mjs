// 開發用：把多張截圖拼成一張。用法：node e2e/sheet.mjs <輸出.jpg|png> <每張高度> <檔案…>
import fs from 'node:fs';
import { chromium } from 'playwright';
const [out, h, ...files] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1900, height: 600 } });
await p.setContent(`<body style="margin:8px;background:#b7a;display:flex;flex-wrap:wrap;gap:8px;font:600 14px sans-serif">${files.map((f) => `<figure style="margin:0"><figcaption>${f.split('/').slice(-2).join('/')}</figcaption><img style="height:${h}px;display:block" src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}"></figure>`).join('')}</body>`);
await p.waitForFunction(() => [...document.images].every((i) => i.complete));
await p.screenshot({ path: out, fullPage: true, ...(out.endsWith('.jpg') ? { type: 'jpeg', quality: 82 } : {}) });
await b.close();
