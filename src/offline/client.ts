// 負責：登記離線快取（service worker）、查「現在真的能不能離線」、下載離線版、換新版、全部移除。
// 「能離線」的定義：這一版的每一個檔案都在快取裡，而且剛剛重新算過 SHA-256 都對。只要缺一個就不是。
// 不負責：快取策略（sw.template.js）、畫面（ui/offlinePanel.ts）。
import { scriptUrl } from '../security/spawn';

export interface OfflineStatus { build: string; files: number; missing: number; totalBytes: number; missingBytes: number }
export type OfflineState =
  | { kind: 'local' }                    // 從自己電腦開的（localhost）：本來就不需要網路
  | { kind: 'unsupported' }              // 瀏覽器不支援（例：無痕視窗）
  | { kind: 'partial'; s: OfflineStatus }
  | { kind: 'ready'; s: OfflineStatus };

export const isLocal = (): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const supported = (): boolean => import.meta.env.PROD && 'serviceWorker' in navigator;
let reg: ServiceWorkerRegistration | null = null;

/**
 * 登記並處理更新。新版在背景整包核對好之後：
 * 頁面剛打開、什麼都還沒開始 → 直接換成新版；已經在上課 → 呼叫 onUpdate，讓老師決定什麼時候換。
 */
export async function registerOffline(idle: () => boolean, onUpdate: (apply: () => void) => void): Promise<void> {
  if (!supported()) return;
  try {
    reg = await navigator.serviceWorker.register(scriptUrl(`${import.meta.env.BASE_URL}sw.js`), { updateViaCache: 'none' });
    let reloading = false, applying = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (applying && !reloading) { reloading = true; location.reload(); } });
    const apply = () => { applying = true; reg?.waiting?.postMessage({ type: 'activate' }); };
    const ready = () => { if (!reg?.waiting || !navigator.serviceWorker.controller) return; if (idle()) apply(); else onUpdate(apply); };
    ready();
    reg.addEventListener('updatefound', () => { const w = reg?.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') ready(); }); });
    setInterval(() => void reg?.update().catch(() => {}), 3600_000);
  } catch (e) { console.info('[offline] 這個瀏覽器不能使用離線快取', (e as Error).name); }
}

function send<T>(type: 'status' | 'download' | 'remove', onProgress?: (done: number, total: number) => void, timeoutMs = 30000): Promise<T> {
  return new Promise((resolve, reject) => {
    void (async () => {
      const r = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((ok) => setTimeout(() => ok(null), 8000))]);
      const sw = r?.active;
      if (!sw) { reject(new Error('離線快取還沒準備好，請重新整理後再試')); return; }
      const ch = new MessageChannel();
      let timer = setTimeout(() => reject(new Error('沒有回應')), timeoutMs);
      ch.port1.onmessage = (e: MessageEvent<{ type: string; message?: string; done?: number; total?: number }>) => {
        clearTimeout(timer);
        if (e.data.type === 'progress') { timer = setTimeout(() => reject(new Error('下載中斷')), 120000); onProgress?.(e.data.done!, e.data.total!); return; }
        ch.port1.close();
        if (e.data.type === 'error') reject(new Error(e.data.message)); else resolve(e.data as T);
      };
      sw.postMessage({ type }, [ch.port2]);
    })().catch(reject);
  });
}

export async function offlineState(): Promise<OfflineState> {
  if (isLocal()) return { kind: 'local' };
  if (!supported()) return { kind: 'unsupported' };
  try {
    const s = await send<OfflineStatus>('status');
    return s.missing === 0 ? { kind: 'ready', s } : { kind: 'partial', s };
  } catch { return { kind: 'unsupported' }; }
}

export async function downloadOffline(onProgress: (done: number, total: number) => void): Promise<OfflineState> {
  await navigator.storage?.persist?.().catch(() => false); // 請瀏覽器不要自動刪；不保證
  const s = await send<OfflineStatus>('download', onProgress, 120000);
  return s.missing === 0 ? { kind: 'ready', s } : { kind: 'partial', s };
}

/** 還原成剛安裝：快取刪掉、取消登記。只動自己這個專案的 */
export async function removeOffline(): Promise<void> {
  if (!supported()) return;
  await send('remove').catch(() => {});
  await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL).then((r) => r?.unregister()).catch(() => {});
}
