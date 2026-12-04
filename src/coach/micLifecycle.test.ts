// 麥克風只在喇叭延遲檢查時打開；成功、失敗、取消、沒有資料，結束時都要停掉。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeSpeakerLatency } from './latencyProbe';
let track: { readyState: string; stop(): void }, closed = 0, worklet: () => Promise<void>, gum: () => Promise<unknown>;
beforeEach(() => {
  vi.useFakeTimers(); closed = 0; worklet = async () => {};
  track = { readyState: 'live', stop() { track.readyState = 'ended'; } };
  gum = async () => ({ getTracks: () => [track] });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: (c: MediaStreamConstraints) => { expect(c.video).toBe(false); return gum(); } } });
  vi.stubGlobal('AudioContext', class { state = 'running'; sampleRate = 48000; currentTime = 0; destination = {}; audioWorklet = { addModule: () => worklet() }; resume = async () => {}; close = async () => { this.state = 'closed'; closed++; }; createMediaStreamSource = () => ({ connect: (x: unknown) => x, disconnect() {} }); createGain = () => ({ gain: { value: 0 }, connect: (x: unknown) => x }); });
  vi.stubGlobal('AudioWorkletNode', class { port = {}; connect = (x: unknown) => x; disconnect() {} });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const go = async (p: Promise<unknown>) => { const r = p.then(() => 'ok', (e) => (e as Error).name + ((e as Error).message ? `:${(e as Error).message}` : '')); await vi.advanceTimersByTimeAsync(10_000); return r; };

describe('麥克風生命週期', () => {
  it('麥克風一直沒有送出聲音：放棄並停掉，不會無限等', async () => { expect(await go(probeSpeakerLatency())).toMatch(/麥克風沒有送出聲音/); expect(track.readyState).toBe('ended'); expect(closed).toBe(1); });
  it('錄音元件載入失敗：停掉', async () => { worklet = async () => { throw new Error('壞了'); }; expect(await go(probeSpeakerLatency())).toMatch(/壞了/); expect(track.readyState).toBe('ended'); });
  it('建立 AudioContext 失敗：停掉', async () => { vi.stubGlobal('AudioContext', class { constructor() { throw new Error('太多'); } }); expect(await go(probeSpeakerLatency())).toMatch(/太多/); expect(track.readyState).toBe('ended'); });
  it('檢查到一半關掉設定：立刻停', async () => { const a = new AbortController(), p = probeSpeakerLatency(a.signal).catch((e) => (e as Error).name); await vi.advanceTimersByTimeAsync(100); a.abort(); expect(track.readyState).toBe('ended'); expect(await p).toBe('AbortError'); });
  it('等授權時就關掉設定，之後才允許：拿到就停', async () => { let ok!: (s: unknown) => void; gum = () => new Promise((r) => { ok = r; }); const a = new AbortController(), p = probeSpeakerLatency(a.signal).catch((e) => (e as Error).name); a.abort(); ok({ getTracks: () => [track] }); expect(await p).toBe('AbortError'); expect(track.readyState).toBe('ended'); });
});
