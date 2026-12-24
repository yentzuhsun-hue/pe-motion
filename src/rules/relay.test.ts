// 接力交接棒：兩人追蹤、角色、交接時的手（合成資料）
import { describe, expect, it } from 'vitest';
import up from '../actions/relay_upsweep.json';
import down from '../actions/relay_downsweep.json';
import { LANDMARK_NAMES } from '../pose/landmarks';
import type { PersonPose } from '../pose/landmarker';
import { PeopleTracker } from '../pose/people';
import { createEngine } from './createEngine';
import type { EngineEvent } from './engine';
import { MetricComputer, type PoseFrame } from './metrics';
import { normalizeAction, validateAction, type ActionDef } from './schema';

const UP = normalizeAction(up as unknown as ActionDef);
const DOWN = normalizeAction(down as unknown as ActionDef);

/**
 * 合成一個人（畫面座標 + 世界座標）。cx, cy = 髖部在畫面的位置，size = 軀幹在畫面的長度，
 * reach = 慣用手（右）往後伸的程度 0–1，handY = 接棒手相對髖部的高度（公尺），nose = 鼻子 visibility。
 */
function person(o: { cx: number; cy: number; size: number; reach?: number; handY?: number; nose?: number; passArm?: number }): PersonPose {
  const W: Record<string, [number, number, number]> = {
    nose: [0, -0.65, 0], left_ear: [0.07, -0.62, 0], right_ear: [-0.07, -0.62, 0],
    left_shoulder: [0.18, -0.5, 0], right_shoulder: [-0.18, -0.5, 0], left_hip: [0.1, 0, 0], right_hip: [-0.1, 0, 0],
    left_knee: [0.1, 0.45, 0], right_knee: [-0.1, 0.45, 0], left_ankle: [0.1, 0.9, 0], right_ankle: [-0.1, 0.9, 0],
    left_elbow: [0.25, -0.25, 0], left_wrist: [0.28, 0, 0],
  };
  const r = o.reach ?? 0;
  const hy = o.handY ?? 0;
  // 右手：r = 0 垂下彎肘；r = 1 往後伸直到 hy 的高度
  W.right_elbow = [-0.2, -0.5 + 0.25 * (1 - r) + (0.25 + hy) * r * 0.5, 0.25 * r];
  W.right_wrist = [-0.22, -0.5 + (0.5 + hy) * r + 0.5 * (1 - r) * 0.5, 0.55 * r];
  if (r > 0 && r < 0.5) W.right_wrist = [-0.05, -0.45, 0.1]; // 沒伸直：手肘彎、手往上收
  if (o.passArm !== undefined) { W.left_elbow = [0.25, -0.5, -0.3 * o.passArm]; W.left_wrist = [0.28, -0.5, -0.6 * o.passArm]; }
  const world = LANDMARK_NAMES.map((n) => { const p = W[n] ?? W.nose; return { x: p[0], y: p[1], z: p[2] }; });
  const k = o.size / 0.5; // 0.5 公尺軀幹 → size
  const image = world.map((p) => ({ x: o.cx + (p.x - p.z * 0.6) * k * 9 / 16, y: o.cy + p.y * k, z: 0, visibility: 0.95 }));
  const visibility = LANDMARK_NAMES.map((n) => (n === 'nose' ? o.nose ?? 0.1 : 0.95));
  image.forEach((p, i) => (p.visibility = visibility[i]));
  return { image, world, visibility };
}

describe('定義檔', () => {
  it.each([['上挑式', up], ['下壓式', down]])('%s 通過驗證', (_n, a) => expect(validateAction(a)).toEqual([]));
});

describe('兩人追蹤', () => {
  it('近的是傳棒者、遠的是接棒者；兩人左右換位置、偵測順序對調時身分不變', () => {
    const tr = new PeopleTracker(['passer', 'receiver'], 'nearFirst');
    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 33;
      const near = person({ cx: 0.3 + i * 0.006, cy: 0.6, size: 0.2 });   // 傳棒者：大、從左往右追
      const far = person({ cx: 0.55 + i * 0.002, cy: 0.45, size: 0.12 }); // 接棒者：小
      tr.update(i % 2 ? [near, far] : [far, near], t);                   // 模型給的順序每幀都可能不同
      const roles = tr.byRole(t);
      expect(roles.passer).toBe(near);
      expect(roles.receiver).toBe(far);
    }
  });
});

describe('接力評量', () => {
  /** 一次交接：接棒者伸手、傳棒者追上、兩手靠近（交接）後分開 */
  function handoff(a: ActionDef, o: { look?: boolean; decel?: boolean; reach?: number; handY?: number; spacing?: number } = {}) {
    const eng = createEngine(a, { tolerance: 'normal', hand: 'right' });
    const mc = new MetricComputer(a.metrics);
    const events: EngineEvent[] = [];
    let t = 0;
    for (let i = 0; i < 120; i++) {
      t += 33;
      // 接棒者遠離鏡頭：軀幹在畫面上越來越小；減速 = 後段縮小變慢
      const rs = o.decel && i > 55 ? 0.12 - 55 * 0.0006 - (i - 55) * 0.0001 : 0.12 - i * 0.0006;
      const recvX = 0.6, recvY = 0.45;
      // 傳棒者的手從後面靠近接棒手，第 60 幀碰到
      const gap = Math.abs(60 - i) * 0.004 + (o.spacing ?? 0.16);
      const passer = person({ cx: recvX - gap, cy: 0.55, size: 0.16, passArm: 1 });
      const receiver = person({ cx: recvX, cy: recvY, size: rs, reach: i > 30 ? o.reach ?? 1 : 0, handY: o.handY ?? 0.05, nose: o.look && i > 45 && i < 58 ? 0.9 : 0.1 });
      // 讓兩手在第 60 幀前後靠近：把傳棒者左手放到接棒者右手附近
      const near = Math.max(0, 1 - Math.abs(60 - i) / 8);
      passer.image[15] = { ...passer.image[15], x: passer.image[15].x * (1 - near) + receiver.image[16].x * near, y: passer.image[15].y * (1 - near) + receiver.image[16].y * near };
      const frame: PoseFrame = { world: passer.world, image: passer.image, visibility: passer.visibility, hand: 'right', aspect: 16 / 9, people: { passer, receiver } };
      const s = mc.compute(frame, 0.5, t);
      events.push(...eng.update(t, s.values, [], s.conf).events);
    }
    const r = events.find((e) => e.type === 'rep');
    if (!r || r.type !== 'rep') throw new Error('沒有切出交接評量');
    return r;
  }

  it('交接時自動切出一次評量；手伸直、不減速 → 沒有伸臂與減速的問題', () => {
    const r = handoff(UP);
    expect(r.failed).not.toContain('reach');
    expect(r.failed).not.toContain('decel');
  });

  // 真人影片（relay_evd_002，40–46 秒，背對鏡頭、沒有回頭）鼻子的可見度是 0.89–0.99：用它判斷回頭，每次都會冤枉人
  it('不用鼻子的可見度判斷回頭；改成告訴使用者系統分不出來', () => {
    for (const a of [UP, DOWN]) {
      expect(handoff(a, { look: true }).failed).toEqual(handoff(a).failed);
      expect(JSON.stringify(a.metrics)).not.toContain('"vis"');
      expect(a.cannot?.join('')).toContain('回頭');
    }
  });

  it('接棒手沒伸直：提示', () => {
    expect(handoff(UP, { reach: 0.3 }).failed).toContain('reach');
  });

  it('交接時接棒者減速：提示', () => {
    expect(handoff(UP, { decel: true }).failed).toContain('decel');
  });

  it('下壓式：手太低會提示；上挑式同樣的手高度不提示', () => {
    expect(handoff(DOWN, { handY: 0.0 }).failed).toContain('hand_pos');
    expect(handoff(UP, { handY: 0.0 }).failed).not.toContain('hand_pos');
  });
});
