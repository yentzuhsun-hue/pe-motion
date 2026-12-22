// 負責：啟動前的裝置能力檢查（不載入模型就能知道的事）、這台裝置的顯示卡紀錄、分析引擎的階段名稱。
// 為什麼要有：開發用的 Intel Mac 在「第一次推論」時顯示卡偶爾逾時（AUDIT.md 第 7 節），之後 Chrome 封鎖 WebGL 約 2 分鐘。
//   事先知道這台裝置的狀況，就能一開始用輕量模式，而不是每次上課都卡一次。
// 重要的事實（實測，見 docs/GPU.md）：這一版 MediaPipe 的 CPU 模式，畫面送進模型仍然要經過 WebGL；
//   沒有 WebGL 時 CPU 模式也不能用。所以「輕量模式」不是「不用顯示卡」，只是讓顯示卡做的事少很多。
// 隱私：顯示卡名稱只在這台裝置的畫面上顯示，不存、不送出。紀錄只有次數與時間，沒有任何學生資料。
// 不負責：載入模型與推論（landmarker.ts）、畫面（ui/、diag/）。

export type EngineStage = 'idle' | 'model' | 'init' | 'first' | 'ready' | 'lost' | 'failed';
export const STAGE_LABEL: Record<EngineStage, string> = {
  idle: '還沒載入',
  model: '下載並核對檔案',
  init: '準備推論引擎',
  first: '第一次分析畫面',
  ready: '分析中',
  lost: '顯示卡被收走，等待恢復',
  failed: '已停止',
};

/** auto = 平常用顯示卡；這台裝置最近顯示卡出過問題就改用輕量。gpu = 一律顯示卡。light = 一律輕量（CPU 推論、每秒最多 15 次） */
export type EnginePref = 'auto' | 'gpu' | 'light';
export const LIGHT_MAX_FPS = 15;

export interface DeviceRecord {
  /** 顯示卡出問題（context lost、推論出錯、第一次推論太久）的次數 */
  gpuFailures: number;
  lastFailureAt: number;
  /** 最近一次第一次推論花了多久（毫秒）、用的是哪一種 */
  lastFirst?: { ms: number; delegate: 'GPU' | 'CPU'; at: number };
}
const KEY = 'pe-motion.device';
/** 多久以前的顯示卡問題就不再算（瀏覽器、驅動程式可能已經更新） */
export const FAILURE_MEMORY_DAYS = 30;
/** 第一次推論超過這個時間，當成顯示卡不穩（正常的顯示卡實測 0.5–2.5 秒） */
export const SLOW_FIRST_MS = 4000;

const EMPTY: DeviceRecord = { gpuFailures: 0, lastFailureAt: 0 };
const finite = (x: unknown, lo: number, hi: number): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null);

/** localStorage 的內容不能信任：一欄一欄檢查 */
export function readDevice(store: Pick<Storage, 'getItem'> | null = safeStorage()): DeviceRecord {
  try {
    const o = JSON.parse(store?.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const f = o.lastFirst as Record<string, unknown> | undefined;
    const first = f && finite(f.ms, 0, 600_000) !== null && (f.delegate === 'GPU' || f.delegate === 'CPU') && finite(f.at, 0, 4e12) !== null ? { ms: f.ms as number, delegate: f.delegate as 'GPU' | 'CPU', at: f.at as number } : undefined;
    return { gpuFailures: finite(o.gpuFailures, 0, 1000) ?? 0, lastFailureAt: finite(o.lastFailureAt, 0, 4e12) ?? 0, ...(first ? { lastFirst: first } : {}) };
  } catch { return { ...EMPTY }; }
}
function write(d: DeviceRecord, store: Pick<Storage, 'setItem'> | null = safeStorage()): void { try { store?.setItem(KEY, JSON.stringify(d)); } catch { /* 存不進去就算了 */ } }
function safeStorage(): Storage | null { try { return globalThis.localStorage ?? null; } catch { return null; } }

export function noteGpuFailure(now = Date.now()): DeviceRecord {
  const d = readDevice(); d.gpuFailures = Math.min(1000, d.gpuFailures + 1); d.lastFailureAt = now; write(d); return d;
}
export function noteFirstInference(ms: number, delegate: 'GPU' | 'CPU', now = Date.now()): void {
  const d = readDevice(); d.lastFirst = { ms: Math.round(ms), delegate, at: now }; write(d);
}
/** 第一次推論多快以內，可以在練習設定頁就先跑（那時網頁會停一下，太久會像當掉） */
export const QUICK_FIRST_MS = 2500;
/** 這台裝置上次用同一種方式的第一次推論夠快嗎；沒有紀錄（第一次用）就當作不知道 = 不夠快 */
export const quickFirst = (d: DeviceRecord, delegate: 'GPU' | 'CPU'): boolean => !!d.lastFirst && d.lastFirst.delegate === delegate && d.lastFirst.ms < QUICK_FIRST_MS;
export function forgetDevice(): void { try { safeStorage()?.removeItem(KEY); } catch { /* 沒有 */ } }

/** 這台裝置最近顯示卡出過問題嗎 */
export const recentGpuTrouble = (d: DeviceRecord, now = Date.now()): boolean => d.gpuFailures > 0 && now - d.lastFailureAt < FAILURE_MEMORY_DAYS * 86400_000;

/** 依設定與紀錄決定這次用哪一種推論 */
export function chooseDelegate(pref: EnginePref, d: DeviceRecord, now = Date.now()): { delegate: 'GPU' | 'CPU'; light: boolean; why: string } {
  if (pref === 'light') return { delegate: 'CPU', light: true, why: '設定為輕量模式' };
  if (pref === 'gpu') return { delegate: 'GPU', light: false, why: '設定為一律用顯示卡' };
  if (recentGpuTrouble(d, now)) return { delegate: 'CPU', light: true, why: `這台裝置 ${FAILURE_MEMORY_DAYS} 天內顯示卡出過問題，自動改用輕量模式` };
  return { delegate: 'GPU', light: false, why: '自動' };
}

/** 同一次開啟網頁裡，顯示卡出問題的次數。超過上限就不再自動恢復（不無限重試、不自動重新整理） */
export class GpuEpisodes {
  private n = 0;
  constructor(private readonly max: number) {}
  /** 記一次新的「顯示卡出問題」；回傳還可不可以自動恢復 */
  next(): boolean { this.n++; return this.n <= this.max; }
  get count(): number { return this.n; }
}

export interface Capability {
  webgl2: boolean;
  /** 顯示卡名稱（只在畫面上顯示）；拿不到時為 null */
  renderer: string | null;
  software: boolean;
  wasmSimd: boolean;
  cores: number | null;
  memoryGb: number | null;
  offscreen: boolean;
  serviceWorker: boolean;
  warnings: string[];
}

/** WebAssembly SIMD 的最小測試模組（只含一個 v128 指令） */
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

/** 不載入模型就能知道的事。只建立一個 WebGL2 context，看完馬上還回去 */
export function capability(): Capability {
  let webgl2 = false, renderer: string | null = null;
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2');
    if (gl && !gl.isContextLost()) {
      webgl2 = true;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '') || null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch { /* 沒有 */ }
  let wasmSimd = false;
  try { wasmSimd = WebAssembly.validate(SIMD_PROBE); } catch { /* 沒有 */ }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const software = !!renderer && /swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(renderer);
  const cap: Capability = {
    webgl2, renderer, software, wasmSimd,
    cores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    memoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    offscreen: typeof OffscreenCanvas === 'function',
    serviceWorker: 'serviceWorker' in navigator,
    warnings: [],
  };
  cap.warnings = warningsFor(cap, readDevice());
  return cap;
}

export function warningsFor(c: Pick<Capability, 'webgl2' | 'renderer' | 'software' | 'wasmSimd' | 'cores'>, d: DeviceRecord, now = Date.now()): string[] {
  const w: string[] = [];
  if (!c.webgl2) w.push('這個瀏覽器拿不到 WebGL2：姿態分析無法執行。這一版 MediaPipe 連 CPU 模式也需要 WebGL，所以沒有可用的備援，請改用不開相機的「老師觀察記錄」（相機關著的畫面最下面），或換瀏覽器／裝置。');
  if (c.software) w.push('顯示卡是軟體模擬的，分析會很慢（實測每秒約 1 張），不建議上課使用。');
  if (c.renderer && /intel/i.test(c.renderer) && /iris|uhd|hd graphics/i.test(c.renderer)) w.push('Intel 內顯：開發用的 Intel Mac（Iris Plus）在第一次分析時，顯示卡偶爾會逾時、瀏覽器暫停約 2 分鐘。如果遇到，請到「設定」改用輕量模式。');
  if (!c.wasmSimd) w.push('瀏覽器不支援 WebAssembly SIMD，分析可能很慢。');
  if (c.cores !== null && c.cores <= 2) w.push(`處理器只有 ${c.cores} 核，可能跟不上；建議用輕量模式。`);
  if (recentGpuTrouble(d, now)) w.push(`這台裝置最近 ${FAILURE_MEMORY_DAYS} 天內顯示卡出過 ${d.gpuFailures} 次問題，「自動」會改用輕量模式。`);
  return w;
}
