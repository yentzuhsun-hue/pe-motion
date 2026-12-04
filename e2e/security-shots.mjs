// 開發用：第三階段修正前後的對照截圖。node e2e/security-shots.mjs <舊版網址> <新版網址>
import fs from 'node:fs';
import { chromium } from 'playwright';
const [oldU, newU] = process.argv.slice(2), b = await chromium.launch({ channel: 'chrome' }), D = 'docs/audit/security/ba';
const squat = JSON.parse(fs.readFileSync('src/actions/squat.json', 'utf8')), P = '"><b style="font-size:34px;color:red" id=pwn>被塞進來的內容</b><i title="';
const [k, v] = Object.entries(JSON.parse(fs.readFileSync('e2e/fixtures/report.json', 'utf8')))[0];
for (const [tag, url] of [['before', oldU], ['after', newU]]) {
  const open = async (o) => { const p = await (await b.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' })).newPage(); await p.addInitScript((x) => { for (const [a, c] of Object.entries(x.ls ?? {})) localStorage.setItem(a, c); for (const [a, c] of Object.entries(x.ss ?? {})) sessionStorage.setItem(a, c); }, o); await p.goto(url); return p; };
  const shot = async (p, n) => { await p.waitForTimeout(600); await p.screenshot({ path: `${D}/${tag}-${n}.jpg`, type: 'jpeg', quality: 74 }); await p.context().close(); };
  let p = await open({ ls: { 'pe-motion.settings': JSON.stringify({ themeVersion: 2, sets: P }) } }); await p.click('#btn-settings'); await p.locator('#settings-dialog[open]').waitFor({ timeout: 15000 }); await shot(p, '1-injection');
  const loose = structuredClone(squat); loose.checks.find((c) => c.severity === 'safety').range = [0, null];
  p = await open({ ls: { 'pe-motion.customActions': JSON.stringify([loose]), 'pe-motion.settings': JSON.stringify({ themeVersion: 2 }) } }); await p.click('#btn-settings'); await p.locator('#settings-dialog[open]').waitFor({ timeout: 15000 }); await p.click('[data-tab=checks]'); await p.locator('#s-th').scrollIntoViewIfNeeded(); await shot(p, '2-safety');
  p = await open({}); await p.click('#btn-settings'); await p.locator('#settings-dialog[open]').waitFor({ timeout: 15000 }); await p.click('[data-tab=share]'); await shot(p, '3-rules');
  const d = JSON.parse(v); d.at = Date.now(); p = await open({ ss: { [k]: JSON.stringify(d) } }); await p.click('#btn-report'); await p.locator('#report-dialog[open]').waitFor(); if (tag === 'after') await p.click('#r-export'); await shot(p, '4-export');
}
await b.close();
