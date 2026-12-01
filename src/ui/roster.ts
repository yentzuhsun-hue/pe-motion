// 負責：班級名單（只有班級名稱與人數）的解析、座號標籤、下一位座號、還沒測到的座號。
// 不負責：任何姓名或身分資料——名單只存「701 有 30 號」這種資訊，不存學生姓名。
//         畫面（app.ts 上方列、settingsDialog.ts 課堂分頁）與報告統計（report.ts）。

export interface ClassRoster {
  /** 班級名稱，例：701、三年二班 */
  name: string;
  /** 座號 1..size */
  size: number;
}

export const ROSTER_DEFAULT_SIZE = 30;
export const ROSTER_MAX_SIZE = 60;
const MAX_NAME = 12;
const MAX_CLASSES = 40;

/**
 * 設定頁的文字框 → 名單。每行一班：「班級 人數」，中間用空白、逗號或 Tab 分隔；
 * 沒寫人數就用 30。重複的班級只留第一個。
 */
export function parseRoster(text: string): ClassRoster[] {
  const out: ClassRoster[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const m = /^(.+?)(?:[\s,，、\t]+(\d+)\s*(?:人)?)?$/.exec(t);
    if (!m) continue;
    const name = m[1].trim().slice(0, MAX_NAME);
    if (!name || out.some((c) => c.name === name)) continue;
    const n = m[2] ? parseInt(m[2], 10) : ROSTER_DEFAULT_SIZE;
    out.push({ name, size: Math.min(ROSTER_MAX_SIZE, Math.max(1, n)) });
    if (out.length >= MAX_CLASSES) break;
  }
  return out;
}

export function rosterText(list: ClassRoster[]): string {
  return list.map((c) => `${c.name} ${c.size}`).join('\n');
}

/** 報告與時間軸上的標籤：「701 5號」；不分班時就是老師輸入的座號或暱稱 */
export function seatLabel(klass: string, seat: number): string {
  return `${klass} ${seat}號`;
}

/**
 * 按「下一位」時的座號：往後找第一個這堂課還沒測過的座號；
 * 後面都測過了就從 1 號再找一輪（補測請假回來的同學）；全部都測過就停在最後一號。
 */
export function nextSeat(size: number, cur: number, done: ReadonlySet<number>): number {
  for (let i = 1; i <= size; i++) {
    const s = ((cur - 1 + i) % size) + 1;
    if (!done.has(s)) return s;
  }
  return Math.min(size, cur + 1);
}

/** 還沒測到的座號 */
export function missingSeats(size: number, done: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (let s = 1; s <= size; s++) if (!done.has(s)) out.push(s);
  return out;
}

/** 連續的座號縮寫：[1,2,3,7,9,10] → 「1–3、7、9–10」 */
export function seatRanges(seats: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < seats.length; ) {
    let j = i;
    while (j + 1 < seats.length && seats[j + 1] === seats[j] + 1) j++;
    parts.push(j === i ? String(seats[i]) : `${seats[i]}–${seats[j]}`);
    i = j + 1;
  }
  return parts.join('、');
}
