// 班級名單：解析、下一位座號、還沒測到的座號
import { describe, expect, it } from 'vitest';
import { missingSeats, nextSeat, parseRoster, rosterText, seatLabel, seatRanges } from './roster';

describe('班級名單', () => {
  it('每行一班，人數可省略（預設 30），重複的只留一個', () => {
    expect(parseRoster('701 30\n702,29\n\n  三年二班\t25人\n701 10\n803')).toEqual([
      { name: '701', size: 30 }, { name: '702', size: 29 }, { name: '三年二班', size: 25 }, { name: '803', size: 30 },
    ]);
  });

  it('人數限制在 1–60', () => {
    expect(parseRoster('A 0\nB 99')).toEqual([{ name: 'A', size: 1 }, { name: 'B', size: 60 }]);
  });

  it('文字來回轉換不變', () => {
    const r = parseRoster('701 30\n702 29');
    expect(parseRoster(rosterText(r))).toEqual(r);
  });

  it('標籤只有班級與座號', () => expect(seatLabel('701', 5)).toBe('701 5號'));

  it('下一位：跳過已測過的座號，最後一號之後從頭補測', () => {
    expect(nextSeat(30, 5, new Set())).toBe(6);
    expect(nextSeat(30, 5, new Set([6, 7]))).toBe(8);
    expect(nextSeat(5, 5, new Set([1, 2, 5]))).toBe(3);
    expect(nextSeat(3, 2, new Set([1, 2, 3]))).toBe(3);
  });

  it('還沒測到的座號與縮寫', () => {
    const m = missingSeats(12, new Set([4, 5, 6, 8, 11]));
    expect(m).toEqual([1, 2, 3, 7, 9, 10, 12]);
    expect(seatRanges(m)).toBe('1–3、7、9–10、12');
  });
});
