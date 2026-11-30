// 負責：收集所有動作定義。src/actions/ 下的每份 JSON 會在建置時自動載入（不需要改任何 .ts），
// 老師在設定頁匯入的 JSON 存在 localStorage，執行期合併進來。舊版（v1）定義檔會先自動升級成 v2。
// 不負責：驗證規則以外的邏輯。

import { CATEGORIES, normalizeAction, upgradeAction, validateAction, type ActionDef } from './schema';

const STORAGE_KEY = 'pe-motion.customActions';

const bundled = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

function loadCustom(): ActionDef[] {
  try {
    const raw = (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown[]).map(upgradeAction);
    return (raw.filter((a) => validateAction(a).length === 0) as ActionDef[]).map(normalizeAction);
  } catch { return []; }
}

export function listActions(): ActionDef[] {
  const map = new Map<string, ActionDef>();
  for (const [path, raw] of Object.entries(bundled)) {
    const a = upgradeAction(raw);
    const errs = validateAction(a);
    if (errs.length) { console.error(`動作定義 ${path} 有誤：`, errs); continue; }
    map.set((a as ActionDef).id, normalizeAction(a as ActionDef));
  }
  for (const a of loadCustom()) map.set(a.id, a);
  // 依分類排序（體能 → 籃球 → 排球 → 桌球 → 羽球），同分類內依下列順序，其餘照名稱
  const order = ['squat', 'pushup', 'plank', 'lunge', 'bb_layup', 'bb_dribble', 'basketball_shot', 'basketball_defense', 'vb_approach_front', 'vb_approach_side', 'vb_spike_jump', 'vb_set_height', 'volleyball_bump', 'volleyball_set', 'tt_ready', 'tt_forehand', 'bd_overhead', 'bd_ready', 'bd_clear', 'track_crouch_start', 'relay_upsweep', 'relay_downsweep'];
  const cat = (a: ActionDef) => CATEGORIES.indexOf(a.category ?? '體能');
  const idx = (a: ActionDef) => { const i = order.indexOf(a.id); return i < 0 ? 999 : i; };
  return [...map.values()].sort((x, y) => cat(x) - cat(y) || idx(x) - idx(y) || x.name.localeCompare(y.name, 'zh-Hant'));
}

/** 匯入一份動作定義；回傳錯誤訊息（空陣列 = 成功） */
export function importAction(json: string): string[] {
  let obj: unknown;
  try { obj = upgradeAction(JSON.parse(json)); } catch { return ['不是有效的 JSON']; }
  const errs = validateAction(obj);
  if (errs.length) return errs;
  const list = loadCustom().filter((a) => a.id !== (obj as ActionDef).id);
  list.push(obj as ActionDef);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  return [];
}

export function removeCustomAction(id: string): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(loadCustom().filter((a) => a.id !== id)));
}

export function isCustomAction(id: string): boolean {
  return loadCustom().some((a) => a.id === id);
}
