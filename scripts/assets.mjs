// 負責：讀 assets.lock.json，核對一個檔案的大小與完整 SHA-256。setup-models.mjs、vite.config.ts、sbom.mjs 共用。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const root = join(import.meta.dirname, '..');
export const lock = JSON.parse(readFileSync(join(root, 'assets.lock.json'), 'utf8')).files;
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
/** 內容不符就丟例外，說清楚是哪個檔案、差在哪 */
export function assertAsset(f, buf) {
  if (buf.length !== f.bytes) throw new Error(`${f.path} 大小不符：應為 ${f.bytes}，實際 ${buf.length}`);
  const h = sha256(buf);
  if (h !== f.sha256) throw new Error(`${f.path} 內容不符：SHA-256 應為 ${f.sha256}，實際 ${h}`);
}
/** public/ 下的每個檔案都要在、都要對。回傳錯誤清單 */
export function checkPublic() {
  return lock.flatMap((f) => {
    const p = join(root, 'public', f.path);
    if (!existsSync(p)) return [`缺少 public/${f.path}（請先執行 npm run setup:models）`];
    try { assertAsset(f, readFileSync(p)); return []; } catch (e) { return [e.message]; }
  });
}
