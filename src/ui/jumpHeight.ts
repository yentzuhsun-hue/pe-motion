// 負責：原地跳高的公分——髖部升高（身高的比例）換成公分、這組最高、每一次的長條、要唸出來的那句話。
// 不負責：量（rules/ 的 jump feature）、存（report.ts 的 RepRecord.measures，只存身高的比例，不存身高）。
//
// 怎麼量：站直不動時的髖部高度，和空中髖部最高點的差（actions/vertical_jump.json）。單位是「個身高」，乘上身高就是公分。
// 為什麼不用滯空時間：每秒 30 張時差一張就差約 4 公分；同一下真人跳躍，取不同的張，滯空換算會在 11–20 公分之間跑，
// 這個量法只差約 1 公分（AUDIT.md 第 44 節）。
// 身高只放在記憶體，關掉網頁就沒了；不寫進紀錄、報告、儲存空間。
import { html, type SafeHtml } from './html';
import type { RepRecord } from './report';

export const JUMP_ACTION = 'vertical_jump';
export const JUMP_FEATURE = 'jump';
export const BODY_MIN = 120, BODY_MAX = 220;

/** 同一下重複量差約 1 公分；比之前最高多這麼多公分，才說「比剛剛高」 */
export const BETTER_CM = 2;

export const toCm = (rise: number, bodyCm: number): number => Math.round(rise * bodyCm);

/** 填的身高：整數、在範圍裡才算數；空白或亂填是 null（用全班平均） */
export function parseBody(v: string): number | null {
  const n = Math.round(Number(v.trim()));
  return v.trim() !== '' && Number.isFinite(n) && n >= BODY_MIN && n <= BODY_MAX ? n : null;
}

export interface Jump { /** 這組的第幾次 */ n: number; rise: number }
export interface JumpSet { list: Jump[]; /** 最高的那一次；都沒量到是 null */ best: Jump | null; /** 最後一次有沒有量到 */ last: Jump | null }

export function jumpSet(reps: readonly RepRecord[], set: number): JumpSet {
  const list: Jump[] = [];
  let n = 0, last: Jump | null = null;
  for (const r of reps) {
    if (r.set !== set || r.partial) continue;
    n++;
    const v = r.measures?.[JUMP_FEATURE];
    last = typeof v === 'number' && Number.isFinite(v) ? { n, rise: v } : null;
    if (last) list.push(last);
  }
  return { list, best: list.reduce<Jump | null>((b, x) => (!b || x.rise > b.rise ? x : b), null), last };
}

/** 跳完唸出來的那句話（畫面也顯示） */
export function jumpText(rise: number, prevBest: Jump | null, bodyCm: number): string {
  const cm = toCm(rise, bodyCm);
  return `約 ${cm} 公分${prevBest && cm - toCm(prevBest.rise, bodyCm) >= BETTER_CM ? '，比剛剛高！' : ''}`;
}

/** 長條最多標幾次的數字；再多就只標最高的那一次 */
const LABEL_MAX = 8;

/** 每一次的長條：最高的那一次用藍色，其他灰色（不是對錯） */
export function jumpBarsHtml(s: JumpSet, bodyCm: number): SafeHtml {
  const top = s.best?.rise ?? 1;
  const bars = s.list.map((x) => {
    const best = x === s.best;
    return html`<li class="${best ? 'ok' : 'na'}" data-css="--h:${Math.max(4, (x.rise / top) * 100).toFixed(1)}%"><b>${best || s.list.length <= LABEL_MAX ? toCm(x.rise, bodyCm) : ''}</b><i></i><span>${x.n}</span></li>`;
  });
  return html`<div class="rn-chart" role="img" aria-label="${`每一次跳多高：${s.list.map((x) => `第 ${x.n} 次約 ${toCm(x.rise, bodyCm)} 公分`).join('、')}`}"><ol class="rn-bars">${bars}</ol></div>`;
}

/** 結果下面那句：用誰的身高算的 */
export const bodyNote = (own: number | null, classCm: number): string => (own !== null
  ? `用你的身高 ${own} 公分換算。`
  : `還沒填你的身高，先用 ${classCm} 公分換算。填了會更準。`);
