// 驗證：左上角的狀態文字。最多四個字（手機放得下的長度；真的有沒有疊到在瀏覽器裡量：e2e/static.spec.ts）。
import { describe, expect, it } from 'vitest';
import { PILL, pillFor, type PillContext } from './pill';

const c = (o: Partial<PillContext> = {}): PillContext => ({ engine: false, demo: false, canStart: false, recording: false, gpuWait: false, ...o });
describe('左上角的狀態', () => {
  it('每一種都不超過四個字、有圖示', () => {
    for (const [k, [text, icon]] of Object.entries(PILL)) { expect([...text].length, k).toBeLessThanOrEqual(4); expect(icon, k).toBeTruthy(); }
  });
  it('相機開好、換成等分析引擎：文字跟著換，不會一直停在前一步', () => {
    expect(pillFor('loading', c())).toBe(PILL.opening);
    expect(pillFor('loading', c({ engine: true }))).toBe(PILL.loading);
  });
  it('對位、分析、錄影', () => {
    expect(pillFor('align', c())[0]).toBe('對位中');
    expect(pillFor('align', c({ canStart: true }))[0]).toBe('可以開始');
    expect(pillFor('align', c({ demo: true, canStart: true }))).toEqual(['錄示範', 'user', 'ready']);
    expect(pillFor('running', c())[0]).toBe('分析中');
    expect(pillFor('running', c({ recording: true }))[0]).toBe('錄影中');
    expect(pillFor('paused', c({ recording: true }))[0]).toBe('暫停');
  });
  it('等顯示卡恢復：不能寫「可以開始」；相機關著、出錯時照原本的', () => {
    for (const st of ['align', 'running', 'paused', 'rest'] as const) expect(pillFor(st, c({ gpuWait: true, canStart: true }))).toBe(PILL.recovering);
    expect(pillFor('off', c({ gpuWait: true }))).toBe(PILL.off);
    expect(pillFor('error', c({ gpuWait: true }))).toBe(PILL.error);
  });
});
