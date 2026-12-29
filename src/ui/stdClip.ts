// 負責：把標準示範做成「動作比較」可以放在參考畫面的片段（和老師示範、學生片段同一種格式，影像用畫的）。
// 不負責：動畫（stdDemo.ts）、判定（stdDemoRun.ts）、播放（analysis.ts）。
import { jointAngles } from '../kinematics/joints';
import type { ActionDef } from '../rules/schema';
import { clipMarks, type Clip } from './clips';
import { DEMO_MOVES } from './demoMoves';
import { paintDemo } from './figurePaint';
import { buildDemo, demoPoints, demoSize, nameAt } from './stdDemo';
import { runDemo } from './stdDemoRun';
import { palette } from './theme/theme';

/** 標準示範只有一個，編號固定；片段的編號從 1 開始，不會撞到 */
export const STD_ID = -1;
export const STD_LABEL = '標準示範';

const cache = new Map<string, Clip | null>();
/** 這個動作的標準示範片段（用手機該放的角度看）。沒有、或照這份規則過不了（匯入的自訂動作改了內容）就回傳 null */
export function stdClip(a: ActionDef): Clip | null {
  const key = `${a.id}|${a.ruleVersion ?? ''}|${a.checks.length}`;
  if (!cache.has(key)) cache.set(key, make(a));
  return cache.get(key)!;
}

/**
 * 示範是畫出來的，關節角直接照骨架量。深蹲、弓箭步的膝角在真人影像上是用髖部到腳踝的距離換算（修正模型的偏差），
 * 套在畫的骨架上會差幾度，標出來就和畫面不一樣，所以換回骨架自己的角度。
 */
export function drawnAction(a: ActionDef): ActionDef {
  return { ...a, metrics: Object.fromEntries(Object.entries(a.metrics).map(([k, d]) => [k, d.fn === 'kneeByHeight' ? { fn: 'coalesce', of: [d.of] } : d])) };
}

function make(a: ActionDef): Clip | null {
  const m = DEMO_MOVES[a.id];
  if (!m) return null;
  const d = buildDemo(m, m.cam ?? m.view), run = runDemo(d, drawnAction(a)), rep = run.rep;
  if (!rep) return null;
  const frames = run.frames.map((f, i) => ({ t: d.frames[i].t, img: null, pose: demoPoints(f), highlight: [], tone: 'info' as const, values: { ...run.values[i], ...jointAngles(f.world, f.visibility, 0.5) } }));
  const { marks, keyT } = a.repRule?.type === 'hold' ? { marks: [], keyT: m.keyAt } : clipMarks(a, rep.trace, frames, rep.e, []);
  return {
    id: STD_ID, owner: 'demo', std: true, actionId: a.id, label: STD_LABEL, n: 1, frames, ...demoSize(run.stage), hand: 'right',
    verdict: rep.e.verdict, failed: [], marks, keyT, ruleKey: '',
    phase: (i) => nameAt(m, d.frames[i].t),
    paint(g, i, w, h, mirror, shown) {
      const f = d.frames[i];
      paintDemo(g, f, d, run.stage, w, h, mirror, shown, false, !!shown); // 在畫面上看時不塗底，用那一格的漸層；存成影片時要有底
      if (shown) return; // 在畫面上看：名稱由播放器寫（畫在畫布上，手機會縮成 6–10 點，讀不到）
      // 存成影片：現在做到哪個姿勢，寫在地面下面，不翻轉
      const p = palette(), px = Math.min(h * 0.045, w * 0.06);
      g.save(); g.fillStyle = p['fig-skin']; g.textAlign = 'center'; g.textBaseline = 'bottom';
      g.font = `800 ${Math.round(px)}px system-ui, sans-serif`;
      g.fillText(nameAt(m, f.t), w / 2, h - h * 0.008, w * 0.96); g.restore();
    },
  };
}
