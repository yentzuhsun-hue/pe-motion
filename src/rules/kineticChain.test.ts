// 動力鏈（慢動作分解）的規則測試：數字是程式排出來的，只檢查「先後怎麼算、怎麼說」，不是真人，也不代表量得準（量測誤差見 AUDIT 第 70 節）。
import { describe, expect, it } from 'vitest';
import chain from '../actions/kinetic_chain.json';
import { halfRise, RuleEngine, type EngineEvent } from './engine';
import { validateAction, type ActionDef } from './schema';

const A = chain as unknown as ActionDef, DT = 66; // 每秒約 15 張：學生手機常見的速度
const ease = (t: number, at: number, len: number) => { const p = Math.min(1, Math.max(0, (t - at) / len)); return (1 - Math.cos(Math.PI * p)) / 2; };

/** 做一下：髖、肩、手各在第幾毫秒開始動（各花 600 毫秒），停一下再一起轉回來。k = 轉的角度被少算成幾成 */
const only = (ev: EngineEvent[]) => ev.filter((e): e is Extract<EngineEvent, { type: 'rep' | 'partial' }> => e.type === 'rep' || e.type === 'partial');
const rep = (o: Parameters<typeof play>[0]) => only(play(o));
function play(o: { hip: number; sh: number; hand: number; back?: number; hipDeg?: number; k?: number; hangFirst?: boolean; walk?: boolean; noHand?: boolean }) {
  const eng = new RuleEngine(A, { tolerance: 'normal' }), ev: EngineEvent[] = [], back = o.back ?? 4500;
  for (let t = 0; t <= back + 2500; t += DT) {
    const r = ease(t, back, 900), hip = (o.hipDeg ?? 75) * (o.k ?? 1) * (ease(t, o.hip, 600) - r) + 4, sh = 80 * (o.k ?? 1) * (ease(t, o.sh, 600) - r) + 4;
    // 手肘：舉著時彎 85 度 → 伸直 160；轉回來時放下（又伸直一次），不能被當成出手
    const elbow = t < back ? (o.hangFirst && t < 500 ? 165 - 80 * ease(t, 0, 400) : 85 + 75 * ease(t, o.hand, 500)) : o.hand > back ? 85 + 80 * ease(t, back + 100, 500) : 160 - 75 * ease(t, back, 400) + 80 * ease(t, back + 500, 400);
    ev.push(...eng.update(t, { hip_turn: hip, sh_turn: sh, turn: Math.max(hip, sh), elbow: o.noHand ? undefined : elbow, stance_h: 0.95, hip_x_img: 0.5 + (o.walk ? t / 2500 : 0), torso_img: 0.2 }).events);
  }
  return ev;
}

describe('動力鏈：先後怎麼算', () => {
  it('定義檔合格', () => expect(validateAction(A)).toEqual([]));

  it('髖 → 肩 → 手各差半秒：算 1 下、已達成，差的時間算得對', () => {
    const [e, ...more] = rep({ hip: 1000, sh: 1500, hand: 2100 });
    expect(more).toEqual([]);
    expect(e).toMatchObject({ type: 'rep', verdict: 'achieved', failed: [] });
    expect(e.features.sh_after_hip).toBeCloseTo(0.5, 1); expect(e.features.hand_after_sh).toBeCloseTo(0.55, 1);
  });

  it('髖和肩一起轉：說出「一起轉」，手的先後照樣評', () => {
    const [e] = rep({ hip: 1000, sh: 1050, hand: 1900 });
    expect(e.type).toBe('rep'); expect(e.failed).toEqual(['together']);
  });

  it('肩膀比髖先轉，也是沒有做到', () => { expect(rep({ hip: 1600, sh: 1000, hand: 2400 })[0].failed).toEqual(['together']); });

  it('手比肩膀先出去：說手太早', () => { expect(rep({ hip: 1000, sh: 1600, hand: 1500 })[0].failed).toEqual(['hand_early']); });

  it('只有肩膀轉、髖沒動：說髖沒有轉過去，不亂說先後', () => {
    const [e] = rep({ hip: 1000, sh: 1500, hand: 2200, hipDeg: 8 });
    expect(e.failed).toEqual(['hip_small']); expect(e.skipped).toContain('together'); expect(e.features.sh_after_hip).toBeUndefined();
  });

  it('轉的角度被少算兩成，先後的時間不變', () => {
    const at = (k: number) => rep({ hip: 1000, sh: 1500, hand: 2100, k })[0].features.sh_after_hip!;
    expect(Math.abs(at(0.8) - at(1))).toBeLessThan(0.04);
  });

  it('一開始手垂著、再舉起來：手肘伸直只算出手那一次', () => {
    expect(rep({ hip: 1000, sh: 1500, hand: 2100, hangFirst: true })[0].features.hand_after_sh).toBeCloseTo(0.55, 1);
  });

  it('手一直彎著、轉回來放下時才伸直：說手沒有伸出去', () => {
    const [e] = rep({ hip: 1000, sh: 1500, hand: 99999 });
    expect(e.verdict).toBe('improve'); expect(e.failed).toEqual(['hand_stays']);
  });

  it('慣用手一直沒拍到：不給結果，不能只看髖和肩就說達成', () => {
    const [e] = rep({ hip: 1000, sh: 1500, hand: 2100, noHand: true });
    expect(e).toMatchObject({ type: 'partial', verdict: 'undetermined' });
  });

  it('太快（不到 1.5 秒）量不到先後：不算，但要跟學生說慢一點；不能安靜不理', () => {
    const ev = play({ hip: 1000, sh: 1050, hand: 1100, back: 1700 });
    expect(only(ev)).toEqual([]);
    expect(ev.filter((e) => e.type === 'rejected')).toMatchObject([{ by: ['rep_time'], hint: '太快了，慢一點：髖、肩、手一個一個來' }]);
    // 走動的時候轉身：不是在做這個動作，不說話
    expect(play({ hip: 1000, sh: 1050, hand: 1100, back: 1700, walk: true }).flatMap((e) => (e.type === 'rejected' ? [e.hint] : []))).toEqual([undefined]);
  });
});

describe('halfRise：往上變最多的那一段走到一半的時間', () => {
  const at = (vs: number[], min = 1) => halfRise(vs.map((v, i) => ({ t: i * 100, v })), min)?.at;
  it('兩格之間照比例算', () => { expect(at([0, 0, 10, 10])).toBe(150); expect(at([0, 4, 10])).toBeCloseTo(116.7, 1); });
  it('先降後升：從最低點開始算', () => expect(at([10, 0, 0, 10])).toBe(250));
  it('變化太小、一直往下、只有一格：沒有值', () => { expect(at([0, 3, 0], 5)).toBeUndefined(); expect(at([9, 5, 1])).toBeUndefined(); expect(at([1])).toBeUndefined(); });
});
