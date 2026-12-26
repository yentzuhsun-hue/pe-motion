// 老師示範校正：示範會被判錯的項目要放寬到剛好通過；差太多的建議關掉；量不到的不動；只放寬不收緊。
import { describe, expect, it } from 'vitest';
import squat from '../actions/squat.json';
import { tuneFromDemo } from './demoTune';
import { effectiveRange, RuleEngine, type RepOutcome } from './engine';
import type { ActionDef } from './schema';

const SQUAT = squat as unknown as ActionDef;

/** 餵一次深蹲：膝角 170 → bottom → 170，其他 metric 固定 */
function demoReps(n: number, o: { bottom?: number; trunk?: number; width?: number; widthVisible?: boolean }): RepOutcome[] {
  const eng = new RuleEngine(SQUAT, { tolerance: 'normal' });
  const out: RepOutcome[] = [];
  let t = 0;
  for (let k = 0; k < n; k++) {
    for (let i = 0; i <= 60; i++) {
      const knee = (o.bottom ?? 85) + (170 - (o.bottom ?? 85)) * Math.abs(Math.cos((Math.PI * i) / 60));
      const values = { knee, knee_h: knee, knee_l: knee, knee_r: knee, knee_diff: 3, trunk: o.trunk ?? 30, knee_width: o.width ?? 1 };
      const conf = { knee: 1, knee_h: 1, knee_l: 1, knee_r: 1, knee_diff: 1, trunk: 1, knee_width: o.widthVisible === false ? 0.2 : 1 };
      const r = eng.update((t += 33), values, [], conf);
      for (const e of r.events) if (e.type === 'rep') out.push(e);
    }
  }
  return out;
}

describe('老師示範校正', () => {
  it('引擎會記下每項檢查實際量到的值', () => {
    const [o] = demoReps(1, { trunk: 42 });
    expect(o.measured?.trunk_lean?.[1]).toBeCloseTo(42);
    expect(o.measured?.depth?.[0]).toBeCloseTo(85, 0);
  });

  it('標準動作全部通過時什麼都不改', () => {
    const r = tuneFromDemo(SQUAT, demoReps(3, {}), 'normal');
    expect(r.items.every((x) => x.status === 'ok')).toBe(true);
    expect(r.disable).toEqual([]);
  });

  it('鏡頭角度讓軀幹看起來比較前傾：放寬到示範剛好通過，再留半個 slack', () => {
    const outs = demoReps(3, { trunk: 55 });
    expect(outs.every((o) => o.failed.includes('trunk_lean'))).toBe(true);
    const r = tuneFromDemo(SQUAT, outs, 'normal');
    const it = r.items.find((x) => x.id === 'trunk_lean')!;
    expect(it.status).toBe('widened');
    expect(r.overrides.trunk_lean[1]).toBeCloseTo(60); // 55 + 0.5 × 10
    expect(55).toBeLessThanOrEqual(it.after![1]!);
  });

  it('差太多（標準動作量起來遠超出門檻）表示這一項在這個場地量不準 → 建議關掉', () => {
    const r = tuneFromDemo(SQUAT, demoReps(3, { trunk: 59 }), 'normal'); // 要放寬 14 > 2 × slack 10？否：14 ≤ 20 → 放寬
    expect(r.items.find((x) => x.id === 'trunk_lean')!.status).toBe('widened');
    const far = tuneFromDemo(SQUAT, demoReps(3, { trunk: 74 }), 'normal');
    expect(far.items.find((x) => x.id === 'trunk_lean')!.status).toBe('off');
    expect(far.disable).toContain('trunk_lean');
    expect(far.overrides.trunk_lean).toBeUndefined();
  });

  it('安全項目（膝蓋內夾）：示範沒過也不放寬、不建議關掉', () => {
    for (const width of [0.7, 0.4]) {
      const r = tuneFromDemo(SQUAT, demoReps(3, { width }), 'normal');
      expect(r.items.find((x) => x.id === 'knee_valgus')!.status).toBe('safety');
      expect(r.overrides.knee_valgus).toBeUndefined();
      expect(r.disable).not.toContain('knee_valgus');
    }
  });

  it('寬鬆度「初學」不放寬安全項目，「進階」可以收緊', () => {
    const c = SQUAT.checks.find((x) => x.id === 'knee_valgus')!;
    expect(effectiveRange(c, 'beginner')).toEqual(effectiveRange(c, 'normal'));
    expect(effectiveRange(c, 'advanced')[0]!).toBeGreaterThan(effectiveRange(c, 'normal')[0]!);
  });

  it('示範時看不清楚的項目不動它（上課時它本來就會安靜跳過）', () => {
    const r = tuneFromDemo(SQUAT, demoReps(3, { width: 0.5, widthVisible: false }), 'normal');
    expect(r.items.find((x) => x.id === 'knee_valgus')!.status).toBe('unseen');
    expect(r.overrides.knee_valgus).toBeUndefined();
  });

  it('只放寬、不收緊：示範比門檻好很多也不改', () => {
    const r = tuneFromDemo(SQUAT, demoReps(3, { trunk: 10, bottom: 70 }), 'normal');
    expect(Object.keys(r.overrides)).toEqual([]);
  });

  it('在寬鬆度「初學」下放寬，套回去後實際門檻仍包住示範值', () => {
    const r = tuneFromDemo(SQUAT, demoReps(3, { trunk: 58 }), 'beginner'); // 初學實際上限 55
    const it = r.items.find((x) => x.id === 'trunk_lean')!;
    expect(it.status).toBe('widened');
    expect(it.after![1]!).toBeGreaterThanOrEqual(58);
  });
});
