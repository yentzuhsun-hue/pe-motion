// 負責：登記離線快取（service worker）、查「現在真的能不能離線」、下載離線版。
// 「能離線」的定義：這一版的每一個檔案都在快取裡而且核對過內容。只要缺一個就不是。
// 不負責：快取策略（sw.template.js）、畫面（ui/offlinePanel.ts）。

export interface OfflineStatus { build: string; files: number; missing: number; totalBytes: number; missingBytes: number }
export type OfflineState =
  | { kind: 'local' }                    // 從自己電腦開的（localhost）：本來就不需要網路
  | { kind: 'unsupported' }              // 瀏覽器不支援（例：無痕視窗）
  | { kind: 'partial'; s: OfflineStatus }
  | { kind: 'ready'; s: OfflineStatus };

export const isLocal = (): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

export async function registerOffline(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  try { await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`); }
  catch (e) { console.info('[offline] 這個瀏覽器不能使用離線快取', e); }
}

function send<T>(msg: { type: string }, onProgress?: (done: number, total: number) => void, timeoutMs = 20000): Promise<T> {
  return new Promise((resolve, reject) => {
    void (async () => {
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
      const sw = reg?.active;
      if (!sw) { reject(new Error('離線快取還沒準備好，請重新整理後再試')); return; }
      const ch = new MessageChannel();
      let timer = setTimeout(() => reject(new Error('沒有回應')), timeoutMs);
      ch.port1.onmessage = (e: MessageEvent<{ type: string; message?: string; done?: number; total?: number }>) => {
        clearTimeout(timer);
        if (e.data.type === 'progress') { timer = setTimeout(() => reject(new Error('下載中斷')), 120000); onProgress?.(e.data.done!, e.data.total!); }
        else if (e.data.type === 'error') reject(new Error(e.data.message));
        else resolve(e.data as T);
      };
      sw.postMessage(msg, [ch.port2]);
    })().catch(reject);
  });
}

export async function offlineState(): Promise<OfflineState> {
  if (isLocal()) return { kind: 'local' };
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return { kind: 'unsupported' };
  try {
    const s = await send<OfflineStatus>({ type: 'status' });
    return s.missing === 0 ? { kind: 'ready', s } : { kind: 'partial', s };
  } catch { return { kind: 'unsupported' }; }
}

export async function downloadOffline(onProgress: (done: number, total: number) => void): Promise<OfflineState> {
  await navigator.storage?.persist?.().catch(() => false); // 請瀏覽器不要自動刪；不保證
  const s = await send<OfflineStatus>({ type: 'download' }, onProgress, 120000);
  return s.missing === 0 ? { kind: 'ready', s } : { kind: 'partial', s };
}
