// 負責：收集所有動作定義（src/actions/ 的內建規則、老師匯入的自訂規則），以及匯入的整個流程：
//   檢查大小與結構 → 檢查語意 → 比對內建的安全門檻 → 給老師看摘要 → 確認後才存；可以還原上一版或整個移除。
// 原則：內建規則永遠不會被匯入的檔案取代。自訂規則一律另開一個 my_ 開頭的動作，名稱加「（自訂）」，驗證程度一律標「沒有驗證」。
// 不負責：欄位結構（ruleSchema.ts）、語意（schema.ts）、畫面（ui/settingsDialog.ts）。
import { CONFIG } from '../config';
import { isReserved, orDefault, parseJson, run, text, num as number, match } from '../security/guard';
import { actionShape, RULE_LIMITS } from './ruleSchema';
import { CATEGORIES, featureRefs, metricRefs, normalizeAction, upgradeAction, validateAction, type ActionDef, type CheckDef } from './schema';

const STORAGE_KEY = 'pe-motion.customActions';
const PREFIX = 'my_';
export const MAX_CUSTOM = 20;
const MAX_STORE = 1_500_000;

const bundled = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

export interface RuleSource { file: string; importedAt: number; /** 規則內容的 SHA-256（十六進位，見 fingerprint） */ sha256: string; /** 內建規則的 id；空字串 = 全新的動作 */ basedOn: string }
export interface CustomRule { def: ActionDef; source: RuleSource; prev?: { def: ActionDef; source: RuleSource } }
export interface ImportPreview { rule: CustomRule; warnings: string[]; replaces: RuleSource | null; safety: string[] }

let builtin: Map<string, ActionDef> | null = null;
export function builtinActions(): Map<string, ActionDef> {
  if (builtin) return builtin;
  builtin = new Map();
  for (const [path, raw] of Object.entries(bundled)) {
    const errs = validateAction(raw);
    if (errs.length) { console.error(`動作定義 ${path} 有誤：`, errs); continue; }
    builtin.set((raw as ActionDef).id, normalizeAction(raw as ActionDef));
  }
  return builtin;
}

/** 結構 + 語意都合格才回傳乾淨的定義 */
function parseRule(value: unknown): { ok: true; def: ActionDef } | { ok: false; errs: string[] } {
  let up: unknown;
  try { up = upgradeAction(value); } catch { return { ok: false, errs: ['舊版格式無法轉換'] }; }
  const r = run(actionShape, up, RULE_LIMITS.maxNodes);
  if (!r.ok) return r;
  let errs: string[];
  try { errs = validateAction(r.value); } catch { errs = ['規則內容互相矛盾，無法檢查']; }
  return errs.length ? { ok: false, errs: errs.slice(0, 12) } : { ok: true, def: r.value };
}

const baseId = (id: string): string => (id.startsWith(PREFIX) ? id.slice(PREFIX.length) : id);

/** 一項檢查用到的所有量法（metric、feature、事件）：改了量法，門檻數字一樣也沒有意義 */
function method(a: ActionDef, c: CheckDef): string {
  const out: Record<string, unknown> = {}, seen = new Set<string>();
  const metric = (m: string) => { if (seen.has(`m${m}`)) return; seen.add(`m${m}`); const d = a.metrics[m]; out[`m:${m}`] = d; if (d) metricRefs(d).forEach(metric); };
  const feature = (f: string) => { if (seen.has(`f${f}`)) return; seen.add(`f${f}`); const d = a.features?.[f]; out[`f:${f}`] = d; if (d) { if ('metric' in d) metric(d.metric); if ('until' in d && d.until) metric(d.until); featureRefs(d).forEach(feature); } };
  if (c.metric) metric(c.metric);
  if (c.feature) { feature(c.feature); if (a.mode === 'trial') { out.events = a.events; out.trigger = a.trigger; } }
  return JSON.stringify(out);
}

/** 和內建規則比：安全項目不見、變寬鬆、改量法，都不能用匯入的方式發生 */
export function safetyProblems(base: ActionDef, def: ActionDef): string[] {
  const out: string[] = [];
  for (const b of base.checks.filter((c) => c.severity === 'safety')) {
    const c = def.checks.find((x) => x.id === b.id);
    if (!c) { out.push(`少了優先項目「${b.label}」`); continue; }
    if (c.severity !== 'safety') out.push(`優先項目「${b.label}」被改成不是優先項目`);
    const lo = b.range[0] !== null && (c.range[0] === null || c.range[0] < b.range[0]), hi = b.range[1] !== null && (c.range[1] === null || c.range[1] > b.range[1]);
    if (lo || hi) out.push(`優先項目「${b.label}」的門檻比內建寬鬆`);
    const same = (k: 'metric' | 'feature' | 'phases' | 'slack' | 'onlyFor') => JSON.stringify(b[k] ?? null) === JSON.stringify(c[k] ?? null);
    if (!same('metric') || !same('feature') || !same('phases') || !same('slack') || !same('onlyFor') || (c.minConfidence ?? CONFIG.rules.defaultMinConfidence) > (b.minConfidence ?? CONFIG.rules.defaultMinConfidence) || method(base, b) !== method(def, c)) out.push(`優先項目「${b.label}」的量法或檢查時機被改過`);
  }
  return out;
}

/** 自訂規則的樣子：換 id、標名稱、驗證程度歸零 */
function brand(def: ActionDef): ActionDef {
  const id = `${PREFIX}${baseId(def.id)}`.slice(0, 48), name = def.name.replace(/（自訂）$/, '').slice(0, 25) + '（自訂）';
  return { ...def, id, name, ...(def.science ? { science: { ...def.science, validation: { level: 'none' as const, note: '這是匯入的自訂規則，系統沒有驗證過它的內容。' } } } : {}) };
}

const sourceOf = (x: unknown): RuleSource => {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return { file: orDefault(text(80), o.file, '不明'), importedAt: orDefault(number(0, 4e12), o.importedAt, 0), sha256: orDefault(match(/^[0-9a-f]{64}$/, ''), o.sha256, ''), basedOn: orDefault(match(/^[A-Za-z_]\w{0,47}$/, ''), o.basedOn, '') };
};

/** 讀出自訂規則。每次都重新驗證：localStorage 可能被同網域的其他網頁或舊版寫過。不合格的不載入，只回報幾個 */
export function loadCustom(): { rules: CustomRule[]; rejected: number } {
  const rules: CustomRule[] = []; let rejected = 0;
  let raw: unknown[];
  try {
    const p = parseJson(localStorage.getItem(STORAGE_KEY) ?? '[]', { maxBytes: MAX_STORE, maxDepth: RULE_LIMITS.maxDepth + 4 });
    if (!p.ok) return { rules, rejected: 1 };
    raw = Array.isArray(p.value) ? p.value : Array.isArray((p.value as { rules?: unknown } | null)?.rules) ? (p.value as { rules: unknown[] }).rules : [];
  } catch { return { rules, rejected }; }
  for (const x of raw.slice(0, MAX_CUSTOM)) {
    // v0.2 以前直接存定義本身，而且可以蓋掉內建規則：讀進來時改成另開一個
    const wrapped = !!x && typeof x === 'object' && Object.hasOwn(x, 'def');
    const r = parseRule(wrapped ? (x as { def: unknown }).def : x);
    const def = r.ok ? brand(r.def) : null, base = def ? builtinActions().get(baseId(def.id)) : undefined;
    if (!def || isReserved(def.id) || rules.some((y) => y.def.id === def.id) || (base && safetyProblems(base, def).length)) { rejected++; continue; }
    const rule: CustomRule = { def: normalizeAction(def), source: wrapped ? sourceOf((x as { source: unknown }).source) : { file: '舊版匯入', importedAt: 0, sha256: '', basedOn: base ? base.id : '' } };
    const pv = wrapped ? (x as { prev?: { def?: unknown; source?: unknown } }).prev : undefined;
    if (pv?.def) { const q = parseRule(pv.def); if (q.ok && !(base && safetyProblems(base, brand(q.def)).length)) rule.prev = { def: normalizeAction(brand(q.def)), source: sourceOf(pv.source) }; }
    rules.push(rule);
  }
  return { rules, rejected: rejected + Math.max(0, raw.length - MAX_CUSTOM) };
}

/** 存不進去（空間不足、無痕視窗）時，原本的內容不動，回傳說明 */
function store(rules: CustomRule[]): string[] {
  const s = JSON.stringify({ v: 2, rules });
  if (s.length > MAX_STORE) return ['自訂規則加起來太大，請先移除用不到的'];
  try { localStorage.setItem(STORAGE_KEY, s); return []; }
  catch { return ['瀏覽器的儲存空間不足或被停用，規則沒有存進去。請移除用不到的自訂規則，或離開無痕視窗再試']; }
}

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 規則內容的指紋。id、名稱、驗證說明會被系統改寫，不算在內；欄位順序固定 */
export function fingerprint(a: ActionDef): Promise<string> {
  const sort = (x: unknown): unknown => (Array.isArray(x) ? x.map(sort) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => [k, sort(v)])) : x);
  const { id: _i, name: _n, science, phases, ...rest } = a;
  return sha256Hex(JSON.stringify(sort({ ...rest, phases: a.mode === 'trial' ? [] : phases, science: science ? { ...science, validation: null } : null })));
}

/** 第一步：只檢查，不存 */
export async function prepareImport(raw: string, fileName: string): Promise<{ ok: true; preview: ImportPreview } | { ok: false; errs: string[] }> {
  const p = parseJson(raw, { maxBytes: RULE_LIMITS.maxBytes, maxDepth: RULE_LIMITS.maxDepth });
  if (!p.ok) return p;
  const r = parseRule(p.value);
  if (!r.ok) return r;
  const def = brand(r.def), base = builtinActions().get(baseId(def.id));
  const bad = base ? safetyProblems(base, def) : [];
  if (bad.length) return { ok: false, errs: [...bad, '安全門檻不能用匯入的方式放寬。需要調整時，請到設定的「動作」分頁改，畫面會提醒並留下紀錄。'] };
  const { rules } = loadCustom(), old = rules.find((x) => x.def.id === def.id);
  if (!old && rules.length >= MAX_CUSTOM) return { ok: false, errs: [`自訂規則最多 ${MAX_CUSTOM} 個，請先移除用不到的`] };
  const source: RuleSource = { file: orDefault(text(80), fileName.slice(0, 80), '不明'), importedAt: Date.now(), sha256: await fingerprint(r.def), basedOn: base?.id ?? '' };
  const safety = def.checks.filter((c) => c.severity === 'safety').map((c) => c.label);
  const warnings = [...(safety.length ? [] : ['這個規則沒有任何優先項目，系統不會先提醒最重要的動作要點。']), ...(r.def.science && r.def.science.validation.level !== 'none' ? ['檔案自己寫的驗證程度不採用，一律標成「沒有驗證」。'] : [])];
  return { ok: true, preview: { rule: { def: normalizeAction(def), source, ...(old ? { prev: { def: old.def, source: old.source } } : {}) }, warnings, replaces: old?.source ?? null, safety } };
}

/** 第二步：老師確認後才存。回傳錯誤（空陣列 = 成功） */
export function commitImport(p: ImportPreview): string[] {
  const { rules } = loadCustom(), i = rules.findIndex((x) => x.def.id === p.rule.def.id);
  if (i >= 0) rules[i] = p.rule; else rules.push(p.rule);
  return store(rules);
}

export function removeCustom(id: string): string[] { return store(loadCustom().rules.filter((x) => x.def.id !== id)); }
export function removeAllCustom(): void { try { localStorage.removeItem(STORAGE_KEY); } catch { /* 本來就不能存 */ } }
/** 還原成上一次匯入的版本（只留一版） */
export function restorePrevious(id: string): string[] {
  const { rules } = loadCustom(), r = rules.find((x) => x.def.id === id);
  if (!r?.prev) return ['沒有上一版'];
  const cur = { def: r.def, source: r.source };
  r.def = r.prev.def; r.source = r.prev.source; r.prev = cur;
  return store(rules);
}
export function customInfo(id: string): CustomRule | null { return id.startsWith(PREFIX) ? loadCustom().rules.find((x) => x.def.id === id) ?? null : null; }
/** 存著的內容和匯入當時一不一樣（比對指紋） */
export async function customIntact(r: CustomRule): Promise<boolean> {
  if (!r.source.sha256) return false;
  return (await fingerprint(r.def)) === r.source.sha256;
}

export function listActions(): ActionDef[] {
  const map = new Map(builtinActions());
  for (const { def } of loadCustom().rules) map.set(def.id, def);
  // 依分類排序（體能 → 籃球 → 排球 → 桌球 → 羽球），同分類內依下列順序，其餘照名稱
  const order = ['squat', 'pushup', 'plank', 'lunge', 'vertical_jump', 'bb_layup', 'bb_dribble', 'basketball_shot', 'basketball_defense', 'vb_approach_front', 'vb_approach_side', 'vb_spike_jump', 'vb_set_height', 'volleyball_bump', 'volleyball_set', 'tt_ready', 'tt_forehand', 'bd_overhead', 'bd_ready', 'bd_clear', 'track_crouch_start', 'relay_upsweep', 'relay_downsweep'];
  const cat = (a: ActionDef) => CATEGORIES.indexOf(a.category ?? '體能');
  const idx = (a: ActionDef) => { const i = order.indexOf(a.id); return i < 0 ? 999 : i; };
  return [...map.values()].sort((x, y) => cat(x) - cat(y) || idx(x) - idx(y) || x.name.localeCompare(y.name, 'zh-Hant'));
}
