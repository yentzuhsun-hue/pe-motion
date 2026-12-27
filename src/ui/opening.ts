// 負責：開場畫面（#opening，整頁一張 opening.svg，投影用）：按任意鍵或點一下，進入首頁「選擇動作」。
//   每次打開網頁先看到它；網頁自己重新整理（換新版）、從裝置診斷頁回來時不再出現，不然上課中會多按一次。
//   畫面寫在 index.html 裡，程式還沒載入就看得到。
// 不負責：首頁的內容（homePage.ts）。
/** 不是使用者的資料，所以不用「pe-motion.」開頭：那是「清除資料」和舊網址搬家頁算項目用的 */
const QUIET = 'pe-motion-quiet';
/** 只按著這些鍵不算「按任意鍵」 */
const HOLD = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn', 'Dead', 'Process']);
let open = false;

/** 下一次載入不要出現開場畫面。開場畫面還開著時不算：投影到一半自己換版，要留在開場畫面 */
export function skipOpening(): void { if (!open) try { sessionStorage.setItem(QUIET, '1'); } catch { /* 無痕視窗不能存：多看一次開場畫面而已 */ } }

export function startOpening(): void {
  const el = document.getElementById('opening');
  if (!el) return;
  let quiet = false;
  try { quiet = sessionStorage.getItem(QUIET) === '1'; sessionStorage.removeItem(QUIET); } catch { /* 同上 */ }
  if (quiet) { el.remove(); return; }
  open = true;
  // 後面的首頁先不能操作、報讀軟體也先不念
  const behind = [...document.body.children].filter((x): x is HTMLElement => x instanceof HTMLElement && x !== el && !(x instanceof HTMLScriptElement));
  behind.forEach((x) => { x.inert = true; });
  const enter = (byKey: boolean) => {
    if (!open) return;
    open = false;
    window.removeEventListener('keydown', onKey, true);
    behind.forEach((x) => { x.inert = false; });
    el.remove();
    // 用鍵盤進來的：焦點放在第一張卡片，接著按 Tab、Enter 就能選
    if (byKey) document.querySelector<HTMLElement>('#home-actions button')?.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent) => {
    // 瀏覽器自己的快速鍵（重新整理、放大）照常
    if (HOLD.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    // 這個鍵只用來離開開場畫面，不要同時觸發首頁的快速鍵
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) enter(true);
  };
  window.addEventListener('keydown', onKey, true);
  el.addEventListener('click', () => enter(false));
  el.focus({ preventScroll: true });
}
