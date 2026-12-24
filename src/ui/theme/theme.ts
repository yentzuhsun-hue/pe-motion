// 負責：切換主題（淺色〔預設〕/ 深色球場 / 投影高對比 / 戶外高對比），並把 tokens.css 的色票提供給 Canvas 使用。
// 不負責：定義顏色——顏色只寫在 tokens.css。這裡只讀 CSS 變數，不得出現任何色碼。

export type ThemeName = 'court' | 'contrast' | 'light' | 'outdoor';

export const THEME_LABEL: Record<ThemeName, string> = { light: '淺色', court: '深色球場', contrast: '投影高對比', outdoor: '戶外高對比' };

const KEYS = [
  'bg', 'surface', 'surface-2', 'line-2', 'text', 'muted', 'dim', 'c-vb', 'pass', 'form', 'safety', 'polish', 'info',
  'video-dim', 'guide-scrim', 'guide-line', 'skeleton-bg-a', 'skeleton-bg-b',
  'bone-a', 'bone-b', 'bone-outline', 'joint', 'joint-ring',
  'fig-skin', 'fig-palm', 'fig-hair', 'fig-shirt', 'fig-shorts', 'fig-shoe', 'ball-bb', 'ball-vb', 'ball-bs', 'ball-seam', 'ball-tt', 'ball-sc', 'mitt', 'mitt-web', 'bat-fore', 'bat-back',
  'chart-bg', 'chart-track', 'chart-text', 'chart-muted', 'chart-partial',
] as const;

export type Palette = Record<(typeof KEYS)[number], string>;

let cache: Palette | null = null;
const listeners = new Set<() => void>();

/** 目前主題的色票（從 CSS 變數讀出，切換主題時更新） */
export function palette(): Palette {
  if (cache) return cache;
  const cs = getComputedStyle(document.documentElement);
  cache = Object.fromEntries(KEYS.map((k) => [k, cs.getPropertyValue(`--${k}`).trim()])) as Palette;
  return cache;
}

export function applyTheme(name: ThemeName): void {
  document.documentElement.dataset.theme = name;
  cache = null;
  // 瀏覽器網址列顏色也跟著主題走
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
  meta.content = palette().bg;
  listeners.forEach((fn) => fn());
}

export function onThemeChange(fn: () => void): void { listeners.add(fn); }
