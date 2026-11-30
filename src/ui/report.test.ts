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
});
