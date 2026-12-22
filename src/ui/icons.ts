// 負責：介面用到的 SVG 圖示（線條圖示，顏色跟著 currentColor）。全部內嵌，不連外部圖示庫。
// 不負責：任何邏輯。

import type { Category } from '../rules/schema';
import { html, type SafeHtml } from './html';

/** 圖示都是程式碼裡的常數，用標籤模板寫，不接受任何變數 */
const svg = (s: TemplateStringsArray): SafeHtml =>
  html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${html(s)}</svg>`;

export const ICON = {
  logo: html`<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--pass)"/><path d="M9 22l5-6 4 3 5-8" stroke="var(--pass-ink)" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="23" cy="11" r="2.4" fill="var(--pass-ink)"/></svg>`,
  chevron: svg`<path d="M6 9l6 6 6-6"/>`,
  expand: svg`<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>`,
  lock: svg`<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>`,
  skeleton: svg`<circle cx="12" cy="4.5" r="2"/><path d="M12 7v7M7 9.5l5 1.5 5-1.5M9 21l3-7 3 7"/>`,
  report: svg`<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`,
  settings: svg`<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>`,
  close: svg`<path d="M6 6l12 12M18 6L6 18"/>`,
  safety: svg`<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>`,
  form: svg`<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>`,
  polish: svg`<path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>`,
  good: svg`<path d="M5 12.5l4.5 4.5L19 7"/>`,
  info: svg`<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>`,
  pause: svg`<path d="M9 5v14M15 5v14"/>`,
  play: svg`<path d="M8 5l11 7-11 7z"/>`,
  next: svg`<path d="M6 5l9 7-9 7zM18 5v14"/>`,
  stepBack: svg`<path d="M15 6l-7 6 7 6"/>`,
  stepFwd: svg`<path d="M9 6l7 6-7 6"/>`,
  reset: svg`<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v5h5"/>`,
  rec: svg`<circle cx="12" cy="12" r="6" fill="currentColor"/>`,
  stop: svg`<rect x="6" y="6" width="12" height="12" rx="2"/>`,
  flag: svg`<path d="M5 21V4h12l-2 4 2 4H5"/>`,
  camera: svg`<rect x="3" y="7" width="18" height="12" rx="3"/><path d="M8 7l1.5-3h5L16 7"/><circle cx="12" cy="13" r="3.5"/>`,
  /** 前後鏡頭：相機加上兩個繞圈的箭頭 */
  sound: svg`<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.5a8 8 0 0 1 0 11"/>`,
  mute: svg`<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>`,
  zoom: svg`<circle cx="11" cy="11" r="7"/><path d="M16 16l4.5 4.5M8 11h6M11 8v6"/>`,
  flipCam: svg`<rect x="3" y="7" width="18" height="12" rx="3"/><path d="M8 7l1.5-3h5L16 7"/><path d="M8.5 12.5a3.5 3.5 0 0 1 6.2-1.8M15.5 13.5a3.5 3.5 0 0 1-6.2 1.8"/><path d="M14.8 9v1.8H13M9.2 17v-1.8H11"/>`,
  /** 轉向：手機加上轉向的箭頭 */
  rotate: svg`<rect x="7" y="3" width="10" height="16" rx="2"/><path d="M11 16h2"/><path d="M3 14a8 8 0 0 0 5 6M3 14l-.5 3M3 14l3 .5"/>`,
  mirror: svg`<path d="M12 3v18M8 7L3 17h5zM16 7l5 10h-5z"/>`,
  user: svg`<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>`,
  download: svg`<path d="M12 4v12M6 10l6 6 6-6M4 20h16"/>`,
  help: svg`<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01"/>`,
  /** 結果標記（勾、驚嘆號、問號）：畫在圓底上，三個一樣重、一樣大，放在正中間 */
  check: svg`<path d="M5.5 12.6l4.3 4.3 8.7-9.3"/>`,
  bang: svg`<path d="M12 4.6v8.6M12 18.9v.1"/>`,
  cross: svg`<path d="M6 6l12 12M18 6L6 18"/>`,
  question: svg`<path d="M8 8.7a4 4 0 1 1 5.9 3.5c-1.3.7-1.9 1.3-1.9 2.6M12 18.9v.1"/>`,
  dash: svg`<path d="M7 12h10"/>`,
  film: svg`<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9v6l5-3z"/>`,
  delay: svg`<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>`,
  replay: svg`<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M10 9.5v5l4-2.5z"/>`,
  trash: svg`<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>`,
  more: svg`<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>`,
  back: svg`<path d="M15 5l-7 7 7 7"/>`,
  chevronR: svg`<path d="M9 6l6 6-6 6"/>`,
  home: svg`<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>`,
  compare: svg`<rect x="3" y="4" width="8" height="16" rx="2"/><rect x="13" y="4" width="8" height="16" rx="2"/><path d="M7 9v6M17 9v6"/>`,
  star: svg`<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>`,
  search: svg`<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>`,
};

/** 各運動分類的圖示 */
export const SPORT_ICON: Record<Category, SafeHtml> = {
  體能: svg`<path d="M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12"/>`,
  籃球: svg`<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.6 5.6c3.5 3.5 3.5 9.3 0 12.8M18.4 5.6c-3.5 3.5-3.5 9.3 0 12.8"/>`,
  排球: svg`<circle cx="12" cy="12" r="9"/><path d="M12 3c0 5 2.5 8 7.8 9.6M12 12c-4.3 2.5-6 6-5.4 8.4M12 12c-4.6-2.3-7.8-1.6-9 .5M12 3c-2 1.4-3 4.5-2.4 7.6"/>`,
  桌球: svg`<circle cx="10" cy="10" r="6.5"/><path d="M14.6 14.6L20 20"/><circle cx="19" cy="5" r="1.6"/>`,
  羽球: svg`<circle cx="7" cy="17" r="3"/><path d="M9.2 14.8L18 4M9.2 14.8L20 9M9.2 14.8l3.3-11M11 9.5l5 1M13.5 6.5l4.5 1.5"/>`,
  田徑: svg`<circle cx="15" cy="4" r="2"/><path d="M14 7l-3 5 4 2-2 6M11 12l-4 1M14 8l4 3M15 14l3 4"/>`,
  棒壘球: svg`<circle cx="12" cy="12" r="9"/><path d="M7.5 4.2c2.2 2.1 2.2 13.5 0 15.6M16.5 4.2c-2.2 2.1-2.2 13.5 0 15.6"/>`,
};

/** 對位畫面的站位示意（正面 / 側面 / 斜 45 度） */
export const VIEW_ICON: Record<'front' | 'side' | 'oblique45' | 'rearOblique', SafeHtml> = {
  front: svg`<circle cx="12" cy="4" r="2"/><path d="M12 6.5v7M7 9l5 1.5L17 9M9 21l3-7.5 3 7.5"/>`,
  side: svg`<circle cx="12" cy="4" r="2"/><path d="M12 6.5l-.5 7M11.5 9l3.5 2.5M11.5 13.5l-2 7.5M11.5 13.5l2.5 7.5"/>`,
  oblique45: svg`<circle cx="12" cy="4" r="2"/><path d="M12 6.5l-.3 7M8.5 9.5l3.3.8 4-1.8M11.7 13.5l-2.5 7.5M11.7 13.5l3 7.5"/>`,
  rearOblique: svg`<circle cx="7" cy="6" r="1.6"/><path d="M7 8v5M7 13l-2 6M7 13l2 6"/><circle cx="16" cy="5" r="1.4"/><path d="M16 6.5v4.5M16 11l-1.6 5M16 11l1.6 5M7 10l4.5 0"/>`,
};

export const CATEGORY_COLOR: Record<Category, string> = {
  體能: 'var(--c-fit)', 籃球: 'var(--c-bb)', 排球: 'var(--c-vb)', 桌球: 'var(--c-tt)', 羽球: 'var(--c-bd)', 田徑: 'var(--c-tr)', 棒壘球: 'var(--c-bs)',
};
