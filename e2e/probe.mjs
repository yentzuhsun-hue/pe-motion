// 負責：跑影片測試之前，先看這台電腦的 WebKit 做不做得到：有沒有 WebGL2（分析一定要有）、4 支測試影片播不播得動、畫布串流放不放得出來、能不能錄影。
// 沒有 WebGL2 或影片播不動就結束碼 1：早點停下來說明原因，不要讓上百項測試一項一項逾時。
// 用法：node e2e/probe.mjs [headed] [別的影片檔…]（headed 要有螢幕，Linux 用 xvfb-run）。這是測試環境的紀錄，不代表真的 iPad。
import { existsSync, readFileSync } from 'node:fs';
import { webkit } from '@playwright/test';

const films = JSON.parse(readFileSync('e2e/videos.lock.json', 'utf8')).files.map((f) => f.path).filter((n) => existsSync(`dev/videos/${n}`));
const headed = process.argv.includes('headed'), extra = process.argv.slice(2).filter((a) => /\.(webm|mp4|ogv|mkv)$/.test(a)), b = await webkit.launch({ headless: !headed }), page = await b.newPage();
// 只攔這個假網站的要求：Linux 版 WebKit 播 blob: 影片時也會經過攔截，被回一個網頁就播不了
await page.route((u) => u.protocol === 'http:', (r) => {
  const n = new URL(r.request().url()).pathname.slice(1);
  if (extra.includes(n)) return r.fulfill({ path: n, contentType: n.endsWith('mp4') ? 'video/mp4' : 'video/webm' });
  return films.includes(n) ? r.fulfill({ path: `dev/videos/${n}`, contentType: 'video/webm' }) : r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>probe</title><body>' });
});
await page.goto('http://localhost/');
const out = await page.evaluate(async (names) => {
  const wait = (ms) => new Promise((k) => setTimeout(k, ms)), late = (p, ms) => Promise.race([p.then(() => '好', (e) => `${e.name}：${e.message}`), wait(ms).then(() => '逾時')]);
  const gl = document.createElement('canvas').getContext('webgl2'), info = gl?.getExtension('WEBGL_debug_renderer_info');
  const res = {
    webgl2: gl ? { 顯示卡: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER), 浮點畫布: !!gl.getExtension('EXT_color_buffer_float'), 半精度: !!gl.getExtension('EXT_color_buffer_half_float') } : null,
    處理器: navigator.hardwareConcurrency, 錄影: typeof MediaRecorder === 'undefined' ? '沒有' : ['video/mp4', 'video/webm', 'video/webm;codecs=vp8'].filter((t) => MediaRecorder.isTypeSupported(t)).join('、') || '沒有支援的格式', 影片: {},
    說可以播: Object.fromEntries(['video/webm', 'video/webm; codecs="vp8"', 'video/webm; codecs="vp9"', 'video/mp4', 'video/mp4; codecs="avc1.42E01E"', 'video/ogg; codecs="theora"'].map((t) => [t, document.createElement('video').canPlayType(t) || '不行'])),
  };
  const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
  const play = async (v) => {
    v.muted = true; v.playsInline = true; document.body.append(v);
    const said = await late(v.play(), 5000), t0 = v.currentTime; let n = 0;
    if ('requestVideoFrameCallback' in v) { const cb = () => { n++; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb); }
    await wait(1500);
    let light = 0;
    if (v.videoWidth) { cv.width = v.videoWidth; cv.height = v.videoHeight; g.drawImage(v, 0, 0); const d = g.getImageData(0, 0, cv.width, cv.height).data; for (let i = 0; i < d.length; i += 4000) light = Math.max(light, d[i], d[i + 1], d[i + 2]); }
    v.remove();
    return { play: said, 大小: `${v.videoWidth}×${v.videoHeight}`, 走了幾秒: +(v.currentTime - t0).toFixed(2), 新畫面: n, 最亮: light, 錯誤: v.error?.message ?? '' };
  };
  for (const n of names) { const v = document.createElement('video'), blob = await (await fetch(`/${n}`)).blob(); v.src = URL.createObjectURL(blob); res.影片[n] = { ...(await play(v)), 位元組: blob.size, 類型: blob.type }; }
  const c = document.createElement('canvas'); c.width = 320; c.height = 240; const q = c.getContext('2d'), id = setInterval(() => { q.fillStyle = `hsl(${Date.now() % 360} 80% 60%)`; q.fillRect(0, 0, 320, 240); }, 40);
  if (c.captureStream) { const v = document.createElement('video'); v.srcObject = c.captureStream(30); res.畫布串流 = await play(v); } else res.畫布串流 = '沒有這個功能';
  clearInterval(id);
  return res;
}, [...films, ...extra]);
console.log(`WebKit ${b.version()}，${process.platform} ${process.arch}，${headed ? '有螢幕' : '無螢幕'}\n${JSON.stringify(out, null, 1)}`);
await b.close();
const bad = [...(out.webgl2 ? [] : ['沒有 WebGL2']), ...(films.length ? [] : ['沒有測試影片（npm run setup:videos）']), ...Object.entries(out.影片).filter(([, r]) => !(r.走了幾秒 > 0.3 && r.最亮 > 30)).map(([n]) => `${n} 播不動`)];
if (bad.length) { console.error(`這台電腦跑不了影片測試：${bad.join('、')}`); process.exit(1); }
