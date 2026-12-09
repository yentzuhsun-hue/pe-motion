// 負責：產生舊網址（GitHub Pages）的退場版：搬家說明頁＋會自己解除註冊的 Service Worker。
// 用法：node scripts/retire.mjs https://新網址/ [輸出資料夾，預設 retire-dist]
// 什麼時候用：新網址上線、舊網址先用 PE_MOVED_TO 顯示搬家提示至少一個學期之後，再把這個資料夾放到 gh-pages。
// 不負責：搬學生資料。退場頁只讓老師決定要不要清掉舊網址的資料。
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './assets.mjs';

const raw = process.argv[2], out = join(root, process.argv[3] ?? 'retire-dist');
let u;
try { u = new URL(raw); } catch { u = null; }
if (!u || u.protocol !== 'https:' || u.username || u.password || !/^[\w.:/~%-]+$/.test(u.href)) { console.error('要給新網址，只收 https，例如 node scripts/retire.mjs https://pe-motion.pages.dev/'); process.exit(1); }
const src = join(root, 'deploy/retire');
mkdirSync(out, { recursive: true });
for (const f of ['sw.js', 'retire.js', 'retire.css']) writeFileSync(join(out, f), readFileSync(join(src, f)));
const sri = (f) => `sha384-${createHash('sha384').update(readFileSync(join(out, f))).digest('base64')}`;
const page = readFileSync(join(src, 'index.html'), 'utf8').replaceAll('__NEW_URL__', u.href)
  .replace('href="./retire.css" />', `href="./retire.css" integrity="${sri('retire.css')}" />`)
  .replace('src="./retire.js"></script>', `src="./retire.js" integrity="${sri('retire.js')}"></script>`);
// 舊版的每一個網頁、找不到的網址都顯示同一頁
for (const f of ['index.html', 'diag.html', '404.html']) writeFileSync(join(out, f), page);
console.log(`${out}：退場版，新網址 ${u.href}`);
