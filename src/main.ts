// 負責：程式進入點，建立 App。
// 不負責：任何邏輯。
import { registerOffline } from './offline/client';
import { App } from './ui/app';

const app = new App();
// 只在開發伺服器：讓 console 能檢查畫面狀態（正式版不會有這行）
if (import.meta.env.DEV) (globalThis as unknown as { __app: App }).__app = app;
void app.init();
void registerOffline();
