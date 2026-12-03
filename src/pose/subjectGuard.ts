// 負責：看出「追蹤的人突然換成另一個人」——單人模型在多人入鏡、有人從前面走過時，會直接跳到另一個人身上，
//       骨架看起來照常，數值卻接到別人的動作。換人時由 app 中斷進行中的那一次，不會把兩個人的動作接成一次。
// 不負責：辨識是誰（不做身分辨識，只比前後兩幀的位置與大小）。
import type { PosePoint } from './landmarker';
import { LANDMARK_INDEX } from './landmarks';

const I = LANDMARK_INDEX;
/** 一幀之間髖部移動超過幾個身體長度單位（約一個軀幹長；每 100 毫秒）就不可能是同一個人。全力衝刺側面拍約 0.15 秒 1 個軀幹長 */
const MAX_MOVE_PER_100MS = 1.2;
/** 軀幹長度突然變成幾倍以上 */
const MAX_SCALE = 1.6;
/** 兩幀隔太久就不比（中間看不到人，另外由「離開畫面」處理） */
const MAX_GAP_MS = 400;

export class SubjectGuard {
  private last: { t: number; x: number; y: number; torso: number } | null = null;
  /** 偵測到幾次換人（給教師面板與 console） */
  switches = 0;

  reset(): void { this.last = null; this.switches = 0; }
  /** 看不到人時不清掉上一個位置：短暫遮擋後回來的是不是同一個人，由間隔與位置判斷 */

  /** 回傳 true = 這一幀的人和上一幀不是同一個 */
  update(t: number, image: PosePoint[], aspect: number): boolean {
    const p = (a: number, b: number) => ({ x: ((image[a].x + image[b].x) / 2) * aspect, y: (image[a].y + image[b].y) / 2 });
    const vis = Math.min(image[I.left_hip].visibility, image[I.right_hip].visibility, image[I.left_shoulder].visibility, image[I.right_shoulder].visibility);
    if (vis < 0.5) return false;
    const hip = p(I.left_hip, I.right_hip), sh = p(I.left_shoulder, I.right_shoulder);
    // 身體大小取「髖到肩、膝、踝」裡最長的：趴著或朝鏡頭彎腰時軀幹在畫面上會縮得很短，只用軀幹會誤判
    const len = (q: { x: number; y: number }) => Math.hypot(hip.x - q.x, hip.y - q.y);
    const torso = Math.max(len(sh), len(p(I.left_knee, I.right_knee)), 0.6 * len(p(I.left_ankle, I.right_ankle)), 0.05);
    const prev = this.last;
    this.last = { t, x: hip.x, y: hip.y, torso };
    if (!prev || t - prev.t > MAX_GAP_MS || t <= prev.t) return false;
    const ref = Math.max(prev.torso, torso, 0.02);
    const move = Math.hypot(hip.x - prev.x, hip.y - prev.y) / ref;
    // 至少給 50 毫秒的量：高 FPS 時單幀抖動不會被放大
    const allowed = MAX_MOVE_PER_100MS * Math.max(0.5, (t - prev.t) / 100);
    // 彎腰時軀幹在畫面上會變短，所以只在位置也跳了一段時才看大小
    const scale = Math.max(prev.torso, torso) / Math.max(0.01, Math.min(prev.torso, torso));
    const jumped = move > allowed || (scale > MAX_SCALE && move > allowed * 0.5);
    if (jumped) this.switches++;
    return jumped;
  }
}
