# 部署與標頭

## 目前的正式網站

GitHub Pages：<https://yentzuhsun-hue.github.io/pe-motion/>，`gh-pages` 分支，內容是 `npm run build` 的 `dist/`。

目前是 **v0.20.0**（建置提交 `0a74c9d`）：`gh-pages` 提交 `e1ad2b2`，2026-12-30 傍晚部署（擁有者說「都放」：測試和正式）。上一版是 `gh-pages` 的 `4d11283`：v0.19.0。

**部署到 `gh-pages` 要用 `npm run build`，不要用 `build:cloudflare` 的輸出**：後者多了 `_headers` 和 `404.html`，`404.html` 的「回首頁」連到網域根目錄 `/`，放在 GitHub Pages 的子路徑 `/pe-motion/` 會連錯地方。

**GitHub Pages 不能自訂 HTTP 標頭。** 這造成以下限制，程式沒有辦法補回來：

| 想要的 | 目前 | 說明 |
| --- | --- | --- |
| `Content-Security-Policy` | 部分 | 寫在 `<meta>` 裡，對網頁與背景執行緒有效 |
| `frame-ancestors`（擋 iframe） | **沒有生效** | 規格規定寫在 `<meta>` 會被忽略。程式發現被包住就不啟動，只是減輕 |
| `X-Content-Type-Options: nosniff` | **沒有生效** | 主機有給正確的檔案類型；Service Worker 回應的檔案有加 |
| `Permissions-Policy` | **沒有生效** | 沒有 `<meta>` 寫法。用不到的裝置權限沒有被明確關掉；程式本身不會要求 |
| `Referrer-Policy` | 有 | `<meta name="referrer" content="no-referrer">` |
| HTTPS、HSTS | 有 | GitHub 提供 |
| 獨立的來源（origin） | **沒有** | 和 `yentzuhsun-hue.github.io` 底下其他專案共用儲存空間與相機授權 |

用這個指令可以自己看實際的標頭：

```bash
curl -sI https://yentzuhsun-hue.github.io/pe-motion/
```

## 同網域隔離：建議的作法

瀏覽器用「來源」（協定＋網域＋連接埠）隔離資料，**路徑不算**。`…github.io/pe-motion/` 和 `…github.io/別的專案/` 是同一個來源：另一個網頁讀得到 localStorage 的班級名單、看得到快取、沿用相機授權。現在做的是少存（沒有姓名、會過期）、快取名稱分開；要真的隔離，得換來源。

| 方案 | 隔離 | 能設標頭 | 費用 | 要做什麼 |
| --- | --- | --- | --- | --- |
| A. 留在 GitHub Pages，接自己的子網域（例：`motion.學校網域`） | 有 | 不行 | 網域費，或用學校的 | DNS 加 CNAME，儲存庫設定填自訂網域 |
| **B. Cloudflare Pages 或 Netlify（建議）** | 有，每個專案一個子網域 | **可以** | 免費方案通常夠用 | 連 GitHub 儲存庫，放入 `deploy/_headers` |
| C. 學校自己的伺服器 | 看網域 | 可以 | 看學校 | 用 `deploy/nginx.conf` |
| D. 只用本機版 | 有（`localhost`） | — | 免費 | 每台電腦各自啟動 |

**我的建議是 B。** 一次解決標頭與隔離，網址改成 `pe-motion.pages.dev` 這一類，原網址放一頁轉址說明。第四階段已經把 Cloudflare Pages 的設定、本機測試與搬家流程做好（見下一節），還沒部署。

搬家注意：

- 班級名單、設定、自訂規則、離線檔案**不會跟著過去**（不同來源）。規則可以先匯出再匯入；班級名單要重打一次。
- 使用者要重新允許相機、重新下載離線版。
- 舊網址至少留一個學期，並發布一版會自己移除 Service Worker 的頁面，免得舊版一直被快取提供。

**正式網址沒有更動。** 要不要搬、搬去哪裡由你決定。

## Cloudflare Pages（2026-12-12 測試部署：https://pe-motion.pages.dev/）

2026-12-12：專案擁有者自己登入 Cloudflare、在 GitHub 授權（只給 `pe-motion` 這一個儲存庫），之後由 AI 助手填設定、按部署、做部署後檢查。結果在下面「測試部署紀錄」。
**正式網址沒有更動**：Cloudflare 的 `*.pages.dev` 網址先當測試部署，確認沒問題、擁有者同意後才進行下面的「舊網址搬家」。

### 設定

| 項目 | 值 |
| --- | --- |
| 原始碼 | 照舊放在 GitHub（`yentzuhsun-hue/pe-motion`），Cloudflare 從 GitHub 拉 |
| 建置指令 | `npm ci --ignore-scripts && npm run setup:models && npm run build:cloudflare` |
| 輸出資料夾 | `dist` |
| 環境變數 | `NODE_VERSION`：至少 22.12（`package.json` 的 engines；本機測試用 26.13.1，CI 用 24）。Cloudflare 上設 `24`，實際裝的是 24.22.1（建置紀錄 2026-12-12） |
| 網址路徑（Vite base） | `./`（相對路徑）：同一份 `dist/` 放在網域根目錄（Cloudflare）或子路徑（GitHub Pages `/pe-motion/`）都能用 |
| Service Worker 範圍 | 跟著網址走：Cloudflare 是 `/`，快取名稱 `pe-motion@/|…`；GitHub Pages 是 `/pe-motion/` |
| 標頭 | `npm run build:cloudflare` 把 `deploy/_headers` 放進 `dist/`，並先檢查每一個檔案拿到的標頭 |

`npm run build:cloudflare` 會檢查（`scripts/cloudflare.mjs`）：`_headers` 合乎 Cloudflare 的格式與上限（100 條規則、每行 2,000 字）；網頁、程式、模型、WASM、Service Worker 每一個檔案拿到的安全標頭都和 `deploy/headers.json` 一樣；`/assets/*` 長期快取、其餘 `no-cache`；`sw.js` 內建的標頭（離線、從快取打開時補上的）和主機給的同一份。任何一項不對就不輸出。

### Cloudflare 和 GitHub Pages 不同、已經處理的地方

- **網址會去掉 .html**：Cloudflare 會把 `/diag.html` 轉到 `/diag`、`/index.html` 轉到 `/`。Service Worker 原本下載時一律拒絕轉址，會讓離線版裝不起來；現在只接受「轉到同一個網站範圍內」的轉址（內容照樣核對雜湊），轉到網站外面的仍然拒絕；開沒有 `.html` 的網址時也從快取給。
- **真的能設標頭**：`frame-ancestors 'none'`、`X-Frame-Options`、`nosniff`、`Permissions-Policy`、`Cross-Origin-Opener-Policy` 這些 GitHub Pages 做不到的，在 Cloudflare 會生效。
- **不存在的網址回首頁（狀態 200）**：Cloudflare Pages 找不到 `404.html` 時，把網站當單頁應用，任何不存在的網址都回 `index.html`。2026-12-12 在真的主機上量到：`/models/nope.task`、`/assets/no-such.js` 都回 200、`text/html`（GitHub Pages 回 404）。模型、WASM、離線快取本來就核對完整 SHA-256，拿到網頁不會被當成模型用；但錯誤訊息會變成「檔案不對」而不是「下載不到」。`npm run build:cloudflare` 現在會放一個 `dist/404.html`（沒有程式、只有回首頁連結）。推送後（`021a29c`）在真的主機上量過：`/models/nope.task`、`/assets/no-such.js`、`/no-such-page` 都回 **404**，404 頁一樣帶完整安全標頭。
- Chrome 158 不認得 Permissions-Policy 裡的 `ambient-light-sensor`、`browsing-topics`，會在主控台報錯，已從清單拿掉（這兩項本來就沒有用到）。

### 本機測過什麼（`e2e/headers.spec.ts` 的 Cloudflare 那一項）

用 `scripts/cfheaders.mjs` 照 Cloudflare 文件的比對規則讀 `deploy/_headers`、模擬去掉 `.html` 的轉址，開本機伺服器：

- 每一種檔案（網頁、程式、CSS、WASM、模型）都拿到完整的安全標頭與正確的快取設定。
- 上課畫面、裝置診斷頁沒有任何 CSP、Permissions-Policy、Trusted Types 的錯誤；相機、麥克風、全螢幕被允許，定位、螢幕擷取被關掉（只查政策，**不真的開鏡頭**：測試機是有實體鏡頭的 Mac）。
- Service Worker 從快取給的回應，安全標頭和主機給的完全一樣；斷網後開 `/diag`、`/` 都能用。
- 模型、WASM、背景執行緒、影片分析在有標頭的主機上照常（同一個檔案的第一項）。

**本機沒辦法測的**：真的 Cloudflare 主機（HTTP/2、壓縮、它自己加的標頭）、HTTPS 下的行為（本機是 http，所以只在測試裡拿掉 `upgrade-insecure-requests`）、Safari／iPad。前兩項在 2026-12-12 的測試部署補測了（下一節）；Safari／iPad 實機還沒有。

### 測試部署紀錄（2026-12-12，https://pe-motion.pages.dev/）

部署的是 GitHub 上的 `main`：`282a77f`（v0.4.1，和正式網址同一份程式）。這一節的數字都是**真的 Cloudflare 主機**量的，不是本機模擬。

| 項目 | 結果 | 怎麼量的 |
| --- | --- | --- |
| 建置 | 通過：Node 24.22.1；四個模型與 WASM 的 SHA-256 相符；`tsc`、`vite build` 通過；`_headers` 2 條規則、19 個檔案的標頭檢查通過；上傳 21 個檔案（建置約 13 秒、部署 8 秒） | Cloudflare 的建置紀錄 |
| 安全標頭 | 首頁、診斷頁、`sw.js`、圖示、三個模型、WASM、錄音 worklet、網頁引用的 5 個 JS／CSS，共 14 個路徑：CSP（含 `frame-ancestors 'none'`）、Permissions-Policy、`X-Frame-Options: DENY`、`nosniff`、Referrer-Policy、COOP、CORP、HSTS **和 `deploy/headers.json` 逐字相同**；快取：`assets/` 是 `immutable`，其他 `no-cache` | 逐一抓標頭比對（HTTP/2、HTTPS） |
| 檔案內容 | 姿態模型（lite）與 WASM 的 SHA-256 和本機 `public/` 相同 | 下載後算雜湊 |
| `.html` 轉址 | `/diag.html` → 308 → `/diag`，和本機模擬一樣 | `curl` |
| 瀏覽器測試 | `offline flow analysis devices`：**20 通過、0 失敗**、11 略過（只在本機跑、或只在 WebKit 跑的項目）；離線、上課流程、影片分析、7 種模擬裝置裡的 Chrome 那幾種 | `E2E_URL=https://pe-motion.pages.dev/ npx playwright test --project=chrome offline flow analysis devices` |
| 內建瀏覽器打開 | 顯示 v0.4.1（`282a77f`），沒有 CSP 錯誤。主控台另有兩則：`web-share` 不認得（已知的平台差異，見 `e2e/headers.spec.ts`）、Service Worker 註冊失敗（那個內建瀏覽器本身不支援，Cloudflare 自己的主控台也一樣；真的 Chrome 的離線測試有通過） | 沒有開鏡頭 |
| 費用 | 免費方案；建立過程沒有要求付款資料 | Cloudflare 主控台 |
| 第二次部署（推送 `021a29c` 後自動建置：手機介面、404 頁） | 標頭 14 個路徑仍逐字相同；不存在的網址回 404；瀏覽器測試 Chrome **20 通過**（同上四組）、WebKit **14 通過**（`devices flow`：模擬 iPhone 15、iPad Pro 11 直放與橫放、上課流程），都是 0 失敗；375×812 打開看到新的手機版面 | 同上；`E2E_URL=… npx playwright test --project=webkit devices flow` |

**真的主機才看得到的差別**（本機模擬沒有）：

1. **不存在的網址回首頁、狀態 200**：見上面「Cloudflare 和 GitHub Pages 不同」。已加 `404.html`；推送後（`021a29c`）實測不存在的網址都回 404。
2. **Cloudflare 自己加的標頭**：
   - `access-control-allow-origin: *`：別的網站可以用 CORS 下載這些檔案。內容本來就是公開的網站檔案，沒有學生資料。
   - `report-to`、`nel`（Network Error Logging）：瀏覽器在**連線失敗**時，會把網址、錯誤種類送到 `a.nel.cloudflare.com`（`success_fraction` 是 0，成功的連線不回報）。影像與座標從來不在網址裡，所以不包含學生資料；但這是 GitHub Pages 沒有的一個對外連線（對象是主機商自己）。要不要試著在 `_headers` 拿掉（`! NEL`、`! Report-To`），要擁有者決定，拿掉之後也要在真的主機上確認。
   - `alt-svc: h3`：支援 HTTP/3。

**還沒測的**：真的 Safari／iPad（Playwright 的 WebKit 不等於 Safari）、真的手機與平板、學校網路（有沒有擋 `*.pages.dev`）。

### v0.20.0 上測試網站和正式網址（2026-12-30）

- 內容：新練習「動力鏈（慢動作分解）」，標「實驗中」；重看的時間軸標籤不再重疊。離線清單 57 → 58 個檔案（多一張卡片圖）。模型、WASM、其他動作的規則、紀錄格式沒有變。
- 測試網站：`main` 的 `0a74c9d`。正式網址：`gh-pages` 從 `4d11283` 換成 `e1ad2b2`。
- 上線後兩個網站各比對 72 個檔案，和本機建置都相同；電腦和手機寬度的首頁 29 張卡片都載到。
- **換回 v0.19.0**：在 `gh-pages` 用 `git revert e1ad2b2` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 70 節。

### v0.19.0 上測試網站和正式網址（2026-12-30）

- 內容：首頁按球類分區、球類按鈕；連同沒有單獨上線的 0.18.1（低手發球的目標範圍、存影片的說明、提示卡換行）。圖片、模型、WASM、動作偵測、規則、紀錄格式沒有變。
- 測試網站：`main` 的 `148c20d`。正式網址：`gh-pages` 從 `d61833c` 換成 `4d11283`。
- **換回 v0.18.0**：在 `gh-pages` 用 `git revert 4d11283` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 68、69 節。

### v0.18.0 上測試網站和正式網址（2026-12-29）

- 內容：首頁另外 24 張卡片也有圖（`public/brand/moves/`，由 `scripts/cards.mjs` 產生）；第一列的圖先載。離線清單 33 → 57 個檔案。模型、WASM、動作偵測、規則、紀錄格式沒有變。
- 測試網站：`main` 的 `3c75df3`。正式網址：`gh-pages` 從 `dd3fe91` 換成 `d61833c`。
- **換回 v0.17.0**：在 `gh-pages` 用 `git revert d61833c` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 67 節。

### v0.17.0 上測試網站和正式網址（2026-12-29）

- 內容：火柴人換成標誌的顏色、看得到肩髖分離，練習設定頁重做，首頁第一列固定是有圖的四張。圖片、模型、WASM、動作偵測、規則、紀錄格式沒有變。
- 測試網站：`main` 的 `b17898a`。正式網址：`gh-pages` 從 `3c3a772` 換成 `dd3fe91`。
- **換回 v0.16.2**：在 `gh-pages` 用 `git revert dd3fe91` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 66 節。

### v0.16.2 上測試網站和正式網址（2026-12-28）

- 內容：拿掉開場畫面，打開網址就是首頁。圖片、模型、WASM、動作偵測、規則、紀錄格式沒有變。
- 測試網站：`main` 的 `8d96083`。正式網址：`gh-pages` 從 `b53ffb5` 換成 `3c3a772`。
- **換回 v0.16.1**：在 `gh-pages` 用 `git revert 3c3a772` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 65 節。

### v0.16.1 上測試網站和正式網址（2026-12-28）

- 內容：標誌和首頁卡片改小；修正很快地返回會多退一層。圖片、模型、WASM、動作偵測、規則、紀錄格式沒有變。
- 測試網站：`main` 的 `b16e31d`。正式網址：`gh-pages` 從 `d8f3f4c` 換成 `b53ffb5`。
- **換回 v0.16.0**：在 `gh-pages` 用 `git revert b53ffb5` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 63、64 節。

### v0.16.0 上測試網站和正式網址（2026-12-28）

- 內容：新標誌、新配色，首頁改成動作卡片，投影用的開場畫面，分享網址的預覽圖。動作偵測、規則、紀錄格式、模型和 WASM 沒有變。
- 測試網站：`main` 的 `ccaccc4`。正式網址：`gh-pages` 從 `ae80f62` 換成 `d8f3f4c`。
- **換回 v0.15.0**：在 `gh-pages` 用 `git revert d8f3f4c` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 61、62 節。

### v0.15.0 上測試網站和正式網址（2026-12-27）

- 內容：深蹲、弓箭步、羽球、桌球用研究資料核對後修正；「實驗中」從 20 個減到 7 個；全身關節角度、什麼球類拿什麼；被切掉、疊在一起的字。模型和 WASM 沒有變。
- 深蹲、弓箭步、高遠球、切球與殺球的規則是 3.0.0，以前的分數不能直接比；老師改過的門檻要重新看。
- 測試網站：`main` 的 `c1362f5`。正式網址：`gh-pages` 從 `f76d7ce` 換成 `ae80f62`。
- **換回 v0.14.0**：在 `gh-pages` 用 `git revert ae80f62` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 59 節。

### v0.14.0 上測試網站和正式網址（2026-12-24）

- 只改版本號和紀錄，程式和上一次部署相同。
- 測試網站：`main` 的 `1e6d418`。正式網址：`gh-pages` 從 `dd946e0` 換成 `f76d7ce`。
- **換回上一次部署**：在 `gh-pages` 用 `git revert f76d7ce` 再推送。功能一樣，只有版本號變回 0.13.0；要回到真正的 v0.13.0，還要再 `git revert dd946e0`。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 51 節。

### v0.13.0 之後的修正版上測試網站和正式網址（2026-12-24）

- 內容：過肩投球抬腿和全站示範人物、投籃漏數、起跑膝角、教師報告不列扣球的「起跳高度」。模型和 WASM 沒有變。
- 投籃、起跑的規則版本變成 2.1.0，以前的分數不能直接比。
- 測試網站：`main` 的 `9b65d27`。正式網址：`gh-pages` 從 `2eaea80` 換成 `dd946e0`。
- **換回 v0.13.0**：在 `gh-pages` 用 `git revert dd946e0` 再推送。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 50 節。

### v0.13.0 上測試網站和正式網址（2026-12-24）

- 只改版本號和紀錄。和上一次部署的 23 個檔案比對，遮掉版本號、提交編號、檔名雜湊和建置時間後完全相同。
- 測試網站：`main` 的 `ec6f74a`。正式網址：`gh-pages` 從 `f87efd4` 換成 `2eaea80`。
- **換回上一次部署**：在 `gh-pages` 用 `git revert 2eaea80` 再推送。功能一樣，只有版本號變回 0.12.0；要回到真正的 v0.12.0，還要再 `git revert f87efd4`。
- **換版後一兩分鐘內，Cloudflare 會輪流回新版和舊版的檔案**：這時比對會看到雜湊不符，等一下再抓就一致。每個檔案都會核對雜湊，混到舊檔案時不會存成離線版（看程式的規則；這次沒有另外模擬）。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 49 節。

### v0.12.0 之後的修正版上正式網址（2026-12-24）

- 內容：高手發球的拋球、示範人物重畫、第一次下載太慢時另開連線。模型和 WASM 沒有變。
- 擁有者要先發布，所以只先跑了單元測試、更新測試和最相關的 5 組瀏覽器測試；發布後全部 25 組都跑完，沒有失敗。版本號還沒升。測試網站後來也換成同一版（`main` 的 `8f44235`）。
- **回到 v0.12.0**：在 `gh-pages` 用 `git revert f87efd4` 再推送。部署前在本機試過更新和換回，設定都還在。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 48 節。

### v0.12.0 上正式網址（2026-12-23）

- 擁有者說「都放」。先放測試網站，同一份建置跑完全部測試後，`gh-pages` 從 `aa43ea5`（v0.11.0）換成 `16fd332`（v0.12.0，`main` 的 `265334c`）。模型和 WASM 沒有變。
- **回到 v0.11.0**：在 `gh-pages` 用 `git revert 16fd332` 再推送。部署前在本機試過：裝置上存著 v0.11.0 → 自動換成 v0.12.0 → 再換回 v0.11.0，設定都還在。
- **正式網址第一次下載有時候特別慢**（GitHub Pages；Cloudflare 的測試網站沒有遇到）：在正式網址跑測試會因此等不到畫面。修正和量到的數字在 [AUDIT.md](../AUDIT.md) 第 47、48 節。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 46 節。

### v0.11.0 上正式網址（2026-12-23）

- 擁有者說「放到網站」，選「先測試，再正式」，並同意放上手部模型。`gh-pages` 從 `427abb3`（v0.10.1）換成 `aa43ea5`（v0.11.0，`main` 的 `bef6ce0`）。多一個模型檔 `models/hand_landmarker.task`（7.5 MB），選投籃時才會用到。
- **回到 v0.10.1**：在 `gh-pages` 用 `git revert aa43ea5` 再推送。部署前在本機試過：裝置上存著 v0.10.1 → 自動換成 v0.11.0 → 再換回 v0.10.1，設定都還在。
- **電腦上有別的測試在跑時，一個檔案一組地跑**，被打斷只重跑那一組。伺服器要自己開、自己管，每組開跑前先確認它回 200；讓 Playwright 開的伺服器，在中途被停掉後會留下來，只回空白，後面的測試全部失敗。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 41、42 節。

### v0.10.1 上正式網址（2026-12-23）

- 擁有者先說「先推測試網站」，更新後再說「現在更新」。`gh-pages` 從 `6d9bc43`（v0.10.0）換成 `427abb3`（v0.10.1，`main` 的 `44a0ada`）。模型和 WASM 沒有變。
- **回到 v0.10.0**：在 `gh-pages` 用 `git revert 427abb3` 再推送。部署前在本機試過：裝置上存著 v0.10.0 → 自動換成 v0.10.1 → 再換回 v0.10.0，設定都還在。
- **開跑測試前，先看電腦有沒有在跑別的測試**：這次和同一台電腦上另一個專案的瀏覽器測試撞在一起，單元測試 7 項失敗；等它跑完再重跑，全部通過。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 40 節。

### v0.10.0 上正式網址（2026-12-23）

- 擁有者確認後（「測試跟正式」），`gh-pages` 從 `9c03abc`（v0.9.0）換成 `6d9bc43`（v0.10.0，`main` 的 `d2be66a`）。模型和 WASM 沒有變。
- **回到 v0.9.0**：在 `gh-pages` 用 `git revert 6d9bc43` 再推送。部署前在本機試過：裝置上存著 v0.9.0 → 自動換成 v0.10.0 → 再換回 v0.9.0，設定都還在。
- **先提交、再建置**：程式裡記著提交編號和建置時間。這次第一次是先建置才提交，編號記成前一個，檔名也和測試網站的不一樣，重新建置後才開始測。
- 測試網站是 Cloudflare 自己建置的，建置時間可能差幾分鐘，檔名的雜湊就不同。要比對內容時，先遮掉雜湊和建置時間。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 38 節。

### v0.9.0 上正式網址（2026-12-22）

- 擁有者確認後（「推送完就正式網站更新 一直做完」），`gh-pages` 從 `9b2fe32`（v0.8.0）換成 `9c03abc`（v0.9.0，`main` 的 `fd61b7e`）。模型和 WASM 沒有變。
- **回到 v0.8.0**：在 `gh-pages` 用 `git revert 9c03abc` 再推送。部署前在本機試過：裝置上存著 v0.8.0 → 自動換成 v0.9.0 → 再換回 v0.8.0，設定都還在。
- **測試網站剛換版時，等全部檔案都到齊再測**：`664f203` 推上去後，只等到程式檔換新就開始測，第一項樣式檔沒載到（見 AUDIT 第 32 節）。這次先逐一比對線上全部檔案再測。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 33 節。

### v0.8.0 上正式網址（2026-12-22）

- 擁有者確認後（「更新正式網站」），`gh-pages` 從 `b6f1470`（v0.7.0）換成 `9b2fe32`（v0.8.0，`main` 的 `7de836e`）。換了 10 個檔案，模型和 WASM 沒有變。
- **回到 v0.7.0**：在 `gh-pages` 用 `git revert 9b2fe32` 再推送。部署前在本機試過：裝置上存著 v0.7.0 → 自動換成 v0.8.0 → 再換回 v0.7.0，設定都還在。
- **`.nojekyll` 不在 `dist/` 裡，同步檔案時不要刪掉**：少了它，GitHub Pages 不提供底線開頭的檔案（`assets/__vite-browser-external-*.js`）。這次準備時差點刪掉，推送前發現並補回。
- 檢查結果在 [AUDIT.md](../AUDIT.md) 第 30 節。

### v0.7.0 上正式網址（2026-12-22）

- 擁有者確認後（「推送正式網站」），`gh-pages` 從 `a928749`（v0.5.3）換成 `b6f1470`（v0.7.0，`main` 的 `1452fe8`）。v0.6.0 沒有單獨上過正式網址，這次一起帶上。換了 11 個檔案，模型和 WASM 沒有變。
- **回到 v0.5.3**：在 `gh-pages` 用 `git revert b6f1470` 再推送。部署前在本機試過：裝置上存著 v0.5.3 → 自動換成 v0.7.0 → 再換回 v0.5.3，設定都還在。
- 部署前後的檢查結果在 [AUDIT.md](../AUDIT.md) 第 26 節。

### v0.5.3 上正式網址（2026-12-16）

- 擁有者確認後（「Update official site」），`gh-pages` 從 `5475bf0`（v0.5.2）換成 `a928749`（v0.5.3，`main` 的 `24a7865`）。測試網址同一份程式。換了 10 個檔案（程式、樣式、頁面、`sw.js` 的離線清單；MediaPipe 的輔助程式只改了引用的檔名），模型和 WASM 沒有變。
- **回到 v0.5.2**：在 `gh-pages` 用 `git revert a928749` 再推送；裝置上的 Service Worker 會當成新的一版，整包核對後換過去。v0.5.3 沒有新增設定。
- 部署前後的檢查結果在 [AUDIT.md](../AUDIT.md) 第 20 節。

### v0.5.2 上正式網址（2026-12-15）

- 擁有者確認後（「更新正式網址」），`gh-pages` 從 `ca7a8c3`（v0.5.1）換成 `5475bf0`（v0.5.2，`main` 的 `9a9ca3d`）。測試網址同一份程式。只換了 9 個檔案（程式、頁面、`sw.js` 的離線清單），模型和 WASM 沒有變。
- **回到 v0.5.1**：在 `gh-pages` 用 `git revert 5475bf0` 再推送；裝置上的 Service Worker 會當成新的一版，整包核對後換過去。v0.5.2 新增的設定（`facing`）留在裝置上不影響 v0.5.1。
- 部署前後的檢查結果在 [AUDIT.md](../AUDIT.md) 第 19 節。

### v0.5.1 上正式網址（2026-12-14）

- 擁有者確認後，v0.5.0 介面改版和 v0.5.1 肩髖分離一起放到正式網址：`gh-pages` 從 `2e05d02`（v0.4.2）換成 `ca7a8c3`（v0.5.1，`main` 的 `5b9f93e`）。測試網址同一份程式。
- **回到 v0.4.2**：在 `gh-pages` 用 `git revert ca7a8c3`（或把內容換回 `2e05d02`）再推送；裝置上的 Service Worker 會當成新的一版，整包核對後換過去。測試網址照下面 v0.5.0 那一節的作法。
- 部署前後的檢查結果在 [AUDIT.md](../AUDIT.md) 第 17 節。

### v0.6.0：只到測試網址（2026-12-21）

- **測試網址**：專案擁有者同意後推送到 `main`（`48a80cb`），Cloudflare 自動更新，`https://pe-motion.pages.dev/` 是 0.6.0（`48a80cb`）。在電腦版 Chrome 確認：網頁打得開、離線用的 Service Worker 註冊成功、沒有錯誤；深蹲「怎麼做」有 4 張圖（含「不要：膝蓋往內夾」）和放大鈕。沒有開鏡頭，**沒有在手機上試**。
- **正式網址當時停在 v0.5.3**（`gh-pages` 的 `a928749`）。2026-12-22 直接換成 v0.7.0，見上面。
- **回到上一版**：測試網址在 Cloudflare 主控台的部署紀錄選 `f829355` 那一次「回復到這一次部署」（v0.5.3 加上當時還沒發布的示意圖改畫法）；正式網址不用動。

### v0.5.0 介面改版：只到測試網址（2026-12-13）

- **正式網址停在 v0.4.2**：GitHub Pages 的 `gh-pages` 提交 `2e05d02`（由 `main` 的 `f875fae` 建置）。v0.5.0 不動 `gh-pages`；要切換正式網址，專案擁有者確認後才做。
- **測試網址**：v0.5.0 推送到 `main` 後，Cloudflare 會自動更新 `https://pe-motion.pages.dev/`。推送要擁有者同意。2026-12-14 已推送（`86b8883`），測試網址是 v0.5.0；部署後檢查的結果在 [AUDIT.md](../AUDIT.md) 第 16 節。
- **回到 v0.4.2**：
  - 正式網址：什麼都不用做，本來就是 v0.4.2。
  - 測試網址：Cloudflare 主控台的部署紀錄選 `f875fae` 那一次「回復到這一次部署」，或在 `main` 用 `git revert` 撤銷 v0.5.0 的提交再推送。
  - 裝置上的離線版：Service Worker 會把回復的版本當成新的一版，整包核對後換過去（和平常升版一樣）。
- **部署後要測**：標頭（`curl -sI`）、`E2E_URL=https://pe-motion.pages.dev/` 跑 `offline flow analysis devices menu layout`、在真的手機與平板上照 [FIELD-TEST.md](FIELD-TEST.md) 走一次。

### 部署步驟（2026-12-12 已做過一次，留著給重建或換帳號用）

1. Cloudflare 主控台 → Workers & Pages → 建立 → Pages → 連結 Git → 選 `yentzuhsun-hue/pe-motion`，正式分支 `main`。GitHub 授權時選「Only select repositories」，只勾 `pe-motion`。
2. 填上面的建置指令、輸出資料夾、`NODE_VERSION`。
3. 部署完成後拿到 `https://<專案名稱>.pages.dev/`，先當測試網址。
4. 部署後檢查：

```bash
curl -sI https://<專案名稱>.pages.dev/ | grep -iE 'content-security|frame-options|permissions-policy|nosniff|referrer'
```

```bash
E2E_URL=https://<專案名稱>.pages.dev/ npx playwright test --project=chrome offline flow analysis devices
```

**回復**：Cloudflare 主控台的部署紀錄可以「回復到這一次部署」。

**連結之後會自動部署**：之後每次推送到 `main`，Cloudflare 都會自己重新建置、更新 `pe-motion.pages.dev`；推送到其他分支會產生預覽網址。所以「推送到 `main`」同時就是「更新 Cloudflare 測試網址」（GitHub Pages 的正式網址照舊要另外部署 `gh-pages`）。

## 舊網址搬家（要專案擁有者確認後才做）

**不自動搬移學生識別資料。** 新網址是不同的來源，瀏覽器本來就把資料分開；程式也不會把舊網址的任何資料送到新網址。

| 階段 | 舊網址（GitHub Pages）放什麼 | 怎麼產生 | 使用者看到 |
| --- | --- | --- | --- |
| 0. 測試部署 | 照舊 | — | 沒有變化 |
| 1. 過渡期（至少一個學期） | 照常可用的網站＋搬家提示 | `PE_MOVED_TO=https://<新網址>/ npm run build` | 畫面最下面一行：「網站搬家了：新網址 …。班級名單、設定、自訂動作不會自動搬過去」。只收 https 網址，不是 https 建置就失敗 |
| 2. 退場 | 搬家說明頁＋會自己解除註冊的 Service Worker | `node scripts/retire.mjs https://<新網址>/`，把 `retire-dist/` 放到 `gh-pages` | 說明頁與新網址連結；舊網址的離線版被移除；「這台裝置在舊網址存的資料」由老師決定要不要清 |

退場版的行為（`deploy/retire/`，`e2e/migrate.spec.ts` 測過）：

- 新的 `sw.js` 沒有攔截任何請求。舊版網頁發現有新版時，和平常更新一樣：沒在上課就自動換、上課中等老師按；換過去時刪掉自己網址的離線快取（`pe-motion@/pe-motion/|` 開頭）並解除註冊，不動同網域別的專案。
- 說明頁列出這台裝置在舊網址存了幾項資料（只算 `pe-motion.` 開頭的），老師按「清除」、再按「確定清除」才刪；按「先不要」不刪。
- 舊網址的每一個網頁（含 `diag.html`）和找不到的網址都顯示同一頁。
- 測試用的「舊版」是現在建置的版本，不是正式網站上的 v0.3.1；兩版送出的換版訊息相同（`{type:'activate'}`），但沒有實際拿 v0.3.1 測過。

**回復**：任何階段都可以把 `gh-pages` 還原成上一個提交。已經被退場版移除的離線版，回復後要重新下載。

## 標頭設定檔

來源是 [deploy/headers.json](../deploy/headers.json)，`node scripts/headers.mjs` 產生：

- `deploy/_headers`：Cloudflare Pages、Netlify。`npm run build:cloudflare` 會檢查後放進 `dist/`。
- `deploy/nginx.conf`：nginx。

`e2e/headers.spec.ts` 用這份設定實際開伺服器，確認模型、WASM、背景執行緒、影片分析都正常，也確認別的網站嵌入會被瀏覽器拒絕。**那是本機測試，不代表正式網站有這些保護。**

## 部署步驟

```bash
npm ci                  # 照鎖定檔安裝，不執行套件腳本
npm run setup:models    # 下載固定版本的模型並核對 SHA-256
npm run typecheck && npm test
npm run security        # 秘密資訊掃描與 npm audit
npm run build           # 模型核對不過就不會建置
npm run test:e2e
```

**瀏覽器測試一次只跑一組，不要分兩條線同時跑。** 2026-12-22 同時跑兩組，Mac 的顯示卡重設 18 次，畫面服務也當掉（[docs/GPU.md](GPU.md)）。不需要影片的測試用處理器畫，不碰顯示卡：

```bash
E2E_SOFT=1 E2E_NO_VIDEOS=1 npx playwright test --project=chrome
```

**先推 `main`（測試網站），等 GitHub 的 `security` 檢查全過，再放 `gh-pages`。** 它用 Chrome 和 WebKit（Safari 的核心）跑不需要影片的測試，約 10 分鐘（有沒過的會重試，要 20 分鐘）；WebKit 另外用 4 支公開影片跑開相機、看影片的測試（AUDIT.md 第 60 節）。這台電腦不跑 WebKit。2026-12-27 就是它抓到一個只有 WebKit 會報的錯誤（[AUDIT.md](../AUDIT.md) 第 59 節）。

把 `dist/` 的內容放到 `gh-pages` 分支。部署後跑：

```bash
E2E_URL=https://yentzuhsun-hue.github.io/pe-motion/ npx playwright test --project=chrome offline flow analysis devices
node e2e/network.mjs https://yentzuhsun-hue.github.io/pe-motion/ docs/NETWORK.md
```

`security` 那一組會放入惡意內容，**只在本機跑**，設了 `E2E_URL` 會自動略過。

**回復**：把 `gh-pages` 還原到上一個提交再推送。裝置上的 Service Worker 會把它當成一版新的，整包核對後換過去。
