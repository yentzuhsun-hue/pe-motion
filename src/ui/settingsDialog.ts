// 負責：老師設定頁。分成五個分頁：
//   課堂（動作、組數次數、寬鬆度、慣用手、語音、提示時機、主題、班級名單、延遲重播）
//   動作（這個動作每項檢查的開關與門檻，並即時顯示套用寬鬆度後的實際範圍）
//   鏡頭（鏡頭、鏡像、模型）
//   進階（平滑參數、關鍵點門檻、檢查的可信度門檻、全班平均身高）
//   規則檔（動作定義檔匯入匯出、來源與指紋、還原、還原全部預設）
// 不負責：套用設定（由 app.ts 收到 onSave 後處理）與儲存格式（settings.ts）。

import { html, resetHtml, safeHttps, setHtml, type SafeHtml } from './html';
import type { CameraInfo } from '../capture/camera';
import { effectiveRange, type Range } from '../rules/engine';
import { commitImport, customInfo, customIntact, loadCustom, prepareImport, removeAllCustom, removeCustom, restorePrevious, type RuleSource } from '../rules/registry';
import { RULE_LIMITS } from '../rules/ruleSchema';
import { probeSpeakerLatency } from '../coach/latencyProbe';
import { voiceStatus } from '../coach/coach';
import { CONFIG } from '../config';
import { CATEGORIES, checkMetric, INFO_LABEL, infoTypeOf, SEVERITY_LABEL, VIEW_LABEL, type ActionDef, type CheckDef } from '../rules/schema';
import { ask } from './ask';
import { ICON } from './icons';
import { download } from './report';
import { parseRoster, rosterText } from './roster';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import { present } from './nav';


const day = (t: number) => (t ? new Date(t).toLocaleDateString('zh-TW') : '日期不明');
const sourceText = (x: RuleSource) => `來源：${x.file}，${day(x.importedAt)} 匯入，指紋 ${x.sha256.slice(0, 12) || '—'}，沒有驗證`;

const TABS = [['class', '課堂'], ['checks', '動作'], ['camera', '鏡頭'], ['advanced', '進階'], ['share', '規則檔']] as const;
type Tab = (typeof TABS)[number][0];
let lastTab: Tab = 'class';

/** 檢查項目的單位：優先用動作定義裡儀表的單位，其次依 metric 種類猜（角度類 = 度） */
export function unitOf(a: ActionDef, c: CheckDef): string {
  if (c.feature && a.features?.[c.feature]?.fn === 'duration') return ' 秒';
  const m = checkMetric(a, c);
  const shown = a.display.find(([dm]) => dm === m)?.[2];
  if (shown !== undefined) return shown === '°' ? '°' : shown ? ` ${shown}` : '';
  const fn = m ? a.metrics[m]?.fn : undefined;
  if (fn === 'angle' || fn === 'incline' || fn === 'absDiff' || fn === 'frontYaw' || fn === 'twist') return '°';
  if (fn === 'vertical') return ' 個身高';
  return '';
}

const num = (x: number) => (Math.round(x * 100) / 100).toString();
/** 把範圍寫成人看得懂的樣子：≥ 0.8、≤ 50°、0.8 – 1.2 */
export function rangeText(r: Range, unit: string): string {
  if (r[0] !== null && r[1] !== null) return `${num(r[0])} – ${num(r[1])}${unit}`;
  if (r[0] !== null) return `≥ ${num(r[0])}${unit}`;
  if (r[1] !== null) return `≤ ${num(r[1])}${unit}`;
  return '不限';
}

/** 比預設寬鬆、或被關掉的優先（safety）項目 */
export function loosenedSafety(a: ActionDef, s: Pick<Settings, 'overrides' | 'disabledChecks'>): string[] {
  return a.checks.filter((c) => {
    if (c.severity !== 'safety') return false;
    if (s.disabledChecks[a.id]?.includes(c.id)) return true;
    const o = s.overrides[a.id]?.[c.id];
    if (!o) return false;
    const looser = (b: number | null, n: number | null, sign: 1 | -1) => b !== null && (n === null || sign * (n - b) < 0);
    return looser(c.range[0], o[0], 1) || looser(c.range[1], o[1], -1);
  }).map((c) => c.label);
}

export function openSettings(
  dlg: HTMLDialogElement,
  current: Settings,
  actions: ActionDef[],
  cameras: CameraInfo[],
  onSave: (s: Settings, actionsChanged: boolean) => void,
  onDemo?: () => void,
  /** 從上方列「新增班級…」打開時，直接跳到課堂分頁的班級名單 */
  focus?: 'classes',
): void {
  if (focus) lastTab = 'class';
  let s: Settings = structuredClone(current);
  let actionsChanged = false;
  /** 喇叭延遲檢查正在用麥克風：關掉設定、離開頁面時立刻停 */
  let mic: AbortController | null = null;
  const stopMic = () => { mic?.abort(); mic = null; };
  dlg.addEventListener('close', stopMic, { once: true });
  window.addEventListener('pagehide', stopMic, { once: true });
  document.addEventListener('visibilitychange', stopMic, { once: true });
  const action = () => actions.find((a) => a.id === s.actionId) ?? actions[0];
  const q = <T extends HTMLElement>(sel: string) => dlg.querySelector<T>(sel)!;

  const checkRows = () => {
    const a = action();
    const ov = s.overrides[a.id] ?? {};
    const off = new Set(s.disabledChecks[a.id] ?? []);
    const v = (x: number | null) => (x === null ? '' : String(x));
    return a.checks.map((c) => {
      const r = ov[c.id] ?? c.range;
      const u = unitOf(a, c);
      return html`<tr class="${off.has(c.id) ? 'off' : ''}" data-row="${c.id}">
        <td><label class="switch"><input type="checkbox" data-on="${c.id}" ${off.has(c.id) ? '' : 'checked'} aria-label="啟用 ${c.label}"></label></td>
        <td><b>${c.label}</b> <span class="tag ${c.severity}">${SEVERITY_LABEL[c.severity]}</span><span class="tag info-${infoTypeOf(c)}">${INFO_LABEL[infoTypeOf(c)]}</span>
          <div class="note">${c.cue}${c.feature ? '（每次動作結算）' : ''}</div></td>
        <td><input type="number" step="any" data-check="${c.id}" data-bound="0" value="${v(r[0])}" placeholder="不限"></td>
        <td><input type="number" step="any" data-check="${c.id}" data-bound="1" value="${v(r[1])}" placeholder="不限"></td>
        <td class="eff" data-eff="${c.id}"></td>
        <td class="note">${rangeText(c.range, u)}</td></tr>`;
    });
  };

  /** 依目前的寬鬆度與輸入框，更新「實際門檻」欄 */
  const refreshEffective = () => {
    collect();
    const a = action();
    for (const c of a.checks) {
      const el = dlg.querySelector<HTMLElement>(`[data-eff="${c.id}"]`);
      if (!el) continue;
      const r = effectiveRange(c, s.tolerance, s.overrides[a.id]?.[c.id], a.tolerance);
      el.textContent = rangeText(r, unitOf(a, c));
      dlg.querySelector(`[data-row="${c.id}"]`)?.classList.toggle('off', (s.disabledChecks[a.id] ?? []).includes(c.id));
    }
    const loose = loosenedSafety(a, s);
    const w = dlg.querySelector<HTMLElement>('#s-safety-warn');
    if (w) { w.classList.toggle('hidden', !loose.length); w.textContent = loose.length ? `⚠ 優先項目比預設寬鬆或已關掉：${loose.join('、')}。系統就不會提醒這些情況，請老師自己看。` : ''; }
  };

  const render = () => {
    const a = action();
    // 一組按鈕、一個開關唸出來要聽得懂是在設定什麼
    const NAMES: Record<string, string> = { 's-hand': '慣用手', 's-timing': '形式類提示', 's-theme': '主題', 's-tol': '學生程度', 's-model': '模型', 's-engine': '分析方式', 's-voice': '語音', 's-replay': '延遲重播', 's-mirror': '鏡像' };
    const seg = (name: string, cur: string, opts: [string, string][]) =>
      html`<div class="seg" role="radiogroup" aria-label="${NAMES[name] ?? name}">${opts.map(([v, l]) => html`<label><input type="radio" name="${name}" value="${v}" ${cur === v ? 'checked' : ''}><span>${l}</span></label>`)}</div>`;
    const sw = (id: string, on: boolean, label: string) => html`<label class="switch"><input id="${id}" type="checkbox" aria-label="${NAMES[id] ?? label}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
    const groups = CATEGORIES.map((c) => [c, actions.filter((x) => (x.category ?? '體能') === c)] as const).filter(([, l]) => l.length);
    const D = DEFAULT_SETTINGS, cust = customInfo(a.id), all = loadCustom();
    resetHtml(dlg, html`
    <div class="dlg-head"><h2>設定</h2><div class="row"><button id="s-cancel" class="btn ghost">取消</button><button id="s-save" class="btn primary">儲存</button></div></div>
    <nav class="dlg-tabs" role="tablist">${TABS.map(([id, l]) => html`<button role="tab" data-tab="${id}" aria-selected="${id === lastTab}">${l}</button>`)}</nav>
    <div class="dlg-body">
      <section class="box" data-panel="class"><div class="form-grid">
        <label for="s-action">動作</label><select id="s-action">${groups.map(([c, list]) => html`<optgroup label="${c}">${list.map((x) => html`<option value="${x.id}" ${x.id === a.id ? 'selected' : ''}>${x.name}（${VIEW_LABEL[x.view]}）</option>`)}</optgroup>`)}</select>
        <label>組數 × ${a.unit === '秒' ? '秒數' : '次數'}</label><div class="row"><input id="s-sets" aria-label="組數" type="number" min="1" max="20" value="${s.sets}"> 組 × <input id="s-reps" aria-label="每組次數" type="number" min="1" max="300" value="${s.reps}"> ${a.unit}</div>
        <label>慣用手</label><div class="row">${seg('s-hand', s.hand, [['right', '右手'], ['left', '左手']])}<span class="note">上課時每位同學開始前都會確認一次</span></div>
        <label>語音</label><div class="row">${sw('s-voice', s.voice, '開啟')}<span class="note">${voiceStatus()}</span></div>
        <label>形式類提示</label><div class="row">${seg('s-timing', s.formTiming, [['live', '即時'], ['setEnd', '一組做完再講']])}<span class="note">優先項目一律即時</span></div>
        <label>主題</label>${seg('s-theme', s.theme, [['light', '淺色'], ['court', '深色球場'], ['contrast', '投影高對比'], ['outdoor', '戶外高對比']])}
        <label>延遲重播</label><div class="row">${sw('s-replay', s.replay, '開啟')}<input id="s-delay" aria-label="延遲幾秒" type="number" min="2" max="30" step="1" value="${s.replayDelaySec}"> 秒前<span class="note">關掉就沒有延遲、重看與片段分析。畫面只暫存在記憶體，不寫入、不上傳，換下一位就清掉。</span></div>
        <label for="s-classes">班級</label><div>
          <textarea id="s-classes" rows="4" placeholder="每行一班：班級 人數&#10;101 35&#10;102 34">${rosterText(s.classes)}</textarea>
          <p class="note">上方列就能選班級、座號；按「下一位」會跳到這個項目還沒測的座號。只存班級名稱和人數，不存姓名。</p>
        </div>
      </div></section>

      <section class="box" data-panel="checks">
        <p class="note">規則版本 ${a.ruleVersion ?? '自訂'}。下面三種調整的用途不同，改了任何一種，設定指紋就會變，前後的分數不能直接比較。</p>
        <h3>1. 拍攝校正（鏡頭角度、場地造成的誤差）</h3>
        <p class="note">老師在鏡頭前做 3 次標準動作。標準動作也會被判成待改善的「動作」「細節」項目，自動放寬到剛好通過；差太多的建議關掉。優先項目不會被放寬。換教室或換鏡頭位置時再做一次。</p>
        <div class="row"><button id="s-demo" class="btn big">開始拍攝校正</button></div>
        <h3>2. 個人差異（這一輪學生的程度）</h3>
        <div class="row">${seg('s-tol', s.tolerance, [['beginner', '初學'], ['normal', '一般'], ['advanced', '進階']])}<span class="note">初學放寬動作與細節項目，優先項目不放寬</span></div>
        <h3>3. 教學目標（${a.name}這堂課要看什麼）</h3>
        <div class="table-wrap"><table class="checks-table"><thead><tr><th>啟用</th><th>項目</th><th>下限</th><th>上限</th><th>實際門檻</th><th>預設</th></tr></thead><tbody id="s-th">${checkRows()}</tbody></table></div>
        <p class="note">「實際門檻」= 你填的門檻再套用寬鬆度。關掉的項目不提示、不計分。</p>
        <p id="s-safety-warn" class="warn-box hidden"></p>
        <div class="row"><button id="s-th-reset" class="btn">還原這個動作的預設</button></div>
      </section>

      <section class="box" data-panel="camera"><div class="form-grid">
        <label for="s-cam">鏡頭</label><select id="s-cam"><option value="">預設鏡頭</option>${cameras.map((c) => html`<option value="${c.deviceId}" ${c.deviceId === s.cameraId ? 'selected' : ''}>${c.label}</option>`)}</select>
        <label>鏡像</label>${sw('s-mirror', s.mirror, '像照鏡子一樣左右翻轉')}
        <label>模型</label><div class="row">${seg('s-model', s.model, [['auto', '自動（lite）'], ['lite', 'lite'], ['full', 'full（實驗）']])}<span class="note">規則和次數都是用 lite 核對的。full 量到的角度可以差 20 度，次數也可能不同，兩者的結果不能互相比較。太慢時會自動換回 lite</span></div>
        <label>分析方式</label><div class="row">${seg('s-engine', s.engine, [['auto', '自動'], ['gpu', '顯示卡'], ['light', '輕量']])}<span class="note">輕量＝用 CPU 分析、每秒最多 15 張，顯示卡比較不容易停住，但快速動作可能漏掉。「自動」平常用顯示卡，這台裝置最近顯示卡出過問題就改輕量。注意：輕量模式送畫面時仍會用到一點顯示卡（WebGL），不是完全不用。</span></div>
        <label>喇叭延遲</label><div class="row"><button id="s-probe" class="btn">檢查</button><span id="s-probe-msg" class="note">${s.audioExtraMs === null ? '起跑反應時間用。接上上課要用的喇叭後按一次，會播 5 聲嗶並用麥克風錄回來（聲音不存）。' : `已檢查：額外補償 ${s.audioExtraMs} 毫秒。換喇叭再檢查一次。`}</span></div>
      </div></section>

      <section class="box" data-panel="advanced"><div class="form-grid">
        <label>平滑 minCutoff</label><div class="row"><input id="s-mc" aria-label="平滑 minCutoff" type="number" step="0.1" min="0.01" value="${s.smoothing.minCutoff}"><span class="note">越小越穩、延遲越大（預設 ${D.smoothing.minCutoff}）</span></div>
        <label>平滑 beta</label><div class="row"><input id="s-beta" aria-label="平滑 beta" type="number" step="0.005" min="0" value="${s.smoothing.beta}"><span class="note">越大快速動作越跟手（預設 ${D.smoothing.beta}）</span></div>
        <label>關鍵點門檻</label><div class="row"><input id="s-vis" aria-label="關鍵點門檻" type="number" step="0.05" min="0.1" max="0.95" value="${s.minVisibility}"><span class="note">低於此值的點不參與計算與計數（預設 ${D.minVisibility}）</span></div>
        <label>檢查的把握門檻</label><div class="row"><input id="s-conf" aria-label="檢查的把握門檻" type="number" step="0.05" min="0.3" max="0.95" value="${s.minConfidence}"><span class="note">低於此值，該項這一幀不判斷也不提示（預設 ${D.minConfidence}）</span></div>
        <label>全班平均身高</label><div class="row"><input id="s-height" aria-label="全班平均身高（公分）" type="number" step="1" min="100" max="200" value="${s.classHeightCm}"> 公分<span class="note">只用於老師報告把「身高」換算成公分，報告會標為推估</span></div>
      </div></section>

      <section class="box" data-panel="share">
        <h3>目前的動作：${a.name}</h3>
        <p>${cust ? html`<span class="tag custom">自訂規則</span> ${sourceText(cust.source)}` : html`<span class="tag builtin">內建規則</span> 版本 ${a.ruleVersion ?? '—'}`}</p>
        ${cust ? html`<p class="note" id="s-intact">檢查內容中…</p>` : ''}
        <div class="row">
          <button id="s-export" class="btn"><span data-icon>${ICON.download}</span>匯出這個規則</button>
          ${cust?.prev ? html`<button id="s-restore" class="btn">還原上一版</button>` : ''}
          ${cust ? html`<button id="s-remove" class="btn danger"><span data-icon>${ICON.trash}</span>移除這個自訂規則</button>` : ''}
        </div>
        <h3 class="gap">匯入規則檔</h3>
        <p class="note">只收這個系統匯出的 JSON（${RULE_LIMITS.maxBytes / 1024} KB 以內）。匯入的規則會另開一個「（自訂）」動作，不會蓋掉內建的；優先項目不能用匯入的方式放寬。只匯入你信任的人給的檔案。</p>
        <div class="row"><button id="s-import-btn" class="btn">選擇規則檔…</button><input id="s-import" type="file" accept=".json,application/json" class="hidden" aria-label="選擇規則檔"></div>
        <div id="s-import-msg" class="err" role="status"></div>
        ${all.rules.length || all.rejected ? html`<h3 class="gap">自訂規則（${all.rules.length}）</h3>
        <ul class="rules">${all.rules.map((r) => html`<li><b>${r.def.name}</b><span class="note">${sourceText(r.source)}</span></li>`)}</ul>
        ${all.rejected ? html`<p class="warn-box">有 ${all.rejected} 個存著的規則內容不合格或安全門檻被放寬，沒有載入。</p>` : ''}
        <div class="row"><button id="s-remove-all" class="btn danger">移除全部自訂規則，只用內建的</button></div>` : ''}
        <h3 class="gap">設定</h3>
        <div class="row"><button id="s-reset-all" class="btn danger">還原全部預設</button><span class="note">按「儲存」後才生效</span></div>
      </section>
    </div>`);

    const showTab = (t: Tab) => {
      lastTab = t;
      dlg.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
      dlg.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== t));
    };
    dlg.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab as Tab)));
    showTab(lastTab);
    refreshEffective();

    q('#s-action').addEventListener('change', (e) => {
      collect();
      s.actionId = (e.target as HTMLSelectElement).value;
      const na = action();
      s.sets = na.defaults.sets; s.reps = na.defaults.reps;
      render();
    });
    dlg.querySelectorAll('input[name="s-tol"], #s-th input').forEach((el) => el.addEventListener('input', refreshEffective));
    dlg.querySelectorAll('input[name="s-tol"], #s-th input[type="checkbox"]').forEach((el) => el.addEventListener('change', refreshEffective));
    q('#s-cancel').addEventListener('click', () => dlg.close());
    q('#s-save').addEventListener('click', async () => {
      collect();
      const now = loosenedSafety(action(), s), before = loosenedSafety(action(), current);
      if (now.some((x) => !before.includes(x))) {
        const ok = await ask('優先項目會變寬鬆', `${now.join('、')} 會比預設寬鬆或不再檢查。確定要這樣上課嗎？`, [{ id: 'ok', label: '我會自己看這一項', tone: 'danger' }]);
        if (!ok) return;
      }
      dlg.close(); onSave(s, actionsChanged);
    });
    q('#s-probe').addEventListener('click', async () => {
      const btn = q<HTMLButtonElement>('#s-probe'), msg = q('#s-probe-msg');
      btn.disabled = true; msg.textContent = '播放中，請保持安靜…';
      try {
        mic = new AbortController();
        const r = await probeSpeakerLatency(mic.signal);
        console.info('喇叭延遲自我檢查', r);
        if (r.extraMs > CONFIG.start.probe.maxExtraMs || r.spreadMs > 60) {
          msg.textContent = `量到的結果不穩定（每聲相差 ${Math.round(r.spreadMs)} 毫秒），請在安靜的地方、音量調大再試一次。`;
        } else {
          s.audioExtraMs = r.extraMs;
          msg.textContent = `完成：喇叭實際比瀏覽器回報的晚 ${r.extraMs} 毫秒，之後的反應時間會自動扣掉。按「儲存」生效。`;
        }
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        msg.textContent = e instanceof Error && e.name === 'NotAllowedError' ? '需要允許使用麥克風才能檢查。' : `檢查失敗：${e instanceof Error ? e.message : e}`;
      } finally { mic = null; btn.disabled = false; }
    });
    q('#s-demo').addEventListener('click', () => { collect(); dlg.close(); onSave(s, actionsChanged); onDemo?.(); });
    q('#s-th-reset').addEventListener('click', () => {
      delete s.overrides[action().id]; delete s.disabledChecks[action().id];
      render();
    });
    q('#s-reset-all').addEventListener('click', () => {
      // 班級名單是老師自己打的資料，還原預設時保留
      s = { ...structuredClone(DEFAULT_SETTINGS), actionId: s.actionId, cameraId: s.cameraId, classes: s.classes, currentClass: s.currentClass };
      lastTab = 'class';
      render();
    });
    q('#s-export').addEventListener('click', () => {
      download(`${a.id}.json`, new Blob([JSON.stringify(a.mode === 'trial' ? { ...a, phases: undefined } : a, null, 2)], { type: 'application/json' }));
    });
    q('#s-import-btn').addEventListener('click', () => q<HTMLInputElement>('#s-import').click());
    q('#s-import').addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      (e.target as HTMLInputElement).value = '';
      const msg = q('#s-import-msg'); msg.textContent = '檢查中…';
      if (f.size > RULE_LIMITS.maxBytes) { msg.textContent = `沒有匯入：檔案太大（上限 ${RULE_LIMITS.maxBytes / 1024} KB）`; return; }
      const p = await f.text().then((t) => prepareImport(t, f.name), () => ({ ok: false as const, errs: ['檔案讀不到'] }));
      if (!p.ok) { msg.textContent = `沒有匯入：\n${p.errs.join('\n')}`; return; }
      msg.textContent = '';
      const { rule, warnings, replaces, safety } = p.preview;
      const ok = await ask(`匯入「${rule.def.name}」？`, [
        `檔案：${rule.source.file}`, `規則版本 ${rule.def.ruleVersion ?? '沒有寫'}，指紋 ${rule.source.sha256.slice(0, 12)}`,
        rule.source.basedOn ? `改自內建動作「${actions.find((x) => x.id === rule.source.basedOn)?.name ?? rule.source.basedOn}」，內建的會保留` : '全新的動作', `檢查 ${rule.def.checks.length} 項，優先項目：${safety.join('、') || '沒有'}`,
        '驗證狀態：沒有驗證。判定結果請以老師觀察為準。', ...warnings, ...(replaces ? [`會取代 ${day(replaces.importedAt)} 匯入的版本（可以還原上一版）`] : []),
      ].join('\n'), [{ id: 'ok', label: '匯入', tone: 'primary' }], '不要匯入');
      if (!ok) { msg.textContent = '沒有匯入'; return; }
      const errs = commitImport(p.preview);
      if (errs.length) { msg.textContent = `沒有匯入：\n${errs.join('\n')}`; return; }
      actionsChanged = true; collect(); s.actionId = rule.def.id; onSave(s, true); dlg.close();
    });
    const changed = (errs: string[], id: string) => { if (errs.length) { q('#s-import-msg').textContent = errs.join('\n'); return; } actionsChanged = true; collect(); s.actionId = id; onSave(s, true); dlg.close(); };
    dlg.querySelector('#s-restore')?.addEventListener('click', () => changed(restorePrevious(a.id), a.id));
    dlg.querySelector('#s-remove')?.addEventListener('click', async () => { if (await ask(`移除「${a.name}」？`, '會改用內建的動作。這個自訂規則刪掉後要重新匯入。', [{ id: 'ok', label: '移除', tone: 'danger' }])) changed(removeCustom(a.id), cust?.source.basedOn || 'squat'); });
    dlg.querySelector('#s-remove-all')?.addEventListener('click', async () => { if (await ask('移除全部自訂規則？', `${all.rules.length} 個自訂規則都會刪掉，只留內建的。`, [{ id: 'ok', label: '全部移除', tone: 'danger' }])) { removeAllCustom(); changed([], cust?.source.basedOn || (cust ? 'squat' : a.id)); } });
    if (cust) void customIntact(cust).then((ok) => { const el = dlg.querySelector('#s-intact'); if (el) el.textContent = ok ? '內容和匯入時相同。' : cust.source.sha256 ? '⚠ 內容和匯入時不同，可能被改過。建議移除後重新匯入。' : '舊版匯入的規則，沒有指紋可以比對。'; });
  };

  const collect = () => {
    const $ = <T extends HTMLInputElement>(id: string) => dlg.querySelector<T>(`#${id}`)!;
    const val = (id: string, d: number) => { const v = parseFloat($(id).value); return Number.isFinite(v) ? v : d; };
    const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
    s.sets = Math.max(1, Math.round(val('s-sets', s.sets)));
    s.reps = Math.max(1, Math.round(val('s-reps', s.reps)));
    const radio = (n: string) => dlg.querySelector<HTMLInputElement>(`input[name=${n}]:checked`)?.value;
    s.tolerance = (radio('s-tol') ?? 'normal') as Settings['tolerance'];
    s.hand = (radio('s-hand') ?? 'right') as Settings['hand'];
    s.theme = (radio('s-theme') ?? 'light') as Settings['theme'];
    s.voice = $('s-voice').checked;
    s.formTiming = (radio('s-timing') ?? 'live') as Settings['formTiming'];
    s.cameraId = dlg.querySelector<HTMLSelectElement>('#s-cam')!.value;
    s.mirror = $('s-mirror').checked;
    s.model = (radio('s-model') ?? 'auto') as Settings['model'];
    s.engine = (radio('s-engine') ?? 'auto') as Settings['engine'];
    s.smoothing = { ...s.smoothing, minCutoff: val('s-mc', s.smoothing.minCutoff), beta: val('s-beta', s.smoothing.beta) };
    s.minVisibility = clamp(val('s-vis', s.minVisibility), 0.1, 0.95);
    s.minConfidence = clamp(val('s-conf', s.minConfidence), 0.3, 0.95);
    s.replay = $('s-replay').checked;
    s.replayDelaySec = clamp(Math.round(val('s-delay', s.replayDelaySec)), 2, 30);
    s.classes = parseRoster(dlg.querySelector<HTMLTextAreaElement>('#s-classes')!.value);
    if (s.currentClass && !s.classes.some((c) => c.name === s.currentClass)) s.currentClass = '';
    s.classHeightCm = clamp(Math.round(val('s-height', s.classHeightCm)), 100, 200);
    const a = action();
    const ov: Record<string, Range> = {};
    let changed = false;
    const off: string[] = [];
    for (const c of a.checks) {
      const read = (b: number): number | null => {
        const el = dlg.querySelector<HTMLInputElement>(`input[data-check="${c.id}"][data-bound="${b}"]`);
        if (!el || el.value.trim() === '') return null;
        const v = parseFloat(el.value);
        return Number.isFinite(v) ? v : null;
      };
      const r: Range = [read(0), read(1)];
      ov[c.id] = r;
      if (r[0] !== c.range[0] || r[1] !== c.range[1]) changed = true;
      if (dlg.querySelector<HTMLInputElement>(`input[data-on="${c.id}"]`)?.checked === false) off.push(c.id);
    }
    if (changed) s.overrides[a.id] = ov; else delete s.overrides[a.id];
    if (off.length) s.disabledChecks[a.id] = off; else delete s.disabledChecks[a.id];
  };

  render();
  present(dlg);
  if (focus === 'classes') q<HTMLTextAreaElement>('#s-classes').focus();
}
