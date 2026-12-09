// 負責：模型與 WASM 使用前的完整性核對（完整 SHA-256，清單在 assets.lock.json）。對了才交給 MediaPipe。
// 為什麼在網頁裡再核對一次：第一次打開網站時還沒有 Service Worker；HTTP 快取、代理伺服器、部署到一半都可能給到不完整或舊的檔案。
// 這擋得住「檔案壞掉、混到別的版本、模型檔單獨被換掉」；擋不住有人能改整個網站（那時候這段程式也會被改）。
// 不負責：離線快取（offline/）、推論。
import lock from '../../assets.lock.json';

const FILES = new Map(lock.files.map((f) => [f.path, f]));
export class IntegrityError extends Error { override name = 'IntegrityError'; }

export async function sha256Hex(buf: BufferSource): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class AssetLoadError extends Error { override name = 'AssetLoadError'; }

async function get(url: string, cache: RequestCache): Promise<ArrayBuffer> {
  const file = url.split('/').pop();
  let res: Response;
  try { res = await fetch(url, { cache, credentials: 'omit', redirect: 'error' }); } catch { throw new AssetLoadError(`${file} 下載不到`); }
  if (res.status === 409) throw new IntegrityError(`${file} 內容不符，沒有使用`); // Service Worker 已經核對過
  if (!res.ok) throw new AssetLoadError(`${file} 下載失敗（${res.status}）`);
  return res.arrayBuffer();
}

/** 下載並核對。第一次不對時略過瀏覽器快取再抓一次，還是不對就不用 */
export async function loadVerified(path: string, base: string): Promise<Uint8Array<ArrayBuffer>> {
  const f = FILES.get(path);
  if (!f) throw new IntegrityError(`${path} 不在清單裡`);
  // 網址帶內容雜湊：Service Worker 照這個雜湊核對；舊版網頁遇到新版 Service Worker 時也不會拿到別版的模型。主機會忽略這個參數
  const url = new URL(path, base); url.searchParams.set('sha256', f.sha256);
  for (const cache of ['default', 'reload'] as const) {
    const buf = await get(url.href, cache);
    if (buf.byteLength === f.bytes && (await sha256Hex(buf)) === f.sha256) return new Uint8Array(buf);
  }
  throw new IntegrityError(`${path} 內容不符，沒有使用`);
}
