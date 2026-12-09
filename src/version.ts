// 負責：版本編號、建置日期、提交代碼（建置時由 vite.config.ts 寫入）。
// 不負責：規則版本（各動作定義檔的 ruleVersion）。
declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;
declare const __BUILD_COMMIT__: string;
declare const __MOVED_TO__: string;
const def = (f: () => string, d: string) => { try { return f(); } catch { return d; } };

const number = def(() => __APP_VERSION__, '開發中');
const date = def(() => __BUILD_DATE__, '');
const commit = def(() => __BUILD_COMMIT__, '');
export const VERSION = { number, date, commit, text: `${number}${date ? `（${date} 建置${commit ? `，${commit}` : ''}）` : ''}` };

/** 網站搬到的新網址（舊網址過渡期才有；建置時設 PE_MOVED_TO）。空字串 = 沒有搬家 */
export const MOVED_TO = def(() => __MOVED_TO__, '');
