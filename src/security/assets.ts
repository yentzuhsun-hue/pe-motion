// 負責：模型與 WASM 使用前的完整性核對（完整 SHA-256，清單在 assets.lock.json）。對了才交給 MediaPipe。
// 為什麼在網頁裡再核對一次：第一次打開網站時還沒有 Service Worker；HTTP 快取、代理伺服器、部署到一半都可能給到不完整或舊的檔案。
// 這擋得住「檔案壞掉、混到別的版本、模型檔單獨被換掉」；擋不住有人能改整個網站（那時候這段程式也會被改）。
// 不負責：離線快取（offline/）、推論。
import lock from '../../assets.lock.json';
import { raceBytes } from '../offline/race';

const FILES = new Map(lock.files.map((f) => [f.path, f]));
export class IntegrityError extends Error { override name = 'IntegrityError'; }

export async function sha256Hex(buf: BufferSource): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class AssetLoadError extends Error { override name = 'AssetLoadError'; }

/** 已經拿到幾個位元組（解壓縮之後的大小） */
export type OnBytes = (got: number) => void;
export const assetBytes = (path: string): number => FILES.get(path)?.bytes ?? 0;

async function get(url: string, cache: RequestCache, size: number, onBytes?: OnBytes): Promise<ArrayBuffer> {
  const file = url.split('/').pop();
  const open = async (o: RequestInit) => {
    let res: Response;
    try { res = await fetch(url, { cache, credentials: 'omit', redirect: 'error', ...o }); } catch { throw new AssetLoadError(`${file} 下載不到`); }
    if (res.status === 409) throw new IntegrityError(`${file} 內容不符，沒有使用`); // Service Worker 已經核對過
    if (!res.ok) throw new AssetLoadError(`${file} 下載失敗（${res.status}）`);
    return res;
  };
  // 有 Service Worker 時一次拿整個檔案：太慢時另開連線、進度都由它處理；檔案已經在裝置裡的話，一塊一塊讀反而多花約 0.5 秒（模擬慢手機實測）
  if (navigator.serviceWorker?.controller) return (await open({})).arrayBuffer();
  let last = 0;
  const note = (got: number) => { if (Date.now() - last > 200) { last = Date.now(); onBytes?.(got); } };
  try { return await raceBytes(open, { cache, size, onBytes: note }); }
  catch (e) { throw e instanceof IntegrityError || e instanceof AssetLoadError ? e : new AssetLoadError(`${file} 下載中斷`); }
}

/** 有 Service Worker 時，它要整個檔案核對完才交出來，網頁這邊看不到進度；由它另外告訴網頁（sw.template.js 的 tell） */
function listenWorker(path: string, onBytes: OnBytes): () => void {
  const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  if (!sw) return () => {};
  const on = (e: MessageEvent) => { const d = e.data as { type?: unknown; url?: unknown; got?: unknown } | null; if (d?.type === 'asset' && d.url === path && typeof d.got === 'number') onBytes(d.got); };
  sw.addEventListener('message', on);
  return () => sw.removeEventListener('message', on);
}

/** 下載並核對。第一次不對時略過瀏覽器快取再抓一次，還是不對就不用。onBytes：給進度用 */
export async function loadVerified(path: string, base: string, onBytes?: OnBytes): Promise<Uint8Array<ArrayBuffer>> {
  const f = FILES.get(path);
  if (!f) throw new IntegrityError(`${path} 不在清單裡`);
  // 網址帶內容雜湊：Service Worker 照這個雜湊核對；舊版網頁遇到新版 Service Worker 時也不會拿到別版的模型。主機會忽略這個參數
  const url = new URL(path, base); url.searchParams.set('sha256', f.sha256);
  const stop = onBytes ? listenWorker(path, onBytes) : () => {};
  try {
    for (const cache of ['default', 'reload'] as const) {
      const buf = await get(url.href, cache, f.bytes, onBytes);
      if (buf.byteLength === f.bytes && (await sha256Hex(buf)) === f.sha256) return new Uint8Array(buf);
    }
  } finally { stop(); }
  throw new IntegrityError(`${path} 內容不符，沒有使用`);
}
