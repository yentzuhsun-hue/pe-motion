// 負責：下載大檔案（模型、WASM）。第一條連線太慢時另開一條，誰先下載完就用誰。網頁（security/assets.ts）和 Service Worker 用同一份，
// 建置時由 vite.config.ts 把這個檔案的內容放進 dist/sw.js，所以這裡不能 import 別的檔案。
// 為什麼：2026-12-23 量正式網址（GitHub Pages），全新打開 18 次有 7 次第一條連線特別慢（兩個檔案共 20 MB，5 秒只收到 0.7～4.7 MB，一般 1.2～3.4 秒就下載完），
// 畫面停在「下載分析檔案… 42%」一分鐘以上。同時另開一條，7 次裡有 6 次 1.3～5.8 秒就下載完。
// 不負責：核對內容（呼叫的人核對）、重試。

/** 每秒看一次進度；第幾秒開始看、照目前速度還要等幾秒以上才另開一條、兩條一起跑幾秒後只留快的那一條 */
export const RACE = { tickMs: 1000, after: 3, slowSec: 5, compare: 4 };

/**
 * open：照給的選項發請求，狀態不對就丟例外。size：檔案大小（解壓縮之後），用來估還要多久；不知道時不另開。
 * 另開的那一條用不同的 credentials：瀏覽器會把「帶不帶 cookie」分成不同的連線（同一條連線再發一次一樣慢）。這個網站沒有用 cookie。
 * 只留快的那一條：網路本來就慢時（例：全班同時下載），不要一直多佔一倍的流量。
 */
export function raceBytes(open, { cache, size, onBytes }) {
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
