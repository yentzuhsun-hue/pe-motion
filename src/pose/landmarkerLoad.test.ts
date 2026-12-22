// 驗證：分析引擎的載入順序（MediaPipe 和下載都換成假的）。模型和引擎同時下載、進度合在一起算；中途關掉就不留；
// 顯示卡資源在背景被收走不記成「顯示卡出問題」。真的瀏覽器裡：e2e/loading.spec.ts。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ model: null as null | { ok: (v: Uint8Array) => void; note: (n: number) => void }, wasm: null as null | { ok: () => void; note?: (n: number) => void }, closed: 0, failures: 0 }));
vi.mock('../security/assets', () => ({
  assetBytes: (p: string) => (p.endsWith('.task') ? 100 : 300),
  loadVerified: (_p: string, _b: string, note: (n: number) => void) => new Promise<Uint8Array>((ok) => { h.model = { ok, note }; }),
}));
vi.mock('../security/vision', () => ({ WASM: 'x.wasm', prepareVision: (_b: string, note?: (n: number) => void) => (note ? new Promise<unknown>((ok) => { h.wasm = { ok: () => ok({}), note }; }) : Promise.resolve({})) }));
vi.mock('@mediapipe/tasks-vision', () => ({ PoseLandmarker: { createFromOptions: async () => ({ close: () => { h.closed++; }, detectForVideo: () => ({ landmarks: [], worldLandmarks: [] }) }) } }));
vi.mock('./device', async (orig) => ({ ...(await orig<object>()), noteGpuFailure: () => { h.failures++; } }));
import { CONFIG } from '../config';
import { PoseTracker } from './landmarker';

const canvases: EventTarget[] = [], doc = { visibilityState: 'visible', baseURI: 'http://localhost/', createElement: () => { const c = Object.assign(new EventTarget(), { width: 1, height: 1, getContext: () => null }); canvases.push(c); return c; } };
beforeEach(() => { Object.assign(h, { model: null, wasm: null, closed: 0, failures: 0 }); canvases.length = 0; doc.visibilityState = 'visible'; vi.stubGlobal('document', doc); });
afterEach(() => vi.unstubAllGlobals());
const start = () => { const t = new PoseTracker(CONFIG.smoothing), stages: string[] = [], pct: number[] = []; t.onStage = (s) => stages.push(s); t.onProgress = (p) => pct.push(p); return { t, stages, pct, done: t.load('lite', 1, 'GPU') }; };

describe('載入分析引擎', () => {
  it('模型和引擎同時開始下載；進度合在一起，只會往前；兩個都到了才啟動', async () => {
    const { t, stages, pct, done } = start();
    expect(h.model && h.wasm, '兩個都已經開始').toBeTruthy();
    h.model!.note(50); h.wasm!.note!(150); h.wasm!.note!(120); h.model!.note(100);
    expect(pct).toEqual([0.125, 0.5, 0.5, 0.625]);
    h.model!.ok(new Uint8Array(4)); await Promise.resolve();
    expect(stages.at(-1)).toBe('model');
    h.wasm!.ok(); await done;
    expect(t.progress).toBe(1);
    expect(stages.slice(-2)).toEqual(['init', 'first']);
    expect(t.loaded).toBe(true);
  });
  it('下載到一半關掉：晚到的引擎直接釋放，不留著', async () => {
    const { t, done } = start();
    t.close(); h.model!.ok(new Uint8Array(4)); h.wasm!.ok(); await done;
    expect(t.loaded).toBe(false);
    expect(h.closed).toBe(1);
  });
  it('顯示卡資源被收走：看著網頁時記一次；在背景時不記，但兩種都要重新載入', async () => {
    for (const [view, n] of [['hidden', 0], ['visible', 1]] as const) {
      const { t, done } = start(); h.model!.ok(new Uint8Array(4)); h.wasm!.ok(); await done;
      doc.visibilityState = view;
      canvases.at(-1)!.dispatchEvent(new Event('webglcontextlost'));
      expect([h.failures, t.contextLost], view).toEqual([n, true]);
      doc.visibilityState = 'visible';
    }
  });
});
