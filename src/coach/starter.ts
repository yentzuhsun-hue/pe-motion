// 負責：起跑口令與起跑訊號——「各就位」→（marksMs 後）「預備」→ 穩住後隨機 1–3 秒 → 嗶。
// 預備穩住之後、嗶聲之前有動作就判搶跑，取消訊號，說「搶跑了，重來一次」。
// 嗶聲的時間用 Web Audio 排程，並換算成與畫面幀相同的時間基準（performance.now），扣掉喇叭輸出延遲。
// 不負責：反應時間計算（rules/trial.ts 用 signal 事件與腳抬起的時間算）、畫面（ui/app.ts）。

import { CONFIG } from '../config';
import type { Voice } from './coach';

/** 發出嗶聲；回傳「聲音實際從喇叭出來」的時間（performance.now 基準） */
export interface Beeper { schedule(atPerfMs: number): number; cancel(): void }

export class WebAudioBeeper implements Beeper {
  private ctx: AudioContext | null = null;
  /** 喇叭延遲自我檢查量到、瀏覽器沒回報的額外延遲（毫秒），例：藍牙喇叭 */
  extraMs = 0;
  private osc: OscillatorNode | null = null;
  /** 第一次按開始時建立（瀏覽器要求使用者互動後才能播聲音） */
  unlock(): void { this.ctx ??= new AudioContext(); void this.ctx.resume().catch(() => {}); } // 還沒恢復就關掉時會失敗，不是錯誤
  schedule(atPerfMs: number): number {
    this.unlock();
    const ctx = this.ctx!;
    // 把 performance.now 換成 AudioContext 時間：getOutputTimestamp 給一組同時刻的對照
    const ts = ctx.getOutputTimestamp?.();
    const perfNow = ts?.performanceTime ?? performance.now();
    const ctxNow = ts?.contextTime ?? ctx.currentTime;
    const startCtx = ctxNow + Math.max(0, atPerfMs - perfNow) / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = CONFIG.start.beepHz;
    gain.gain.value = 0.6;
    osc.connect(gain).connect(ctx.destination);
    osc.start(startCtx);
    osc.stop(startCtx + CONFIG.start.beepMs / 1000);
    this.osc = osc;
    const latency = (ctx.outputLatency || ctx.baseLatency || 0) * 1000;
    return perfNow + (startCtx - ctxNow) * 1000 + latency + this.extraMs;
  }
  cancel(): void { try { this.osc?.stop(); } catch { /* 已經停了 */ } this.osc = null; }
  /** 停止相機、離開頁面：把聲音輸出也關掉，下次按開始再開 */
  close(): void { this.cancel(); const c = this.ctx; this.ctx = null; if (c && c.state !== 'closed') void c.close().catch(() => {}); }
}

export type StarterPhase = 'idle' | 'marks' | 'set' | 'armed' | 'go' | 'false';

export interface StarterOutput {
  phase: StarterPhase;
  /** 畫面上的大字口令（空字串 = 不顯示） */
  text: string;
  /** 這一幀發生的系統事件（交給 trial 引擎 notify） */
  events: { name: 'marks' | 'set' | 'signal'; t: number }[];
  falseStart: boolean;
}

export class Starter {
  phase: StarterPhase = 'idle';
  private marksAt = 0;
  private setAt = 0;
  private signalAt = 0;
  private base: number[] | null = null;
  private pending: StarterOutput['events'] = [];

  constructor(private voice: Voice, private beeper: Beeper, private rand: () => number = Math.random) {}

  /** 老師按開始 */
  begin(now: number): void {
    this.phase = 'marks'; this.marksAt = now; this.base = null;
    this.voice.say('各就位', true);
    this.pending.push({ name: 'marks', t: now });
  }

  cancel(): void { this.beeper.cancel(); this.phase = 'idle'; this.base = null; }

  /**
   * 每幀呼叫。motion = 用來判斷搶跑的量（例：髖部與兩腳的高度，身高單位），缺值的項目不比。
   */
  update(now: number, motion: (number | undefined)[]): StarterOutput {
    const C = CONFIG.start;
    const events = this.pending; this.pending = [];
    let falseStart = false;
    if (this.phase === 'marks' && now - this.marksAt >= C.marksMs) {
      this.phase = 'set'; this.setAt = now;
      this.voice.say('預備', true);
      events.push({ name: 'set', t: now });
    } else if (this.phase === 'set' && now - this.setAt >= C.setSettleMs) {
      // 預備姿勢穩住：記下基準，排好嗶聲
      this.base = motion.map((x) => x ?? NaN);
      const delay = C.minDelayMs + this.rand() * (C.maxDelayMs - C.minDelayMs);
      this.signalAt = this.beeper.schedule(now + delay);
      this.phase = 'armed';
    } else if (this.phase === 'armed') {
      const moved = this.base && motion.some((x, i) => x !== undefined && Number.isFinite(this.base![i]) && Math.abs(x - this.base![i]) > C.falseStartDelta);
      if (moved && now < this.signalAt) {
        this.beeper.cancel(); this.phase = 'false'; falseStart = true;
        this.voice.say('搶跑了，重來一次', true);
      } else if (now >= this.signalAt) {
        this.phase = 'go';
        events.push({ name: 'signal', t: this.signalAt });
      }
    }
    const text = this.phase === 'marks' ? '各就位' : this.phase === 'set' || this.phase === 'armed' ? '預備' : this.phase === 'false' ? '搶跑了，重來一次' : '';
    return { phase: this.phase, text, events, falseStart };
  }
}
