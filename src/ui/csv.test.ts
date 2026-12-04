import { describe, expect, it } from 'vitest';
import squat from '../actions/squat.json';
import type { ActionDef } from '../rules/schema';
import { cell, numCell, pctCell, textCell, toCsv } from './csv';
import { readCsv } from './readCsv.fixture';
import { SessionReport } from './report';

/** 會被當成公式的內容：開頭是 = + - @ 的文字（前面的空白、BOM、零寬字元不算） */
const risky = (v: string) => /^[\s\u0000-\u001f\u00a0\u200b-\u200f\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(v);
const EVIL = ['=1+1', '+1+1', '-1+1', '@SUM(A1)', '=HYPERLINK("http://x","點我")', "=cmd|'/c calc'!A0", ' =1', '\t=1', '\r=1', '\n=1', '\u00a0=1', '\ufeff=1', '\u200b=1', '＝1+1', '＋1', '＠SUM(A1)', '−1', '"=1"', 'a,=1', 'a;=1', 'a\n=1', 'a\r\n=1+1', 'a"\n=1', '|x', '%x'];

describe('CSV：文字不會變成公式', () => {
  it.each(EVIL)('%j', (v) => {
    for (const sep of [',', ';', '\t']) { // 不同地區設定的分隔符號
      const rows = readCsv(toCsv([['姓名', v, '後面']]), sep);
      expect(rows).toHaveLength(1); // 沒有被換行拆成新的一列
      for (const c of rows[0]) expect(risky(c), JSON.stringify(c)).toBe(false);
    }
  });
  it('一般文字原樣：引號、逗號、分號、中文、表情符號都還在', () => {
    for (const v of ['小明', 'a"b', 'a,b', 'a;b', '7號', '701 5號', '🏐', "O'Brien", '1-2']) expect(readCsv(toCsv([[v]]))[0][0]).toBe(v);
    expect(textCell('a\nb\tc')).toBe('"a b c"'); // 換行與 Tab 變空白，不會拆列
    expect(textCell('a\u0000b\u202ec')).toBe('"abc"'); // 控制字元、反轉文字方向的字元拿掉
  });
  it('數字維持數字格式：不加引號、不加單引號，負數也是', () => {
    expect([numCell(5), numCell(-0.25, 2), numCell(null), numCell(NaN), pctCell(0.834), pctCell(null)].map(cell)).toEqual(['5', '-0.25', '', '', '83%', '']);
  });
});

describe('整份報告', () => {
  const A = squat as unknown as ActionDef;
  const mk = () => {
    const r = new SessionReport(); r.startedAt = 1e12;
    const add = (label: string, who?: { klass: string; seat: number }) => { const s = r.begin(label, A, who, { hand: 'left', rule: { version: '=1', key: 'ABC123', tolerance: 'normal' } }); r.startSet(s, 1, 10); s.reps.push({ t: 1e12 + 61_000, set: 1, n: 1, partial: false, failed: ['depth'], coverage: 1, score: 80, measures: { depth: -3.5 } }); };
    add('=cmd()'); add('x', { klass: '=HYPERLINK(1)', seat: 7 }); add('701 8號', { klass: '701', seat: 8 });
    return r;
  };
  it('完整報告：每一格都不是公式；座號、分數、量測是數字', () => {
    const csv = mk().toCSV(), rows = readCsv(csv);
    for (const r of rows) for (const c of r) if (!/^-?\d+(\.\d+)?%?$/.test(c)) expect(risky(c), c).toBe(false);
    expect(rows.every((r) => r.length === rows[0].length)).toBe(true);
    expect(csv).toMatch(/,8,"深蹲",1,/); expect(csv).toMatch(/,100%,80,/); expect(csv).toMatch(/,-3\.5|,-4/);
    expect(csv.startsWith('\ufeff"班級"')).toBe(true); expect(csv.includes('\r\n')).toBe(true);
  });
  it('匿名報告：沒有班級、座號、暱稱、慣用手、時刻；同一位學生同一個代號；不照座號排', () => {
    const r = mk(), s2 = r.begin('701 8號', A, { klass: '701', seat: 8 }); s2.reps.push({ t: 1e12 + 125_000, set: 1, n: 1, partial: false, failed: [] });
    const csv = r.anonymized().toCSV(), rows = readCsv(csv);
    expect(csv).not.toMatch(/701|HYPERLINK|cmd|左手|\d\d:\d\d:\d\d/);
    expect(rows[0].slice(0, 2)).toEqual(['學生代號', '動作']); expect(rows[0]).not.toContain('慣用手');
    expect(new Set(rows.slice(1).map((x) => x[0])).size).toBe(3);
    expect(rows.slice(1).map((x) => Number(x[5])).sort()).toEqual([1, 1, 1, 2]); // 開始後第幾分鐘
    expect(r.students[0].label).toBe('=cmd()'); // 原本的紀錄沒有被改
    const orders = new Set(Array.from({ length: 40 }, () => r.anonymized().students.map((x) => x.reps[0].t).join())); expect(orders.size).toBeGreaterThan(1); // 代號每次重新抽
  });
  it('全班摘要：只有合計，沒有任何一位學生', () => {
    const csv = mk().toSummaryCSV();
    expect(csv).toContain('"學生人數",3'); expect(csv).not.toMatch(/701|HYPERLINK|cmd|號|學生 \d/);
  });
});
