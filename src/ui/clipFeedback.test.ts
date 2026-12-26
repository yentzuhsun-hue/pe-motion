// 重看時的建議：用動作定義裡的提示與稱讚，說出哪一項沒做到、差多少；做到的也說；拍攝位置有問題時說手機怎麼放。
// 這裡測的是文字怎麼組（合成的判定結果），不是動作判定準不準。
import { describe, expect, it } from 'vitest';
import { clipFeedback, fitLines } from './clipFeedback';
import type { Clip, ClipCheck } from './clips';
import { normalizeAction, type ActionDef } from '../rules/schema';
import type { PosePoint } from '../pose/landmarker';

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const act = (id: string) => normalizeAction(ALL[`../actions/${id}.json`]);
const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];

function body(feetY: number): PosePoint[] {
  const p: PosePoint[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
  p[0] = { x: 0.5, y: 0.1, z: 0, visibility: 0.9 };
  for (const i of [27, 28, 29, 30, 31, 32]) p[i] = { x: 0.5, y: feetY, z: 0, visibility: 0.9 };
  return p;
}
const frames = (feetY = 0.9) => Array.from({ length: 20 }, (_, i) => ({ t: i * 33, img: null, pose: body(feetY), highlight: [], tone: 'good' as const }));
const clip = (o: Partial<Clip> & { checks: ClipCheck[] }): Pick<Clip, 'verdict' | 'checks' | 'reason' | 'frames' | 'keyT' | 'skipped'> => ({ verdict: 'improve', frames: frames(), keyT: 300, ...o });

describe('攻擊步伐（正面）重看一次', () => {
  const a = act('vb_approach_front');
  it('順序：做得好 → 最需要改善的一項（名稱、下一次怎麼做、量到多少和目標）；做到的只說稱讚和量到多少', () => {
    const lines = clipFeedback(a, clip({ checks: [
      { id: 'too_few_steps', status: 'pass', value: 3, range: [3, null] },
      { id: 'last_step_slow', status: 'fail', value: 1.123, range: [null, 0.9] },
    ] }));
    expect(lines).toEqual([
      { kind: 'pass', tone: 'good', title: '', text: '助跑步數對了，很好！', detail: '這一次 3 步' },
      { kind: 'focus', tone: 'form', title: '最後一步太慢', text: '最後一步要短而快，後腳快速併上', detail: '這一次 1.12，目標 ≤ 0.9' },
    ]);
  });
  it('兩腳寬度用儀表的單位（個身高）', () => {
    const [l] = clipFeedback(a, clip({ checks: [{ id: 'stance_width', status: 'fail', value: 0.051, range: [0.05, 0.38] }] }));
    expect(l.detail).toBe('這一次 0.05 個身高，目標 0.05 – 0.38 個身高');
  });
  it('起跳時腳跑出畫面：加一句手機怎麼放（在最需要改善的後面、其他沒做到的前面）', () => {
    const lines = clipFeedback(a, clip({ frames: frames(1.3), checks: [{ id: 'too_few_steps', status: 'pass', value: 3, range: [3, null] }] }));
    expect(lines.map((l) => l.kind)).toEqual(['pass', 'framing']);
    expect(lines[1].text).toContain('腳跑出畫面下面');
  });
  it('無法判定：說為什麼沒有結果，不列沒做到、也不列做到的項目', () => {
    const lines = clipFeedback(a, clip({ verdict: 'undetermined', reason: 'small', checks: [{ id: 'too_few_steps', status: 'pass', value: 3, range: [3, null] }] }));
    expect(lines).toEqual([{ kind: 'none', tone: 'info', title: '這一次沒有結果', text: '動作再做完整一點，系統才會給結果。' }]);
  });
  it('有確認是這個動作、但能評的項目太少（沒有原因）→ 說照拍攝方向站、整個人入鏡', () => {
    expect(clipFeedback(a, clip({ verdict: 'undetermined', checks: [] }))[0].text).toBe('能評的項目太少：正面站、整個人都在畫面裡，再做一次。');
  });
  it('做到的項目：沒有單位的比值不寫數字（學生看不懂），有單位的照寫', () => {
    const lines = clipFeedback(a, clip({ checks: [{ id: 'last_step_slow', status: 'pass', value: 0.8, range: [null, 0.9] }, { id: 'too_few_steps', status: 'pass', value: 3, range: [3, null] }] }));
    expect(lines.map((l) => l.detail)).toEqual([undefined, '這一次 3 步']);
  });
  it('量不到值（舊片段、沒有量到）就不寫數字', () => {
    const [l] = clipFeedback(a, clip({ checks: [{ id: 'last_step_slow', status: 'fail', range: [null, 0.9] }] }));
    expect(l.detail).toBeUndefined();
  });
  it('一次只專心改一項：優先（安全）的那項是「最需要改善」，其他沒做到的排在最後', () => {
    const sq = act('squat');
    const safety = sq.checks.find((c) => c.severity === 'safety'), form = sq.checks.find((c) => c.severity === 'form');
    if (!safety || !form) return;
    const lines = clipFeedback(sq, clip({ checks: [{ id: form.id, status: 'fail', range: [0, 1] }, { id: safety.id, status: 'fail', range: [0, 1] }] }));
    expect(lines.map((l) => l.title)).toEqual([safety.label, form.label]);
    expect(lines.map((l) => l.kind)).toEqual(['focus', 'fail']);
  });
  it('這個角度沒評到的項目要寫出來（細節類不寫）；無法判定時不寫', () => {
    const sq = act('squat'), ok: ClipCheck = { id: 'depth', status: 'pass', range: [null, 100] };
    const lines = clipFeedback(sq, clip({ verdict: 'achieved', skipped: ['knee_valgus', 'asymmetry'], checks: [ok] }));
    const l = lines.find((x) => x.kind === 'unseen')!;
    expect(l.title).toBe('這個角度沒評到');
    expect(l.text).toContain(sq.checks.find((c) => c.id === 'knee_valgus')!.label);
    expect(l.text).not.toContain(sq.checks.find((c) => c.id === 'asymmetry')!.label);
    expect(clipFeedback(sq, clip({ verdict: 'undetermined', skipped: ['knee_valgus'], checks: [ok] })).some((x) => x.kind === 'unseen')).toBe(false);
  });
  it('還沒看過站直、量不到蹲多深：說「先站直停一下」，不叫人換角度拍', () => {
    const sq = act('squat'), ok: ClipCheck = { id: 'trunk_lean', status: 'pass', range: [null, 50] };
    const un = (skipped: string[]) => clipFeedback(sq, clip({ verdict: 'achieved', skipped, checks: [ok] })).filter((x) => x.kind === 'unseen');
    const [l] = un(['depth']);
    expect(un(['depth'])).toHaveLength(1);
    expect(l.text).toMatch(/先站直停一下/); expect(l.text).not.toMatch(/45|入鏡/);
    expect(un(['knee_valgus', 'depth']).map((x) => x.title)).toEqual(['這個角度沒評到', '還沒評到']);
    // 弓箭步換算不出來時用立體座標，不會因為沒站直過而沒評到：照原本的說法
    expect(clipFeedback(act('lunge'), clip({ verdict: 'achieved', skipped: ['depth'], checks: [] })).find((x) => x.kind === 'unseen')!.title).toBe('這個角度沒評到');
  });
  it('深蹲量到底：寫「≤ 45°」，不裝成剛好 45 度', () => {
    const sq = act('squat'), of = (value: number) => clipFeedback(sq, clip({ verdict: 'achieved', checks: [{ id: 'depth', status: 'pass', value, range: [null, 100] }] }))[0].detail;
    expect([of(45), of(63.2)]).toEqual(['這一次 ≤ 45°', '這一次 63°']);
  });
  it('做到很多項：最多列兩句稱讚（優先的在前），其他合成一句', () => {
    const sq = act('squat');
    const lines = clipFeedback(sq, clip({ verdict: 'achieved', checks: sq.checks.map((c) => ({ id: c.id, status: 'pass' as const, range: c.range })) }));
    expect(lines.map((l) => l.kind)).toEqual(['pass', 'pass', 'pass']);
    expect(lines[0].text).toBe(sq.checks.find((c) => c.severity === 'safety')!.praise ?? `沒有「${sq.checks.find((c) => c.severity === 'safety')!.label}」的問題`);
    expect(lines[2].text).toBe(`另外 ${sq.checks.length - 2} 項也做到了`);
  });
});

describe('清單放不下的時候停在哪', () => {
  // 一項接一項往下排，中間空 4 點
  const stack = (...h: number[]) => { let y = 0; return h.map((x) => { const l = { top: y, bottom: y + x }; y += x + 4; return l; }); };
  it('全部放得下：不用改', () => {
    expect(fitLines(stack(22, 22, 22), 80)).toBeNull();
    expect(fitLines(stack(22, 22, 22), 74)).toBeNull();
    expect(fitLines([], 50)).toBeNull();
  });
  it('放不下：停在完整的一項下面，不露出下一項的邊（手機上 54 點高、每項 22 點）', () => {
    expect(fitLines(stack(22, 22, 22), 54)).toEqual({ height: 48, hidden: 1 });
    expect(fitLines(stack(22, 22, 22), 47)).toEqual({ height: 22, hidden: 2 });
  });
  it('最上面那一項比給的高度高：加高到看得完整', () => {
    expect(fitLines(stack(66, 22, 40), 54)).toEqual({ height: 66, hidden: 2 });
    expect(fitLines(stack(66), 54)).toEqual({ height: 66, hidden: 0 });
  });
  it('一排有好幾項：同一排的都看得完整，下一排算沒露出來', () => {
    const rows = [{ top: 0, bottom: 40 }, { top: 0, bottom: 97 }, { top: 0, bottom: 40 }, { top: 101, bottom: 123 }];
    expect(fitLines(rows, 95)).toEqual({ height: 97, hidden: 1 });
  });
  it('畫面上的順序和清單的順序不同（手機上「最需要改善」排最前面）也一樣', () => {
    const [focus, praise] = stack(66, 22);
    expect(fitLines([praise, focus], 74)).toEqual({ height: 66, hidden: 1 });
  });
});

describe('學生看得到的字', () => {
  it('每個動作：全部沒做到、全部做到、無法判定、腳跑出畫面，句子裡都沒有「推估」「信心」這類字', () => {
    for (const [path, raw] of Object.entries(ALL)) {
      const a = normalizeAction(raw);
      const all = (status: 'pass' | 'fail') => a.checks.map((c) => ({ id: c.id, status, value: 1, range: [0, 0.5] as [number, number] }));
      const out = [
        ...clipFeedback(a, clip({ checks: all('fail'), frames: frames(1.3) })),
        ...clipFeedback(a, clip({ verdict: 'achieved', checks: all('pass') })),
        ...clipFeedback(a, clip({ verdict: 'achieved', checks: [], skipped: a.checks.map((c) => c.id) })),
        ...(['small', 'unseen', 'evidence', undefined] as const).flatMap((reason) => clipFeedback(a, clip({ verdict: 'undetermined', checks: [], ...(reason ? { reason } : {}) }))),
      ];
      for (const l of out) for (const s of [l.title, l.text, l.detail ?? '']) for (const w of BANNED) if (s.includes(w)) throw new Error(`${path}：「${s}」含有「${w}」`);
    }
  });
});
