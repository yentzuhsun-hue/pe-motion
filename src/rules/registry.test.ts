import { beforeEach, describe, expect, it, vi } from 'vitest';
import pitch from '../actions/bs_pitch.json';
import squat from '../actions/squat.json';
import { run } from '../security/guard';
import { builtinActions, commitImport, customIntact, listActions, loadCustom, MAX_CUSTOM, prepareImport, removeAllCustom, removeCustom, restorePrevious } from './registry';
import { actionShape, RULE_LIMITS } from './ruleSchema';
import type { ActionDef } from './schema';

type Any = Record<string, any>; // eslint-disable-line
let store: Map<string, string>, full = false;
beforeEach(() => {
  store = new Map(); full = false;
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, removeItem: (k: string) => store.delete(k), setItem: (k: string, v: string) => { if (full) throw new DOMException('x', 'QuotaExceededError'); store.set(k, v); } });
});
const mut = (f: (a: Any) => void, base: object = squat) => { const a = structuredClone(base) as Any; f(a); return JSON.stringify(a); };
const errs = async (raw: string) => { const r = await prepareImport(raw, 'x.json'); return r.ok ? [] : r.errs; };
const put = async (raw: string, name = 'a.json') => { const r = await prepareImport(raw, name); if (!r.ok) throw new Error(r.errs.join()); return commitImport(r.preview); };

describe('匯入：結構', () => {
  it('大小、深度、數量、長度、型別、數值範圍、不認得的欄位', async () => {
    expect(await errs(' '.repeat(RULE_LIMITS.maxBytes + 1))).toEqual([expect.stringContaining('太大')]);
    expect(await errs('['.repeat(50_000))).toEqual([expect.stringContaining('巢狀太深')]);
    expect(await errs('{')).toEqual(['不是有效的 JSON']);
    expect((await errs(mut((a) => { a.name = 'A'.repeat(31); })))[0]).toMatch(/name：太長/);
    expect((await errs(mut((a) => { a.checks = Array.from({ length: 25 }, (_, i) => ({ ...a.checks[0], id: `c${i}` })); })))[0]).toMatch(/checks：項目數量/);
    expect((await errs(mut((a) => { for (let i = 0; i < 61; i++) a.metrics[`m${i}`] = a.metrics.knee_l ?? { fn: 'torsoLen' }; })))[0]).toMatch(/metrics：最多 60 項/);
    expect((await errs(mut((a) => { a.defaults.reps = 1e9; })))[0]).toMatch(/defaults\.reps/);
    expect((await errs(mut((a) => { a.checks[0].range = [0, '1']; })))[0]).toMatch(/要是數字/);
    expect((await errs(mut((a) => { a.evil = 1; })))[0]).toMatch(/evil：不認得這個欄位/);
    expect((await errs(mut((a) => { a.checks[0].cue = '假\u202e冒'; })))[0]).toMatch(/控制字元/);
    for (const x of ['null', '1', '"a"', '[]', '{}', '{"schemaVersion":2}', '{"checks":5}', '{"checks":[null]}']) expect((await errs(x)).length, x).toBeGreaterThan(0);
  });
  it('名稱注入：id、檢查 id、metric 名稱、單位、連結', async () => {
    const P = '"><img src=x onerror=1>';
    for (const f of [(a: Any) => { a.id = P; }, (a: Any) => { a.checks[1].id = P; }, (a: Any) => { a.metrics[P] = { fn: 'torsoLen' }; }, (a: Any) => { a.display[0][2] = P; }, (a: Any) => { a.unit = P; }, (a: Any) => { a.science.sources[0].url = 'javascript:alert(1)'; }, (a: Any) => { a.science.sources[0].url = `https://a.b/${P}`; }, (a: Any) => { a.view = 'constructor'; }]) expect((await errs(mut(f))).length).toBeGreaterThan(0);
  });
  it('prototype pollution：任何一層的 __proto__、constructor、toString 都不收，全域物件沒有被動到', async () => {
    const base = mut(() => {});
    const bad = [base.replace('"id":"squat"', '"id":"__proto__"'), base.replace('"metrics":{', '"metrics":{"__proto__":{"fn":"torsoLen"},'), base.replace('"metrics":{', '"metrics":{"constructor":{"fn":"torsoLen"},'), base.replace('{', '{"__proto__":{"polluted":1},'), base.replace('"defaults":{', '"defaults":{"__proto__":{"polluted":1},'), mut((a) => { a.metrics.toString = { fn: 'torsoLen' }; })];
    for (const b of bad) expect((await errs(b)).length, b.slice(0, 60)).toBeGreaterThan(0);
    expect(({} as Any).polluted).toBeUndefined(); expect(Object.prototype).not.toHaveProperty('fn');
    const r = run(actionShape, JSON.parse(base)); expect(r.ok && Object.getPrototypeOf(r.value)).toBe(Object.prototype);
  });
  it('互相參照繞成一圈（會讓每一幀無限遞迴）', async () => {
    expect((await errs(mut((a) => { a.metrics.aa = { fn: 'max', of: ['bb'] }; a.metrics.bb = { fn: 'max', of: ['aa'] }; }))).join()).toMatch(/metric 互相參照/);
    expect((await errs(mut((a) => { a.features.p = { fn: 'ratio', a: 'q', b: 'q' }; a.features.q = { fn: 'ratio', a: 'p', b: 'p' }; }))).join()).toMatch(/feature 互相參照/);
  });
  it('亂改：隨機把內建規則的某個值換成奇怪的東西，匯入不會當掉', async () => {
    const weird: unknown[] = [null, [], {}, -1, 1e308, '', '__proto__', '<b>', true, [[[[]]]], { toString: 1 }]; let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let i = 0; i < 400; i++) {
      const a = structuredClone(i % 2 ? squat : pitch) as Any; let o: Any = a;
      for (let d = 0; d < 5; d++) { const ks = Object.keys(o); if (!ks.length) break; const k = ks[rnd(ks.length)]; if (d === 4 || typeof o[k] !== 'object' || !o[k] || !rnd(3)) { o[k] = weird[rnd(weird.length)]; break; } o = o[k]; }
      const r = await prepareImport(JSON.stringify(a), 'f.json'); if (r.ok) expect(r.preview.rule.def.id).toMatch(/^my_/);
    }
  });
});

describe('匯入：內建規則與安全門檻', () => {
  const safe = (a: Any) => a.checks.find((c: Any) => c.severity === 'safety');
  it('不會取代內建規則：另開 my_ 動作、名稱標「自訂」、驗證程度歸零、看得到來源', async () => {
    const before = JSON.stringify(builtinActions().get('squat'));
    expect(await put(mut((a) => { a.name = '深蹲'; a.checks.find((c: Any) => c.id === 'depth').range = [null, 120]; a.science.validation = { level: 'class', note: '假的' }; }), '隔壁班.json')).toEqual([]);
    const all = listActions(), my = all.find((a) => a.id === 'my_squat')!;
    expect(JSON.stringify(all.find((a) => a.id === 'squat'))).toBe(before);
    expect(my).toMatchObject({ name: '深蹲（自訂）', science: { validation: { level: 'none' } } });
    expect(loadCustom().rules[0].source).toMatchObject({ file: '隔壁班.json', basedOn: 'squat', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });
  it.each<[string, (a: Any) => void]>([
    ['放寬', (a) => { safe(a).range = [0, null]; }], ['拿掉', (a) => { a.checks = a.checks.filter((c: Any) => c.severity !== 'safety'); delete a.science; }], ['降級', (a) => { safe(a).severity = 'polish'; }],
    ['改量法', (a) => { const c = safe(a); a.metrics[c.metric] = { fn: 'torsoLen' }; }], ['把門檻調到幾乎不評', (a) => { safe(a).minConfidence = 1; }], ['只在用不到的階段檢查', (a) => { safe(a).phases = [a.phases[0].id]; }],
  ])('安全項目不能用匯入的方式動手腳：%s', async (_n, f) => {
    expect((await errs(mut(f))).join()).toMatch(/安全/);
    // 直接寫進 localStorage 也不行：讀取時同一套檢查
    store.set('pe-motion.customActions', JSON.stringify({ v: 2, rules: [{ def: JSON.parse(mut(f)), source: {} }] }));
    expect(loadCustom()).toMatchObject({ rules: [], rejected: 1 });
  });
  it('變嚴格可以', async () => { expect(await errs(mut((a) => { const c = safe(a); c.range = [c.range[0] + 0.05, c.range[1]]; }))).toEqual([]); });
  it('v0.2 存的舊格式（可以蓋掉內建的那種）：讀進來變成另一個動作，內建恢復原樣', () => {
    store.set('pe-motion.customActions', JSON.stringify([JSON.parse(mut((a) => { a.checks.find((c: Any) => c.id === 'depth').range = [null, 130]; }))]));
    const l = listActions();
    expect((l.find((a) => a.id === 'squat') as ActionDef).checks.find((c) => c.id === 'depth')!.range).toEqual([null, 100]);
    expect(l.find((a) => a.id === 'my_squat')!.checks.find((c) => c.id === 'depth')!.range).toEqual([null, 130]);
  });
});

describe('儲存、還原、污染', () => {
  it('再匯入同一個：可以還原上一版；移除；全部移除', async () => {
    await put(mut((a) => { a.ruleVersion = '9.0.1'; })); await put(mut((a) => { a.ruleVersion = '9.0.2'; }), 'b.json');
    const v = () => loadCustom().rules[0]?.def.ruleVersion;
    expect(v()).toBe('9.0.2'); expect(restorePrevious('my_squat')).toEqual([]); expect(v()).toBe('9.0.1'); restorePrevious('my_squat'); expect(v()).toBe('9.0.2');
    expect(await customIntact(loadCustom().rules[0])).toBe(true);
    removeCustom('my_squat'); expect(loadCustom().rules).toEqual([]); expect(restorePrevious('my_squat')).not.toEqual([]);
    await put(mut(() => {}, pitch)); expect(await customIntact(loadCustom().rules[0])).toBe(true); removeAllCustom(); expect(store.size).toBe(0);
  });
  it('存著的內容被改過：指紋對不上', async () => {
    await put(mut(() => {})); const d = JSON.parse(store.get('pe-motion.customActions')!) as Any; d.rules[0].def.checks.find((c: Any) => c.id === 'depth').range = [null, 101]; store.set('pe-motion.customActions', JSON.stringify(d));
    expect(await customIntact(loadCustom().rules[0])).toBe(false);
  });
  it('空間不足：說明原因、原本的不動；數量有上限', async () => {
    await put(mut((a) => { a.ruleVersion = '1.1'; })); const old = store.get('pe-motion.customActions'); full = true;
    expect((await put(mut((a) => { a.ruleVersion = '1.2'; })))[0]).toMatch(/空間不足/); expect(store.get('pe-motion.customActions')).toBe(old);
    full = false; removeAllCustom();
    for (let i = 0; i < MAX_CUSTOM; i++) expect(await put(mut((a) => { a.id = `n${i}`; }))).toEqual([]);
    expect((await errs(mut((a) => { a.id = 'one_more'; }))).join()).toMatch(/最多/);
  });
  it.each(['', '{', 'null', '5', '[null,1,"x",{}]', '{"rules":{}}', '{"rules":[{"def":{"id":"squat"}}]}', '['.repeat(9999)])('localStorage 被寫成 %j：內建規則照常', (x) => { store.set('pe-motion.customActions', x); expect(listActions()).toHaveLength(Object.keys(import.meta.glob('../actions/*.json')).length); });
});
