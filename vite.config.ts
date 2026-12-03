// 負責：Vite 建置與 Vitest 測試設定、版本資訊、離線快取清單。base 用相對路徑，讓 dist/ 可以放在任何資料夾或隨身碟直接開。
/// <reference types="node" />
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const now = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' '); // 台灣時間
const commit = (() => {
  try {
    const dirty = execSync('git status --porcelain -- src index.html public vite.config.ts package.json', { encoding: 'utf8' }).trim() ? '+' : '';
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() + dirty;
  } catch { return ''; }
})();

/** 建置完，把 dist 的檔案清單（雜湊、大小）寫進 sw.js。離線「準備好了」就是用這份清單核對 */
function offline(): Plugin {
  let out = 'dist';
  return {
    name: 'pe-offline', apply: 'build',
    configResolved(c) { out = c.build.outDir; },
    closeBundle() {
      const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
      const files = walk(out).filter((p) => !/(^|\/)(sw\.js|\.nojekyll|\.DS_Store)$/.test(p) && !p.endsWith('.map')).map((p) => {
        const b = readFileSync(p);
        return { url: relative(out, p).split('\\').join('/'), hash: createHash('sha256').update(b).digest('hex').slice(0, 16), size: b.length };
      }).sort((a, b) => a.url.localeCompare(b.url));
      const build = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 10);
      const tpl = readFileSync(new URL('./src/offline/sw.template.js', import.meta.url), 'utf8');
      writeFileSync(join(out, 'sw.js'), tpl.replace("BUILD = '__BUILD__'", `BUILD = '${build}'`).replace('FILES = __FILES__', `FILES = ${JSON.stringify(files)}`));
      console.log(`離線清單：${files.length} 個檔案，${(files.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(1)} MB`);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [offline()],
  worker: { format: 'es' },
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_DATE__: JSON.stringify(now), __BUILD_COMMIT__: JSON.stringify(commit) },
  test: { include: ['src/**/*.test.ts'] },
});
