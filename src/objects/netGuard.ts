// 負責：背景執行緒的第二道防線——在載入 MediaPipe 之前，把會對外連線的功能換掉或關掉。
// 第一道是 CSP：Worker 由 security/spawn.ts 用 blob 建立，會繼承 index.html 的 CSP（connect-src 'self'），由瀏覽器擋。
// 這裡只是以防某個瀏覽器沒有照規格繼承 CSP。攔 fetch/XHR 本身不能證明「所有連線都被擋住」；實際連線紀錄見 docs/NETWORK.md。
// 一定要是 Worker 的第一個 import。
const sameOrigin = (u: string | URL) => { const x = new URL(String(u), self.location.origin === 'null' ? undefined : self.location.href); return x.origin === self.location.origin || x.protocol === 'blob:' || x.protocol === 'data:'; };
const deny = () => { throw new TypeError('只允許連回自己的網站'); };
const realFetch = self.fetch.bind(self);
self.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : input;
  return sameOrigin(url) ? realFetch(input, init) : Promise.reject(new TypeError('只允許連回自己的網站'));
};
const XHR = self.XMLHttpRequest;
if (XHR) {
  const open = XHR.prototype.open as (...a: unknown[]) => void;
  XHR.prototype.open = function (this: XMLHttpRequest, method: string, url: string, ...rest: unknown[]) {
    if (!sameOrigin(url)) deny();
    return open.call(this, method, url, ...rest);
  } as typeof XHR.prototype.open;
}
if ('sendBeacon' in self.navigator) Object.defineProperty(self.navigator, 'sendBeacon', { value: () => false });
// 這個 Worker 用不到的連線方式，整個拿掉
for (const k of ['WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'BroadcastChannel']) if (k in self) Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false });
export {};
