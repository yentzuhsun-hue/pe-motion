// 拍攝位置（腳、頭、身體有沒有跑出畫面）：合成的骨架測規則本身；公開影片的關鍵點測實際會不會誤報。
import { describe, expect, it } from 'vitest';
import { frameIssues, framingIssues, framingNeeds } from './framing';
import { hasDump, loadDump } from '../rules/fixtures/replayPose';
import { normalizeAction, type ActionDef } from '../rules/schema';
import type { PosePoint } from '../pose/landmarker';
import { placementCue } from '../pose/calibration';

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const act = (id: string) => normalizeAction(ALL[`../actions/${id}.json`]);

/** 合成：站在畫面中間的人；feetY = 腳的位置（> 1 = 在畫面下緣外） */
function body({ feetY = 0.9, noseY = 0.1, hipX = 0.5 } = {}): PosePoint[] {
  const p: PosePoint[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
  p[0] = { x: 0.5, y: noseY, z: 0, visibility: 0.9 };
  for (const i of [27, 28, 29, 30, 31, 32]) p[i] = { x: 0.5, y: feetY, z: 0, visibility: 0.9 };
  for (const i of [23, 24]) p[i] = { x: hipX, y: 0.55, z: 0, visibility: 0.9 };
  return p;
}
const clip = (poses: PosePoint[][]) => poses.map((pose, i) => ({ t: i * 33, pose }));

describe('一幀：哪些部位在畫面外（合成骨架）', () => {
  it('全身在畫面裡 → 沒有問題；腳在下緣外、頭在上緣外、髖在右邊外 → 各自標出', () => {
    expect([...frameIssues(body())!]).toEqual([]);
    expect([...frameIssues(body({ feetY: 1.2 }))!]).toEqual(['feet']);
    expect([...frameIssues(body({ noseY: -0.05 }))!]).toEqual(['head']);
    expect([...frameIssues(body({ hipX: 1.1 }))!]).toEqual(['side']);
  });
  it('腳貼著下緣（腳尖出去、腳踝還在）不算跑出去：整隻腳都出去才算', () => {
    const p = body({ feetY: 0.97 });
    p[31] = { ...p[31], y: 1.05 }; p[32] = { ...p[32], y: 1.05 };
    expect([...frameIssues(p)!]).toEqual([]);
  });
  it('看不到人 → null，不算進比例', () => { expect(frameIssues(null)).toBeNull(); });
});

describe('一段片段：要不要提醒手機的位置（合成骨架）', () => {
  const a = act('vb_approach_front');
  it('攻擊步伐用得到腳、要身高校正（頭也要）', () => { expect(framingNeeds(a)).toEqual({ feet: true, head: true }); });
  it('超過兩成的幀腳在畫面外 → 提醒；一成 → 不提醒', () => {
    const mk = (out: number) => clip(Array.from({ length: 20 }, (_, i) => body({ feetY: i < out ? 1.2 : 0.9 })));
    expect(framingIssues(mk(5), a)).toEqual([{ issue: 'feet', share: 0.25 }]);
    expect(framingIssues(mk(2), a)).toEqual([]);
  });
  it('只有關鍵時刻（起跳）那一幀腳在畫面外，比例不高也提醒', () => {
    const poses = Array.from({ length: 20 }, (_, i) => body({ feetY: i === 15 ? 1.2 : 0.9 }));
    expect(framingIssues(clip(poses), a, 15 * 33).map((x) => x.issue)).toEqual(['feet']);
    expect(framingIssues(clip(poses), a, 3 * 33)).toEqual([]);
  });
  it('看得到人的幀太少（< 5）就不說', () => { expect(framingIssues(clip([body({ feetY: 2 }), body({ feetY: 2 })]), a)).toEqual([]); });
});

/** 公開影片的關鍵點 → 片段的幀（只有畫面座標與可見度，沒有影像） */
function framesOf(file: string) {
  return loadDump(file).frames.map((f) => ({
    t: f[0],
    pose: f.length < 2 ? null : Array.from({ length: 33 }, (_, i) => ({ x: f[100 + i * 2] / 10000, y: f[101 + i * 2] / 10000, z: 0, visibility: f[166 + i] / 100 })),
  }));
}

describe('公開影片的關鍵點：腳被裁掉的影片要提醒，全身入鏡的不能誤報', () => {
  // 下面每支都抽幀人工看過（2026-12-15）：前 4 支腳被裁掉，squat_demo_side 腳剛好貼著下緣，kb_goblet_squat 全身入鏡
  const feetShare = (file: string, id: string) => framingIssues(framesOf(file), act(id)).find((x) => x.issue === 'feet')?.share ?? 0;
  it.skipIf(!hasDump('pxs_twist_7746665.mp4'))('腳被裁掉：轉體、半身深蹲、慢動作投球、打擊 → 幾乎每一幀都判成腳在畫面外', () => {
    // 有些關鍵點檔沒有放進 git（.gitignore 只放行一部分），GitHub 上只驗有的那幾支
    for (const [file, id] of [['pxs_twist_7746665.mp4', 'twist_shoulders'], ['ho_pxs_squat_5319759.mp4', 'squat'], ['bsb_throw_slowmo.webm', 'bs_pitch'], ['pxs_bs_5182781.mp4', 'squat']] as const) {
      if (hasDump(file)) expect(feetShare(file, id), file).toBeGreaterThan(0.95);
    }
  });
  it.skipIf(!hasDump('squat_demo_side.webm'))('腳貼著下緣的側面深蹲：約一半的幀 → 會提醒', () => {
    expect(feetShare('squat_demo_side.webm', 'squat')).toBeGreaterThan(0.3);
  });
  it.skipIf(!hasDump('kb_goblet_squat.webm'))('全身入鏡：不提醒任何拍攝位置問題', () => {
    for (const [file, id] of [['kb_goblet_squat.webm', 'squat'], ['kb_racked_squat.webm', 'squat'], ['pushups_interval.webm', 'pushup'], ['bsb_ryu_480p.webm', 'bs_pitch']] as const) {
      if (hasDump(file)) expect(framingIssues(framesOf(file), act(id)), file).toEqual([]);
    }
  });
});

describe('站位指引（placementCue）在公開影片上：說的方向和人工看畫面一致', () => {
  // 2026-12-19 每支抽 2 張畫面人工看過：
  //   bsb_throw_slowmo：人在畫面中間偏右、頭在畫面一半的高度，上面是一大片地面、腳被切掉 → 鏡頭朝太高，手機放低就好
  //   pxs_twist_7746665、ho_pxs_squat_5319759：只拍到大腿，鼻子到腳比畫面還高 → 只能往後退
  //   pushups_interval、lunge_forward：全身入鏡
  const share = (file: string, id: string, want: string | null) => {
    const a = act(id), need = framingNeeds(a);
    const cues = framesOf(file).filter((f) => f.pose).map((f) => placementCue(f.pose!, f.pose!.map((q) => q.visibility ?? 0), { need, mirror: false, wide: a.guide === 'wide' }).cue);
    return cues.filter((c) => c === want).length / cues.length;
  };
  it.skipIf(!hasDump('bsb_throw_slowmo.webm'))('鏡頭朝太高 → 手機放低', () => { expect(share('bsb_throw_slowmo.webm', 'bs_pitch', 'lower')).toBeGreaterThan(0.9); });
  it.skipIf(!hasDump('pxs_twist_7746665.mp4'))('只拍到大腿 → 往後退，不說手機放低', () => {
    for (const [file, id] of [['pxs_twist_7746665.mp4', 'twist_shoulders'], ['ho_pxs_squat_5319759.mp4', 'squat']] as const) {
      if (hasDump(file)) { expect(share(file, id, 'back'), file).toBeGreaterThan(0.9); expect(share(file, id, 'lower'), file).toBe(0); }
    }
  });
  it.skipIf(!hasDump('pushups_interval.webm'))('全身入鏡：九成以上的幀沒有指引', () => {
    for (const [file, id] of [['pushups_interval.webm', 'pushup'], ['lunge_forward.webm', 'lunge']] as const) {
      if (hasDump(file)) expect(share(file, id, null), file).toBeGreaterThan(0.9);
    }
  });
});
