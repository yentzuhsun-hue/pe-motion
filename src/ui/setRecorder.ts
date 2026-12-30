// 負責：把一整組練習錄成影片（畫面＋骨架＋次數）。使用者在練習設定打開「錄下整組」才會錄。
// 不負責：儲存、分享（videoDialog.ts，只有使用者自己按才會發生）；什麼時候開始、結束（app.ts）。
//
// 隱私：錄到的內容只放在這個分頁的記憶體，不寫入、不上傳、不錄聲音。換同學、換動作、停相機、離開頁面就丟掉；
//       開「只看骨架」時，已經錄到影像的也立刻丟掉。
//
// 用自己的畫布重畫一次，不直接錄螢幕上那張：螢幕上會切去看重播、延遲畫面、對位框，錄下來的要一直是練習本身。
import type { PosePoint } from '../pose/landmarker';
import { Overlay, type DrawOptions } from './overlay';
import { palette } from './theme/theme';

/** 一組最多錄多久；留最近幾組（每分鐘約 19 MB，三組都錄滿約 170 MB） */
export const MAX_SET_MS = 180_000;
export const MAX_SET_VIDEOS = 3;
const LONG_SIDE = 1280;
const BITS = 2_500_000;
/** 太短的不留（按開始又馬上結束） */
const MIN_MS = 500;

/** MP4 優先：iPhone、電腦、通訊軟體都打得開；不行才用 WebM */
const TYPES = ['video/mp4;codecs=avc1.4d0028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
export function videoType(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null;
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

/**
 * 畫布 → 影片串流。畫好一張就叫一次 push，自己一張一張交：讓瀏覽器定時去抓的話，
 * 分析忙的時候會漏掉一半以上（實測 116 張只錄到 63 張，影片一頓一頓）。
 * 沒有 requestFrame 的瀏覽器（例：Firefox）才用定時的，push 什麼都不做。
 */
export function canvasStream(cv: HTMLCanvasElement): { stream: MediaStream; push: () => void } {
  const stream = cv.captureStream(0), track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
  if (typeof track?.requestFrame === 'function') return { stream, push: () => track.requestFrame() };
  stream.getTracks().forEach((t) => t.stop());
  return { stream: cv.captureStream(30), push: () => {} };
}

/** 影片大小：長邊最多 1280，寬高都是偶數（H.264 的要求），比例不變 */
export function videoSize(w: number, h: number, long = LONG_SIDE): { w: number; h: number } {
  const k = Math.min(1, long / Math.max(w, h, 1)), even = (x: number) => Math.max(2, Math.round((x * k) / 2) * 2);
  return { w: even(w), h: even(h) };
}

/** 有要錄、但沒有留下整組的影片：為什麼 */
export type NoVideo = 'short' | 'skeleton' | 'failed';
/** 「存影片」視窗裡的說明。已經打開「錄下整組」的，不能再叫他去打開 */
export const NO_VIDEO: Record<NoVideo, string> = {
  short: '這一組錄到的太短，沒有留下整組的影片。',
  skeleton: '打開「只看骨架」之前錄的影片已經丟掉。',
  failed: '這一組沒有錄成整組的影片。可以改用手機、電腦的螢幕錄影。',
};

export interface SetVideo {
  id: number;
  setNo: number;
  /** 例：第 1 組整組 */
  label: string;
  blob: Blob;
  ms: number;
  /** 有拍到人的影像；false = 只有骨架 */
  hasImage: boolean;
  /** 沒有錄到整組的原因：錄滿時間、手機轉向、瀏覽器中斷 */
  cut: 'limit' | 'rotate' | 'stopped' | null;
  /** 做完的時間（檔名用） */
  at: Date;
  /** 已經存過或分享過：換人時不用再問 */
  saved: boolean;
}

interface Session {
  setNo: number;
  /** 影片長邊最多幾像素 */
  long: number;
  /** 畫好一張就交一張給錄影機 */
  push: () => void;
  rec: MediaRecorder | null;
  parts: Promise<ArrayBuffer>[];
  size: { w: number; h: number };
  aspect: number;
  ms: number;
  lastAt: number | null;
  hasImage: boolean;
  cut: SetVideo['cut'];
  /** 丟掉：之後才送到的資料一律不收 */
  dropped: boolean;
  /** 收尾完的影片；丟掉、太短、沒有資料時是 null */
  done: Promise<SetVideo | null>;
}

export class SetRecorder {
  videos: SetVideo[] = [];
  onChange: () => void = () => {};
  /** 最近一組有要錄、卻沒有留下影片的原因；本來就沒有要錄是 null */
  why: NoVideo | null = null;
  private cv: HTMLCanvasElement | null = null;
  private ov: Overlay | null = null;
  private cur: Session | null = null;
  private finishing: Promise<void> | null = null;
  private seq = 0;

  /** 這一組要錄（真的有畫面時才開始錄）。long：影片長邊最多幾像素，慢的裝置錄小一點 */
  begin(setNo: number, long = LONG_SIDE): void {
    this.discard();
    this.why = null;
    if (!videoType()) return;
    this.cur = { setNo, long, push: () => {}, rec: null, parts: [], size: { w: 0, h: 0 }, aspect: 0, ms: 0, lastAt: null, hasImage: false, cut: null, dropped: false, done: Promise.resolve(null) };
  }

  /** 「存影片」視窗要不要多說一句。最近一組沒留下、清單裡卻有前幾組的：要說清楚，免得把前一組當成這一組存走 */
  note(): string | null {
    if (!this.why) return this.videos.length ? null : '想存整組：到練習設定打開「錄下整組」，下一次就會從頭錄到尾。';
    return NO_VIDEO[this.why] + (this.videos.length && this.why !== 'skeleton' ? '清單裡的整組影片是前幾組的。' : '');
  }

  /** 這一組有沒有在錄（暫停中也算） */
  get active(): boolean { return this.cur !== null; }
  /** 正在錄，而且還沒因為錄滿、轉向而停下來 */
  get recording(): boolean { return this.cur !== null && !this.cur.cut; }
  /** 剛結束、檔案還在收尾 */
  get pending(): Promise<void> | null { return this.finishing; }
  get unsaved(): number { return this.videos.filter((v) => !v.saved).length; }
  get bytes(): number { return this.videos.reduce((s, v) => s + v.blob.size, 0); }

  /** 練習中的每一張分析畫面：重畫到錄影用的畫布。骨架和影像永遠是同一張 */
  frame(video: { el: CanvasImageSource; w: number; h: number }, pose: PosePoint[] | null, o: Omit<DrawOptions, 'source' | 'size' | 'showGuide' | 'guide' | 'guideReady'>, caption: string, now: number): void {
    const s = this.cur;
    if (!s || s.cut || !video.w || !video.h) return;
    const aspect = video.w / video.h;
    if (!s.rec) { s.size = videoSize(video.w, video.h, s.long); s.aspect = aspect; }
    // 手機轉向：影片的寬高不能中途改，錄到這裡為止
    else if (Math.abs(aspect / s.aspect - 1) > 0.02) { this.cutAt(s, 'rotate'); return; }
    this.cv ??= document.createElement('canvas');
    this.ov ??= new Overlay(this.cv);
    this.ov.draw(pose, { ...o, showGuide: false, guide: 'tall', guideReady: false, source: video.el, size: s.size });
    this.caption(caption, s.size);
    if (!o.skeletonOnly) s.hasImage = true;
    if (!s.rec) this.start(s);
    if (s.rec?.state === 'paused') { s.rec.resume(); s.lastAt = null; }
    s.push();
    if (s.lastAt !== null) s.ms += Math.min(1000, Math.max(0, now - s.lastAt));
    s.lastAt = now;
    if (s.ms >= MAX_SET_MS) this.cutAt(s, 'limit');
  }

  /** 沒有在做（暫停、重新對位、切到別的分頁）：停住不錄，影片裡不會有一段不動的畫面 */
  idle(): void {
    const s = this.cur;
    if (!s) return;
    s.lastAt = null;
    if (s.rec?.state === 'recording') s.rec.pause();
  }

  /** 一組做完：收尾成一支影片 */
  finish(): void {
    const s = this.cur;
    this.cur = null;
    if (!s?.rec) { if (s) this.why ??= 'short'; return; }
    if (s.rec.state !== 'inactive') s.rec.stop();
    const token = this.token;
    const p: Promise<void> = s.done.then((v) => {
      if (this.finishing === p) this.finishing = null;
      // 同一組重錄過就換掉；只留最近幾組
      if (v && token === this.token) this.videos = [...this.videos.filter((x) => x.setNo !== v.setNo), v].slice(-MAX_SET_VIDEOS);
      else if (!v && token === this.token) this.why ??= s.ms < MIN_MS ? 'short' : 'failed';
      this.onChange();
    });
    this.finishing = p;
  }

  /** 丟掉正在錄的這一組（重來、不要這一組） */
  discard(): void {
    const s = this.cur;
    this.cur = null;
    if (s) this.drop(s);
  }

  /** 換人、停相機：全部丟掉，錄影畫布上的最後一張也塗掉 */
  clear(): void {
    this.discard();
    this.token++;
    this.finishing = null;
    this.why = null;
    const had = this.videos.length > 0;
    this.videos = [];
    if (this.cv) { this.cv.width = 0; this.cv.height = 0; }
    if (had) this.onChange();
  }

  /** 開「只看骨架」：錄到影像的全部丟掉；正在錄的那一組從現在起重新錄（只有骨架） */
  dropImages(): void {
    const s = this.cur, lost = !!s?.hasImage || !!this.finishing || this.videos.some((v) => v.hasImage);
    if (s?.hasImage) this.begin(s.setNo, s.long);
    if (lost) this.why = 'skeleton';
    this.token++;
    this.videos = this.videos.filter((v) => !v.hasImage);
    this.onChange();
  }

  /** 全部丟掉之後才收尾完的影片不能再放進來 */
  private token = 0;

  private start(s: Session): void {
    const type = videoType();
    try {
      const { stream, push } = canvasStream(this.cv!);
      s.push = push;
      const rec = new MediaRecorder(stream, { mimeType: type!, videoBitsPerSecond: BITS });
      // 每秒交出一小段，換成一般的記憶體；一次收整支的話，瀏覽器可能會先暫存到硬碟
      rec.ondataavailable = (e) => { if (e.data.size && !s.dropped) s.parts.push(e.data.arrayBuffer()); };
      s.done = new Promise((resolve) => {
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          // 不是自己停的（系統收走編碼器）：留下已經錄到的
          if (this.cur === s && !s.cut) s.cut = 'stopped';
          void Promise.all(s.parts).then((bufs): SetVideo | null => {
            s.parts = [];
            if (s.dropped || s.ms < MIN_MS || !bufs.length) return null;
            return { id: ++this.seq, setNo: s.setNo, label: `第 ${s.setNo} 組整組`, blob: new Blob(bufs, { type: (rec.mimeType || type!).split(';')[0] }), ms: s.ms, hasImage: s.hasImage, cut: s.cut, at: new Date(), saved: false };
          }).catch(() => null).then(resolve);
        };
      });
      rec.start(1000);
      s.rec = rec;
    } catch (e) {
      // 編碼器開不起來：這一組不錄，練習照常
      console.warn('[錄影] 開不起來', (e as Error)?.message ?? e);
      s.dropped = true;
      this.cur = null;
      this.why = 'failed';
    }
  }

  private cutAt(s: Session, why: 'limit' | 'rotate'): void {
    s.cut = why;
    if (s.rec && s.rec.state !== 'inactive') s.rec.stop();
  }

  private drop(s: Session): void {
    s.dropped = true;
    s.parts = [];
    if (s.rec && s.rec.state !== 'inactive') s.rec.stop();
  }

  /** 左上角一小條：動作與次數。不寫座號、暱稱，也不寫評等（離開這個畫面就沒有說明，容易被當成分數） */
  private caption(text: string, size: { w: number; h: number }): void {
    const g = this.cv!.getContext('2d')!, p = palette(), k = Math.min(size.w, size.h) / 720, pad = 14 * k, bh = 48 * k;
    g.save();
    g.font = `800 ${Math.round(28 * k)}px system-ui, sans-serif`;
    const tw = g.measureText(text).width;
    g.fillStyle = p.bg; g.globalAlpha = 0.82;
    g.beginPath(); g.roundRect(16 * k, 16 * k, tw + pad * 2, bh, 12 * k); g.fill();
    g.fillStyle = p.text; g.globalAlpha = 1; g.textBaseline = 'middle';
    g.fillText(text, 16 * k + pad, 16 * k + bh / 2);
    g.restore();
  }
}
