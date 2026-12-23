// 負責：離線快取。建置時由 vite.config.ts 把清單（每個檔案的完整 SHA-256 與大小）和安全標頭寫進來，輸出成 dist/sw.js。
// 原則：
// - 只回應清單裡的檔案，而且「每一次」交出去之前都核對完整 SHA-256，包括從快取拿的（v0.3 以前快取命中就直接交出去）。
//   為什麼：Cache Storage 是整個網域共用的。GitHub Pages 上同一個帳號的其他專案、或任何能在這個網域執行程式的人，
//   都能改寫這裡的快取。唯一不會被改的是這支 sw.js 本身（瀏覽器更新它時不經過快取），所以雜湊清單寫在這裡。
// - 快取裡的內容核對不過：當場刪掉、重新下載並核對；重新下載也不對（或沒有網路）就回錯誤，絕不交出未核對的內容。
// - 回應的標頭由這裡重新組：內容型別＋和主機設定（deploy/headers.json）同一份安全標頭。
//   所以從快取、離線開啟時，安全政策和從主機直接拿的一樣；GitHub Pages 不能設標頭，第二次開啟起也會有這些標頭。
// - 同一版的 HTML、程式、模型綁在一起：網頁一律由「目前這一版的快取」提供，不會舊 HTML 配新程式。
// - 模型與 WASM 可以用「?sha256=內容雜湊」指名要哪一個版本：舊版網頁遇到新版 Service Worker 時，不會拿到別版的模型。
// - 新版要把所有小檔都下載並核對成功才裝得起來；任何一個失敗，舊版繼續用（安全回復）。裝好之後也要等網頁同意才切換。
// - 快取名稱帶專案名稱與路徑。GitHub Pages 同一個網域下有別的專案時，互不影響，也不會清到別人的。
// 不負責：任何畫面與學生資料。
const BUILD = 'b262eb63a9';
const FILES = [{"url":"assets/__vite-browser-external-CRz_JkX-.js","hash":"f623aa2f0a9b8406d36b603d3332715d5c33ce604d2a66213c47a23846ef1792","size":130},{"url":"assets/__vite-browser-external-dHOYXvWo.js","hash":"b38148e5b82aac4ab1468ffc32846598b4d885976c06f3d4eff5c3e1f0d1184e","size":103},{"url":"assets/ballWorker-DU-uZk5N.js","hash":"77e3b68b20fba3b1969b48c6264f3572742b1b8eb8709dbb23b399d5a99da3fd","size":158886},{"url":"assets/diag-DD18ZX55.css","hash":"25b68de4b2495da78e35a29224ecf4d124c574945e248e0b79589ef4cc84a4de","size":1290},{"url":"assets/diag-DWXGGeEZ.js","hash":"02e1043602549f8fbf1048f596472543c67666062c828044eb4d4c76dd3f11f2","size":8793},{"url":"assets/handWorker-BGIIH0E0.js","hash":"8692c430c9001aab815e5f3cf4a204aee6b3475a3933f0b1a4ca6f87ccb814f9","size":162541},{"url":"assets/main-dRmPTTs8.js","hash":"d85e257cdefcf2cb501164e42e4f620aaa2a2e2129015247234d5f3284dd3b91","size":463825},{"url":"assets/replayWorker-BcV7vEU4.js","hash":"5070dc03acccc17ec98e390907bbee87436e65c8befbe085bf3f696d119ee33a","size":347},{"url":"assets/rolldown-runtime-Dl_DZoUm.js","hash":"7a1c0346b11423c38dcbc809c9d58e8fe4ec9729b5485a68ba43b83bcbff0a89","size":590},{"url":"assets/settings-B9L9hpWA.js","hash":"a476f1e0b64701a80c2bc7bfe2eb4d178439f4818c61ff7ec20928c51f2e9c49","size":334248},{"url":"assets/settings-tNx4yjeP.css","hash":"bb965a59b0475ec51d46c317d37d4949fbc6f2804d39e09821fde75f7a397b72","size":82384},{"url":"assets/vision_wasm_module_internal-CC4UdWM6.js","hash":"2347252594f5c04faf4fcae9302524705cb8fa566c7459d47791608580357110","size":118868},{"url":"assets/vision_wasm_module_internal-iDf8XU_k.js","hash":"d1557da25fbc4cc1208cca63d8132058e4f57867ee30076b851b4defdf95ec19","size":119265},{"url":"diag.html","hash":"a51e522273a2a8e7439ff9c2e40212bbcfdfd3961f455075baa0bfac532ea995","size":1575},{"url":"icon.svg","hash":"b6595ad93838d2b523535b0accd3cfffb6d4fa1df60f1737489c015f76373d34","size":238},{"url":"index.html","hash":"6ff1a8bdf649c55658d7f9aa6d9a98c767ed9c971c119567aa55444d79011fb7","size":28576},{"url":"mediapipe/wasm/vision_wasm_module_internal.wasm","hash":"a269e84b12aefc93c9d6a4d62b01f41e5434a9fa941533bb8e75b1e3d1669e46","size":14665738},{"url":"models/efficientdet_lite0.tflite","hash":"0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb","size":4602795},{"url":"models/hand_landmarker.task","hash":"fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1","size":7819105},{"url":"models/pose_landmarker_full.task","hash":"5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1","size":9398198},{"url":"models/pose_landmarker_lite.task","hash":"59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a","size":5777746},{"url":"worklets/pe-rec.js","hash":"c80c7250b2206f504573dc03a849e9d039d2f5a95401e32db8516380e41e0e29","size":629}]; // [{ url, hash（64 位十六進位）, size }]
const HEADERS = {"Content-Security-Policy":"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self' blob:; img-src 'self' blob: data:; media-src 'self' blob: mediastream:; worker-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types pe-html pe-url; upgrade-insecure-requests","Permissions-Policy":"camera=(self), microphone=(self), autoplay=(self), accelerometer=(), bluetooth=(), display-capture=(), encrypted-media=(), fullscreen=(self), geolocation=(), gyroscope=(), hid=(), identity-credentials-get=(), idle-detection=(), local-fonts=(), magnetometer=(), midi=(), payment=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), web-share=(self), xr-spatial-tracking=()","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Resource-Policy":"same-origin","Strict-Transport-Security":"max-age=31536000; includeSubDomains"}; // deploy/headers.json（不含說明）
const SCOPE = new URL(self.registration.scope);
const PREFIX = `pe-motion@${SCOPE.pathname}|`;
const APP = `${PREFIX}app|${BUILD}`; // 這一版的小檔
const BIG = `${PREFIX}big`; // 模型與 WASM：鍵帶內容雜湊，不同版本可以共用相同的檔案
const isBig = (f) => f.size > 1_000_000;
const abs = (u) => new URL(u, SCOPE).href;
const byUrl = new Map(FILES.map((f) => [abs(f.url), f]));
const keyOf = (f, hash = f.hash) => (isBig(f) ? `${abs(f.url)}?sha256=${hash}` : abs(f.url));
const nameOf = (f) => (isBig(f) ? BIG : APP);
const cacheOf = (f) => caches.open(nameOf(f));
/** 只讀的時候用：caches.open 會順手建立空的快取，「全部刪除」之後查狀態就會把名稱建回來 */
const existing = async (f) => ((await caches.has(nameOf(f))) ? caches.open(nameOf(f)) : null);
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', wasm: 'application/wasm', json: 'application/json', svg: 'image/svg+xml' };
const HEX64 = /^[0-9a-f]{64}$/;

/** 「全部刪除」之後：這個 Service Worker 剩下的時間不再寫入任何快取（別的分頁正在下載也一樣），只直接從網路核對後交出 */
let removed = false;
/** 給測試與診斷頁看：這個 Service Worker 啟動後，在快取裡發現幾個被改過的檔案 */
let purged = 0;

async function sha(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const matches = async (buf, hash, size) => (size === undefined || buf.byteLength === size) && (await sha(buf)) === hash;

/** 自己組回應：內容型別、長度、安全標頭。不沿用快取或伺服器給的標頭（快取裡的可能被改過；伺服器的各家不同） */
function respond(f, buf) {
  const h = new Headers(HEADERS);
  h.set('content-type', TYPES[f.url.split('.').pop()] ?? 'application/octet-stream');
  h.set('content-length', String(buf.byteLength));
  h.set('x-content-type-options', 'nosniff');
  return new Response(buf, { headers: h });
}

/** 大檔案邊下載邊告訴網頁進度（只有數字，沒有內容）：整個檔案核對完才會交出去，網頁自己看不到下載到哪裡 */
async function tell(f, got) { for (const c of await self.clients.matchAll()) if (c.url.startsWith(SCOPE.href)) c.postMessage({ type: 'asset', url: f.url, got }); }
async function readAll(res, f) {
  if (!isBig(f) || !res.body) return res.arrayBuffer();
  const parts = [], r = res.body.getReader();
  let got = 0, last = 0;
  for (let x = await r.read(); !x.done; x = await r.read()) {
    parts.push(x.value); got += x.value.byteLength;
    if (Date.now() - last > 200) { last = Date.now(); void tell(f, got); }
  }
  return new Blob(parts).arrayBuffer();
}

/** 下載並核對；不對就略過瀏覽器快取再試一次，還是不對就丟例外 */
async function fetchVerified(f, hash = f.hash, size = f.size) {
  for (const cache of ['no-cache', 'reload']) {
    // 轉址只接受留在這個網站範圍內的（Cloudflare Pages 會把 /diag.html 轉到 /diag）；轉到別處一律不收。內容照樣核對雜湊
    const res = await fetch(abs(f.url), { cache, credentials: 'omit', redirect: 'follow' });
    if (res.redirected && !res.url.startsWith(SCOPE.href)) throw new Error(`${f.url} 被轉到網站外面，不下載`);
    if (!res.ok) throw new Error(`${f.url} 下載失敗（${res.status}）`);
    const buf = await readAll(res, f);
    if (await matches(buf, hash, size)) return buf;
  }
  throw Object.assign(new Error(`${f.url} 內容不符（網站可能剛更新，請幾分鐘後再試）`), { mismatch: true });
}
async function save(f, buf) { if (!removed) await (await cacheOf(f)).put(keyOf(f), respond(f, buf)); }

/** 快取裡存的回應應該有的標頭（和 respond() 組出來的一樣）。標頭被改過的也算壞掉 */
function headersOk(hit, f) {
  if (hit.headers.get('content-type') !== (TYPES[f.url.split('.').pop()] ?? 'application/octet-stream')) return false;
  for (const [k, v] of Object.entries(HEADERS)) if (hit.headers.get(k) !== v) return false;
  return true;
}

/**
 * 從快取拿，並核對內容與標頭。被改過的當場刪掉，回 null（呼叫的人會重新下載）。
 * 用複本核對，交出去的是快取原本的回應：瀏覽器可以直接從快取送給網頁，不用在 Service Worker 裡再複製一次。
 */
async function cached(f, hash = f.hash, size = f.size) {
  const c = await existing(f), k = keyOf(f, hash), hit = await c?.match(k);
  if (!c || !hit) return null;
  if (headersOk(hit, f) && (await matches(await hit.clone().arrayBuffer(), hash, size))) return hit;
  purged++;
  await c.delete(k);
  return null;
}

/**
 * 交出一個檔案（Response）：快取（核對過）→ 網路（核對過，順便補進快取）。
 * 同一個檔案同時有好幾個請求（例：兩個分頁同時載入模型）時只核對、只下載一次，各拿一份複本。
 * 核對結果不留到下一個請求：快取隨時可能被別的程式改掉，所以每次都重算（每次開模型才會用到一次，不是每一幀）。
 */
const inflight = new Map();
async function verified(f, hash = f.hash) {
  const k = keyOf(f, hash);
  if (!inflight.has(k)) {
    const size = hash === f.hash ? f.size : undefined; // 別版的模型只知道雜湊
    const p = (async () => {
      const hit = await cached(f, hash, size);
      if (hit) return hit;
      const buf = await fetchVerified(f, hash, size);
      if (hash === f.hash) await save(f, buf).catch(() => {}); // 空間不足：這次照用，只是不能離線。別版的不存
      return respond(f, buf);
    })().finally(() => inflight.delete(k));
    inflight.set(k, p);
  }
  return (await inflight.get(k)).clone();
}

/** 快取裡有沒有、內容對不對（給「能不能離線」用）。壞掉的當場刪掉 */
const intact = async (f) => { const r = await cached(f); await r?.body?.cancel(); return r !== null; };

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
    const keep = new Set(FILES.filter(isBig).map((f) => keyOf(f))), big = await caches.open(BIG);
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
  if (url.pathname === SCOPE.pathname) f = byUrl.get(abs('index.html')); // 網站根目錄 = index.html（不論是不是開網頁）
  // Cloudflare Pages 會把 /diag.html 轉到 /diag（去掉 .html）：開網頁時，沒有副檔名的網址也認得
  if (!f && e.request.mode === 'navigate' && !/\.[a-z0-9]+$/i.test(url.pathname)) f = byUrl.get(`${url.origin}${url.pathname}.html`);
  if (e.request.mode === 'navigate' && !(f && f.url.endsWith('.html'))) return; // 不是這個網站的網頁（index.html、diag.html）：不攔
  if (!f) return;
  // 指名內容雜湊（模型、WASM）：照指名的核對。格式不對的當成沒指名
  const want = url.searchParams.get('sha256');
  const hash = isBig(f) && want && HEX64.test(want) ? want : f.hash;
  e.respondWith((async () => {
    try { return await verified(f, hash); }
    catch (err) { return err.mismatch ? new Response(null, { status: 409, headers: HEADERS }) : Response.error(); } // 409：內容不對，網頁會說明「檔案不完整」
  })());
});

const ACTIONS = new Set(['status', 'download', 'activate', 'remove']);
let downloading = null; // 兩個分頁同時按「下載」：共用同一次下載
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
      return { build: BUILD, files: FILES.length, missing: miss.length, totalBytes: FILES.reduce((s, f) => s + f.size, 0), missingBytes: miss.reduce((s, f) => s + f.size, 0), purged, list: miss };
    };
    try {
      if (d.type === 'remove') { removed = true; for (const n of await caches.keys()) if (n.startsWith(PREFIX)) await caches.delete(n); }
      if (d.type === 'download' && !removed) {
        downloading ??= (async () => {
          const { list, missingBytes } = await status();
          let done = 0;
          for (const f of list) { await save(f, await fetchVerified(f)); done += f.size; port.postMessage({ type: 'progress', done, total: missingBytes }); }
        })().finally(() => { downloading = null; });
        await downloading;
      }
      const { list: _l, ...s } = await status();
      port.postMessage({ type: 'status', ...s });
    } catch (err) { port.postMessage({ type: 'error', message: err instanceof Error ? err.message.slice(0, 200) : '下載失敗' }); }
  })());
});
