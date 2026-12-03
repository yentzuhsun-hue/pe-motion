// 負責：離線快取。建置時由 vite.config.ts 把 __BUILD__、__FILES__ 換成這一版的檔案清單（含雜湊與大小），輸出成 dist/sw.js。
// - 程式本體（小檔）安裝時就存；模型與 wasm（大檔，約 45 MB）用到時存，或老師按「下載離線版」一次下載並核對。
// - 只有清單上每個檔案都在快取裡，才算「可以離線使用」（見 client.ts）。
// - 擋掉所有連到其他網站的請求（和 index.html 的 CSP 互相補強）。
// 不負責：任何畫面與學生資料。這裡只存程式檔案，不會存影像、紀錄。
const BUILD = '15fd80a4e9';
const FILES = [{"url":"assets/ballWorker-VcDAlEO-.js","hash":"79214d23fb6ec2fe","size":155433},{"url":"assets/index-De0N4W_Z.js","hash":"3aa8384f3369c722","size":466277},{"url":"assets/index-DgyK3kft.css","hash":"b73ab1f7510fc603","size":35402},{"url":"assets/replayWorker-BcV7vEU4.js","hash":"5070dc03acccc17e","size":347},{"url":"index.html","hash":"0f8d8072725320a8","size":11269},{"url":"mediapipe/wasm/vision_wasm_internal.js","hash":"2aa5fd3fdd3d8208","size":336624},{"url":"mediapipe/wasm/vision_wasm_internal.wasm","hash":"225bc06c0f51a9cf","size":14665716},{"url":"mediapipe/wasm/vision_wasm_module_internal.js","hash":"d299962494903617","size":336662},{"url":"mediapipe/wasm/vision_wasm_module_internal.wasm","hash":"a269e84b12aefc93","size":14665738},{"url":"models/efficientdet_lite0.tflite","hash":"0720bf247bd76e65","size":4602795},{"url":"models/pose_landmarker_full.task","hash":"4eaa5eb7a9836522","size":9398198},{"url":"models/pose_landmarker_lite.task","hash":"59929e1d1ee95287","size":5777746},{"url":"worklets/pe-rec.js","hash":"c80c7250b2206f50","size":629}]; // [{ url, hash, size }]
const APP = `pe-app-${BUILD}`, BIG = 'pe-big';
const isBig = (f) => f.size > 1_000_000;
const abs = (u) => new URL(u, self.registration.scope).href;
const byUrl = new Map(FILES.map((f) => [abs(f.url), f]));
const key = (f) => (isBig(f) ? `${abs(f.url)}?h=${f.hash}` : abs(f.url));
const cacheOf = (f) => caches.open(isBig(f) ? BIG : APP);

async function sha(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** 下載一個檔案，雜湊相符才存 */
async function fetchVerified(f) {
  const res = await fetch(abs(f.url), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${f.url} ${res.status}`);
  const buf = await res.arrayBuffer();
  if ((await sha(buf)) !== f.hash) throw new Error(`${f.url} 內容不符（可能剛更新，請重新整理）`);
  const c = await cacheOf(f);
  await c.put(key(f), new Response(buf, { headers: res.headers }));
}
async function has(f) { return !!(await (await cacheOf(f)).match(key(f))); }

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all(FILES.filter((f) => !isBig(f)).map(fetchVerified)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const n of await caches.keys()) if (n.startsWith('pe-app-') && n !== APP) await caches.delete(n);
    const keep = new Set(FILES.filter(isBig).map(key));
    const big = await caches.open(BIG);
    for (const r of await big.keys()) if (!keep.has(r.url)) await big.delete(r);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) { e.respondWith(Response.error()); return; }
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate') {
    // 有網路用最新的；4 秒沒回應或離線就用快取
    e.respondWith((async () => {
      const cached = async () => (await (await caches.open(APP)).match(abs('index.html'))) ?? Response.error();
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 4000);
      try { const r = await fetch(e.request, { signal: ctl.signal }); return r.ok ? r : await cached(); }
      catch { return cached(); } finally { clearTimeout(timer); }
    })());
    return;
  }
  const f = byUrl.get(url.origin + url.pathname);
  if (!f) return;
  e.respondWith((async () => {
    const c = await cacheOf(f);
    const hit = await c.match(key(f));
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok && res.status === 200 && isBig(f)) {
      const copy = res.clone();
      e.waitUntil(copy.arrayBuffer().then(async (b) => { if ((await sha(b)) === f.hash) await c.put(key(f), new Response(b, { headers: res.headers })); }).catch(() => {}));
    }
    return res;
  })());
});

self.addEventListener('message', (e) => {
  const port = e.ports[0];
  if (!port) return;
  e.waitUntil((async () => {
    const status = async () => {
      const miss = [];
      for (const f of FILES) if (!(await has(f))) miss.push(f);
      return { build: BUILD, files: FILES.length, missing: miss.length, totalBytes: FILES.reduce((s, f) => s + f.size, 0), missingBytes: miss.reduce((s, f) => s + f.size, 0), list: miss };
    };
    try {
      if (e.data.type === 'download') {
        const { list, missingBytes } = await status();
        let done = 0;
        for (const f of list) { await fetchVerified(f); done += f.size; port.postMessage({ type: 'progress', done, total: missingBytes }); }
      } else if (e.data.type === 'clear') await caches.delete(BIG);
      const { list: _l, ...s } = await status();
      port.postMessage({ type: 'status', ...s });
    } catch (err) { port.postMessage({ type: 'error', message: String(err && err.message || err) }); }
  })());
});
