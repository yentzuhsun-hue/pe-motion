import { describe, expect, it } from 'vitest';
import squat from '../actions/squat.json';
import type { EngineEvent, FrameResult, Violation } from '../rules/engine';
import type { ActionDef, CheckDef } from '../rules/schema';
import { scoreRep, summarizeSet, type SetScore } from '../rules/score';
import { countAttempts, judge } from '../rules/verdict';
import { gradeCounts, gradeRep } from '../rules/grade';
import { Coach, GENERIC_PRAISE, pickVoice, type Voice } from './coach';

const SQUAT = squat as unknown as ActionDef;
const byId = new Map(SQUAT.checks.map((c) => [c.id, c]));
const C = (id: string) => byId.get(id)!;
const ALL = SQUAT.checks.map((c) => c.id);

class FakeVoice implements Voice { said: [string, boolean][] = []; say(text: string, urgent = false) { this.said.push([text, urgent]); } }

function frame(violations: CheckDef[] = [], events: EngineEvent[] = []): FrameResult {
  return {
    phase: 'bottom', phaseLabel: '最低點', repCount: 0, holdSeconds: 0, metrics: {},
    violations: violations.map((check): Violation => ({ check, value: 0 })), checks: [], missing: [], events,
    lastRep: null, set: summarizeSet([]), counts: countAttempts([]), grades: gradeCounts([]),
  };
}

function rep(count: number, failed: string[] = [], evaluated = ALL): EngineEvent {
  const score = scoreRep(SQUAT.checks, new Set(evaluated), new Set(failed));
  const verdict = judge('recognized', score, SQUAT.checks);
  return {
    type: 'rep', count, t: 0, partial: false, kind: 'recognized', verdict, grade: gradeRep(verdict, score.items), failed, skipped: ALL.filter((x) => !evaluated.includes(x)),
    score, durationMs: 2000, features: {}, rejectedBy: [],
  };
}

const make = (formTiming: 'live' | 'setEnd' = 'live') => {
  const v = new FakeVoice();
  return { v, coach: new Coach({ voice: true, formTiming }, v, '下') };
};

describe('同一時間只講一件事', () => {
  it('安全與形式同時違規，只顯示安全那一句', () => {
    const { coach } = make();
    const out = coach.onFrame(0, frame([C('knee_valgus'), C('trunk_lean')]), byId);
    expect(out.text).toBe(C('knee_valgus').cue);
    expect(out.tone).toBe('safety');
  });

  it('同一句 2 秒內不重唸，2 秒後才再唸一次', () => {
    const { coach, v } = make();
    for (let t = 0; t <= 2500; t += 33) coach.onFrame(t, frame([C('knee_valgus')]), byId);
    const times = v.said.filter(([s]) => s === C('knee_valgus').cue);
    expect(times).toHaveLength(2);
    expect(times[0][1]).toBe(true); // 安全類用插話（urgent）
  });

  it('安全提示顯示中，不會被形式提示蓋掉', () => {
    const { coach } = make();
    coach.onFrame(0, frame([C('knee_valgus')]), byId);
    const out = coach.onFrame(100, frame([C('trunk_lean')]), byId);
    expect(out.text).toBe(C('knee_valgus').cue);
  });

  it('沒有違規時什麼都不說', () => {
    const { coach, v } = make();
    const out = coach.onFrame(0, frame(), byId);
    expect(out.text).toBe('');
    expect(v.said).toHaveLength(0);
  });
});

describe('提示帶著是哪一項檢查（學生畫面只畫那一項的角度）', () => {
  it('即時提示：check = 那一項；稱讚、沒有提示時沒有 check', () => {
    const { coach } = make('live');
    expect(coach.onFrame(0, frame([C('knee_valgus')]), byId).check).toBe('knee_valgus');
    const later = coach.onFrame(10_000, frame([]), byId);
    expect(later.check).toBeUndefined();
  });
});

describe('「做完一組再講」', () => {
  it('形式類不即時講，但骨架照樣變色；安全類照樣即時講', () => {
    const { coach, v } = make('setEnd');
    const out = coach.onFrame(0, frame([C('trunk_lean')]), byId);
    expect(out.text).not.toBe(C('trunk_lean').cue);
    expect(out.highlight).toEqual(expect.arrayContaining(C('trunk_lean').parts));
    expect(v.said.some(([s]) => s === C('trunk_lean').cue)).toBe(false);
    expect(coach.onFrame(100, frame([C('knee_valgus')]), byId).text).toBe(C('knee_valgus').cue);
  });

  it('組間提醒這組反覆出現的問題', () => {
    const { coach } = make('setEnd');
    coach.onFrame(0, frame([], [rep(1, ['trunk_lean'])]), byId);
    coach.onFrame(3000, frame([], [rep(2, ['trunk_lean'])]), byId);
    expect(coach.endSet(1)).toBe(`下一組注意：${C('trunk_lean').cue}`);
  });
});

describe('不算進評等的提醒（投籃的手腕）', () => {
  it('蓋過「好！第 N 下」，但不蓋過動作提示和安全提示', () => {
    const { coach, v } = make();
    coach.onFrame(0, frame([], [rep(1)]), byId);
    expect(coach.remind(10, '手腕往下壓')).toBe(true);
    expect(coach.onFrame(20, frame(), byId)).toMatchObject({ text: '手腕往下壓', tone: 'info' });
    expect(v.said.at(-1)?.[0]).toBe('手腕往下壓');
    for (const id of ['trunk_lean', 'knee_valgus']) {
      const m = make();
      m.coach.onFrame(0, frame([C(id)]), byId);
      expect(m.coach.remind(10, '手腕往下壓'), id).toBe(false);
      expect(m.coach.onFrame(20, frame(), byId).text).toBe(C(id).cue);
    }
  });
  it('設定「做完一組再講」：不即時講', () => expect(make('setEnd').coach.remind(0, '手腕往下壓')).toBe(false));
});

describe('每一次報一個數字（原地跳高的公分）', () => {
  const mk = (formTiming: 'live' | 'setEnd' = 'live', hint = '') => {
    const v = new FakeVoice();
    return { v, coach: new Coach({ voice: true, formTiming }, v, '次', undefined, '', (e) => (e.type === 'rep' ? `約 ${30 + e.count} 公分` : undefined), hint) };
  };

  it('代替報次數，畫面也顯示', () => {
    const { v, coach } = mk();
    expect(coach.onFrame(0, frame([], [rep(1)]), byId)).toMatchObject({ text: '約 31 公分', tone: 'good' });
    expect(v.said).toEqual([['約 31 公分', false]]);
  });

  it('同時有動作提示：合成一句唸（分兩句的話，後面那句會被丟掉），畫面留給提示', () => {
    const { v, coach } = mk();
    const bad = rep(1, ['trunk_lean']);
    const out = coach.onFrame(0, frame([], [{ type: 'violation', check: C('trunk_lean'), value: 0, t: 0 }, bad]), byId);
    expect(v.said.map((x) => x[0])).toEqual([`約 31 公分。${C('trunk_lean').cue}`]);
    expect(out.text).toBe(C('trunk_lean').cue);
  });

  it('上一次沒做到、這一次做到：公分後面接稱讚', () => {
    const { v, coach } = mk('setEnd');
    coach.onFrame(0, frame([], [rep(1, ['trunk_lean'])]), byId);
    coach.onFrame(5000, frame([], [rep(2)]), byId);
    expect(v.said[1][0]).toBe(`約 32 公分。${C('trunk_lean').praise ?? GENERIC_PRAISE}`);
  });

  it('沒先站直（證據一項都量不到）：說沒算、要怎麼做，不是叫他全身入鏡', () => {
    const none = { ...rep(0), type: 'partial', partial: true, kind: 'unconfirmed', verdict: 'undetermined', grade: null, reason: 'evidence', evidence: { known: 0, met: 0, need: 1 } } as EngineEvent;
    expect(mk('live', '先站直不動，再往上跳').coach.onFrame(0, frame([], [none]), byId).text).toBe('這次沒算，先站直不動，再往上跳');
    expect(mk().coach.onFrame(0, frame([], [none]), byId).text).toBe('無法判定，全身入鏡再做一次');
  });
});

describe('正向回饋', () => {
  it('乾淨的一下：報數並顯示「好！第 N 下」', () => {
    const { coach, v } = make();
    const out = coach.onFrame(0, frame([], [rep(3)]), byId);
    expect(out).toMatchObject({ text: '好！第 3 下', tone: 'good' });
    expect(v.said.map(([s]) => s)).toContain('3');
  });

  it('上一下沒蹲夠深、這一下做到了：稱讚那一項', () => {
    const { coach, v } = make();
    coach.onFrame(0, frame([], [rep(1, ['depth'])]), byId);
    const out = coach.onFrame(3000, frame([], [rep(2)]), byId);
    expect(out.text).toBe(C('depth').praise);
    expect(v.said.map(([s]) => s)).toContain(C('depth').praise);
  });

  it('沒寫 praise 的檢查用通用稱讚；被跳過（沒評到）的不算改正', () => {
    const { coach } = make();
    const noPraise = new Map([...byId].map(([k, c]) => [k, { ...c, praise: undefined }]));
    coach.onFrame(0, frame([], [rep(1, ['trunk_lean'])]), noPraise);
    expect(coach.onFrame(3000, frame([], [rep(2)]), noPraise).text).toBe(GENERIC_PRAISE);

    const { coach: c2 } = make();
    c2.onFrame(0, frame([], [rep(1, ['knee_valgus'])]), byId);
    const out = c2.onFrame(3000, frame([], [rep(2, [], ALL.filter((x) => x !== 'knee_valgus'))]), byId);
    expect(out.text).not.toBe(C('knee_valgus').praise);
  });

  it('稱讚不會蓋掉還在顯示的安全提示', () => {
    const { coach } = make();
    coach.onFrame(0, frame([], [rep(1, ['depth'])]), byId);
    coach.onFrame(2900, frame([C('knee_valgus')]), byId);
    const out = coach.onFrame(3000, frame([], [rep(2, ['knee_valgus'])]), byId);
    expect(out.text).toBe(C('knee_valgus').cue);
  });

  /** 一組 n 次，depth 沒做到 bad 次 */
  const setOf = (n: number, bad: number): SetScore => summarizeSet(Array.from({ length: n }, (_, i) => scoreRep(SQUAT.checks, new Set(ALL), new Set(i < bad ? ['depth'] : []))));
  const end = (c: Coach, no: number, set: SetScore, key = 'A') => c.endSet(no, { set, key, achieved: 1, checks: byId });

  it('同一項檢查的達成率明顯提高：說那一項進步，不比總分；換下一位就不比', () => {
    const { coach } = make();
    end(coach, 1, setOf(5, 4));
    expect(end(coach, 2, setOf(5, 1))).toBe(`比上一組進步：${C('depth').praise}`);
    expect(end(coach, 3, setOf(5, 0))).toBe('動作很穩，繼續保持！'); // 只少 1 次（20%）不算進步
    end(coach, 4, setOf(5, 5));
    coach.newStudent();
    expect(end(coach, 1, setOf(5, 0))).toBe('動作很穩，繼續保持！');
  });

  it('規則設定不同（例：做過校正、換了寬鬆度）或評到的次數太少：不說進步', () => {
    const { coach } = make();
    end(coach, 1, setOf(5, 5), 'A');
    expect(end(coach, 2, setOf(5, 0), 'B')).not.toContain('進步');
    end(coach, 3, setOf(2, 2), 'B');
    expect(end(coach, 4, setOf(5, 0), 'B')).not.toContain('進步');
  });

  it('整組都無法判定：不說「很穩」', () => {
    const { coach } = make();
    expect(coach.endSet(1, { set: setOf(0, 0), key: 'A', achieved: 0 })).toBe('');
  });

  it('有進步也有問題：先肯定，再給一件事', () => {
    const { coach } = make();
    end(coach, 1, setOf(5, 5));
    coach.onFrame(0, frame([], [rep(1, ['knee_valgus'])]), byId);
    coach.onFrame(3000, frame([], [rep(2, ['knee_valgus', 'trunk_lean'])]), byId);
    coach.onFrame(6000, frame([], [rep(3, ['trunk_lean'])]), byId);
    // 兩項都出現 2 次：安全類優先
    expect(end(coach, 2, setOf(5, 0))).toBe(`比上一組進步：${C('depth').praise}下一組注意：${C('knee_valgus').cue}`);
  });

  const partial = (o: object): EngineEvent => ({ ...(rep(0) as object), type: 'partial', partial: true, kind: 'unconfirmed', grade: null, ...o }) as unknown as EngineEvent;
  it('沒做完整、不算次數的一下：說沒算、要怎麼改；沒拍到全身才說無法判定', () => {
    const say = (o: object) => make().coach.onFrame(0, frame([], [partial(o)]), byId).text;
    expect(say({ verdict: 'improve', reason: 'small' })).toBe('這下沒算，動作再做完整一點');
    expect(say({ verdict: 'improve', reason: 'evidence', lacking: ['前腳往前跨'] })).toBe('這下沒算，要做到：前腳往前跨');
    expect(say({ verdict: 'undetermined', reason: 'unseen' })).toBe('無法判定，全身入鏡再做一次');
  });
  it('一組裡沒做完整的比算次數的多：組間提醒這件事；只有一兩下（調整站姿）不提', () => {
    const { coach } = make(), small = () => frame([], [partial({ verdict: 'improve', reason: 'small' })]);
    for (let i = 0; i < 4; i++) coach.onFrame(i * 3000, small(), byId);
    coach.onFrame(12_000, frame([], [rep(1)]), byId);
    expect(end(coach, 1, setOf(1, 0))).toBe('下一組注意：動作再做完整一點');
    for (let i = 1; i <= 5; i++) coach.onFrame(20_000 + i * 3000, frame([], [rep(i)]), byId);
    coach.onFrame(40_000, small(), byId); coach.onFrame(43_000, small(), byId);
    expect(end(coach, 2, setOf(5, 0))).not.toContain('完整');
  });

  it('看不清楚的一下：只說無法判定，不糾正', () => {
    const { coach } = make();
    const out = coach.onFrame(0, frame([], [rep(1, [], ['trunk_lean'])]), byId);
    expect(out).toMatchObject({ text: '第 1 下，動作無法判定', tone: 'info' });
  });
});

describe('學生看得到的字', () => {
  const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];
  const ACTIONS = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
  const SOURCES = import.meta.glob(['./coach.ts', '../ui/app.ts', '../ui/flow.ts', '../ui/analysis.ts', '../ui/clipFeedback.ts', '../ui/framing.ts', '../ui/howTo.ts', '../ui/howToPoses.ts'], { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

  it('動作定義裡的提示、稱讚、站位說明不含「推估」「信心」這類字', () => {
    for (const [path, a] of Object.entries(ACTIONS)) {
      const texts = [a.name, a.summary ?? '', a.viewHint, ...a.checks.flatMap((c) => [c.cue, c.praise ?? '', c.label])];
      for (const s of texts) for (const w of BANNED) if (s.includes(w)) throw new Error(`${path}：「${s}」含有「${w}」`);
    }
  });

  it('coach 與畫面程式裡的字串（不含註解）不含這類字', () => {
    for (const [path, src] of Object.entries(SOURCES)) {
      const code = src.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/*')).join('\n');
      const strings = code.match(/'[^'\n]*'|`[^`]*`|"[^"\n]*"/g) ?? [];
      for (const s of strings) for (const w of BANNED) if (s.includes(w)) throw new Error(`${path}：${s} 含有「${w}」`);
    }
  });
});

describe('語音只用裝置上的', () => {
  const v = (name: string, lang: string, localService: boolean) => ({ name, lang, localService }) as SpeechSynthesisVoice;
  it('有裝置上的中文語音就選它，不選雲端的；台灣優先', () => {
    expect(pickVoice([v('Google 國語', 'zh-TW', false), v('Tingting', 'zh_CN', true), v('美佳', 'zh_TW', true)]).voice?.name).toBe('美佳');
  });
  it('只有雲端中文語音：不出聲；清單還沒載入：先等', () => {
    expect(pickVoice([v('Google 國語', 'zh-TW', false), v('Samantha', 'en-US', true)])).toEqual({ voice: null, noLocal: true });
    expect(pickVoice([])).toEqual({ voice: null, noLocal: false });
  });
});
