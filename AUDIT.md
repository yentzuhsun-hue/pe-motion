# PE MOTION v0.4.0 可靠性、資安複審與產品成熟化

- 範圍：第四階段要求的 10 項（P0-1～P0-5、P1-6～P1-10）。沒有新增運動項目、沒有加後端、**正式網址沒有改**。
- 修正前：v0.3.1（`5610db1`）。修正後：**v0.4.0**，專案擁有者同意後在 2026-12-09 推送並部署到正式網址（網站建置自 `c419465`，`gh-pages` 提交 `38127b1`）。之後的 `c9d492b`、`0a13597` 和這次的更新只改測試與文件，網站沒有重新部署。
- 測試電腦只有一台：MacBook Air（Intel Iris Plus），macOS 15，Chrome 158、Playwright WebKit。**沒有任何實機（手機、平板、Chromebook、Windows）測試。**
- 前幾輪的紀錄：[docs/AUDIT-v0.3.md](docs/AUDIT-v0.3.md)、[docs/AUDIT-v0.2.md](docs/AUDIT-v0.2.md)。相關文件：[SECURITY](SECURITY.md)、[PRIVACY](PRIVACY.md)、[THREAT_MODEL](THREAT_MODEL.md)、[CHANGELOG](CHANGELOG.md)、[FIELD-TEST](docs/FIELD-TEST.md)、[GPU](docs/GPU.md)、[VALIDATION-v0.4](docs/VALIDATION-v0.4.md)、[DEPLOYMENT](docs/DEPLOYMENT.md)。

**這份文件不宣稱系統是安全的，也不宣稱動作判定有科學效度。** 規則測試、瀏覽器測試通過只說明程式照設計運作；模擬的手機尺寸不是實機。

| 狀態 | 意思 |
| --- | --- |
| **完成** | 做好，有測試或量測當證據 |
| **部分完成** | 做了能做的；剩下的需要專案擁有者、實機或新資料 |

## 1. 總表

| # | 項目 | 狀態 | 提交 | 證據 |
| --- | --- | --- | --- | --- |
| P0-1 | 顯示卡當機與降級、裝置診斷頁、不無限重試 | **部分完成**：網頁端能做的都做了；驅動層的當機無法從網頁根除；MediaPipe 沒有不用 WebGL 的退路 | `dff4bde` | 第 2 節；[docs/GPU.md](docs/GPU.md)；`src/pose/device.test.ts`、`e2e/diag.spec.ts` |
| P0-2 | Service Worker 安全 | **完成** | `b9f8641` | 第 3 節；`e2e/sw.spec.ts`（修正前 8 項失敗，修正後 10 項通過） |
| P0-3 | Cloudflare Pages 獨立來源、標頭、搬家與解除註冊 | **部分完成**：設定、本機模擬、退場版都做好；**沒有部署**（要擁有者登入 Cloudflare），正式網址沒動 | `25de98b` | 第 3 節；`e2e/headers.spec.ts`、`e2e/migrate.spec.ts`；[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| P0-4 | 回饋文字稽核、資訊類型、不說過頭 | **完成**（文字層面）；門檻對不對要真人資料 | `dff4bde` | 第 5 節；`src/rules/feedbackText.test.ts` |
| P0-5 | 驗證重整：分割、負樣本、無法確認、P/R/F1、MAE、誤算、延遲 | **部分完成**：架構與開發集結果有了；**驗證集、保留測試集、初學者資料都是空的** | `7b07b40`、`3873f84` | 第 6 節；[docs/VALIDATION-v0.4.md](docs/VALIDATION-v0.4.md) |
| P1-6 | 動作選單依運動與成熟度分類、卡片資訊、實驗中標記 | **完成** | `75686f7` | `e2e/menu.spec.ts`；截圖第 8 節 |
| P1-7 | 老師快速流程、站位圖、遠距大字、手機與平板、放大 200% | **完成**（模擬尺寸）；戶外與投影要實地看 | `75686f7` | `e2e/menu.spec.ts`、`e2e/static.spec.ts`（12 種尺寸）、`e2e/a11y.spec.ts` |
| P1-8 | 比較工具：對齊、逐格、量角量線、軌跡、疊骨架、同階段數值、條件不同不並列 | **完成** | `0243622` | `src/ui/compareTools.test.ts`、`e2e/compare.spec.ts`（含手機直向） |
| P1-9 | CI 瀏覽器測試、合成資料與真人驗證分開、CodeQL 複查 | **完成**（模擬瀏覽器）：推送後 GitHub 上第一次跑出 3 項失敗，都是 Linux 測試環境才有的差異，修正後兩個工作都通過（第 7 節）。Linux 版 WebKit 略過 2 項要畫面的相機測試，這兩項在 CI 的 Chrome 照跑；CodeQL 6 項逐項說明，沒有關閉 | `3873f84`、`26d5560`、`c9d492b`、`0a13597` | 第 4、7 節；`.github/workflows/security.yml` |
| P1-10 | 隱私：更正只看骨架、不開相機的教學方式、情境複查、編碼識別資料的網路測試 | **完成** | `3873f84` | [PRIVACY.md](PRIVACY.md) 第四階段複查表；`e2e/security.spec.ts`、`e2e/menu.spec.ts` |

## 2. 顯示卡（P0-1）

完整量測在 [docs/GPU.md](docs/GPU.md)。

| 問題 | 做了什麼 | 證據 |
| --- | --- | --- |
| 當機時不知道卡在哪 | 載入分四段顯示並計時：下載核對模型／準備推論引擎／第一次分析／分析中 | 裝置診斷頁、`e2e/diag.spec.ts` |
| 一直重試 | 同一次開啟網頁（通常就是一節課）顯示卡出問題超過 2 次，就關相機、停止自動恢復、保留紀錄；網站不會因為顯示卡自己重新整理 | `src/pose/device.test.ts`（`GpuEpisodes`：第 3 次起一律不恢復） |
| 同一台裝置反覆出事 | 30 天內有紀錄就自動改用輕量模式（推論用 CPU、每秒最多 15 張）；設定可選「分析方式」；被竄改的紀錄一律丟掉 | `src/pose/device.test.ts`；輕量模式結果的指紋加 `+cpu` |
| 老師不知道裝置行不行 | 裝置診斷頁 `diag.html`：能力、版本、相容性提醒、10 秒短測試、可清除的紀錄 | `e2e/diag.spec.ts`；這台 Mac：顯示卡 39.8 張／秒、輕量 14.3 張／秒 |
| 完全不能用顯示卡的裝置 | **沒有分析退路**：MediaPipe 的 CPU 模式仍要 WebGL（實測）；MoveNet（WASM）評估後不採用（17 點、2D、和 MediaPipe 的膝角差最大 69 度） | [docs/GPU.md](docs/GPU.md) 第一節 |
| 還是要上課 | 不開相機的「老師觀察記錄」；錯誤訊息與診斷提醒都指向它 | 第 7 節 |

**顯示卡停住的紀錄（這台 Mac，2026-12-09）**：macOS 的 `.gpuRestart` 報告累計 101 份，今天 20 份：09:49:58、09:50:09、09:51:49、09:55:50、10:16:48、10:47:30、11:22:07、11:26:56、11:49:14、11:52:18、12:10:33、12:21:13、12:22:55、12:51:18、12:53:00、12:55:45、13:00:23、13:02:50、13:06:04、13:12:57。全部發生在自動瀏覽器測試或效能量測期間。

**是不是這一輪的改動造成的？** 最後一輪完整測試裡，「片段分析」的第一項（錄老師示範）在 Chrome 兩次都碰上顯示卡重啟（12:10、12:21），單獨重跑兩次又碰上（12:51–12:55）。為了分清楚，拿第 8 步的建置（`0243622`，當天早上這項測試通過）當對照，**同一台電腦、同一項測試、兩個建置輪流跑**：

| 建置 | 跑幾次 | 失敗 | 失敗時的現象 |
| --- | --- | --- | --- |
| 現在（v0.4.0） | 9 | 2 | 瀏覽器回報 WebGL context lost，同時 macOS 記一次顯示卡重啟 |
| 對照（`0243622`） | 9 | 2 | 同上 |

兩邊一樣，而且從 `0243622` 到現在，程式沒有改到姿態分析與顯示卡的路徑（只有老師觀察記錄、報告合計、重試計數的寫法、提示文字、樣式）。所以判斷是這台 Mac 的顯示卡，不是這一輪的改動。失敗時畫面依設計顯示「系統正在恢復」並等待，網頁沒有自己重新整理。**9 次各 2 次的頻率不能推到學校裝置。**

## 3. Service Worker 與標頭（P0-2、P0-3）

### Service Worker（`b9f8641`、`25de98b`）

`e2e/sw.spec.ts` 10 項，**修正前 8 項失敗**：

| 測什麼 | 修正前 | 修正後 |
| --- | --- | --- |
| 快取裡的程式檔被改過 | 直接交出被改過的檔案 | 交出前核對 SHA-256，刪掉重抓 |
| 快取裡的模型被改過、又沒有網路 | 交出被改過的模型 | 回錯誤，不交出；有網路時自動修好 |
| 模型被換成別版 | 舊網頁可能拿到新模型 | 網址帶 `?sha256=` 指名內容，不符回 409 |
| 從快取交出的回應 | 沒有安全標頭 | 補上和主機設定同一份（`deploy/headers.json` 產生） |
| 別的網站用 iframe 嵌入 | 只靠程式不啟動 | Service Worker 接手後被補上的 `frame-ancestors` 擋下（第一次開啟仍只靠程式） |
| 另一個分頁在上課 | 會被換版打斷 | 等那個分頁關掉才換；被迫換版只提示，紀錄還在 |
| 「全部刪除」同時另一分頁在下載 | 刪掉的會被寫回 | 不會 |
| 下載被轉址 | 一律拒絕（Cloudflare 去掉 `.html` 會裝不起來） | 留在網站裡的核對後收下，轉到外面的拒絕 |

### 標頭：正式網站（GitHub Pages）今天的實際回應

`curl -sI https://yentzuhsun-hue.github.io/pe-motion/`（2026-12-09）只有 `server: GitHub.com`、`strict-transport-security: max-age=31556952`、`cache-control: max-age=600`。**沒有 CSP 標頭、`frame-ancestors`、`X-Frame-Options`、`X-Content-Type-Options`、`Permissions-Policy`。** CSP 用 `<meta>` 寫在網頁裡（對網頁與背景執行緒有效），其餘 GitHub Pages 做不到。這是**限制，不是已解決**。部署 v0.4.0 之後再查 `/`、`/sw.js`、`/diag.html`，結果一樣。

### 標頭：Cloudflare Pages（還沒部署）

| 項目 | 結果 | 依據 |
| --- | --- | --- |
| `_headers` 格式與上限、每種檔案拿到的標頭、`sw.js` 內建標頭一致 | 建置時檢查，不對就不輸出 | `npm run build:cloudflare`（`scripts/cloudflare.mjs`）：2 條規則，19 個檔案的標頭都對（2026-12-09） |
| 本機照 Cloudflare 規則模擬：每種檔案都有完整安全標頭；上課畫面、診斷頁沒有違反政策；iframe 被瀏覽器拒絕 | 通過 | `e2e/headers.spec.ts` 4 項 |
| 舊網址退場版：解除 Service Worker、刪自己的快取；學生資料**不自動搬移**、不送到新網址，老師確認後才清 | 通過 | `e2e/migrate.spec.ts` 2 項 |
| 真的 Cloudflare 主機、HTTPS、HTTP/2、Safari | **沒測** | 要擁有者登入部署後跑 [DEPLOYMENT](docs/DEPLOYMENT.md) 的「部署後檢查」 |

## 4. CodeQL 6 項提醒複查（P1-9）

GitHub 上開著的 6 項，都在 `5610db1`。逐項看了程式碼，**一項都沒有關閉**：關閉要由擁有者在 GitHub 上按，並附上下面的理由。

| # | 規則 | 位置（`5610db1`） | 判斷 | 理由 |
| --- | --- | --- | --- | --- |
| 11 | `js/xss-through-dom`（高） | `src/capture/camera.ts:113` | 誤報 | 指定給 `<video>.src` 的是 `URL.createObjectURL(file)` 產生的 `blob:` 網址，不是檔名或任何文字；`<video>` 的來源不會被當成 HTML 解析 |
| 13 | `js/incomplete-sanitization`（高） | `src/rules/registry.test.ts:39` | 誤報（測試碼） | 這行故意只換第一個 `{`，把 `__proto__` 塞進最外層，用來測規則匯入擋不擋原型污染；不是在做跳脫 |
| 8 | `js/missing-origin-check`（中） | `src/capture/replayWorker.ts:7` | 誤報 | 專用 Worker（`new Worker(...)`），只有建立它的頁面能送訊息；專用 Worker 收到的 `MessageEvent.origin` 本來就是空字串，沒有可以檢查的來源。Worker 繼承同一份 CSP |
| 17 | `js/missing-origin-check`（中） | `src/objects/ballWorker.ts:23` | 誤報 | 同上 |
| 15 | `js/file-access-to-http`（中） | `scripts/setup-models.mjs:16` | 風險已處理 | 開發者電腦上跑的安裝腳本，不在網站裡。網址來自版本庫裡的 `assets.lock.json`；`redirect: 'error'`；大小與完整 SHA-256 不符就丟掉。**這次複查另外加了**：清單裡的網址必須是 https、雜湊必須是完整 64 碼（`scripts/assets.mjs` 的 `checkEntry`） |
| 18 | `js/http-to-file-access`（中） | `scripts/setup-models.mjs:21` | 風險已處理 | 下載的內容**先核對大小與 SHA-256 才寫入**，寫到暫存檔再改名。**這次複查另外加了**：清單裡的路徑必須落在 `public/` 裡（`../evil.js`、`models/../../x`、`/etc/passwd` 都擋下，實測） |

## 5. 回饋文字（P0-4）

- 25 個動作、112 項檢查全部標了資訊類型：**直接量測 17 項、模型推估 86 項、教學觀察提示 9 項**；看不清楚時顯示「無法判定」。學生畫面不出現「推估」「信心」「偵測失敗」；「模型推估」只在教師模式與文件。
- 每個動作都列出「系統不判定的事」，而且都包含受傷風險。安全項目改稱「優先」：系統不從外觀判斷受傷風險。
- 改掉說過頭的文字：兩腳平均出力、膝蓋對準腳尖、背打直、殺球甩得夠快、擊球點；比例與左右差這類代理指標一律是「教學觀察提示」。
- 自動檢查：`src/rules/feedbackText.test.ts`（禁止字、說過頭的字、資訊類型、匯入規則預設當成教學觀察提示）。
- **擋不到的**：文字仍是規則作者寫的，沒有經過運動科學專家逐條審。

## 6. 驗證（P0-5）

完整數字在 [docs/VALIDATION-v0.4.md](docs/VALIDATION-v0.4.md)，由 `npm run validate` 從 [validation/dataset.json](validation/dataset.json) 產生。

- **全部 15 支影片（10 個來源組）都是開發集**：規則開發時看過、用來調過條件。驗證集、保留測試集、初學者資料都是**空的**。
- 深蹲（6 支、3 組）：次數 P/R/F1 96%／100%／98%，逐下 100%／100%／100%，次數 MAE 0.17，品質無法判定 78%，回饋延遲中位數 −0.11 秒。伏地挺身（1 支）：次數與逐下都 5／5，延遲中位數 0.30 秒。
- 非目標影片的誤算照實列出（例：低手傳球把棒球投球影片的轉身、跨步算成 3 次；伏地挺身在多人排球影片裡算出 1 次，而且說「已達成」；深蹲把運球影片算成 2 次），**沒有拿來調門檻**，列為風險。
- 標註是 AI 助理看逐格圖做的（約 ±0.5 秒），**沒有經過老師或第二位標註者確認**。
- 同一支影片換抽幀重跑**不算新樣本**，只放在「穩定度」。「無法確認」的嘗試不算數也不算錯。
- 合成資料與真人驗證分開：驗證報告會擋下沒有在 `dev/videos/SOURCES.md` 登記的影片，以及引用合成資料的清單（`src/validation/report.test.ts`）。合成資料只用在單元測試，從不出現在驗證數字裡。
- **這些數字不能說明動作品質判定的科學效度。**

## 7. 測試結果

| 項目 | 結果 |
| --- | --- |
| 型別檢查、建置、`npm run build:cloudflare` | 通過（離線清單 20 個檔案、33.8 MB） |
| 單元測試 | **694 個通過**（42 個檔案；v0.3.1 是 612 個）。第四階段新加的包含回饋文字、驗證指標、比較工具、老師觀察記錄、顯示卡降級與重試上限 |
| `npm run security` | 秘密掃描：目前 501 個檔案、歷史 32 個提交、建置產物 21 個檔案，沒有發現；`npm audit`：0 個漏洞 |
| 瀏覽器測試，完整（Chrome＋WebKit，含影片，本機，30.3 分鐘） | 238 項：198 通過、37 略過（只在某一種瀏覽器有意義的）、3 失敗。失敗的是：①「模型下載不到」在 Chrome、WebKit 都失敗——**測試本身的錯**：第 1 步把模型網址加上 `?sha256=`，測試用來擋下載的萬用字元 `**/models/*.task` 對不到帶查詢字串的網址，所以根本沒擋到。改成正規表示式後兩種瀏覽器都通過。②「片段分析」第一項在 Chrome：顯示卡重啟，見第 2 節。單獨重跑「片段分析」全部 4 項：WebKit 4／4 通過；Chrome 3／4，第一項輪流對照的結果在第 2 節 |
| 用 `26d5560` 重新建置後再跑（靜態畫面、選單、模型下載不到、Service Worker） | Chrome＋WebKit：49 通過、11 略過、**0 失敗** |
| 瀏覽器測試，模擬 CI（`E2E_NO_VIDEOS=1`，Chrome＋WebKit，本機） | 236 項：123 通過、113 略過（需要影片）、**0 失敗、0 重試**。GitHub 上的結果見下一列：本機模擬沒有抓到 Linux 才有的差異 |
| GitHub 上的 CI（Ubuntu，Chrome＋WebKit，不放影片），推送後第一次跑 | **第 1 次**（`c419465`）：122 通過、113 略過、**3 失敗**。①`headers.spec`：Linux 版 Chrome 對 Permissions-Policy 的 `bluetooth`、`web-share` 報「不認得」（那台瀏覽器沒有這兩個功能）。②③`security.spec`「取消後重開、兩個授權倒過來回來」「結束課堂」在 WebKit 上報「鏡頭沒有畫面」：Linux 版 WebKit 放不出畫布做的假鏡頭。**第 2 次**（`c9d492b`）：①改成只放過這兩個名稱，打錯字的名稱照樣算失敗——修好；②③試著把畫布放進網頁、每畫一次要一格——**沒有用**（123 通過、2 失敗），這個推測錯了，已還原。**第 3 次**（`0a13597`）：②③只在 Linux＋WebKit 略過，原因寫在測試裡；CI 的 Chrome 和本機 macOS 的 WebKit 照跑（本機 8 項通過）。結果：**兩個工作都通過**，122 通過、115 略過、1 項重試後通過。重試的是 WebKit「清除全部學生資料」：測試檢查儲存空間裡不能有班級「701」，但清除時間的時間戳 `1796806701984` 剛好含 701——**是測試的錯，資料有清掉**。改成只抓前後不是數字的 701（本機兩種瀏覽器各重複 3 次，12 項通過） |
| Dependabot 的 MediaPipe 1.3.0 合併請求（#2），推送後重跑 | CI 停在「核對模型」：`vision_wasm_module_internal.wasm` 大小應為 14665738、實際 14936553。鎖定檔擋下沒核對過的新版，符合設計；要升級照 [docs/MEDIAPIPE-1.3.0.md](docs/MEDIAPIPE-1.3.0.md) |
| 部署後對正式網址（本機 Chrome，`offline flow analysis devices`） | 31 項：19 通過、11 略過、1 重試後通過。重試的是「片段分析」第一項：Metal 回報 command buffer 執行失敗、WebGL 失去繪圖環境，就是第 2 節的顯示卡問題 |
| 部署後的網路連線（[docs/NETWORK.md](docs/NETWORK.md)，Chrome 159，8 個流程） | 網頁沒有連到自己網站以外；MediaPipe 的使用統計（`odml.pa.googleapis.com`）仍被 CSP 擋下；記號字串在送出的 24706 位元組裡出現 0 次；對照組抓得到 `example.com`，表示方法看得見外連 |
| 第四階段新加的瀏覽器測試 | `sw.spec.ts` 10、`headers.spec.ts` 4、`migrate.spec.ts` 2、`diag.spec.ts` 1、`menu.spec.ts` 6、`compare.spec.ts` 3、`static.spec.ts` 12 種尺寸；`security.spec.ts` 的識別資料測試改寫成查編碼過的形式 |
| 識別資料不外流（P1-10） | 用過班級座號、暱稱、老師觀察記錄、報告、設定之後，所有請求的網址（原文與解碼）、標頭、內容、WebSocket 裡，**原文、網址編碼（大小寫）、Base64、Base64URL、十六進位、`\u` 跳脫、UTF-16 Base64 都找不到**；沒有連到別的網站；Chrome 與 WebKit 都通過 |
| 老師觀察記錄 | 不要求相機（攔截 `getUserMedia`，計 0 次）；報告標成老師觀察、不算進系統合計；對話框通過自動無障礙檢查 |
| 12 種尺寸（360×800 到 1920×1080，含 844×390 橫放手機、1180×820 平板橫放） | 相機關著、選單、設定、說明、報告、遠距大字都沒有溢出、按鈕沒被蓋住 |

修正過程中自己改出來、也被測試抓到並修好的：遠距大字在 1366×1024、1920×1080 整頁多出 4 像素；手機上上課步驟卡被影像區蓋住；844×390 選單的收藏鈕被分頁列蓋住；比較的階段數值表打開時沒畫；一次測試跑到了舊的 `dist`（測試流程的錯，建置改成分開執行）。

## 8. 修正前後截圖

前 = 正式網站 v0.3.1，後 = 本機 v0.4.0 建置。同樣的尺寸、同樣的操作，只開網頁、按選單，不開鏡頭、不輸入資料（`e2e/before-after.mjs`）。

| | 修正前（v0.3.1） | 修正後（v0.4.0） |
| --- | --- | --- |
| 動作選單 1366×768 | ![前](docs/audit/v0.4/before-1366x768-picker.jpg) | ![後](docs/audit/v0.4/after-1366x768-picker.jpg) |
| 相機關著 1366×768 | ![前](docs/audit/v0.4/before-1366x768-off.jpg) | ![後](docs/audit/v0.4/after-1366x768-off.jpg) |
| 比較 1366×768 | ![前](docs/audit/v0.4/before-1366x768-compare.jpg) | ![後](docs/audit/v0.4/after-1366x768-compare.jpg) |
| 動作選單 390×844 | ![前](docs/audit/v0.4/before-390x844-picker.jpg) | ![後](docs/audit/v0.4/after-390x844-picker.jpg) |
| 相機關著 390×844 | ![前](docs/audit/v0.4/before-390x844-off.jpg) | ![後](docs/audit/v0.4/after-390x844-off.jpg) |

新增的畫面：[比較工具](docs/audit/compare-tools-1366.jpg)、[條件不同不並列](docs/audit/compare-blocked-1366.jpg)、[手機比較](docs/audit/compare-tools-390.jpg)、[選單分區](docs/audit/menu-1366.jpg)、[老師觀察記錄](docs/audit/observe-1280.jpg)。畫面裡的人來自公開影片，班級座號是編的。

## 9. 裝置狀態

| 裝置 | 狀態 |
| --- | --- |
| MacBook Air（Intel Iris Plus），Chrome 158 | 自動測試全部在這台跑。顯示卡偶爾停住（第 2 節） |
| 同一台的 Playwright WebKit | 自動測試；**不是 Safari 本身** |
| 模擬的手機、平板尺寸（12 種） | 只是視窗大小與觸控旗標，**不是實機** |
| iPad、iPhone、Android、Chromebook、Windows（Chrome、Edge）、macOS Safari、Firefox | **沒有測過** |

## 10. 潛在風險（知道，還沒完全解決）

1. **正式網站沒有防嵌入與權限標頭**（GitHub Pages 做不到）。Cloudflare 設定已備好，部署要擁有者決定。
2. **同網域的其他專案讀得到這個網站的瀏覽器儲存空間**（班級名單、課堂紀錄）。要搬到獨立網域才能解決。
3. **顯示卡驅動造成的當機無法根除**；沒有 WebGL 的裝置沒有分析退路，只能用老師觀察記錄。
4. **驗證只有開發集**。非目標動作的誤算還在（低手傳球、深蹲、伏地挺身、投籃、弓箭步、上手傳球，在別的動作的影片裡各被算出 1–3 次）。像「雙手放在身體前面抬起被當成低手傳球」「快速揮手被當成揮拍」這類誤認，之前的數字見 [docs/AUDIT-v0.2.md](docs/AUDIT-v0.2.md) 第 5 節。
5. 接力交棒的判定混合兩個人的動作，結果只記在一位學生名下。
6. 拍攝方向只用肩寬÷軀幹長粗分，體型會影響；比較時可能誤擋或漏擋。
7. CodeQL 6 項仍開著（第 4 節）。
8. GitHub 帳號或主機被入侵時，所有防護都可以一起被改。請開兩步驟驗證。
9. 匿名報告在人數很少時仍可能猜得出是誰。
10. 課堂鎖定的 PIN 是防誤觸，不是身分驗證。
11. **Dependabot 提醒 #1（中度，推送後出現）**：`experiments/movenet/package-lock.json` 裡的 `glob` 7.2.3（GHSA-c6wh-w8c3-cv3g：路徑含大括號時，`ignore` 樣式會失效）。來源是 MoveNet 可行性實驗：`@tensorflow-models/pose-detection` → `rimraf` 3 → `glob` 7。**這個資料夾不進網站、不進 `dist/`**，實驗程式也沒有呼叫 `rimraf`。修正版是 `glob` 14，但 `rimraf` 3 只接受 7 版，Dependabot 自己試著更新也失敗了（2026-12-09）。所以沒有處理，也沒有關閉提醒。網站本身 `npm audit` 0 個漏洞。
12. CI 的 Linux 版 WebKit 放不出畫布做的假鏡頭（第 7 節）。真的鏡頭在 Linux 上的 WebKit 瀏覽器（例如 GNOME Web）能不能用，**沒有驗證**。

## 11. 還沒驗證的

- **任何國中小學生、實際課堂。** 動作品質的判定沒有科學效度的證據；規則測試通過不等於判定是準的。
- **任何實機**（見第 9 節）。戶外陽光、投影布幕、3 公尺外看不看得清楚。
- Linux 版 WebKit 上要畫面的 2 項相機測試（CI 略過，第 7 節）；Linux 上 WebKit 瀏覽器的真鏡頭。
- 真的 Cloudflare 部署、HTTPS 下的標頭。
- 真的 Excel、Numbers、LibreOffice；真的報讀軟體。
- 第三方滲透測試。

## 12. 需要專案擁有者決定的

1. 推送與部署 v0.4.0 到 GitHub Pages：**2026-12-09 擁有者同意，已完成**（正式網址不變；結果在第 7 節）。
2. **Cloudflare Pages**：用自己的帳號登入、連結儲存庫，先當測試部署；確認沒問題再決定要不要換正式網址（步驟在 [DEPLOYMENT](docs/DEPLOYMENT.md)）。
3. **保留測試集**：要有開發時沒看過的影片（最好是課堂、固定鏡頭、取得同意），才能算出不是開發集的數字。
4. 用上課的平板照 [FIELD-TEST](docs/FIELD-TEST.md) 的 A 表走一次。
5. Dependabot 提醒 #1（`experiments/movenet`）：保留實驗資料夾並讓提醒開著，或刪掉這個實驗（第 10 節第 11 項）。
