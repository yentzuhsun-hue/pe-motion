// 負責：建立背景執行緒，並讓它受到和網頁一樣的 CSP 限制。
// 為什麼不直接 new Worker(檔案網址)：從檔案載入的 Worker 用的是「那個檔案回應的標頭」，不會套用 index.html 的 CSP；
//   GitHub Pages 又不能設標頭，等於完全沒有限制。從 blob: 建立的 Worker 會繼承建立者的 CSP，所以用一小段 blob 去 import 真正的程式。
// 不負責：Worker 裡做什麼。
interface UrlPolicy { createScriptURL(s: string): string }
const policy: UrlPolicy | null = (() => {
  const tt = (globalThis as unknown as { trustedTypes?: { createPolicy(n: string, r: object): UrlPolicy } }).trustedTypes;
  const ok = (s: string) => { const u = new URL(s, document.baseURI); if (u.origin !== location.origin) throw new TypeError('只能載入自己網站的程式'); return s; };
  try { return tt?.createPolicy('pe-url', { createScriptURL: ok }) ?? null; } catch { return null; }
})();
export const scriptUrl = (s: string): string => (policy ? policy.createScriptURL(s) : s);

export function spawn(fileUrl: string): Worker {
  const abs = new URL(fileUrl, document.baseURI);
  if (abs.origin !== location.origin) throw new TypeError('只能載入自己網站的程式');
  const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(abs.href)};`], { type: 'text/javascript' }));
  // 網址都是 blob:，用檔名當名字，開發者工具和測試才分得出是哪一個
  const w = new Worker(scriptUrl(blob), { type: 'module', name: abs.pathname.split('/').pop()!.split(/[-.]/)[0] });
  const done = () => URL.revokeObjectURL(blob);
  w.addEventListener('message', done, { once: true }); w.addEventListener('error', done, { once: true });
  return w;
}
