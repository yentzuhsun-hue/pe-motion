// 負責：不可信資料（匯入的檔案、localStorage、sessionStorage）的結構驗證。白名單寫法：沒列出的欄位一律不收。
//   每個檢查器回傳「重新組出來的」乾淨物件，不沿用原物件，所以多餘欄位、__proto__、getter 都進不來。
// 不負責：語意（規則能不能用，見 rules/schema.ts 的 validateAction）。

export interface Ctx { errs: string[]; nodes: number; maxNodes: number }
export type Check<T> = (x: unknown, path: string, c: Ctx) => T;
class Bad extends Error {}
/** 記下錯誤並中止這一支 */
function bad(c: Ctx, path: string, msg: string): never { if (c.errs.length < 12) c.errs.push(`${path || '檔案'}：${msg}`); throw new Bad(msg); }

/** 這些名字當鍵會碰到物件原型，任何地方都不收 */
const RESERVED = new Set(['__proto__', 'constructor', 'prototype', ...Object.getOwnPropertyNames(Object.prototype)]);
export const isReserved = (k: string): boolean => RESERVED.has(k);

const tick = (c: Ctx, path: string) => { if (++c.nodes > c.maxNodes) bad(c, path, '內容太多'); };

export const num = (lo: number, hi: number, int = false): Check<number> => (x, p, c) => {
  tick(c, p);
  if (typeof x !== 'number' || !Number.isFinite(x)) bad(c, p, '要是數字');
  if (x < lo || x > hi) bad(c, p, `要在 ${lo} 到 ${hi} 之間`);
  if (int && !Number.isInteger(x)) bad(c, p, '要是整數');
  return x;
};
export const bool: Check<boolean> = (x, p, c) => { tick(c, p); return typeof x === 'boolean' ? x : bad(c, p, '要是 true 或 false'); };
/** 顯示用文字：限制長度，不准控制字元與會讓文字方向反轉的字元（可以用來偽裝內容） */
export const text = (max: number, min = 0): Check<string> => (x, p, c) => {
  tick(c, p);
  if (typeof x !== 'string') bad(c, p, '要是文字');
  if (x.length > max) bad(c, p, `太長（最多 ${max} 字）`);
  if (x.length < min) bad(c, p, '不能是空的');
  if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(x)) bad(c, p, '含有不允許的控制字元');
  return x;
};
export const match = (re: RegExp, what: string): Check<string> => (x, p, c) => {
  tick(c, p);
  if (typeof x !== 'string' || !re.test(x) || isReserved(x)) bad(c, p, what);
  return x;
};
/** 程式用的名字：metric、feature、事件、檢查 id */
export const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;
export const ident = match(IDENT, '名稱只能用英文、數字、底線，48 字以內');
export const one = <T extends string | number>(...vs: readonly T[]): Check<T> => (x, p, c) => { tick(c, p); return (vs as readonly unknown[]).includes(x) ? x as T : bad(c, p, `只能是 ${vs.join('、')}`); };
export const nullable = <T>(f: Check<T>): Check<T | null> => (x, p, c) => (x === null ? null : f(x, p, c));
export const arr = <T>(f: Check<T>, max: number, min = 0): Check<T[]> => (x, p, c) => {
  tick(c, p);
  if (!Array.isArray(x)) bad(c, p, '要是陣列');
  if (x.length > max || x.length < min) bad(c, p, `項目數量要在 ${min} 到 ${max} 之間`);
  const out: T[] = [];
  for (let i = 0; i < x.length; i++) out.push(f(x[i], `${p}[${i}]`, c));
  return out;
};
export const tuple = <T extends unknown[]>(fs: { [K in keyof T]: Check<T[K]> }, min = fs.length): Check<T> => (x, p, c) => {
  tick(c, p);
  if (!Array.isArray(x) || x.length < min || x.length > fs.length) bad(c, p, `要是 ${min === fs.length ? min : `${min}–${fs.length}`} 個值的陣列`);
  return (x as unknown[]).map((v, i) => fs[i](v, `${p}[${i}]`, c)) as T;
};
const plain = (x: unknown, p: string, c: Ctx): Record<string, unknown> => {
  tick(c, p);
  if (x === null || typeof x !== 'object' || Array.isArray(x)) bad(c, p, '要是物件');
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) bad(c, p, '不是單純的物件');
  return x as Record<string, unknown>;
};
type Shape = Record<string, Check<unknown>>;
type Out<S extends Shape, O extends Shape> = { [K in keyof S]: ReturnType<S[K]> } & { [K in keyof O]?: ReturnType<O[K]> };
/** 固定欄位的物件：必填、選填以外的欄位一律算錯 */
export const obj = <S extends Shape, O extends Shape = Record<never, never>>(must: S, may: O = {} as O): Check<Out<S, O>> => (x, p, c) => {
  const o = plain(x, p, c), out: Record<string, unknown> = {};
  for (const k of Object.keys(o)) if (!Object.hasOwn(must, k) && !Object.hasOwn(may, k)) bad(c, p ? `${p}.${k.slice(0, 40)}` : k.slice(0, 40), '不認得這個欄位');
  for (const k of Object.keys(must)) { if (!Object.hasOwn(o, k)) bad(c, p ? `${p}.${k}` : k, '缺少這個欄位'); out[k] = must[k](o[k], p ? `${p}.${k}` : k, c); }
  for (const k of Object.keys(may)) if (Object.hasOwn(o, k) && o[k] !== undefined) out[k] = may[k](o[k], p ? `${p}.${k}` : k, c);
  return out as Out<S, O>;
};
/** 名字自訂的物件（例：metrics） */
export const rec = <T>(key: RegExp, f: Check<T>, max: number): Check<Record<string, T>> => (x, p, c) => {
  const o = plain(x, p, c), ks = Object.keys(o), out: Record<string, T> = {};
  if (ks.length > max) bad(c, p, `最多 ${max} 項`);
  for (const k of ks) { if (!key.test(k) || isReserved(k)) bad(c, `${p}.${k.slice(0, 40)}`, '名稱不合格式'); out[k] = f(o[k], `${p}.${k}`, c); }
  return out;
};
/** 依某個欄位決定用哪一種形狀（例：metric 的 fn） */
export const variant = <T>(key: string, kinds: Record<string, Check<T>>): Check<T> => (x, p, c) => {
  const k = plain(x, p, c)[key];
  if (typeof k !== 'string' || !Object.hasOwn(kinds, k)) bad(c, `${p}.${key}`, `只能是 ${Object.keys(kinds).join('、')}`);
  return kinds[k](x, p, c);
};
export const either = <T>(a: Check<T>, b: Check<T>): Check<T> => (x, p, c) => {
  const n = c.errs.length;
  try { return a(x, p, c); } catch (e) { if (!(e instanceof Bad)) throw e; c.errs.length = n; return b(x, p, c); }
};

export function run<T>(f: Check<T>, x: unknown, maxNodes = 20_000): { ok: true; value: T } | { ok: false; errs: string[] } {
  const c: Ctx = { errs: [], nodes: 0, maxNodes };
  try { return { ok: true, value: f(x, '', c) }; }
  catch (e) { if (e instanceof Bad) return { ok: false, errs: c.errs }; throw e; }
}
/** 設定檔用：這一欄不合格就用預設值，其他欄照收 */
export const orDefault = <T>(f: Check<T>, x: unknown, d: T): T => { const r = run(f, x); return r.ok ? r.value : d; };

/**
 * 解析之前先擋：檔案大小、巢狀深度。JSON.parse 對很深的巢狀會吃掉大量堆疊，所以先數括號。
 */
export function parseJson(raw: string, o: { maxBytes: number; maxDepth: number }): { ok: true; value: unknown } | { ok: false; errs: string[] } {
  if (raw.length > o.maxBytes || new TextEncoder().encode(raw).length > o.maxBytes) return { ok: false, errs: [`檔案太大（上限 ${Math.round(o.maxBytes / 1024)} KB）`] };
  let depth = 0, str = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    if (str) { if (ch === 92) i++; else if (ch === 34) str = false; continue; }
    if (ch === 34) str = true;
    else if (ch === 123 || ch === 91) { if (++depth > o.maxDepth) return { ok: false, errs: [`巢狀太深（上限 ${o.maxDepth} 層）`] }; }
    else if (ch === 125 || ch === 93) depth--;
  }
  try { return { ok: true, value: JSON.parse(raw) as unknown }; } catch { return { ok: false, errs: ['不是有效的 JSON'] }; }
}
