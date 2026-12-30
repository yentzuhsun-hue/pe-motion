// 負責：標誌與品牌圖片的網址。今天用哪一個標誌（起跑、扣球一天換一個）、配淺色底還是深色底、
//       網址後面加上檔案內容的版本（?v=…，vite.config.ts 算的）：同名的檔案換了內容，網址就跟著變，不會拿到瀏覽器留著的舊圖。
// 不負責：標誌長什麼樣子——public/brand/ 的檔案直接用，不改形狀、不改顏色。一律用 <img> 載入。
import { isDark } from './theme/theme';

/** 檔名（brand/ 底下的路徑）→ 內容雜湊的前 8 碼 */
declare const __BRAND__: Record<string, string>;

export function brandUrl(file: string): string {
  const v = __BRAND__[file];
  if (!v) throw new Error(`public/brand/ 沒有 ${file}`);
  return `${import.meta.env.BASE_URL}brand/${file}?v=${v}`;
}

export type Look = 'sprint' | 'spike';
/** 一天換一個：照這台裝置的日期，半夜 12 點換。分頁圖示、主畫面圖示、報告圖片固定用起跑的，才不會每天認不得 */
export function lookOf(d = new Date()): Look {
  const day = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  return day % 2 === 0 ? 'sprint' : 'spike';
}
export const logoFile = (dark: boolean, look: Look = lookOf()): string => `${look === 'spike' ? 'alt/logo-spike' : 'logo'}-${dark ? 'dark' : 'light'}.svg`;

/** 頁面上的標誌（img[data-logo="page"]、img[data-logo="live"]）換成今天的、配合那個畫面底色的版本。打開網頁、換主題、回到前景時呼叫 */
export function syncLogos(): void {
  document.querySelectorAll<HTMLImageElement>('img[data-logo]').forEach((i) => {
    const src = brandUrl(logoFile(isDark(i.dataset.logo === 'live' ? 'live' : 'page')));
    if (i.getAttribute('src') !== src) i.src = src;
  });
}

/** 使用者給的四張卡片圖：在首頁各自的球類裡排第一張 */
export const CARD_ART: Record<string, string> = {
  track_crouch_start: 'card-sprint.svg', vb_spike_jump: 'card-spike.svg', bb_layup: 'card-layup.svg', bd_overhead: 'card-smash.svg',
};

/** 這個動作的卡片圖。其他 24 張是用火柴人畫的（scripts/cards.mjs 產生）；匯入的自訂動作沒有圖，回 null */
export const moveArt = (id: string): string | null => CARD_ART[id] ?? (__BRAND__[`moves/${id}.svg`] ? `moves/${id}.svg` : null);

/** 載入一張品牌圖片（畫進 Canvas 用）；載不到回 null，由呼叫的人決定怎麼辦 */
export async function loadBrand(file: string): Promise<HTMLImageElement | null> {
  const i = new Image();
  i.src = brandUrl(file);
  try { await i.decode(); return i; } catch { return null; }
}
