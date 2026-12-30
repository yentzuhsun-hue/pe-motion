import { describe, expect, it } from 'vitest';
import kc from '../actions/kinetic_chain.json';
import type { ActionDef } from '../rules/schema';
import { chainHtml, chainLast, chainReps, gapText } from './chainTimes';
import { clipFeedback } from './clipFeedback';
import { clipMarks, type Clip } from './clips';
import type { ReplayFrame } from '../capture/replay';
import type { RepRecord } from './report';

// 程式編的數字，只驗顯示的規則，不是真人
const rep = (n: number, sh?: number, hand?: number, o: Partial<RepRecord> = {}): RepRecord => ({ t: n, set: 1, n, partial: false, failed: [], verdict: 'achieved', measures: { ...(sh === undefined ? {} : { sh_after_hip: sh }), ...(hand === undefined ? {} : { hand_after_sh: hand }) }, ...o }) as RepRecord;

describe('動力鏈：每一下的順序', () => {
  it('差不到 0.15 秒說「同時」（比量測誤差小），反過來說「早」', () => {
    expect([0.52, 0.1, -0.14, -0.3].map(gapText)).toEqual(['晚 0.5 秒', '同時', '同時', '早 0.3 秒']);
  });
  it('無法確認的不算；沒評到的那一段寫「沒看到」；兩段都沒有就不列，但下數照算', () => {
    const reps = [rep(1, 0.5, 0.4), rep(2, 0.05, 0.3, { failed: ['together'], verdict: 'improve' }), rep(3, 0.5, 0.4, { partial: true }), rep(4), rep(5, 0.6, 0.2, { skipped: ['hand_early'] })];
    const { list, total } = chainReps(reps, 1);
    expect(total).toBe(4); expect(list.map((x) => x.n)).toEqual([1, 2, 4]);
    expect(list[1].gaps.map((g) => g?.ok)).toEqual([false, true]); expect(list[2].gaps[1]).toBeNull();
    const h = String(chainHtml(list));
    expect(h).toContain('第 2 下：肩同時、手晚 0.3 秒'); expect(h).toContain('沒看到');
    for (const w of ['推估', '信心', '偵測失敗', '辨識失敗', '看不清楚']) expect(h).not.toContain(w);
  });
  it('練習中只說最近這一下；這一下沒量到就不留前一下的', () => {
    expect(chainLast([rep(1, 0.5, 0.4)], 1)).toEqual({ text: '晚約 0.5 秒', ok: true });
    expect(chainLast([rep(1, 0.02, 0.4, { failed: ['together'] })], 1)).toEqual({ text: '同時', ok: false });
    expect(chainLast([rep(1, 0.5, 0.4), rep(2)], 1)).toBeNull();
    expect(chainLast([], 1)).toBeNull();
  });
  it('重看的回饋：寫「同時」「晚幾秒」，不寫負的秒數', () => {
    const a = kc as unknown as ActionDef, say = (v: number, status: 'pass' | 'fail') => clipFeedback(a, { owner: 'student', verdict: status === 'fail' ? 'improve' : 'achieved', checks: [{ id: 'together', status, value: v, range: [0.25, null] }], frames: [], keyT: 0 } as unknown as Clip).map((l) => l.detail);
    expect(say(0.03, 'fail')).toContain('這一次同時，目標晚 0.25 秒以上'); expect(say(-0.3, 'fail')).toContain('這一次早 0.3 秒，目標晚 0.25 秒以上'); expect(say(0.52, 'pass')).toContain('這一次晚 0.5 秒');
  });
  it('重看：時間軸標髖、肩、手，對齊髖轉的那一刻；都沒量到就退回最高點', () => {
    const frames = Array.from({ length: 41 }, (_, i) => ({ t: 1000 + i * 100, values: { turn: i } })) as unknown as ReplayFrame[], a = kc as unknown as ActionDef;
    const m = clipMarks(a, null, frames, { t: 5000, durationMs: 3500, features: { hip_at: 0.4, sh_at: 1, hand_at: 1.5 } }, [{ t: 2000, label: '轉過去' }]);
    expect(m).toEqual({ keyT: 1900, marks: [{ t: 1900, label: '髖轉' }, { t: 2500, label: '肩轉' }, { t: 3000, label: '手出去' }] });
    expect(clipMarks(a, null, frames, { t: 5000, durationMs: 3500, features: {} }, []).marks.map((x) => x.label)).toEqual(['最高點']);
  });
});
