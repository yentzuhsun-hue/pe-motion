// 「怎麼做」的細部講解：和步驟一對一、每一步都有原因、出處對得上、字數學生讀得完、不說沒有根據的話。
// 這裡只檢查「有沒有寫齊、有沒有標對」，不代表講解的內容經過專家審查，也不代表有科學效度。
import { describe, expect, it } from 'vitest';
import { detailPrinciples, detailRefs, HOW_TO_DETAIL, PRINCIPLES, REFS, whyBasis, type RefId } from './howToDetail';
import { HOW_TO_STEPS, mistakesHtml, sourcesHtml, stepsHtml } from './howTo';
import { normalizeAction, type ActionDef } from '../rules/schema';

const ALL = Object.values(import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>).map(normalizeAction);
const ENTRIES = Object.entries(HOW_TO_DETAIL);
/** 一個動作裡學生會讀到的每一句 */
const lines = (id: string): string[] => {
  const d = HOW_TO_DETAIL[id];
  return [...d.steps.flatMap((s) => [s.more, s.why?.text ?? '']), ...d.mistakes.flat()].filter(Boolean);
};
const refLines = Object.values(REFS).flatMap((r) => [r.title, r.note]);

describe('怎麼做：細部講解', () => {
  it('27 個內建動作都有，而且和步驟一對一', () => {
    expect(Object.keys(HOW_TO_DETAIL).sort()).toEqual(ALL.map((a) => a.id).sort());
    for (const [id, d] of ENTRIES) expect(d.steps.length, id).toBe(HOW_TO_STEPS[id].length);
  });

  it('每一步都有再細一點的做法和原因；每個動作有 3 個常犯的錯，都有怎麼改', () => {
    for (const [id, d] of ENTRIES) {
      d.steps.forEach((s, i) => { expect(s.more, `${id} 第 ${i + 1} 步`).toBeTruthy(); expect(s.why?.text, `${id} 第 ${i + 1} 步的原因`).toBeTruthy(); });
      expect(d.mistakes.length, id).toBe(3);
      for (const [see, fix] of d.mistakes) { expect(see, id).toBeTruthy(); expect(fix, `${id}：${see}`).toBeTruthy(); }
    }
  });

  it('一句不要太長（學生站著看手機）：做法 ≤ 60 字、原因 ≤ 50 字、錯誤 ≤ 20 字、改法 ≤ 40 字', () => {
    const long: string[] = [];
    const chk = (id: string, t: string, max: number) => { if (t.length > max) long.push(`${id}（${t.length}/${max}）：${t}`); };
    for (const [id, d] of ENTRIES) {
      for (const s of d.steps) { chk(id, s.more, 60); chk(id, s.why!.text, 50); }
      for (const [see, fix] of d.mistakes) { chk(id, see, 20); chk(id, fix, 40); }
    }
    expect(long).toEqual([]);
  });

  it('根據標得老實：標「研究」的一定列得出研究，標「教材」的列得出教材；文字說「研究」就要有研究', () => {
    for (const [id, d] of ENTRIES) for (const s of d.steps) {
      const y = s.why!, kinds = (y.refs ?? []).map((r) => REFS[r].kind), b = whyBasis(y);
      if (b === '研究') expect(kinds, id).toContain('study');
      if (b === '教材') { expect(kinds, id).toContain('manual'); expect(kinds, id).not.toContain('study'); }
      if (b === '力學原理') expect(y.p && PRINCIPLES[y.p].ref, id).toBeTruthy();
      if (/研究/.test(y.text)) expect(b, `${id}：${y.text}`).toBe('研究');
      if (/研究/.test(s.more)) expect((s.refs ?? []).some((r) => REFS[r].kind === 'study'), `${id}：${s.more}`).toBe(true);
      // 不套力學名詞的（p = null）一定要有出處，不然就是沒有根據
      if (!y.p) expect(kinds.length, `${id}：${y.text}`).toBeGreaterThan(0);
    }
  });

  it('出處：都是 https、不重複、每一份都有用到；研究都寫了找誰做', () => {
    const urls = Object.values(REFS).map((r) => r.url);
    for (const u of urls) { const x = new URL(u); expect(x.protocol).toBe('https:'); expect(x.username).toBe(''); }
    expect(new Set(urls).size).toBe(urls.length);
    const used = new Set(ENTRIES.flatMap(([, d]) => detailRefs(d)));
    expect((Object.keys(REFS) as RefId[]).filter((r) => !used.has(r))).toEqual([]);
    for (const r of Object.values(REFS)) {
      expect(r.note, r.title).toBeTruthy();
      if (r.kind === 'study') expect(r.note, r.title).toMatch(/\d+ (位|篇)|沒有寫幾位|文獻/);
    }
  });

  it('同一個動作裡，每份資料只列一次；力學名詞不含「實際需要」', () => {
    for (const [id, d] of ENTRIES) {
      const refs = detailRefs(d), ps = detailPrinciples(d);
      expect(new Set(refs).size, id).toBe(refs.length);
      expect(refs, id).toContain('curriculum');
      expect(new Set(ps).size, id).toBe(ps.length);
      expect(ps, id).not.toContain('game');
    }
  });

  it('學生看得到的字不出現禁用的詞，不談體重體型，也不保證不會受傷', () => {
    const banned = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚', '體重', '體型', '胖', '瘦', '不會受傷', '避免受傷', '預防受傷', '保護膝蓋', '傷膝', '最標準', '正確率', '一定會'];
    const all = [...ENTRIES.flatMap(([id]) => lines(id)), ...refLines, ...Object.values(PRINCIPLES).flatMap((p) => [p.name, p.text])];
    for (const t of all) for (const w of banned) expect(t, `「${w}」`).not.toContain(w);
  });

  it('左右講到哪一手哪一腳的動作，都有提醒慣用左手的同學', () => {
    for (const [id, d] of ENTRIES) {
      const sided = /[左右][手腳肩膝]|[左右]邊的(髖|腰)/.test(lines(id).filter((t) => !/往右就右腳/.test(t)).join(''));
      if (sided && id !== 'bd_ready') expect(d.rightHanded, id).toBe(true); // bd_ready 那句自己寫了「右手拿拍的人」
    }
  });
});

describe('怎麼做：排版', () => {
  const squat = ALL.find((a) => a.id === 'squat')!;

  it('一步一個 li；原因旁邊標出根據，編號對得到參考資料', () => {
    // 單元測試沒有瀏覽器，直接數標籤；真的排出來的樣子在 e2e/figures.spec.ts 看
    const count = (t: string, re: RegExp) => [...t.matchAll(re)].length;
    for (const a of ALL) {
      const steps = String(stepsHtml(a)), src = String(sourcesHtml(a, true));
      const list = steps.slice(steps.indexOf('howto-steps'), steps.indexOf('</ol>'));
      expect(count(list, /<li>/g), a.id).toBe(HOW_TO_STEPS[a.id].length);
      const n = count(src, /<li>/g);
      expect(n, a.id).toBe(detailRefs(HOW_TO_DETAIL[a.id]).length);
      const nums = [...steps.matchAll(/<span class="ref-n">([^<]*)<\/span>/g)].flatMap((m) => [...m[1].matchAll(/\[(\d+)\]/g)].map((x) => Number(x[1])));
      expect(nums.length, a.id).toBeGreaterThan(0);
      for (const k of nums) { expect(k, a.id).toBeGreaterThanOrEqual(1); expect(k, a.id).toBeLessThanOrEqual(n); }
      expect(src, a.id).not.toMatch(/<details[^>]* open/); // 平常收起來
    }
  });

  it('連結另開分頁、不帶來源；課堂鎖定時只列名稱，不能點出去', () => {
    const on = String(sourcesHtml(squat, true)), off = String(sourcesHtml(squat, false));
    expect(on).toContain('target="_blank" rel="noreferrer noopener"');
    expect(off).not.toContain('<a ');
    expect(off).toContain('OpenStax');
  });

  it('匯入的自訂動作：只有一句說明，沒有細部講解和參考資料', () => {
    const custom = { ...squat, id: 'my_custom', summary: '自己定義的動作 <b>' };
    expect(String(stepsHtml(custom))).toContain('自己定義的動作 &lt;b&gt;');
    expect(String(stepsHtml(custom))).not.toContain('howto-brief');
    expect(mistakesHtml(custom)).toBe('');
    expect(sourcesHtml(custom, true)).toBe('');
  });
});
