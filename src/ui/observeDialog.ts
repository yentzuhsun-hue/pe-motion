// 負責：「老師觀察記錄」——不開相機的教學方式。老師用眼睛看，每一下按「做到了」或「待改善」，可以勾是哪一項待改善。
// 不開相機、不載入模型、不分析影像；紀錄標成「老師觀察」，不算進系統判定的合計與達成率，也不和系統結果並列比較。
// 適用：顯示卡或瀏覽器跑不動、學生或家長不同意入鏡、只想用這份動作要點上課。
// 不負責：寫進報告（app.ts 透過 host 處理）。
import { html, resetHtml } from './html';
import type { ActionDef } from '../rules/schema';
import { ICON } from './icons';

export interface ObserveHost {
  action: ActionDef;
  /** 顯示用：座號或暱稱 */
  who: string;
  target: number;
  add(verdict: 'achieved' | 'improve', failed: string[]): void;
  undo(): void;
  counts(): { n: number; achieved: number; improve: number };
  close(): void;
}

export function openObserve(dlg: HTMLDialogElement, h: ObserveHost): void {
  const a = h.action;
  const picked = new Set<string>();
  resetHtml(dlg, html`
    <div class="dlg-head"><h2>老師觀察記錄（不開相機）</h2><button id="o-close" class="btn primary">完成</button></div>
    <div class="dlg-body">
      <p class="note"><span data-icon>${ICON.lock}</span>不開相機、不分析影像。次數和結果是老師用眼睛看的，報告標成「老師觀察」，不算進系統判定，也不和系統結果比較。</p>
      <p class="o-who">學生：<b>${h.who}</b>　動作：<b>${a.name}</b>（目標 ${h.target} ${a.unit}）</p>
      <p id="o-count" class="o-count" role="status" aria-live="polite"></p>
      <div class="o-acts">
        <button id="o-ok" class="btn big primary">做到了 ＋1</button>
        <button id="o-bad" class="btn big">待改善 ＋1</button>
        <button id="o-undo" class="btn">撤銷上一下</button>
      </div>
      <section class="box">
        <h3>待改善的是哪裡？（按「待改善」之前先勾，可複選；不確定就不用勾）</h3>
        <div class="o-checks" role="group" aria-label="待改善項目">${a.checks.map((c) => html`<button class="chip" data-check="${c.id}" aria-pressed="false">${c.label}</button>`)}</div>
      </section>
      <details class="box"><summary>每一項要看什麼</summary>
        <ul class="o-cues">${a.checks.map((c) => html`<li><b>${c.label}</b>：${c.cue}</li>`)}</ul>
        ${a.viewHint ? html`<p class="note">看的位置：${a.viewHint}</p>` : ''}
      </details>
    </div>`);
  const count = dlg.querySelector<HTMLElement>('#o-count')!;
  const show = () => { const c = h.counts(); count.textContent = c.n ? `已記錄 ${c.n} ${a.unit}：做到了 ${c.achieved}、待改善 ${c.improve}` : '還沒有記錄'; (dlg.querySelector('#o-undo') as HTMLButtonElement).disabled = !c.n; };
  const clearPicks = () => { picked.clear(); dlg.querySelectorAll<HTMLButtonElement>('[data-check]').forEach((b) => b.setAttribute('aria-pressed', 'false')); };
  dlg.querySelectorAll<HTMLButtonElement>('[data-check]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.check!;
    if (picked.has(id)) picked.delete(id); else picked.add(id);
    b.setAttribute('aria-pressed', String(picked.has(id)));
  }));
  dlg.querySelector('#o-ok')!.addEventListener('click', () => { h.add('achieved', []); clearPicks(); show(); });
  dlg.querySelector('#o-bad')!.addEventListener('click', () => { h.add('improve', [...picked]); clearPicks(); show(); });
  dlg.querySelector('#o-undo')!.addEventListener('click', () => { h.undo(); show(); });
  dlg.querySelector('#o-close')!.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => h.close(), { once: true });
  show();
  dlg.showModal();
  dlg.querySelector<HTMLElement>('#o-ok')!.focus();
}
