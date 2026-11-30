// 負責：MediaPipe Pose 33 個關鍵點的名稱 ↔ 索引對照，以及骨架連線。
// 不負責：偵測或計算。動作定義檔用這裡的英文名稱指定關鍵點。

export const LANDMARK_NAMES = [
  'nose', 'left_eye_inner', 'left_eye', 'left_eye_outer', 'right_eye_inner', 'right_eye', 'right_eye_outer',
  'left_ear', 'right_ear', 'mouth_left', 'mouth_right',
  'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
  'left_pinky', 'right_pinky', 'left_index', 'right_index', 'left_thumb', 'right_thumb',
  'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle',
  'left_heel', 'right_heel', 'left_foot_index', 'right_foot_index',
] as const;

export type LandmarkName = (typeof LANDMARK_NAMES)[number];

export const LANDMARK_INDEX: Record<LandmarkName, number> = Object.fromEntries(
  LANDMARK_NAMES.map((n, i) => [n, i]),
) as Record<LandmarkName, number>;

export function isLandmarkName(s: string): s is LandmarkName {
  return (LANDMARK_NAMES as readonly string[]).includes(s);
}

/** 骨架連線（不畫臉部細節，投影時太雜） */
export const SKELETON: [LandmarkName, LandmarkName][] = [
  ['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip'],
  ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
  ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'], ['left_ankle', 'left_heel'], ['left_heel', 'left_foot_index'],
  ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'], ['right_ankle', 'right_heel'], ['right_heel', 'right_foot_index'],
];

/** 給學生看的中文部位名，用於「請讓鏡頭看到你的 OO」 */
export const LANDMARK_LABEL: Partial<Record<LandmarkName, string>> = {
  nose: '頭部', left_shoulder: '肩膀', right_shoulder: '肩膀', left_elbow: '手肘', right_elbow: '手肘',
  left_wrist: '手腕', right_wrist: '手腕', left_hip: '髖部', right_hip: '髖部', left_knee: '膝蓋',
  right_knee: '膝蓋', left_ankle: '踝關節', right_ankle: '踝關節', left_heel: '腳跟', right_heel: '腳跟',
  left_foot_index: '腳尖', right_foot_index: '腳尖',
};
