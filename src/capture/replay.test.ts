// 延遲重播：緩衝區保留時間、找某個時間點的幀、片段範圍、延遲與慢動作播放
import { describe, expect, it } from 'vitest';
import { clipWindow, focusClip, judgedFrame, ReplayBuffer, ReplayPlayer, type ReplayFrame } from './replay';

const fr = (t: number, size = 0): ReplayFrame => ({ t, img: size ? new Blob([new Uint8Array(size)]) : null, pose: null, highlight: [], tone: 'info' });

function filled(keepMs: number, ms: number, dt = 33): ReplayBuffer {
  const b = new ReplayBuffer(keepMs);
  for (let t = 0; t <= ms; t += dt) b.push(fr(t, 100));
  return b;
}

describe('重播緩衝區', () => {
  it('只留最近 keepMs 的畫面，超過的丟掉', () => {
    const b = filled(3000, 10000);
    expect(b.frames[0].t).toBeGreaterThanOrEqual(10000 - 3000 - 33);
    expect(b.span(9999)).toBeLessThanOrEqual(3000);
    expect(b.bytes()).toBe(b.frames.length * 100);
  });

  it('同一幀或時間倒退不重複收', () => {
    const b = new ReplayBuffer(1000);
    b.push(fr(10)); b.push(fr(10)); b.push(fr(5));
    expect(b.frames).toHaveLength(1);
  });

  it('找某個時間點之前最近的一幀；比最舊的還早就沒有', () => {
    const b = filled(5000, 2000, 100);
    expect(b.at(1050)?.t).toBe(1000);
    expect(b.at(1000)?.t).toBe(1000);
    expect(b.at(-1)).toBeNull();
    expect(b.slice(500, 800).map((f) => f.t)).toEqual([500, 600, 700, 800]);
  });

  it('換下一位：清空', () => {
    const b = filled(5000, 1000);
    b.clear();
    expect(b.frames).toHaveLength(0);
    expect(b.at(500)).toBeNull();
  });
});

describe('重看片段範圍', () => {
  it('動作前 0.6 秒到結束後 0.3 秒', () => expect(clipWindow(5000, 2000)).toEqual([2400, 5300]));
  it('慢動作分解：從最早的關鍵時刻之前開始留，太長時剪掉後面轉回來的部分', () => {
    expect(clipWindow(12000, 9000, 2500)).toEqual([1900, 9900]);
    expect(clipWindow(5000, 2000, 3400)).toEqual([2400, 5300]);
  });
  it('很長的動作（例：棒式）只留最後 8 秒', () => expect(clipWindow(60000, 30000)).toEqual([52300, 60300]));
});

describe('播放', () => {
  it('關著：即時畫面', () => {
    expect(new ReplayPlayer(5000).view(filled(8000, 10000), 10000, 0).mode).toBe('live');
  });

  it('延遲：顯示 N 秒前那一幀；緩衝還不夠 N 秒時沒有畫面', () => {
    const p = new ReplayPlayer(5000);
    p.delayOn = true;
    const v = p.view(filled(8000, 10000, 100), 10000, 0);
    expect(v.mode).toBe('delay');
    expect(v.frame?.t).toBe(5000);
    expect(p.view(filled(8000, 3000, 100), 3000, 0).frame).toBeNull();
  });

  it('慢動作重看：半速播完、停一下，再回到延遲畫面', () => {
    const buf = filled(10000, 10000, 100);
    const p = new ReplayPlayer(5000, 0.5, 800);
    p.delayOn = true;
    expect(p.playClip(buf.slice(2000, 4000), 0)).toBe(true);
    expect(p.view(buf, 10000, 0).frame?.t).toBe(2000);
    const mid = p.view(buf, 10000, 2000);   // 牆上 2 秒 = 片段裡 1 秒
    expect(mid.mode).toBe('clip');
    expect(mid.frame?.t).toBe(3000);
    expect(mid.progress).toBeCloseTo(0.5);
    expect(p.view(buf, 10000, 4500).frame?.t).toBe(4000);     // 播完停在最後一幀
    expect(p.view(buf, 10000, 4900).mode).toBe('delay');       // 停 0.8 秒後回去
    expect(p.playingClip).toBe(false);
  });

  it('片段太短（不到 2 幀）不播', () => {
    expect(new ReplayPlayer(5000).playClip([fr(1)], 0)).toBe(false);
  });
});

describe('停在被判斷的那一刻', () => {
  // 膝角：170 → 最低 80 → 170（每 100 毫秒一幀）
  const knees = [170, 150, 120, 95, 80, 85, 110, 140, 170];
  const frames: ReplayFrame[] = knees.map((k, i) => ({ ...fr(i * 100), values: { knee: k } }));

  it('下蹲深度（要達到一次）：找最低的那一幀；軀幹前傾（不能超過）：找最超過的那一幀', () => {
    expect(judgedFrame(frames, 'knee', [null, 60], true)?.t).toBe(400);
    expect(judgedFrame(frames, 'knee', [null, 160], false)?.values?.knee).toBe(170);
    expect(judgedFrame(frames, 'knee', [null, 200], false)).toBeNull();
    expect(judgedFrame(frames, 'missing', [null, 60], true)).toBeNull();
  });

  it('播到那一刻停 1.2 秒，再接著播完', () => {
    const buf = new ReplayBuffer(10000);
    const p = new ReplayPlayer(5000, 0.5, 800, 1200);
    p.playClip(frames, 0, 400);
    expect(p.view(buf, 0, 600).frame?.t).toBe(300);            // 牆上 0.6 秒 = 片段 0.3 秒
    const f1 = p.view(buf, 0, 900);                            // 片段 0.45 秒 → 停在 0.4 秒
    expect(f1.frame?.t).toBe(400); expect(f1.frozen).toBe(true);
    expect(p.view(buf, 0, 1900).frozen).toBe(true);
    const f2 = p.view(buf, 0, 2400);                           // 停完（800 + 1200 = 2000）後再 0.4 秒 = 片段 0.6 秒
    expect(f2.frozen).toBe(false); expect(f2.frame?.t).toBe(600);
  });
});

describe('剪短到那一刻前後', () => {
  const long: ReplayFrame[] = Array.from({ length: 101 }, (_, i) => fr(i * 100));   // 10 秒
  it('只留前 1.5 秒、後 1.2 秒', () => {
    const c = focusClip(long, 5000);
    expect(c[0].t).toBe(3500);
    expect(c.at(-1)!.t).toBe(6200);
  });
  it('剪完不到 2 幀：用整段', () => expect(focusClip(long.slice(0, 3), 9000)).toHaveLength(3));
});
