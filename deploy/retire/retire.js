// 舊網址退場頁。負責：告訴老師新網址；清掉這個網址的 Service Worker 與離線快取；
// 讓老師自己決定要不要清掉這台裝置在舊網址存的資料（只清 pe-motion. 開頭的項目，不動同網域別的專案）。
// 不負責：搬資料。新網址是不同來源，資料本來就分開；這一頁不會把任何東西送到新網址。
const scope = new URL('./', location.href);
const PREFIX = `pe-motion@${scope.pathname}|`;
const $ = (id) => document.getElementById(id);
const mine = (s) => { const out = []; try { for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k && k.startsWith('pe-motion.')) out.push(k); } } catch { /* 瀏覽器不給用 */ } return out; };

async function cleanOffline() {
  try {
    for (const r of await navigator.serviceWorker?.getRegistrations?.() ?? []) if (r.scope.startsWith(scope.href)) await r.unregister();
    for (const n of await caches.keys()) if (n.startsWith(PREFIX)) await caches.delete(n);
    $('sw').textContent = '這個舊網址的離線版已經移除。';
  } catch { $('sw').textContent = '沒辦法確認離線版有沒有移除（瀏覽器不給用）。'; }
}

function showData() {
  const n = mine(localStorage).length + mine(sessionStorage).length;
  $('data-count').textContent = n ? `這台裝置在舊網址還存有 ${n} 項資料（設定、班級名單或座號、上課紀錄）。` : '這台裝置在舊網址沒有存資料。';
  $('clear').hidden = !n;
  $('confirm').hidden = true;
}

$('clear').addEventListener('click', () => { $('confirm').hidden = false; $('clear').hidden = true; $('yes').focus(); });
$('no').addEventListener('click', showData);
$('yes').addEventListener('click', () => {
  for (const s of [localStorage, sessionStorage]) for (const k of mine(s)) s.removeItem(k);
  showData();
  $('data-count').textContent = '已經清除這台裝置在舊網址的資料。';
});

showData();
cleanOffline();
