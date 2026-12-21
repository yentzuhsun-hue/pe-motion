// 負責：攝影機——列出裝置、開啟指定解析度與幀率（優先 60 FPS）、切換鏡頭、停止，並回報實際拿到的幀率。
// 也負責把使用者選的影片檔當成畫面來源（不能用鏡頭的環境、或要看錄好的影片時）；檔案只在本機讀，不上傳、不留存。
// 不負責：鏡像（只是顯示效果，由 ui/overlay.ts 處理）與任何推論。影像只餵給本機的 <video>，不上傳。

import { CONFIG } from '../config';

export interface CameraInfo { deviceId: string; label: string }
/** 前鏡頭（user）、後鏡頭（environment） */
export type Facing = 'user' | 'environment';

/** 等待期間使用者按了停止、或改開別的來源：不是錯誤，呼叫的人安靜結束就好 */
const superseded = () => Object.assign(new Error('已經停止或改成別的來源'), { name: 'SupersededError' });
export const isSuperseded = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'SupersededError';
const release = (s: MediaStream): void => s.getTracks().forEach((t) => t.stop());

/** 超廣角鏡頭：iPhone 的 Safari 會列出「後置超廣角相機」這類名稱；沒有授權前名稱是空的，找不到就不提供 */
export function ultraWideCamera(list: readonly CameraInfo[]): CameraInfo | null {
  return list.find((c) => /ultra[\s-]?wide|超廣角|超广角/i.test(c.label)) ?? null;
}

export class Camera {
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private fileUrl: string | null = null;
  /** 鏡頭自己中斷（拔掉、被其他程式拿走、系統關掉）時通知 */
  onEnded: () => void = () => {};
  /** 鏡頭暫時沒有畫面（true，例：來電）／畫面回來了（false） */
  onMute: (muted: boolean) => void = () => {};
  /** 沒有指定哪一台鏡頭時要哪一邊（手機：前或後） */
  facingPref: Facing = 'user';
  /** 實際開到的是哪一邊；電腦的鏡頭通常不回報，是 '' */
  facing: Facing | '' = '';

  constructor(video: HTMLVideoElement) { this.video = video; }

  async list(): Promise<CameraInfo[]> {
    const devs = await navigator.mediaDevices.enumerateDevices();
    return devs.filter((d) => d.kind === 'videoinput')
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `鏡頭 ${i + 1}` }));
  }

  /** 鏡頭實際給的幀率（不一定等於要求的值） */
  captureFps = 0;

  /**
   * 開鏡頭。新拿到的串流先放在區域變數，確認「這次要求還算數」之後才寫進 this.stream。
   * 競態的例子：要求 A 還在等授權，使用者改選鏡頭 B；B 先拿到，A 才被允許。以前 A 會蓋掉 B，B 就再也關不掉、鏡頭燈一直亮。
   */
  async start(width: number, height: number, deviceId?: string, fps: number = CONFIG.perf.captureFps): Promise<void> {
    this.stop();
    const gen = this.gen;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw Object.assign(new Error('這個瀏覽器無法使用鏡頭。請用 Chrome / Edge，並從 localhost 或 https 開啟。'), { name: 'CameraUnsupportedError' });
    }
    const open = async (id?: string): Promise<MediaStream> => {
      const st = await navigator.mediaDevices.getUserMedia({
        audio: false, // 一般分析不需要聲音，任何情況都不在這裡要求麥克風
        video: {
          width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps },
          ...(id ? { deviceId: { exact: id } } : { facingMode: this.facingPref }),
        },
      });
      if (gen !== this.gen) { release(st); throw superseded(); }
      return st;
    };
    let stream: MediaStream;
    try { stream = await open(deviceId); }
    catch (e) {
      if (gen !== this.gen) throw superseded(); // 等待期間已經停止：不要再開第二次
      // 設定裡存的鏡頭已經拔掉或換了一台：改用預設鏡頭
      const name = (e as { name?: string }).name;
      if (!deviceId || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw e;
      console.info('[capture] 找不到設定裡的鏡頭，改用預設鏡頭');
      stream = await open();
    }
    this.stream = stream;
    const track = stream.getVideoTracks()[0];
    track?.addEventListener?.('ended', () => { if (this.stream === stream) this.onEnded(); });
    // 鏡頭被暫時拿走（iPhone 來電、別的 App 開了相機）：不會 ended，只會 mute，畫面停住；結束後 unmute
    track?.addEventListener?.('mute', () => { if (this.stream === stream) this.onMute(true); });
    track?.addEventListener?.('unmute', () => { if (this.stream === stream) this.onMute(false); });
    const got = track?.getSettings() ?? {};
    this.captureFps = Math.round(got.frameRate ?? 0);
    this.facing = got.facingMode === 'user' || got.facingMode === 'environment' ? got.facingMode : '';
    console.info(`[capture] 要求 ${width}×${height}@${fps}，實際 ${got.width}×${got.height}@${this.captureFps}`);
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    // 鏡頭開了卻沒有送出任何畫面時，play() 會一直等下去：超過時間就說「鏡頭沒有畫面」
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('鏡頭沒有畫面'), { name: 'CameraStalledError' })), CONFIG.perf.cameraFirstFrameMs); });
    try { await Promise.race([this.video.play(), late]); }
    catch (e) { if (gen !== this.gen) throw superseded(); this.stop(); throw e; }
    finally { clearTimeout(timer); }
    if (gen !== this.gen) throw superseded();
  }

  /** 現在有沒有任何鏡頭在送畫面（測試與「確定都關了」用） */
  get live(): boolean { return !!this.stream?.getTracks().some((t) => t.readyState === 'live'); }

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

  /**
   * 鏡頭支援的縮放（Android 的 Chrome 常有；iPhone 的 Safari、電腦的鏡頭通常沒有 → null）。
   * min < 1 的手機可以拉到廣角（同一個鏡頭模組換成超廣角），拍得到更多身體。
   */
  zoomRange(): { min: number; max: number; value: number } | null {
    const tr = this.stream?.getVideoTracks()[0];
    const cap = (tr?.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: { min?: number; max?: number } }) | undefined)?.zoom;
    if (!tr || !cap || cap.min === undefined || cap.max === undefined || !(cap.max > cap.min)) return null;
    const v = (tr.getSettings() as MediaTrackSettings & { zoom?: number }).zoom;
    return { min: cap.min, max: cap.max, value: v ?? 1 };
  }

  /** 改縮放，回傳鏡頭實際給的值；鏡頭不肯改就維持原狀、回傳 null */
  async setZoom(z: number): Promise<number | null> {
    const tr = this.stream?.getVideoTracks()[0], r = this.zoomRange();
    if (!tr || !r) return null;
    try {
      await tr.applyConstraints({ advanced: [{ zoom: Math.min(r.max, Math.max(r.min, z)) } as MediaTrackConstraintSet] });
      return (tr.getSettings() as MediaTrackSettings & { zoom?: number }).zoom ?? null;
    } catch { return null; }
  }

  /** 現在用的是哪一台鏡頭（換超廣角時比對用）；拿不到是 '' */
  get deviceId(): string { return this.stream?.getVideoTracks()[0]?.getSettings().deviceId ?? ''; }

  /** 現在的畫面來源是影片檔，不是鏡頭 */
  get isFile(): boolean { return this.fileUrl !== null; }

  async startFile(file: Blob): Promise<void> {
    this.stop();
    const gen = this.gen, v = this.video;
    this.fileUrl = URL.createObjectURL(file);
    this.captureFps = 0;
    v.srcObject = null;
    v.muted = true;
    v.playsInline = true;
    v.loop = true;
    v.src = this.fileUrl;
    try { await v.play(); }
    catch (e) {
      if (gen !== this.gen) throw superseded();
      this.stop();
      console.error('[capture] 影片打不開', (e as Error).name);
      throw Object.assign(new Error('影片打不開'), { name: 'VideoFileError' });
    }
    if (gen !== this.gen) throw superseded();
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
    if (this.stream) release(this.stream);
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
