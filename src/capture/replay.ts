// 負責：延遲重播與「重看上一次（慢動作）」——
//   ReplayBuffer：最近幾秒的畫面（JPEG，只在記憶體）與當時的骨架、被提示的部位，超過保留時間就丟掉。
//   ReplayPlayer：決定現在要顯示哪一幀（即時／延遲 N 秒／慢動作重看）。
//   ReplayRecorder：把鏡頭畫面縮小後交給背景執行緒壓成 JPEG（主執行緒每幀約 0.8 毫秒）。
// 不負責：畫骨架（overlay.ts）、按鈕與快捷鍵（app.ts）。
//
// 隱私：畫面只放在記憶體，從不寫入硬碟、不上傳；超過保留時間、換下一位、切到別的分頁、
//       或在設定關掉重播時就清掉。「只看骨架」開著時完全不留畫面，只留骨架座標。

import { spawn } from '../security/spawn';
import replayWorkerUrl from './replayWorker.ts?worker&url';
import type { PosePoint } from '../pose/landmarker';
import type { Tone } from '../coach/coach';

export interface ReplayFrame {
  /** 鏡頭拍下這一幀的時間（與引擎事件同一個時間基準） */
  t: number;
  /** JPEG；還在壓縮、或「只看骨架」時為 null */
  img: Blob | null;
  pose: PosePoint[] | null;
  highlight: string[];
  tone: Tone;
  /** 這一幀的數值（畫角度扇形用） */
  values?: Record<string, number | undefined>;
}

export class ReplayBuffer {
  frames: ReplayFrame[] = [];
  constructor(public keepMs: number) {}

  push(f: ReplayFrame): void {
    const last = this.frames[this.frames.length - 1];
    if (last && f.t <= last.t) return; // 同一幀或時間倒退：不收
    this.frames.push(f);
    const cut = f.t - this.keepMs;
    let i = 0;
    while (i < this.frames.length && this.frames[i].t < cut) i++;
    if (i) this.frames.splice(0, i);
  }

  /** t 當下（含）之前最近的一幀；比最舊的還早就回傳 null */
  at(t: number): ReplayFrame | null {
    const f = this.frames;
    let lo = 0, hi = f.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (f[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans < 0 ? null : f[ans];
  }

  slice(t0: number, t1: number): ReplayFrame[] {
    return this.frames.filter((f) => f.t >= t0 && f.t <= t1);
  }

  /** 緩衝區最舊的一幀距離 t 多久（毫秒）：延遲畫面剛打開、還不夠 N 秒時用 */
  span(t: number): number {
    return this.frames.length ? t - this.frames[0].t : 0;
  }

  bytes(): number {
    return this.frames.reduce((s, f) => s + (f.img?.size ?? 0), 0);
  }

  clear(): void { this.frames = []; }
}

/**
 * 一次動作的重看片段：動作開始前一點點到結束後一點點，最長 maxMs。太長時留最後面那一段；
 * 有 first（這一下最早的關鍵時刻，例：動力鏈的髖先轉）時改成從那裡之前開始留，剪掉的是後面轉回來的部分。
 */
export function clipWindow(endT: number, durationMs: number, first?: number, o = { beforeMs: 600, afterMs: 300, maxMs: 8000 }): [number, number] {
  const t1 = endT + o.afterMs;
  if (first !== undefined) { const t0 = Math.min(first, endT - durationMs) - o.beforeMs; return [t0, Math.min(t1, t0 + o.maxMs)]; }
  const t0 = Math.max(t1 - o.maxMs, endT - durationMs - o.beforeMs);
  return [t0, t1];
}

/**
 * 有「被判斷的那一刻」時，只重看那一刻前 1.5 秒到後 1.2 秒：半速播整次動作要十幾秒，
 * 學生會等不及；剪短後約 6–7 秒（含停 1.2 秒）。
 */
export function focusClip(frames: ReplayFrame[], t: number, beforeMs = 1500, afterMs = 1200): ReplayFrame[] {
  const out = frames.filter((f) => f.t >= t - beforeMs && f.t <= t + afterMs);
  return out.length >= 2 ? out : frames;
}

export type ReplayMode = 'live' | 'delay' | 'clip';

export interface ReplayView {
  mode: ReplayMode;
  frame: ReplayFrame | null;
  /** 片段重看到第幾（0–1），給進度條 */
  progress?: number;
  /** 正停在被判斷的那一刻 */
  frozen?: boolean;
}

/**
 * 片段裡「被判斷的那一刻」：例如下蹲深度看整次動作裡最低的那一幀，軀幹前傾看最超過的那一幀。
 * goal = 目標是要達到一次（找最接近目標的那幀）；否則找最超出範圍的那幀。都在範圍內（且不是 goal）就沒有。
 */
export function judgedFrame(frames: ReplayFrame[], metric: string, range: [number | null, number | null], goal: boolean): ReplayFrame | null {
  const dist = (v: number) => (range[0] !== null && v < range[0] ? range[0] - v : range[1] !== null && v > range[1] ? v - range[1] : 0);
  let best: ReplayFrame | null = null, bestD = goal ? Infinity : 0;
  for (const f of frames) {
    const v = f.values?.[metric];
    if (v === undefined || !Number.isFinite(v)) continue;
    const d = dist(v);
    if (goal ? d < bestD : d > bestD) { best = f; bestD = d; }
  }
  return best;
}

/**
 * 現在要顯示哪一幀。延遲模式：拍攝時間 = 現在 − delayMs；
 * 重看模式：以 speed 倍速從片段開頭播到結尾，結尾停 holdMs 後回到原本的模式。
 */
export class ReplayPlayer {
  delayOn = false;
  private clip: { frames: ReplayFrame[]; wall0: number; freezeT: number | null } | null = null;

  constructor(public delayMs: number, public speed = 0.5, public holdMs = 800, public freezeMs = 1200) {}

  get playingClip(): boolean { return this.clip !== null; }

  /** freezeT：播到這個拍攝時間時停 freezeMs（被判斷的那一刻），再繼續播完 */
  playClip(frames: ReplayFrame[], wallNow: number, freezeT: number | null = null): boolean {
    if (frames.length < 2) return false;
    this.clip = { frames, wall0: wallNow, freezeT };
    return true;
  }

  stopClip(): void { this.clip = null; }

  view(buf: ReplayBuffer, liveT: number, wallNow: number): ReplayView {
    if (this.clip) {
      const { frames, wall0, freezeT } = this.clip;
      const t0 = frames[0].t, t1 = frames[frames.length - 1].t;
      let target = t0 + (wallNow - wall0) * this.speed;
      let frozen = false;
      if (freezeT !== null && target > freezeT) {
        const after = wallNow - wall0 - (freezeT - t0) / this.speed;   // 播到那一刻之後過了多久（牆上時間）
        if (after < this.freezeMs) { target = freezeT; frozen = true; }
        else target = freezeT + (after - this.freezeMs) * this.speed;
      }
      if (target > t1 + this.holdMs * this.speed) this.clip = null;
      else {
        let f = frames[0];
        for (const x of frames) { if (x.t <= target) f = x; else break; }
        return { mode: 'clip', frame: f, progress: Math.min(1, (target - t0) / Math.max(1, t1 - t0)), frozen };
      }
    }
    if (this.delayOn) return { mode: 'delay', frame: buf.at(liveT - this.delayMs) };
    return { mode: 'live', frame: null };
  }
}

/** 重播畫面的寬度：640 × 360 約 26 KB／幀，10 秒（30 FPS）約 8 MB */
export const REPLAY_WIDTH = 640;
/** 背景執行緒還沒壓完的幀超過這個數就先跳過，避免慢的裝置越積越多 */
const MAX_PENDING = 4;

/**
 * 把鏡頭畫面縮小後交給背景執行緒壓成 JPEG，完成後填進那一幀的 img。
 * 不支援 OffscreenCanvas 的瀏覽器：available = false，重播只剩骨架。
 */
export class ReplayRecorder {
  private worker: Worker | null = null;
  private pending = new Map<number, ReplayFrame>();
  private seq = 0;
  private small: HTMLCanvasElement | null = null;
  /** 瀏覽器不支援 createImageBitmap 的縮放參數（舊版 Safari）：先畫到小畫布再轉 */
  private noResize = false;
  dropped = 0;

  get available(): boolean { return typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined'; }

  private ensure(): Worker | null {
    if (this.worker || !this.available) return this.worker;
    this.worker = spawn(replayWorkerUrl);
    this.worker.onmessage = (e: MessageEvent<{ id: number; blob: Blob | null }>) => {
      const f = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      if (f) f.img = e.data.blob;
    };
    return this.worker;
  }

  /** 開始壓這一幀；frame 先放進緩衝區，壓好後 img 才會有值 */
  capture(video: HTMLVideoElement, frame: ReplayFrame): void {
    const w = this.ensure();
    if (!w || !video.videoWidth) return;
    if (this.pending.size >= MAX_PENDING) { this.dropped++; return; }
    const W = Math.min(REPLAY_WIDTH, video.videoWidth);
    const H = Math.round((W * video.videoHeight) / video.videoWidth);
    const id = ++this.seq;
    this.pending.set(id, frame);
    const send = (bm: ImageBitmap) => w.postMessage({ id, bm }, [bm]);
    const fail = () => this.pending.delete(id);
    if (!this.noResize) {
      createImageBitmap(video, { resizeWidth: W, resizeHeight: H, resizeQuality: 'low' }).then(send, () => { this.noResize = true; fail(); });
      return;
    }
    this.small ??= document.createElement('canvas');
    if (this.small.width !== W || this.small.height !== H) { this.small.width = W; this.small.height = H; }
    this.small.getContext('2d')!.drawImage(video, 0, 0, W, H);
    createImageBitmap(this.small).then(send, fail);
  }

  /** 丟掉還在壓的幀（換下一位、關掉重播時） */
  reset(): void { this.pending.clear(); }

  dispose(): void { this.worker?.terminate(); this.worker = null; this.pending.clear(); }
}
