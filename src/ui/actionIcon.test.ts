import { describe, expect, it } from 'vitest';
import { actionIcon, ICON_FRAME } from './actionIcon';
import { HOW_TO_POSES } from './howToPoses';

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, { id: string }>;
const ids = Object.values(ALL).map((a) => a.id);

describe('動作清單的小圖示', () => {
  it('每個內建動作都有：正方形、不擋報讀、沒有算不出來的座標、不畫度數和地面', () => {
    for (const id of ids) {
      const s = actionIcon(id)?.toString();
      expect(s, id).toMatch(/^<svg viewBox="[-\d.]+ [-\d.]+ ([\d.]+) \1" class="pose-icon" aria-hidden="true"/);
      expect(s, id).not.toMatch(/NaN|undefined|Infinity/);
      expect(s, id).not.toMatch(/pf-arc|pf-tag|pf-ground|pf-shadow|pf-guide|pf-hi/);
    }
  });

  it('指定的那張存在；沒有姿勢資料的動作（老師自訂）用原本的分類圖示', () => {
    for (const [id, i] of Object.entries(ICON_FRAME)) expect(HOW_TO_POSES[id]?.[i], `${id} 第 ${i} 張`).toBeDefined();
    expect(actionIcon('custom_no_such_action')).toBeNull();
  });
});
