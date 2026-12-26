// 負責：運動選擇（整頁）——搜尋、依運動分類分頁、依驗證程度分區，卡片列出拍攝角度、要不要看球、每秒至少分析幾張、回饋項目、系統不判定的事、驗證程度；
//       「常用」分頁 = 收藏＋最近用過。還沒用真人影片驗證的動作清楚標「實驗中」。手機上卡片排成清單（styles.css）。
// 不負責：套用選擇、存收藏與最近用過（交給 app.ts）。

import { html, resetHtml, type SafeHtml } from './html';
import { CATEGORIES, infoTypeOf, VALIDATION_LABEL, VIEW_LABEL, type ActionDef, type Category, type ValidationLevel } from '../rules/schema';
import { actionIcon } from './actionIcon';
import { CATEGORY_COLOR, ICON, SPORT_ICON } from './icons';
import { present } from './nav';

export const categoryOf = (a: ActionDef): Category => a.category ?? '體能';
/** 驗證程度；沒有整理依據的一律當成沒有驗證 */
export const levelOf = (a: ActionDef): ValidationLevel => a.science?.validation.level ?? 'none';

type Tab = Category | '全部' | '常用';
let lastTab: Tab | null = null;

/** 驗證程度的短標籤（卡片右上角）；完整說明在卡片最下面 */
export const LEVEL_SHORT: Record<ValidationLevel, string> = { class: '課堂驗證過', videos: '比對過次數', limited: '少數影片看過', none: '實驗中' };

/** 搜尋：名稱、分類、摘要、拍攝方向都算；空白分開的每個詞都要找到 */
export function matches(a: ActionDef, q: string): boolean {
  const hay = `${a.name} ${categoryOf(a)} ${a.summary ?? ''} ${a.viewHint} ${VIEW_LABEL[a.view]}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** 依驗證程度分區（成熟的在前） */
const SECTIONS: { levels: ValidationLevel[]; title: string; note: string; experimental: boolean }[] = [
  { levels: ['class', 'videos'], title: '比對過次數', note: '用公開影片比對過次數（開發時用過的影片）；動作品質沒有和專家比對。', experimental: false },
  { levels: ['limited'], title: '少數影片看過', note: '只用少數公開影片看過，沒有量化準確率。', experimental: false },
  { levels: ['none'], title: '實驗中', note: '還沒有用真人影片驗證，或拿新影片核對時次數不對：次數與回饋都只能參考，請以老師觀察為準。', experimental: true },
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
  const c = categoryOf(a), lv = levelOf(a), fig = actionIcon(a.id);
  return html`<div class="a-item">
    <button class="a-card ${a.id === currentId ? 'current' : ''} ${lv === 'none' ? 'experimental' : ''}" data-id="${a.id}" data-css="--c:${CATEGORY_COLOR[c]}" aria-describedby="a-lv-${a.id}">
      <div class="top"><span class="sport${fig ? ' fig' : ''}">${fig ?? SPORT_ICON[c]}</span><span class="cat">${c}</span></div>
      <div class="nm">${a.name}${lv === 'none' ? html`<span class="exp-badge">實驗中</span>` : ''}</div>
      <div class="meta"><span>${VIEW_LABEL[a.view]}拍</span><span class="lv-short lv-${lv}">${LEVEL_SHORT[lv]}</span></div>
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

  let query = '';
  /** 換了分類或搜尋：從第一個看起（一整頁時捲的是頁面，蓋在即時分析上面時捲的是對話框） */
  const toTop = () => { dlg.scrollTop = 0; if (dlg.classList.contains('page') && !dlg.classList.contains('over-live')) window.scrollTo(0, 0); };
  const renderBody = () => {
    const tab = lastTab!;
    const fav = new Set(st.favorites);
    let body: SafeHtml;
    if (query.trim()) {
      const xs = actions.filter((a) => matches(a, query));
      body = xs.length ? html`<h3 class="pk-sec">找到 ${xs.length} 個</h3><div class="grid-cards">${xs.map((a) => card(a, currentId, fav.has(a.id), st.teacher))}</div>`
        : html`<p class="note">找不到「${query.trim()}」。試試運動名稱（例：籃球）或動作（例：深蹲）。</p>`;
    } else if (tab === '常用') {
      const byId = new Map(actions.map((a) => [a.id, a]));
      const favs = st.favorites.filter((id) => byId.has(id)), rec = st.recent.filter((id) => byId.has(id) && !fav.has(id));
      body = html`${favs.length ? html`<h3 class="pk-sec">收藏</h3><div class="grid-cards">${favs.map((id) => card(byId.get(id)!, currentId, true, st.teacher))}</div>` : ''}
        ${rec.length ? html`<h3 class="pk-sec">最近用過</h3><div class="grid-cards">${rec.map((id) => card(byId.get(id)!, currentId, false, st.teacher))}</div>` : ''}
        ${!favs.length && !rec.length ? html`<p class="note">還沒有收藏或最近用過的動作。按卡片右邊的 ☆ 可以收藏。</p>` : ''}`;
    } else {
      const list = actions.filter((a) => tab === '全部' || categoryOf(a) === tab);
      body = html`${SECTIONS.map((s) => {
        const xs = list.filter((a) => s.levels.includes(levelOf(a)));
        return xs.length ? html`<h3 class="pk-sec ${s.experimental ? 'exp' : ''}">${s.title}<span class="pk-note">${s.note}</span></h3><div class="grid-cards">${xs.map((a) => card(a, currentId, fav.has(a.id), st.teacher))}</div>` : '';
      })}`;
    }
    const bodyEl = dlg.querySelector<HTMLElement>('.dlg-body')!;
    resetHtml(bodyEl, body);
    dlg.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.setAttribute('aria-selected', String(!query.trim() && b.dataset.tab === tab)));
    bodyEl.querySelectorAll<HTMLButtonElement>('.a-card').forEach((b) => b.addEventListener('click', () => { dlg.close(); onPick(b.dataset.id!); }));
    bodyEl.querySelectorAll<HTMLButtonElement>('.a-fav').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.fav!, on = !st.favorites.includes(id);
      onFavorite(id, on);
      renderBody();
      dlg.querySelector<HTMLElement>(`.a-fav[data-fav="${id}"]`)?.focus();
    }));
  };

  const render = () => {
    resetHtml(dlg, html`
    <div class="dlg-head pk-head">
      <button class="icon-btn back" id="pk-close" aria-label="返回"><span data-icon>${ICON.back}</span></button>
      <h2>選動作</h2>
      <label class="pk-search"><span data-icon>${ICON.search}</span><input id="pk-search" type="search" placeholder="搜尋，例：籃球、深蹲" aria-label="搜尋動作" autocomplete="off" enterkeyhint="search" /></label>
      <div class="tabs" role="tablist">
        <button class="tab" role="tab" data-tab="常用" aria-selected="false" data-css="--c:var(--info)">★ 常用</button>
        <button class="tab" role="tab" data-tab="全部" aria-selected="false" data-css="--c:var(--text)">全部</button>
        ${cats.map((c) => html`<button class="tab" role="tab" data-tab="${c}" aria-selected="false" data-css="--c:${CATEGORY_COLOR[c]}"><span class="sport">${SPORT_ICON[c]}</span>${c}</button>`)}
      </div>
    </div>
    <div class="dlg-body"></div>`);
    dlg.querySelector('#pk-close')!.addEventListener('click', () => dlg.close());
    const search = dlg.querySelector<HTMLInputElement>('#pk-search')!;
    search.addEventListener('input', () => { query = search.value.slice(0, 40); renderBody(); toTop(); });
    dlg.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.addEventListener('click', () => { lastTab = b.dataset.tab as Tab; query = ''; search.value = ''; renderBody(); toTop(); b.focus(); }));
    renderBody();
  };

  render();
  present(dlg);
  // 標題和分頁列固定在上方：捲到聚焦的卡片時要留出它的高度，卡片和收藏鈕才不會躲在後面（styles.css 的 scroll-margin 用這個數字）。
  // 不能設在對話框的 scroll-padding：平常這是一整頁，捲的是整個頁面，不是對話框。轉方向時標題列會變成一行或兩行，高度跟著改。
  const head = dlg.querySelector<HTMLElement>('.dlg-head')!, room = () => { if (head.isConnected) dlg.style.setProperty('--pk-head', `${head.offsetHeight}px`); };
  room(); new ResizeObserver(room).observe(head);
  (dlg.querySelector<HTMLElement>('.a-card.current') ?? dlg.querySelector<HTMLElement>('.a-card'))?.focus();
}
