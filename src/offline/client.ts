// 負責：登記離線快取（service worker）、查「現在真的能不能離線」、下載離線版、換新版、全部移除。
// 「能離線」的定義：這一版的每一個檔案都在快取裡，而且剛剛重新算過 SHA-256 都對。只要缺一個就不是。
// 不負責：快取策略（sw.template.js）、畫面（ui/offlinePanel.ts）。
import { scriptUrl } from '../security/spawn';
import { VERSION } from '../version';

export interface OfflineStatus { build: string; files: number; missing: number; totalBytes: number; missingBytes: number; /** 這個 Service Worker 啟動後在快取裡發現、已刪掉的被改過的檔案數 */ purged?: number }
export type OfflineState =
  | { kind: 'local' }                    // 從自己電腦開的（localhost）：本來就不需要網路
  | { kind: 'unsupported' }              // 瀏覽器不支援（例：無痕視窗）
  | { kind: 'partial'; s: OfflineStatus }
  | { kind: 'ready'; s: OfflineStatus };

export const isLocal = (): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const supported = (): boolean => import.meta.env.PROD && 'serviceWorker' in navigator;
let reg: ServiceWorkerRegistration | null = null;
/** 這一版的識別（避免「重新整理一次」變成無限重新整理） */
const BUILD_ID = `${VERSION.number}|${VERSION.commit}`;

/** 和同一個網站的其他分頁商量更新（BroadcastChannel 只在同一個網域內傳） */
const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`pe-motion-tabs@${import.meta.env.BASE_URL}`) : null;

/** 問其他分頁：有沒有誰正在上課？沒回應的分頁當作沒在上課（關掉的、凍結的分頁本來就沒有在用相機） */
function othersBusy(ms = 600): Promise<boolean> {
  if (!tabs) return Promise.resolve(false);
  const ch = tabs;
  return new Promise((ok) => {
    const id = crypto.randomUUID();
    let busy = false;
    const on = (e: MessageEvent) => { const d = e.data as { t?: unknown; id?: unknown; busy?: unknown } | null; if (d && d.t === 'busy' && d.id === id && d.busy === true) busy = true; };
    ch.addEventListener('message', on);
    ch.postMessage({ t: 'ask', id });
    setTimeout(() => { ch.removeEventListener('message', on); ok(busy); }, ms);
  });
}

export interface UpdateHooks {
  /** 這個分頁什麼都還沒開始，可以直接換 */
  idle: () => boolean;
  /** 新版已經下載核對好，但這個分頁在上課：讓老師決定什麼時候換 */
  offer: (apply: () => void) => void;
  /** 老師按了更新，但另一個分頁正在上課：先不換（換了那邊會變成舊網頁配新程式） */
  blocked: () => void;
  /** 別的分頁已經換成新版，這個分頁正在上課：繼續用，提示下課後重新整理 */
  stale: () => void;
  /** 網頁馬上要自己重新整理了 */
  reloading: () => void;
}

/**
 * 登記並處理更新。新版在背景整包核對好之後：
 * 頁面剛打開、什麼都還沒開始，而且別的分頁也沒在上課 → 直接換成新版；否則讓老師決定。
 * 換版時沒在上課的其他分頁跟著重新整理；正在上課的分頁不打斷，只提示。
 */
export async function registerOffline(h: UpdateHooks): Promise<void> {
  if (!supported()) return;
  tabs?.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { t?: unknown; id?: unknown } | null;
    if (d && d.t === 'ask' && typeof d.id === 'string' && d.id.length <= 64) tabs.postMessage({ t: 'busy', id: d.id, busy: !h.idle() });
  });
  let reloading = false;
  const reload = () => { if (!reloading) { reloading = true; h.reloading(); location.reload(); } };
  // 舊網頁要載入的程式片段在主機上已經換掉（Vite 的動態載入失敗）：沒在上課就重新整理一次，在上課就提示
  window.addEventListener('vite:preloadError', (e) => {
    e.preventDefault();
    const k = 'pe-motion.reloadedFor';
    if (h.idle() && sessionStorage.getItem(k) !== BUILD_ID) { sessionStorage.setItem(k, BUILD_ID); reload(); } else h.stale();
  });
  try {
    reg = await navigator.serviceWorker.register(scriptUrl(`${import.meta.env.BASE_URL}sw.js`), { updateViaCache: 'none' });
    let applying = false, had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had) { had = true; return; } // 第一次安裝好、開始接手這個分頁：不是換版
      if (applying || h.idle()) reload(); // 自己按的、或別的分頁換版而這裡沒在上課
      else h.stale();
    });
    const activate = () => { applying = true; reg?.waiting?.postMessage({ type: 'activate' }); };
    const apply = () => void othersBusy().then((busy) => { if (busy) h.blocked(); else activate(); });
    const ready = () => {
      if (!reg?.waiting || !navigator.serviceWorker.controller) return;
      if (!h.idle()) { h.offer(apply); return; }
      void othersBusy().then((busy) => { if (busy) h.offer(apply); else activate(); });
    };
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
