// 負責：離線快取。建置時由 vite.config.ts 把清單（每個檔案的完整 SHA-256 與大小）寫進來，輸出成 dist/sw.js。
// 原則：
// - 只回應清單裡的檔案，而且內容一定核對過完整 SHA-256。清單以外的東西（學生影像、報告、其他專案）永遠不進快取。
// - 同一版的 HTML、程式、模型綁在一起：網頁一律由「目前這一版的快取」提供，不會舊 HTML 配新程式。
// - 新版要把所有小檔都下載並核對成功才裝得起來；任何一個失敗，舊版繼續用（安全回復）。裝好之後也要等網頁同意才切換。
// - 快取名稱帶專案名稱與路徑。GitHub Pages 同一個網域下有別的專案時，互不影響，也不會清到別人的。
// 不負責：任何畫面與學生資料。
const BUILD = 'bdb8b8ab55';
const FILES = [{"url":"assets/__vite-browser-external-CRz_JkX-.js","hash":"f623aa2f0a9b8406d36b603d3332715d5c33ce604d2a66213c47a23846ef1792","size":130},{"url":"assets/__vite-browser-external-dHOYXvWo.js","hash":"b38148e5b82aac4ab1468ffc32846598b4d885976c06f3d4eff5c3e1f0d1184e","size":103},{"url":"assets/ballWorker-D7NJRYuS.js","hash":"5227ed7f748c9f52ca680fd45ef45883d0fd341503f9a308b4bb0c843f6a25fc","size":157819},{"url":"assets/index-CH_hx7G2.css","hash":"61f147276ec9f54cc43308a76617d1412c66fb8735da3ae937b5a965d6d53b04","size":38008},{"url":"assets/index-FM3Y4eBN.js","hash":"d5e5d6fb5eded7ffd89b857600588931c6908e30020120df0a82ef0bcde57d48","size":511084},{"url":"assets/replayWorker-BcV7vEU4.js","hash":"5070dc03acccc17ec98e390907bbee87436e65c8befbe085bf3f696d119ee33a","size":347},{"url":"assets/rolldown-runtime-Dl_DZoUm.js","hash":"7a1c0346b11423c38dcbc809c9d58e8fe4ec9729b5485a68ba43b83bcbff0a89","size":590},{"url":"assets/vision_wasm_module_internal-DJg7JrTW.js","hash":"d5db15b62479d05d3ac898718f332ac442bf65d36c8a07780871dbca37d6b416","size":118860},{"url":"assets/vision_wasm_module_internal-iDf8XU_k.js","hash":"d1557da25fbc4cc1208cca63d8132058e4f57867ee30076b851b4defdf95ec19","size":119265},{"url":"icon.svg","hash":"b6595ad93838d2b523535b0accd3cfffb6d4fa1df60f1737489c015f76373d34","size":238},{"url":"index.html","hash":"ef5ab6f87c421380d0b96b8f97df8cd0253b5fd807f0ad215cb4c10424d0498c","size":12269},{"url":"mediapipe/wasm/vision_wasm_module_internal.wasm","hash":"a269e84b12aefc93c9d6a4d62b01f41e5434a9fa941533bb8e75b1e3d1669e46","size":14665738},{"url":"models/efficientdet_lite0.tflite","hash":"0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb","size":4602795},{"url":"models/pose_landmarker_full.task","hash":"5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1","size":9398198},{"url":"models/pose_landmarker_lite.task","hash":"59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a","size":5777746},{"url":"worklets/pe-rec.js","hash":"c80c7250b2206f504573dc03a849e9d039d2f5a95401e32db8516380e41e0e29","size":629}]; // [{ url, hash（64 位十六進位）, size }]
const SCOPE = new URL(self.registration.scope);
const PREFIX = `pe-motion@${SCOPE.pathname}|`;
const APP = `${PREFIX}app|${BUILD}`; // 這一版的小檔
const BIG = `${PREFIX}big`; // 模型與 WASM：鍵帶內容雜湊，不同版本可以共用相同的檔案
const isBig = (f) => f.size > 1_000_000;
const abs = (u) => new URL(u, SCOPE).href;
const byUrl = new Map(FILES.map((f) => [abs(f.url), f]));
const key = (f) => (isBig(f) ? `${abs(f.url)}?sha256=${f.hash}` : abs(f.url));
const cacheOf = (f) => caches.open(isBig(f) ? BIG : APP);
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', wasm: 'application/wasm', json: 'application/json', svg: 'image/svg+xml' };

async function sha(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** 自己組回應：標頭只留需要的，不沿用伺服器給的 */
const respond = (f, buf) => new Response(buf, { headers: { 'content-type': TYPES[f.url.split('.').pop()] ?? 'application/octet-stream', 'content-length': String(buf.byteLength), 'x-content-type-options': 'nosniff' } });

/** 下載並核對；不對就略過瀏覽器快取再試一次，還是不對就丟例外 */
async function fetchVerified(f) {
  for (const cache of ['no-cache', 'reload']) {
    const res = await fetch(abs(f.url), { cache, credentials: 'omit', redirect: 'error' });
    if (!res.ok) throw new Error(`${f.url} 下載失敗（${res.status}）`);
    const buf = await res.arrayBuffer();
    if (buf.byteLength === f.size && (await sha(buf)) === f.hash) return buf;
  }
  throw Object.assign(new Error(`${f.url} 內容不符（網站可能剛更新，請幾分鐘後再試）`), { mismatch: true });
}
async function save(f, buf) { await (await cacheOf(f)).put(key(f), respond(f, buf)); }
/** 快取裡有沒有、內容對不對。壞掉的當場刪掉 */
async function intact(f) {
  const c = await cacheOf(f), hit = await c.match(key(f));
  if (!hit) return false;
  const ok = (await sha(await hit.arrayBuffer())) === f.hash;
  if (!ok) await c.delete(key(f));
  return ok;
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    try { await Promise.all(FILES.filter((f) => !isBig(f)).map(async (f) => save(f, await fetchVerified(f)))); }
    catch (err) { await caches.delete(APP); throw err; } // 裝到一半的不留
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const n of await caches.keys()) if (n.startsWith(PREFIX) && n !== APP && n !== BIG) await caches.delete(n);
    // v0.2 用的舊名稱（沒有帶路徑）。只刪自己用過的這兩種
    for (const n of await caches.keys()) if (/^pe-app-[0-9a-f]{10}$/.test(n) || n === 'pe-big') await caches.delete(n);
    const keep = new Set(FILES.filter(isBig).map(key)), big = await caches.open(BIG);
    for (const r of await big.keys()) if (!keep.has(r.url)) await big.delete(r);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== SCOPE.origin) { e.respondWith(Response.error()); return; }
  if (e.request.method !== 'GET' || !url.pathname.startsWith(SCOPE.pathname)) return;
  let f = byUrl.get(url.origin + url.pathname);
  if (e.request.mode === 'navigate') {
    if (url.pathname !== SCOPE.pathname && url.pathname !== `${SCOPE.pathname}index.html`) return; // 不是這個網頁：不攔
    f = byUrl.get(abs('index.html'));
  }
  if (!f) return;
  e.respondWith((async () => {
    const hit = await (await cacheOf(f)).match(key(f));
    if (hit) return hit;
    try {
      const buf = await fetchVerified(f); // 先核對才交出去
      await save(f, buf).catch(() => {}); // 空間不足：這次照用，只是不能離線
      return respond(f, buf);
    } catch (err) { return err.mismatch ? new Response(null, { status: 409 }) : Response.error(); } // 409：內容不對，網頁會說明「檔案不完整」
  })());
});

const ACTIONS = new Set(['status', 'download', 'activate', 'remove']);
self.addEventListener('message', (e) => {
  // 只理會自己這個網頁送來、格式正確的訊息
  const src = e.source, port = e.ports[0], d = e.data;
  if (e.origin && e.origin !== SCOPE.origin) return;
  if (!src || typeof src.url !== 'string' || !src.url.startsWith(SCOPE.href)) return;
  if (!d || typeof d !== 'object' || Object.keys(d).length !== 1 || !ACTIONS.has(d.type)) return;
  if (d.type === 'activate') { self.skipWaiting(); return; }
  if (!port) return;
  e.waitUntil((async () => {
    const status = async () => {
      const miss = [];
      for (const f of FILES) if (!(await intact(f))) miss.push(f);
      return { build: BUILD, files: FILES.length, missing: miss.length, totalBytes: FILES.reduce((s, f) => s + f.size, 0), missingBytes: miss.reduce((s, f) => s + f.size, 0), list: miss };
    };
    try {
      if (d.type === 'remove') for (const n of await caches.keys()) if (n.startsWith(PREFIX)) await caches.delete(n);
      if (d.type === 'download') {
        const { list, missingBytes } = await status();
        let done = 0;
        for (const f of list) { await save(f, await fetchVerified(f)); done += f.size; port.postMessage({ type: 'progress', done, total: missingBytes }); }
      }
      const { list: _l, ...s } = await status();
      port.postMessage({ type: 'status', ...s });
    } catch (err) { port.postMessage({ type: 'error', message: err instanceof Error ? err.message.slice(0, 200) : '下載失敗' }); }
  })());
});
