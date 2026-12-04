import { expect, it } from 'vitest';
import { run } from '../security/guard';
import { actionShape } from './ruleSchema';
const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
it.each(Object.entries(ALL))('內建規則符合嚴格結構：%s', (_p, raw) => {
  const r = run(actionShape, raw);
  expect(r.ok ? [] : r.errs).toEqual([]);
  if (r.ok) expect(r.value).toEqual(raw); // 重新組出來的和原本一樣，沒有漏欄位
});
