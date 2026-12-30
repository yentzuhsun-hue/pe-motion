// 負責：首頁「選擇動作」的卡片：每張只有圖和動作名稱，按了到練習設定（預設值都帶好，再按一下就開相機）。
//   照球類分區，一區一個標題；最上面一排球類按鈕，按了跳到那一區。每一區：使用者給圖的那張 → 收藏 → 其他。位置固定，不跟著「最近用過」跑。
//   匯入的自訂動作沒有圖，用品牌漸層底加名稱。
// 不負責：套用動作（app.ts）、分類、搜尋與每個動作的說明（picker.ts，從練習設定的「換動作」進去）。
import { html, setHtml } from './html';
import { actionName } from './actionName';
import { brandUrl, CARD_ART, moveArt } from './brand';
import { categoryOf } from './picker';
import type { ActionDef, Category } from '../rules/schema';

export interface HomeState { actions: ActionDef[]; favorites: string[]; currentId: string; /** 課堂鎖定：只能做老師選好的那一個 */ locked: boolean }

/** 球類在前，不是球類的放最後 */
const SPORTS: readonly Category[] = ['籃球', '排球', '羽球', '桌球', '棒壘球', '田徑', '體能'];

export function homeGroups(s: Pick<HomeState, 'actions' | 'favorites'>): { sport: Category; ids: string[] }[] {
  const first = [...Object.keys(CARD_ART), ...s.favorites];
  return SPORTS.map((sport) => {
    const all = s.actions.filter((a) => categoryOf(a) === sport).map((a) => a.id);
    return { sport, ids: [...new Set([...first.filter((id) => all.includes(id)), ...all])] };
  }).filter((g) => g.ids.length);
}

/** 桌球和羽球都有「準備姿勢」：畫面上看標題就知道，報讀軟體念的名稱要加上運動 */
export const cardName = (a: ActionDef, all: ActionDef[]): string => (all.filter((x) => x.name === a.name).length > 1 ? `${a.name}（${categoryOf(a)}）` : a.name);

export function renderHome(el: HTMLElement, jump: HTMLElement, s: HomeState, onPick: (id: string) => void): void {
  const byId = new Map(s.actions.map((a) => [a.id, a])), groups = s.locked ? [] : homeGroups(s);
  let n = 0;
  const card = (id: string) => {
    const a = byId.get(id);
    if (!a) return '';
    const art = moveArt(id), name = actionName(a.name), full = cardName(a, s.actions), later = n++ > 3;
    // 圖片的 alt 留空：旁邊就寫著動作名稱，報讀軟體不用念兩次
    return html`<button class="m-card${art ? '' : ' plain'}" data-quick="${id}"${full === a.name ? '' : html` aria-label="${full}"`}>${art ? html`<img ${later ? html`data-src` : html`src`}="${brandUrl(art)}" width="600" height="340" alt="" decoding="async"><b>${name}</b>` : html`<span class="m-tile"><b>${name}</b></span>`}</button>`;
  };
  jump.classList.toggle('hidden', groups.length < 2);
  if (setHtml(jump, html`${groups.map((g, i) => html`<button data-sport="${i}">${g.sport}</button>`)}`)) jump.querySelectorAll<HTMLButtonElement>('[data-sport]').forEach((b) => b.addEventListener('click', () => {
    const h = document.getElementById(`sport-${b.dataset.sport}`);
    h?.focus({ preventScroll: true });
    h?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }));
  // 內容一樣就不重畫：從練習設定按返回時，鍵盤焦點才回得到剛剛按的那一張
  const fresh = setHtml(el, s.locked ? html`<div class="move-grid">${card(s.currentId)}</div>`
    : html`${groups.map((g, i) => html`<section${g.ids.length < 3 ? html` class="n${g.ids.length}"` : ''} aria-labelledby="sport-${i}"><h2 id="sport-${i}" class="sport-title" tabindex="-1">${g.sport}</h2><div class="move-grid">${g.ids.map(card)}</div></section>`)}`);
  if (!fresh) return;
  el.querySelectorAll<HTMLButtonElement>('[data-quick]').forEach((b) => b.addEventListener('click', () => onPick(b.dataset.quick!)));
  void laterPictures(el);
}

let watch: IntersectionObserver | null = null;
/** 最前面四張先載完，再載其他的，而且快捲到才載：28 張一起載，第一列會晚 0.15 秒出現（瀏覽器的 loading="lazy" 隔很遠就全部先載，不夠省）。還沒載到時是同一種藍底（styles.css） */
async function laterPictures(el: HTMLElement): Promise<void> {
  watch?.disconnect();
  const w = (watch = new IntersectionObserver((es) => es.forEach((e) => { const i = e.target as HTMLImageElement; if (e.isIntersecting && i.dataset.src) { i.src = i.dataset.src; delete i.dataset.src; w.unobserve(i); } }), { rootMargin: '400px' }));
  await Promise.all([...el.querySelectorAll<HTMLImageElement>('img[src]')].map((i) => i.decode().catch(() => undefined)));
  if (watch === w) el.querySelectorAll('img[data-src]').forEach((i) => w.observe(i));
}
