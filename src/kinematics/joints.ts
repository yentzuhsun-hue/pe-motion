// 負責：全身關節的角度——肩、肘、髖、膝、踝左右各一，加上頭頸、上身傾斜。重看、教師數據、標準示範都用這一份，數字才會一樣。
// 不負責：判定（rules/）。這裡只列出量到幾度，不說對或錯。
//
// 每個關節先用真人影片的關鍵點檢查過才放進來（docs/JOINTS.md）。量不準的不列：
// 手腕（同一刻，3D 角度和畫面上的角度中間差 25 度）、左右肩高低（站直的人就量到 −9 到 14 度，分不出是真的歪還是量歪）。
import { angle, inclineFromVertical, type Vec3 } from './index';
import { LANDMARK_INDEX, type LandmarkName } from '../pose/landmarks';

type Side = 'left' | 'right';
export type JointName = 'shoulder' | 'elbow' | 'hip' | 'knee' | 'ankle' | 'neck' | 'trunk';
export interface JointDef {
  name: JointName;
  label: string;
  /** 量的是哪個角，用看得懂的話說 */
  hint: string;
  /** 左右各一；false = 全身只有一個 */
  sides: boolean;
}
export const JOINTS: readonly JointDef[] = [
  { name: 'neck', label: '頭頸', hint: '頭和上身的夾角，一直線是 180', sides: false },
  { name: 'trunk', label: '上身傾斜', hint: '站直是 0，趴平是 90', sides: false },
  { name: 'shoulder', label: '肩', hint: '上臂和身體的夾角，平舉是 90', sides: true },
  { name: 'elbow', label: '肘', hint: '手打直是 180', sides: true },
  { name: 'hip', label: '髖', hint: '大腿和身體的夾角，站直是 180', sides: true },
  { name: 'knee', label: '膝', hint: '腿打直是 180', sides: true },
  { name: 'ankle', label: '踝', hint: '小腿和腳掌的夾角，站著是 90，踮腳會變大', sides: true },
];

/** 存在重看片段每一格的數值裡用的名字（和規則的數值放在一起，曲線、對齊都能直接用） */
export const jointKey = (name: JointName, side?: Side): string => `joint:${side ? `${side}_` : ''}${name}`;
export interface JointCurve { key: string; label: string }
/** 可以畫成曲線的每一個關節 */
export const JOINT_CURVES: readonly JointCurve[] = JOINTS.flatMap((j) => (j.sides ? (['left', 'right'] as const).map((s) => ({ key: jointKey(j.name, s), label: `${s === 'left' ? '左' : '右'}${j.label}` })) : [{ key: jointKey(j.name), label: j.label }]));

const mid = (a: Vec3, b: Vec3): Vec3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

/** 一格的全部關節角度（度）。有一個點看不到，那個關節就不給數字 */
export function jointAngles(world: readonly Vec3[] | null, visibility: readonly number[], minVis: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!world) return out;
  const at = (n: LandmarkName) => world[LANDMARK_INDEX[n]], sees = (...ns: LandmarkName[]) => ns.every((n) => (visibility[LANDMARK_INDEX[n]] ?? 0) >= minVis);
  const put = (key: string, v: number | undefined) => { if (v !== undefined && Number.isFinite(v)) out[key] = v; };
  for (const s of ['left', 'right'] as const) {
    const P = (n: string) => `${s}_${n}` as LandmarkName, three = (name: JointName, a: string, b: string, c: string) => { if (sees(P(a), P(b), P(c))) put(jointKey(name, s), angle(at(P(a)), at(P(b)), at(P(c)))); };
    three('shoulder', 'hip', 'shoulder', 'elbow');
    three('elbow', 'shoulder', 'elbow', 'wrist');
    three('hip', 'shoulder', 'hip', 'knee');
    three('knee', 'hip', 'knee', 'ankle');
    // 踝：小腿和「腳跟到腳尖」的夾角。用腳踝到腳尖會多算約 15–20 度（腳踝比腳底高），站著就不是 90 了
    if (sees(P('knee'), P('ankle'), P('heel'), P('foot_index'))) {
      const an = at(P('ankle')), he = at(P('heel')), to = at(P('foot_index'));
      put(jointKey('ankle', s), angle(at(P('knee')), an, { x: an.x + to.x - he.x, y: an.y + to.y - he.y, z: an.z + to.z - he.z }));
    }
  }
  if (sees('left_shoulder', 'right_shoulder', 'left_hip', 'right_hip')) {
    const sh = mid(at('left_shoulder'), at('right_shoulder')), hp = mid(at('left_hip'), at('right_hip'));
    put(jointKey('trunk'), inclineFromVertical(hp, sh));
    if (sees('left_ear', 'right_ear')) put(jointKey('neck'), angle(mid(at('left_ear'), at('right_ear')), sh, hp));
  }
  return out;
}

/** 一段裡每個關節最小到最大。前後各去掉 2%：手被擋到、認錯一兩格時，最大最小不會跟著跑掉 */
export function jointRange(frames: readonly { values?: Record<string, number | undefined> }[], key: string): [number, number] | null {
  const vs = frames.flatMap((f) => { const v = f.values?.[key]; return v === undefined ? [] : [v]; }).sort((a, b) => a - b), cut = Math.floor(vs.length * 0.02);
  return vs.length < 3 ? null : [vs[cut], vs[vs.length - 1 - cut]];
}
/** 顯示用：取到 5 度，不寫得比量得到的還細 */
export const deg5 = (v: number): number => Math.round(v / 5) * 5;
