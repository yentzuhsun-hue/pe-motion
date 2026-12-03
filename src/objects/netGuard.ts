// 負責：在背景執行緒擋掉連到其他網站的請求。
// 為什麼需要：網頁的 Content-Security-Policy（index.html）不會套用到從檔案載入的 Worker，
// 而 MediaPipe 內建會把使用統計送到 Google。這裡在載入 MediaPipe 之前先把 fetch / XHR 換掉，只准連回自己的網站。
// 一定要是 Worker 的第一個 import。
const sameOrigin = (u: string | URL) => { const x = new URL(String(u), self.location.href); return x.origin === self.location.origin || x.protocol === 'blob:' || x.protocol === 'data:'; };
const realFetch = self.fetch.bind(self);
self.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : input;
  return sameOrigin(url) ? realFetch(input, init) : Promise.reject(new TypeError('只允許連回自己的網站'));
};
const XHR = self.XMLHttpRequest;
if (XHR) {
  const open = XHR.prototype.open as (...a: unknown[]) => void;
  XHR.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    if (!sameOrigin(url)) throw new TypeError('只允許連回自己的網站');
    return open.call(this, method, url, ...rest);
  } as typeof XHR.prototype.open;
}
if ('sendBeacon' in self.navigator) Object.defineProperty(self.navigator, 'sendBeacon', { value: () => false });
export {};
