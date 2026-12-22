// 負責：確定樣式檔真的載入了才啟動。樣式檔載入失敗時（學校網路不穩、網站剛換版的那幾秒），瀏覽器照樣執行程式：
//       整頁沒有排版，而且骨架的顏色寫在樣式檔裡，讀到的是空的，骨架會一直畫不出來。這裡自動再要一次。
// 不負責：顏色與主題（theme.ts）。
const loaded = () => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() !== '';

/** 樣式好了就回傳 true（正常情況馬上回來）；重試兩次還是沒有就回傳 false */
export async function ensureStyles(waits: readonly number[] = [300, 1500]): Promise<boolean> {
  if (loaded()) return true;
  const old = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
  if (!old) return false;
  const href = old.href;
  for (const [i, ms] of waits.entries()) {
    await new Promise((r) => setTimeout(r, ms));
    const link = old.cloneNode() as HTMLLinkElement; // 連同 integrity 一起複製：內容不對照樣不收
    // 加上參數：瀏覽器或中間的快取可能記住了「找不到」
    link.href = `${href}${href.includes('?') ? '&' : '?'}retry=${i + 1}`;
    await new Promise<void>((r) => { link.onload = link.onerror = () => r(); document.head.append(link); });
    if (loaded()) return true;
    link.remove();
  }
  return false;
}
