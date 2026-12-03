// 負責：老師主動按「存到這台裝置」時，把記憶體裡的片段重新畫成一支影片檔下載。這是唯一會把影像寫出記憶體的地方。
// 不負責：詢問與說明（app.ts 先用對話框確認）。檔案只下載到本機，不上傳。
import type { Clip } from './clips';
import { Overlay } from './overlay';
import { download } from './report';

export async function exportClip(c: Clip, mirror: boolean): Promise<'ok' | 'unsupported'> {
  const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
  const cv = document.createElement('canvas');
  if (!type || !cv.captureStream || c.frames.length < 2) return 'unsupported';
  const size = { w: Math.min(960, c.w), h: Math.round((Math.min(960, c.w) * c.h) / c.w) };
  const ov = new Overlay(cv);
  const paint = async (i: number) => {
    const f = c.frames[i];
    const bm = f.img ? await createImageBitmap(f.img).catch(() => null) : null;
    ov.draw(f.pose, { mirror, skeletonOnly: !bm, minVisibility: 0.5, highlight: f.highlight, highlightTone: f.tone, hand: c.hand, showGuide: false, guide: 'tall', guideReady: false, source: bm, size });
    bm?.close();
  };
  await paint(0);
  const rec = new MediaRecorder(cv.captureStream(30), { mimeType: type, videoBitsPerSecond: 4_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((r) => { rec.onstop = () => r(); });
  rec.start();
  const t0 = c.frames[0].t, wall = performance.now();
  for (let i = 0; i < c.frames.length; i++) {
    await paint(i);
    const wait = (c.frames[Math.min(i + 1, c.frames.length - 1)].t - t0) - (performance.now() - wall);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
  await new Promise((r) => setTimeout(r, 150));
  rec.stop();
  await stopped;
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  download(`pe-motion-${c.actionId}-${c.label.replace(/\s+/g, '')}.${ext}`, new Blob(chunks, { type: type.split(';')[0] }));
  return 'ok';
}
