// 負責：把 MediaPipe 的 wasm、Pose Landmarker 與球體偵測模型放到 public/ 下本地託管。
// 不負責：任何執行期邏輯。只需在安裝後、上課前（有網路時）跑一次：npm run setup:models
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = join(root, 'public/mediapipe/wasm');
const modelDst = join(root, 'public/models');

mkdirSync(wasmDst, { recursive: true });
mkdirSync(modelDst, { recursive: true });
cpSync(wasmSrc, wasmDst, { recursive: true });
console.log('wasm 已複製到 public/mediapipe/wasm');

const base = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker';
for (const v of ['lite', 'full']) {
  const out = join(modelDst, `pose_landmarker_${v}.task`);
  if (existsSync(out)) { console.log(`已存在：${out}`); continue; }
  const url = `${base}/pose_landmarker_${v}/float16/latest/pose_landmarker_${v}.task`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下載失敗 ${url}: ${res.status}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log(`已下載 ${v} 模型`);
}

// 球體偵測（舉球高度、運球高度）：MediaPipe Object Detector 的 EfficientDet-Lite0（Apache-2.0，COCO 的 sports ball 類別）
{
  const out = join(modelDst, 'efficientdet_lite0.tflite');
  if (existsSync(out)) console.log(`已存在：${out}`);
  else {
    const url = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';
    const res = await fetch(url);
    if (!res.ok) throw new Error(`下載失敗 ${url}: ${res.status}`);
    writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    console.log('已下載球體偵測模型');
  }
}
