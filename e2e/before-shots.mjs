// 一次性：修正前版本的截圖（AUDIT.md 對照用）。用法：node e2e/before-shots.mjs <舊版網址> <輸出資料夾>
import { chromium } from 'playwright';
import { VIEWPORTS, fakeCamera } from './viewports.mjs';
const [base, out] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
for (const [kind, w, h] of VIEWPORTS) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: kind !== 'desktop', isMobile: kind === 'phone' });
  const page = await ctx.newPage();
  await fakeCamera(page, 'dev/videos/cdc_half_squat.webm', base);
  await page.goto(base);
  await page.waitForFunction(() => /按空白|走進|站直|往前|往後|往畫面/.test(document.getElementById('align-status')?.textContent ?? ''), null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${w}x${h}-align.png` });
  if ([360, 844, 1024].includes(w)) {
    for (let i = 0; i < 40; i++) { await page.keyboard.press('Space'); await page.waitForTimeout(400); if (await page.evaluate(() => document.getElementById('align').classList.contains('hidden'))) break; }
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${w}x${h}-running.png` });
  }
  console.log(w, h, await page.evaluate(() => [...document.querySelectorAll('button,select,input')].filter((e) => e.offsetParent && (e.getBoundingClientRect().width < 44 || e.getBoundingClientRect().height < 44)).length), '個小於 44px 的可按元件');
  await ctx.close();
}
await b.close();
