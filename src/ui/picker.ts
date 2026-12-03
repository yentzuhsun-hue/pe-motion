// 負責：動作選單——依運動分類分頁、以卡片呈現每個動作（名稱、一句說明、站位、計次或計秒）。
// 不負責：套用選擇（交給 app.ts 的 onPick）。

import { CATEGORIES, VIEW_LABEL, type ActionDef, type Category } from '../rules/schema';
import { CATEGORY_COLOR, ICON, SPORT_ICON } from './icons';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const categoryOf = (a: ActionDef): Category => a.category ?? '體能';

let lastTab: Category | '全部' = '全部';

export function openPicker(dlg: HTMLDialogElement, actions: ActionDef[], currentId: string, onPick: (id: string) => void): void {
  const cats = CATEGORIES.filter((c) => actions.some((a) => categoryOf(a) === c));

  const render = () => {
    const list = actions.filter((a) => lastTab === '全部' || categoryOf(a) === lastTab);
    dlg.innerHTML = `
    <div class="dlg-head">
      <div class="tabs" role="tablist">
        <button class="tab" role="tab" data-tab="全部" aria-selected="${lastTab === '全部'}" style="--c:var(--text)">全部</button>
        ${cats.map((c) => `<button class="tab" role="tab" data-tab="${c}" aria-selected="${lastTab === c}" style="--c:${CATEGORY_COLOR[c]}"><span class="sport">${SPORT_ICON[c]}</span>${c}</button>`).join('')}
      </div>
      <button class="btn ghost icon-only" id="pk-close" aria-label="關閉"><span data-icon>${ICON.close}</span></button>
    </div>
    <div class="dlg-body">
      <div class="grid-cards">
        ${list.map((a) => {
          const c = categoryOf(a);
          return `<button class="a-card ${a.id === currentId ? 'current' : ''}" data-id="${esc(a.id)}" style="--c:${CATEGORY_COLOR[c]}">
            <div class="top"><span class="sport">${SPORT_ICON[c]}</span><span class="cat">${c}</span></div>
            <div class="nm">${esc(a.name)}</div>
            <div class="sm">${esc(a.summary ?? a.viewHint)}</div>
            <div class="tags"><span>${VIEW_LABEL[a.view]}站位</span><span>${a.unit === '秒' ? '計秒' : '計次'}</span><span>${a.needs?.objects?.includes('ball') ? '會看球' : '只看身體'}</span>${a.science && a.science.validation.level !== 'none' ? '' : '<span>門檻未驗證</span>'}</div>
          </button>`;
        }).join('')}
      </div>
    </div>`;
    dlg.querySelector('#pk-close')!.addEventListener('click', () => dlg.close());
    dlg.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.addEventListener('click', () => {
      lastTab = b.dataset.tab as Category | '全部';
      render();
    }));
    dlg.querySelectorAll<HTMLButtonElement>('.a-card').forEach((b) => b.addEventListener('click', () => {
      dlg.close();
      onPick(b.dataset.id!);
    }));
    (dlg.querySelector<HTMLElement>('.a-card.current') ?? dlg.querySelector<HTMLElement>('.a-card'))?.focus();
  };

  render();
  dlg.showModal();
}
