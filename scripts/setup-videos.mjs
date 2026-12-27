// 負責：取得瀏覽器測試要用的公開影片（e2e/videos.lock.json），放到 dev/videos/ 當假鏡頭。GitHub 檢查時才跑；影片不進版本庫，也不會部署出去。
// 每支都核對大小與完整 SHA-256，對了才放進去；上游換了檔案會失敗，不會悄悄換成別的影片。
// 用法：npm run setup:videos（要網路）。本機已經有的只核對，不重抓、也不覆蓋。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertAsset, root } from './assets.mjs';

const dir = join(root, 'dev', 'videos'), wait = (ms) => new Promise((k) => setTimeout(k, ms));

async function get(url) {
  for (let left = 2; ; left--) {
    let why, sec = 10;
    try {
      const res = await fetch(url, { redirect: 'error', headers: { 'user-agent': 'video-fetch/1.0' }, signal: AbortSignal.timeout(120_000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      why = `HTTP ${res.status}`;
      // 太頻繁：照對方說的時間等（沒說就 60 秒），要等超過 3 分鐘就不等了；其他是不給或沒有這個檔案，不硬抓
      if (res.status === 429) { sec = Number(res.headers.get('retry-after')) || 60; why += `（太頻繁，要等 ${sec} 秒）`; if (sec > 180) left = 0; }
      else if (res.status < 500) left = 0;
    } catch (e) { why = String(e.cause ?? e); }
    if (left <= 0) throw new Error(`下載失敗 ${url}：${why}。這不是網站的問題，晚一點在 GitHub 重新執行這個檢查`);
    console.warn(`${why}，${sec} 秒後再試一次`); await wait(sec * 1000);
  }
}

mkdirSync(dir, { recursive: true });
for (const f of JSON.parse(readFileSync(join(root, 'e2e', 'videos.lock.json'), 'utf8')).files) {
  // 清單本身也檢查：只能是這個資料夾裡的檔名，只能從 Wikimedia Commons 抓
  if (!/^[\w-]+\.webm$/.test(f.path) || !f.url.startsWith('https://upload.wikimedia.org/wikipedia/commons/') || !/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error(`videos.lock.json 有問題：${f.path}`);
  const out = join(dir, f.path);
  if (existsSync(out)) { assertAsset(f, readFileSync(out)); console.log(`已核對 ${f.path}`); continue; }
  const buf = await get(f.url);
  assertAsset(f, buf); // 先核對，對了才寫到硬碟
  writeFileSync(`${out}.part`, buf); renameSync(`${out}.part`, out);
  console.log(`完成 ${f.path}（${(f.bytes / 1048576).toFixed(1)} MB，SHA-256 相符；${f.author}，${f.license}）`);
  await wait(20_000); // 一支一支慢慢抓：連續抓到第三支，Wikimedia 就會說太頻繁
}
