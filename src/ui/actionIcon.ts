// 負責：動作清單、首頁「常用動作」的小圖示——用「身體怎麼擺」裡最有代表性的那張姿勢，畫成單色的人形。
// 不負責：姿勢資料（howToPoses.ts）、畫法（figure.ts 的 icon 模式）。
// 沒有姿勢資料的動作（老師自訂的）回傳 null，用原本的運動分類圖示。
import { buildFigure, figureSvg, type PoseSpec } from './figure';
import type { SafeHtml } from './html';
import { HOW_TO_POSES } from './howToPoses';

// 小圖示很小：站直、手舉高的姿勢只剩一條線，盡量挑手腳張開、膝蓋彎的那張
/** 用第幾張（從 0 算）當圖示；沒列的用第 1 張。挑一眼看得出是什麼動作的那張 */
export const ICON_FRAME: Readonly<Record<string, number>> = {
  squat: 1, lunge: 1, bb_layup: 2, bd_clear: 1, bd_overhead: 1, bs_pitch: 1, track_crouch_start: 1,
  vertical_jump: 1, kinetic_chain: 1, twist_hips: 1, twist_shoulders: 1, vb_serve_over: 2, vb_serve_under: 1, vb_spike_jump: 1,
};

const cache = new Map<string, SafeHtml | null>();

export function actionIcon(id: string): SafeHtml | null {
  if (cache.has(id)) return cache.get(id)!;
  const keys = HOW_TO_POSES[id];
  const k = keys?.[ICON_FRAME[id] ?? 0] ?? keys?.[0];
  const out = k ? figureSvg(((Array.isArray(k.pose) ? k.pose : [k.pose]) as PoseSpec[]).map(buildFigure), k.marks, 2.3, '', { icon: true }) : null;
  cache.set(id, out);
  return out;
}
