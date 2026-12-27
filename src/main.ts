// 負責：程式進入點，建立 App。被別的網頁用 iframe 包住時不啟動（減少被冒用介面、騙點的機會）。
// 不負責：任何邏輯。iframe 這一段只是減輕，不是真正的防護：真正要擋嵌入需要 HTTP 標頭 frame-ancestors，GitHub Pages 不能設（docs/DEPLOYMENT.md）。
import { registerOffline } from './offline/client';
import { App } from './ui/app';
import { html, setHtml } from './ui/html';
import { skipOpening, startOpening } from './ui/opening';
import { ensureStyles } from './ui/theme/ensureStyles';

const framed = (() => { try { return window.top !== window.self; } catch { return true; } })();
if (framed) setHtml(document.body, html`<main class="framed"><h1>PE MOTION</h1><p>這個網頁會用到相機，不能放在別的網頁裡面使用。</p><p><a class="btn big primary" href="${location.href.split('#')[0]}" target="_blank" rel="noopener noreferrer">在新分頁打開</a></p></main>`);
else void ensureStyles().then((ok) => {
  if (!ok) {
    setHtml(document.body, html`<main><h1>PE MOTION</h1><p>網頁沒有載入完整，可能是網路不穩。請檢查網路，再重新整理。</p><p><button id="btn-reload" type="button">重新整理</button></p></main>`);
    document.getElementById('btn-reload')!.addEventListener('click', () => location.reload());
    return;
  }
  const app = new App();
  // 只在開發伺服器：讓 console 能檢查畫面狀態（正式版不會有這行）
  if (import.meta.env.DEV) (globalThis as unknown as { __app: App }).__app = app;
  void app.init();
  startOpening(); // 首頁畫好之後：按任意鍵或點一下就看得到卡片
  void registerOffline({ idle: () => app.idle, offer: (apply) => app.offerUpdate(apply), blocked: () => app.updateBlocked(), stale: () => app.staleTab(), reloading: skipOpening });
});
