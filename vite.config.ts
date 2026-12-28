// 負責：Vite 建置與 Vitest 測試設定、版本資訊、品牌圖片的版本、離線快取清單。base 用相對路徑，讓 dist/ 可以放在任何資料夾或隨身碟直接開。
/// <reference types="node" />
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
// @ts-expect-error 純 JS 工具，給建置與腳本共用
import { checkPublic } from './scripts/assets.mjs';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const now = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' '); // 台灣時間
const commit = (() => {
  try {
    const dirty = execSync('git status --porcelain -- src index.html public vite.config.ts package.json', { encoding: 'utf8' }).trim() ? '+' : '';
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() + dirty;
  } catch { return ''; }
})();

/** public/brand/ 每個檔案的內容雜湊（前 8 碼）。換了同名的圖，網址就跟著變，大家打開就是新的（src/ui/brand.ts） */
const brandDir = fileURLToPath(new URL('./public/brand/', import.meta.url));
const brand: Record<string, string> = Object.fromEntries((readdirSync(brandDir, { recursive: true }) as string[]).map((f) => f.split('\\').join('/')).filter((f) => /\.(svg|png)$/.test(f)).sort()
  .map((f) => [f, createHash('sha256').update(readFileSync(join(brandDir, f))).digest('hex').slice(0, 8)]));
/** 網頁、manifest 裡寫的 brand/檔名 → 加上 ?v=雜湊；寫錯檔名就不建置 */
const stamp = (s: string) => s.replace(/(\bbrand\/)([\w./-]+\.(?:svg|png))(?!\?)/g, (_, dir: string, f: string) => { if (!brand[f]) throw new Error(`public/brand/ 沒有 ${f}`); return `${dir}${f}?v=${brand[f]}`; });
/** 網頁從來不會用到的（主畫面圖示、分享預覽、單色版、沒有在用的開場圖…）：瀏覽器或 LINE 需要時自己拿，不放進離線清單，第一次打開才不用多下載 */
const NOT_OFFLINE = /^brand\/(?:(?:og-image|apple-touch-icon|icon-192|icon-512|icon-maskable-512)\.png|(?:icon|mono-navy|mono-white|word-navy|word-white|alt\/icon-spike)\.svg|opening\.(?:svg|png))$/;
function brandVersion(): Plugin {
  let out = 'dist';
  return {
    name: 'pe-brand',
    configResolved(c) { out = c.build.outDir; },
    transformIndexHtml: { order: 'post', handler: stamp },
    // 要在離線清單（offline）算雜湊之前改好：外掛的 closeBundle 依序執行
    closeBundle: { order: 'pre', sequential: true, handler() { const p = join(out, 'manifest.webmanifest'); if (existsSync(p)) writeFileSync(p, stamp(readFileSync(p, 'utf8'))); } },
  };
}

/** 建置完，把 dist 的檔案清單（雜湊、大小）寫進 sw.js。離線「準備好了」就是用這份清單核對 */
function offline(): Plugin {
  let out = 'dist';
  return {
    name: 'pe-offline', apply: 'build',
    configResolved(c) { out = c.build.outDir; },
    buildStart() {
      // 模型、WASM 不對就不建置：不會把不明的檔案部署出去
      const bad = checkPublic() as string[];
      if (bad.length) throw new Error(`模型檔核對失敗：\n${bad.join('\n')}`);
    },
    closeBundle() {
      // 進入點的程式與樣式加上完整性雜湊（SRI）：部署到一半、快取混到別的版本時，瀏覽器會拒絕執行
      for (const page of readdirSync(out).filter((n) => n.endsWith('.html')).map((n) => join(out, n))) writeFileSync(page, readFileSync(page, 'utf8').replace(/<(script|link)\b[^>]*?(?:src|href)="(\.\/assets\/[^"]+\.(?:js|css))"[^>]*>/g, (tag, _t, u: string) =>
        (tag.includes('integrity=') ? tag : tag.replace(/>$/, ` integrity="sha384-${createHash('sha384').update(readFileSync(join(out, u))).digest('base64')}">`))));
      const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
      const files = walk(out).filter((p) => !/(^|\/)(sw\.js|\.nojekyll|\.DS_Store)$/.test(p) && !p.endsWith('.map') && !NOT_OFFLINE.test(relative(out, p).split('\\').join('/'))).map((p) => {
        const b = readFileSync(p);
        return { url: relative(out, p).split('\\').join('/'), hash: createHash('sha256').update(b).digest('hex'), size: b.length };
      }).sort((a, b) => a.url.localeCompare(b.url));
      const build = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 10);
      const tpl = readFileSync(new URL('./src/offline/sw.template.js', import.meta.url), 'utf8');
      // 安全標頭和主機設定用同一份（deploy/headers.json）：從快取、離線開啟時的安全政策和從主機直接拿的一樣
      const headers = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('./deploy/headers.json', import.meta.url), 'utf8')) as Record<string, string>).filter(([k]) => k !== '//'));
      // 大檔案太慢時另開連線：和網頁用同一份程式（src/offline/race.js）
      const race = readFileSync(new URL('./src/offline/race.js', import.meta.url), 'utf8').replace(/^export /gm, '');
      if (!tpl.includes('/* __RACE__ */')) throw new Error('sw.template.js 少了 __RACE__');
      writeFileSync(join(out, 'sw.js'), tpl.replace('/* __RACE__ */', () => race).replace("BUILD = '__BUILD__'", `BUILD = '${build}'`).replace('FILES = __FILES__', `FILES = ${JSON.stringify(files)}`).replace('HEADERS = __HEADERS__', `HEADERS = ${JSON.stringify(headers)}`));
      console.log(`離線清單：${files.length} 個檔案，${(files.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(1)} MB`);
    },
  };
}

// 搬家提示：建置時設 PE_MOVED_TO=https://新網址/ 才會出現（舊網址過渡期用）。只收 https、不收帳密與奇怪字元
const movedTo = (() => {
  const v = process.env.PE_MOVED_TO ?? '';
  if (!v) return '';
  const u = new URL(v);
  if (u.protocol !== 'https:' || u.username || u.password || !/^[\w.:/~%-]+$/.test(u.href)) throw new Error(`PE_MOVED_TO 不是安全的 https 網址：${v}`);
  return u.href;
})();

export default defineConfig({
  base: './',
  // 兩個網頁：上課畫面（index.html）、裝置診斷（diag.html）
  build: { rollupOptions: { input: { main: 'index.html', diag: 'diag.html' } } },
  plugins: [brandVersion(), offline()],
  worker: { format: 'es' },
  define: { __BRAND__: JSON.stringify(brand), __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_DATE__: JSON.stringify(now), __BUILD_COMMIT__: JSON.stringify(commit), __MOVED_TO__: JSON.stringify(movedTo) },
  test: { include: ['src/**/*.test.ts'] },
});
