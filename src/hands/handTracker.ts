// 負責：練習中看手腕——切出手的那一小塊畫面送到背景執行緒（handWorker.ts），結果交給 FollowThrough 整理成「這一次有沒有壓腕」。
// 上一張還沒算完就不送下一張；手沒舉起來、動太快（一定糊掉）時不送，省電也不拖慢骨架。
// 圖只在記憶體裡、算完就丟，不存、不上傳。不負責：怎麼算（wrist.ts）、畫面與紀錄（ui/app.ts）。
import { CONFIG } from '../config';
import { spawn } from '../security/spawn';
import type { FromWorker, ToWorker } from './handWorker';
import handWorkerUrl from './handWorker.ts?worker&url';
import { armView, FollowThrough, handCrop, isRaised, isSideOn, toCrop, wristTurn, type ArmView, type CropArm, type Side, type WristResult } from './wrist';

export class HandTracker {
  private worker: Worker | null = null;
  /** 模型載入好、可以看了 */
  ready = false;
  private closed = false;
  private lastSent = -Infinity;
  private last: { t: number; a: ArmView } | null = null;
  /** 正在算的那一張：當時的手臂（切下來那塊的座標） */
  private pending: { t: number; arm: CropArm; rep: number } | null = null;
  private follow = new FollowThrough();
  /** 第幾次動作：上一次送出、這一次才算完的結果不能算進來 */
  private rep = 0;
  lastMs = 0;
  /** 送了幾張、採用幾張（除錯用） */
  sent = 0;
  used = 0;

  load(): Promise<void> {
    const w = spawn(handWorkerUrl);
    this.worker = w;
    return new Promise((resolve, reject) => {
      w.onerror = (e) => { reject(new Error(e.message || '背景執行緒載入失敗')); this.close(); };
      w.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type === 'ready') { this.ready = true; resolve(); }
        else if (m.type === 'error') { console.error('[hands]', m.message); reject(new Error(m.message)); }
        else if (!this.closed) this.onResult(m);
      };
      this.send({ type: 'load', base: new URL(import.meta.env.BASE_URL, document.baseURI).href });
    });
  }

  private send(m: ToWorker, transfer: Transferable[] = []): void { this.worker?.postMessage(m, transfer); }

  private onResult(m: Extract<FromWorker, { type: 'result' }>): void {
    const q = this.pending;
    this.pending = null;
    this.lastMs = m.ms;
    if (!q || q.rep !== this.rep || q.t !== m.t) return;
    if (!m.hit || !isSideOn(m.hit)) return;
    this.used++;
    this.follow.hand(m.t, wristTurn(m.hit, q.arm));
  }

  /** 每一幀新的骨架呼叫一次（練習中） */
  offer(video: HTMLVideoElement, pose: { image: { x: number; y: number }[]; visibility: number[] } | null, side: Side, t: number): void {
    const W = video.videoWidth, H = video.videoHeight;
    const a = pose && W ? armView(pose.image, pose.visibility, side, W, H) : null;
    this.follow.frame(t, a);
    const prev = this.last;
    this.last = a ? { t, a } : null;
    if (!a || !this.ready || this.pending || video.readyState < 2 || t - this.lastSent < CONFIG.hands.minIntervalMs || !isRaised(a)) return;
    // 手動太快會糊掉，送了也看不清楚；速度用軀幹長當單位（每秒幾個 L）
    if (!prev || t <= prev.t || Math.hypot(a.wrist.x - prev.a.wrist.x, a.wrist.y - prev.a.wrist.y) / a.L / ((t - prev.t) / 1000) > CONFIG.hands.maxSpeed) return;
    const c = handCrop(a);
    if (!c) return;
    const size = Math.round(c.size), x = Math.round(c.x), y = Math.round(c.y), out = Math.min(CONFIG.hands.sendPx, size);
    const arm = toCrop(a, { x, y, size }), q = { t, arm, rep: this.rep };
    this.pending = q;
    this.lastSent = t;
    this.sent++;
    // 超出畫面的部分是透明的，不影響
    createImageBitmap(video, x, y, size, size, { resizeWidth: out, resizeHeight: out }).catch(() => createImageBitmap(video, x, y, size, size))
      .then((bm) => { if (this.worker) this.send({ type: 'detect', bm, t, arm, side }, [bm]); else bm.close(); }, () => { if (this.pending === q) this.pending = null; });
  }

  /** 一次動作做完：這一次的手腕；看不清楚是 null */
  finish(): WristResult | null { this.rep++; return this.follow.finish(); }

  /** 中斷、換人、換動作：之前看到的都不算 */
  reset(): void { this.rep++; this.follow.reset(); this.last = null; }

  close(): void { this.closed = true; this.worker?.terminate(); this.worker = null; this.ready = false; this.pending = null; this.reset(); }
}
