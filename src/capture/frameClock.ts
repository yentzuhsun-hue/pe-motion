// 負責：每一幀「鏡頭實際拍下」的時間。用 requestVideoFrameCallback 的 captureTime（Chrome 對鏡頭畫面有提供），
// 沒有時退回 expectedDisplayTime，再沒有就用呼叫當下的時間。起跑反應時間要和嗶聲同一個時間基準，所以需要它。
// 不負責：推論與畫面。

export class FrameClock {
  private last: { mediaTime: number; t: number; source: 'capture' | 'display' | 'callback' } | null = null;
  private video: HTMLVideoElement | null = null;

  private presented = -1;
  private lastAt = performance.now();

  /** onFrames：從上次到現在鏡頭送來幾張（網頁來不及處理的也算），用來量相機 FPS */
  constructor(private onFrames?: (n: number, now: number) => void) {}

  attach(video: HTMLVideoElement): void {
    if (this.video === video || !('requestVideoFrameCallback' in video)) return;
    this.video = video;
    const cb = (now: number, meta: VideoFrameCallbackMetadata) => {
      const t = meta.captureTime ?? meta.expectedDisplayTime ?? now;
      this.last = { mediaTime: meta.mediaTime, t, source: meta.captureTime !== undefined ? 'capture' : meta.expectedDisplayTime !== undefined ? 'display' : 'callback' };
      const n = this.presented < 0 || meta.presentedFrames < this.presented ? 1 : meta.presentedFrames - this.presented;
      this.presented = meta.presentedFrames;
      this.lastAt = performance.now();
      this.onFrames?.(Math.min(n, 10), now);
      video.requestVideoFrameCallback(cb);
    };
    video.requestVideoFrameCallback(cb);
  }

  /** 目前這一幀的拍攝時間；對不上（同一幀資料還沒來）時回傳 undefined */
  timeOf(video: HTMLVideoElement): number | undefined {
    if (!this.last || Math.abs(this.last.mediaTime - video.currentTime) > 0.001) return undefined;
    return this.last.t;
  }

  /**
   * 多久沒有收到新的畫面（毫秒）。鏡頭凍住時 currentTime 還會一直走、串流也還是 live，只有這裡看得出來。
   * 瀏覽器不支援時回傳 0（不監看）。
   */
  stalledMs(): number { return this.video ? performance.now() - this.lastAt : 0; }
  /** 重新開始算：剛開鏡頭、分頁剛切回來 */
  touch(): void { this.lastAt = performance.now(); }

  get source(): string { return this.last?.source ?? 'none'; }
}
