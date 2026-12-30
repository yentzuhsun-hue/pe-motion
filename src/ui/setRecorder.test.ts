// 驗證：整組錄影的規則——暫停不錄、錄滿就停、轉向就停、重來和換人全部丟掉、開「只看骨架」丟掉有影像的、只留最近幾組。
// 這裡用假的錄影機，只測規則。真的錄得出檔案、播得出來要在瀏覽器裡才看得到：e2e/video.spec.ts。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canvasStream, MAX_SET_MS, MAX_SET_VIDEOS, NO_VIDEO, SetRecorder, videoSize, videoType } from './setRecorder';
import { extOf, videoName } from './videoDialog';

const recs: FakeRec[] = [];
let pushed = 0;
class FakeRec {
  static isTypeSupported = (t: string) => t.startsWith('video/mp4');
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  ondataavailable: (e: { data: Blob }) => void = () => {};
  onstop: () => void = () => {};
  mimeType: string;
  log: string[] = [];
  constructor(public stream: unknown, o: { mimeType: string }) { this.mimeType = o.mimeType; recs.push(this); }
  start() { this.state = 'recording'; this.log.push('start'); }
  pause() { this.state = 'paused'; this.log.push('pause'); }
  resume() { this.state = 'recording'; this.log.push('resume'); }
  stop() { this.state = 'inactive'; this.log.push('stop'); queueMicrotask(() => { this.ondataavailable({ data: new Blob(['x'.repeat(100)]) }); this.onstop(); }); }
}
const canvas = { width: 300, height: 150 } as { width: number; height: number };
beforeEach(() => {
  recs.length = 0; pushed = 0;
  vi.stubGlobal('MediaRecorder', FakeRec);
  class C {} (C.prototype as { captureStream?: unknown }).captureStream = () => 0;
  vi.stubGlobal('HTMLCanvasElement', C);
  const ctx = new Proxy({ measureText: () => ({ width: 100 }) } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => ({ addColorStop: () => {} })), set: () => true });
  vi.stubGlobal('document', { createElement: () => Object.assign(canvas, { getContext: () => ctx, captureStream: () => { const t = { stop: () => {}, requestFrame: () => { pushed++; } }; return { getTracks: () => [t], getVideoTracks: () => [t] }; } }), documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#000' }));
});
afterEach(() => vi.unstubAllGlobals());

const layers = (skeletonOnly = false) => ({ mirror: false, skeletonOnly, minVisibility: 0.5, highlight: [], highlightTone: 'info' as const, hand: 'right' as const });
const feed = (r: SetRecorder, from: number, ms: number, o: { w?: number; h?: number; skeleton?: boolean } = {}) => {
  for (let t = from; t <= from + ms; t += 100) r.frame({ el: {} as CanvasImageSource, w: o.w ?? 1280, h: o.h ?? 720 }, null, layers(o.skeleton), '深蹲', t);
};
const settle = async (r: SetRecorder) => { while (r.pending) await r.pending; await Promise.resolve(); };

describe('整組錄影', () => {
  it('做完一組就有一支影片；沒有畫面、太短的不留', async () => {
    const r = new SetRecorder();
    r.begin(1); r.finish(); await settle(r);
    expect(r.videos).toHaveLength(0);
    expect(r.why).toBe('short');
    r.begin(1); expect(r.why).toBeNull();
    feed(r, 0, 200); r.finish(); await settle(r);
    expect(r.videos).toHaveLength(0);
    expect(r.why).toBe('short'); // 視窗要說「錄到的太短」，不能叫他去打開已經打開的「錄下整組」
    pushed = 0;
    r.begin(1); feed(r, 0, 5000); expect(r.recording).toBe(true);
    expect(pushed).toBe(51); // 畫幾張就交幾張，一張都不漏
    r.finish(); await settle(r);
    expect(r.videos[0]).toMatchObject({ setNo: 1, label: '第 1 組整組', ms: 5000, hasImage: true, cut: null, saved: false });
    expect(r.videos[0].blob.type).toBe('video/mp4');
    expect([r.unsaved, r.why]).toEqual([1, null]);
  });

  it('「存影片」的說明：最近一組沒留下、清單裡有前一組的，要說清楚', async () => {
    const r = new SetRecorder();
    expect(r.note()).toContain('打開「錄下整組」'); // 什麼都沒錄過
    r.begin(1); feed(r, 0, 5000); r.finish(); await settle(r);
    expect(r.note()).toBeNull(); // 剛做完的就在清單裡
    r.begin(2); feed(r, 9000, 200); r.finish(); await settle(r);
    expect(r.videos.map((v) => v.setNo)).toEqual([1]);
    expect(r.note()).toBe('這一組錄到的太短，沒有留下整組的影片。清單裡的整組影片是前幾組的。');
    r.begin(3); feed(r, 20000, 5000); r.finish(); await settle(r);
    expect(r.note()).toBeNull();
    r.dropImages();
    expect([r.videos.length, r.note()]).toEqual([0, '打開「只看骨架」之前錄的影片已經丟掉。']);
  });

  it('暫停的時間不算、不錄；繼續後接著錄同一支', async () => {
    const r = new SetRecorder();
    r.begin(1); feed(r, 0, 2000); r.idle(); r.idle();
    feed(r, 60_000, 2000); r.finish(); await settle(r);
    expect(recs[0].log).toEqual(['start', 'pause', 'resume', 'stop']);
    expect(r.videos[0].ms).toBe(4000);
  });

  it('錄滿時間就停，前面的留著，之後的畫面不再收', async () => {
    const r = new SetRecorder();
    r.begin(1); feed(r, 0, MAX_SET_MS + 5000);
    expect([r.active, r.recording]).toEqual([true, false]);
    r.finish(); await settle(r);
    expect(recs).toHaveLength(1);
    expect(r.videos[0]).toMatchObject({ ms: MAX_SET_MS, cut: 'limit' });
  });

  it('做到一半手機轉向：錄到轉向之前；解析度變小但比例一樣，照樣錄', async () => {
    const r = new SetRecorder();
    r.begin(1); feed(r, 0, 1000); feed(r, 1100, 1000, { w: 640, h: 360 });
    expect(r.recording).toBe(true);
    feed(r, 2200, 1000, { w: 720, h: 1280 });
    expect(r.recording).toBe(false);
    r.finish(); await settle(r);
    expect(r.videos[0].cut).toBe('rotate');
  });

  it('重來這組：丟掉，不會跑進清單；換人：連剛收尾的也不會再冒出來', async () => {
    const r = new SetRecorder();
    r.begin(1); feed(r, 0, 3000); r.begin(1); feed(r, 5000, 1000); r.finish(); await settle(r);
    expect(r.videos.map((v) => v.ms)).toEqual([1000]);
    r.begin(2); feed(r, 9000, 3000); r.finish(); r.clear(); // 還在收尾就換人
    await new Promise((f) => setTimeout(f, 5));
    expect([r.videos, r.why]).toEqual([[], null]);
    expect([canvas.width, canvas.height]).toEqual([0, 0]); // 錄影畫布上的最後一張也塗掉
  });

  it('錄滿之後才重來：前一次錄滿的那支也不會留下', async () => {
    const r = new SetRecorder();
    r.begin(1); feed(r, 0, MAX_SET_MS + 1000); await new Promise((f) => setTimeout(f, 5));
    r.discard(); await new Promise((f) => setTimeout(f, 5));
    expect(r.videos).toEqual([]);
  });

  it('開「只看骨架」：有影像的都丟掉，正在錄的從現在重新錄（只有骨架）', async () => {
    const r = new SetRecorder();
    r.begin(1); feed(r, 0, 2000); r.finish(); await settle(r);
    r.begin(2); feed(r, 3000, 2000); r.dropImages();
    expect(r.videos).toEqual([]);
    expect(r.why).toBe('skeleton');
    feed(r, 6000, 1000, { skeleton: true }); r.finish(); await settle(r);
    expect(r.videos).toHaveLength(1);
    expect(r.videos[0]).toMatchObject({ setNo: 2, ms: 1000, hasImage: false });
    r.dropImages();
    expect(r.videos).toHaveLength(1); // 只有骨架的可以留
  });

  it('只留最近幾組；同一組重錄就換掉', async () => {
    const r = new SetRecorder();
    for (const n of [1, 2, 2, 3, 4]) { r.begin(n); feed(r, n * 1e5, 1000); r.finish(); await settle(r); }
    expect(r.videos.map((v) => v.setNo)).toEqual([2, 3, 4]);
    expect(r.videos).toHaveLength(MAX_SET_VIDEOS);
  });

  it('系統中途把錄影停掉：留下已經錄到的，並說明', async () => {
    const r = new SetRecorder();
    r.begin(1); feed(r, 0, 2000); recs[0].stop(); await new Promise((f) => setTimeout(f, 5));
    expect(r.recording).toBe(false);
    r.finish(); await settle(r);
    expect(r.videos[0].cut).toBe('stopped');
  });

  it('瀏覽器不能錄：什麼都不做，練習照常', () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const r = new SetRecorder();
    expect(videoType()).toBeNull();
    r.begin(1); feed(r, 0, 1000);
    expect([r.active, r.videos.length]).toEqual([false, 0]);
  });

  it('錄影機開不起來：練習照常，之後說「沒有錄成」', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('MediaRecorder', class { static isTypeSupported = () => true; constructor() { throw new Error('busy'); } });
    const r = new SetRecorder();
    r.begin(1); feed(r, 0, 1000); r.finish();
    expect([r.active, r.videos.length, r.why]).toEqual([false, 0, 'failed']);
  });

  it('沒有留下影片的說明：不會叫人去打開已經打開的「錄下整組」', () => {
    for (const t of Object.values(NO_VIDEO)) expect(t).not.toMatch(/打開「錄下整組」/);
  });
});

describe('影片大小與檔名', () => {
  it('長邊最多 1280、寬高是偶數、比例不變；小的不放大', () => {
    expect(videoSize(1920, 1080)).toEqual({ w: 1280, h: 720 });
    expect(videoSize(1080, 1920)).toEqual({ w: 720, h: 1280 });
    expect(videoSize(640, 360)).toEqual({ w: 640, h: 360 });
    const s = videoSize(853, 481);
    expect([s.w % 2, s.h % 2]).toEqual([0, 0]);
  });
  it('檔名：動作、代號、哪一段、時間；檔名不能用的字拿掉', () => {
    const at = new Date(2026, 11, 22, 9, 5);
    expect(videoName({ action: '深蹲', who: '3號', label: '第 1 組整組', at })).toBe('PE-MOTION_深蹲_3號_第1組整組_20261222-0905');
    expect(videoName({ action: '投籃（罰球）', who: '../a:b*?"<>|', label: 'x', at })).toBe('PE-MOTION_投籃（罰球）_ab_x_20261222-0905');
    expect(videoName({ action: '深蹲', who: '...', label: 'x', at })).toBe('PE-MOTION_深蹲_x_20261222-0905');
  });
  it('副檔名跟著實際的格式', () => { expect(extOf('video/mp4')).toBe('mp4'); expect(extOf('video/webm')).toBe('webm'); });
});

describe('畫布變成影片串流', () => {
  const cv = (requestFrame?: () => void) => {
    const asked: number[] = [], stopped: number[] = [];
    return { asked, stopped, el: { captureStream: (fps: number) => { asked.push(fps); const t = { stop: () => { stopped.push(fps); }, requestFrame }; return { getTracks: () => [t], getVideoTracks: () => [t] }; } } as unknown as HTMLCanvasElement };
  };
  it('能一張一張交就自己交', () => {
    let n = 0; const c = cv(() => { n++; });
    const { push } = canvasStream(c.el); push(); push();
    expect(n).toBe(2);
    expect(c.asked).toEqual([0]);
  });
  it('不能的瀏覽器（Firefox）改成定時抓，不會出錯', () => {
    const c = cv(undefined);
    const { push } = canvasStream(c.el);
    expect(push).not.toThrow();
    expect(c.asked).toEqual([0, 30]);
    expect(c.stopped).toEqual([0]); // 用不到的那一條關掉
  });
});
