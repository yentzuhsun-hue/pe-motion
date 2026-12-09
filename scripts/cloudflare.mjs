// 負責：Cloudflare Pages 用的建置輸出。npm run build 之後，把 deploy/_headers 放進 dist/，並檢查：
//   - _headers 合乎 Cloudflare 的格式與上限
//   - 每一種檔案（網頁、程式、模型、WASM、Service Worker）拿到的安全標頭，和 deploy/headers.json、sw.js 裡內建的一樣
//     （離線、從快取打開時，Service Worker 補上的標頭和主機給的相同）
// 用法：npm run build:cloudflare（Cloudflare Pages 的建置指令也用這個，輸出資料夾 dist）
import { copyFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { headersFor, parseHeaders } from './cfheaders.mjs';
import { root } from './assets.mjs';

const dist = join(root, 'dist');
const text = readFileSync(join(root, 'deploy/_headers'), 'utf8');
const { rules, errors } = parseHeaders(text);
const want = Object.entries(JSON.parse(readFileSync(join(root, 'deploy/headers.json'), 'utf8'))).filter(([k]) => k !== '//');
const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
const swHeaders = JSON.parse(/const HEADERS = (\{.*?\});/.exec(sw)?.[1] ?? 'null');
const files = ['index.html', 'diag.html', 'sw.js', ...readdirSync(join(dist, 'assets')).map((f) => `assets/${f}`), ...readdirSync(join(dist, 'models')).map((f) => `models/${f}`), ...readdirSync(join(dist, 'mediapipe/wasm')).map((f) => `mediapipe/wasm/${f}`)];
for (const f of files) {
  const got = headersFor(rules, `/${f}`);
  for (const [k, v] of want) if (got[k.toLowerCase()] !== v) errors.push(`/${f}：${k} 不對（${got[k.toLowerCase()] ?? '沒有'}）`);
  const cache = got['cache-control'];
  if (f.startsWith('assets/') ? cache !== 'public, max-age=31536000, immutable' : cache !== 'no-cache') errors.push(`/${f}：Cache-Control 是 ${cache}`);
}
if (JSON.stringify(swHeaders) !== JSON.stringify(Object.fromEntries(want))) errors.push('sw.js 內建的標頭和 deploy/headers.json 不同');
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
copyFileSync(join(root, 'deploy/_headers'), join(dist, '_headers'));
console.log(`dist/_headers：${rules.length} 條規則，檢查 ${files.length} 個檔案的標頭都對`);
