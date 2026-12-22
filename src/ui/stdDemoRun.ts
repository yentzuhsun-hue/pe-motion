// 負責：把標準示範交給系統自己的量法和判定規則跑一次（和鏡頭前的人走同一套：metrics → 引擎），得到每一幀的數值和結果。
// 不負責：動畫怎麼算（stdDemo.ts）、放進片段播放器（app.ts）。
import { CONFIG } from '../config';
import { createEngine } from '../rules/createEngine';
import { TrialEngine, type TrialTrace } from '../rules/trial';
import type { EngineEvent, EngineOptions, FrameResult } from '../rules/engine';
import { MetricComputer, missingPoints, type PoseFrame } from '../rules/metrics';
import type { ActionDef } from '../rules/schema';
import { demoPoseFrame, stageOf, type Move, type Stage, type StdDemo } from './stdDemo';

/** 開始之前先站著不動多久：引擎要先看到準備姿勢（轉體還要拿「最近幾秒」當基準） */
const STILL_MS = 2000;

export interface DemoRun {
  stage: Stage;
  frames: PoseFrame[];
  values: Record<string, number | undefined>[];
  events: EngineEvent[];
  last: FrameResult | null;
  /** 第一次「已達成」的那一下，和它的事件時間（示範的時間） */
  rep: { e: Extract<EngineEvent, { type: 'rep' }>; trace: TrialTrace | null } | null;
}

/** 越跑越遠：畫面上的人照距離變小（系統用這個看接棒的人有沒有減速） */
function away(f: PoseFrame, m: Move, ms: number): PoseFrame {
  if (!m.recede) return f;
  const k = m.recede.from / (m.recede.from + (m.recede.speed * ms) / 1000);
  const small = <T extends { image?: PoseFrame['image'] }>(p: T): T => ({ ...p, image: p.image?.map((q) => ({ ...q, x: 0.5 + (q.x - 0.5) * k, y: 0.5 + (q.y - 0.5) * k })) });
  return { ...small(f), ...(f.people ? { people: Object.fromEntries(Object.entries(f.people).map(([r, p]) => [r, p && small(p)])) } : {}) };
}

/** d 要用手機的角度（buildDemo(m, m.cam ?? m.view)）：有些項目要看得到、看不到哪裡和角度有關 */
export function runDemo(d: StdDemo, a: ActionDef, o: Partial<EngineOptions> = {}): DemoRun {
  const eng = createEngine(a, { tolerance: 'normal', hand: 'right', ...o }), mc = new MetricComputer(a.metrics), stage = stageOf(d);
  const out: DemoRun = { stage, frames: [], values: [], events: [], last: null, rep: null };
  const step = 1000 / 30, wait = Math.round(STILL_MS / step);
  const signal = 'notify' in eng ? (eng as { notify(n: string, t: number): void }) : null;
  const signals = a.needs?.startSignal ? d.move.signals ?? {} : {}, sent = new Set<string>();
  const take = (r: FrameResult) => {
    out.last = r;
    for (const e0 of r.events) {
      // 時間換回示範的時間（0 = 第一幀）
      const e = { ...e0, t: e0.t - STILL_MS };
      out.events.push(e);
      if (e.type !== 'rep' || e.verdict !== 'achieved' || e.t < 0 || out.rep) continue;
      const tr = eng instanceof TrialEngine ? eng.lastTrace : null, sh = (x: number) => x - STILL_MS;
      out.rep = { e, trace: tr && { start: sh(tr.start), end: sh(tr.end), events: Object.fromEntries(Object.entries(tr.events).map(([k, v]) => [k, v === undefined ? v : sh(v)])) } };
    }
  };
  for (let i = -wait; i < d.frames.length; i++) {
    const t = STILL_MS + i * step, f = away(demoPoseFrame(d.frames[Math.max(0, i)], stage, d.move.roles ?? []), d.move, Math.max(0, i) * step);
    for (const [name, at] of Object.entries(signals)) if (!sent.has(name) && t - STILL_MS >= at) { sent.add(name); signal?.notify(name, STILL_MS + at); }
    const s = mc.compute(f, CONFIG.pose.minVisibility, t);
    const r = eng.update(t, s.values, missingPoints(a.landmarksRequired, f, CONFIG.pose.minVisibility), s.conf);
    take(r);
    if (i >= 0) { out.frames.push(f); out.values.push(s.values); }
  }
  // 示範播完之後再站著一下：有些動作要等手放下、站穩才結算
  for (let j = 1; j <= wait; j++) {
    const t = STILL_MS + (d.frames.length - 1 + j) * step, s = mc.compute(out.frames[out.frames.length - 1], CONFIG.pose.minVisibility, t);
    const r = eng.update(t, s.values, [], s.conf);
    take(r);
  }
  return out;
}
