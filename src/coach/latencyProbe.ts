// 負責：喇叭延遲自我檢查（起跑反應時間用）。播幾聲嗶、用同一台電腦的麥克風錄回來，
//       量「排定播放 → 麥克風聽到」的時間，和瀏覽器自己回報的輸出延遲比較，差值就是要補的延遲。
//       藍牙喇叭常比瀏覽器回報的多 100–300 毫秒，不補的話每個學生的反應時間都會被算快。
// 不負責：嗶聲本身（starter.ts）、儲存（ui/settings.ts）。錄到的聲音只在記憶體裡找起點，用完即丟，不存、不上傳。
//
// 已知誤差：量到的是「輸出 + 麥克風輸入」延遲，麥克風輸入延遲（內建麥克風約 5–15 毫秒）無法分開，
// 所以補償時扣掉 CONFIG.start.probe.assumedInputMs。

import { CONFIG } from '../config';

export interface ProbeResult {
  /** 每一聲：排定播放到麥克風聽到的時間（毫秒） */
  roundTripMs: number[];
  /** 瀏覽器回報的輸出延遲（毫秒） */
  reportedMs: number;
  /** 建議額外補償（毫秒）：中位數往返 − 回報 − 假設的麥克風延遲，小於 0 取 0 */
  extraMs: number;
  /** 幾聲之間的差（最大 − 最小），太大代表環境太吵或沒錄到 */
  spreadMs: number;
}

/** 在錄音中找嗶聲起點：前段噪音的 RMS 當底，第一個超過 max(k × 底, 絕對門檻) 的樣本 */
export function findOnset(buf: Float32Array, from: number, noiseUntil: number): number | null {
  const P = CONFIG.start.probe;
  let sum = 0, n = 0;
  for (let i = Math.max(0, from); i < Math.min(noiseUntil, buf.length); i++) { sum += buf[i] * buf[i]; n++; }
  const floor = n ? Math.sqrt(sum / n) : 0;
  const th = Math.max(P.onsetFloorK * floor, P.onsetMin);
  for (let i = noiseUntil; i < buf.length; i++) if (Math.abs(buf[i]) > th) return i;
  return null;
}

/** 錄音節點（public/worklets/pe-rec.js）：CSP 不允許 blob: 腳本，所以是同源靜態檔 */
const WORKLET_URL = `${import.meta.env.BASE_URL}worklets/pe-rec.js`;

/**
 * 唯一會要求麥克風的地方：老師在設定頁按「檢查」才會執行，全程約 4 秒。
 * 不管成功、失敗、逾時、關掉設定、離開頁面，finally 都會停掉麥克風與 AudioContext。
 */
export async function probeSpeakerLatency(signal?: AbortSignal): Promise<ProbeResult> {
  const P = CONFIG.start.probe;
  const aborted = () => Object.assign(new Error('已取消'), { name: 'AbortError' });
  if (signal?.aborted) throw aborted();
  const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  let ctx: AudioContext | null = null;
  const off = () => { stream.getTracks().forEach((t) => t.stop()); if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {}); };
  signal?.addEventListener('abort', off, { once: true });
  /** 等待，途中被取消就立刻中止 */
  const wait = (ms: number) => new Promise<void>((ok, no) => {
    const t = setTimeout(() => { signal?.removeEventListener('abort', stop); ok(); }, ms);
    const stop = () => { clearTimeout(t); no(aborted()); };
    signal?.addEventListener('abort', stop, { once: true });
  });
  try {
    if (signal?.aborted) throw aborted(); // 等授權的時候已經關掉設定
    ctx = new AudioContext();
    await ctx.resume();
    await ctx.audioWorklet.addModule(WORKLET_URL);
    if (signal?.aborted) throw aborted();
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'pe-rec');
    const mute = ctx.createGain(); mute.gain.value = 0; // 錄音節點要接到輸出才會跑，但不要把麥克風放出來
    src.connect(node).connect(mute).connect(ctx.destination);
    const sr = ctx.sampleRate;
    const total = Math.ceil(((P.leadMs + P.beeps * P.gapMs + 400) / 1000) * sr);
    const rec = new Float32Array(total);
    let startFrame: number | null = null;
    node.port.onmessage = (e: MessageEvent<{ frame: number; data: Float32Array }>) => {
      startFrame ??= e.data.frame;
      const off = e.data.frame - startFrame;
      if (off >= 0 && off + e.data.data.length <= total) rec.set(e.data.data, off);
    };
    // 等錄音開始，再排嗶聲。麥克風一直沒有資料就放棄，不能無限等下去（麥克風會一直開著）
    for (let i = 0; startFrame === null; i++) { if (i > 150) throw new Error('麥克風沒有送出聲音'); await wait(20); }
    const t0 = ctx.currentTime + P.leadMs / 1000;
    const scheduled: number[] = [];
    for (let k = 0; k < P.beeps; k++) {
      const at = t0 + (k * P.gapMs) / 1000;
      const osc = ctx.createOscillator(); const g = ctx.createGain();
      osc.frequency.value = CONFIG.start.beepHz; g.gain.value = 0.8;
      osc.connect(g).connect(ctx.destination);
      osc.start(at); osc.stop(at + CONFIG.start.beepMs / 1000);
      scheduled.push(at);
    }
    const reportedMs = (ctx.outputLatency || ctx.baseLatency || 0) * 1000;
    await wait(P.leadMs + P.beeps * P.gapMs + 400);
    node.disconnect(); src.disconnect();
    const roundTripMs: number[] = [];
    for (const at of scheduled) {
      const sched = Math.round(at * sr) - startFrame!;
      // 噪音底：排定時間前 150 毫秒；起點只在排定之後 gapMs 內找
      const onset = findOnset(rec.subarray(0, Math.min(total, sched + Math.round((P.gapMs / 1000) * sr))), sched - Math.round(0.15 * sr), sched);
      if (onset !== null) roundTripMs.push(((onset - sched) / sr) * 1000);
    }
    if (roundTripMs.length < Math.ceil(P.beeps / 2)) throw new Error('沒有錄到嗶聲：請把喇叭音量調大、確認麥克風沒有靜音');
    const s = [...roundTripMs].sort((a, b) => a - b);
    const med = s[s.length >> 1];
    return {
      roundTripMs, reportedMs, spreadMs: s[s.length - 1] - s[0],
      extraMs: Math.max(0, Math.round(med - reportedMs - P.assumedInputMs)),
    };
  } finally { signal?.removeEventListener('abort', off); off(); }
}
