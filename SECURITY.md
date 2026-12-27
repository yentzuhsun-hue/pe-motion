# 安全政策

PE MOTION 是純前端網頁，沒有後端、沒有帳號、沒有資料庫。影像、骨架座標、課堂紀錄都在使用者自己的裝置上。

**沒有任何軟體可以保證完全安全。** 這份文件寫的是：防了什麼、怎麼驗證、哪些防不了。逐項結果和證據在 [AUDIT.md](AUDIT.md)，威脅分析在 [THREAT_MODEL.md](THREAT_MODEL.md)，學生資料怎麼處理在 [PRIVACY.md](PRIVACY.md)。

## 支援的版本

只支援線上最新版：<https://yentzuhsun-hue.github.io/pe-motion/>。版本號在右上角「?」最下面。舊版不修。

## 發現漏洞怎麼回報

1. 到 GitHub 專案的 **Security → Report a vulnerability** 私下回報：<https://github.com/yentzuhsun-hue/pe-motion/security/advisories/new>
2. 請寫：版本號、瀏覽器、步驟、會造成什麼影響。
3. **不要附上真實學生的影像、姓名、班級座號。** 請用編出來的資料重現。
4. 修好之前請不要公開細節。

這是一位老師維護的專案，沒有專職資安人員，也沒有獎金。我們會盡快看，但不能保證固定的回覆時間。

## 防護與驗證方式

| 防什麼 | 怎麼做 | 怎麼驗證 |
| --- | --- | --- |
| 輸入內容被當成網頁程式（XSS） | 所有畫面都用會自動跳脫的模板（`src/ui/html.ts`）；Trusted Types；CSP 不准行內程式與行內樣式 | `html.test.ts` 檢查原始碼沒有其他寫法；`security.spec.ts` 用被污染的設定、規則、紀錄實際打開每個畫面 |
| 匯出的檔案在 Excel 變成公式 | 文字欄位加引號、公式前綴加單引號；數字維持數字 | `csv.test.ts`（逗號、分號、Tab 三種分隔） |
| 惡意或壞掉的規則檔 | 白名單結構、大小、深度、數量、數值範圍；不能蓋掉內建規則；安全門檻不能用匯入放寬 | `registry.test.ts`，含 400 次隨機竄改 |
| 相機、麥克風沒關掉 | 串流先放區域變數，確認要求還有效才採用；停止、離開、切走 2 分鐘都會關 | `camera.test.ts`、`micLifecycle.test.ts`、`security.spec.ts` |
| 資料被送出去 | CSP 只准連自己的網站；背景執行緒繼承同一份 CSP；語音只用本機的 | [docs/NETWORK.md](docs/NETWORK.md) 用瀏覽器底層紀錄量實際連線 |
| 模型、程式被換掉或混到別版 | 模型與 WASM 固定版本，使用前核對完整 SHA-256；進入點有 SRI；離線快取整包核對後才切換；**快取命中時每次交出前也核對**，被改過的刪掉重抓；模型網址帶 `?sha256=` 指名內容；下載被轉到網站外面就不收 | `offline.spec.ts` 實際竄改模型、做出壞掉的更新；`sw.spec.ts` 竄改快取內容與標頭、多分頁更新、多版本並存、轉址 |
| 離線時安全政策跟著消失 | Service Worker 交出的回應補上和主機同一份安全標頭（`deploy/headers.json` 產生），離線、快取、主機三種情況一致 | `sw.spec.ts`「安全標頭和主機設定同一份」 |
| 套件有漏洞或被植入 | 版本寫死、安裝時不執行套件腳本、`npm audit`、Dependabot、[SBOM](docs/security/sbom.cdx.json) | `npm run security`；[持續整合](.github/workflows/security.yml)每次推送與每週一再跑一次 |
| 上面這些在別台電腦也成立 | 持續整合另有瀏覽器工作：Ubuntu 上的 Chrome 與 WebKit 跑不需要影片的瀏覽器測試，WebKit 另外用 4 支公開影片跑開相機、看影片的測試；截圖保留 14 天 | 本機模擬（不放影片）：123 項通過、113 項略過、0 失敗。GitHub 上（2026-12-09）：第 1 次有 3 項失敗，都是 Linux 測試環境才有的差異；修正後兩個工作都通過。Linux 版 WebKit 那時略過 2 項要畫面的相機測試（[AUDIT](AUDIT.md) 第 7 節）；2026-12-28 找到原因，現在也會跑（第 60 節） |

## 已知限制（防不了、或還沒做）

- **GitHub Pages 不能設定 HTTP 標頭。** 所以第一次開啟（Service Worker 還沒接手）時，`frame-ancestors`、`X-Content-Type-Options`、`Permissions-Policy` **沒有生效**。Service Worker 接手後從快取交出的回應會補上，但不能取代主機的標頭。別的網站可以用 iframe 包住這個網頁；程式發現被包住時不會啟動，但這只是減輕。
- **Cloudflare Pages：2026-12-12 測試部署到 https://pe-motion.pages.dev/**（擁有者登入、只授權這個儲存庫）。真的主機上安全標頭全部生效，和 `deploy/headers.json` 逐字相同；Cloudflare 另外會加 `access-control-allow-origin: *` 與連線失敗回報（NEL，送到 `a.nel.cloudflare.com`，不含影像或座標）。**正式網址還是 GitHub Pages**，要不要換由擁有者決定。步驟、舊網址退場、資料不自動搬移的作法見 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。
- **同一個網域的其他專案。** `yentzuhsun-hue.github.io` 底下的所有專案共用瀏覽器儲存空間與相機授權。同網域的另一個網頁如果有問題，讀得到這裡的班級名單。解法是用獨立網域。
- **主機或 GitHub 帳號被入侵。** 能改網站內容的人就能改任何防護，SHA-256 也會一起被改。請替 GitHub 帳號開兩步驟驗證。
- **裝置本身不安全**：瀏覽器外掛、惡意軟體、別人能用的共用電腦、螢幕錄影，網頁管不到。
- **匯出的檔案**：存到下載資料夾之後，系統管不到。
- **課堂鎖定的 PIN 是防誤觸**，不是身分驗證。會用開發者工具的人解得開。
- 自動測試只在 macOS 的 Chrome 與 Playwright WebKit 跑過（加上還沒實際執行的 CI 瀏覽器工作）。**模擬的手機尺寸不是實機。** 沒有請第三方做滲透測試。
- **CodeQL 開著的提醒：0 項**（2026-12-12）。之前的 9 項逐項重看過：#21（舊網址退場用的 Service Worker 少一道來源檢查）是真的，已修正；其餘 8 項判斷是誤報或風險已處理，擁有者交由 Claude 處理後在 GitHub 上附理由關閉（理由在 [AUDIT.md](AUDIT.md) 第 4 節）。之後新出現的提醒要逐項看。
- 顯示卡驅動造成的當機網頁無法根除，只能停下、保留紀錄、限制重試次數、改用輕量模式或不開相機的老師觀察記錄。
