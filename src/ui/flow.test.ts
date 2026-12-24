// 操作流程：主要按鈕隨狀態改變、次要操作何時能按、誤觸保護
import { describe, expect, it } from 'vitest';
import { afterPrimary, allowed, ArmedConfirm, primaryButton, replayNeedsConfirm, unfinished, type FlowContext, type State } from './flow';

const ctx = (o: Partial<FlowContext> = {}): FlowContext => ({ state: 'align', canStart: true, needHand: false, startSignal: false, signalBusy: false, armed: false, fileEnded: false, replayArmed: false, hasAttempts: false, setNo: 1, ...o });

describe('主要按鈕', () => {
  it.each<[State, string, string]>([
    ['off', 'open', '開啟相機'], ['error', 'retry', '再試一次'], ['align', 'start', '開始'], ['running', 'pause', '暫停'],
    ['paused', 'resume', '繼續'], ['rest', 'nextSet', '開始第 2 組'], ['done', 'nextStudent', '下一位'],
  ])('%s → %s', (state, action, label) => expect(primaryButton(ctx({ state }))).toEqual({ action, label, enabled: true }));

  it('還沒對好位：可以先按「自動開始」，再按一次取消；對好了就是「開始」', () => {
    expect(primaryButton(ctx({ canStart: false }))).toEqual({ action: 'arm', enabled: true, label: '自動開始', sub: '站好就開始' });
    expect(primaryButton(ctx({ canStart: false, armed: true }))).toEqual({ action: 'disarm', enabled: true, label: '等你站好', sub: '按一下取消' });
    expect(primaryButton(ctx({ canStart: true, armed: true })).action).toBe('start');
    for (const a of ['arm', 'disarm'] as const) expect(afterPrimary(a, 'align')).toBe('align');
  });
  it('還沒確認慣用手：按不下去，而且說得出在等什麼', () => {
    expect(primaryButton(ctx({ needHand: true }))).toMatchObject({ action: 'none', enabled: false, label: '先選慣用手' });
  });
  it('起跑：口令進行中變成取消；影片播完變成從頭再看', () => {
    expect(primaryButton(ctx({ state: 'running', startSignal: true, signalBusy: true })).action).toBe('cancelSignal');
    expect(primaryButton(ctx({ state: 'running', startSignal: true })).action).toBe('signal');
    expect(primaryButton(ctx({ state: 'paused', fileEnded: true })).action).toBe('replayFile');
  });
  it('從頭再看會清掉這組：已經數到次數時要按兩次，第一次只換成「再按一次」；還沒數到就直接重看', () => {
    const c = ctx({ state: 'paused', fileEnded: true, hasAttempts: true });
    expect(replayNeedsConfirm(primaryButton(c).action, c)).toBe(true);
    expect(primaryButton({ ...c, replayArmed: true })).toEqual({ action: 'replayFile', enabled: true, label: '再按一次', sub: '會清掉這組' });
    expect(replayNeedsConfirm('replayFile', ctx({ hasAttempts: false }))).toBe(false);
    // 其他主要按鈕不受影響；影片還沒播完時也不會出現「再按一次」
    for (const a of ['pause', 'resume', 'start', 'nextSet'] as const) expect(replayNeedsConfirm(a, c)).toBe(false);
    expect(primaryButton(ctx({ state: 'paused', replayArmed: true })).label).toBe('繼續');
  });
  it('完整走一輪：開啟 → 對位 → 開始 → 暫停 → 繼續 → 下一組', () => {
    let s: State = 'off';
    for (const want of ['loading', 'running', 'paused', 'running'] as State[]) {
      s = afterPrimary(primaryButton(ctx({ state: s })).action, s);
      expect(s).toBe(want);
      if (s === 'loading') s = 'align';
    }
    expect(afterPrimary(primaryButton(ctx({ state: 'rest' })).action, 'rest')).toBe('running');
  });
});

describe('次要操作', () => {
  it('重設、結束這組只在做的時候能按；沒有任何嘗試時不能結束', () => {
    for (const state of ['off', 'align', 'rest', 'done', 'loading', 'error'] as State[]) {
      expect(allowed('reset', ctx({ state, hasAttempts: true }))).toBe(false);
      expect(allowed('endSet', ctx({ state, hasAttempts: true }))).toBe(false);
    }
    expect(allowed('reset', ctx({ state: 'running' }))).toBe(true);
    expect(allowed('endSet', ctx({ state: 'running' }))).toBe(false);
    expect(allowed('endSet', ctx({ state: 'paused', hasAttempts: true }))).toBe(true);
  });
  it('相機關著時不能停相機', () => {
    expect(allowed('stopCamera', ctx({ state: 'off' }))).toBe(false);
    expect(allowed('stopCamera', ctx({ state: 'rest' }))).toBe(true);
  });
  it('做到一半才需要問要不要留', () => {
    expect(unfinished({ state: 'running', hasAttempts: true })).toBe(true);
    expect(unfinished({ state: 'running', hasAttempts: false })).toBe(false);
    expect(unfinished({ state: 'rest', hasAttempts: true })).toBe(false);
  });
});

describe('避免誤觸：要按兩次', () => {
  it('3 秒內再按一次才執行；超過時間或按了別的就重來', () => {
    const a = new ArmedConfirm(3000);
    expect(a.press('reset', 0)).toBe(false);
    expect(a.isArmed('reset', 1000)).toBe(true);
    expect(a.press('reset', 1000)).toBe(true);
    expect(a.press('reset', 2000)).toBe(false);
    expect(a.press('reset', 6000)).toBe(false);
    expect(a.press('clear', 6100)).toBe(false);
    expect(a.press('reset', 6200)).toBe(false);
  });
});
