// 負責：課後報告畫面——通過率表、次數、前三名問題、每位學生摘要、時間軸，以及 CSV / PNG 匯出按鈕。
// 不負責：統計計算（report.ts）。畫面不含任何影像。

import { html, resetHtml, safeHttps, setHtml, type SafeHtml } from './html';
import { countsText } from '../rules/grade';
import { ICON } from './icons';
import { loadBrand } from './brand';
import { palette } from './theme/theme';
import { ask } from './ask';
import { download, isObserved, SET_STATUS_LABEL, type SessionReport } from './report';
import type { ClassRoster } from './roster';
import { present } from './nav';
import { wideTable } from './wideTable';

const pctClass = (p: number) => (p >= 0.8 ? 'hi' : p >= 0.5 ? 'mid' : 'lo');

/** 匯出前先選內容：含班級座號的要多看一次提醒；預設建議匿名 */
async function exportFlow(report: SessionReport, rosters: ClassRoster[]): Promise<void> {
  const few = report.allTotals().students < 5;
  const kind = await ask('匯出哪一種？', [
    '匿名報告：每位學生用隨機代號，沒有班級、座號、慣用手、時刻。給教學研究、自己存檔用。',
    `全班摘要：只有合計，沒有個別學生。適合分享${few ? '（這次不到 5 位，從合計還是可能猜得出是誰）' : ''}。`,
    '完整報告：有班級座號或代號。只給需要知道是誰的老師。',
  ].join('\n'), [{ id: 'anon', label: '匿名報告', tone: 'primary' }, { id: 'sum', label: '全班摘要' }, { id: 'full', label: '完整報告（含班級座號）', tone: 'danger' }]);
  if (!kind) return;
  if (kind === 'full') {
    const ok = await ask('這份檔案認得出學生', '檔案裡有班級、座號或代號和每一次的結果。存到下載資料夾之後，系統就管不到了。\n請不要放上公開的地方或群組，用完自己刪掉。', [{ id: 'ok', label: '我知道，匯出', tone: 'danger' }]);
    if (!ok) return;
  }
  const fmt = await ask('存成什麼格式？', 'CSV 可以用 Excel、Numbers 打開。PNG 是一張圖。', [{ id: 'csv', label: 'CSV', tone: 'primary' }, { id: 'png', label: 'PNG' }]);
  if (!fmt) return;
  const r = kind === 'anon' ? report.anonymized() : report, name = `pe-motion-${{ anon: '匿名', sum: '摘要', full: '完整' }[kind]}-${new Date().toISOString().slice(0, 10)}`;
  if (fmt === 'csv') download(`${name}.csv`, new Blob([kind === 'sum' ? report.toSummaryCSV() : r.toCSV()], { type: 'text/csv;charset=utf-8' }));
  else r.toPNG(rosters, { perStudent: kind !== 'sum', logo: await loadBrand('logo-light.png') }).toBlob((b) => b && download(`${name}.png`, b));
}

export function openReport(dlg: HTMLDialogElement, report: SessionReport, rosters: ClassRoster[], onClear: () => void): void {
  const stats = report.checkStats();
  const top = report.topProblems();
  const tot = report.totals();
  const obsTot = report.observedTotals(), obsStats = report.observedStats();
  const notes = report.notes();
  const missing = report.missing(rosters);

  const groups = report.ruleGroups();
  const mixed = new Set(groups.filter((g) => g.rules.length > 1).map((g) => g.actionName));

  const studentRows = report.sortedStudents().filter((s) => s.reps.length).map((s) => {
    const c = report.counts(s.reps);
    const counts = new Map<string, number>();
    s.reps.filter((r) => !r.partial).forEach((r) => r.failed.forEach((f) => counts.set(f, (counts.get(f) ?? 0) + 1)));
    const worst = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const avg = report.avgScore(s), cov = report.avgCoverage(s);
    const meas = s.fields.map((f) => html`<div class="note">${f.label}：${report.fmtMeasure(f, report.avgMeasure(s, f.feature), report.floorReps(s.actionId, f.feature, s.reps) > 0)}</div>`);
    const sets = s.sets.map((x) => `第 ${x.no} 組${x.status === 'complete' ? '' : `（${SET_STATUS_LABEL[x.status]}）`}`).join('、');
    const obs = isObserved(s);
    const g = obs ? null : report.gradeOf(s);
    return html`<tr${obs ? html` class="observed"` : ''}><td><b>${s.label}</b>${s.hand ? html`<div class="note">${s.hand === 'left' ? '左手' : '右手'}</div>` : ''}</td><td>${s.actionName}${obs ? html`<span class="tag info-observe">老師觀察</span>` : ''}<div class="note">${sets}</div>${meas}</td>
      <td>${c.attempts}</td><td>${c.recognized}</td><td class="hi pct">${c.achieved}</td><td class="mid pct">${c.improve}</td><td class="pct">${c.undetermined}</td>
      <td class="pct">${g ? html`<b>${g.grade ?? '—'}</b><div class="note">${g.graded ? countsText(g.counts) : '沒有評得到的'}</div>` : '—'}</td>
      <td>${worst ? report.checkLabel(s.actionId, worst[0]) : '—'}</td>
      <td class="pct">${obs ? html`—<div class="note">不開相機，系統沒有判定</div>` : html`${avg ?? '—'}<div class="note">覆蓋 ${cov === null ? '—' : `${Math.round(cov * 100)}%`}<br>${s.rule?.key ?? ''}${mixed.has(s.actionName) ? ' ⚠' : ''}</div>`}</td></tr>`;
  });

  resetHtml(dlg, html`
  <div class="dlg-head"><h2>課後報告</h2><div class="row">
    <button id="r-export" class="btn" ${report.empty ? 'disabled' : ''}><span data-icon>${ICON.download}</span>匯出</button>
    <button id="r-clear" class="btn danger"><span data-icon>${ICON.trash}</span>清空</button>
    <button id="r-close" class="btn primary">完成</button>
  </div></div>
  <div class="dlg-body">
    <div class="stats">
      <div class="stat"><b>${tot.students}</b><span>位學生</span></div>
      <div class="stat"><b>${tot.attempts}</b><span>嘗試次數</span></div>
      <div class="stat"><b>${tot.recognized}</b><span>有效辨識</span></div>
      <div class="stat"><b class="hi">${tot.achieved}</b><span>● 已達成</span></div>
      <div class="stat"><b class="mid">${tot.improve}</b><span>▲ 待改善</span></div>
      <div class="stat"><b>${tot.undetermined}</b><span>○ 無法判定</span></div>
    </div>
    <p class="note">只以班級座號或暱稱標示，不含任何影像。僅供學習參考，不是評分依據。有效辨識 = 確認是這個動作；待改善 = 看得到的要求有沒做到的（包含動作沒做完整、不算次數的）；無法判定 = 沒拍到全身或不能確認是這個動作，不代表做錯。</p>
    ${obsTot ? html`<p class="box observed-box"><b>老師觀察記錄（不開相機）</b>：${obsTot.students} 位、${obsTot.attempts} 下（做到了 ${obsTot.achieved}、待改善 ${obsTot.improve}）。這是老師用眼睛看的，<b>不算進上面的系統判定</b>，也不和系統結果比較。${obsStats.length ? `常見待改善：${obsStats.slice(0, 3).map((x) => `${x.label} ${x.fails} 次`).join('、')}。` : ''}</p>` : ''}
    ${mixed.size ? html`<p class="warn-box">⚠ ${[...mixed].join('、')}這堂課用過不同的規則設定（寬鬆度、校正或檢查項目不同）。指紋不同的分數與達成比例不能直接比較。</p>` : ''}

    ${missing.length ? html`<section class="box"><h3>還沒測到的座號（依項目）</h3>${missing.map((m) => html`<p><b>${m.klass}・${m.actionName}</b>　${m.seats.length ? `${m.text}（${m.seats.length} 人）` : '全班都測過了'}${m.partial ? html`<span class="note">　只做到一半：${m.partial}</span>` : ''}</p>`)}</section>` : ''}

    <section><h3 class="sec">最常出現的問題</h3>
      ${top.length ? html`<div class="problems">${top.map((s, i) => html`<div class="problem"><div class="rank">第 ${i + 1} 名</div><div class="nm">${s.label}</div><div class="n">${s.fails} 次・佔看得清楚的 ${Math.round((s.fails / s.attempts) * 100)}%</div></div>`)}</div>` : html`<p class="note">目前沒有。</p>`}
    </section>

    <section class="box"><h3>各項檢查達成率（只算看得清楚的次數）</h3>
      ${stats.length ? html`<table class="rates"><thead><tr><th>項目</th><th>看得清楚</th><th>待改善</th><th colspan="2">達成率</th></tr></thead><tbody>
      ${stats.map((s) => html`<tr><td>${s.label}</td><td>${s.attempts}</td><td>${s.fails}</td>
        <td class="w-bar"><div class="bar-g"><i class="${pctClass(s.passRate)}" data-css="width:${s.passRate * 100}%"></i></div></td>
        <td class="pct ${pctClass(s.passRate)}">${Math.round(s.passRate * 100)}%</td></tr>`)}
      </tbody></table>` : html`<p class="note">還沒有資料。開始上課後會自動累積。</p>`}
    </section>

    <section class="box"><h3>每位學生</h3>
      ${studentRows.length ? html`${wideTable('每位學生的結果', html`<table class="students"><thead><tr><th>同學</th><th>動作（平均）</th><th>嘗試</th><th>有效</th><th>已達成</th><th>待改善</th><th>無法判定</th><th>評等</th><th>最常見問題</th><th>教師評分</th></tr></thead><tbody>${studentRows}</tbody></table>`)}
      <p class="note">教師評分 = 看得清楚的項目裡，通過的權重比例，下方是平均判定覆蓋率與規則指紋。指紋相同才能比較。</p>` : html`<p class="note">還沒有資料。</p>`}
    </section>

    <section class="box"><h3>附註（給老師）</h3>
      ${notes.length ? html`<ul class="notes">${notes.map((n) => html`<li>${n}</li>`)}</ul>` : html`<p class="note">沒有需要特別說明的地方。</p>`}
    </section>

    <section class="box"><h3>整堂時間軸</h3><p class="note">每個記號是一次動作：● 已達成、▲ 待改善、○ 無法判定。</p>${wideTable('整堂時間軸', html`<canvas id="timeline" role="img" aria-label="整堂時間軸"></canvas>`, true)}</section>
  </div>`);

  // 時間軸照畫面上的實際大小畫：以前固定畫 1600 寬再縮小，手機上座號只剩 7 點。轉方向、改視窗大小會重畫
  const cv = dlg.querySelector<HTMLCanvasElement>('#timeline')!;
  const k = 0.7, h = 40 + Math.max(1, report.students.length) * 40; // drawTimeline 的字是 20 點，在畫面上 14 點
  // 高度先訂好。等「大小改變」的通知來了才改，瀏覽器會說通知繞回自己（ResizeObserver loop），Safari 會記成網頁錯誤
  cv.style.height = `${Math.round(h * k)}px`;
  let drawn = 0;
  new ResizeObserver(() => {
    const w = cv.clientWidth;
    if (!w || w === drawn) return;
    drawn = w;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * k * dpr);
    const g = cv.getContext('2d')!;
    g.scale(k * dpr, k * dpr);
    g.fillStyle = palette()['chart-bg']; g.fillRect(0, 0, w / k, h);
    report.drawTimeline(g, 16, 0, w / k - 32, 40);
  }).observe(cv);

  const $ = (id: string) => dlg.querySelector<HTMLElement>(`#${id}`)!;
  $('r-close').addEventListener('click', () => dlg.close());
  $('r-export').addEventListener('click', () => void exportFlow(report, rosters));
  $('r-clear').addEventListener('click', async () => {
    const a = await ask('清空這堂課的所有紀錄？', `${tot.students} 位學生、${tot.attempts} 次嘗試會全部刪掉，沒有辦法復原。需要留存的話，先匯出 CSV。`, [{ id: 'clear', label: '全部清空', tone: 'danger' }]);
    if (a) { onClear(); dlg.close(); }
  });
  present(dlg);
}
