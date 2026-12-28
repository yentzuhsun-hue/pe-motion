// 負責：畫面切換與瀏覽器的「上一頁」。一次只顯示一個畫面（body[data-screen]），網址用 #/setup 這類 hash。
//       運動選擇、課堂紀錄、課堂與資料、設定是整頁的 <dialog class="page">（非強制回應的 show()），各模組照舊畫內容，
//       開啟時改呼叫這裡的 present()。
// 不負責：能不能離開某個畫面（交給 host.leave，例如即時分析做到一半要先問）、畫面內容。
//
// 歷史紀錄：每一筆 state = { screen, depth }，depth 0 是首頁。自己記一份 stack，程式要回上一頁時立刻換畫面，
// 再用 history.back() 讓瀏覽器的紀錄跟上（那次 popstate 忽略）。重新整理一律回首頁：不會停在即時分析、不會自動開相機。

import { syncLogos } from './brand';

export type Screen = 'home' | 'setup' | 'pick' | 'live' | 'records' | 'class' | 'settings';

interface Entry { screen: Screen; depth: number }

/** 整頁對話框 → 畫面 */
export const PAGE_OF: Record<string, Screen> = { 'picker-dialog': 'pick', 'report-dialog': 'records', 'class-dialog': 'class', 'settings-dialog': 'settings' };
const SCREENS: Screen[] = ['home', 'setup', 'pick', 'live', 'records', 'class', 'settings'];
/** 每個畫面的最外層（換畫面後鍵盤焦點要落在裡面） */
const ROOT: Record<Screen, string> = { home: 'home', setup: 'setup-page', live: 'live', pick: 'picker-dialog', records: 'report-dialog', class: 'class-dialog', settings: 'settings-dialog' };
/** 進到這個畫面時焦點先放哪：即時分析放在大按鈕（空白鍵、Enter 就是畫面上寫的那件事），不要放在左上角的返回（= 停止相機） */
const FIRST: Partial<Record<Screen, string>> = { live: 'btn-primary' };
const FOCUSABLE = 'button:not([disabled]), [href], select:not([disabled]), input:not([disabled]):not([type=hidden]), summary, [tabindex]:not([tabindex="-1"])';
/** 下方導覽的三個入口；在這三個之間切換是取代目前這一筆，不越疊越深 */
const TABS = new Set<Screen>(['home', 'records', 'settings', 'class']);

export interface NavHost {
  /** 要離開 from 到 to：回傳 false = 留下（例如老師選了「回去繼續」） */
  leave(from: Screen, to: Screen): Promise<boolean>;
  /** 已經換到 screen */
  entered(screen: Screen, from: Screen): void;
}

const isEntry = (x: unknown): x is Entry => !!x && typeof x === 'object' && SCREENS.includes((x as Entry).screen) && Number.isInteger((x as Entry).depth) && (x as Entry).depth >= 0;
const url = (s: Screen) => `${location.pathname}${location.search}${s === 'home' ? '' : `#/${s}`}`;

export class Nav {
  private cur: Entry = { screen: 'home', depth: 0 };
  /** stack[depth] = 那一層的畫面 */
  private stack: Screen[] = ['home'];
  /** 程式自己呼叫 history.back()／go() 造成的 popstate，要忽略幾次 */
  private ignore = 0;
  /** 換畫面時順手關掉的整頁對話框：不要再觸發「關掉 = 回上一頁」 */
  private closing = false;
  /** focusBack[depth] = 離開那一層時焦點在哪（回來時放回去，鍵盤和報讀軟體才不會迷路） */
  private focusBack: (Element | null)[] = [];

  constructor(private host: NavHost) {
    history.replaceState(this.cur, '', url('home'));
    window.addEventListener('popstate', (e) => void this.onPop(e.state));
    for (const [id, screen] of Object.entries(PAGE_OF)) {
      const d = document.getElementById(id) as HTMLDialogElement | null;
      // 模組自己關掉整頁（按了 ×、選好了動作）：等同按上一頁。
      // 關掉就把內容清空（課堂紀錄裡有座號、暱稱）：下次打開各模組會整頁重畫，不會留在看不到的地方
      d?.addEventListener('close', () => {
        // close 事件會晚一點才到：這時視窗又開著，就是換畫面時關掉、已經回來的那一次，不是使用者關的
        if (!this.closing && !d.open && this.cur.screen === screen) this.back();
        queueMicrotask(() => { if (!d.open) d.replaceChildren(); });
      });
    }
    document.body.dataset.screen = 'home';
  }

  get screen(): Screen { return this.cur.screen; }

  /** 往前到一個畫面；replace = 取代目前這一筆（導覽列切換）；from = 剛剛按的那顆（整頁對話框一打開焦點就移進去了，要先記） */
  go(screen: Screen, replace = false, from: Element | null = document.activeElement): void {
    if (screen === this.cur.screen) return;
    if (screen === 'home') { this.home(); return; }
    const depth = replace ? this.cur.depth : this.cur.depth + 1;
    // 用滑鼠或手指按的按鈕會先 blur（不留焦點框），這時焦點在 body：不記，回來時改落在第一個按鈕
    if (!replace) this.focusBack[this.cur.depth] = from === document.body ? null : from;
    const e = { screen, depth };
    if (replace) history.replaceState(e, '', url(screen)); else history.pushState(e, '', url(screen));
    this.stack.length = depth; this.stack[depth] = screen;
    this.apply(e);
  }

  /** 導覽列：在首頁、課堂紀錄、設定之間切換 */
  tab(screen: Screen, from?: Element | null): void {
    if (screen === 'home') { this.home(); return; }
    this.go(screen, this.cur.depth > 0 && TABS.has(this.cur.screen), from);
  }

  /** 回上一頁（和瀏覽器的上一頁一樣，但不經過 host.leave：呼叫的人自己先處理好） */
  back(): void {
    if (this.cur.depth === 0) { this.apply({ screen: 'home', depth: 0 }); return; }
    const depth = this.cur.depth - 1;
    this.ignore++;
    history.back();
    this.apply({ screen: this.stack[depth] ?? 'home', depth });
  }

  home(): void {
    if (this.cur.depth > 0) { this.ignore++; history.go(-this.cur.depth); }
    this.stack.length = 1;
    this.apply({ screen: 'home', depth: 0 });
  }

  /** 相機關掉了：還停在即時分析就回到上一頁（通常是練習設定） */
  leaveLive(): void {
    if (this.cur.screen !== 'live') return;
    if (this.cur.depth > 0 && this.stack[this.cur.depth - 1] !== 'live') this.back();
    else this.go('setup', true);
  }

  private async onPop(state: unknown): Promise<void> {
    if (this.ignore > 0) { this.ignore--; return; }
    const to: Entry = isEntry(state) ? state : { screen: 'home', depth: 0 };
    const from = this.cur;
    if (!(await this.host.leave(from.screen, to.screen))) {
      // 留在原畫面：把剛剛退掉的那一筆補回來
      history.pushState(from, '', url(from.screen));
      return;
    }
    this.stack.length = to.depth; this.stack[to.depth] = to.screen;
    this.apply(to);
  }

  private apply(e: Entry): void {
    const from = this.cur.screen;
    this.cur = e;
    this.closing = true;
    for (const [id, s] of Object.entries(PAGE_OF)) {
      const d = document.getElementById(id) as HTMLDialogElement | null;
      if (d?.open && s !== e.screen) d.close();
    }
    this.closing = false;
    const back = e.depth < this.focusBack.length && e.screen !== from;
    document.body.dataset.screen = e.screen;
    this.host.entered(e.screen, from);
    this.placeFocus(back ? this.focusBack[e.depth] : null, e.screen);
    this.focusBack.length = e.depth;
  }

  /** 回上一頁：焦點回到當初按的那顆；往前或找不到：落在新畫面的第一個可以按的東西 */
  private placeFocus(prev: Element | null, screen: Screen): void {
    const seen = (x: Element | null): x is HTMLElement => x instanceof HTMLElement && x.isConnected && x.checkVisibility?.() !== false && x.getClientRects().length > 0;
    // 首頁的卡片會照「最近用過」重排、重畫：原來那顆不在了，找同一個動作的
    const card = prev instanceof HTMLElement && !prev.isConnected ? prev.dataset.quick : undefined;
    const back = card ? document.querySelector(`#home-actions [data-quick="${CSS.escape(card)}"]`) : prev;
    if (seen(back)) { back.focus({ preventScroll: true }); return; }
    const root = document.getElementById(ROOT[screen]);
    if (!root || (seen(document.activeElement) && root.contains(document.activeElement))) return;
    const want = FIRST[screen] ? document.getElementById(FIRST[screen]!) : null;
    const first = seen(want) ? want : [...root.querySelectorAll(FOCUSABLE)].find(seen);
    if (first) first.focus({ preventScroll: true });
  }
}

let nav: Nav | null = null;
export function setNav(n: Nav): void { nav = n; }

/** 蓋在即時分析上面的整頁：頁首被蓋住了，在它自己的最上面放標誌（這裡不能按：回首頁會關掉相機） */
function overBrand(): HTMLElement {
  const bar = document.createElement('div'), img = document.createElement('img');
  bar.className = 'over-brand'; img.className = 'logo'; img.dataset.logo = 'live'; img.alt = 'PE MOTION'; img.width = 170; img.height = 32;
  bar.append(img);
  return bar;
}

/** 開對話框：整頁的（運動選擇、課堂紀錄、設定…）換成那一頁；其他照舊用強制回應 */
export function present(dlg: HTMLDialogElement): void {
  const screen = PAGE_OF[dlg.id];
  if (!screen || !nav) { if (!dlg.open) dlg.showModal(); return; }
  // 即時分析中（老師調規則與門檻）：蓋在上面的全螢幕視窗，不換畫面——離開即時分析會關相機、丟掉片段
  if (nav.screen === 'live' || dlg.classList.contains('over-live')) {
    if (!dlg.querySelector('.over-brand')) { dlg.prepend(overBrand()); syncLogos(); }
    if (!dlg.open) {
      dlg.classList.add('over-live');
      dlg.addEventListener('close', () => dlg.classList.remove('over-live'), { once: true });
      dlg.showModal();
    }
    return;
  }
  const from = document.activeElement;
  if (!dlg.open) dlg.show();
  if (nav.screen !== screen) {
    // 課堂紀錄 ↔ 設定 ↔ 課堂與資料之間：取代；從其他畫面來：往前一層
    if (TABS.has(screen) && screen !== 'class') nav.tab(screen, from); else nav.go(screen, false, from);
  }
  dlg.scrollTop = 0;
}
