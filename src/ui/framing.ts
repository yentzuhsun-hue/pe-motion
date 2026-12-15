// 負責：從一段片段的骨架點看「人有沒有整個拍進畫面」——腳跑出畫面下緣、頭跑出上緣、身體跑出左右邊，
//       給一句怎麼擺手機的建議（重看時顯示）。
// 用的是模型替畫面外關節預測的位置（座標 > 1 或 < 0），不是可見度：鞋子顏色暗、側面被擋住時可見度也會低，但點其實還在畫面裡。
// 實測（2026-12-15，dev/poses 的公開影片關鍵點，抽幀人工核對 6 支）：
//   腳被裁掉的轉體、半身深蹲、慢動作投球、打擊 4 支 → 99–100% 的幀判成腳在畫面外；
//   腳剛好貼著下緣的側面深蹲 → 52%；全身入鏡的深蹲（kb_goblet_squat）→ 0%。
//   其他回歸測試當成全身入鏡的影片（kb_racked_squat、pushups_interval、bsb_ryu_480p）也是 0%，這幾支沒有逐支抽幀核對。
// 不負責：判定動作做得好不好；這裡只看拍攝位置。不看影像，只看骨架座標。
import type { PosePoint } from '../pose/landmarker';
import { LANDMARK_INDEX } from '../pose/landmarks';
import type { ActionDef } from '../rules/schema';

export type FramingIssue = 'feet' | 'head' | 'side';

/** 給學生看的一句話：哪裡跑出畫面、手機怎麼放 */
export const FRAMING_TEXT: Record<FramingIssue, string> = {
  feet: '腳跑出畫面下面了：手機往後放遠一點、放在腰的高度，離鏡頭最近的時候也要拍到腳。',
  head: '頭跑出畫面上面了：手機往後放遠一點，頭上要留一點空間。',
  side: '身體跑到畫面外面了：在畫面中間做。',
};

/** 超過這個比例的幀有問題，或在關鍵時刻有問題，才提醒 */
export const FRAMING_MIN_SHARE = 0.2;

const idx = (names: string[]) => names.map((n) => LANDMARK_INDEX[n as keyof typeof LANDMARK_INDEX]);
const FOOT_L = idx(['left_ankle', 'left_heel', 'left_foot_index']);
const FOOT_R = idx(['right_ankle', 'right_heel', 'right_foot_index']);
const TRUNK = idx(['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip']);
const NOSE = LANDMARK_INDEX.nose;

/** 這個動作用不用得到腳、頭（用不到的部位跑出畫面不用提醒） */
export function framingNeeds(a: ActionDef): { feet: boolean; head: boolean } {
  const used = JSON.stringify([a.metrics, a.landmarksRequired ?? [], a.checks.map((c) => c.parts ?? [])]);
  return { feet: /ankle|heel|foot/.test(used), head: !!a.needs?.calibration || /nose|eye|ear/.test(used) };
}

/** 每一幀有哪些部位在畫面外；看不到人的幀回傳 null */
export function frameIssues(pose: PosePoint[] | null): Set<FramingIssue> | null {
  if (!pose || pose.length < 33) return null;
  const out = new Set<FramingIssue>();
  // 每隻腳取腳踝、腳跟、腳尖裡最高的點：整隻腳都在下緣以下才算跑出去
  const footTop = (ids: number[]) => Math.min(...ids.map((i) => pose[i].y));
  if (Math.max(footTop(FOOT_L), footTop(FOOT_R)) > 1) out.add('feet');
  if (pose[NOSE].y < 0) out.add('head');
  if (TRUNK.some((i) => pose[i].x < 0 || pose[i].x > 1)) out.add('side');
  return out;
}

/**
 * 一段片段的拍攝位置問題，依比例由多到少排。
 * keyT：關鍵時刻（起跳、最低點）；那一刻跑出畫面，就算比例不高也提醒——被判斷的正是那一刻。
 */
export function framingIssues(frames: { t: number; pose: PosePoint[] | null }[], a: ActionDef, keyT?: number): { issue: FramingIssue; share: number }[] {
  const need = framingNeeds(a);
  const seen = frames.map((f) => ({ t: f.t, out: frameIssues(f.pose) })).filter((f): f is { t: number; out: Set<FramingIssue> } => f.out !== null);
  if (seen.length < 5) return [];
  const atKey = keyT === undefined ? null : seen.reduce((b, f) => (Math.abs(f.t - keyT) < Math.abs(b.t - keyT) ? f : b));
  const res: { issue: FramingIssue; share: number }[] = [];
  for (const issue of ['feet', 'head', 'side'] as const) {
    if ((issue === 'feet' && !need.feet) || (issue === 'head' && !need.head)) continue;
    const share = seen.filter((f) => f.out.has(issue)).length / seen.length;
    if (share >= FRAMING_MIN_SHARE || atKey?.out.has(issue)) res.push({ issue, share });
  }
  return res.sort((x, y) => y.share - x.share);
}
