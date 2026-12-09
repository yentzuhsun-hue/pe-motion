// 負責：動作選單——依運動分類分頁、依驗證程度分區，卡片列出拍攝角度、要不要看球、每秒至少分析幾張、回饋項目、系統不判定的事、驗證程度；
//       「常用」分頁 = 收藏＋最近用過。還沒用真人影片驗證的動作清楚標「實驗中」。
// 不負責：套用選擇、存收藏與最近用過（交給 app.ts）。

import { html, resetHtml, type SafeHtml } from './html';
import { CATEGORIES, infoTypeOf, VALIDATION_LABEL, VIEW_LABEL, type ActionDef, type Category, type ValidationLevel } from '../rules/schema';
import { CATEGORY_COLOR, ICON, SPORT_ICON } from './icons';

export const categoryOf = (a: ActionDef): Category => a.category ?? '體能';
/** 驗證程度；沒有整理依據的一律當成沒有驗證 */
export const levelOf = (a: ActionDef): ValidationLevel => a.science?.validation.level ?? 'none';

type Tab = Category | '全部' | '常用';
let lastTab: Tab | null = null;

/** 依驗證程度分區（成熟的在前） */
const SECTIONS: { levels: ValidationLevel[]; title: string; note: string; experimental: boolean }[] = [
  { levels: ['class', 'videos'], title: '比對過次數', note: '用公開影片比對過次數（開發時用過的影片）；動作品質沒有和專家比對。', experimental: false },
  { levels: ['limited'], title: '少數影片看過', note: '只用少數公開影片看過，沒有量化準確率。', experimental: false },
  { levels: ['none'], title: '實驗中', note: '還沒有用真人影片驗證：次數與回饋都只能參考，請以老師觀察為準。', experimental: true },
];

/** teacher = 教師模式：回饋項目列出資訊類型（「模型推估」這類字只給老師看） */
export interface PickerState { recent: string[]; favorites: string[]; teacher: boolean }

/** 卡片上的回饋摘要：幾項、各是哪一種資訊 */
function feedbackLine(a: ActionDef, teacher: boolean): string {
  if (!teacher) return `回饋 ${a.checks.length} 項`;
  const n = { measured: 0, estimated: 0, observe: 0 };
  for (const c of a.checks) n[infoTypeOf(c)]++;
  const parts = [n.measured && `直接量測 ${n.measured}`, n.estimated && `模型推估 ${n.estimated}`, n.observe && `觀察提示 ${n.observe}`].filter(Boolean);
  return `回饋 ${a.checks.length} 項：${parts.join('、')}`;
}
/** 系統不判定的事：只列冒號前的名稱 */
const cannotLine = (a: ActionDef): string => (a.cannot?.length ? `不判定：${a.cannot.map((x) => x.split('：')[0].replace(/[。.]$/, '')).join('、')}` : '');

function card(a: ActionDef, currentId: string, fav: boolean, teacher: boolean): SafeHtml {
  const c = categoryOf(a), lv = levelOf(a);
  return html`<div class="a-item">
    <button class="a-card ${a.id === currentId ? 'current' : ''} ${lv === 'none' ? 'experimental' : ''}" data-id="${a.id}" data-css="--c:${CATEGORY_COLOR[c]}" aria-describedby="a-lv-${a.id}">
      <div class="top"><span class="sport">${SPORT_ICON[c]}</span><span class="cat">${c}</span></div>
      <div class="nm">${a.name}${lv === 'none' ? html`<span class="exp-badge">實驗中</span>` : ''}</div>
      <div class="sm">${a.summary ?? a.viewHint}</div>
      <div class="tags"><span>${VIEW_LABEL[a.view]}拍</span><span>${a.needs?.objects?.includes('ball') ? '要看到球' : '只看身體'}</span>${a.needs?.minFps ? html`<span>每秒至少 ${a.needs.minFps} 張</span>` : ''}<span>${a.unit === '秒' ? '計秒' : '計次'}</span></div>
      <div class="fb">${feedbackLine(a, teacher)}</div>
      ${a.cannot?.length ? html`<div class="lim">${cannotLine(a)}</div>` : ''}
      <div class="lv" id="a-lv-${a.id}">${VALIDATION_LABEL[lv]}</div>
    </button>
    <button class="a-fav" data-fav="${a.id}" aria-pressed="${fav}" aria-label="${fav ? `取消收藏${a.name}` : `收藏${a.name}`}">${fav ? '★' : '☆'}</button>
  </div>`;
}

export function openPicker(dlg: HTMLDialogElement, actions: ActionDef[], currentId: string, st: PickerState, onPick: (id: string) => void, onFavorite: (id: string, on: boolean) => void): void {
  const cats = CATEGORIES.filter((c) => actions.some((a) => categoryOf(a) === c));
  const known = new Set(actions.map((a) => a.id));
  const common = () => [...new Set([...st.favorites, ...st.recent])].filter((id) => known.has(id));
  // 有收藏才先開「常用」；只有最近用過時照舊開「全部」，不打亂原本的操作習慣
  if (lastTab === null || (lastTab === '常用' && !common().length)) lastTab = st.favorites.some((id) => known.has(id)) ? '常用' : '全部';

  const render = () => {
    const tab = lastTab!;
    const fav = new Set(st.favorites);
    let body: SafeHtml;
    if (tab === '常用') {
      const byId = new Map(actions.map((a) => [a.id, a]));
      const favs = st.favorites.filter((id) => byId.has(id)), rec = st.recent.filter((id) => byId.has(id) && !fav.has(id));
      body = html`${favs.length ? html`<h3 class="pk-sec">收藏</h3><div class="grid-cards">${favs.map((id) => card(byId.get(id)!, currentId, true, st.teacher))}</div>` : ''}
        ${rec.length ? html`<h3 class="pk-sec">最近用過</h3><div class="grid-cards">${rec.map((id) => card(byId.get(id)!, currentId, false, st.teacher))}</div>` : ''}
        ${!favs.length && !rec.length ? html`<p class="note">還沒有收藏或最近用過的動作。按卡片右上角的 ☆ 可以收藏。</p>` : ''}`;
    } else {
      const list = actions.filter((a) => tab === '全部' || categoryOf(a) === tab);
      body = html`${SECTIONS.map((s) => {
        const xs = list.filter((a) => s.levels.includes(levelOf(a)));
        return xs.length ? html`<h3 class="pk-sec ${s.experimental ? 'exp' : ''}">${s.title}<span class="pk-note">${s.note}</span></h3><div class="grid-cards">${xs.map((a) => card(a, currentId, fav.has(a.id), st.teacher))}</div>` : '';
      })}`;
    }
    resetHtml(dlg, html`
    <div class="dlg-head">
      <div class="tabs" role="tablist">
        <button class="tab" role="tab" data-tab="常用" aria-selected="${tab === '常用'}" data-css="--c:var(--info)">★ 常用</button>
        <button class="tab" role="tab" data-tab="全部" aria-selected="${tab === '全部'}" data-css="--c:var(--text)">全部</button>
        ${cats.map((c) => html`<button class="tab" role="tab" data-tab="${c}" aria-selected="${tab === c}" data-css="--c:${CATEGORY_COLOR[c]}"><span class="sport">${SPORT_ICON[c]}</span>${c}</button>`)}
      </div>
      <button class="btn ghost icon-only" id="pk-close" aria-label="關閉"><span data-icon>${ICON.close}</span></button>
    </div>
    <div class="dlg-body">${body}</div>`);
    dlg.querySelector('#pk-close')!.addEventListener('click', () => dlg.close());
    dlg.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.addEventListener('click', () => { lastTab = b.dataset.tab as Tab; render(); dlg.querySelector<HTMLElement>(`.tab[data-tab="${lastTab}"]`)?.focus(); }));
    dlg.querySelectorAll<HTMLButtonElement>('.a-card').forEach((b) => b.addEventListener('click', () => { dlg.close(); onPick(b.dataset.id!); }));
    dlg.querySelectorAll<HTMLButtonElement>('.a-fav').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.fav!, on = !st.favorites.includes(id);
      onFavorite(id, on);
      render();
      dlg.querySelector<HTMLElement>(`.a-fav[data-fav="${id}"]`)?.focus();
    }));
  };

  render();
  dlg.showModal();
  // 分頁列固定在上方：捲動到聚焦的卡片時要留出它的高度，收藏鈕才不會被蓋住（分頁列換行時高度會變）
  dlg.style.scrollPaddingTop = `${dlg.querySelector<HTMLElement>('.dlg-head')?.offsetHeight ?? 0}px`;
  (dlg.querySelector<HTMLElement>('.a-card.current') ?? dlg.querySelector<HTMLElement>('.a-card'))?.focus();
}
