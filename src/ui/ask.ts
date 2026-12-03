// 負責：畫面內的確認對話框（取代瀏覽器的 confirm：按鈕夠大、文字說清楚會發生什麼）。
// 不負責：決定什麼時候要問。按 Esc 或點「返回」= 最安全的選擇（什麼都不做）。
export interface Choice<T extends string> { id: T; label: string; tone?: 'primary' | 'danger' }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function ask<T extends string>(title: string, body: string, choices: Choice<T>[], cancelLabel = '返回'): Promise<T | null> {
  const dlg = document.getElementById('ask-dialog') as HTMLDialogElement;
  if (dlg.open) dlg.close();
  dlg.innerHTML = `<div class="ask"><h2 id="ask-title">${esc(title)}</h2><p>${esc(body)}</p>
    <div class="ask-actions">${choices.map((c) => `<button class="btn big ${c.tone ?? ''}" data-id="${c.id}">${esc(c.label)}</button>`).join('')}
    <button class="btn big" data-id="">${esc(cancelLabel)}</button></div></div>`;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: T | null) => { if (done) return; done = true; if (dlg.open) dlg.close(); resolve(v); };
    dlg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => finish((b.dataset.id || null) as T | null)));
    dlg.addEventListener('close', () => finish(null), { once: true });
    dlg.showModal();
    // 預設焦點放在「返回」，按到 Enter 也不會刪東西
    dlg.querySelector<HTMLButtonElement>('button[data-id=""]')?.focus();
  });
}
