// 存在瀏覽器裡的東西都當成不可信：內容壞掉、被別的程式改過、過期、清除之後又冒出來。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import squat from '../actions/squat.json';
import type { ActionDef } from '../rules/schema';
import { ClassLock } from './lock';
import { KEEP_MS, SessionReport } from './report';
import { CLASS_KEEP_DAYS, DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings } from './settings';

const mk = () => { const m = new Map<string, string>(); return Object.assign(m, { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }); };
let L: ReturnType<typeof mk>, S: ReturnType<typeof mk>;
beforeEach(() => { L = mk(); S = mk(); vi.stubGlobal('localStorage', L); vi.stubGlobal('sessionStorage', S); });
const A = squat as unknown as ActionDef, P = '"><img src=x onerror=1>', SK = 'pe-motion.session', CK = 'pe-motion.settings';
const make = (now = Date.now()) => { const r = new SessionReport(), s = r.begin('701 5號', A, { klass: '701', seat: 5 }); r.startSet(s, 1, 10); s.reps.push({ t: now, set: 1, n: 1, partial: false, failed: ['depth'], score: 80, measures: { depth: 90 } }); r.persist(now); return r; };

describe('設定', () => {
  it('每一欄被換成奇怪的東西：那一欄用預設值，其他欄照收，多的欄位丟掉', () => {
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof typeof DEFAULT_SETTINGS)[]) for (const v of [P, null, [], {}, NaN, 1e99, -1, '__proto__', { __proto__: 1 }, [[1]]]) {
      const s = sanitizeSettings({ ...DEFAULT_SETTINGS, reps: 7, [k]: v, evil: 1 });
      expect(JSON.stringify(s), `${k}`).not.toContain('img'); expect(Object.keys(s).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
      for (const [q, d] of Object.entries(DEFAULT_SETTINGS)) if (d !== null && q !== 'audioExtraMs') expect(typeof s[q as 'sets'], q).toBe(typeof d);
      if (k !== 'reps') expect(s.reps).toBe(7);
    }
    expect(({} as Record<string, unknown>).evil).toBeUndefined();
  });
  it('門檻微調：鍵名與數值都檢查；__proto__ 進不來', () => {
    const s = sanitizeSettings(JSON.parse(`{"overrides":{"squat":{"depth":[null,90],"x y":[0,1],"bad":["a",1]},"__proto__":{"depth":[0,1]}},"disabledChecks":{"squat":["depth"],"z":[${JSON.stringify(P)}]}}`));
    expect(s.overrides).toEqual({ squat: { depth: [null, 90] } }); expect(s.disabledChecks).toEqual({ squat: ['depth'] }); expect(Object.getPrototypeOf(s.overrides)).toBe(Object.prototype);
  });
  it.each(['{', '[]', 'null', '5', '"x"', '['.repeat(500)])('整份是 %j：全部用預設值，不會當掉', (x) => { L.set(CK, x); expect(loadSettings()).toEqual(DEFAULT_SETTINGS); });
  it('把握門檻：存的是舊預設 0.65 就換成新預設一次；老師調過的數字、換過之後再調回 0.65 都不動', () => {
    const load = (o: object) => { L.set(CK, JSON.stringify(o)); return loadSettings().minConfidence; };
    expect(load({ minConfidence: 0.65 })).toBe(DEFAULT_SETTINGS.minConfidence);
    expect(load({ minConfidence: 0.7 })).toBe(0.7);
    expect(load({ ...DEFAULT_SETTINGS, minConfidence: 0.65 })).toBe(0.65);
  });
  it('空間不足：回報存不進去，不丟例外', () => { L.setItem = () => { throw new DOMException('', 'QuotaExceededError'); }; expect(saveSettings(DEFAULT_SETTINGS)).toBe(false); });
  it(`班級名單 ${CLASS_KEEP_DAYS} 天沒用：真的從 storage 刪掉`, () => {
    const now = Date.now(), s = { ...DEFAULT_SETTINGS, classes: [{ name: '701', size: 30 }], currentClass: '701', classesUsedAt: now - CLASS_KEEP_DAYS * 86400_000 + 1000 };
    saveSettings(s); expect(loadSettings(now).classes).toHaveLength(1); expect(loadSettings(now + 2000).classes).toEqual([]); expect(L.get(CK)).not.toContain('701');
  });
});

describe('課堂紀錄', () => {
  it('過期：讀不到，而且 storage 裡真的沒有了；分頁一直開著也會判斷到期', () => {
    const now = Date.now(), r = make(now - KEEP_MS - 1); expect(r.expired(now)).toBe(true); expect(S.get(SK)).toContain('701');
    expect(SessionReport.restore(now).students).toEqual([]); expect(S.has(SK)).toBe(false);
  });
  it('清除之後：晚到的寫入不會存回來；重新打開已關閉的分頁（瀏覽器還原舊 sessionStorage）也不會還原', () => {
    const r = make(), copy = S.get(SK)!; r.destroy(); r.persist(); expect(S.has(SK)).toBe(false); expect(r.students).toEqual([]);
    SessionReport.markCleared(Date.now() + 5); S.set(SK, copy); expect(SessionReport.restore(Date.now() + 10).students).toEqual([]); expect(S.has(SK)).toBe(false);
  });
  it('內容被污染：不合格的那位整筆不收，其他照常', () => {
    make(); const d = JSON.parse(S.get(SK)!) as { students: Record<string, unknown>[]; notes: unknown[]; labels: unknown[] }, good = d.students[0];
    d.students = [good, { ...good, label: 'x'.repeat(99) }, { ...good, reps: [{ ...(good.reps as object[])[0], score: P }] }, { ...good, rule: { version: P, key: P, tolerance: 'normal' } }, { ...good, evil: 1 }, null as never, 5 as never]; d.notes = [P, 1]; d.labels = [[P, P]];
    S.set(SK, JSON.stringify(d)); const r = SessionReport.restore(); expect(r.students).toHaveLength(1); expect(r.checkLabel('squat', P)).toBe(P); expect(JSON.stringify(r)).not.toContain('img');
  });
  it.each(['{', 'null', '[]', '{"at":"x"}', '{"at":99999999999999}', '['.repeat(99)])('整份是 %j：當作沒有，並刪掉', (x) => { S.set(SK, x); expect(SessionReport.restore().students).toEqual([]); expect(S.has(SK)).toBe(false); });
  it('匿名版不會被存進 storage', () => { const r = make(); S.clear(); r.anonymized().persist(); expect(S.size).toBe(0); });
});

describe('課堂鎖定（防誤觸）', () => {
  it('PIN 對才解鎖；重新整理還是鎖著；storage 裡看不到 PIN；打錯 5 次要等', async () => {
    const a = new ClassLock(); await a.lock('4821'); expect(L.get('pe-motion.lock')).not.toContain('4821');
    const b = new ClassLock(); expect([b.on, b.hasPin]).toEqual([true, true]);
    for (let i = 0; i < 5; i++) expect(await b.unlock('0000', 1000)).toBe(false);
    expect(await b.unlock('4821', 2000)).toBe(false); expect(await b.unlock('4821', 20_000)).toBe(true); expect(L.has('pe-motion.lock')).toBe(false);
  });
  it('不設 PIN 也能鎖；內容壞掉時解得開，不會把老師鎖在外面', async () => {
    const a = new ClassLock(); await a.lock(''); expect([a.on, a.hasPin, await a.unlock('')]).toEqual([true, false, true]);
    L.set('pe-motion.lock', '{"salt":5}'); const b = new ClassLock(); expect([b.on, await b.unlock('')]).toEqual([true, true]);
  });
});
