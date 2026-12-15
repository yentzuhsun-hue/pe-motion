// 「怎麼做」：每個內建動作都有步驟；注意事項照檢查項目、優先的在前；學生看得到的字不出現禁用的詞。
// 這裡只測內容齊不齊、怎麼排，不代表步驟就是專家認證的標準動作。
import { describe, expect, it } from 'vitest';
import { HOW_TO_STEPS, howToPoints, howToSteps } from './howTo';
import { normalizeAction, type ActionDef } from '../rules/schema';

const ALL = Object.values(import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>).map(normalizeAction);
const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];

describe('怎麼做', () => {
  it('每個內建動作都有 3–5 步，沒有多出來的（動作改名、刪掉時要一起改）', () => {
    expect(Object.keys(HOW_TO_STEPS).sort()).toEqual(ALL.map((a) => a.id).sort());
    for (const a of ALL) {
      const s = howToSteps(a);
      expect(s.length, a.id).toBeGreaterThanOrEqual(3);
      expect(s.length, a.id).toBeLessThanOrEqual(5);
      for (const line of s) expect(line.length, `${a.id}：${line}`).toBeLessThanOrEqual(60);
    }
  });

  it('匯入的自訂動作沒有步驟：用動作的一句說明', () => {
    const custom = { ...ALL[0], id: 'my_custom', summary: '自己定義的動作' };
    expect(howToSteps(custom)).toEqual(['自己定義的動作']);
  });

  it('注意事項：優先的在前，同一句只列一次，老師關掉的項目不列', () => {
    const squat = ALL.find((a) => a.id === 'squat')!;
    const p = howToPoints(squat);
    expect(p.map((x) => x.severity)).toEqual(['safety', 'form', 'form', 'polish']);
    expect(p[0].text).toBe('膝蓋往外推，朝腳尖方向');
    expect(howToPoints(squat, ['knee_valgus']).map((x) => x.text)).not.toContain('膝蓋往外推，朝腳尖方向');
    for (const a of ALL) {
      const t = howToPoints(a).map((x) => x.text);
      expect(new Set(t).size, a.id).toBe(t.length);
    }
  });

  it('學生看得到的字（步驟、注意事項）不出現禁用的詞', () => {
    for (const a of ALL) {
      const words = [...howToSteps(a), ...howToPoints(a).map((x) => x.text)].join('\n');
      for (const w of BANNED) expect(words, `${a.id} 出現「${w}」`).not.toContain(w);
    }
  });
});
