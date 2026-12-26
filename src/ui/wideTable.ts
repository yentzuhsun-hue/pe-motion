// 負責：欄位很多、窄的畫面一定要左右捲的表（每位學生、檢查門檻、時間軸）：外面包一層，放不下時寫「左右滑可以看其他欄位」。
// 不負責：表的內容。欄位少的表不要用這個，讓字折行就好（手機上看不出還能往右捲，等於被切掉）。
import { html, type SafeHtml } from './html';

/** name：這張表是什麼（給螢幕報讀）；narrow：比 560 寬就放得下的（時間軸），其他的要 720 */
export const wideTable = (name: string, content: SafeHtml, narrow = false): SafeHtml => html`<div class="wide-table">
  <p class="note swipe ${narrow ? 'narrow' : ''}">左右滑可以看其他${narrow ? '部分' : '欄位'}</p>
  <div class="table-wrap" tabindex="0" role="group" aria-label="${name}">${content}</div></div>`;
