// 負責：手腕下壓（投籃收尾）的計算——要切哪一塊畫面給手部模型、哪些結果可以用、一次出手的手腕有沒有壓下去。
// 只看平面上的角度，所以只有側面拍才算得出來；握著球拍時手部模型會差 15–51 度，不能用在握拍的動作。
// 不負責：跑模型（handWorker.ts）、送圖（handTracker.ts）、評等（這個結果不影響評等）。
// 誤差（真人影片、人工標註比對）見 docs/HANDS.md。
import { CONFIG } from '../config';

export interface Pt { x: number; y: number }
export type Side = 'left' | 'right';

/** 手部模型的一隻手（全畫面座標，單位像素） */
export interface HandHit {
  /** 21 點：0 = 手腕，9 = 中指根部 */
  pts: Pt[];
  side: Side;
  score: number;
}

/** 挑手要用的手臂：L = 比例尺，軀幹長與前臂長 1.6 倍取大的。正面、側面都差不多大。座標可以是像素，也可以是切下來那塊的 0–1 */
export interface CropArm { elbow: Pt; wrist: Pt; L: number }

/** 同一幀骨架的手臂（像素） */
export interface ArmView extends CropArm {
  shoulder: Pt;
  /** 臉朝畫面哪一邊：鼻子在耳朵的右邊多少（除以 L）；正 = 朝右 */
  face: number;
  /** 手肘角（度，畫面上量） */
  elbowDeg: number;
}

const C = CONFIG.hands;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** 從 a 轉到 b 的角度（度，−180 到 180）；畫面上順時針是正 */
export function turnDeg(a: Pt, b: Pt): number {
  return (Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) * 180) / Math.PI;
}

/** 33 點骨架（0–1 畫面座標）→ 這隻手臂。看不清楚時回傳 null */
export function armView(image: (Pt & { visibility?: number })[], visibility: number[], side: Side, W: number, H: number): ArmView | null {
  const o = side === 'right' ? 0 : -1;
  const need = [12 + o, 14 + o, 16 + o];
  if (need.some((i) => !image[i] || (visibility[i] ?? 0) < C.minVis)) return null;
  const p = (i: number): Pt => ({ x: image[i].x * W, y: image[i].y * H });
  const shoulder = p(12 + o), elbow = p(14 + o), wrist = p(16 + o);
  const L = Math.max(dist(mid(p(11), p(12)), mid(p(23), p(24))), dist(elbow, wrist) * 1.6);
  if (!(L > 0)) return null;
  const ear = mid(p(7), p(8));
  const up = Math.abs(turnDeg({ x: shoulder.x - elbow.x, y: shoulder.y - elbow.y }, { x: wrist.x - elbow.x, y: wrist.y - elbow.y }));
  return { shoulder, elbow, wrist, L, face: (p(0).x - ear.x) / L, elbowDeg: up };
}

/** 手有沒有舉起來（手腕高過肩膀，前臂大致朝上）：只有這時候才需要看手 */
export function isRaised(a: ArmView): boolean {
  const f = { x: a.wrist.x - a.elbow.x, y: a.wrist.y - a.elbow.y };
  return a.wrist.y < a.shoulder.y && Math.abs(turnDeg({ x: 0, y: -1 }, f)) <= C.maxForearmTilt;
}

/** 要切給手部模型的方塊（像素，中心在手腕再往手指方向一點）。手太小時回傳 null */
export function handCrop(a: ArmView): { x: number; y: number; size: number } | null {
  if (a.L * C.palmPerL < C.minPalmPx) return null;
  const k = 0.3, size = a.L * C.cropPerL;
  return { x: a.wrist.x + (a.wrist.x - a.elbow.x) * k - size / 2, y: a.wrist.y + (a.wrist.y - a.elbow.y) * k - size / 2, size };
}

/** 手臂換成切下來那塊的座標（0–1） */
export function toCrop(a: CropArm, c: { x: number; y: number; size: number }): CropArm {
  const p = (q: Pt): Pt => ({ x: (q.x - c.x) / c.size, y: (q.y - c.y) / c.size });
  return { elbow: p(a.elbow), wrist: p(a.wrist), L: a.L / c.size };
}

/**
 * 從手部模型的結果裡挑出這隻手；沒有把握就回傳 null。
 * 模型會把臉、前臂、另一隻手認成手，所以五件事都要對：分數、左右手、離骨架的手腕夠近、大小合理、彎的角度人做得到。
 */
export function pickHand(hits: HandHit[], a: CropArm, side: Side): HandHit | null {
  const ok = hits.filter((h) => {
    const palm = dist(h.pts[0], h.pts[9]) / a.L;
    const gap = dist(h.pts[0], a.wrist) / a.L;
    return h.side === side && ((h.score >= C.minScore && gap <= C.maxWristGap) || (h.score >= C.minScoreNear && gap <= C.nearGap)) && palm >= C.palmRange[0] && palm <= C.palmRange[1] && Math.abs(wristTurn(h, a)) <= C.maxTurn;
  });
  return ok.sort((x, y) => dist(x.pts[0], a.wrist) - dist(y.pts[0], a.wrist))[0] ?? null;
}

/** 手掌相對前臂彎多少（度，畫面上順時針是正）：手肘 → 手部模型的手腕 → 中指根部 */
export function wristTurn(h: HandHit, a: Pick<CropArm, 'elbow'>): number {
  const w = h.pts[0], k = h.pts[9];
  return turnDeg({ x: w.x - a.elbow.x, y: w.y - a.elbow.y }, { x: k.x - w.x, y: k.y - w.y });
}

/** 手的側面有沒有朝鏡頭：掌心、手背正對鏡頭時看不出有沒有往下壓 */
export function isSideOn(h: HandHit): boolean {
  return dist(h.pts[5], h.pts[17]) <= C.maxPalmWide * dist(h.pts[0], h.pts[9]);
}

export type WristVerdict = 'snap' | 'straight' | 'unsure';
export const WRIST_LABEL: Record<WristVerdict, string> = { snap: '有壓下去', straight: '再往下壓', unsure: '不確定' };
/** 中間留一段「不確定」：單格的誤差中間值約 8 度、九成在 21 度以內，靠近門檻的不下結論 */
export const wristVerdict = (deg: number): WristVerdict => (deg >= C.snapDeg ? 'snap' : deg <= C.straightDeg ? 'straight' : 'unsure');

export interface WristResult { deg: number; n: number; verdict: WristVerdict }

/**
 * 一次出手的收尾：收集手臂伸直以後、手還舉著的每一格，算手腕往前彎多少。
 * 往前 = 臉朝的那一邊。臉的方向不明顯（正面、背面拍）時，手腕是往鏡頭的方向彎，平面上看不出來，不給結果。
 */
export class FollowThrough {
  private turns: { t: number; deg: number }[] = [];
  private faces: number[] = [];
  /** 這次出手，手臂第一次伸直的時間 */
  private straightAt: number | null = null;

  /** 每一幀骨架都要呼叫 */
  frame(t: number, a: ArmView | null): void {
    if (!a) return;
    if (!isRaised(a)) return;
    this.faces.push(a.face); // 只看手舉著的時候臉朝哪邊：接球、轉身時的方向不算
    if (this.straightAt === null && a.elbowDeg >= C.straightElbow) this.straightAt = t;
  }

  /** 手部模型的結果（比骨架晚到，t 是那張圖拍下的時間） */
  hand(t: number, turn: number): void { this.turns.push({ t, deg: turn }); }

  /** 一次動作結束：給結果並清掉，準備下一次 */
  finish(): WristResult | null {
    const from = this.straightAt, faces = [...this.faces].sort((x, y) => x - y), face = faces[faces.length >> 1] ?? 0;
    const v = from === null ? [] : this.turns.filter((x) => x.t >= from).sort((x, y) => x.t - y.t).map((x) => x.deg * Math.sign(face));
    this.reset();
    if (Math.abs(face) < C.minFace || v.length < C.minSamples) return null;
    // 只有 2 格：兩格差不多才算
    if (v.length === 2) {
      if (Math.abs(v[0] - v[1]) > C.pairDeg) return null;
      const deg = (v[0] + v[1]) / 2;
      return { deg: Math.round(deg), n: 2, verdict: wristVerdict(deg) };
    }
    // 連續 3 格的中間值，取最大的一段：一格亂跳不會變成結論
    let best = -Infinity;
    for (let i = 0; i + 3 <= v.length; i++) best = Math.max(best, [v[i], v[i + 1], v[i + 2]].sort((x, y) => x - y)[1]);
    return { deg: Math.round(best), n: v.length, verdict: wristVerdict(best) };
  }

  reset(): void { this.turns = []; this.faces = []; this.straightAt = null; }
}

// ───────────── 一組的整理（給結果頁、報告） ─────────────

/** 存在 RepRecord.measures 的名稱：手腕往前彎幾度。只給老師報告看，不影響評等 */
export const WRIST_FEATURE = 'wrist_snap';
export const WRIST_FIELD = { feature: WRIST_FEATURE, label: '出手後手腕往前彎（約）', unit: '度', digits: 0 };
export const WRIST_CUE = '出手後手腕往下壓，手指指向籃框';

/** 這一組的手腕：看清楚幾下、各種結果幾下。total = 這組算次數的下數 */
export function wristCounts(degs: readonly (number | undefined)[]): { total: number; seen: number } & Record<WristVerdict, number> {
  const out = { total: degs.length, seen: 0, snap: 0, straight: 0, unsure: 0 };
  for (const d of degs) if (typeof d === 'number' && Number.isFinite(d)) { out.seen++; out[wristVerdict(d)]++; }
  return out;
}

/** 結果頁的一句話。看不清楚就照實說怎麼站，不猜 */
export function wristText(degs: readonly (number | undefined)[], unit: string): string {
  const c = wristCounts(degs);
  if (!c.total) return '';
  if (!c.seen) return '手腕：這組沒看清楚。側面站、投籃手靠近鏡頭，出手後手停在上面一下，才看得到。';
  const parts = (['snap', 'straight', 'unsure'] as const).filter((k) => c[k]).map((k) => `${WRIST_LABEL[k]} ${c[k]} ${unit}`);
  const tip = c.straight >= 2 && c.straight * 2 > c.seen ? `${WRIST_CUE}，停一下。` : '';
  return `手腕（不算進評等）：${c.total} ${unit}裡看清楚 ${c.seen} ${unit}，${parts.join('、')}。${tip}`;
}
