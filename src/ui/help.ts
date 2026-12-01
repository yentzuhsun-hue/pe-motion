// 負責：右上角「?」——快捷鍵、隱私說明、開關老師細節。內容刻意精簡，不放整段教學。
// 不負責：任何設定的儲存（設定在 settingsDialog.ts）。

import { ICON } from './icons';

export interface HelpOptions {
  handed: boolean;
  detailOpen: boolean;
  onToggleDetail: () => void;
}

export function openHelp(dlg: HTMLDialogElement, o: HelpOptions): void {
  const keys: [string, string][] = [
    ['空白', '開始 / 暫停 / 下一組'],
    ['R', '重設這組'],
    ['N', '下一位'],
    ['V', '延遲畫面（看幾秒前的自己）'],
    ['P', '慢動作重看上一次'],
    ['A', '選動作'],
    ...(o.handed ? [['H', '換手'] as [string, string]] : []),
    ['S', '看扣分（每組結束時）'],
    ['D', '老師細節'],
  ];
  dlg.innerHTML = `
  <div class="dlg-head"><h2>說明</h2><button class="btn ghost" id="h-close" aria-label="關閉"><span data-icon>${ICON.close}</span></button></div>
  <div class="dlg-body">
    <div class="keys-list">${keys.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div>
    <div class="row"><button class="btn" id="h-detail">${o.detailOpen ? '收起細節' : '顯示細節'}</button></div>
    <p class="note">畫面只在這台裝置處理，不上傳、不存影片、不辨識身分。延遲重播只把最近幾秒的畫面暫存在記憶體，不寫入、不上傳，換下一位或切到別的分頁就清掉。報告只用班級座號或暱稱，不存姓名。結果是學習參考，不是評分依據。</p>
  </div>`;
  dlg.querySelector('#h-close')!.addEventListener('click', () => dlg.close());
  dlg.querySelector('#h-detail')!.addEventListener('click', () => { o.onToggleDetail(); dlg.close(); });
  dlg.showModal();
}
