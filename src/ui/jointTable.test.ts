import { describe, expect, it } from 'vitest';
import { jointKey, JOINTS } from '../kinematics/joints';
import { JOINT_NOTE, jointTable } from './jointTable';

const BANNED = ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚'];
const frames = [90, 100, 110, 120].map((v) => ({ values: { [jointKey('knee', 'left')]: v } }));

describe('全身關節角度的表', () => {
  it('一欄：每個關節一列，取到 5 度，沒量到的寫「—」', () => {
    const h = String(jointTable([{ now: { [jointKey('knee', 'left')]: 92.4 } }], '現在'));
    expect(h.match(/<tr>/g)).toHaveLength(JOINTS.length + 1); expect(h).toContain('<b>90°</b>'); expect(h).toContain('<b>—</b>'); expect(h).not.toContain('｜'); expect(h).not.toContain('<small>90–');
  });
  it('兩欄：每格「參考｜這一次」，下面是整段最小到最大', () => {
    const h = String(jointTable([{ now: frames[0].values, frames }, { now: frames[3].values, frames }], '這一格'));
    expect(h).toContain('｜'); expect(h).toContain('<b>90°</b><small>90–120</small>'); expect(h).toContain('<b>120°</b><small>90–120</small>');
  });
  it('學生看得到的字：不用禁用的詞、不說準確、說明沒有手腕', () => {
    const all = String(jointTable([{ now: {} }], '')) + JOINT_NOTE;
    for (const w of BANNED) expect(all).not.toContain(w);
    expect(JOINT_NOTE).toContain('10 度以上'); expect(JOINT_NOTE).toContain('少彎 10–20 度'); expect(JOINT_NOTE).toContain('手腕');
  });
});
