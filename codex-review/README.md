# Codex 審查專區

這個資料夾是給 Codex（或其他 AI 審查者）用的。**審查只在這裡寫結果，不改程式、不推送、不部署。** 要修的地方寫在報告的「建議修正」，由專案擁有者決定要不要改、誰來改。

| 檔案 | 做什麼 |
| --- | --- |
| 這一份 | 審什麼、先讀什麼、規則、怎麼跑測試、已知不用再報的 |
| [TEMPLATE.md](TEMPLATE.md) | 報告格式，複製一份來寫 |
| [reports/](reports/) | 一次審查一份報告 |
| [STATUS.md](STATUS.md) | 每一項發現的處理狀態（審查者新增，擁有者或 Claude 回填） |

## 系統是什麼

PE MOTION：給**高中體育課**用的即時動作分析回饋網頁。學生在鏡頭前做動作，畫面疊出骨架、數次數、給一句修正提示。純前端（Vite＋TypeScript＋MediaPipe Pose），沒有後端，正式網站在 GitHub Pages。

核心承諾（審查時用這幾條當標準）：

1. 影像和骨架座標**只在裝置上計算**，不上傳、不自動存影片、不辨識身分。使用者自己按「存影片」才會變成檔案，或用系統的分享選單交給他選的 App。
2. 報告只用座號或暱稱，不存真實姓名，不比較體型或體重。
3. 結果是學習參考，**不是評分依據**；看不清楚就說「無法判定」，不猜、不糾正。
4. 學生看得到的字不出現「推估」「信心」「偵測失敗」。
5. 沒有證據不說「安全」「準確」「有科學效度」。

## 開始之前

1. 記下你審的是哪一版：`git rev-parse --short HEAD`，以及 `package.json` 的 `version`。報告第一行要寫。
2. 先讀這幾份，裡面已經寫了做過的檢查和已知問題：
   - [README.md](../README.md)：怎麼用、已知限制
   - [AUDIT.md](../AUDIT.md)：每一版做了什麼、測試結果、**第 10 節潛在風險、第 11 節還沒驗證的**
   - [SECURITY.md](../SECURITY.md)、[THREAT_MODEL.md](../THREAT_MODEL.md)、[PRIVACY.md](../PRIVACY.md)
   - [docs/RULES.md](../docs/RULES.md)（每個動作的門檻與依據）、[docs/VALIDATION-v0.4.md](../docs/VALIDATION-v0.4.md)（驗證只有開發集）

## 請優先看

| 重點 | 要找什麼 | 從哪裡看起 |
| --- | --- | --- |
| 隱私與資料外流 | 影像、座標、班級座號有沒有任何路徑離開裝置（網路、網址、console、匯出檔、儲存空間留太久） | `src/ui/report.ts`、`src/ui/csv.ts`、`src/ui/settings.ts`、`src/offline/sw.template.js`、`index.html` 的 CSP、`deploy/_headers` |
| 資安 | XSS、CSV 公式注入、匯入規則檔（原型污染、塞爆）、Service Worker 快取被換掉、Trusted Types | `src/ui/html.ts`、`src/rules/ruleSchema.ts`、`src/rules/registry.ts`、`src/security/` |
| 學生看得到的文字 | 對象是高中生：用語不幼稚也不嚇人；不評論身體；不把外觀說成已確認的結果（例如出力、受傷風險）；禁用字 | `src/actions/*.json` 的 `label`、`cue`、`praise`，`src/coach/coach.ts`、`src/ui/help.ts` |
| 判定邏輯 | 計次會不會多算或漏算；看不清楚時有沒有正確變成「無法判定」；換人、換動作後狀態有沒有清乾淨 | `src/rules/engine.ts`、`trial.ts`、`verdict.ts`、`score.ts`、`metrics.ts`、`src/kinematics/` |
| 相機與換人 | 相機停不掉、前一位學生的影像留到下一位、離開頁面沒釋放 | `src/capture/camera.ts`、`src/ui/app.ts`、`src/ui/flow.ts` |
| 文件說過頭 | 文件或畫面宣稱了沒有證據支持的事 | 根目錄的 `.md`、`docs/` |

## 規則（一定要遵守）

- **只在 `codex-review/` 裡新增或修改檔案。** 不改其他任何檔案，包括測試和文件。
- **不推送到 `main`、不動 `gh-pages`、不部署、不合併 PR、不改正式網址。** 要提交的話，只提交 `codex-review/` 裡的檔案，而且要專案擁有者同意才推送。
- **不打開真的相機或麥克風。** 瀏覽器測試用 Playwright 的假鏡頭或測試影片。
- **不把學生資料、影像送到任何外部服務**，包括線上掃描、貼到別的網站。報告裡也不放影像、真實姓名、金鑰或權杖。
- 不執行 `npm audit fix --force`，不升級或新增套件。
- **不用名稱比對結束程序**（`pkill node`、`killall Chrome` 之類）。同一台電腦上可能有別的工作也在跑 Playwright；只結束你自己開的程序（記下 PID）。
- 不新增運動項目。
- 不要用模擬資料冒充真人測試；模擬瀏覽器、模擬手機尺寸不等於實機；規則測試通過不等於判定是準的。
- 用繁體中文寫。

## 怎麼跑（需要時）

建議在**自己的一份 clone 或 git worktree** 裡跑，不要和別人共用同一個資料夾的 `dist/`。

```bash
npm ci                    # .npmrc 已設定不跑套件的安裝腳本
npm run setup:models      # 照 assets.lock.json 準備模型與 wasm，大小和 SHA-256 不符就丟掉（約 34 MB）
npm run typecheck
npm test                  # 電腦很忙時可能逾時，可改用 npx vitest run --testTimeout=60000
npm run build
E2E_PORT=4273 npx playwright test --project=chrome   # 換一個埠，避免和別人的測試伺服器撞在一起
```

- `--project=chrome` 用電腦上已安裝的 Chrome；WebKit 要先 `npx playwright install webkit`。
- 測試影片（`dev/videos/`）不在版本庫裡，需要影片的測試會自動略過，GitHub CI 也一樣。
- 跑完瀏覽器測試後，`docs/audit/` 的截圖會被重新產生，**不要提交**：`git checkout -- docs/audit/`。

## 已知、不用再報的

下面這些已經記在 AUDIT，除非你有**新的證據**（例如找到可以實際利用的方法、或影響比寫的更大），否則不用再報：

- 正式網站在 GitHub Pages，**不能設 HTTP 標頭**（沒有 `frame-ancestors`、Permissions-Policy）；Cloudflare 的設定已備好、還沒部署。
- 同一個 `github.io` 網域的其他專案讀得到這個網站的 localStorage。
- 課堂鎖定的 PIN 是防誤觸，**不是身分驗證**；會用開發者工具的學生改得掉本機紀錄（THREAT_MODEL T14）。
- 系統擋不了別人拍螢幕（T21）。
- CodeQL 之前的 8 項（#8、#11、#13、#15、#17～#20）：判斷是誤報或風險已處理，2026-12-12 已附理由關閉，理由在 AUDIT 第 4 節。要重報請附新的證據。
- Dependabot 提醒 #1（`glob`）：來自 MoveNet 實驗，2026-12-12 已把 `experiments/movenet` 移除（結論在 [docs/GPU.md](../docs/GPU.md)），推送後 GitHub 自動標成已修正。
- MediaPipe 1.3.0：評估後先不升級，PR #2 已附理由關閉（[docs/MEDIAPIPE-1.3.0.md](../docs/MEDIAPIPE-1.3.0.md)）。
- Intel Mac 上偶爾顯示卡當掉（[docs/GPU.md](../docs/GPU.md)）；CI 的 Linux 版 WebKit 略過 2 項要畫面的相機測試。
- 沒有任何高中生、實際課堂、實機的測試；門檻多半是教學慣例的初值；驗證只有開發集。

## 寫報告

1. 複製 [TEMPLATE.md](TEMPLATE.md) 到 `reports/`，檔名 `年-月-日-主題.md`，例如 `reports/2026-12-11-隱私.md`。
2. 每一項發現一個編號：`CX-年月日-序號`，例如 `CX-20261211-01`。
3. 在 [STATUS.md](STATUS.md) 的表格加一列，狀態寫「待處理」。
4. 沒有發現問題的範圍也寫下來（「看了哪些、沒找到問題」），這也是結果。

**嚴重度**

| 等級 | 意思 |
| --- | --- |
| 高 | 學生影像或資料可能外流、可以執行任意程式、上課中會讓紀錄不見，或學生會看到傷人或錯誤的回饋 |
| 中 | 要特定條件才會發生，或影響有限，但應該修 |
| 低 | 小問題、邊界情況 |
| 建議 | 不是錯誤：可讀性、測試缺口、文件寫法 |

每一項都要有**怎麼重現**（步驟、輸入，或一個會失敗的測試）。說不出怎麼重現的，標「可能」，不要寫成確定。
