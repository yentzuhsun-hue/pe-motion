# 真人影片的關鍵點

每個檔案是 `dev/videos/` 同名影片逐幀跑姿態模型（lite）得到的 33 個關鍵點座標與可見度，**沒有任何影像**。
用途：改規則時離線重跑同一批資料（`src/rules/realVideo.test.ts`），結果可以比對。影片的來源、作者與授權見 `dev/videos/SOURCES.md`。

重新產生：開著 `npm run dev`，執行 `node scripts/dump-poses.mjs [檔名片段]`。

格式（gzip JSON）：`frames[i] = [毫秒, 33×(x,y,z) 世界座標（公釐）, 33×(x,y) 畫面座標（×10000）, 33×可見度（×100）]`；看不到人的那一幀只有時間。

## 同一支影片重播的關鍵點

`bsb_ryu_480p.webm.rerun-*.json.gz`：同一支投球影片，2026-12-07 評估 MediaPipe 1.3.0 時用 `scripts/dump-poses.mjs` 正常播放重跑的結果（方法見 `docs/MEDIAPIPE-1.3.0.md`）。播放時每次抓到的幀不一樣，關鍵點也跟著小幅不同。

| 檔案 | MediaPipe tasks-vision | 幀數 |
| --- | --- | ---: |
| `rerun-123a`、`rerun-123b` | 1.2.3（網站現在用的） | 374、411 |
| `rerun-130`、`rerun-130c` | 1.3.0 | 336、409 |

用途：深蹲規則 2.0.1 會隨抓幀不同，偶爾把這支投球算成 1–2 次深蹲。真人影片回歸測試用這 4 份加上原本那份，共 5 份 × 6 種抽幀，確認不會再發生。都是真人影片跑出來的，不是合成資料。
