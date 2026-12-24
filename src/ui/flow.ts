// 負責：上課流程的狀態機——目前狀態下，主要按鈕是什麼、哪些次要操作可以按、每個操作把狀態帶到哪裡。
//       鍵盤、觸控按鈕都只送「指令」給 app.ts，由這裡決定合不合法，兩邊的行為因此一定相同。
// 不負責：畫面（app.ts、index.html）與實際動作（開鏡頭、重設引擎）。純函式，可以單元測試。

export type State = 'off' | 'loading' | 'align' | 'running' | 'paused' | 'rest' | 'done' | 'error';

/** 使用者能下的指令 */
export type Command = 'primary' | 'endSet' | 'reset' | 'next' | 'stopCamera';

/** 主要按鈕按下去實際要做的事 */
export type PrimaryAction = 'open' | 'retry' | 'start' | 'pause' | 'resume' | 'nextSet' | 'nextStudent' | 'signal' | 'cancelSignal' | 'replayFile' | 'cancelOpen' | 'arm' | 'disarm' | 'none';

export interface FlowContext {
  state: State;
  /** 對位完成、可以開始 */
  canStart: boolean;
  /** 已經按了「自動開始」：對好位就開始，不用走回來按 */
  armed: boolean;
  /** 這個動作要先確認慣用手，而且還沒確認 */
  needHand: boolean;
  /** 起跑類動作：由系統發口令 */
  startSignal: boolean;
  /** 口令進行中（各就位、預備、等嗶聲） */
  signalBusy: boolean;
  /** 影片檔播完了 */
  fileEnded: boolean;
  /** 「從頭再看」已經按過一次，等第二次（會清掉這組的次數，見 replayNeedsConfirm） */
  replayArmed: boolean;
  /** 這一組已經有嘗試紀錄 */
  hasAttempts: boolean;
  /** 剛做完的是第幾組 */
  setNo: number;
}

export interface PrimaryButton { action: PrimaryAction; label: string; enabled: boolean; /** 第二行小字 */ sub?: string }

export function primaryButton(c: FlowContext): PrimaryButton {
  const b = (action: PrimaryAction, label: string, enabled = true, sub?: string): PrimaryButton => ({ action, label, enabled, ...(sub ? { sub } : {}) });
  switch (c.state) {
    case 'off': return b('open', '開啟相機');
    case 'loading': return b('cancelOpen', '取消'); // 等授權、載入模型時可以反悔
    case 'error': return b('retry', '再試一次');
    case 'align':
      if (c.needHand) return b('none', '先選慣用手', false);
      if (c.canStart) return b('start', '開始');
      // 還沒對好也能先按：自己拍的時候按完再走過去站好，不用走回來按「開始」
      return c.armed ? b('disarm', '等你站好', true, '按一下取消') : b('arm', '自動開始', true, '站好就開始');
    case 'running':
      if (c.startSignal) return c.signalBusy ? b('cancelSignal', '取消口令') : b('signal', '下一次起跑');
      return b('pause', '暫停');
    case 'paused':
      if (!c.fileEnded) return b('resume', '繼續');
      return c.replayArmed ? b('replayFile', '再按一次', true, '會清掉這組') : b('replayFile', '從頭再看');
    case 'rest': return b('nextSet', `開始第 ${c.setNo + 1} 組`);
    case 'done': return b('nextStudent', '下一位');
  }
}

/** 次要操作能不能按 */
export function allowed(cmd: Exclude<Command, 'primary'>, c: FlowContext): boolean {
  const inSet = c.state === 'running' || c.state === 'paused';
  switch (cmd) {
    case 'endSet': return inSet && c.hasAttempts;
    case 'reset': return inSet;
    case 'next': return c.state !== 'loading';
    case 'stopCamera': return c.state !== 'off' && c.state !== 'error';
  }
}

/**
 * 「從頭再看」會刪掉這一組已經數到的次數，所以和「重來這組」一樣要按兩次。
 * 影片播完的那一刻，「暫停」會在同一個位置變成「從頭再看」；剛好那時按下去也不會弄丟這一組
 */
export function replayNeedsConfirm(a: PrimaryAction, c: Pick<FlowContext, 'hasAttempts'>): boolean { return a === 'replayFile' && c.hasAttempts; }

/** 這一組做到一半：換人、換動作、停相機之前要先問要不要留 */
export function unfinished(c: Pick<FlowContext, 'state' | 'hasAttempts'>): boolean {
  return (c.state === 'running' || c.state === 'paused') && c.hasAttempts;
}

/** 主要操作之後的狀態（不合法的操作回傳原狀態） */
export function afterPrimary(a: PrimaryAction, s: State): State {
  const next: Record<PrimaryAction, State> = {
    open: 'loading', retry: 'loading', start: 'running', pause: 'paused', resume: 'running', nextSet: 'running',
    nextStudent: 'align', signal: 'running', cancelSignal: 'running', replayFile: 'running', cancelOpen: 'off', arm: s, disarm: s, none: s,
  };
  return next[a];
}

/** 容易誤觸的操作：第一次按只是「準備」，時間內再按一次才執行 */
export class ArmedConfirm {
  private armed: string | null = null;
  private until = -Infinity;
  constructor(private windowMs = 3000) {}
  /** 回傳 true = 可以執行了 */
  press(id: string, now: number): boolean {
    if (this.armed === id && now <= this.until) { this.armed = null; return true; }
    this.armed = id; this.until = now + this.windowMs;
    return false;
  }
  isArmed(id: string, now: number): boolean { return this.armed === id && now <= this.until; }
  cancel(): void { this.armed = null; }
}
