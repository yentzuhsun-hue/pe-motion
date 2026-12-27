// 驗收用的 CSS viewport（手機、平板直橫、電腦）
export const VIEWPORTS = [
  // 360×600：2026-12-12 擁有者用自己的手機回報「下方操作區太大」，那支手機扣掉網址列約 360×600
  // 320×568、430×932、667×375：v0.5.0 改版要求的測試尺寸（最小的手機、大手機、小手機橫放）
  ['phone', 320, 568], ['phone', 360, 600], ['phone', 360, 800], ['phone', 390, 844], ['phone', 430, 932], ['phone', 667, 375], ['phone', 844, 390],
  ['tablet', 768, 1024], ['tablet', 820, 1180], ['tablet', 834, 1194], ['tablet', 1024, 768], ['tablet', 1180, 820], ['tablet', 1366, 1024],
  ['desktop', 1366, 768], ['desktop', 1440, 900], ['desktop', 1920, 1080],
];
/** Linux 版 WebKit（GitHub 的檢查）：畫面上看不到的 <video>（App 的影片是 display: none，另外畫到畫布）play() 會成功，時間卻停在 0。
 *  2026-12-28 同一支影片一次只換一個條件試出來的；和 App 的程式無關，macOS 的 WebKit 與 Chrome 不會。測試時把每個影片放到左上角 2×2 點、幾乎透明，一直算「看得到」。 */
export async function pinVideos(target) {
  await target.addInitScript(() => {
    const pin = () => {
      for (const v of document.querySelectorAll('video:not([data-pin])')) {
        if (v.closest('.vd-box')) continue; // 影片預覽本來就看得到
        v.dataset.pin = '';
        for (const [k, x] of Object.entries({ display: 'block', visibility: 'visible', position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0.01', 'z-index': '2147483647', 'pointer-events': 'none' })) v.style.setProperty(k, x, 'important');
      }
    };
    new MutationObserver(pin).observe(document, { childList: true, subtree: true });
  });
}
/** 在 App 載入前把鏡頭換成測試影片；影片由 page.route 從本機檔案提供。這不是真的鏡頭。
 *  E2E_DIRECT_CAM=1（direct）：給放不出畫布串流的瀏覽器。串流照樣交給 App，要求、允許、停止、被拿走都走原本的流程，只有 <video> 改成直接播同一支影片。 */
export async function fakeCamera(page, file, baseURL, { deny = 0, canvas = false } = {}) {
  const direct = !!process.env.E2E_DIRECT_CAM;
  const url = new URL('__cam__.webm', baseURL).href;
  await page.route('**/__cam__.webm', (r) => r.fulfill({ path: file, contentType: 'video/webm', headers: { 'accept-ranges': 'none' } }));
  await page.addInitScript(([src, n, viaCanvas, direct]) => {
    let left = n;
    if (!navigator.mediaDevices) return;
    if (direct) {
      const P = HTMLMediaElement.prototype, own = Object.getOwnPropertyDescriptor(P, 'srcObject'), given = new WeakMap();
      Object.defineProperty(P, 'srcObject', {
        configurable: true, enumerable: own.enumerable,
        get() { return given.get(this) ?? own.get.call(this); },
        set(s) {
          if (s?.__film) { given.set(this, s); this.loop = true; this.src = s.__film; return; }
          if (given.delete(this)) { this.loop = false; this.removeAttribute('src'); this.load(); }
          own.set.call(this, s);
        },
      });
    }
    const md = MediaDevices.prototype; // 改在 prototype：WebKit 會回收 navigator.mediaDevices 的包裝物件，直接掛在上面的會不見
    md.getUserMedia = async (c) => {
      window.__gum = (window.__gum ?? 0) + 1;
      if (left-- > 0) throw new DOMException('Permission denied', 'NotAllowedError');
      // __busy = N：接下來 N 次開鏡頭都說「正在被使用」（剛關掉的鏡頭還沒放開）
      if (window.__busy > 0) { window.__busy--; throw new DOMException('Could not start video source', 'NotReadableError'); }
      const v = document.createElement('video');
      // 先抓成 blob：WebKit 的影片載入不經過 page.route
      v.src = URL.createObjectURL(await (await fetch(src)).blob()); v.muted = true; v.loop = true; v.playsInline = true;
      v.style.cssText = 'position:fixed;left:0;top:0;width:64px;height:36px;opacity:0.01;pointer-events:none';
      document.body.appendChild(v); await v.play(); window.__cam = v;
      if (v.captureStream && !viaCanvas && !direct) { const s = v.captureStream(); window.__stream = s; return s; }
      // WebKit 沒有 video.captureStream：畫到 canvas 再轉。__freeze = true 時停止更新，模擬鏡頭凍住（串流還是 live）
      const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
      const g = cv.getContext('2d'); const tick = () => { if (!window.__freeze) g.drawImage(v, 0, 0); if (!direct) requestAnimationFrame(tick); }; tick(); if (direct) v.pause();
      const s = cv.captureStream(30); window.__stream = s; if (direct) s.__film = v.src; return s;
    };
    md.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'fake', label: '測試影片', groupId: '' }];
  }, [url, deny, canvas, direct]);
}
