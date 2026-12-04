// 負責：說明裡的「沒有網路時」——照實顯示現在能不能離線，以及下載離線版。
// 不負責：判斷（offline/client.ts）。沒有全部下載並核對完成，不會說可以離線。
import { html, resetHtml, safeHttps, setHtml, type SafeHtml } from './html';
import { downloadOffline, offlineState, type OfflineState } from '../offline/client';

const mb = (b: number) => `${Math.max(1, Math.round(b / 1048576))} MB`;

export async function offlinePanel(el: HTMLElement): Promise<void> {
  const show = (st: OfflineState, err = '') => {
    if (st.kind === 'local') { resetHtml(el, html`<p><b>本機版：</b>程式和模型都在這台電腦上，不需要網路。</p>`); return; }
    if (st.kind === 'unsupported') { resetHtml(el, html`<p><b>不能離線使用。</b>這個瀏覽器（或無痕視窗）沒有提供離線快取，上課時要有網路。</p>`); return; }
    if (st.kind === 'ready') {
      resetHtml(el, html`<p><b>這台裝置可以離線使用。</b>${st.s.files} 個檔案（${mb(st.s.totalBytes)}）都下載並核對過了。</p><p class="note">清除瀏覽器資料，或很久沒打開（iPhone、iPad 約一週），系統可能會刪掉。沒有網路的場地，上課前先打開確認一次。</p>`);
      return;
    }
    resetHtml(el, html`<p><b>還不能離線使用。</b>還缺 ${st.s.missing} 個檔案（${mb(st.s.missingBytes)}）。</p>
      <div class="row"><button class="btn big" id="off-dl">下載離線版</button><span id="off-msg" class="note" role="status">${err}</span></div>`);
    const btn = el.querySelector<HTMLButtonElement>('#off-dl')!, msg = el.querySelector<HTMLElement>('#off-msg')!;
    btn.addEventListener('click', async () => {
      btn.disabled = true; msg.textContent = '下載中…';
      try { show(await downloadOffline((d, t) => { msg.textContent = `下載中 ${Math.round((d / t) * 100)}%`; })); }
      catch (e) { show(await offlineState(), `沒有下載完成：${e instanceof Error ? e.message : e}`); }
    });
  };
  resetHtml(el, html`<p class="note">檢查中…</p>`);
  show(await offlineState());
}
