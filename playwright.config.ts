// 負責：瀏覽器測試設定。測的是正式版 dist/（先 npm run build）。
// Chrome 用電腦上安裝的 Chrome；WebKit 是 Playwright 的 WebKit，和 iPhone／iPad 的 Safari 同一個引擎，但不是真機。
// 用真的顯示卡。這台電腦（Intel 內顯）偶爾會在無頭模式逾時、整個顯示卡程序重啟，那一次測試就會失敗，所以允許重試一次。量效能另外用 e2e/perf.mjs 開真的顯示卡。
// 影片：dev/videos 的公開影片（不進版本庫）當作假鏡頭。沒有這些影片時，需要真人畫面的測試會自動略過。
import { defineConfig, devices } from '@playwright/test';

// 本機測試伺服器的埠；同一台電腦有別的測試在跑時用 E2E_PORT 換一個（codex-review/README.md）
const PORT = Number(process.env.E2E_PORT) || 4173;
// E2E_SOFT=1：Chrome 不用顯示卡，全部用處理器畫。這台 Intel Mac 的顯示卡會被測試卡死（2026-12-22 重設 18 次、畫面服務當掉），不用影片的測試都可以這樣跑；見 docs/GPU.md
const SOFT = process.env.E2E_SOFT ? ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
const BASE = process.env.E2E_URL ?? `http://localhost:${PORT}/`;
// 不用顯示卡時，模型在模擬的顯示卡上每秒只跑 1 張，影片測試會跟不上。先寫一筆「這台顯示卡最近出過問題」，
// 讓 App 自己改用輕量模式（正式功能：處理器跑模型，每秒最多 15 張）
const LIGHT = SOFT.length ? { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'pe-motion.device', value: JSON.stringify({ gpuFailures: 1, lastFailureAt: Date.now() }) }] }] } : undefined;
export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.spec\.ts/,
  timeout: 240_000,
  retries: 1,
  workers: 1,
  reporter: [['list']],
  outputDir: 'node_modules/.e2e-results',
  // 離線快取會搶在 page.route 前面處理請求，假鏡頭的影片就送不進來；離線測試自己打開
  // 點不到的按鈕 60 秒就停，錯誤訊息會寫是哪一顆；不設的話會等到整項測試逾時（4 分鐘），什麼都看不出來
  use: { actionTimeout: 60_000, baseURL: BASE, storageState: LIGHT, trace: 'off', serviceWorkers: 'block', screenshot: process.env.CI ? 'only-on-failure' : 'off' }, // 沒過時的畫面：GitHub 上看不到螢幕，要留一張
  webServer: process.env.E2E_URL ? undefined : { command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory dist`, port: PORT, reuseExistingServer: true },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', ...SOFT] } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
