/// <reference types="node" />
// 負責（只用於測試）：讀真人影片的關鍵點檔（dev/poses/*.json.gz，沒有影像），照正式流程重跑一次：
//   平滑 → metrics → 引擎，含「離開畫面」與「換人」的處理。可以模擬遮擋、降低幀率。
// 不負責：姿態偵測本身（關鍵點是 scripts/dump-poses.mjs 事先用同一個模型跑出來的）。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { CONFIG } from '../../config';
import { Calibrator, type Calibration } from '../../pose/calibration';
import { LANDMARK_INDEX, type LandmarkName } from '../../pose/landmarks';
import { PoseSmoother } from '../../pose/smoother';
import { SubjectGuard } from '../../pose/subjectGuard';
import type { PosePoint } from '../../pose/landmarker';
import type { Vec3 } from '../../kinematics';
import { BallTrack, type BallOwner } from '../../objects/ballTrack';
import { createEngine } from '../createEngine';
import type { EngineEvent, EngineOptions, FrameResult } from '../engine';
import { MetricComputer, missingPoints, type PoseFrame } from '../metrics';
import type { ActionDef } from '../schema';
import type { TrialEngine } from '../trial';

const DIR = join(__dirname, '../../..', process.env.POSES ?? 'dev/poses');
/** balls：每幀 [毫秒, 每顆候選的 x, y, 寬, 高（×10000）, 分數（×100）…]，沒看到球只有毫秒（BALL=1 才有）。分數是負的 = 那一塊和背景一樣、沒有動過 */
export interface PoseDump { src: string; model: string; w: number; h: number; frames: number[][]; balls?: number[][] }
export const hasDump = (f: string): boolean => existsSync(join(DIR, `${f}.json.gz`));
export function loadDump(f: string): PoseDump { return JSON.parse(gunzipSync(readFileSync(join(DIR, `${f}.json.gz`))).toString()) as PoseDump; }

export interface ReplayOptions extends Partial<EngineOptions> {
  /** 開始、結束（影片上的秒） */
  from?: number; to?: number;
  /** 慢動作影片還原成原速：影片放慢了幾倍，時間就除以幾（結果裡的時間是還原後的秒） */
  slow?: number;
  /** 每幾幀取一幀（模擬低幀率裝置） */
  every?: number;
  /** 搭配 every：從第幾幀開始取（0 到 every−1），模擬同樣幀率下抓到的是不同的幀 */
  offset?: number;
  /** 某段時間內看不到的點（模擬遮擋） */
  hide?: { from: number; to: number; points: LandmarkName[] };
  /** 鏡頭平移：畫面座標每秒往右移多少個畫面寬（模擬手持、跟拍） */
  pan?: number;
  /** 鏡頭移動偵測已經判定在動（正式流程由 capture/cameraMotion.ts 判斷）；陣列 = 只有這幾段在動（影片上的秒） */
  guard?: boolean | readonly (readonly [number, number])[];
  /** 鏡頭晃動：每幀隨機移動的幅度（畫面寬） */
  shake?: number;
  /** 需要身高校正的動作：影片裡沒有站直 3 秒時，用這個值（像素／身高）；省略 = 跑真的校正 */
  pxPerHeight?: number;
  /** 起跑口令（影片上的秒）：影片裡沒有 App 的嗶聲，由測試指定「各就位、預備、嗶」的時間 */
  start?: { marks: number; set: number; signal: number };
  /** 影片結束後鏡頭繼續拍幾秒空畫面（人已經跑出去；不加任何關鍵點） */
  tail?: number;
}
export interface ReplayResult {
  events: EngineEvent[]; last: FrameResult | null; frames: number; seconds: number; switches: number; calibrated: boolean;
  series: { t: number; v: Record<string, number | undefined> }[];
}

export function replay(d: PoseDump, action: ActionDef, o: ReplayOptions = {}): ReplayResult {
  const eng = createEngine(action, { tolerance: 'normal', hand: 'right', ...o });
  const mc = new MetricComputer(action.metrics);
  const sm = new PoseSmoother(CONFIG.smoothing);
  const guard = new SubjectGuard();
  const cal = new Calibrator();
  let scale: Calibration | null = null;
  const out: ReplayResult = { events: [], last: null, frames: 0, seconds: 0, switches: 0, calibrated: false, series: [] };
  const aspect = d.w / d.h;
  let lastSeen = -Infinity, lost = true, i = 0;
  if (o.start) for (const k of ['marks', 'set', 'signal'] as const) (eng as TrialEngine).notify(k, 1000 + (o.start[k] / (o.slow ?? 1)) * 1000);
  const hidden = new Set((o.hide?.points ?? []).map((n) => LANDMARK_INDEX[n]));
  // 球：和正式流程一樣，最快每 minIntervalMs 看一次；姿態等到後面又看到球（或很久沒看到、等太久）才一起判斷
  const ball = action.needs?.objects?.includes('ball') && d.balls ? new BallTrack() : null, balls = ball ? d.balls!.filter((b) => b[0] / 1000 >= (o.from ?? 0) - 0.5) : [];
  let bi = 0, ballT = -Infinity, owner: BallOwner | null = null;
  const ballAt = (t: number) => {
    const O = CONFIG.objects, wait = () => t > ball!.lastT && !(t <= ballT && ballT - ball!.lastT > O.maxGapMs) && ballT - t <= O.maxWaitMs;
    while (bi < balls.length && wait()) {
      const b = balls[bi++], bt = 1000 + (b[0] / (o.slow ?? 1));
      if (bt - ballT < CONFIG.objects.minIntervalMs - 1) continue;
      ballT = bt;
      const all = Array.from({ length: (b.length - 1) / 5 }, (_, k) => { const [x, y, w, h, s] = b.slice(1 + k * 5); return { x: x / 1e4, y: y / 1e4, w: w / 1e4, h: h / 1e4, score: Math.abs(s) / 100, still: s < 0, t: bt }; });
      ball!.push(all, owner);
    }
    return ball!.at(t);
  };
  for (const f of d.frames) {
    const sec = f[0] / 1000;
    if (sec < (o.from ?? 0) || sec > (o.to ?? Infinity)) continue;
    if (i++ % (o.every ?? 1) !== (o.offset ?? 0)) continue;
    const real = sec / (o.slow ?? 1), t = 1000 + real * 1000;
    out.frames++;
    out.seconds = real;
    const seen = f.length > 1;
    if (seen) lastSeen = t;
    const wasLost = lost;
    lost = t - lastSeen > CONFIG.pose.lostAfterMs;
    if (lost && !wasLost) { eng.interrupt(); mc.reset(); sm.reset(); }
    if (!seen) { if (!lost) continue; out.last = eng.update(t, {}, action.landmarksRequired); continue; }
    const vis = Array.from({ length: 33 }, (_, k) => {
      if (o.hide && hidden.has(k) && sec >= o.hide.from && sec <= o.hide.to) return 0.05;
      return f[1 + 33 * 5 + k] / 100;
    });
    const rawW: Vec3[] = Array.from({ length: 33 }, (_, k) => ({ x: f[1 + k * 3] / 1000, y: f[2 + k * 3] / 1000, z: f[3 + k * 3] / 1000 }));
    // 鏡頭移動只影響畫面座標，世界座標（以髖為原點）不變；移出畫面的點就看不到
    const dx = (o.pan ?? 0) * sec + (o.shake ?? 0) * Math.sin(i * 12.9898) , dy = (o.shake ?? 0) * Math.cos(i * 78.233);
    const rawI: PosePoint[] = Array.from({ length: 33 }, (_, k) => ({ x: f[100 + k * 2] / 1e4 + dx, y: f[101 + k * 2] / 1e4 + dy, z: 0, visibility: vis[k] }));
    if (guard.update(t, rawI, aspect)) { eng.interrupt(); mc.reset(); sm.reset(); }
    const image = sm.apply(rawI, t, 0), world = sm.apply(rawW, t, 99);
    const trial = action.mode === 'trial';
    if (action.needs?.calibration && !scale) {
      if (o.pxPerHeight) scale = { pxPerHeight: o.pxPerHeight, torsoPx: 0, cv: 0, samples: 0, videoW: d.w, videoH: d.h };
      else { const s = cal.push(t, { image, world, visibility: vis }, d.w, d.h); if (s.phase === 'done') scale = s.result; }
      out.calibrated = !!scale;
      if (!scale) continue;
    }
    owner = scale && { x: rawI[0].x, y: rawI[0].y, h: scale.pxPerHeight / d.h, aspect, hands: [rawI[15], rawI[16]] };
    const frame: PoseFrame = { world: trial ? rawW : world, image: trial ? rawI : image, visibility: vis, hand: o.hand ?? 'right', aspect, scale: scale ? { pxPerHeight: scale.pxPerHeight, videoW: d.w, videoH: d.h } : null, cameraMoving: typeof o.guard === 'object' ? o.guard.some(([a, b]) => sec >= a && sec <= b) : !!o.guard, ...(ball ? { ball: ballAt(t) } : {}) };
    const s = mc.compute(frame, CONFIG.pose.minVisibility, t);
    const missing = missingPoints(action.landmarksRequired, frame, CONFIG.pose.minVisibility);
    const r = eng.update(t, s.values, missing, s.conf);
    out.last = r;
    out.events.push(...r.events.filter((e) => e.type !== 'phase'));
    out.series.push({ t: real, v: s.values });
  }
  const endT = 1000 + (out.series.at(-1)?.t ?? 0) * 1000;
  for (let k = 1; k <= (o.tail ?? 0) * 30; k++) {
    out.last = eng.update(endT + (k * 1000) / 30, {}, action.landmarksRequired);
    out.events.push(...out.last.events.filter((e) => e.type !== 'phase'));
  }
  out.switches = guard.switches;
  return out;
}

/** 一行摘要：有效／未確認／非目標，與每次的時間和結果 */
export function brief(r: ReplayResult): string {
  const c = r.last?.counts;
  const list = r.events.flatMap((e) => e.type === 'rep' ? [`${((e.t - 1000) / 1000).toFixed(1)}${{ achieved: '✓', improve: '△', undetermined: '?' }[e.verdict]}${e.failed.length ? `(${e.failed.join(',')})` : ''}`]
    : e.type === 'partial' ? [`${((e.t - 1000) / 1000).toFixed(1)}~${e.reason}`] : e.type === 'rejected' ? [`${((e.t - 1000) / 1000).toFixed(1)}x(${e.by.join(',')})`] : []);
  return `嘗試 ${c?.attempts ?? 0} 有效 ${c?.recognized ?? 0} 達成 ${c?.achieved ?? 0} 改善 ${c?.improve ?? 0} 無法 ${c?.undetermined ?? 0} 非目標 ${r.events.filter((e) => e.type === 'rejected').length}｜${list.join(' ')}`;
}
