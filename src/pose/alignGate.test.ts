// 對位要多久才能開始：合成的情況＋真人影片的關鍵點重播（dev/poses，沒有影像）
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import type { Vec3 } from '../kinematics';
import forehand from '../actions/tt_forehand.json';
import { hasDump, loadDump } from '../rules/fixtures/replayPose';
import { squatFrame } from '../rules/fixtures/squatPose';
import { missingPoints } from '../rules/metrics';
import { AlignGate, blockingMissing, type AlignInput } from './alignGate';
import type { CalibInput } from './calibration';
import { LANDMARK_INDEX } from './landmarks';
import { PoseSmoother } from './smoother';

const W = 720, H = 1280;
function stand(knee = 176): CalibInput {
  const f = squatFrame({ knee, yaw: 0, trunk: 0 });
  return { image: f.world!.map((p): Vec3 => ({ x: 0.5 + (p.x * 0.45 * H) / W, y: 0.5 + p.y * 0.45, z: 0 })), world: f.world!, visibility: f.visibility };
}
const at = (t: number, o: Partial<AlignInput> = {}): AlignInput => ({ t, pose: stand(), missing: [], placement: null, cameraMoving: false, videoW: W, videoH: H, ...o });
/** 從 0 開始推，回傳第幾毫秒可以開始（null = 5 秒內都不行） */
function readyAt(need: boolean, f: (t: number) => Partial<AlignInput> = () => ({}), step = 50): number | null {
  const g = new AlignGate();
  for (let t = 0; t <= 5000; t += step) if (g.push(at(t, f(t)), need).ready) return t;
  return null;
}

describe('對位：多久可以開始', () => {
  it('不需要身高的動作：站好 0.5 秒；需要身高的：站直 0.8 秒', () => {
    expect(readyAt(false)).toBe(500);
    expect(readyAt(true)).toBe(800);
  });
  it('「往前一步」只是建議，不擋（以前會永遠對不完）', () => {
    expect(readyAt(true, () => ({ placement: 'forward' }))).toBe(800);
    expect(readyAt(true, () => ({ placement: 'back' }))).toBeNull();
  });
  it('一兩張沒抓到人、缺點：不重來；持續 0.3 秒以上才重來', () => {
    expect(readyAt(true, (t) => (t === 300 || t === 350 ? { pose: null } : {}))).toBeLessThanOrEqual(900);
    expect(readyAt(false, (t) => (t === 300 ? { missing: ['best_knee'] } : {}))).toBeLessThanOrEqual(600);
    expect(readyAt(false, (t) => (t >= 300 && t <= 700 ? { missing: ['best_knee'] } : {}))).toBeGreaterThanOrEqual(1200);
  });
  it('鏡頭在動：需要身高的動作等鏡頭停；其他動作不擋', () => {
    expect(readyAt(true, (t) => ({ cameraMoving: t < 1000 }))).toBe(1800);
    expect(readyAt(false, () => ({ cameraMoving: true }))).toBe(500);
  });
  it('可以開始之後走掉：0.3 秒後收回；身高留著，走回來馬上可以開始', () => {
    const g = new AlignGate();
    let t = 0;
    for (; t <= 900; t += 50) g.push(at(t), true);
    expect(g.ready).toBe(true);
    for (; t <= 1500; t += 50) g.push(at(t, { pose: null }), true);
    expect(g.ready).toBe(false);
    expect(g.calibration).not.toBeNull();
    expect(g.push(at(t), true).ready).toBe(true);
  });
  it('一直沒站直：說得出原因，給畫面提醒', () => {
    const g = new AlignGate();
    let out;
    for (let t = 0; t <= 1000; t += 50) out = g.push(at(t, { pose: stand(120) }), true);
    expect(out).toMatchObject({ ready: false, waiting: 'notStraight' });
  });
});

describe('對位時哪些缺點要擋', () => {
  const vis = (o: Record<string, number>) => { const v = new Array(33).fill(0.9); for (const [k, x] of Object.entries(o)) v[LANDMARK_INDEX[k as 'nose']] = x; return v; };
  it('側面站，另一側的手腳被身體擋住：不擋；兩側都看不到：擋', () => {
    expect(blockingMissing(['dom_wrist', 'left_foot_index'], vis({ right_wrist: 0.1, left_foot_index: 0.2 }), 0.5)).toEqual([]);
    expect(blockingMissing(['dom_wrist'], vis({ right_wrist: 0.1, left_wrist: 0.1 }), 0.5)).toEqual(['dom_wrist']);
  });
  it('桌球正手：腿被球桌擋住，照樣可以開始；看不到持拍手的肩膀、頭才擋', () => {
    const f = (hidden: string[]) => { const v = vis(Object.fromEntries(hidden.map((n) => [n, 0.1]))); return blockingMissing(missingPoints(forehand.landmarksRequired, { world: stand().world, image: stand().image, visibility: v, hand: 'right' }, 0.5), v, 0.5); };
    expect(f(['left_knee', 'right_knee', 'left_ankle', 'right_ankle', 'left_heel', 'right_heel', 'left_foot_index', 'right_foot_index'])).toEqual([]);
    expect(f(['nose'])).toEqual(['nose']);
  });
  it('頭、整側看不到、傳接棒的人：照樣擋', () => {
    expect(blockingMissing(['nose', 'best_hip', 'receiver:mid_hip'], vis({ nose: 0.1 }), 0.5)).toEqual(['nose', 'best_hip', 'receiver:mid_hip']);
  });
});

describe('真人影片重播（關鍵點，約每秒 20 張）', () => {
  // 數字是「從影片開頭到可以開始」。後兩支一開始就在蹲：第三支約 2.7 秒蹲完站好；第四支每下之間都沒站穩，11 秒多才真的站好，之前不能放行
  it.each([
    ['kb_racked_squats_side.webm', 0, 2000], ['army_squat_jump.webm', 0, 3000], ['ho_wm_back_squat.webm', 2700, 3700], ['squat_frontal_raise.webm', 11_000, 12_000],
  ])('%s：需要身高的動作，%d–%d 毫秒之間可以開始', (f, from, limit) => {
    if (!hasDump(f)) return;
    const d = loadDump(f), fps = d.frames.length / ((d.frames.at(-1)![0] - d.frames[0][0]) / 1000), every = Math.max(1, Math.round(fps / 20));
    const sm = new PoseSmoother(CONFIG.smoothing), g = new AlignGate();
    let ms: number | null = null;
    for (const q of d.frames.filter((_, i) => i % every === 0)) {
      const t = q[0];
      let pose: CalibInput | null = null;
      if (q.length > 1) {
        const visibility = Array.from({ length: 33 }, (_, k) => q[166 + k] / 100);
        const world = sm.apply(Array.from({ length: 33 }, (_, k): Vec3 => ({ x: q[1 + k * 3] / 1000, y: q[2 + k * 3] / 1000, z: q[3 + k * 3] / 1000 })), t, 99);
        const image = sm.apply(Array.from({ length: 33 }, (_, k): Vec3 => ({ x: q[100 + k * 2] / 1e4, y: q[101 + k * 2] / 1e4, z: 0 })), t, 0);
        pose = { image, world, visibility };
      }
      if (g.push({ t, pose, missing: [], placement: null, cameraMoving: false, videoW: d.w, videoH: d.h }, true).ready) { ms = t - d.frames[0][0]; break; }
    }
    expect(ms, '沒有完成').not.toBeNull();
    expect(ms!).toBeGreaterThanOrEqual(from);
    expect(ms!).toBeLessThanOrEqual(limit);
  });
});
