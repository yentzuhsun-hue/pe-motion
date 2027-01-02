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
const BUILD = '38a23e7996';
const FILES = [{"url":"assets/__vite-browser-external-CRz_JkX-.js","hash":"f623aa2f0a9b8406d36b603d3332715d5c33ce604d2a66213c47a23846ef1792","size":130},{"url":"assets/__vite-browser-external-dHOYXvWo.js","hash":"b38148e5b82aac4ab1468ffc32846598b4d885976c06f3d4eff5c3e1f0d1184e","size":103},{"url":"assets/ballWorker-YGPsB45g.js","hash":"83e5f00a0ff763267799846d65ec1851ac63923950d9c2502e807af9a2078dc5","size":164289},{"url":"assets/diag-BV6WIE_f.js","hash":"56f7b5882608116b20b41575c952c29faebf2ddd5c5f52b57e0b71955b054ef3","size":8846},{"url":"assets/diag-Db1I4hlL.css","hash":"50c17b9d98978348d6ca8b529982dae46b0e073168fb210f12066f2c3b219701","size":1293},{"url":"assets/handWorker-BKrGcXeY.js","hash":"b3a08354b0d63a88d6f1488f03ec83e37c70f864349fff82ac721aa938375233","size":164093},{"url":"assets/main-CH26XhtL.js","hash":"381e6db2e4fa9bdc2790c08770b47e798b1fb5be656b3e7e7441b211d87d1a67","size":544358},{"url":"assets/replayWorker-BcV7vEU4.js","hash":"5070dc03acccc17ec98e390907bbee87436e65c8befbe085bf3f696d119ee33a","size":347},{"url":"assets/rolldown-runtime-Dl_DZoUm.js","hash":"7a1c0346b11423c38dcbc809c9d58e8fe4ec9729b5485a68ba43b83bcbff0a89","size":590},{"url":"assets/settings-BuKn5tBM.js","hash":"0905176068c96af4612f1a26f057ef1ada0d091842e759aaed06ba58f3df225e","size":393210},{"url":"assets/settings-D2U-D1ZS.css","hash":"199833256aefbc05eb7f6f4ccc955a1e81994bf22d6873f761f75e9975e9938d","size":96207},{"url":"assets/vision_wasm_module_internal-BYXoAhSf.js","hash":"cd600f719028c3f85dc1d83ffcdd65bd4284be39139e7995e806d8a1e18d3f4a","size":118869},{"url":"assets/vision_wasm_module_internal-iDf8XU_k.js","hash":"d1557da25fbc4cc1208cca63d8132058e4f57867ee30076b851b4defdf95ec19","size":119265},{"url":"brand/alt/logo-spike-dark.svg","hash":"3df893e965db0cae05ab35541eabe2e71eaae407e96cadf8545657087f93d61f","size":61188},{"url":"brand/alt/logo-spike-light.svg","hash":"fa1bf7f52da73f91e2269d80b1f9526f85eb7557aeab6ac09fd801c0bebba9a7","size":61052},{"url":"brand/card-layup.svg","hash":"1985404766cc559880808de6c23b561b60883ec2d743cd75a88470f78ddb9103","size":50211},{"url":"brand/card-smash.svg","hash":"7c53ff194aff548579298ed1eeda504c4480cbe604896661b4e2c619d61e5f73","size":52782},{"url":"brand/card-spike.svg","hash":"21fe97d8e3d5653a0d8ccffb857b2facb57fec00ed7ed132fd013652a77e39a9","size":58786},{"url":"brand/card-sprint.svg","hash":"b36dbc5c75c57a8bc4e702b4bb561edbd74401e386925f4454dd41ccda83cde8","size":52252},{"url":"brand/favicon-32.png","hash":"956231ea62a35b8a06b824931a7b18e01bbaa18faa150a867da60ec9339f143c","size":1747},{"url":"brand/favicon.svg","hash":"48d40d310ae3bc1a459844f3e987e6de1fc9c41e52c3cfdb7e39086084034d31","size":8205},{"url":"brand/logo-dark.svg","hash":"482c3f96c1a096abcf5ed6c14ce880f1af52887c20c44f9b9a8502e5ff4329df","size":54656},{"url":"brand/logo-light.png","hash":"4727404e3d0e46e8a2774e9f8121cfa47b50e4b4c11396ef72fcdd6b299fc953","size":78641},{"url":"brand/logo-light.svg","hash":"9b843096604bfd6295f3493499ac17754d94634c4ec4eb9936bcfddc1c8b81e8","size":54520},{"url":"brand/moves/basketball_defense.svg","hash":"ae72b777ce0db3c4560cfeec39f0351d94cb140cb1ff2b5654dc4ce91afeaceb","size":37946},{"url":"brand/moves/basketball_shot.svg","hash":"898c980c899d3fc92d3e16dc55c4fe5fd3491cee7a828730a8e2c1213d454319","size":34469},{"url":"brand/moves/bb_dribble.svg","hash":"35e67afbc074e232b3eca53b974496bdf9a4cc391360878a242d0cc34b198357","size":34429},{"url":"brand/moves/bd_clear.svg","hash":"87d3d08b7dcabade81d87b0adf1d74e5818c035ad793b2f71b8363b4bd6e2e5c","size":39806},{"url":"brand/moves/bd_ready.svg","hash":"961f740543413f98fb718d70543351930fb091a75281db3d64d53e8aaa61b874","size":35470},{"url":"brand/moves/bs_pitch.svg","hash":"ea5bd7205603c3cdcdcb7c9584bfe45d0d2f62ea70d367bd7bb596b37a656b64","size":35487},{"url":"brand/moves/kinetic_chain.svg","hash":"b76a9c7049ce46f9e76ead847fed0423ee5240fa9b08805c9489c712b29b32e5","size":42951},{"url":"brand/moves/lunge.svg","hash":"3feacb6b98ee16588dd63d316f1547f22c5ec739daf5393df084531c79a4523e","size":33426},{"url":"brand/moves/plank.svg","hash":"ad44a1fcd8ea5714ee787ee0ea040b98cd515c29b1c42bdfd5cb627a25adf69a","size":32321},{"url":"brand/moves/pushup.svg","hash":"e110fa208717b0f175e350ee5a394233eaf210f2cfea39286c588ff51ef4ae53","size":32180},{"url":"brand/moves/relay_downsweep.svg","hash":"758cfbca9be9caa9778b6b6b1713d50f1f25ee594da968cbb6492c0867f4dc2f","size":69801},{"url":"brand/moves/relay_upsweep.svg","hash":"5813c47da80410a1fc14fd06ae8ba74e5540e20458e0426eb4ab2675d90a3c1d","size":69833},{"url":"brand/moves/squat.svg","hash":"ff952ebcc2d00ac903e4b78ef4d68d708df1e606d965a4afbd5b5460fb7a857a","size":33645},{"url":"brand/moves/tt_forehand.svg","hash":"ab06afc59004380f8bfdd92ff47799166a75598f585848557c9daa4c7b90f1da","size":36111},{"url":"brand/moves/tt_ready.svg","hash":"c999fc1b05085e8a7098f0c6feec376f71e7830002dc635a2a873f05c2b7d27c","size":34922},{"url":"brand/moves/twist_hips.svg","hash":"8dd65808c60327c76d17b9ea9f933ac60fc20a1e258a3e61e8825f37b612ce48","size":38836},{"url":"brand/moves/twist_shoulders.svg","hash":"ab250243b83fe62dea9fc9b398a22efa91d78b2d71d44c8c8b778d649b22aa47","size":39675},{"url":"brand/moves/vb_approach_front.svg","hash":"8aaa00c51115f4b7e6e2cc91e83540f0c99a76e67586af8f7cebb8ec70d52fc4","size":35624},{"url":"brand/moves/vb_approach_side.svg","hash":"01bbce93113e1b401d59ca8aea3259d0078bc94e0b352067d8548f9dd2939700","size":34441},{"url":"brand/moves/vb_serve_over.svg","hash":"d3bc7ba46adcce0a26c48e867d9fd73f68113da661135ebe2ba34d5e44a01e74","size":35096},{"url":"brand/moves/vb_serve_under.svg","hash":"b001bb41660349d4c1b241629f11a29a12daa50014060a54b05f0dedf66cfad3","size":35985},{"url":"brand/moves/vb_set_height.svg","hash":"4e04fdc515a9daec003d0592a898f682f1fa4b765f49ff48bbcff5f02e71cd43","size":36381},{"url":"brand/moves/vertical_jump.svg","hash":"79e5601076d1d1882bec3b10f80e4a79a0d4a3e90815093183c8b0fbb35d73da","size":35341},{"url":"brand/moves/volleyball_bump.svg","hash":"168ab9593351dbe8ea067d7714afe81d73227dd9fbff3d2c35e200914e30522b","size":32326},{"url":"brand/moves/volleyball_set.svg","hash":"897dab2cebdbab1609a869753a458529b219636d69d8447b4c8903be4db32aa9","size":37105},{"url":"diag.html","hash":"60fe89be02c1d2286b354453362c99c90ceace03163aa6e7d4ac8187ca8d730f","size":1972},{"url":"index.html","hash":"509ac43db6dd91e230145c24e68e3f7ad56ab111d5a33d2a860e250d270088d3","size":31576},{"url":"manifest.webmanifest","hash":"020cd97ed59bfa0d75e5c45414e0fe4eb6fbea3b741635c8f8377ef51638bf5e","size":521},{"url":"mediapipe/wasm/vision_wasm_module_internal.wasm","hash":"a269e84b12aefc93c9d6a4d62b01f41e5434a9fa941533bb8e75b1e3d1669e46","size":14665738},{"url":"models/efficientdet_lite0.tflite","hash":"0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb","size":4602795},{"url":"models/hand_landmarker.task","hash":"fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1","size":7819105},{"url":"models/pose_landmarker_full.task","hash":"5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1","size":9398198},{"url":"models/pose_landmarker_lite.task","hash":"59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a","size":5777746},{"url":"worklets/pe-rec.js","hash":"c80c7250b2206f504573dc03a849e9d039d2f5a95401e32db8516380e41e0e29","size":629}]; // [{ url, hash（64 位十六進位）, size }]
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
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', wasm: 'application/wasm', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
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
// 負責：下載大檔案（模型、WASM）。第一條連線太慢時另開一條，誰先下載完就用誰。網頁（security/assets.ts）和 Service Worker 用同一份，
// 建置時由 vite.config.ts 把這個檔案的內容放進 dist/sw.js，所以這裡不能 import 別的檔案。
// 為什麼：2026-12-23 量正式網址（GitHub Pages），全新打開 18 次有 7 次第一條連線特別慢（兩個檔案共 20 MB，5 秒只收到 0.7～4.7 MB，一般 1.2～3.4 秒就下載完），
// 畫面停在「下載分析檔案… 42%」一分鐘以上。同時另開一條，7 次裡有 6 次 1.3～5.8 秒就下載完。
// 不負責：核對內容（呼叫的人核對）、重試。

/** 每秒看一次進度；第幾秒開始看、照目前速度還要等幾秒以上才另開一條、兩條一起跑幾秒後只留快的那一條 */
const RACE = { tickMs: 1000, after: 3, slowSec: 5, compare: 4 };

/**
 * open：照給的選項發請求，狀態不對就丟例外。size：檔案大小（解壓縮之後），用來估還要多久；不知道時不另開。
 * 另開的那一條用不同的 credentials：瀏覽器會把「帶不帶 cookie」分成不同的連線（同一條連線再發一次一樣慢）。這個網站沒有用 cookie。
 * 只留快的那一條：網路本來就慢時（例：全班同時下載），不要一直多佔一倍的流量。
 */
function raceBytes(open, { cache, size, onBytes }) {
  return new Promise((resolve, reject) => {
    const runs = [];
    let best = 0, over = false, timer = 0;
    const finish = () => { over = true; clearInterval(timer); for (const r of runs) r.stop(); };
    const start = (credentials, mode) => {
      const ac = new AbortController(), run = { got: 0, seen: [0], dead: false, stop() { run.dead = true; ac.abort(); } };
      runs.push(run);
      (async () => {
        const res = await open({ credentials, cache: mode, signal: ac.signal });
        if (!res.body) return res.arrayBuffer();
        const parts = [], r = res.body.getReader();
        for (let x = await r.read(); !x.done; x = await r.read()) {
          parts.push(x.value); run.got += x.value.byteLength;
          if (!over && run.got > best) { best = run.got; onBytes?.(best); }
        }
        return new Blob(parts).arrayBuffer();
      })().then((buf) => { if (!over) { finish(); resolve(buf); } }, (err) => {
        run.dead = true;
        if (!over && runs.every((q) => q.dead)) { finish(); reject(err); }
      });
    };
    // 照最近 3 秒的速度，還要幾秒
    const left = (r) => { const n = r.seen.length - 1, k = Math.min(n, 3), v = (r.got - r.seen[n - k]) / k; return v > 0 ? (size - r.got) / v : Infinity; };
    timer = setInterval(() => {
      for (const r of runs) r.seen.push(r.got);
      const [a, b] = runs;
      if (!b) { if (size > 0 && a.seen.length > RACE.after && left(a) > RACE.slowSec) start('same-origin', 'reload'); return; }
      if (b.seen.length <= RACE.compare) return;
      clearInterval(timer);
      if (!a.dead && !b.dead) (left(b) < left(a) ? a : b).stop();
    }, RACE.tickMs);
    start('omit', cache);
  });
}


/** 轉址只接受留在這個網站範圍內的（Cloudflare Pages 會把 /diag.html 轉到 /diag）；轉到別處一律不收。內容照樣核對雜湊 */
async function openFile(f, o) {
  const res = await fetch(abs(f.url), { credentials: 'omit', redirect: 'follow', ...o });
  if (res.redirected && !res.url.startsWith(SCOPE.href)) throw new Error(`${f.url} 被轉到網站外面，不下載`);
  if (!res.ok) throw new Error(`${f.url} 下載失敗（${res.status}）`);
  return res;
}
/** 下載並核對；不對就略過瀏覽器快取再試一次，還是不對就丟例外 */
async function fetchVerified(f, hash = f.hash, size = f.size) {
  for (const cache of ['no-cache', 'reload']) {
    let last = 0;
    const onBytes = (got) => { if (Date.now() - last > 200) { last = Date.now(); void tell(f, got); } };
    const buf = isBig(f) ? await raceBytes((o) => openFile(f, o), { cache, size: f.size, onBytes }) : await (await openFile(f, { cache })).arrayBuffer();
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
