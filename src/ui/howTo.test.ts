// 「怎麼做」：每個內建動作都有步驟；注意事項照檢查項目、優先的在前；學生看得到的字不出現禁用的詞。
// 這裡只測內容齊不齊、怎麼排，不代表步驟就是專家認證的標準動作。
import { describe, expect, it } from 'vitest';
import { HOW_TO_STEPS, howToPoints, howToSteps } from './howTo';
import { MEASURE_TEXT } from './units';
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

  it('每一項寫清楚：做的時候隨時看，還是一下做完才判斷；量什麼、哪一種角度；目標（老師改過的標出來）', () => {
    const squat = ALL.find((a) => a.id === 'squat')!;
    const p = howToPoints(squat, [], (c) => (c.id === 'depth' ? { text: '≤ 110°', teacher: true } : null));
    const by = (t: string) => p.find((x) => x.text.startsWith(t))!;
    expect(by('再蹲低一點').when).toBe('rep'); // 下蹲深度：一下做完看最低點
    expect(by('再蹲低一點').measure).toBe('膝角');
    expect(by('再蹲低一點').kind).toBe('joint');
    expect(by('再蹲低一點').target).toEqual({ text: '≤ 110°', teacher: true });
    expect(by('胸口抬起來').when).toBe('live');
    expect(by('胸口抬起來').kind).toBe('incline');
    expect(by('胸口抬起來').target).toBeUndefined();
    const twist = ALL.find((a) => a.id === 'twist_hips')!;
    expect(howToPoints(twist).some((x) => x.kind === 'twist')).toBe(true);
    // 每個內建動作的每一項都分得出是哪一種判斷
    for (const a of ALL) for (const x of howToPoints(a)) expect(['live', 'rep'], a.id).toContain(x.when);
  });

  it('學生看得到的字（步驟、注意事項）不出現禁用的詞', () => {
    for (const a of ALL) {
      const words = [...howToSteps(a), ...howToPoints(a).map((x) => x.text), ...Object.values(MEASURE_TEXT), '做的時候隨時看', '一下做完才判斷'].join('\n');
      for (const w of BANNED) expect(words, `${a.id} 出現「${w}」`).not.toContain(w);
    }
  });
});
