// 課後報告：CSV 欄位、分數、量測與推估公分、附註（沒評到的項目、分類信心度）
import { describe, expect, it } from 'vitest';
import spike from '../actions/vb_spike_jump.json';
import overhead from '../actions/bd_overhead.json';
import type { ActionDef } from '../rules/schema';
import { SessionReport } from './report';

describe('課後報告', () => {
  const rep = new SessionReport();
  rep.classHeightCm = 160;
  const s1 = rep.begin('7號', spike as unknown as ActionDef);
  s1.reps.push({ t: 0, set: 1, n: 1, partial: false, failed: [], skipped: ['low_contact'], score: 100, measures: { jump: 0.2, air_time: 0.5 } });
  s1.reps.push({ t: 1, set: 1, n: 2, partial: false, failed: ['stiff_landing'], skipped: [], score: 67, measures: { jump: 0.1, air_time: 0.4 } });
  const s2 = rep.begin('小明', overhead as unknown as ActionDef);
  s2.reps.push({ t: 2, set: 1, n: 1, partial: false, failed: [], score: 90, cls: 'smash', classConf: 0.92, measures: { fa_peak: 1800 } });

  it('平均分數與平均量測（含推估公分）', () => {
    expect(rep.avgScore(s1)).toBe(84);
    const f = s1.fields.find((x) => x.feature === 'jump')!;
    expect(rep.fmtMeasure(f, rep.avgMeasure(s1, 'jump'))).toBe('0.15 個身高（約 24 公分，推估）');
  });

  it('CSV：分數、類別、量測與推估公分各一欄；只有座號或暱稱', () => {
    const csv = rep.toCSV().replace(/^﻿/, '').split('\n').map((l) => l.split(','));
    const head = csv[0];
    expect(head).toEqual(expect.arrayContaining(['分數', '類別', '起跳高度（個身高）', '起跳高度（公分，推估）', '沒評到的項目（附註）']));
    const row = csv[1];
    expect(row[head.indexOf('分數')]).toBe('100');
    expect(row[head.indexOf('起跳高度（公分，推估）')]).toBe('32');
    expect(row[head.indexOf('沒評到的項目（附註）')]).toBe('擊球點太低');
    expect(csv[3][head.indexOf('類別')]).toBe('殺球');
  });

  it('附註：哪幾項因為看不清楚沒評、分類信心度、推估方法', () => {
    const n = rep.notes().join('\n');
    expect(n).toMatch(/擊球點太低：1 \/ 2 次因為看不清楚/);
    expect(n).toMatch(/殺球 1 次（平均信心度 0\.92）/);
    expect(n).toMatch(/全班平均身高 160 公分，是推估值/);
  });

  it('有選班級：CSV 分成班級、座號兩欄，依班級座號排序；列出還沒測到的座號', () => {
    const r = new SessionReport();
    const rep1 = { t: 0, set: 1, n: 1, partial: false, failed: [] };
    r.begin('702 3號', spike as unknown as ActionDef, { klass: '702', seat: 3 }).reps.push(rep1);
    r.begin('701 12號', spike as unknown as ActionDef, { klass: '701', seat: 12 }).reps.push(rep1);
    r.begin('701 2號', spike as unknown as ActionDef, { klass: '701', seat: 2 }).reps.push(rep1);
    r.begin('701 4號', spike as unknown as ActionDef, { klass: '701', seat: 4 });   // 開始了但一次都沒做：不算測過
    r.begin('小明', spike as unknown as ActionDef).reps.push(rep1);
    expect(r.sortedStudents().map((s) => s.label)).toEqual(['701 2號', '701 4號', '701 12號', '702 3號', '小明']);
    const csv = r.toCSV().replace(/^\uFEFF/, '').split('\n').map((l) => l.split(','));
    expect(csv[0].slice(0, 2)).toEqual(['班級', '座號/暱稱']);
    expect(csv.slice(1).map((row) => row.slice(0, 2).join(' '))).toEqual(['701 2', '701 12', '702 3', ' 小明']);
    expect(r.missing([{ name: '701', size: 5 }, { name: '702', size: 3 }])).toEqual([
      { klass: '701', seats: [1, 3, 4, 5], text: '1、3–5' },
      { klass: '702', seats: [1, 2], text: '1–2' },
    ]);
    expect([...r.doneSeats('701')].sort()).toEqual([12, 2]);
  });
});
