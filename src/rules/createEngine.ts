// 負責：依動作的 mode 建立對應的規則引擎（rep → RuleEngine、trial → TrialEngine），兩者輸出格式相同。
// 不負責：任何判斷邏輯。

import { RuleEngine, type EngineOptions } from './engine';
import type { ActionDef } from './schema';
import { TrialEngine, type AnyEngine } from './trial';

export function createEngine(action: ActionDef, opts: EngineOptions): AnyEngine {
  return action.mode === 'trial' ? new TrialEngine(action, opts) : new RuleEngine(action, opts);
}
