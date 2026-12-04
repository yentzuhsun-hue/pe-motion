// 負責：把資料寫成試算表能安全打開的 CSV。文字欄位一律當文字，不會被 Excel、Numbers、LibreOffice 當成公式執行。
// 不負責：欄位內容（report.ts）。
//
// 為什麼需要：暱稱、班級、自訂動作的名稱都是使用者輸入。「=HYPERLINK(...)」這種內容寫進 CSV，老師打開檔案時會變成公式（CSV Injection）。
// 作法（依 OWASP 建議）：文字一律用雙引號包起來；開頭是公式字元的，前面加一個半形單引號。數字欄位由程式產生，維持數字格式。

export type Cell = string | { n: number | null; digits?: number; pct?: boolean };
export const numCell = (n: number | null | undefined, digits?: number): Cell => ({ n: n ?? null, digits });
export const pctCell = (ratio: number | null | undefined): Cell => ({ n: ratio === null || ratio === undefined ? null : Math.round(ratio * 100), pct: true });

/** 開頭的空白、不可見字元跳過之後，第一個字是公式字元（含全形，部分中文、日文版試算表會認） */
const FORMULA = /^[\s\u0000-\u001f\u007f-\u00a0\u200b-\u200f\u2028-\u202f\u2060\ufeff]*[=+\-@|%＝＋－＠−｜％]/;

/** 文字中間的分隔符號後面接公式字元：分號、Tab 分隔的地區設定會在這裡切開成新的一格 */
const INNER = /([,;|][\s\u00a0]*)(?=[=+\-@＝＋－＠−])/g;

export function textCell(v: string): string {
  // 先拿掉控制字元；換行與 Tab 換成空白（有些軟體會把引號裡的換行拆成新的一列）
  const t = v.replace(/\r\n?|\n|\t|\u2028|\u2029/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').replace(INNER, "$1'");
  return `"${(FORMULA.test(v) || FORMULA.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
}

export function cell(c: Cell): string {
  if (typeof c === 'string') return textCell(c);
  if (c.n === null || !Number.isFinite(c.n)) return '';
  return `${c.digits === undefined ? c.n : c.n.toFixed(c.digits)}${c.pct ? '%' : ''}`;
}

/** 開頭的 BOM 讓 Excel 認得中文；換行用 CRLF（RFC 4180） */
export const toCsv = (rows: Cell[][]): string => `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
