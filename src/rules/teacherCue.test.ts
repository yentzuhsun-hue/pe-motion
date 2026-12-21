import { describe, expect, it } from 'vitest';
import { listActions } from './registry';
import { teacherCue, withTeacherCues } from './teacherCue';

describe('老師改了門檻：提示裡的度數跟著換', () => {
  it('上限、下限、範圍三種寫法；「約」一起拿掉', () => {
    expect(teacherCue('再蹲低一點，膝蓋彎到約 90 度', [null, 110])).toBe('再蹲低一點，膝蓋彎到 110 度以內');
    expect(teacherCue('胸口再往下一點，手肘彎到 90 度', [null, 100])).toBe('胸口再往下一點，手肘彎到 100 度以內');
    expect(teacherCue('後腳膝蓋貼近地面、彎約 120 度', [100, 135])).toBe('後腳膝蓋貼近地面、彎 100–135 度');
    expect(teacherCue('手臂打直，至少 160 度', [150, null])).toBe('手臂打直，至少 150 度');
  });
  it('提示裡沒有度數、門檻兩邊都沒設：原句不動', () => {
    expect(teacherCue('膝蓋往外推，朝腳尖方向', [null, 10])).toBe('膝蓋往外推，朝腳尖方向');
    expect(teacherCue('膝蓋彎到約 90 度', [null, null])).toBe('膝蓋彎到約 90 度');
  });
  it('只換老師改過的那幾項；沒改就是同一個動作物件（判斷規則不動）', () => {
    const squat = listActions().find((a) => a.id === 'squat')!;
    expect(withTeacherCues(squat, undefined)).toBe(squat);
    expect(withTeacherCues(squat, {})).toBe(squat);
    const t = withTeacherCues(squat, { depth: [null, 110] });
    expect(t.checks.find((c) => c.id === 'depth')!.cue).toBe('再蹲低一點，膝蓋彎到 110 度以內');
    expect(t.checks.find((c) => c.id === 'trunk_lean')).toBe(squat.checks.find((c) => c.id === 'trunk_lean'));
    expect(t.checks.map((c) => c.range)).toEqual(squat.checks.map((c) => c.range));
    expect(squat.checks.find((c) => c.id === 'depth')!.cue).toBe('再蹲低一點，膝蓋彎到約 90 度');
  });
  it('所有內建動作：老師把每一項都改掉，提示裡不會留下和門檻矛盾的舊度數', () => {
    for (const a of listActions()) {
      const ov = Object.fromEntries(a.checks.map((c) => [c.id, [c.range[0] === null ? null : c.range[0] - 7, c.range[1] === null ? null : c.range[1] + 7] as [number | null, number | null]]));
      const t = withTeacherCues(a, ov);
      for (const c of t.checks) {
        const orig = a.checks.find((x) => x.id === c.id)!;
        const m = /(\d+)\s*度/.exec(orig.cue);
        if (m) expect(c.cue, `${a.id}.${c.id}`).not.toContain(`${m[1]} 度`);
      }
    }
  });
});
