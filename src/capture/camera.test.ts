// 相機生命週期：授權、切換、停止交錯發生時，最後只能剩下「使用者最後要的那一個」，其他串流都要真的停掉。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Camera } from './camera';

const mkStream = (name: string) => { const t = { name, readyState: 'live', stop() { t.readyState = 'ended'; }, getSettings: () => ({ frameRate: 30, width: 1280, height: 720 }), addEventListener() {} }; return { t, getTracks: () => [t], getVideoTracks: () => [t] }; };
type S = ReturnType<typeof mkStream>;
let asks: { c: MediaStreamConstraints; ok: (s: S) => void; no: (n: string) => void }[], video: { play: () => Promise<void>; srcObject: unknown; src: string; removeAttribute(): void; load(): void }, cam: Camera;
const name = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e as Error).name);
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  asks = [];
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: (c: MediaStreamConstraints) => new Promise((ok, no) => asks.push({ c, ok: ok as never, no: (n) => no(Object.assign(new Error(n), { name: n })) })) } });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x'); vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {}); vi.spyOn(console, 'info').mockImplementation(() => {});
  video = { play: async () => {}, srcObject: null, src: '', removeAttribute() {}, load() {} };
  cam = new Camera(video as unknown as HTMLVideoElement);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('串流競態', () => {
  it.each([[[0, 1]], [[1, 0]]])('連續開兩次，授權回來的順序 %j：只留後面那個', async (order) => {
    const A = mkStream('A'), B = mkStream('B'), p = [name(cam.start(1, 1)), name(cam.start(1, 1))];
    for (const i of order) { asks[i].ok([A, B][i]); await tick(); }
    expect(await Promise.all(p)).toEqual(['SupersededError', 'ok']);
    expect([A.t.readyState, B.t.readyState]).toEqual(['ended', 'live']); expect(video.srcObject).toBe(B); expect(cam.live).toBe(true);
    cam.stop(); expect(B.t.readyState).toBe('ended'); expect(cam.live).toBe(false);
  });
  it('等授權時按停止，之後才按允許：串流立刻停掉，相機不會自己打開', async () => {
    const A = mkStream('A'), p = name(cam.start(1, 1)); cam.stop(); asks[0].ok(A);
    expect(await p).toBe('SupersededError'); expect(A.t.readyState).toBe('ended'); expect(video.srcObject).toBeNull(); expect(cam.live).toBe(false);
  });
  it('存的鏡頭不見了，正要改用預設鏡頭時按停止：不會再問第二次權限', async () => {
    const p = name(cam.start(1, 1, 'gone')); cam.stop(); asks[0].no('OverconstrainedError');
    expect(await p).toBe('SupersededError'); await tick(); expect(asks).toHaveLength(1);
  });
  it('改用預設鏡頭的那次授權晚到：一樣停掉', async () => {
    const A = mkStream('A'), p = name(cam.start(1, 1, 'gone')); asks[0].no('NotFoundError'); await tick(); expect(asks).toHaveLength(2); cam.stop(); asks[1].ok(A);
    expect(await p).toBe('SupersededError'); expect(A.t.readyState).toBe('ended');
  });
  it('等授權時改選影片檔：影片留著，晚到的鏡頭停掉', async () => {
    const A = mkStream('A'), p = name(cam.start(1, 1)); await cam.startFile(new Blob()); asks[0].ok(A);
    expect(await p).toBe('SupersededError'); expect(A.t.readyState).toBe('ended'); expect(cam.isFile).toBe(true);
  });
  it('拿到串流、還沒出第一張畫面時按停止：不當成錯誤，串流停掉', async () => {
    let no!: (e: Error) => void; video.play = () => new Promise((_, r) => { no = r; });
    const A = mkStream('A'), p = name(cam.start(1, 1)); asks[0].ok(A); await tick(); cam.stop(); no(Object.assign(new Error(), { name: 'AbortError' }));
    expect(await p).toBe('SupersededError'); expect(A.t.readyState).toBe('ended');
  });
  it('舊鏡頭的「中斷」事件不會影響新鏡頭；拒絕權限原樣回報；快速切換 20 次只剩一個在送畫面', async () => {
    const all: S[] = [], ps: Promise<string>[] = [];
    for (let i = 0; i < 20; i++) { ps.push(name(cam.start(1, 1))); all.push(mkStream(String(i))); }
    for (const i of [...all.keys()].sort((a, b) => (a * 7) % 20 - (b * 7) % 20)) asks[i].ok(all[i]);
    await Promise.all(ps); expect(all.filter((s) => s.t.readyState === 'live').map((s) => s.t.name)).toEqual(['19']);
    const p = name(cam.start(1, 1)); asks[20].no('NotAllowedError'); expect(await p).toBe('NotAllowedError'); expect(cam.live).toBe(false);
  });
  it('任何情況都不要求麥克風', async () => { void name(cam.start(1, 1, 'x')); asks[0].no('NotFoundError'); await tick(); expect(asks.map((a) => a.c.audio)).toEqual([false, false]); });
});
