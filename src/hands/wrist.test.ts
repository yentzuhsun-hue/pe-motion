import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { armView, FollowThrough, handCrop, isRaised, isSideOn, pickHand, toCrop, turnDeg, wristCounts, wristText, wristTurn, wristVerdict, type ArmView, type HandHit, type Pt } from './wrist';

const W = 1280, H = 720;
/** 側面站、右手往上伸直的人；dir = 1 臉朝右。單位像素 */
function body(dir = 1, elbow: Pt = { x: 640 + 20 * dir, y: 250 }, wrist: Pt = { x: 640 + 40 * dir, y: 150 }) {
  const px: Record<number, Pt> = { 0: { x: 640 + 30 * dir, y: 290 }, 7: { x: 640, y: 292 }, 8: { x: 640, y: 292 }, 11: { x: 640, y: 340 }, 12: { x: 640, y: 340 }, 14: elbow, 16: wrist, 23: { x: 640, y: 540 }, 24: { x: 640, y: 540 } };
  const image = Array.from({ length: 33 }, (_, i) => { const p = px[i] ?? { x: 640, y: 400 }; return { x: p.x / W, y: p.y / H }; });
  return { image, visibility: Array(33).fill(0.99) as number[] };
}
const arm = (dir = 1, e?: Pt, w?: Pt): ArmView => { const b = body(dir, e, w); return armView(b.image, b.visibility, 'right', W, H)!; };
/** 前臂再轉 deg 度的手（畫面上順時針是正），離骨架手腕 off 像素 */
function hand(a: ArmView, deg: number, o: Partial<HandHit> & { off?: number; palm?: number } = {}): HandHit {
  const f = Math.atan2(a.wrist.y - a.elbow.y, a.wrist.x - a.elbow.x) + (deg * Math.PI) / 180, len = (o.palm ?? 0.14) * a.L;
  const p0 = { x: a.wrist.x + (o.off ?? 0), y: a.wrist.y }, pts = Array.from({ length: 21 }, () => ({ ...p0 }));
  pts[9] = { x: p0.x + Math.cos(f) * len, y: p0.y + Math.sin(f) * len };
  return { pts, side: o.side ?? 'right', score: o.score ?? 0.98 };
}

describe('手臂與要切的範圍', () => {
  it('手肘伸直、手舉著：看得出方向和比例尺', () => {
    const a = arm();
    expect(a.L).toBeCloseTo(200, 0);
    expect(a.elbowDeg).toBeGreaterThan(CONFIG.hands.straightElbow);
    expect(a.face).toBeGreaterThan(CONFIG.hands.minFace);
    expect(arm(-1).face).toBeLessThan(-CONFIG.hands.minFace);
    expect(isRaised(a)).toBe(true);
  });
  it('手放下、前臂躺平：不看手', () => {
    expect(isRaised(arm(1, { x: 650, y: 430 }, { x: 660, y: 520 }))).toBe(false);
    expect(isRaised(arm(1, { x: 700, y: 320 }, { x: 800, y: 318 }))).toBe(false);
  });
  it('肩、肘、腕看不清楚：沒有手臂', () => {
    const b = body(); b.visibility[16] = 0.2;
    expect(armView(b.image, b.visibility, 'right', W, H)).toBeNull();
  });
  it('切的方塊把手腕和手指都包在裡面；手太小就不切', () => {
    const a = arm(), c = handCrop(a)!, k = hand(a, 30).pts[9];
    for (const p of [a.wrist, k]) { expect(p.x).toBeGreaterThan(c.x); expect(p.x).toBeLessThan(c.x + c.size); expect(p.y).toBeGreaterThan(c.y); expect(p.y).toBeLessThan(c.y + c.size); }
    expect(handCrop({ ...a, L: 60 })).toBeNull();
  });
});

describe('挑手：分數、左右、位置、大小都要對', () => {
  const a = arm();
  it('對的手會選到', () => expect(pickHand([hand(a, 0)], a, 'right')).not.toBeNull());
  it.each([['分數不到 0.9，離手腕又不夠近', { score: 0.85, off: 25 }], ['分數不到 0.5', { score: 0.4 }], ['另一隻手', { side: 'left' as const }], ['離手腕太遠（認成臉）', { off: 60 }], ['大得不合理', { palm: 0.4 }], ['小得不合理', { palm: 0.03 }]])('%s：不用', (_n, o) => {
    expect(pickHand([hand(a, 0, o)], a, 'right')).toBeNull();
  });
  it('分數 0.55、離骨架手腕很近（側面看壓下去的手）：可以用', () => expect(pickHand([hand(a, 50, { score: 0.55, off: 3 })], a, 'right')).not.toBeNull());
  it('手腕彎 170 度（把前臂認成手）：不用', () => { expect(pickHand([hand(a, 170)], a, 'right')).toBeNull(); expect(pickHand([hand(a, 85)], a, 'right')).not.toBeNull(); });
  it('換成切下來那塊的座標，挑手和角度都一樣（背景執行緒用的是這種座標）', () => {
    const c = handCrop(a)!, q = toCrop(a, c), h = hand(a, 35), k = { ...h, pts: h.pts.map((p) => ({ x: (p.x - c.x) / c.size, y: (p.y - c.y) / c.size })) };
    expect(pickHand([k], q, 'right')).toBe(k);
    expect(wristTurn(k, q)).toBeCloseTo(35, 5);
    expect(pickHand([{ ...k, side: 'left' }], q, 'right')).toBeNull();
  });
  it('有兩隻合格的：選離骨架手腕最近的', () => {
    const near = hand(a, 0, { off: 3 });
    expect(pickHand([hand(a, 0, { off: 25 }), near], a, 'right')).toBe(near);
  });
});

describe('手腕角度', () => {
  it('手的側面朝鏡頭才算；掌心或手背正對鏡頭時，量到的是往左右歪，不用', () => {
    // 掌寬／掌長：真人影片量到的值。s009 側面 0.13、0.09；s006 掌心朝鏡頭 0.63、0.56；s001 0.46–0.8
    const wide = (k: number) => { const h = hand(arm(), 30), len = Math.hypot(h.pts[9].x - h.pts[0].x, h.pts[9].y - h.pts[0].y); h.pts[5] = { x: h.pts[9].x - (k * len) / 2, y: h.pts[9].y }; h.pts[17] = { x: h.pts[9].x + (k * len) / 2, y: h.pts[9].y }; return isSideOn(h); };
    for (const k of [0.09, 0.13, 0.3]) expect(wide(k), `${k}`).toBe(true);
    for (const k of [0.46, 0.56, 0.63, 0.8]) expect(wide(k), `${k}`).toBe(false);
  });
  it('順時針是正；照給的角度量得回來', () => {
    expect(turnDeg({ x: 1, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90);
    for (const d of [-40, 0, 25, 60]) expect(wristTurn(hand(arm(), d), arm())).toBeCloseTo(d, 5);
  });
  it('門檻：20 度以上、5 度以下，中間不下結論', () => {
    expect([35, 20, 12, 5, -10].map(wristVerdict)).toEqual(['snap', 'snap', 'unsure', 'straight', 'straight']);
  });
});

describe('一次出手的收尾', () => {
  const run = (dir: 1 | -1, degs: number[], faceless = false) => {
    const f = new FollowThrough(), a = arm(dir);
    degs.forEach((d, i) => { const t = i * 100; f.frame(t, faceless ? { ...a, face: 0.01 } : a); f.hand(t, wristTurn(hand(a, d * dir), a)); });
    return f.finish();
  };
  it('往臉的方向彎 = 往下壓；朝左朝右一樣', () => {
    expect(run(1, [0, 20, 45, 46, 44])).toMatchObject({ verdict: 'snap' });
    expect(run(-1, [0, 20, 45, 46, 44])).toMatchObject({ verdict: 'snap' });
  });
  it('一直是直的、或往後彎著：還要再壓', () => {
    expect(run(1, [0, 2, -3, 1])?.verdict).toBe('straight');
    expect(run(1, [-30, -28, -31])?.verdict).toBe('straight');
  });
  it('只有一格跳到 50 度：不會變成「有壓下去」', () => expect(run(1, [0, 2, 50, 1, 0])?.verdict).toBe('straight'));
  it('只有 1 格、2 格差很多、正面拍（臉沒有朝左右）：不給結果', () => {
    expect(run(1, [40])).toBeNull();
    expect(run(1, [40, 2])).toBeNull();
    expect(run(1, [40, 46])).toMatchObject({ verdict: 'snap', n: 2 });
    expect(run(1, [40, 42, 41, 43], true)).toBeNull();
  });
  it('手臂還沒伸直之前的不算：托球時手腕本來就往後彎', () => {
    const f = new FollowThrough(), bent = arm(1, { x: 700, y: 300 }, { x: 690, y: 230 }), a = arm(1);
    expect(bent.elbowDeg).toBeLessThan(CONFIG.hands.straightElbow);
    for (const t of [0, 100, 200]) { f.frame(t, bent); f.hand(t, 60); }
    f.frame(300, a);
    expect(f.finish()).toBeNull();
  });
  it('做完一次就清掉，不會算進下一次', () => {
    const f = new FollowThrough(), a = arm();
    for (const t of [0, 100, 200]) { f.frame(t, a); f.hand(t, 45); }
    expect(f.finish()?.n).toBe(3);
    expect(f.finish()).toBeNull();
  });
});

describe('一組的那句話', () => {
  it('數得對，而且說不算進評等', () => {
    expect(wristCounts([30, 2, undefined, 12])).toEqual({ total: 4, seen: 3, snap: 1, straight: 1, unsure: 1 });
    expect(wristText([30, 2, undefined, 12], '下')).toBe('手腕（不算進評等）：4 下裡看清楚 3 下，有壓下去 1 下、再往下壓 1 下、不確定 1 下。');
  });
  it('大多是直的：加一句怎麼做', () => expect(wristText([1, 0, 30], '下')).toContain('手腕往下壓，手指指向籃框'));
  it('都沒看清楚：說怎麼站，不猜；沒有投就不說', () => {
    expect(wristText([undefined, undefined], '下')).toContain('側面站');
    expect(wristText([], '下')).toBe('');
  });
  it('學生看得到的字不提推估、信心、偵測失敗', () => {
    for (const t of [wristText([1, 1], '下'), wristText([undefined], '下')]) expect(t).not.toMatch(/推估|信心|偵測失敗/);
  });
});
