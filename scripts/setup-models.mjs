// 負責：把 MediaPipe 的 WASM 與模型放到 public/ 下本地託管。每個檔案都照 assets.lock.json 核對大小與完整 SHA-256，對了才放進去。
// 不用 latest 網址：上游換了檔案，這裡會失敗，不會悄悄換成別的模型。
// 用法：npm run setup:models（安裝後跑一次，要網路）；--force 重新下載全部。
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { assertAsset, lock, root } from './assets.mjs';

const force = process.argv.includes('--force');
for (const f of lock) {
  const out = join(root, 'public', f.path), tmp = `${out}.part`;
  if (existsSync(out) && !force) { try { assertAsset(f, readFileSync(out)); console.log(`已核對 ${f.path}`); continue; } catch (e) { console.warn(`${e.message}，重新取得`); } }
  mkdirSync(dirname(out), { recursive: true });
  if (f.npm) cpSync(join(root, 'node_modules', f.npm), tmp);
  else {
    const res = await fetch(f.url, { redirect: 'error' });
    if (!res.ok) throw new Error(`下載失敗 ${f.url}：${res.status}`);
    writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  }
  try { assertAsset(f, readFileSync(tmp)); } catch (e) { rmSync(tmp); throw e; } // 不對的檔案不留在資料夾裡
  renameSync(tmp, out);
  console.log(`完成 ${f.path}（${(f.bytes / 1048576).toFixed(1)} MB，SHA-256 相符）`);
}
// 清單以外的檔案不要留著：它們會被一起部署出去
const keep = new Set(lock.map((f) => f.path));
for (const d of ['models', 'mediapipe/wasm']) for (const n of readdirSync(join(root, 'public', d))) {
  const p = join(root, 'public', d, n), r = relative(join(root, 'public'), p).split('\\').join('/');
  if (!keep.has(r)) { rmSync(p); console.log(`移除清單以外的 ${r}`); }
}
