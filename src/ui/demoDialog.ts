// 負責：老師示範校正的結果畫面——每項檢查示範量到多少、原門檻、建議怎麼改，老師按「套用」才生效。
// 不負責：計算（rules/demoTune.ts）、套用與儲存（ui/app.ts）。只給老師看，學生畫面不顯示。

import type { TuneResult } from '../rules/demoTune';
import type { ActionDef } from '../rules/schema';
import { rangeText, unitOf } from './settingsDialog';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const num = (x: number) => (Math.round(x * 100) / 100).toString();

export function openDemoResult(dlg: HTMLDialogElement, action: ActionDef, res: TuneResult, onApply: () => void, onRetry: () => void): void {
  const changes = res.items.filter((x) => x.status === 'widened' || x.status === 'off').length;
  const rows = res.items.map((it) => {
    const c = action.checks.find((x) => x.id === it.id)!;
    const u = unitOf(action, c);
    const m = it.measured ? (it.measured[0] === it.measured[1] ? `${num(it.measured[0])}${u}` : `${num(it.measured[0])} – ${num(it.measured[1])}${u}`) : '—';
    const what = it.status === 'widened' ? `放寬為 ${rangeText(it.after!, u)}`
      : it.status === 'off' ? '差太多，這個場地量不準，建議關掉'
      : it.status === 'safety' ? '安全項目不自動放寬。請確認示範動作，或把鏡頭改到建議的角度再示範一次'
      : it.status === 'unseen' ? `${it.seen} / ${it.applicable} 次看得清楚，不動（上課時看不清楚會自動跳過）`
      : '示範通過，不用改';
    return `<tr><td><b>${esc(it.label)}</b></td><td>${m}</td><td>${rangeText(it.before, u)}</td><td class="tune-${it.status}">${esc(what)}</td></tr>`;
  }).join('');
  dlg.innerHTML = `
  <div class="dlg-head"><h2>拍攝校正：${esc(action.name)}</h2><div class="row">
    <button id="d-retry" class="btn ghost">重新示範</button>
    <button id="d-cancel" class="btn">不要改</button>
    <button id="d-apply" class="btn primary" ${changes ? '' : 'disabled'}>套用</button>
  </div></div>
  <div class="dlg-body">
    <p class="note">共示範 ${res.attempts} 次。${changes ? `有 ${changes} 項需要調整，按「套用」後寫進設定的「動作」分頁，可以隨時還原預設。` : '每一項示範都通過，門檻不用改。'}</p>
    <section class="box"><div class="table-wrap"><table class="checks-table"><thead><tr><th>項目</th><th>示範量到</th><th>原本門檻</th><th>建議</th></tr></thead><tbody>${rows}</tbody></table></div></section>
  </div>`;
  const $ = (id: string) => dlg.querySelector<HTMLElement>(`#${id}`)!;
  $('d-cancel').addEventListener('click', () => dlg.close());
  $('d-apply').addEventListener('click', () => { onApply(); dlg.close(); });
  $('d-retry').addEventListener('click', () => { dlg.close(); onRetry(); });
  dlg.showModal();
}
