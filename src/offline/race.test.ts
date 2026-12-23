// 驗證：下載太慢時另開一條連線。用假時鐘和假連線（每 100 毫秒給固定的量），不是真的網路；真的網路量到的寫在 AUDIT.md §47。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { raceBytes, type RaceOpen } from './race';

const MB = 1e6, SIZE = 6 * MB;
interface Line { mbps: number; dieAt?: number; status?: string }
/** 照順序給每一條連線的速度（每秒幾 MB）；dieAt：收到幾 MB 時斷線 */
function net(lines: Line[]) {
  const asked: RaceOpen[] = [], sent: number[] = [];
  const open = async (o: RaceOpen) => {
    const i = asked.push(o) - 1, l = lines[i]; sent[i] = 0;
    if (l.status) throw new Error(l.status);
    let timer: ReturnType<typeof setInterval>;
    return new Response(new ReadableStream<Uint8Array>({
      start(c) {
        const stop = (e: Error) => { clearInterval(timer); c.error(e); };
        o.signal.addEventListener('abort', () => { try { stop(new DOMException('停掉', 'AbortError')); } catch { /* 已經結束 */ } });
        timer = setInterval(() => {
          if (l.dieAt !== undefined && sent[i] >= l.dieAt * MB) { stop(new Error(`第 ${i + 1} 條斷線`)); return; }
          const n = Math.min(Math.round(l.mbps * MB / 10), SIZE - sent[i]);
          if (n > 0) { sent[i] += n; c.enqueue(new Uint8Array(n).fill(i + 1)); }
          if (sent[i] >= SIZE) { clearInterval(timer); c.close(); }
        }, 100);
      },
    }, { highWaterMark: 1e9 }));
  };
  return { open, asked, sent };
}
/** 跑到結束；回傳花了幾秒、用的是哪一條、進度 */
async function run(lines: Line[], maxSec = 200) {
  const n = net(lines), got: number[] = [], t0 = Date.now();
  let out = '', sec = 0;
  raceBytes(n.open, { cache: 'default', size: SIZE, onBytes: (g) => got.push(g) })
    .then((b) => { out = b.byteLength === SIZE ? `第 ${new Uint8Array(b)[0]} 條` : `大小不對 ${b.byteLength}`; }, (e: Error) => { out = e.message; }).finally(() => { sec = (Date.now() - t0) / 1000; });
  for (let i = 0; i < maxSec * 10 && !out; i++) await vi.advanceTimersByTimeAsync(100);
  await vi.advanceTimersByTimeAsync(2000);
  return { ...n, got, out, sec };
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('下載太慢時另開一條連線', () => {
  it('一般速度：只用一條，不另開', async () => {
    const r = await run([{ mbps: 2 }]);
    expect(r.out).toBe('第 1 條');
    expect(r.asked.map((o) => [o.credentials, o.cache])).toEqual([['omit', 'default']]);
  });
  it('第一條很慢（實際遇到的情況）：3 秒後另開，用快的那一條，慢的停掉', async () => {
    const r = await run([{ mbps: 0.1 }, { mbps: 3 }]);
    expect(r.out).toBe('第 2 條');
    expect(r.sec).toBeLessThan(6); // 只用第一條要 60 秒
    expect(r.asked.map((o) => [o.credentials, o.cache])).toEqual([['omit', 'default'], ['same-origin', 'reload']]);
    expect(r.asked[0].signal.aborted).toBe(true);
    expect(r.sent[0]).toBeLessThan(SIZE / 5);
    expect(r.got, '進度不倒退').toEqual([...r.got].sort((a, b) => a - b));
    expect(r.got.at(-1)).toBe(SIZE);
  });
  it('一開始快、後來變慢：一樣會另開', async () => {
    const n = net([{ mbps: 0 }, { mbps: 3 }]);
    let t = 0; const slow = { ...n, open: async (o: RaceOpen) => (n.asked.length ? n.open(o) : (n.asked.push(o), new Response(new ReadableStream<Uint8Array>({ async pull(c) { await new Promise((r) => { setTimeout(r, 100); }); if (++t <= 15) c.enqueue(new Uint8Array(0.2 * MB)); } })))) };
    let done = 0; const t0 = Date.now(); void raceBytes(slow.open, { cache: 'default', size: SIZE }).then((b) => { done = b.byteLength; });
    while (!done && Date.now() - t0 < 30_000) await vi.advanceTimersByTimeAsync(100);
    expect([done, n.asked.length]).toEqual([SIZE, 2]);
  });
  it('網路本來就慢（兩條一樣慢）：4 秒後停掉後開的，多用的流量不到一成', async () => {
    const r = await run([{ mbps: 0.1 }, { mbps: 0.1 }]);
    expect(r.out).toBe('第 1 條');
    expect(r.asked[1].signal.aborted).toBe(true);
    expect(r.sent[1]).toBeLessThan(SIZE * 0.1);
    expect(r.sec).toBeLessThan(62);
  });
  it('第一條完全不動：另開的那一條照樣下載完', async () => {
    const r = await run([{ mbps: 0 }, { mbps: 1 }]);
    expect([r.out, r.sec < 11]).toEqual(['第 2 條', true]);
  });
  it('斷線：還沒另開就馬上說；已經另開就用另一條；兩條都斷才算失敗', async () => {
    const one = await run([{ mbps: 2, dieAt: 2 }]);
    expect([one.out, one.sec < 2, one.asked.length]).toEqual(['第 1 條斷線', true, 1]);
    expect((await run([{ mbps: 0.1, dieAt: 0.4 }, { mbps: 1 }])).out).toBe('第 2 條');
    expect((await run([{ mbps: 0.1, dieAt: 0.6 }, { mbps: 0.1, dieAt: 0.2 }])).out).toBe('第 1 條斷線');
    expect((await run([{ mbps: 0.1 }, { mbps: 1, status: '下載失敗（503）' }])).out).toBe('第 1 條');
  });
  it('不知道檔案大小：不另開', async () => {
    const n = net([{ mbps: 0.1 }]);
    void raceBytes(n.open, { cache: 'no-cache', size: Number.NaN });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(n.asked).toHaveLength(1);
  });
});
