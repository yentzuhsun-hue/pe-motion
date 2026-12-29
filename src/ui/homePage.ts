// 負責：首頁「選擇動作」的卡片：每張只有圖和動作名稱，按了到練習設定（預設值都帶好，再按一下就開相機）。
//   順序：有圖的四張固定在最前面（電腦剛好一列）→ 收藏 → 最近用過 → 其他照運動分類。沒有圖的動作用品牌漸層底加名稱，不另外畫人物。
// 不負責：套用動作（app.ts）、分類、搜尋與每個動作的說明（picker.ts，從練習設定的「換動作」進去）。
import { html, setHtml } from './html';
import { actionName } from './actionName';
import { brandUrl, CARD_ART } from './brand';
import { categoryOf } from './picker';
import { DEFAULT_SETTINGS } from './settings';
import { CATEGORIES, type ActionDef } from '../rules/schema';

export interface HomeState { actions: ActionDef[]; favorites: string[]; recent: string[]; currentId: string; /** 課堂鎖定：只能做老師選好的那一個 */ locked: boolean }

/** 第一次打開時，預設的動作也記在「最近用過」裡，不是真的用過：不往前排 */
export function homeOrder(s: Omit<HomeState, 'currentId' | 'locked'>): string[] {
  const known = new Set(s.actions.map((a) => a.id)), recent = s.recent.length === 1 && s.recent[0] === DEFAULT_SETTINGS.actionId ? [] : s.recent;
  const rest = [...s.actions].sort((a, b) => CATEGORIES.indexOf(categoryOf(a)) - CATEGORIES.indexOf(categoryOf(b))).map((a) => a.id);
  return [...new Set([...Object.keys(CARD_ART), ...s.favorites, ...recent, ...rest])].filter((id) => known.has(id));
}

/** 桌球和羽球都有「準備姿勢」：同名的後面加上運動，才分得出來 */
export const cardName = (a: ActionDef, all: ActionDef[]): string => (all.filter((x) => x.name === a.name).length > 1 ? `${a.name}（${categoryOf(a)}）` : a.name);

export function renderHome(el: HTMLElement, s: HomeState, onPick: (id: string) => void): void {
  const byId = new Map(s.actions.map((a) => [a.id, a]));
  const ids = s.locked ? [s.currentId] : homeOrder(s);
  // 內容一樣就不重畫：從練習設定按返回時，鍵盤焦點才回得到剛剛按的那一張
  const fresh = setHtml(el, html`${ids.map((id, i) => {
    const a = byId.get(id);
    if (!a) return '';
    const art = CARD_ART[id], name = actionName(cardName(a, s.actions));
    // 圖片的 alt 留空：旁邊就寫著動作名稱，報讀軟體不用念兩次
    return html`<button class="m-card${art ? '' : ' plain'}" data-quick="${id}">${art ? html`<img src="${brandUrl(art)}" width="600" height="340" alt="" decoding="async"${i > 3 ? html` loading="lazy"` : ''}><b>${name}</b>` : html`<span class="m-tile"><b>${name}</b></span>`}</button>`;
  })}`);
  if (fresh) el.querySelectorAll<HTMLButtonElement>('[data-quick]').forEach((b) => b.addEventListener('click', () => onPick(b.dataset.quick!)));
}
