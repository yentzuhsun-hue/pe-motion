// 片段暫存：數量上限、換人與只看骨架時清乾淨、兩段對齊
import { describe, expect, it } from 'vitest';
import type { ActionDef } from '../rules/schema';
import { clipMarks, ClipStore, curve, frameIndexAt, MAX_STUDENT_CLIPS, timeline, type Clip, spreadLabels } from './clips';

const img = () => new Blob([new Uint8Array(100)]);
const clip = (o: Partial<Clip> = {}, t0 = 0): Omit<Clip, 'id'> => ({
  owner: 'student', actionId: 'squat', label: '第 1 次', n: 1, w: 640, h: 360, hand: 'right', verdict: 'achieved', failed: [], marks: [], keyT: t0 + 500, ruleKey: 'A',
  frames: Array.from({ length: 11 }, (_, i) => ({ t: t0 + i * 100, img: img(), pose: null, highlight: [], tone: 'info' as const, values: { knee: 170 - i } })), ...o,
});

describe('片段暫存', () => {
  it('學生片段只留最近幾次，老師示範分開算', () => {
    const s = new ClipStore();
    s.add(clip({ owner: 'demo' }));
    for (let i = 0; i < 10; i++) s.add(clip({ n: i + 1 }));
    expect(s.of('student', 'squat').map((c) => c.n)).toEqual([5, 6, 7, 8, 9, 10].slice(-MAX_STUDENT_CLIPS));
    expect(s.of('demo', 'squat')).toHaveLength(1);
  });
  it('換人：學生片段全部丟掉（影格也清空），老師示範留著', () => {
    const s = new ClipStore();
    const a = s.add(clip()); s.add(clip({ owner: 'demo' }));
    s.clearStudent();
    expect(a.frames).toHaveLength(0);
    expect(s.of('student', 'squat')).toHaveLength(0);
    expect(s.of('demo', 'squat')).toHaveLength(1);
    s.clearAll();
    expect(s.size).toBe(0);
    expect(s.bytes()).toBe(0);
  });
  it('只看骨架：所有片段的影像丟掉，骨架數值還在', () => {
    const s = new ClipStore();
    const a = s.add(clip());
    expect(s.bytes()).toBe(1100);
    s.stripImages();
    expect(s.bytes()).toBe(0);
    expect(curve(a, 'knee')).toHaveLength(11);
  });
});

describe('對齊', () => {
  it('關鍵時刻對齊：兩段不同時間拍的，0 都是關鍵時刻', () => {
    const a = { id: 1, ...clip() }, b = { id: 2, ...clip({ keyT: 90300 }, 90000) };
    const tl = timeline([a, b], 'key');
    expect([tl.from, tl.to]).toEqual([-500, 700]);
    expect(curve(b, 'knee')[0].t).toBe(-300);
    expect(timeline([a, b], 'start')).toMatchObject({ from: 0, to: 1000 });
  });
  it('一次一次做的動作：對齊規則指定的事件；沒有指定、或那個事件沒看到，就對齊開始事件', () => {
    const at = (keyEvent: string | undefined, contact: number | undefined) => clipMarks(
      { trigger: { start: 'swing', end: 'settle', preRollMs: 0, cooldownMs: 0, keyEvent }, eventLabels: { swing: '手舉起來', contact: '揮到最高' } } as unknown as ActionDef,
      { start: 200, end: 900, events: { swing: 200, contact } }, clip().frames, { t: 900, durationMs: 700 }, []);
    expect(at('contact', 700)).toEqual({ keyT: 700, marks: [{ t: 200, label: '手舉起來' }, { t: 700, label: '揮到最高' }] });
    expect(at(undefined, 700).keyT).toBe(200);
    expect(at('contact', undefined).keyT).toBe(200);
  });
  it('找最近的一幀', () => expect(frameIndexAt([{ t: 0 }, { t: 100 }, { t: 200 }], 160)).toBe(2));
});

describe('時間軸的標籤不重疊', () => {
  it('離得遠就放在中間；太近往右推；靠右邊界往左退；順序照位置，不照傳進來的順序', () => {
    expect(spreadLabels([{ at: 50, w: 20 }, { at: 150, w: 20 }], 300)).toEqual([40, 140]);
    expect(spreadLabels([{ at: 50, w: 20 }, { at: 52, w: 20 }, { at: 54, w: 30 }], 300)).toEqual([40, 68, 96]);
    expect(spreadLabels([{ at: 299, w: 20 }, { at: 290, w: 20 }], 300)).toEqual([278, 250]);
    expect(spreadLabels([{ at: 0, w: 20 }], 300)).toEqual([2]);
  });
});
