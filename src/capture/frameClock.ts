// 負責：每一幀「鏡頭實際拍下」的時間。用 requestVideoFrameCallback 的 captureTime（Chrome 對鏡頭畫面有提供），
// 沒有時退回 expectedDisplayTime，再沒有就用呼叫當下的時間。起跑反應時間要和嗶聲同一個時間基準，所以需要它。
// 不負責：推論與畫面。

export class FrameClock {
  private last: { mediaTime: number; t: number; source: 'capture' | 'display' | 'callback' } | null = null;
  private video: HTMLVideoElement | null = null;

  attach(video: HTMLVideoElement): void {
    if (this.video === video || !('requestVideoFrameCallback' in video)) return;
    this.video = video;
    const cb = (now: number, meta: VideoFrameCallbackMetadata) => {
      const t = meta.captureTime ?? meta.expectedDisplayTime ?? now;
      this.last = { mediaTime: meta.mediaTime, t, source: meta.captureTime !== undefined ? 'capture' : meta.expectedDisplayTime !== undefined ? 'display' : 'callback' };
      video.requestVideoFrameCallback(cb);
    };
    video.requestVideoFrameCallback(cb);
  }

  /** 目前這一幀的拍攝時間；對不上（同一幀資料還沒來）時回傳 undefined */
  timeOf(video: HTMLVideoElement): number | undefined {
    if (!this.last || Math.abs(this.last.mediaTime - video.currentTime) > 0.001) return undefined;
    return this.last.t;
  }

  get source(): string { return this.last?.source ?? 'none'; }
}
