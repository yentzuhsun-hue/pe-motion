// 負責：即時分析左上角那一顆狀態（文字、圖示、顏色）。只決定要顯示什麼，不碰畫面。
// 文字最多四個字：手機上方這一格只有九十幾 px，再長就會和旁邊的「1號」疊在一起（v0.9.0 的「等待相機授權」就是）。詳細的寫在影像中間的卡片。
import type { ICON } from './icons';
import type { State } from './flow';

export type Pill = readonly [text: string, icon: keyof typeof ICON, tone: string];
export const PILL = {
  off: ['相機關著', 'stop', 'idle'],
  opening: ['開啟中', 'delay', 'wait'], loading: ['準備中', 'delay', 'wait'],
  demo: ['錄示範', 'user', 'align'], ready: ['可以開始', 'user', 'ready'], align: ['對位中', 'user', 'align'],
  running: ['分析中', 'play', 'live'], recording: ['錄影中', 'rec', 'rec'], paused: ['暫停', 'pause', 'paused'],
  rest: ['休息', 'check', 'done'], done: ['完成', 'check', 'done'],
  error: ['不能開始', 'bang', 'error'], recovering: ['恢復中', 'delay', 'wait'],
} as const satisfies Record<string, Pill>;

export interface PillContext { engine: boolean; demo: boolean; canStart: boolean; recording: boolean; gpuWait: boolean }
export function pillFor(st: State, c: PillContext): Pill {
  // 顯示卡被瀏覽器收走、正在等恢復：不是「可以開始」
  if (c.gpuWait && st !== 'off' && st !== 'error') return PILL.recovering;
  if (st === 'loading') return c.engine ? PILL.loading : PILL.opening;
  if (st === 'align') return c.demo ? [PILL.demo[0], 'user', c.canStart ? 'ready' : 'align'] : c.canStart ? PILL.ready : PILL.align;
  // 有在錄就寫「錄影中」（錄就是在分析），一直看得到；不能讓同學不知道。錄滿、轉向停了就變回「分析中」
  if (st === 'running') return c.recording ? PILL.recording : PILL.running;
  return PILL[st];
}
