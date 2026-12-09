// 負責：相機關著時的「上課步驟」：選動作 → 選學生或匿名 → 架鏡頭（俯視站位圖）→ 開相機對位 → 開始，以及「先用影片試試」。
// 不負責：任何狀態。按鈕都是轉給上方列既有的按鈕（換動作、選學生、用影片），流程和原本一樣。
import { html, type SafeHtml } from './html';
import type { ActionDef } from '../rules/schema';

/** 俯視站位圖：鏡頭固定在下方，學生依拍攝方向轉身。箭頭 = 學生臉朝的方向 */
const FACING: Record<ActionDef['view'], number> = { front: 180, side: 90, oblique45: 135, rearOblique: 45 };
const FACING_TEXT: Record<ActionDef['view'], string> = { front: '面向鏡頭', side: '側身對鏡頭', oblique45: '斜 45 度面向鏡頭', rearOblique: '背對鏡頭偏 45 度' };

export function setupDiagram(a: ActionDef): SafeHtml {
  const deg = FACING[a.view], wide = a.guide === 'wide';
  return html`<figure class="setup-fig" aria-label="${`站位示意：學生${FACING_TEXT[a.view]}，鏡頭在前方${wide ? '約 5–7 公尺' : '約 3–4 公尺'}`}">
    <svg viewBox="0 0 120 120" aria-hidden="true" class="setup-svg">
      <path d="M60 104 L26 40 L94 40 Z" class="fov"/>
      <rect x="50" y="100" width="20" height="12" rx="3" class="cam"/>
      <circle cx="60" cy="106" r="3" class="lens"/>
      <g transform="rotate(${deg} 60 44)">
        <ellipse cx="60" cy="44" rx="13" ry="8" class="body"/>
        <circle cx="60" cy="44" r="6" class="head"/>
        <path d="M60 36 L60 24 M55 29 L60 24 L65 29" class="face"/>
      </g>
      <path d="M100 44 L100 104" class="dist"/>
      <path d="M96 48 L100 44 L104 48 M96 100 L100 104 L104 100" class="dist"/>
    </svg>
    <figcaption><b>站位（從上往下看）</b>學生${FACING_TEXT[a.view]}；鏡頭在前方${wide ? '約 5–7 公尺，移動範圍都要入鏡' : '約 3–4 公尺'}，高度約腰部、橫放。距離是建議值，以全身入鏡為準。</figcaption>
  </figure>`;
}

export interface SetupState { action: ActionDef; who: string; anonymous: boolean }

export function setupSteps(s: SetupState): SafeHtml {
  return html`<div class="setup-grid"><ol class="setup-steps">
    <li><span class="n">1</span><span class="t">動作：<b>${s.action.name}</b></span><button class="btn small" data-setup="action">換動作</button></li>
    <li><span class="n">2</span><span class="t">學生：<b>${s.who}</b>${s.anonymous ? '（不記名）' : ''}</span><button class="btn small" data-setup="student">${s.anonymous ? '選班級' : '換學生'}</button></li>
    <li><span class="n">3</span><span class="t">架鏡頭：${s.action.viewHint}</span></li>
    <li><span class="n">4</span><span class="t">開相機，學生全身入鏡、站直不動 3 秒完成對位</span></li>
    <li><span class="n">5</span><span class="t">對好位就自動開始</span></li>
  </ol>${setupDiagram(s.action)}</div>
  <p class="setup-try">還沒準備好學生？<button class="btn small" data-setup="file">先用一支影片試試</button></p>
  <p class="setup-try">不開相機也能上課（裝置跑不動、有學生不想入鏡）：<button class="btn small" data-setup="observe">老師觀察記錄</button></p>`;
}
