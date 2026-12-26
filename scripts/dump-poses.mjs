// 開發用：對 dev/videos 的影片跑 dev/poseDump.js，存成 dev/poses/<檔名>.json.gz（只有關鍵點，沒有影像）。
// 用法：開著 npm run dev，再執行 node scripts/dump-poses.mjs [檔名片段…]（省略 = 還沒存過的全部）。
// MODEL=full 會存到 node_modules/.poses-full，用來比較兩個模型量出來的差多少（src/rules 的重播用 POSES 環境變數指定資料夾）。需要 playwright 與 Chrome。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { chromium } from 'playwright';
const root = path.join(import.meta.dirname, '..');
const inDir = path.join(root, 'dev/videos'), model = process.env.MODEL ?? 'lite', outDir = path.join(root, process.env.OUT ?? (model === 'lite' ? 'dev/poses' : `node_modules/.poses-${model}`));
fs.mkdirSync(path.join(outDir, 'pairs'), { recursive: true });
const want = process.argv.slice(2);
// 保留測試集（ho_ 開頭）的關鍵點是凍結的：片段比對不會選到它們，要重跑得把 ho_ 寫在參數開頭（2026-12-21 曾因「pxs_pushup」選到 ho_pxs_pushup_* 而被覆蓋，已從 git 還原）
const files = fs.readdirSync(inDir).filter((f) => /\.(webm|ogv|mp4)$/.test(f) && (want.length ? want.some((w) => f.includes(w) && (!f.startsWith('ho_') || w.startsWith('ho_'))) : !fs.existsSync(path.join(outDir, f + '.json.gz'))));
// PEOPLE=2：存兩個人（接力），放在 dev/poses/pairs/；FROM、SEC：從第幾秒開始、存幾秒
const two = process.env.PEOPLE === '2', from = Number(process.env.FROM ?? 0), sec = Number(process.env.SEC ?? 0);
// CROP=x,y,寬,高（0–1）：只看畫面的一塊（拍得太遠、旁邊有別人）；TAG=名稱：存成 <檔名>@<名稱>.json.gz，不蓋掉整張畫面的結果
const crop = process.env.CROP ? process.env.CROP.split(',').map(Number) : null, tag = process.env.TAG ? '@' + process.env.TAG : '';
// BALL=1：同時存球的位置（舉球高度、運球要用），只在 CPU=1 一格一格算時能用；BODY=身高佔畫面高的比例（舉球高度要給，才會另外看「哪裡在動」）
// CPU=1：不用顯示卡（有些 Mac 跑久了顯示卡會重設），改成一格一格停住再算；FPS=每秒算幾格，預設 15
// SEQ=1：（和 CPU=1 一起用，只限 mp4）從頭依序解碼，關鍵格隔很遠的影片快很多；LIMIT=一支最多算幾秒，預設 240
const cpu = process.env.CPU === '1', gpuArgs = cpu ? ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', ...gpuArgs] });
for (const f of files) {
  const page = await browser.newPage();
  // 開發時改檔不要把正在跑的頁面重新整理掉
  await page.route('**/@vite/client*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'export function createHotContext(){return{data:{},accept(){},acceptExports(){},dispose(){},prune(){},invalidate(){},decline(){},on(){},off(){},send(){}}} export function updateStyle(){} export function removeStyle(){} export function injectQuery(u){return u} export class ErrorOverlay{}' }));
  let last = '';
  const timer = setInterval(async () => { last = await page.evaluate(() => window.__countProgress ?? '').catch(() => ''); }, 5000);
  try {
    await page.goto((process.env.DUMP_URL ?? 'http://localhost:5174') + '/package.json');
    const t0 = Date.now();
    const r = await Promise.race([
      page.evaluate(async ([src, model, stepFps, two, from, sec, crop, ball, bodyH, seq]) => (await import('/dev/poseDump.js')).dump(src, { rate: model === 'lite' ? 0.5 : 0.35, model, ...(stepFps ? { delegate: 'CPU', stepFps } : {}), ...(two ? { numPoses: 2 } : {}), ...(from ? { startSec: from } : {}), ...(sec ? { maxSec: sec } : {}), ...(crop ? { crop } : {}), ...(ball ? { ball, bodyH } : {}), ...(seq ? { seq } : {}) }), [`/dev/videos/${f}`, model, cpu ? +(process.env.FPS ?? 15) : 0, two, from, sec, crop, cpu && process.env.BALL === '1', Number(process.env.BODY ?? 0), cpu && process.env.SEQ === '1']),
      new Promise((_, j) => setTimeout(() => j(new Error('逾時，停在 ' + last)), Number(process.env.LIMIT ?? 240) * 1000)),
    ]);
    const buf = zlib.gzipSync(JSON.stringify(r), { level: 9 });
    fs.writeFileSync(path.join(outDir, two ? 'pairs' : '', f + tag + '.json.gz'), buf);
    const seen = r.frames.filter((x) => two ? x[1].length > 1 : x.length > 1).length;
    console.log(f + tag, `${r.frames.length} 幀`, `看得到人 ${Math.round((100 * seen) / Math.max(1, r.frames.length))}%`, `${(buf.length / 1024).toFixed(0)} KB`, `${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
  } catch (e) { console.log(f, '失敗', String(e).slice(0, 160)); }
  clearInterval(timer);
  await page.close();
}
await browser.close();
process.exit();
