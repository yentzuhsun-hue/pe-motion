# 真人影片的關鍵點

每個檔案是 `dev/videos/` 同名影片逐幀跑姿態模型（lite）得到的 33 個關鍵點座標與可見度，**沒有任何影像**。
用途：改規則時離線重跑同一批資料（`src/rules/realVideo.test.ts`），結果可以比對。影片的來源、作者與授權見 `dev/videos/SOURCES.md`。

重新產生：開著 `npm run dev`，執行 `node scripts/dump-poses.mjs [檔名片段]`。

格式（gzip JSON）：`frames[i] = [毫秒, 33×(x,y,z) 世界座標（公釐）, 33×(x,y) 畫面座標（×10000）, 33×可見度（×100）]`；看不到人的那一幀只有時間。
