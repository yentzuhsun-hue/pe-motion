// 驗證：送進模型的畫面大小要是真的。處理器模式先畫成 videoWidth × videoHeight 的圖（Chrome 縮小鏡頭畫面時，貼圖還是原本的大小）；
// 顯示卡模式直接用影片；停止相機、釋放模型後不留最後一張畫面。真的錯位要在瀏覽器裡才看得到：e2e/camera.spec.ts「做到一半鏡頭畫面變小」。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../config';
import { PoseTracker } from './landmarker';

type Canvas = { width: number; height: number; drawn: unknown[][]; getContext: () => unknown };
const canvases: Canvas[] = [];
function setup(delegate: 'GPU' | 'CPU') {
  canvases.length = 0;
  vi.stubGlobal('document', { createElement: () => {
    const c: Canvas = { width: 300, height: 150, drawn: [], getContext: () => ({ drawImage: (...a: unknown[]) => { c.drawn.push(a); }, fillRect: () => { /* 不用畫 */ } }) };
    canvases.push(c); return c;
  } });
  const seen: { input: unknown; w: number; h: number }[] = [];
  const t = new PoseTracker(CONFIG.smoothing);
  t.delegate = delegate;
  (t as unknown as { landmarker: unknown }).landmarker = { detectForVideo: (input: Canvas) => { seen.push({ input, w: input.width, h: input.height }); return { landmarks: [], worldLandmarks: [] }; }, close: () => { /* 沒有東西要關 */ } };
  const video = { readyState: 4, currentTime: 0, videoWidth: 720, videoHeight: 1280 };
  const next = () => { video.currentTime += 0.1; return t.detect(video as unknown as HTMLVideoElement, video.currentTime * 1000); };
  return { t, video, seen, next };
}
afterEach(() => vi.unstubAllGlobals());

describe('送進模型的畫面', () => {
  it('處理器模式：畫成標示的大小再送；鏡頭中途變小，圖也跟著變小', () => {
    const { video, seen, next } = setup('CPU');
    next();
    expect(seen[0]).toMatchObject({ input: canvases[0], w: 720, h: 1280 });
    expect(canvases[0].drawn[0]).toEqual([video, 0, 0, 720, 1280]); // 整張畫面，不是一角
    video.videoWidth = 360; video.videoHeight = 640;
    next();
    expect(seen[1]).toMatchObject({ w: 360, h: 640 });
    expect(canvases[0].drawn[1]).toEqual([video, 0, 0, 360, 640]);
    expect(canvases).toHaveLength(1); // 同一張畫布重複用，不會越開越多
  });
  it('顯示卡模式：直接送影片，不多畫一次', () => {
    const { video, seen, next } = setup('GPU');
    next();
    expect(seen[0].input).toBe(video);
    expect(canvases).toHaveLength(0);
  });
  it('停止相機、釋放模型：畫布裡的最後一張畫面清掉', () => {
    for (const stop of ['blank', 'close'] as const) {
      const { t, next } = setup('CPU');
      next();
      t[stop]();
      expect([canvases[0].width, canvases[0].height], stop).toEqual([0, 0]);
    }
  });
});

describe('先暖機（開相機前用空白圖跑第一次）', () => {
  const ready = (t: PoseTracker) => { t.stage = 'first'; return t; };
  it('跑一次就好，記下花了多久；之後第一張真的畫面照樣分析', () => {
    const { t, seen, next } = setup('CPU');
    ready(t).warm();
    expect(seen).toHaveLength(1);
    expect([seen[0].w, seen[0].h]).toEqual([64, 64]); // 空白小圖，不是鏡頭畫面
    expect(t.stage).toBe('ready');
    expect(t.timings.first).toBeGreaterThanOrEqual(0);
    t.warm();
    expect(seen).toHaveLength(1);
    expect(next()).not.toBe('same');
    expect(seen[1]).toMatchObject({ w: 720, h: 1280 });
  });
  it('還沒載入好、顯示卡被收走、跑到一半出錯：不當成準備好了', () => {
    const a = setup('CPU').t; a.stage = 'init'; a.warm(); expect(a.stage).toBe('init');
    const b = ready(setup('GPU').t); b.contextLost = true; b.warm(); expect(b.stage).toBe('first');
    const c = ready(setup('GPU').t);
    (c as unknown as { landmarker: unknown }).landmarker = { detectForVideo: () => { throw new Error('lost'); }, close: () => {} };
    c.warm(); expect(c.stage).toBe('first'); expect(c.timings.first).toBeUndefined();
  });
});
