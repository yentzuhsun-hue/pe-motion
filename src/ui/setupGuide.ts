// 負責：練習設定頁的俯視站位圖（鏡頭在哪、學生面向哪、建議距離）。
// 不負責：任何狀態（練習設定頁的其他欄位在 index.html，由 app.ts 更新）。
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
