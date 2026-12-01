// 負責：課後報告畫面——通過率表、次數、前三名問題、每位學生摘要、時間軸，以及 CSV / PNG 匯出按鈕。
// 不負責：統計計算（report.ts）。畫面不含任何影像。

import { ICON } from './icons';
import { palette } from './theme/theme';
import { download, type SessionReport } from './report';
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

  const studentRows = report.sortedStudents().filter((s) => s.reps.length).map((s) => {
    const full = s.reps.filter((r) => !r.partial);
    const clean = full.filter((r) => !r.failed.length).length;
    const counts = new Map<string, number>();
    s.reps.forEach((r) => r.failed.forEach((f) => counts.set(f, (counts.get(f) ?? 0) + 1)));
    const worst = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const done = s.unit === '秒' ? `${full.length} 秒` : `${full.length} ${s.unit}`;
    const rate = full.length ? clean / full.length : 0;
    const avg = report.avgScore(s);
    const meas = s.fields.map((f) => `<div class="note">${esc(f.label)}：${esc(report.fmtMeasure(f, report.avgMeasure(s, f.feature)))}</div>`).join('');
    return `<tr><td><b>${esc(s.label)}</b></td><td>${esc(s.actionName)}${meas}</td><td>${done}</td><td>${s.reps.length - full.length}</td>
      <td class="pct">${avg ?? '—'}</td>
      <td class="pct ${pctClass(rate)}">${full.length ? Math.round(rate * 100) + '%' : '—'}</td><td>${worst ? esc(report.checkLabel(s.actionId, worst[0])) : '—'}</td></tr>`;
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
      <div class="stat"><b>${tot.reps}</b><span>完成次數</span></div>
      <div class="stat"><b>${tot.partials}</b><span>未完成次數</span></div>
      <div class="stat"><b>${tot.minutes}</b><span>分鐘</span></div>
    </div>
    <p class="note" style="margin:-6px 0 0">只以班級座號或暱稱標示，不含任何影像。僅供學習參考，不是評分依據。</p>

    ${missing.length ? `<section class="box"><h3>還沒測到的座號</h3>${missing.map((m) => `<p style="margin:6px 0"><b>${esc(m.klass)}</b>　${m.seats.length ? `${esc(m.text)}（${m.seats.length} 人）` : '全班都測過了'}</p>`).join('')}</section>` : ''}

    <section><h3 class="sec">最常出現的問題</h3>
      ${top.length ? `<div class="problems">${top.map((s, i) => `<div class="problem"><div class="rank">第 ${i + 1} 名</div><div class="nm">${esc(s.label)}</div><div class="n">${s.fails} 次・佔 ${Math.round((s.fails / s.attempts) * 100)}%</div></div>`).join('')}</div>` : '<p class="note">目前沒有。</p>'}
    </section>

    <section class="box"><h3>各項檢查通過率</h3>
      ${stats.length ? `<table><thead><tr><th>項目</th><th>次數</th><th>未通過</th><th style="width:34%">通過率</th><th></th></tr></thead><tbody>
      ${stats.map((s) => `<tr><td>${esc(s.label)}</td><td>${s.attempts}</td><td>${s.fails}</td>
        <td><div class="bar"><i class="${pctClass(s.passRate)}" style="width:${s.passRate * 100}%"></i></div></td>
        <td class="pct ${pctClass(s.passRate)}">${Math.round(s.passRate * 100)}%</td></tr>`).join('')}
      </tbody></table>` : '<p class="note">還沒有資料。開始上課後會自動累積。</p>'}
    </section>

    <section class="box"><h3>每位學生</h3>
      ${studentRows ? `<table><thead><tr><th>班級座號/暱稱</th><th>動作（平均）</th><th>完成</th><th>未完成</th><th>平均分數</th><th>全對比例</th><th>最常見問題</th></tr></thead><tbody>${studentRows}</tbody></table>` : '<p class="note">還沒有資料。</p>'}
    </section>

    <section class="box"><h3>附註（給老師）</h3>
      ${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p class="note">沒有需要特別說明的地方。</p>'}
    </section>

    <section class="box"><h3>整堂時間軸</h3><p class="note" style="margin:0 0 10px">每個記號是一次動作：● 通過、▲ 待改進、○ 未完成。</p><canvas id="timeline"></canvas></section>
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
  $('r-clear').addEventListener('click', () => { if (confirm('清空這堂課的所有紀錄？')) { onClear(); dlg.close(); } });
  dlg.showModal();
}
