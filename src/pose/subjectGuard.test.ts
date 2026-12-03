// 換人偵測：單人模型跳到另一個人身上時要看得出來；正常動作（蹲、跳、跑）不能誤判
import { describe, expect, it } from 'vitest';
import type { PosePoint } from './landmarker';
import { LANDMARK_INDEX as I } from './landmarks';
import { SubjectGuard } from './subjectGuard';

/** 站著的人：髖部在 (x, y)，軀幹長 s */
function person(x: number, y: number, s = 0.2, vis = 0.9): PosePoint[] {
  const p: PosePoint[] = Array.from({ length: 33 }, () => ({ x, y, z: 0, visibility: vis }));
  for (const [a, b, dy] of [[I.left_shoulder, I.right_shoulder, -s], [I.left_knee, I.right_knee, s], [I.left_ankle, I.right_ankle, 2 * s]]) { p[a] = { x, y: y + dy, z: 0, visibility: vis }; p[b] = { x, y: y + dy, z: 0, visibility: vis }; }
  return p;
}
const feed = (frames: PosePoint[][], dt = 33) => { const g = new SubjectGuard(); return { n: frames.filter((f, i) => g.update(i * dt, f, 16 / 9)).length, g }; };

describe('換人偵測', () => {
  it('下一幀突然出現在畫面另一邊：換人', () => expect(feed([person(0.2, 0.5), person(0.21, 0.5), person(0.7, 0.55), person(0.7, 0.55)]).n).toBe(1));
  it('跑步橫越畫面（約 3 秒）、跳起來、蹲下去：不是換人', () => {
    expect(feed(Array.from({ length: 90 }, (_, i) => person(0.1 + i * 0.009, 0.5))).n).toBe(0);
    expect(feed(Array.from({ length: 30 }, (_, i) => person(0.5, 0.5 - 0.12 * Math.sin((Math.PI * i) / 20)))).n).toBe(0);
  });
  it('看不清楚的幀不比；隔很久再出現不比（由「離開畫面」處理）', () => {
    expect(feed([person(0.2, 0.5), person(0.8, 0.5, 0.2, 0.2), person(0.2, 0.5)]).n).toBe(0);
    expect(feed([person(0.2, 0.5), person(0.8, 0.5)], 900).n).toBe(0);
  });
});
