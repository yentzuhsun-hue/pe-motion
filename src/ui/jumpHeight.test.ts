import { describe, expect, it } from 'vitest';
import jump from '../actions/vertical_jump.json';
import { normalizeAction, type ActionDef } from '../rules/schema';
import { BODY_MAX, BODY_MIN, bodyNote, JUMP_ACTION, JUMP_FEATURE, jumpBarsHtml, jumpSet, jumpText, parseBody, toCm } from './jumpHeight';
import type { RepRecord } from './report';

const rep = (set: number, v: number | undefined, o: Partial<RepRecord> = {}): RepRecord =>
  ({ t: 0, set, n: 1, partial: false, failed: [], skipped: [], measures: v === undefined ? {} : { [JUMP_FEATURE]: v }, ...o });
const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];

describe('原地跳高：公分', () => {
  it('對得到動作定義：id、feature 在報告欄位裡', () => {
    const a = normalizeAction(jump as unknown as ActionDef);
    expect(a.id).toBe(JUMP_ACTION);
    expect(a.reportFields?.map((f) => f.feature)).toContain(JUMP_FEATURE);
  });

  it('身高的比例 × 身高 = 公分', () => {
    expect(toCm(0.2, 175)).toBe(35);
    expect(toCm(0.2, 160)).toBe(32);
  });

  it('身高欄位：空白、打到一半、亂填都不算', () => {
    expect(['', ' ', '1', '16', 'abc', '99', '300', String(BODY_MIN - 1), String(BODY_MAX + 1)].map(parseBody)).toEqual(Array(9).fill(null));
    expect(['165', ' 165 ', '165.4', String(BODY_MIN), String(BODY_MAX)].map(parseBody)).toEqual([165, 165, 165, BODY_MIN, BODY_MAX]);
  });

  it('只看這一組、有算次數的；最後一次沒量到就沒有 last（不留著前一次的）', () => {
    const s = jumpSet([rep(1, 0.5), rep(2, 0.2), rep(2, 0.9, { partial: true }), rep(2, 0.24), rep(2, 0.21)], 2);
    expect(s.list).toEqual([{ n: 1, rise: 0.2 }, { n: 2, rise: 0.24 }, { n: 3, rise: 0.21 }]);
    expect(s.best).toEqual({ n: 2, rise: 0.24 });
    expect(s.last).toEqual({ n: 3, rise: 0.21 });
    expect(jumpSet([rep(1, 0.2), rep(1, undefined)], 1)).toMatchObject({ list: [{ n: 1 }], last: null });
    expect(jumpSet([], 1)).toEqual({ list: [], best: null, last: null });
  });

  it('多 2 公分以上才說「比剛剛高」：差 1 公分是量的誤差', () => {
    const prev = { n: 1, rise: 0.2 }; // 160 公分 → 32 公分
    expect(jumpText(0.2, null, 160)).toBe('約 32 公分');
    expect(jumpText(0.206, prev, 160)).toBe('約 33 公分');
    expect(jumpText(0.213, prev, 160)).toBe('約 34 公分，比剛剛高！');
    expect(jumpText(0.15, prev, 160)).toBe('約 24 公分');
  });

  it('長條：最高的那一次用藍色、其他灰色；次數多時只標最高的', () => {
    const few = String(jumpBarsHtml(jumpSet([rep(1, 0.2), rep(1, 0.25)], 1), 160));
    expect(few.match(/class="ok"/g)).toHaveLength(1);
    expect(few).toContain('第 1 次約 32 公分、第 2 次約 40 公分');
    const many = String(jumpBarsHtml(jumpSet(Array.from({ length: 12 }, (_, i) => rep(1, 0.2 + i / 1000)), 1), 160));
    expect(many.match(/<b>\d+<\/b>/g)).toHaveLength(1);
  });

  it('學生看得到的字不含這類字', () => {
    const all = [jumpText(0.2, { n: 1, rise: 0.1 }, 160), bodyNote(null, 160), bodyNote(170, 160)].join('');
    for (const b of BANNED) expect(all).not.toContain(b);
    expect(bodyNote(null, 160)).toContain('160');
    expect(bodyNote(172, 160)).toContain('172');
  });
});
