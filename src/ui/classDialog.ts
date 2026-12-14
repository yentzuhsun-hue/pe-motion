// 負責：「課堂與資料」——鎖定、結束課堂、這台裝置上存了哪些學生資料與保存期限、清除。
// 不負責：真的清除（app.ts）、鎖定的判斷（lock.ts）、報告內容（reportDialog.ts）。
import { loadCustom } from '../rules/registry';
import { ask } from './ask';
import { html, resetHtml } from './html';
import { ICON } from './icons';
import { PIN_RE, type ClassLock } from './lock';
import { KEEP_MS, type SessionReport } from './report';
import { CLASS_KEEP_DAYS, type Settings } from './settings';
import { present } from './nav';

export interface ClassHost {
  report: SessionReport; settings: Settings; lock: ClassLock;
  onLocked(): void;
  openReport(): void;
  endClass(): Promise<void>;
  clearSession(): void;
  clearStudents(): void;
  factoryReset(): Promise<void>;
}

const when = (t: number) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** 鎖定中：只有解鎖 */
function unlockView(dlg: HTMLDialogElement, h: ClassHost): void {
  resetHtml(dlg, html`
  <div class="dlg-head"><h2>課堂已鎖定</h2><button id="c-close" class="btn">回到練習</button></div>
  <div class="dlg-body"><form id="c-unlock" class="box">
    <p>鎖定時，學生改不到動作、班級、校正和課堂紀錄。</p>
    ${h.lock.hasPin ? html`<label for="c-pin">老師的 PIN</label><div class="row"><input id="c-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" class="pin"><button class="btn primary big">解鎖</button></div>` : html`<div class="row"><button class="btn primary big">解鎖</button></div>`}
    <p id="c-msg" class="err" role="status"></p>
    <p class="note">忘記 PIN：到瀏覽器的設定清除這個網站的資料（班級名單和設定也會一起清掉）。</p>
  </form></div>`);
  dlg.querySelector('#c-close')!.addEventListener('click', () => dlg.close());
  dlg.querySelector<HTMLFormElement>('#c-unlock')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = dlg.querySelector<HTMLInputElement>('#c-pin'), msg = dlg.querySelector('#c-msg')!;
    if (await h.lock.unlock(pin?.value ?? '')) { h.onLocked(); openClass(dlg, h); return; }
    msg.textContent = h.lock.waitMs() ? `錯太多次，請等 ${Math.ceil(h.lock.waitMs() / 1000)} 秒` : 'PIN 不對';
    if (pin) { pin.value = ''; pin.focus(); }
  });
}

export function openClass(dlg: HTMLDialogElement, h: ClassHost): void {
  if (h.lock.on) unlockView(dlg, h);
  else {
    const t = h.report.allTotals(), exp = h.report.expiresAt(), s = h.settings, custom = loadCustom();
    resetHtml(dlg, html`
    <div class="dlg-head"><h2>課堂與資料</h2><button id="c-close" class="btn ghost icon-only" aria-label="關閉"><span data-icon>${ICON.close}</span></button></div>
    <div class="dlg-body">
      <section class="box"><h3>課堂鎖定</h3>
        <p>交給學生操作前按一下。學生只能開始、暫停、結束這組、下一位、選座號和慣用手。</p>
        <div class="row"><input id="c-pin" aria-label="PIN，可不填" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" class="pin" placeholder="PIN（可不填）"><button id="c-lock" class="btn primary big"><span data-icon>${ICON.lock}</span>鎖定</button></div>
        <p id="c-msg" class="err" role="status"></p>
        <p class="note">這是防誤觸，不是密碼保護。懂電腦的人解得開。請不要用你其他地方的密碼。</p></section>

      <section class="box"><h3>這堂課的紀錄</h3>
        <p>${h.report.empty ? '目前沒有紀錄。' : html`<b>${t.students}</b> 位、<b>${t.attempts}</b> 次嘗試。只有代號和數字，沒有影像。`}</p>
        <p class="note">存在這個分頁裡。關掉分頁就刪除；最後一次記錄後 ${KEEP_MS / 3600_000} 小時也會自動刪除${exp ? `（${when(exp)}）` : ''}。</p>
        <div class="row"><button id="c-report" class="btn">看報告、匯出</button><button id="c-clear" class="btn danger" ${h.report.empty ? 'disabled' : ''}><span data-icon>${ICON.trash}</span>清除本堂資料</button></div></section>

      <section class="box"><h3>這台裝置上的學生資料</h3>
        <p>${s.classes.length ? html`班級名單 <b>${s.classes.length}</b> 班（只有班名和人數，沒有姓名）：${s.classes.map((c) => c.name).join('、')}` : '沒有班級名單。'}</p>
        <p class="note">名單留在這個瀏覽器，${CLASS_KEEP_DAYS} 天沒用會自動刪除${s.classes.length && s.classesUsedAt ? `（最後使用 ${when(s.classesUsedAt)}）` : ''}。匯出的 CSV、PNG 和影片在你的下載資料夾，系統刪不到，請自己刪。</p>
        <div class="row"><button id="c-students" class="btn danger"><span data-icon>${ICON.trash}</span>清除全部學生資料</button></div></section>

      <section class="box"><h3>還原成剛安裝</h3>
        <p class="note">連設定、${custom.rules.length} 個自訂規則、離線檔案一起刪。</p>
        <div class="row"><button id="c-factory" class="btn danger">全部刪除</button></div></section>

      <div class="row end"><button id="c-end" class="btn primary big">結束課堂</button></div>
      <p class="note">結束課堂：停止相機，清掉影像、示範片段和這堂課的紀錄。班級名單會留著。</p>
    </div>`);
    const $ = <T extends HTMLElement>(id: string) => dlg.querySelector<T>(`#${id}`)!;
    $('c-close').addEventListener('click', () => dlg.close());
    $('c-lock').addEventListener('click', async () => {
      const pin = $<HTMLInputElement>('c-pin').value.trim();
      if (pin && !PIN_RE.test(pin)) { $('c-msg').textContent = 'PIN 要是 4 到 6 個數字，或留空'; return; }
      await h.lock.lock(pin); dlg.close(); h.onLocked();
    });
    $('c-report').addEventListener('click', () => { dlg.close(); h.openReport(); });
    $('c-clear').addEventListener('click', async () => {
      if (await ask('清除這堂課的紀錄？', `${t.students} 位、${t.attempts} 次嘗試會全部刪掉，沒有辦法復原。需要留存的話，先匯出報告。`, [{ id: 'ok', label: '清除', tone: 'danger' }])) { h.clearSession(); openClass(dlg, h); }
    });
    $('c-students').addEventListener('click', async () => {
      if (await ask('清除全部學生資料？', '這堂課的紀錄、影像片段、慣用手紀錄和班級名單都會刪掉。其他開著 PE MOTION 的分頁也會一起清。沒有辦法復原。', [{ id: 'ok', label: '全部清除', tone: 'danger' }])) { h.clearStudents(); openClass(dlg, h); }
    });
    $('c-factory').addEventListener('click', async () => {
      if (await ask('還原成剛安裝？', '學生資料、班級名單、所有設定、自訂規則、裝置診斷紀錄、離線檔案都會刪掉，頁面會重新整理。沒有辦法復原。', [{ id: 'ok', label: '全部刪除', tone: 'danger' }])) { dlg.close(); await h.factoryReset(); }
    });
    $('c-end').addEventListener('click', () => { dlg.close(); void h.endClass(); });
  }
  present(dlg);
}
