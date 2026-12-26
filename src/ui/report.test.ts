// 課後報告：CSV 欄位、分數、量測與推估公分、附註（沒評到的項目、分類信心度）
import { describe, expect, it, vi } from 'vitest';
import spike from '../actions/vb_spike_jump.json';
import overhead from '../actions/bd_overhead.json';
import squat from '../actions/squat.json';
import { CONFIG } from '../config';
import type { ActionDef } from '../rules/schema';
import { readCsv } from './readCsv.fixture';
import { SessionReport } from './report';

const parse = (csv: string) => readCsv(csv);
/** 內建動作現在沒有分類的了，匯入的規則可以有：加上分類標籤來測報告的欄位 */
const classy = { ...overhead, classify: { rules: [], default: 'drop', labels: { smash: '殺球', drop: '切球' } } } as unknown as ActionDef;

describe('課後報告', () => {
  const rep = new SessionReport();
  rep.classHeightCm = 160;
  const s1 = rep.begin('7號', spike as unknown as ActionDef);
  s1.reps.push({ t: 0, set: 1, n: 1, partial: false, failed: [], skipped: ['low_contact'], score: 100, measures: { contact_h: 0.2, air_time: 0.5 } });
  s1.reps.push({ t: 1, set: 1, n: 2, partial: false, failed: ['stiff_landing'], skipped: [], score: 67, measures: { contact_h: 0.1, air_time: 0.4 } });
  const s2 = rep.begin('小明', classy);
  s2.reps.push({ t: 2, set: 1, n: 1, partial: false, failed: [], score: 90, cls: 'smash', classConf: 0.92, measures: { fa_peak: 1800 } });

  it('平均分數與平均量測（含推估公分）', () => {
    expect(rep.avgScore(s1)).toBe(84);
    const f = s1.fields.find((x) => x.feature === 'contact_h')!;
    expect(rep.fmtMeasure(f, rep.avgMeasure(s1, 'contact_h'))).toBe('0.15 個身高（約 24 公分，推估）');
  });

  // 換算的膝角最低只給到 45 度，再低沒有依據（AUDIT 58）：學生畫面寫「≤ 45°」，報告不能寫成剛好 45 度
  it('深蹲量到底的：平均前面寫「≤」，附註說實際可能更低', () => {
    const r = new SessionReport(), s = r.begin('1號', squat as unknown as ActionDef), f = s.fields.find((x) => x.feature === 'depth')!;
    const push = (n: number, depth: number) => s.reps.push({ t: n, set: 1, n, partial: false, failed: [], score: 100, measures: { depth } });
    const shown = () => r.fmtMeasure(f, r.avgMeasure(s, 'depth'), r.floorReps(s.actionId, 'depth', s.reps) > 0);
    push(1, 62); push(2, 58);
    expect(shown()).toBe('60 °');
    expect(r.notes().join('')).not.toContain('量到底');
    push(3, CONFIG.standing.minDeg);
    expect(shown()).toBe('≤ 55 °');
    expect(r.notes().join('')).toContain('有 1 下量到底');
  });

  // 同一下可以差約 12 公分（AUDIT 44），列出來會被拿去比較；要量跳多高用「原地跳高」
  it('起跳扣球的報告不列「起跳高度」', () => {
    expect(s1.fields.map((f) => f.label)).toEqual(['滯空', '騰空時手最高點高於鼻子']);
    expect(rep.toCSV()).not.toContain('起跳高度');
  });

  it('CSV：分數、類別、量測與推估公分各一欄；只有座號或暱稱', () => {
    const csv = parse(rep.toCSV());
    const head = csv[0];
    expect(head).toEqual(expect.arrayContaining(['分數（教師參考）', '判定', '判定覆蓋率', '規則指紋', '類別', '騰空時手最高點高於鼻子（個身高）', '騰空時手最高點高於鼻子（公分，推估）', '沒評到的項目（附註）']));
    const row = csv[1];
    expect(row[head.indexOf('分數（教師參考）')]).toBe('100');
    expect(row[head.indexOf('騰空時手最高點高於鼻子（公分，推估）')]).toBe('32');
    expect(row[head.indexOf('沒評到的項目（附註）')]).toBe('揮臂最高點手太低');
    expect(csv[3][head.indexOf('類別')]).toBe('殺球');
  });

  it('附註：哪幾項因為看不清楚沒評、分類信心度、推估方法', () => {
    const n = rep.notes().join('\n');
    expect(n).toMatch(/揮臂最高點手太低：1 \/ 2 次因為看不清楚/);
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
    const csv = parse(r.toCSV());
    expect(csv[0].slice(0, 2)).toEqual(['班級', '座號/代號']);
    expect(csv.slice(1).map((row) => row.slice(0, 2).join(' '))).toEqual(['701 2', '701 12', '702 3', ' 小明']);
    expect(r.missing([{ name: '701', size: 5 }, { name: '702', size: 3 }])).toEqual([
      { klass: '701', actionId: 'vb_spike_jump', actionName: '起跳扣球', seats: [1, 3, 4, 5], text: '1、3–5', partial: '' },
      { klass: '702', actionId: 'vb_spike_jump', actionName: '起跳扣球', seats: [1, 2], text: '1–2', partial: '' },
    ]);
    expect([...r.doneSeats('701')].sort()).toEqual([12, 2]);
  });
});

describe('組的紀錄與完成名單', () => {
  const A = spike as unknown as ActionDef, B = overhead as unknown as ActionDef;
  const rep = (set: number, o: object = {}) => ({ t: 0, set, n: 1, partial: false, failed: [], verdict: 'achieved' as const, ...o });

  it('重設這組：那一組的紀錄刪掉重來，不會變成兩份；其他組不動', () => {
    const r = new SessionReport(), s = r.begin('1號', A);
    r.startSet(s, 1, 5); s.reps.push(rep(1), rep(1)); r.closeSet(s, 1, 'complete');
    r.startSet(s, 2, 5); s.reps.push(rep(2), rep(2), rep(2));
    r.startSet(s, 2, 5);
    expect(s.reps.map((x) => x.set)).toEqual([1, 1]);
    expect(s.sets).toEqual([{ no: 1, status: 'complete', target: 5 }, { no: 2, status: 'running', target: 5 }]);
  });

  it('換人時選「不要這一組」：刪掉那一組；完全沒有紀錄的人不留空白列', () => {
    const r = new SessionReport(), s = r.begin('1號', A);
    r.startSet(s, 1, 5); s.reps.push(rep(1));
    r.discardSet(s, 1);
    expect(r.students).toEqual([]);
  });

  it('完成名單依班級＋項目分開；只做到一半的另外標示', () => {
    const r = new SessionReport();
    const a = r.begin('701 1號', A, { klass: '701', seat: 1 }); r.startSet(a, 1, 5); a.reps.push(rep(1)); r.closeSet(a, 1, 'complete');
    const b = r.begin('701 2號', A, { klass: '701', seat: 2 }); r.startSet(b, 1, 5); b.reps.push(rep(1)); r.closeSet(b, 1, 'saved');
    const c = r.begin('701 1號', B, { klass: '701', seat: 1 }); r.startSet(c, 1, 5); c.reps.push(rep(1)); r.closeSet(c, 1, 'ended');
    expect([...r.doneSeats('701', A.id)]).toEqual([1, 2]);
    expect([...r.doneSeats('701', B.id)]).toEqual([1]);
    expect([...r.partialSeats('701', A.id)]).toEqual([2]);
    expect(r.missing([{ name: '701', size: 3 }]).map((m) => [m.actionId, m.text, m.partial])).toEqual([[A.id, '3', '2'], [B.id, '2–3', '']]);
    expect(r.totals().students).toBe(2); // 同一位同學做兩個項目只算一位
  });

  it('規則設定不同：附註說明不能直接比較', () => {
    const r = new SessionReport();
    for (const [label, key] of [['1號', 'AAA111'], ['2號', 'BBB222']]) r.begin(label, A, undefined, { rule: { version: '2.0.0', key, tolerance: 'normal' } }).reps.push(rep(1));
    expect(r.notes().join('\n')).toMatch(/用過 2 種規則設定.*不能直接比較/);
  });

  it('無法確認是不是這個動作的嘗試：算嘗試、不算有效，也不列入檢查達成率', () => {
    const r = new SessionReport(), s = r.begin('1號', A);
    s.reps.push(rep(1), rep(1, { partial: true, verdict: 'undetermined', reason: 'small', failed: ['low_contact'] }), rep(1, { verdict: 'improve', failed: ['low_contact'] }));
    expect(r.totals()).toMatchObject({ attempts: 3, recognized: 2, achieved: 1, improve: 1, undetermined: 1 });
    expect(r.checkStats().find((x) => x.id.endsWith('low_contact'))).toMatchObject({ attempts: 2, fails: 1 });
  });
});

describe('重新整理後接續', () => {
  it('同一個分頁重新整理：紀錄還在，做到一半的那一組標成沒做完；清空後就沒有了', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    const r = new SessionReport(), s = r.begin('701 1號', spike as unknown as ActionDef, { klass: '701', seat: 1 });
    r.startSet(s, 1, 5); s.reps.push({ t: 0, set: 1, n: 1, partial: false, failed: ['low_contact'], verdict: 'improve' });
    r.persist();
    const b = SessionReport.restore();
    expect(b.students[0]).toMatchObject({ label: '701 1號', sets: [{ no: 1, status: 'saved' }] });
    expect(b.checkStats().find((x) => x.fails)?.label).toContain('揮臂最高點手太低');
    expect([...store.values()].join()).not.toMatch(/blob|data:image/);
    b.destroy();
    expect(SessionReport.restore().students).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe('老師觀察記錄（不開相機）', () => {
  it('和系統判定分開：不算進合計與檢查項目達成率；另有自己的合計；CSV 標「判定方式」；摘要另列一段；重新整理後還在', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    const r = new SessionReport(), A = spike as unknown as ActionDef;
    const sys = r.begin('701 1號', A, { klass: '701', seat: 1 });
    sys.reps.push({ t: 0, set: 1, n: 1, partial: false, failed: [], verdict: 'achieved' });
    const obs = r.begin('701 2號', A, { klass: '701', seat: 2 }, { source: 'observe' });
    r.startSet(obs, 1, 3);
    obs.reps.push({ t: 1, set: 1, n: 1, partial: false, failed: ['low_contact'], kind: 'recognized', verdict: 'improve' }, { t: 2, set: 1, n: 2, partial: false, failed: [], kind: 'recognized', verdict: 'achieved' });
    r.closeSet(obs, 1, 'ended');
    expect(r.totals()).toMatchObject({ students: 1, attempts: 1, achieved: 1, improve: 0 });
    expect(r.checkStats().every((x) => x.fails === 0)).toBe(true);
    expect(r.observedTotals()).toMatchObject({ students: 1, attempts: 2, achieved: 1, improve: 1 });
    expect(r.observedStats()).toEqual([{ label: '起跳扣球・揮臂最高點手太低', fails: 1 }]);
    expect(r.allTotals()).toEqual({ students: 2, attempts: 3 });
    const csv = parse(r.toCSV()), col = csv[0].indexOf('判定方式');
    expect(col).toBeGreaterThan(0);
    expect(csv.slice(1).map((x) => x[col])).toEqual(['系統', '老師觀察（不開相機）', '老師觀察（不開相機）']);
    const sum = parse(r.toSummaryCSV()).map((x) => x.join('|')).join('\n');
    expect(sum).toContain('老師觀察記錄（不開相機，不是系統判定）');
    expect(sum).toContain('待改善：起跳扣球・揮臂最高點手太低|1');
    r.persist();
    const b = SessionReport.restore();
    expect(b.students.map((s) => s.source)).toEqual([undefined, 'observe']);
    b.destroy();
    vi.unstubAllGlobals();
  });
  it('儲存資料裡的來源只收 observe，其他值整筆不收', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    const r = new SessionReport(), s = r.begin('甲', spike as unknown as ActionDef, undefined, { source: 'observe' });
    s.reps.push({ t: 0, set: 1, n: 1, partial: false, failed: [], verdict: 'achieved' });
    r.persist();
    const [k, v] = [...store.entries()][0];
    store.set(k, v.replace('"source":"observe"', '"source":"<img src=x>"'));
    expect(SessionReport.restore().students).toEqual([]);
    vi.unstubAllGlobals();
  });
});
