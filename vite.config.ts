// 負責：Vite 建置與 Vitest 測試設定。base 用相對路徑，讓 dist/ 可以放在任何資料夾或隨身碟直接開。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  test: { include: ['src/**/*.test.ts'] },
});
