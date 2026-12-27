// 負責：深蹲、伏地挺身「每一下的數字」——每一下最低的關節角度（約、取到 5 度）、這組前後比有沒有變。
//       練習中顯示「上一下 約 55°」，一組做完在結果頁畫成長條。
// 不負責：量（rules/ 的 depth feature）、存（report.ts 的 RepRecord.measures）。
//
// 為什麼只有深蹲和伏地挺身：
// - 這兩個動作每一下都有一個和提示直接對應的角度（「膝蓋彎到約 90 度」「手肘彎到約 90 度」）。
// - 用真人影片量過同一組每一下的差（AUDIT.md 第 22 節）：同一個人、同一台鏡頭、看起來一樣的動作，
//   深蹲每一下差 1–9 度，伏地挺身差 4 度；幀率減半，數字差 2 度以內。
// - 深蹲的膝角和動作捕捉比過（9 位成人、195 下，AUDIT.md 第 58 節）：差的中位數 3 度，90% 在 9 度內，最多 16 度。
//   伏地挺身沒有這種比對（研究平均誤差約 7 度，換一個姿態模型差 3–17 度）。
//   所以數字取到 5 度、前面加「約」，只拿來跟自己這組前後比，不跟別人比。
// - 分析太慢會漏掉最低點。用真人影片的關鍵點試過：
//   - 平均抽成約 7 張／秒，每一下最多差 5 度；5 張／秒差到 8 度；4 張／秒差到 11 度。
//   - 最壞的情況：剛好在最低點少了一段。少 200 毫秒最多差 7 度，少 300 毫秒差到 10.5 度。
//   所以這一下分析時兩張之間隔超過 REP_GAP_MAX_MS，就不列這一下的角度（ui/app.ts 記錄）。
//   電腦版 Chrome 實測（每秒 21–25 張）：按「開始」後第一下最長隔 117–171 毫秒，之後 50–83 毫秒。
import { CONFIG } from '../config';
import { inRange, type Range } from '../rules/engine';
import { html, type SafeHtml } from './html';
import type { RepRecord } from './report';

export interface RepNumberSpec {
  /** RepRecord.measures 的 feature（動作定義 reportFields 也要有） */
  feature: string;
  /** 用這個 feature 判定的檢查；這一下沒評到這項（看不到關節）就不顯示數字 */
  check: string;
  label: string;
  /** 練習中 HUD 的短名稱 */
  short: string;
  /** 角度變小（彎得多）、變大（彎得少）時怎麼說 */
  more: string;
  less: string;
  /** 量得到的最低角度：量到這個值代表「這麼多或更低」，寫成「≤ 45°」 */
  floor?: number;
}

export const REP_NUMBER: Readonly<Record<string, RepNumberSpec>> = {
  squat: { feature: 'depth', check: 'depth', label: '每一下的最低膝角', short: '膝角', more: '蹲得比較深', less: '蹲得比較淺', floor: CONFIG.standing.minDeg },
  pushup: { feature: 'depth', check: 'depth', label: '每一下的最低肘角', short: '肘角', more: '下去得比較低', less: '下去得比較少' },
};

/** 這一下分析時兩張之間最多隔多久（毫秒），超過就不列角度 */
export const REP_GAP_MAX_MS = 200;

/** 這組前後差幾度才說「有變」：真人影片同一組每一下最多差 9 度，取 10 度 */
export const TREND_MIN_DEG = 10;
/** 至少做幾下才比前後（前三分之一和後三分之一各至少 2 下） */
export const TREND_MIN_REPS = 6;

export interface RepNumber {
  /** 這一組的第幾下（確認過的那幾下裡的第幾下，沒有數字的也算） */
  n: number;
  deg: number;
  /** 有沒有在目標範圍裡；沒有目標、這一下「無法判定」時是 null（灰色，不用達成的顏色） */
  ok: boolean | null;
}

/** 角度取到 5 度 */
export const about = (deg: number): number => Math.round(deg / 5) * 5;

/** 是不是量到底了（再低也只會給這個數字） */
export const atFloor = (deg: number, spec: Pick<RepNumberSpec, 'floor'>): boolean => spec.floor !== undefined && deg <= spec.floor;
/** 一下的數字：「約 55°」；量到底的寫「≤ 45°」 */
export const degText = (deg: number, spec: Pick<RepNumberSpec, 'floor'>): string => (atFloor(deg, spec) ? `≤ ${spec.floor}°` : `約 ${about(deg)}°`);

export interface RepNumbers {
  /** 有數字的那幾下 */
  nums: RepNumber[];
  /** 這一組確認過的下數 */
  total: number;
  /** 因為分析太慢沒列的下數 */
  slow: number;
}

/**
 * 這一組每一下的角度。無法確認的不算；這項沒評到（看不到關節）、分析太慢（slow 回傳 true）的那一下有算下數、不列數字。
 */
export function repNumbers(reps: readonly RepRecord[], set: number, spec: RepNumberSpec, target: Range | null, slow: (r: RepRecord) => boolean = () => false): RepNumbers {
  const nums: RepNumber[] = [];
  let total = 0, slowN = 0;
  for (const r of reps) {
    if (r.set !== set || r.partial) continue;
    total++;
    if (slow(r)) { slowN++; continue; }
    const v = r.measures?.[spec.feature];
    if (r.skipped?.includes(spec.check) || typeof v !== 'number' || !Number.isFinite(v)) continue;
    nums.push({ n: total, deg: v, ok: target && r.verdict !== 'undetermined' ? inRange(v, target) : null });
  }
  return { nums, total, slow: slowN };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 這組前三分之一和後三分之一的平均差（後 − 前，度）；下數不夠時是 null */
export function trendDelta(nums: readonly RepNumber[]): number | null {
  if (nums.length < TREND_MIN_REPS) return null;
  const k = Math.floor(nums.length / 3);
  return mean(nums.slice(-k).map((x) => x.deg)) - mean(nums.slice(0, k).map((x) => x.deg));
}

/** 前後差超過 TREND_MIN_DEG 才說；沒變就不說（不用「很穩定」這種量不出來的話） */
export function trendText(nums: readonly RepNumber[], spec: RepNumberSpec): string | null {
  const d = trendDelta(nums);
  if (d === null || Math.abs(d) < TREND_MIN_DEG) return null;
  const deg = Math.max(TREND_MIN_DEG, about(Math.abs(d)));
  return d > 0
    ? `後面幾下${spec.less}：角度比前面幾下大了約 ${deg} 度。累了就先休息，再照提示做。`
    : `後面幾下${spec.more}：角度比前面幾下小了約 ${deg} 度。`;
}

/** 長條最多標幾下的數字；再多就只標最深、最淺 */
const LABEL_MAX = 12;

/**
 * 結果頁的長條：角度越小（彎得越多）長條越高；虛線是目標（例：深蹲 100 度以內）。
 * 在目標裡是藍色，沒到是橘色；沒有目標、這一下無法判定時是灰色。
 */
export function repBarsHtml(nums: readonly RepNumber[], spec: RepNumberSpec, target: Range | null): SafeHtml {
  // 0 度到 180 度（打直）：長條高度 = 彎了多少
  const h = (deg: number) => Math.max(4, Math.min(100, ((180 - deg) / 180) * 100));
  const limit = target ? (target[1] ?? target[0]) : null;
  const all = nums.length <= LABEL_MAX;
  const lo = Math.min(...nums.map((x) => x.deg)), hi = Math.max(...nums.map((x) => x.deg));
  const show = (x: RepNumber) => all || x.deg === lo || x.deg === hi;
  const bars = nums.map((x) => html`<li class="${x.ok === null ? 'na' : x.ok ? 'ok' : 'no'}" data-css="--h:${h(x.deg).toFixed(1)}%"><b>${!show(x) ? '' : atFloor(x.deg, spec) ? `≤${spec.floor}°` : `${about(x.deg)}°`}</b><i></i><span>${x.n}</span></li>`);
  // 目標線放在 ol 裡（絕對定位），高度和長條用同一個基準；「目標幾度」寫在圖的上面，放在線上會蓋到最後一條和它的數字
  const line = limit === null ? html`` : html`<li class="rn-target" data-css="--h:${h(limit).toFixed(1)}%"></li>`;
  const key = limit === null ? html`` : html`<p class="rn-key"><i></i>目標 ${about(limit)}°</p>`;
  const desc = `${spec.label}：${nums.map((x) => (atFloor(x.deg, spec) ? `第 ${x.n} 下 ${spec.floor} 度以下` : `第 ${x.n} 下約 ${about(x.deg)} 度`)).join('、')}${limit === null ? '' : `。目標 ${about(limit)} 度`}`;
  return html`<div class="rn-chart" role="img" aria-label="${desc}">${key}<ol class="rn-bars">${line}${bars}</ol></div>`;
}
