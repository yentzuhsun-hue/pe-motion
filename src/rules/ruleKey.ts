// 負責：規則指紋——同一個動作、同一版規則、同一組門檻與開關，指紋才相同。
// 姿態模型（lite / full）也算在內：兩個模型量到的角度可以差 20 度。輕量模式（CPU 推論）也算：同一幀和顯示卡的膝角最多差約 9 度（docs/GPU.md）。
// 不同指紋的結果（換了寬鬆度、做過校正、關掉某些檢查）不能直接比較進步幅度。
// 不負責：決定要不要比較（coach.ts、report.ts 依指紋與評到的項目決定）。
import type { EngineOptions } from './engine';
import type { ActionDef } from './schema';

/** FNV-1a 雜湊，回傳 6 碼英數字；只用來分辨「是不是同一組設定」，沒有安全用途 */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36).toUpperCase().padStart(6, '0').slice(-6);
}

export function ruleVersion(a: ActionDef): string { return a.ruleVersion ?? '自訂'; }

export function ruleKey(a: ActionDef, o: Pick<EngineOptions, 'tolerance' | 'overrides' | 'disabled' | 'minConfidence'>, model = 'lite'): string {
  const ov = Object.entries(o.overrides ?? {}).filter(([id, r]) => {
    const base = a.checks.find((c) => c.id === id)?.range;
    return !base || base[0] !== r[0] || base[1] !== r[1];
  }).sort(([x], [y]) => x.localeCompare(y));
  // 量法也算在內：門檻數字一樣、量的東西不同，結果一樣不能比。
  // 只給人看的文字（名稱、提示、稱讚、資訊類型）不算：改字不改量法時，結果仍然可以比
  const checks = a.checks.map(({ label: _l, cue: _c, praise: _p, infoType: _i, ...rest }) => rest);
  return hash(JSON.stringify([a.id, ruleVersion(a), checks, a.metrics, a.features ?? null, a.repRule ?? null, a.events ?? null, a.trigger ?? null, a.identify ?? null, a.classify ?? null, o.tolerance, ov, [...(o.disabled ?? [])].sort(), o.minConfidence ?? null, model]));
}
