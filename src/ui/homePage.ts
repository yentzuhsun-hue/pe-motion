// 負責：首頁的「常用動作」：收藏在前、再來是最近用過，最多 6 個；按了直接到練習設定（預設值都帶好，再按一下就開相機）。
// 不負責：首頁的三個入口（index.html 固定寫好）、套用動作（交給 app.ts）。
import { html, resetHtml } from './html';
import { actionIcon } from './actionIcon';
import { CATEGORY_COLOR, ICON, SPORT_ICON } from './icons';
import { categoryOf, LEVEL_SHORT, levelOf } from './picker';
import { VIEW_LABEL, type ActionDef } from '../rules/schema';

export interface HomeState { actions: ActionDef[]; favorites: string[]; recent: string[]; currentId: string }

/** 收藏優先，其次最近用過；都沒有時放目前選的動作 */
export function quickIds(s: HomeState): string[] {
  const known = new Set(s.actions.map((a) => a.id));
  const ids = [...new Set([...s.favorites, ...s.recent, s.currentId])].filter((id) => known.has(id));
  return ids.slice(0, 6);
}

export function renderHome(el: HTMLElement, s: HomeState, onPick: (id: string) => void, onAll: () => void): void {
  const byId = new Map(s.actions.map((a) => [a.id, a]));
  const fav = new Set(s.favorites);
  const items = quickIds(s).map((id) => byId.get(id)!);
  resetHtml(el, html`${items.map((a) => {
    const c = categoryOf(a), lv = levelOf(a), fig = actionIcon(a.id);
    return html`<button class="quick" data-quick="${a.id}" data-css="--c:${CATEGORY_COLOR[c]}">
      <span class="sport${fig ? ' fig' : ''}">${fig ?? SPORT_ICON[c]}</span>
      <span class="q-text"><b>${a.name}${fav.has(a.id) ? html`<span class="q-star" aria-label="收藏">★</span>` : ''}</b><small>${VIEW_LABEL[a.view]}拍・${LEVEL_SHORT[lv]}</small></span>
      <span class="q-go" data-icon>${ICON.chevronR}</span>
    </button>`;
  })}<button class="quick all" id="home-all"><span class="sport" data-icon>${ICON.search}</span><span class="q-text"><b>所有動作</b><small>依運動分類、可以搜尋</small></span><span class="q-go" data-icon>${ICON.chevronR}</span></button>`);
  el.querySelectorAll<HTMLButtonElement>('[data-quick]').forEach((b) => b.addEventListener('click', () => onPick(b.dataset.quick!)));
  el.querySelector('#home-all')!.addEventListener('click', onAll);
}
