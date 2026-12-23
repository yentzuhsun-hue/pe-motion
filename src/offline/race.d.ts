// race.js 的型別（race.js 要原封不動放進 Service Worker，所以用 JavaScript 寫）
export const RACE: { tickMs: number; after: number; slowSec: number; compare: number };
export interface RaceOpen { credentials: 'omit' | 'same-origin'; cache: RequestCache; signal: AbortSignal }
export function raceBytes(open: (o: RaceOpen) => Promise<Response>, o: { cache: RequestCache; size: number; onBytes?: (got: number) => void }): Promise<ArrayBuffer>;
