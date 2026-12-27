#!/bin/sh
# 負責：把大的測試影片重新壓到 1 MB 以下，直接換掉 dev/videos 裡的檔案。只給 GitHub 的檢查用（.github/workflows/security.yml），自己的電腦不要跑。
# 為什麼：Linux 版 WebKit 播 App 收到的影片檔（blob:）時，大一點的常常播不了，原因是它跳到檔尾讀資料時會斷掉，和 App 無關。
# 2026-12-27 在 GitHub 的電腦上各播 20 次：3 MB 和 6 MB 的成功 5～15 次，剪到 1 MB 以下的 40 次都成功；換播放設定、去掉聲音都沒有用。
# 長度、畫面大小、每一張的時間都不變；聲音拿掉（測試用不到）。
set -eu
cd "$(dirname "$0")/../dev/videos"
tmp=$(mktemp -d)
for f in *.webm; do
  [ "$(wc -c < "$f")" -gt 1200000 ] || continue
  seconds=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
  rate=$(awk "BEGIN { print int(880000 * 8 / $seconds) }")
  ffmpeg -v error -y -i "$f" -an -fps_mode passthrough -c:v libvpx-vp9 -row-mt 1 -b:v "$rate" -pass 1 -passlogfile "$tmp/log" -f null /dev/null
  ffmpeg -v error -y -i "$f" -an -fps_mode passthrough -c:v libvpx-vp9 -row-mt 1 -b:v "$rate" -pass 2 -passlogfile "$tmp/log" "$tmp/$f"
  size=$(wc -c < "$tmp/$f")
  [ "$size" -lt 1000000 ] || { echo "$f 壓完還有 $size 位元組，太大"; exit 1; }
  echo "$f：$(wc -c < "$f") → $size 位元組，$seconds 秒"
  mv "$tmp/$f" "$f"
done
rm -rf "$tmp"
