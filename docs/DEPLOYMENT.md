# 部署與標頭

## 目前的正式網站

GitHub Pages：<https://yentzuhsun-hue.github.io/pe-motion/>，`gh-pages` 分支，內容是 `npm run build` 的 `dist/`。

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

**我的建議是 B。** 一次解決標頭與隔離，網址改成 `pe-motion.pages.dev` 這一類，原網址放一頁轉址說明。

搬家注意：

- 班級名單、設定、自訂規則、離線檔案**不會跟著過去**（不同來源）。規則可以先匯出再匯入；班級名單要重打一次。
- 使用者要重新允許相機、重新下載離線版。
- 舊網址至少留一個學期，並發布一版會自己移除 Service Worker 的頁面，免得舊版一直被快取提供。

**正式網址沒有更動。** 要不要搬、搬去哪裡由你決定。

## 標頭設定檔

來源是 [deploy/headers.json](../deploy/headers.json)，`node scripts/headers.mjs` 產生：

- `deploy/_headers`：Cloudflare Pages、Netlify。放進 `dist/` 再部署。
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

把 `dist/` 的內容放到 `gh-pages` 分支。部署後跑：

```bash
E2E_URL=https://yentzuhsun-hue.github.io/pe-motion/ npx playwright test --project=chrome offline flow analysis devices
node e2e/network.mjs https://yentzuhsun-hue.github.io/pe-motion/ docs/NETWORK.md
```

`security` 那一組會放入惡意內容，**只在本機跑**，設了 `E2E_URL` 會自動略過。

**回復**：把 `gh-pages` 還原到上一個提交再推送。裝置上的 Service Worker 會把它當成一版新的，整包核對後換過去。
