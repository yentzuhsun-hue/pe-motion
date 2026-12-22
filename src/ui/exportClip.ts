// 負責：把記憶體裡的一個片段（學生的某一次、老師示範）重新畫成影片。照原本的速度畫一遍，幾秒的片段要等幾秒。
// 不負責：儲存、分享與說明（videoDialog.ts，只有使用者自己按才會發生）。
import type { Clip } from './clips';
import { Overlay } from './overlay';
import { canvasStream, videoSize, videoType } from './setRecorder';

/** onProgress：0–1；signal：關掉視窗、換一段時停下來。回傳 null = 這個瀏覽器不能錄，或中途取消 */
export async function renderClip(c: Clip, mirror: boolean, onProgress: (p: number) => void = () => {}, signal?: AbortSignal): Promise<Blob | null> {
  const type = videoType();
  if (!type || c.frames.length < 2) return null;
  const cv = document.createElement('canvas'), size = videoSize(c.w, c.h, 960);
  const ov = new Overlay(cv), g = cv.getContext('2d')!;
  if (c.paint) { cv.width = size.w; cv.height = size.h; }
  const paint = async (i: number) => {
    const f = c.frames[i];
    if (c.paint) { c.paint(g, i, size.w, size.h, mirror); return; }
    const bm = f.img ? await createImageBitmap(f.img).catch(() => null) : null;
    ov.draw(f.pose, { mirror, skeletonOnly: !bm, minVisibility: 0.5, highlight: f.highlight, highlightTone: f.tone, hand: c.hand, showGuide: false, guide: 'tall', guideReady: false, source: bm, size });
    bm?.close();
  };
  await paint(0);
  const { stream, push } = canvasStream(cv);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((r) => { rec.onstop = () => r(); });
  rec.start();
  const t0 = c.frames[0].t, span = Math.max(1, c.frames[c.frames.length - 1].t - t0), wall = performance.now();
  for (let i = 0; i < c.frames.length && !signal?.aborted; i++) {
    await paint(i);
    push();
    onProgress((c.frames[i].t - t0) / span);
    const wait = (c.frames[Math.min(i + 1, c.frames.length - 1)].t - t0) - (performance.now() - wall);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
  if (!signal?.aborted) await new Promise((r) => setTimeout(r, 150));
  if (rec.state !== 'inactive') rec.stop();
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  return signal?.aborted ? null : new Blob(chunks, { type: (rec.mimeType || type).split(';')[0] });
}
