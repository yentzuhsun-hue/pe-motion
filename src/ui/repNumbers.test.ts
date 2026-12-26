import { describe, expect, it } from 'vitest';
import type { RepRecord } from './report';
import { about, atFloor, degText, REP_NUMBER, repBarsHtml, repNumbers, TREND_MIN_DEG, trendDelta, trendText } from './repNumbers';
import { normalizeAction, type ActionDef } from '../rules/schema';

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const squat = REP_NUMBER.squat;
const rep = (set: number, deg: number | undefined, o: Partial<RepRecord> = {}): RepRecord =>
  ({ t: 0, set, n: 1, partial: false, failed: [], skipped: [], measures: deg === undefined ? {} : { depth: deg }, ...o });
const nums = (degs: number[]) => repNumbers(degs.map((d) => rep(1, d)), 1, squat, [null, 100]).nums;
const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];

describe('每一下的數字', () => {
  it('每個設定都對得到動作定義：feature 在 reportFields 裡、check 用的是這個 feature', () => {
    for (const [id, spec] of Object.entries(REP_NUMBER)) {
      const a = normalizeAction(ALL[`../actions/${id}.json`]);
      expect(a.reportFields?.map((f) => f.feature), id).toContain(spec.feature);
      expect(a.checks.find((c) => c.id === spec.check)?.feature, id).toBe(spec.feature);
    }
  });

  it('只列這一組、確認過、這項有評到、分析不慢的那幾下；第幾下照實際的下數', () => {
    const reps = [rep(1, 90), rep(2, 80), rep(1, 95, { partial: true }), rep(1, 85, { skipped: ['depth'] }), rep(1, undefined), rep(1, 120), rep(1, 70)];
    const slow = reps[6];
    const r = repNumbers(reps, 1, squat, [null, 100], (x) => x === slow);
    expect(r).toEqual({ nums: [{ n: 1, deg: 90, ok: true }, { n: 4, deg: 120, ok: false }], total: 5, slow: 1 });
    expect(repNumbers(reps, 1, squat, null).nums.map((x) => x.ok)).toEqual([null, null, null]);
    // 這一下「無法判定」：數字照列，但不用達成、待改善的顏色
    expect(repNumbers([rep(1, 50, { verdict: 'undetermined' }), rep(1, 50, { verdict: 'achieved' })], 1, squat, [null, 100]).nums.map((x) => x.ok)).toEqual([null, true]);
  });

  it('取到 5 度', () => {
    expect([92, 93, 97.4, 97.6, 45].map(about)).toEqual([90, 95, 95, 100, 45]);
  });

  it('深蹲量到底（45 度）寫「≤ 45°」，不裝成剛好 45 度；伏地挺身沒有這個下限', () => {
    expect([45, 45.1, 52, 88].map((d) => degText(d, squat))).toEqual(['≤ 45°', '約 45°', '約 50°', '約 90°']);
    expect(degText(45, REP_NUMBER.pushup)).toBe('約 45°');
    expect([atFloor(45, squat), atFloor(45.1, squat), atFloor(30, REP_NUMBER.pushup)]).toEqual([true, false, false]);
    const s = repBarsHtml(nums([45, 80]), squat, [null, 100]).toString();
    expect(s).toContain('<b>≤45°</b>');
    expect(s).toContain('第 1 下 45 度以下、第 2 下約 80 度');
  });

  it('前後差不到 10 度不說；做不到 6 下不比', () => {
    // 真人影片同一組每一下的差：深蹲 52–55、56–61、76–83，伏地挺身 45–49
    expect(trendText(nums([52, 55, 55, 54, 52, 53]), squat)).toBeNull();
    expect(trendText(nums([56, 58, 61, 60, 58, 61]), squat)).toBeNull();
    expect(trendText(nums([76, 83, 77, 80, 82, 79]), squat)).toBeNull();
    expect(trendDelta(nums([60, 60, 60, 90, 90]))).toBeNull();
    expect(trendText(nums([60, 60, 60, 90, 90]), squat)).toBeNull();
  });

  it('後面變淺（角度變大）、變深都說得出來，數字取到 5 度、至少 10 度', () => {
    const shallow = trendText(nums([60, 62, 70, 75, 78, 80]), squat)!;
    expect(shallow).toContain('蹲得比較淺');
    expect(shallow).toContain('約 20 度');
    expect(trendText(nums([90, 90, 80, 75, 75, 79]), squat)).toContain('蹲得比較深');
    expect(trendText(nums([60, 60, 66, 68, 70, 70]), squat)).toContain(`約 ${TREND_MIN_DEG} 度`);
    expect(trendText(nums([50, 50, 50, 50, 70, 70, 70, 70, 70]), REP_NUMBER.pushup)).toContain('下去得比較少');
  });

  it('長條：目標線、顏色、每一下的數字；超過 12 下只標最深、最淺', () => {
    const s = repBarsHtml(nums([90, 120, 85]), squat, [null, 100]).toString();
    expect(s).toContain('目標 100°');
    expect(s.match(/<li class="ok"/g)).toHaveLength(2);
    expect(s.match(/<li class="no"/g)).toHaveLength(1);
    expect(s).toContain('<b>120°</b>');
    expect(s).toContain('aria-label="每一下的最低膝角：第 1 下約 90 度、第 2 下約 120 度、第 3 下約 85 度。目標 100 度"');
    expect(s).not.toMatch(/style=/);
    const many = repBarsHtml(nums(Array.from({ length: 20 }, (_, i) => 60 + i)), squat, null).toString();
    expect(many.match(/<b>\d+°<\/b>/g)).toEqual(['<b>60°</b>', '<b>80°</b>']);
    expect(many).not.toContain('目標');
  });

  it('學生畫面的字不出現禁用詞', () => {
    const texts = [
      ...Object.values(REP_NUMBER).flatMap((s) => [s.label, s.short, s.more, s.less]),
      trendText(nums([60, 62, 70, 75, 78, 80]), squat)!, trendText(nums([90, 90, 80, 75, 75, 79]), squat)!,
      repBarsHtml(nums([90, 120]), squat, [null, 100]).toString(),
    ];
    for (const t of texts) for (const w of BANNED) expect(t, t).not.toContain(w);
  });
});
