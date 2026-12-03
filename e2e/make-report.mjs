// 開發用：真的跑一組深蹲（公開影片），把課堂紀錄存成 e2e/fixtures/report.json，給版面測試檢查「有資料時」的報告。只有數字，沒有影像。
// 用法：node e2e/make-report.mjs <網址>
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage();
await p.goto(process.argv[2]);
await p.setInputFiles('#video-file', 'dev/videos/kb_goblet_squat.webm');
await p.waitForFunction(() => /按「開始」/.test(document.getElementById('align-status').textContent), null, { timeout: 60000 });
await p.click('#btn-primary');
await p.waitForFunction(() => Number(document.getElementById('reps').textContent) >= 2, null, { timeout: 90000 });
await p.click('#btn-end');
const s = await p.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
mkdirSync('e2e/fixtures', { recursive: true });
writeFileSync('e2e/fixtures/report.json', JSON.stringify(s, null, 1)); console.log(Object.keys(s), JSON.stringify(s).length);
await b.close();
