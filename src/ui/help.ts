// 負責：每一頁右上角的「?」——操作說明（觸控與鍵盤對照）、隱私說明、離線狀態、版本。內容刻意精簡，不放整段教學。
// 不負責：任何設定的儲存（設定在 settingsDialog.ts）。

import { html, resetHtml, safeHttps, setHtml, type SafeHtml } from './html';
import { VERSION } from '../version';
import { ICON } from './icons';
import { offlinePanel } from './offlinePanel';

export interface HelpOptions { handed: boolean }

export function openHelp(dlg: HTMLDialogElement, o: HelpOptions): void {
  const rows: [string, string, string][] = [
    ['首頁', '按一張動作卡片，就到練習設定。最前面四張有圖，再來是收藏的、最近用過的。按左上角的標誌隨時回到首頁', ''],
    ['練習設定', '最上面選怎麼練：開相機練習（邊做邊數次數、給一句提示）、看影片（選一支影片，一格一格看、看數字）、和示範比較（和標準示範、老師或上一次對照）。下面換動作（可以搜尋、收藏）、誰在練習、組數次數、語音；按「開啟相機」開始。最下面是老師用的：不開相機自己記、更多設定', 'A'],
    ['大按鈕', '開始、暫停、繼續、下一組', '空白'],
    ['停止相機', '下方左邊，一直都在；關掉相機並清掉所有影像，回到練習設定。左上角返回也一樣', ''],
    ['下一位', '下方右邊；換同學，做到一半會先問要不要保留', 'N'],
    ['換人', '上方的人像（例如「3號」）：練習中換座號或暱稱，不用關相機', ''],
    ['重來這組／結束這組', '暫停時出現；重來要按兩次', 'R、E'],
    ['重看／延遲畫面', '對位、暫停時出現：慢動作重看上一次、看幾秒前的自己', 'P、V'],
    ['存影片', '一組做完的結果頁、看片段時：先看一遍，再存到這台裝置，或分享到別的 App。要存整組，先在練習設定打開「錄下整組」', ''],
    ['詳細數字', '上方的長條圖圖示：角度、動作階段、評分出現在影像下面（橫放、電腦在右邊）；再按一次收起來', 'D'],
    ['鎖頭圖示', '課堂紀錄、設定頁的右上角：課堂鎖定、結束課堂、清除學生資料。鎖定後每一頁都看得到，按了解鎖', ''],
    ...(o.handed ? [['右手／左手', '每位同學開始前確認一次', 'H'] as [string, string, string]] : []),
  ];
  resetHtml(dlg, html`
  <div class="dlg-head"><h2>說明</h2><button class="btn ghost icon-only" id="h-close" aria-label="關閉"><span data-icon>${ICON.close}</span></button></div>
  <div class="dlg-body">
    <section class="box"><h3>操作</h3><table class="keys"><thead><tr><th>按鈕</th><th>做什麼</th><th>鍵盤（可不用）</th></tr></thead><tbody>
      ${rows.map(([b, d, k]) => html`<tr><td><b>${b}</b></td><td>${d}</td><td>${k ? k.split('、').map((x) => html`<kbd>${x}</kbd> `) : ''}</td></tr>`)}</tbody></table></section>
    <section class="box"><h3>結果怎麼看</h3>
      <p><b>已達成</b>：看得到的要求都做到了。<b>待改善</b>：看得到的要求有一項以上沒做到，或動作沒做完整（不算次數）。<b>無法判定</b>：沒有拍到全身，或不能確定是不是這個動作，不代表做錯。拍攝角度看不到的項目會另外寫「這個角度沒評到」。</p>
      <p class="note">系統只看身體動作，大部分項目沒有看球，不會確認有沒有擊到球或投進。結果是學習參考，不是評分依據。</p></section>
    <section class="box"><h3>隱私</h3>
      <p class="note">畫面只在這台裝置處理，不上傳、不辨識身分。最近幾秒與最近幾次動作的影像只暫存在記憶體：換同學、換動作、停止相機、離開頁面就清掉；切到別的分頁會清掉延遲畫面，超過 2 分鐘會自動停止相機。老師示範的片段會留到停止相機。「錄下整組」預設是關的，打開才會錄，錄的時候上方會寫「錄影中」；錄好的也只放在記憶體，沒按儲存就跟著清掉。只有自己按「存影片」才會變成檔案；按「分享到別的 App」，影片就交給你選的那個 App，之後它怎麼處理，這裡管不到。報告只用班級座號或代號，不存姓名；匯出時預設是匿名版。課堂紀錄在關掉分頁、按「結束課堂」或 8 小時後刪除。語音只用這台裝置內建的中文語音，不用雲端語音；裝置沒有中文語音時不會出聲。</p></section>
    <section class="box"><h3>這個系統的限制</h3><p class="note">還沒有在高中生、實際課堂上測試過。大部分動作的門檻是教學慣例的初值；角度是從一台鏡頭的畫面算出來的，取到 5 度，和實際可能差 10 度以上，適合跟自己這組前後比。請以老師觀察為準，結果不拿來打成績。</p></section>
    <section class="box"><h3>沒有網路時</h3><div id="h-offline"></div></section>
    <section class="box"><h3>裝置診斷</h3><p class="note">看這台裝置能不能順利分析：顯示卡、版本、相容性提醒，並可以實際量 10 秒（每秒分析幾張、第一次分析要多久）。請先停止相機再打開。</p><p><a class="btn" href="./diag.html">打開裝置診斷</a></p></section>
    <p class="note">版本 ${VERSION.text}</p>
  </div>`);
  dlg.querySelector('#h-close')!.addEventListener('click', () => dlg.close());
  void offlinePanel(dlg.querySelector<HTMLElement>('#h-offline')!);
  dlg.showModal();
}
