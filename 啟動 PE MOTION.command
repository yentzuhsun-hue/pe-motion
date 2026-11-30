#!/bin/bash
# 雙擊即可啟動：用 Mac 內建的 Python 在本機開伺服器，並打開瀏覽器。關掉這個視窗就會停止。
cd "$(dirname "$0")/dist" || { echo "找不到 dist 資料夾，請先執行 npm run build"; read -r; exit 1; }
PORT=5173
( sleep 1; open "http://localhost:$PORT" ) &
echo "PE MOTION 已啟動：http://localhost:$PORT （關閉此視窗即停止）"
python3 -m http.server "$PORT" --bind 127.0.0.1
