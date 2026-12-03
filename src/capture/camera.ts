// 負責：攝影機——列出裝置、開啟指定解析度與幀率（優先 60 FPS）、切換鏡頭、停止，並回報實際拿到的幀率。
// 也負責把使用者選的影片檔當成畫面來源（不能用鏡頭的環境、或要看錄好的影片時）；檔案只在本機讀，不上傳、不留存。
// 不負責：鏡像（只是顯示效果，由 ui/overlay.ts 處理）與任何推論。影像只餵給本機的 <video>，不上傳。

import { CONFIG } from '../config';

export interface CameraInfo { deviceId: string; label: string }

export class Camera {
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private fileUrl: string | null = null;
  /** 鏡頭自己中斷（拔掉、被其他程式拿走、系統關掉）時通知 */
  onEnded: () => void = () => {};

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
    const gen = this.gen;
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
    if (gen !== this.gen) {
      // 等待期間使用者按了停止或改開別的來源：這個鏡頭不能留著開
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
      throw Object.assign(new Error('已經改成別的來源'), { name: 'SupersededError' });
    }
    this.stream.getVideoTracks()[0]?.addEventListener?.('ended', () => this.onEnded());
    this.captureFps = Math.round(this.stream.getVideoTracks()[0]?.getSettings().frameRate ?? 0);
    console.info(`[capture] 要求 ${width}×${height}@${fps}，實際 ${this.stream.getVideoTracks()[0]?.getSettings().width}×${this.stream.getVideoTracks()[0]?.getSettings().height}@${this.captureFps}`);
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    // 鏡頭開了卻沒有送出任何畫面時，play() 會一直等下去：超過時間就說「鏡頭沒有畫面」
    let timer = 0;
    const late = new Promise<never>((_, no) => { timer = window.setTimeout(() => no(Object.assign(new Error('鏡頭沒有畫面'), { name: 'CameraStalledError' })), CONFIG.perf.cameraFirstFrameMs); });
    try { await Promise.race([this.video.play(), late]); }
    catch (e) { if (gen === this.gen) this.stop(); throw e; }
    finally { clearTimeout(timer); }
  }

  /**
   * 不中斷鏡頭，直接改擷取解析度（長邊 px），長寬比和方向不變——比例一變就要重新對位，上課會被打斷。
   * 鏡頭不肯改或改完比例不同時還原，回傳 false。
   */
  async setLongSide(px: number): Promise<boolean> {
    const tr = this.stream?.getVideoTracks()[0], { videoWidth: w, videoHeight: h } = this.video;
    if (!tr || !w || !h) return false;
    const k = px / Math.max(w, h), before = tr.getConstraints();
    try {
      await tr.applyConstraints({ ...before, width: { ideal: Math.round(w * k) }, height: { ideal: Math.round(h * k) } });
      const s = tr.getSettings();
      if (!s.width || !s.height || Math.abs(Math.max(s.width, s.height) / Math.min(s.width, s.height) - Math.max(w, h) / Math.min(w, h)) < 0.02) return true;
      await tr.applyConstraints(before);
    } catch { /* 鏡頭不支援：維持原狀 */ }
    return false;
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

  private gen = 0;
  stop(): void {
    this.gen++;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    if (this.fileUrl) {
      this.video.removeAttribute('src');
      this.video.load();
      URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = null;
    }
  }

  get resolution(): string { return `${this.video.videoWidth}×${this.video.videoHeight}`; }
}
