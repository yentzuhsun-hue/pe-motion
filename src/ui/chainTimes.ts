// 負責：動力鏈（慢動作分解）「每一下的順序」——髖轉過去之後，肩膀晚幾秒、手又晚幾秒。
//       練習中顯示「上一下 肩 晚約 0.5 秒」，一組做完在結果頁一下一列。
// 不負責：量（rules/ 的 halfRise）、判定（kinetic_chain.json 的 checks）、存（report.ts 的 RepRecord.measures）。
//
// 為什麼寫「約」、只到 0.1 秒：和貼身感測比對（AUDIT.md 第 70 節），38 次轉身的時間差誤差中位 -0.03 秒，九成在 -0.35～0.19 秒。
import { html, type SafeHtml } from './html';
import type { RepRecord } from './report';

export const CHAIN_ACTION = 'kinetic_chain';
/** 前後兩段：量到的 feature、判定用的檢查、後面那個部位 */
const STEPS = [
  { feature: 'sh_after_hip', check: 'together', part: '肩' },
  { feature: 'hand_after_sh', check: 'hand_early', part: '手' },
] as const;
/** 差不到這麼多（秒）就說「同時」：比量測誤差小，分不出先後 */
export const SAME_S = 0.15;

export interface ChainGap { s: number; part: string; /** 有沒有照順序；這一下無法判定時是 null */ ok: boolean | null }
export interface ChainRep { n: number; gaps: (ChainGap | null)[] }

const gapOf = (r: RepRecord, { feature, check, part }: (typeof STEPS)[number]): ChainGap | null => {
  const s = r.measures?.[feature];
  if (typeof s !== 'number' || !Number.isFinite(s) || r.skipped?.includes(check)) return null;
  return { s, part, ok: r.verdict === 'undetermined' ? null : !r.failed.includes(check) };
};

/** 這一組每一下的先後。無法確認的不算；兩段都沒量到的那一下有算下數、不列出來 */
export function chainReps(reps: readonly RepRecord[], set: number): { list: ChainRep[]; total: number } {
  const mine = reps.filter((r) => r.set === set && !r.partial);
  return { list: mine.map((r, i) => ({ n: i + 1, gaps: STEPS.map((x) => gapOf(r, x)) })).filter((x) => x.gaps.some(Boolean)), total: mine.length };
}

/** 「晚 0.5 秒」「同時」「早 0.3 秒」 */
export const gapText = (s: number): string => (Math.abs(s) < SAME_S ? '同時' : `${s > 0 ? '晚' : '早'} ${Math.abs(s).toFixed(1)} 秒`);

/** 重看的回饋：這一項是不是前後差幾秒（要寫成「同時」「晚幾秒」，不寫負的秒數） */
export const isGap = (actionId: string, feature: string | undefined): boolean => actionId === CHAIN_ACTION && STEPS.some((x) => x.feature === feature);

/** 練習中計數旁邊：最近這一下肩膀比髖晚多少；沒量到就是 null */
export function chainLast(reps: readonly RepRecord[], set: number): { text: string; ok: boolean | null } | null {
  const { list, total } = chainReps(reps, set), last = list[list.length - 1], g = last?.n === total ? last.gaps[0] : null;
  return g ? { text: Math.abs(g.s) < SAME_S ? '同時' : `${g.s > 0 ? '晚' : '早'}約 ${Math.abs(g.s).toFixed(1)} 秒`, ok: g.ok } : null;
}

/** 線最多畫多長（秒）：再久也一樣長，不然別的列會擠在一起 */
const LONG_S = 1.5;

/** 結果頁：一下一列「髖 ─晚 0.5 秒─ 肩 ─晚 0.4 秒─ 手」。線越長隔越久；沒照順序的用橘色虛線 */
export function chainHtml(list: readonly ChainRep[]): SafeHtml {
  const cls = (g: ChainGap | null) => (!g || g.ok === null ? 'na' : g.ok ? 'ok' : 'no');
  const seg = (g: ChainGap | null, part: string) => html`<span class="ch-gap ${cls(g)}" data-css="--w:${Math.max(0, Math.min(LONG_S, g?.s ?? 0)).toFixed(2)}"><em>${g ? gapText(g.s) : '沒看到'}</em></span><b>${part}</b>`;
  const say = (r: ChainRep) => `第 ${r.n} 下：${STEPS.map((x, i) => `${x.part}${r.gaps[i] ? gapText(r.gaps[i]!.s) : '沒看到'}`).join('、')}`;
  return html`<ol class="ch-list">${list.map((r) => html`<li aria-label="${say(r)}"><i>${r.n}</i><span class="ch-row" aria-hidden="true"><b>髖</b>${STEPS.map((x, i) => seg(r.gaps[i], x.part))}</span></li>`)}</ol>`;
}
