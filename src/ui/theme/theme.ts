// 負責：切換主題（淺色〔預設〕/ 深色球場 / 投影高對比 / 戶外高對比）、測量畫面換成深色配色，並把 tokens.css 的色票提供給 Canvas 使用。
// 不負責：定義顏色——顏色只寫在 tokens.css。這裡只讀 CSS 變數，不得出現任何色碼。

export type ThemeName = 'court' | 'contrast' | 'light' | 'outdoor';

export const THEME_LABEL: Record<ThemeName, string> = { light: '淺色', court: '深色球場', contrast: '投影高對比', outdoor: '戶外高對比' };

const KEYS = [
  'bg', 'surface', 'surface-2', 'line-2', 'text', 'muted', 'dim', 'primary', 'primary-ink', 'good', 'form', 'safety', 'polish', 'info', 'chrome',
  'video-dim', 'guide-scrim', 'guide-line', 'skeleton-bg-a', 'skeleton-bg-b',
  'bone', 'bone-outline', 'joint', 'joint-ring', 'ov-ok', 'ov-fix', 'ov-alert', 'ov-info', 'ov-ink',
  'fig-bg', 'fig-bg-a', 'fig-bg-b', 'fig-haze', 'fig-line', 'fig-ink', 'fig-note', 'fig-skin', 'fig-palm', 'fig-tone', 'fig-cloth', 'fig-trim', 'fig-neck', 'fig-hair', 'fig-hair-line', 'fig-shoe', 'ball-bb', 'ball-vb', 'ball-bs', 'ball-seam', 'ball-tt', 'ball-sc', 'baton', 'mitt', 'mitt-web', 'bat-fore', 'bat-back',
  'chart-bg', 'chart-track', 'chart-text', 'chart-muted', 'chart-partial',
] as const;

export type Palette = Record<(typeof KEYS)[number], string>;

let cache: Palette | null = null;
const listeners = new Set<() => void>();
/** 設定裡選的主題；現在是不是測量畫面 */
let chosen: ThemeName = 'light', live = false;

const root = () => document.documentElement;
function read(): Palette {
  const cs = getComputedStyle(root());
  return Object.fromEntries(KEYS.map((k) => [k, cs.getPropertyValue(`--${k}`).trim()])) as Palette;
}

/** 目前主題的色票（從 CSS 變數讀出，切換主題時更新） */
export function palette(): Palette { return (cache ??= read()); }

/** 指定主題的色票，不管畫面現在用哪一組（匯出的報告圖片一律用淺色，配淺色底的標誌） */
export function paletteOf(name: ThemeName): Palette {
  const now = root().dataset.theme;
  root().dataset.theme = name;
  const p = read();
  if (now === undefined) delete root().dataset.theme; else root().dataset.theme = now;
  return p;
}

/** 測量畫面一律深色（投影看得清楚）；自己選了高對比、戶外的照他選的 */
const themeOf = (where: 'page' | 'live'): ThemeName => (where === 'live' && chosen === 'light' ? 'court' : chosen);
/** 一般頁面（page）、測量畫面（live）是不是深色底：標誌要用對應的版本 */
export const isDark = (where: 'page' | 'live'): boolean => { const t = themeOf(where); return t === 'court' || t === 'contrast'; };

function paint(): void {
  root().dataset.theme = themeOf(live ? 'live' : 'page');
  cache = null;
  // 瀏覽器網址列的顏色也跟著走
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
  meta.content = palette().chrome;
  listeners.forEach((fn) => fn());
}

export function applyTheme(name: ThemeName): void { chosen = name; paint(); }

/** 進到、離開測量畫面 */
export function measuring(on: boolean): void { if (on !== live) { live = on; paint(); } }

export function onThemeChange(fn: () => void): void { listeners.add(fn); }
