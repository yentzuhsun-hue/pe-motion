// 第四階段 P0-4：回饋文字不能說超過系統量得到的東西。
// 這裡擋的是「文字」：每一項都標了資訊類型；學生看得到的 label、cue、praise 不能把外觀說成已確認的結果。
// 不能證明的：門檻對不對、判定準不準（那要真人資料，見 docs/VALIDATION-v0.4.md）。
import { describe, expect, it } from 'vitest';
import { INFO_LABEL, infoTypeOf, SEVERITY_LABEL, type ActionDef } from './schema';

const ALL = Object.values(import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>);
const studentText = (a: ActionDef) => a.checks.flatMap((c) => [c.label, c.cue, c.praise ?? '']);

describe('回饋文字與資訊類型', () => {
  it.each(ALL.map((a) => [a.id, a] as const))('%s：每一項都標了資訊類型，也列了系統不會判定的事', (_id, a) => {
    for (const c of a.checks) expect(Object.keys(INFO_LABEL), `${a.id}.${c.id}`).toContain(c.infoType);
    expect(a.cannot?.length).toBeGreaterThan(0);
    expect(a.cannot!.join('')).toMatch(/受傷風險/);
  });

  it('學生看得到的文字沒有被禁止的字（推估、信心、偵測失敗）', () => {
    for (const a of ALL) for (const t of studentText(a)) expect(t, a.id).not.toMatch(/推估|信心|偵測失敗/);
  });

  it('不把外觀說成已確認的結果：出力、緩衝、擊中、球速、偽裝成功、背打直、膝蓋對準腳尖', () => {
    // 這些字出現在「提示該怎麼做」（cue）可以；出現在 label、praise（說學生已經做到）就是說過頭
    const over = /出力|緩衝|打到球|擊中|球速|偽裝得|背打直了|對準腳尖了|用到腳|只用手推/;
    for (const a of ALL) for (const c of a.checks) for (const t of [c.label, c.praise ?? '']) expect(t, `${a.id}.${c.id}`).not.toMatch(over);
  });

  it('比例、左右差這類代理指標，一律標成「教學觀察提示」', () => {
    expect(ALL.find((a) => a.id === 'squat')!.checks.filter((c) => infoTypeOf(c) === 'observe').map((c) => c.id).sort()).toEqual(['asymmetry', 'knee_valgus']);
    expect(infoTypeOf(ALL.find((a) => a.id === 'bd_overhead')!.checks.find((c) => c.id === 'drop_tells')!)).toBe('observe');
  });

  it('「優先」不叫「安全」：系統不從外觀判斷受傷風險', () => {
    expect(SEVERITY_LABEL.safety).toBe('優先');
  });

  it('匯入的規則沒寫資訊類型：保守當成教學觀察提示', () => {
    expect(infoTypeOf({})).toBe('observe');
  });
});
