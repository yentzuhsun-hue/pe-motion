// 負責：畫面內的確認對話框（取代瀏覽器的 confirm：按鈕夠大、文字說清楚會發生什麼）。
// 不負責：決定什麼時候要問。按 Esc 或點「返回」= 最安全的選擇（什麼都不做）。
import { html, resetHtml } from './html';
export interface Choice<T extends string> { id: T; label: string; tone?: 'primary' | 'danger' }


export function ask<T extends string>(title: string, body: string, choices: Choice<T>[], cancelLabel = '返回'): Promise<T | null> {
  const dlg = document.getElementById('ask-dialog') as HTMLDialogElement;
  if (dlg.open) dlg.close();
  resetHtml(dlg, html`<div class="ask"><h2 id="ask-title">${title}</h2>${body.split('\n').map((x) => html`<p>${x}</p>`)}
    <div class="ask-actions">${choices.map((c) => html`<button class="btn big ${c.tone ?? ''}" data-id="${c.id}">${c.label}</button>`)}
    <button class="btn big" data-id="">${cancelLabel}</button></div></div>`);
  return new Promise((resolve) => {
    let done = false;
    // close 事件是晚一拍才來的：上一個問題關掉的事件，可能在這一個已經打開之後才到，那時候不能算是關掉這一個
    const onClose = () => { if (!dlg.open) finish(null); };
    const finish = (v: T | null) => { if (done) return; done = true; dlg.removeEventListener('close', onClose); if (dlg.open) dlg.close(); resolve(v); };
    dlg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => finish((b.dataset.id || null) as T | null)));
    dlg.addEventListener('close', onClose);
    dlg.showModal();
    // 預設焦點放在「返回」，按到 Enter 也不會刪東西
    dlg.querySelector<HTMLButtonElement>('button[data-id=""]')?.focus();
  });
}
