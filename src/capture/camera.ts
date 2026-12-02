// 負責：攝影機——列出裝置、開啟指定解析度與幀率（優先 60 FPS）、切換鏡頭、停止，並回報實際拿到的幀率。
// 也負責把使用者選的影片檔當成畫面來源（不能用鏡頭的環境、或要看錄好的影片時）；檔案只在本機讀，不上傳、不留存。
// 不負責：鏡像（只是顯示效果，由 ui/overlay.ts 處理）與任何推論。影像只餵給本機的 <video>，不上傳。

import { CONFIG } from '../config';

export interface CameraInfo { deviceId: string; label: string }

export class Camera {
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private fileUrl: string | null = null;

  constructor(video: HTMLVideoElement) { this.video = video; }

  async list(): Promise<CameraInfo[]> {
    const devs = await navigator.mediaDevices.enumerateDevices();
    return devs.filter((d) => d.kind === 'videoinput')
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `鏡頭 ${i + 1}` }));
  }

  /** 鏡頭實際給的幀率（不一定等於要求的值） */
  captureFps = 0;

  async start(width: number, height: number, deviceId?: string, fps: number = CONFIG.perf.captureFps): Promise<void> {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw Object.assign(new Error('這個瀏覽器無法使用鏡頭。請用 Chrome / Edge，並從 localhost 或 https 開啟。'), { name: 'CameraUnsupportedError' });
    }
    const open = (id?: string) => navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps },
        ...(id ? { deviceId: { exact: id } } : { facingMode: 'user' }),
      },
    });
    try {
      this.stream = await open(deviceId);
    } catch (e) {
      // 設定裡存的鏡頭已經拔掉或換了一台：改用預設鏡頭
      const name = (e as { name?: string }).name;
      if (!deviceId || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw e;
      console.info('[capture] 找不到設定裡的鏡頭，改用預設鏡頭');
      this.stream = await open();
    }
    this.captureFps = Math.round(this.stream.getVideoTracks()[0]?.getSettings().frameRate ?? 0);
    console.info(`[capture] 要求 ${width}×${height}@${fps}，實際 ${this.stream.getVideoTracks()[0]?.getSettings().width}×${this.stream.getVideoTracks()[0]?.getSettings().height}@${this.captureFps}`);
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
  }

  /** 現在的畫面來源是影片檔，不是鏡頭 */
  get isFile(): boolean { return this.fileUrl !== null; }

  async startFile(file: Blob): Promise<void> {
    this.stop();
    const v = this.video;
    this.fileUrl = URL.createObjectURL(file);
    this.captureFps = 0;
    v.srcObject = null;
    v.muted = true;
    v.playsInline = true;
    v.loop = true;
    v.src = this.fileUrl;
    try { await v.play(); }
    catch (e) {
      this.stop();
      console.error('[capture] 影片打不開', e);
      throw Object.assign(new Error('影片打不開'), { name: 'VideoFileError' });
    }
  }

  /** 影片檔：回到開頭並播放（開始計數時不循環，同一次動作才不會重複算） */
  restartFile(loop: boolean): void {
    if (!this.isFile) return;
    this.video.loop = loop;
    this.video.currentTime = 0;
    void this.video.play().catch(() => {});
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.fileUrl) {
      this.video.removeAttribute('src');
      this.video.load();
      URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = null;
    }
  }

  get resolution(): string { return `${this.video.videoWidth}×${this.video.videoHeight}`; }
}
