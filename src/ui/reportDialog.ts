// 負責：課後報告畫面——通過率表、次數、前三名問題、每位學生摘要、時間軸，以及 CSV / PNG 匯出按鈕。
// 不負責：統計計算（report.ts）。畫面不含任何影像。

import { ICON } from './icons';
import { palette } from './theme/theme';
import { ask } from './ask';
import { download, SET_STATUS_LABEL, type SessionReport } from './report';
import type { ClassRoster } from './roster';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const pctClass = (p: number) => (p >= 0.8 ? 'hi' : p >= 0.5 ? 'mid' : 'lo');

export function openReport(dlg: HTMLDialogElement, report: SessionReport, rosters: ClassRoster[], onClear: () => void): void {
  const stats = report.checkStats();
  const top = report.topProblems();
  const tot = report.totals();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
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
    const meas = s.fields.map((f) => `<div class="note">${esc(f.label)}：${esc(report.fmtMeasure(f, report.avgMeasure(s, f.feature)))}</div>`).join('');
    const sets = s.sets.map((x) => `第 ${x.no} 組${x.status === 'complete' ? '' : `（${SET_STATUS_LABEL[x.status]}）`}`).join('、');
    return `<tr><td><b>${esc(s.label)}</b>${s.hand ? `<div class="note">${s.hand === 'left' ? '左手' : '右手'}</div>` : ''}</td><td>${esc(s.actionName)}<div class="note">${esc(sets)}</div>${meas}</td>
      <td>${c.attempts}</td><td>${c.recognized}</td><td class="hi pct">${c.achieved}</td><td class="mid pct">${c.improve}</td><td class="pct">${c.undetermined}</td>
      <td>${worst ? esc(report.checkLabel(s.actionId, worst[0])) : '—'}</td>
      <td class="pct">${avg ?? '—'}<div class="note">覆蓋 ${cov === null ? '—' : `${Math.round(cov * 100)}%`}<br>${esc(s.rule?.key ?? '')}${mixed.has(s.actionName) ? ' ⚠' : ''}</div></td></tr>`;
  }).join('');

  dlg.innerHTML = `
  <div class="dlg-head"><h2>課後報告</h2><div class="row">
    <button id="r-csv" class="btn"><span data-icon>${ICON.download}</span>CSV</button>
    <button id="r-png" class="btn"><span data-icon>${ICON.download}</span>PNG</button>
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
    <p class="note">只以班級座號或暱稱標示，不含任何影像。僅供學習參考，不是評分依據。有效辨識 = 確認是這個動作；無法判定 = 看不清楚或不能確認，不代表做錯。</p>
    ${mixed.size ? `<p class="warn-box">⚠ ${[...mixed].map(esc).join('、')}這堂課用過不同的規則設定（寬鬆度、校正或檢查項目不同）。指紋不同的分數與達成比例不能直接比較。</p>` : ''}

    ${missing.length ? `<section class="box"><h3>還沒測到的座號（依項目）</h3>${missing.map((m) => `<p><b>${esc(m.klass)}・${esc(m.actionName)}</b>　${m.seats.length ? `${esc(m.text)}（${m.seats.length} 人）` : '全班都測過了'}${m.partial ? `<span class="note">　只做到一半：${esc(m.partial)}</span>` : ''}</p>`).join('')}</section>` : ''}

    <section><h3 class="sec">最常出現的問題</h3>
      ${top.length ? `<div class="problems">${top.map((s, i) => `<div class="problem"><div class="rank">第 ${i + 1} 名</div><div class="nm">${esc(s.label)}</div><div class="n">${s.fails} 次・佔看得清楚的 ${Math.round((s.fails / s.attempts) * 100)}%</div></div>`).join('')}</div>` : '<p class="note">目前沒有。</p>'}
    </section>

    <section class="box"><h3>各項檢查達成率（只算看得清楚的次數）</h3>
      ${stats.length ? `<div class="table-wrap"><table><thead><tr><th>項目</th><th>看得清楚</th><th>待改善</th><th class="w-bar">達成率</th><th></th></tr></thead><tbody>
      ${stats.map((s) => `<tr><td>${esc(s.label)}</td><td>${s.attempts}</td><td>${s.fails}</td>
        <td><div class="bar-g"><i class="${pctClass(s.passRate)}" style="width:${s.passRate * 100}%"></i></div></td>
        <td class="pct ${pctClass(s.passRate)}">${Math.round(s.passRate * 100)}%</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="note">還沒有資料。開始上課後會自動累積。</p>'}
    </section>

    <section class="box"><h3>每位學生</h3>
      ${studentRows ? `<div class="table-wrap"><table class="students"><thead><tr><th>同學</th><th>動作（平均）</th><th>嘗試</th><th>有效</th><th>已達成</th><th>待改善</th><th>無法判定</th><th>最常見問題</th><th>教師評分</th></tr></thead><tbody>${studentRows}</tbody></table></div>
      <p class="note">教師評分 = 看得清楚的項目裡，通過的權重比例，下方是平均判定覆蓋率與規則指紋。指紋相同才能比較。</p>` : '<p class="note">還沒有資料。</p>'}
    </section>

    <section class="box"><h3>附註（給老師）</h3>
      ${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p class="note">沒有需要特別說明的地方。</p>'}
    </section>

    <section class="box"><h3>整堂時間軸</h3><p class="note">每個記號是一次動作：● 已達成、▲ 待改善、○ 無法判定。</p><div class="table-wrap"><canvas id="timeline" role="img" aria-label="整堂時間軸"></canvas></div></section>
  </div>`;

  const cv = dlg.querySelector<HTMLCanvasElement>('#timeline')!;
  const rows = Math.max(1, report.students.length);
  cv.width = 1600; cv.height = 40 + rows * 40;
  const g = cv.getContext('2d')!;
  g.fillStyle = palette()['chart-bg']; g.fillRect(0, 0, cv.width, cv.height);
  report.drawTimeline(g, 16, 0, cv.width - 32, 40);

  const $ = (id: string) => dlg.querySelector<HTMLElement>(`#${id}`)!;
  $('r-close').addEventListener('click', () => dlg.close());
  $('r-csv').addEventListener('click', () => download(`pe-motion-${stamp}.csv`, new Blob([report.toCSV()], { type: 'text/csv;charset=utf-8' })));
  $('r-png').addEventListener('click', () => report.toPNG(rosters).toBlob((b) => b && download(`pe-motion-${stamp}.png`, b)));
  $('r-clear').addEventListener('click', async () => {
    const a = await ask('清空這堂課的所有紀錄？', `${tot.students} 位學生、${tot.attempts} 次嘗試會全部刪掉，沒有辦法復原。需要留存的話，先匯出 CSV。`, [{ id: 'clear', label: '全部清空', tone: 'danger' }]);
    if (a) { onClear(); dlg.close(); }
  });
  dlg.showModal();
}
