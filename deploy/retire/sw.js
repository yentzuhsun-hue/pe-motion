// 舊網址退場用的 Service Worker（scripts/retire.mjs 放進退場版）。
// 負責：刪掉這個網址自己的離線快取（名稱開頭 pe-motion@<路徑>|），然後解除註冊。沒有 fetch 處理：之後所有請求直接到主機。
// 不負責：學生資料。localStorage、sessionStorage 由退場頁讓老師自己決定要不要清，不會搬到新網址。
// 換版的時機和平常更新一樣：沒有分頁開著舊版就直接換；有的話等舊版送來 {type:'activate'}（沒在上課時自動送，上課中由老師按）。
const SCOPE = new URL(self.registration.scope);
const PREFIX = `pe-motion@${SCOPE.pathname}|`;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open.length) await self.skipWaiting();
  })());
});

self.addEventListener('message', (e) => {
  // 和正式版的 Service Worker（src/offline/sw.template.js）同一套檢查：來源網域要相同，而且一定要是這個網址底下的網頁送來的。
  // 以前只在有 source 時才比對網址，沒有 source 的訊息會被放行（CodeQL #21）。
  if (e.origin && e.origin !== SCOPE.origin) return;
  const src = e.source;
  if (!src || typeof src.url !== 'string' || !src.url.startsWith(SCOPE.href)) return;
  const d = e.data;
  if (d && typeof d === 'object' && d.type === 'activate') { self.skipWaiting(); return; }
  // 舊版問離線狀態或要下載：回答已經搬家，不再提供離線檔案
  e.ports?.[0]?.postMessage({ type: 'error', message: '網站已經搬家，這個網址不再提供離線版' });
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const n of await caches.keys()) if (n.startsWith(PREFIX)) await caches.delete(n);
    await self.registration.unregister();
  })());
});
