// 負責：給主執行緒與背景執行緒共用的 MediaPipe 載入方式——
//   載入程式（emscripten 的 js）打包進自己的程式碼，不從外面載入 script；WASM 先核對 SHA-256，再用 blob 網址交給它。
// 不負責：模型（呼叫的人用 loadVerified 拿到內容，以 modelAssetBuffer 傳入）。
import { loadVerified, type OnBytes } from './assets';

type Factory = (m?: object) => Promise<object>;
export const WASM = 'mediapipe/wasm/vision_wasm_module_internal.wasm';
let wasmUrl: Promise<string> | null = null;

/** MediaPipe 每建立一次就會把 ModuleFactory 用掉，所以每次建立之前都要呼叫 */
export async function prepareVision(base: string, onBytes?: OnBytes): Promise<{ wasmLoaderPath: string; wasmBinaryPath: string }> {
  wasmUrl ??= loadVerified(WASM, base, onBytes).then((b) => URL.createObjectURL(new Blob([b], { type: 'application/wasm' })));
  let wasmBinaryPath: string;
  try { wasmBinaryPath = await wasmUrl; } catch (e) { wasmUrl = null; throw e; } // 下次再試
  const m = (await import('@mediapipe/tasks-vision/vision_wasm_module_internal.js')) as unknown as { default: Factory };
  (globalThis as unknown as { ModuleFactory?: Factory }).ModuleFactory = m.default;
  return { wasmLoaderPath: '', wasmBinaryPath }; // 空字串：MediaPipe 就不會自己去載入 script
}
