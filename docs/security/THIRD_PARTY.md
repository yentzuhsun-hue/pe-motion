# 第三方軟體與授權

> 由 `npm run sbom` 產生（PE MOTION 0.13.0）。機器可讀的完整清單：[sbom.cdx.json](sbom.cdx.json)（CycloneDX 1.5）。

## 會交付到使用者瀏覽器的

| 套件 | 版本 | 授權 |
| --- | --- | --- |
| @mediapipe/tasks-vision | 1.2.3 | Apache-2.0 |

| 模型與 WASM | 版本 | 大小 | 授權 | SHA-256 | 來源 |
| --- | --- | --- | --- | --- | --- |
| MediaPipe Pose Landmarker (lite, float16) | 1 | 5.5 MB | Apache-2.0 | `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` | [固定版本網址](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) |
| MediaPipe Pose Landmarker (full, float16) | 1 | 9.0 MB | Apache-2.0 | `5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1` | [固定版本網址](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task) |
| EfficientDet-Lite0 (int8, COCO) | 1 | 4.4 MB | Apache-2.0 | `0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb` | [固定版本網址](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite) |
| MediaPipe Hand Landmarker (full, float16) | 1 | 7.5 MB | Apache-2.0 | `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1` | [固定版本網址](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) |
| MediaPipe Tasks Vision WASM runtime | 1.2.3 | 14.0 MB | Apache-2.0 | `a269e84b12aefc93c9d6a4d62b01f41e5434a9fa941533bb8e75b1e3d1669e46` | npm 套件 @mediapipe/tasks-vision 1.2.3 |

模型的授權依 Google 的說明頁與模型卡；使用前請自行確認最新條款。MediaPipe 套件內建把使用統計送到 Google 的功能，本專案用 CSP 擋掉（見 docs/NETWORK.md）。

## 只在開發、測試、建置時使用（不會交付）

共 90 個套件：MIT 48 個、Apache-2.0 26 個、MPL-2.0 14 個、ISC 1 個、BSD-3-Clause 1 個。直接使用的：@axe-core/playwright 4.14.1、@playwright/test 1.65.2、@types/node 26.6.11、typescript 7.0.2、vite 8.4.1、vitest 5.1.2。

## 測試資料

`dev/poses/` 是公開影片的關鍵點（沒有影像），影片作者與授權見 [dev/videos/SOURCES.md](../../dev/videos/SOURCES.md)。
