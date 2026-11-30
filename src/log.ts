// 負責：給老師與開發者看的紀錄——誤差、信心度、被跳過的檢查、推估方法，一律只寫進瀏覽器 console。
// 不負責：學生畫面。這裡的任何內容都不能出現在學生看得到的地方（另一個出口是老師報告的附註，見 ui/report.ts）。

const PREFIX = '[PE MOTION]';

export const log = {
  /** 一次動作結算：分數、扣分、跳過的項目與原因 */
  rep(data: Record<string, unknown>): void { console.info(`${PREFIX} 結算`, data); },
  info(msg: string, data?: unknown): void { if (data === undefined) console.info(`${PREFIX} ${msg}`); else console.info(`${PREFIX} ${msg}`, data); },
};
