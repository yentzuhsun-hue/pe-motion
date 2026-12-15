# 實際網路連線紀錄

> 由 `e2e/network.mjs` 產生。對象：<https://yentzuhsun-hue.github.io/pe-motion/>，2026-12-15，macOS，Chrome 159.0.8154.59（無視窗模式）。

**方法**：讀 Chrome 自己的底層網路紀錄（NetLog），不是攔 `fetch`／`XHR`。網頁、背景執行緒、Service Worker、語音、DNS、TCP／QUIC 連線都在裡面。每個流程用全新的瀏覽器設定檔，做完再等 6 秒。畫面來自公開影片做成的假攝影機，沒有任何學生資料。

| 流程 | 網頁發出的請求 | 連到自己網站以外 | 有送出內容（非 GET） | 被 CSP 擋下的目的地 |
| --- | --- | --- | --- | --- |
| 打開網頁、看說明、設定、課堂與資料、選動作 | 22 | 沒有 | 沒有 | — |
| 相機：對位、做 2 下、延遲重播、重看、教師數據、結束這組、停止（第 1 次沒走完：TimeoutError: page.waitForFunction: Timeout 60000ms exceeded.；重試後走完，兩次的連線都列入） | 24 | 沒有 | 沒有 | odml.pa.googleapis.com |
| 球體辨識（背景執行緒） | 25 | 沒有 | 沒有 | — |
| 麥克風：喇叭延遲檢查 | 22 | 沒有 | 沒有 | — |
| 影片匯入、片段分析、存成影片檔 | 24 | 沒有 | 沒有 | — |
| 課後報告：三種內容、兩種格式（第 1 次沒走完：TimeoutError: page.waitForFunction: Timeout 90000ms exceeded.；重試後走完，兩次的連線都列入） | 24 | 沒有 | 沒有 | odml.pa.googleapis.com |
| 下載離線版 | 22 | 沒有 | 沒有 | — |
| 輸入班級、座號與代號，做 1 下，開報告（記號測試）（第 1 次沒走完：TimeoutError: page.waitForFunction: Timeout 60000ms exceeded.；重試後走完，兩次的連線都列入） | 24 | 沒有 | 沒有 | odml.pa.googleapis.com |
| 對照組：一個故意連到 example.com 的空白頁 | 1 | **example.com** | 沒有 | — |

**請求的用途與資料類型**：到 `yentzuhsun-hue.github.io` 的都是 GET，拿程式（HTML、JS、CSS、圖示）、姿態與球體模型、WASM。請求裡沒有班級、座號、暱稱、影像、座標（`e2e/security.spec.ts` 另外檢查網址與內容）。和任何網站一樣，主機（GitHub）看得到 IP、瀏覽器版本和時間。

**對照組**：最後一列故意從空白頁連到 `example.com`，紀錄裡抓得到，表示這個方法看得見對外連線。

**記號測試**：把一個不會自然出現的字串（`ZQXCANARY701`）當成班級名稱和學生代號輸入，做 1 下、打開報告。這個流程錄下 Chrome 送出的**每一個位元組**（TLS 加密之前），再找這個字串：送出 23433 位元組，記號出現 0 次。

**瀏覽器自己的連線**（不是這個網頁發起的）：www.gstatic.com、content-autofill.googleapis.com、optimizationguide-pa.googleapis.com。其中 `content-autofill.googleapis.com` 是 Chrome 的自動填入：網頁上有輸入欄位時，Chrome 會送出「瀏覽器版本」和「這組欄位結構」的雜湊數字，向 Google 查這些欄位可能是什麼；**不包含輸入的內容**（記號測試沒有找到）。空白頁的對照組沒有這個連線。學校可以用 Chrome 的政策關掉自動填入。`update.googleapis.com` 是 Chrome 自己的更新檢查，`www.gstatic.com` 是 Chrome 取得加密金鑰。DNS 查過的其他名稱：www.gstatic.com、content-autofill.googleapis.com、optimizationguide-pa.googleapis.com、example.com。

**語音**：這台電腦的中文語音：本機 21、雲端 0。系統只用標示為本機（`localService`）的語音。這個標示由瀏覽器提供，Android 與 iOS 上是否真的完全離線合成，沒有驗證。

**這份紀錄不能證明的事**：其他瀏覽器、其他裝置、瀏覽器外掛、作業系統的行為；未來版本；以及這個網站的主機被換掉內容之後的行為。
