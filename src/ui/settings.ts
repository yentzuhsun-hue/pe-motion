// 負責：老師設定的型別、預設值、localStorage 存取。
// 不負責：設定頁的畫面（見 settingsDialog.ts）。

import { CONFIG, type ToleranceLevel } from '../config';
import type { Range } from '../rules/engine';
import { arr, bool, ident, IDENT, isReserved, match, nullable, num, obj, one, orDefault, parseJson, run, text, tuple, type Check } from '../security/guard';
import { parseRoster, ROSTER_MAX_SIZE, rosterText, type ClassRoster } from './roster';
import type { ThemeName } from './theme/theme';
import type { EnginePref } from '../pose/device';

/** student = 學生練習；teacher = 教師分析；compare = 動作比較 */
export type Mode = 'student' | 'teacher' | 'compare';

export interface Settings {
  mode: Mode;
  actionId: string;
  sets: number;
  reps: number;
  tolerance: ToleranceLevel;
  voice: boolean;
  /** 語音速度 */
  voiceRate: 'slow' | 'normal' | 'fast';
  mirror: boolean;
  cameraId: string;
  /** 沒有指定哪一台鏡頭時用前鏡頭（user）或後鏡頭（environment）；即時畫面的「前後鏡頭」按鈕切換 */
  facing: 'user' | 'environment';
  model: 'auto' | 'lite' | 'full';
  /** 推論方式：auto = 顯示卡，這台裝置最近顯示卡出過問題就改輕量；gpu = 一律顯示卡；light = 輕量（CPU 推論、每秒最多 15 次） */
  engine: EnginePref;
  /** 最近用過的動作（新的在前，最多 6 個） */
  recent: string[];
  /** 老師收藏的常用動作（最多 12 個） */
  favorites: string[];
  formTiming: 'live' | 'setEnd';
  /** 介面主題 */
  theme: ThemeName;
  /** 慣用手：球類的持拍手、投籃手 */
  hand: 'right' | 'left';
  skeletonOnly: boolean;
  /** 練習中畫面跟著人放大（只改顯示，分析用整個畫面） */
  autoFrame: boolean;
  smoothing: { minCutoff: number; beta: number; dCutoff: number };
  minVisibility: number;
  /** actionId → checkId → 微調後的 range */
  overrides: Record<string, Record<string, Range>>;
  /** actionId → 老師關掉的檢查 id */
  disabledChecks: Record<string, string[]>;
  /** 檢查的預設可信度門檻：低於此值的那一幀，該項檢查安靜跳過 */
  minConfidence: number;
  /** 全班平均身高（公分），只用於老師報告把「身高」換算成公分，並標為推估 */
  classHeightCm: number;
  /** 喇叭延遲自我檢查量到的額外延遲（毫秒），起跑反應時間會扣掉；null = 還沒檢查 */
  audioExtraMs: number | null;
  /** 班級名單：只有班級名稱與人數，不存姓名 */
  classes: ClassRoster[];
  /** 目前選的班級；'' = 匿名（不分班），直接輸入代號 */
  currentClass: string;
  /** 班級名單最近一次使用的時間：太久沒用會自動刪除 */
  classesUsedAt: number;
  /** 延遲重播與重看上一次：畫面只暫存在記憶體幾秒，不寫入、不上傳 */
  replay: boolean;
  /** 錄下整組：做完可以存成影片。預設關，要用的人自己打開 */
  recordSet: boolean;
  /** 延遲畫面落後幾秒（2–30） */
  replayDelaySec: number;
  /** 配色版本：2 起預設改為淺色；舊版存的「深色球場」只在第一次載入時轉成淺色一次 */
  themeVersion?: number;
  ruleDefaultsVersion?: number;
}

const KEY = 'pe-motion.settings';
const THEME_VERSION = 2;
/** 判定規則的預設值換過幾次；裝置上存的是舊預設、老師沒改過時，跟著換成新的 */
const RULE_DEFAULTS_VERSION = 2;
const OLD_MIN_CONFIDENCE = 0.65;

export const DEFAULT_SETTINGS: Settings = {
  mode: 'student',
  actionId: 'squat',
  sets: 3,
  reps: 10,
  tolerance: 'normal',
  voice: true,
  voiceRate: 'normal',
  mirror: true,
  cameraId: '',
  facing: 'user',
  model: 'auto',
  engine: 'auto',
  recent: [],
  favorites: [],
  formTiming: 'live',
  hand: 'right',
  theme: 'light',
  skeletonOnly: false,
  autoFrame: true,
  smoothing: { ...CONFIG.smoothing },
  minVisibility: CONFIG.pose.minVisibility,
  overrides: {},
  disabledChecks: {},
  minConfidence: CONFIG.rules.defaultMinConfidence,
  classHeightCm: 160,
  audioExtraMs: null,
  classes: [],
  currentClass: '',
  classesUsedAt: 0,
  replay: true,
  recordSet: false,
  replayDelaySec: 6,
  themeVersion: THEME_VERSION,
  ruleDefaultsVersion: RULE_DEFAULTS_VERSION,
};

/** 班級名單多久沒用就自動刪除（大約一學期） */
export const CLASS_KEEP_DAYS = 200;

const R = (x: unknown): Range | null => { const r = run(tuple<[number | null, number | null]>([nullable(num(-1e5, 1e5)), nullable(num(-1e5, 1e5))]), x); return r.ok ? r.value : null; };
const entries = (x: unknown, max: number): [string, unknown][] => (x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x).filter(([k]) => IDENT.test(k) && !isReserved(k)).slice(0, max) : []);

/**
 * localStorage 的內容不能信任：同一個網域的其他網頁、舊版程式、瀏覽器外掛都可能寫過。
 * 一欄一欄檢查型別與範圍，不合格的那一欄用預設值，不認得的欄位丟掉。
 */
export function sanitizeSettings(raw: unknown): Settings {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>, D = DEFAULT_SETTINGS;
  const g = <T>(k: keyof Settings, f: Check<T>): T => (Object.hasOwn(o, k) ? orDefault(f, o[k], D[k] as T) : D[k] as T);
  const sm = (o.smoothing && typeof o.smoothing === 'object' ? o.smoothing : {}) as Record<string, unknown>;
  const overrides: Settings['overrides'] = {}, disabledChecks: Settings['disabledChecks'] = {};
  for (const [a, cs] of entries(o.overrides, 100)) {
    const rs = entries(cs, 40).flatMap(([c, r]) => { const v = R(r); return v ? [[c, v] as const] : []; });
    if (rs.length) overrides[a] = Object.fromEntries(rs);
  }
  for (const [a, ids] of entries(o.disabledChecks, 100)) { const v = orDefault(arr(ident, 40), ids, []); if (v.length) disabledChecks[a] = v; }
  const classes = cleanClasses(o.classes), cur = g('currentClass', text(12));
  return {
    mode: g('mode', one('student', 'teacher', 'compare')), actionId: g('actionId', ident), sets: g('sets', num(1, 20, true)), reps: g('reps', num(1, 300, true)),
    tolerance: g('tolerance', one('beginner', 'normal', 'advanced')), voice: g('voice', bool), voiceRate: g('voiceRate', one('slow', 'normal', 'fast')), mirror: g('mirror', bool), cameraId: g('cameraId', match(/^[A-Za-z0-9+/=_.:{}-]{0,256}$/, '')), facing: g('facing', one('user', 'environment')),
    model: g('model', one('auto', 'lite', 'full')), engine: g('engine', one('auto', 'gpu', 'light')),
    recent: [...new Set(orDefault(arr(ident, 20), o.recent, []))].slice(0, 6), favorites: [...new Set(orDefault(arr(ident, 40), o.favorites, []))].slice(0, 12), formTiming: g('formTiming', one('live', 'setEnd')), theme: g('theme', one('light', 'court', 'contrast', 'outdoor')),
    hand: g('hand', one('right', 'left')), skeletonOnly: g('skeletonOnly', bool), autoFrame: g('autoFrame', bool),
    smoothing: { minCutoff: orDefault(num(0.01, 50), sm.minCutoff, D.smoothing.minCutoff), beta: orDefault(num(0, 10), sm.beta, D.smoothing.beta), dCutoff: orDefault(num(0.01, 50), sm.dCutoff, D.smoothing.dCutoff) },
    minVisibility: g('minVisibility', num(0.1, 0.95)), overrides, disabledChecks, minConfidence: g('minConfidence', num(0.3, 0.95)),
    classHeightCm: g('classHeightCm', num(100, 200)), audioExtraMs: g('audioExtraMs', nullable(num(0, 2000))),
    classes, currentClass: classes.some((c) => c.name === cur) ? cur : '', classesUsedAt: g('classesUsedAt', num(0, 4e12)),
    replay: g('replay', bool), recordSet: g('recordSet', bool), replayDelaySec: g('replayDelaySec', num(2, 30, true)), themeVersion: THEME_VERSION, ruleDefaultsVersion: RULE_DEFAULTS_VERSION,
  };
}

/** 名單走和設定頁輸入同一套規則（長度、人數、班數、重複） */
function cleanClasses(x: unknown): ClassRoster[] {
  const list = orDefault(arr((v, p, c) => { const o = obj({ name: text(12, 1), size: num(1, ROSTER_MAX_SIZE, true) })(v, p, c); return o; }, 60), x, []);
  return parseRoster(rosterText(list)).filter((c) => list.some((y) => y.name === c.name && y.size === c.size));
}

export function loadSettings(now = Date.now()): Settings {
  let raw: unknown = {};
  try {
    const p = parseJson(localStorage.getItem(KEY) ?? '{}', { maxBytes: 400_000, maxDepth: 8 });
    if (p.ok) raw = p.value;
  } catch { /* 不能用 localStorage：用預設值 */ }
  // 舊版預設是深色球場；升級後轉成新的淺色預設一次，之後老師改回深色就尊重他的選擇
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (!(Number(o.themeVersion) >= THEME_VERSION) && o.theme === 'court') o.theme = 'light';
  // 0.65 → 0.55（2026-12-22，見 config.ts）：沒改過的裝置跟著換；老師自己調成別的數字就不動
  if (!(Number(o.ruleDefaultsVersion) >= RULE_DEFAULTS_VERSION) && o.minConfidence === OLD_MIN_CONFIDENCE) o.minConfidence = CONFIG.rules.defaultMinConfidence;
  const s = sanitizeSettings(raw);
  if (s.classes.length && !s.classesUsedAt) s.classesUsedAt = now;
  if (s.classes.length && now - s.classesUsedAt > CLASS_KEEP_DAYS * 86400_000) { s.classes = []; s.currentClass = ''; s.classesUsedAt = 0; saveSettings(s); } // 過期就真的刪掉，不只是不顯示
  return s;
}

/** 存不進去（空間不足、無痕視窗）不能讓上課中斷：回傳 false，呼叫的人決定要不要說 */
export function saveSettings(s: Settings): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}
export function forgetSettings(): void { try { localStorage.removeItem(KEY); } catch { /* 本來就不能存 */ } }
