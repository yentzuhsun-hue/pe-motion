// 負責：老師設定的型別、預設值、localStorage 存取。
// 不負責：設定頁的畫面（見 settingsDialog.ts）。

import { CONFIG, type ToleranceLevel } from '../config';
import type { Range } from '../rules/engine';
import type { ClassRoster } from './roster';
import type { ThemeName } from './theme/theme';

/** student = 學生練習；teacher = 教師分析；compare = 動作比較 */
export type Mode = 'student' | 'teacher' | 'compare';

export interface Settings {
  mode: Mode;
  actionId: string;
  sets: number;
  reps: number;
  tolerance: ToleranceLevel;
  voice: boolean;
  mirror: boolean;
  cameraId: string;
  model: 'auto' | 'lite' | 'full';
  formTiming: 'live' | 'setEnd';
  /** 介面主題 */
  theme: ThemeName;
  /** 慣用手：球類的持拍手、投籃手 */
  hand: 'right' | 'left';
  skeletonOnly: boolean;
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
  /** 目前選的班級；'' = 不分班，直接輸入座號或暱稱 */
  currentClass: string;
  /** 延遲重播與重看上一次：畫面只暫存在記憶體幾秒，不寫入、不上傳 */
  replay: boolean;
  /** 延遲畫面落後幾秒（2–30） */
  replayDelaySec: number;
  /** 配色版本：2 起預設改為淺色；舊版存的「深色球場」只在第一次載入時轉成淺色一次 */
  themeVersion?: number;
}

const KEY = 'pe-motion.settings';
const THEME_VERSION = 2;

export const DEFAULT_SETTINGS: Settings = {
  mode: 'student',
  actionId: 'squat',
  sets: 3,
  reps: 10,
  tolerance: 'normal',
  voice: true,
  mirror: true,
  cameraId: '',
  model: 'auto',
  formTiming: 'live',
  hand: 'right',
  theme: 'light',
  skeletonOnly: false,
  smoothing: { ...CONFIG.smoothing },
  minVisibility: CONFIG.pose.minVisibility,
  overrides: {},
  disabledChecks: {},
  minConfidence: CONFIG.rules.defaultMinConfidence,
  classHeightCm: 160,
  audioExtraMs: null,
  classes: [],
  currentClass: '',
  replay: true,
  replayDelaySec: 6,
  themeVersion: THEME_VERSION,
};

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    // 舊版預設是深色球場；升級後轉成新的淺色預設一次，之後老師改回深色就尊重他的選擇
    if ((raw.themeVersion ?? 1) < THEME_VERSION) {
      if (raw.theme === 'court') raw.theme = 'light';
      raw.themeVersion = THEME_VERSION;
    }
    return { ...DEFAULT_SETTINGS, ...raw, smoothing: { ...DEFAULT_SETTINGS.smoothing, ...raw.smoothing } };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export function saveSettings(s: Settings): void { localStorage.setItem(KEY, JSON.stringify(s)); }
