// 第四階段 P0-1：顯示卡出問題時怎麼選、記多久、重試幾次就停。
// 不能證明的：學校裝置上顯示卡多常出問題（只有開發用的一台 Mac 的紀錄，見 docs/GPU.md）。
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { chooseDelegate, FAILURE_MEMORY_DAYS, GpuEpisodes, QUICK_FIRST_MS, quickFirst, readDevice, recentGpuTrouble, warningsFor } from './device';

const DAY = 86400_000, now = 1_800_000_000_000;
const store = (v: unknown) => ({ getItem: () => (typeof v === 'string' ? v : JSON.stringify(v)) });
const caps = { webgl2: true, renderer: null, software: false, wasmSimd: true, cores: 8 };

describe('分析方式的選擇', () => {
  it('設定優先：輕量一律 CPU、顯示卡一律 GPU（即使最近出過問題）', () => {
    const bad = { gpuFailures: 3, lastFailureAt: now - DAY };
    expect(chooseDelegate('light', { gpuFailures: 0, lastFailureAt: 0 }, now)).toMatchObject({ delegate: 'CPU', light: true });
    expect(chooseDelegate('gpu', bad, now)).toMatchObject({ delegate: 'GPU', light: false });
  });
  it('自動：30 天內出過問題 → 輕量，理由寫出天數；超過 30 天或沒出過 → 顯示卡', () => {
    expect(chooseDelegate('auto', { gpuFailures: 1, lastFailureAt: now - 29 * DAY }, now)).toMatchObject({ delegate: 'CPU', light: true, why: expect.stringContaining(`${FAILURE_MEMORY_DAYS} 天`) });
    expect(chooseDelegate('auto', { gpuFailures: 5, lastFailureAt: now - 31 * DAY }, now)).toMatchObject({ delegate: 'GPU', light: false });
    expect(chooseDelegate('auto', { gpuFailures: 0, lastFailureAt: now }, now)).toMatchObject({ delegate: 'GPU' });
    expect(recentGpuTrouble({ gpuFailures: 1, lastFailureAt: now - 30 * DAY + 1 }, now)).toBe(true);
  });
});

describe('裝置紀錄（localStorage 不可信）', () => {
  it('被竄改、型別錯、超出範圍、壞掉的 JSON：一律當成沒有紀錄或丟掉那一欄', () => {
    expect(readDevice(store('{壞掉'))).toEqual({ gpuFailures: 0, lastFailureAt: 0 });
    expect(readDevice(store({ gpuFailures: '9', lastFailureAt: -1 }))).toEqual({ gpuFailures: 0, lastFailureAt: 0 });
    expect(readDevice(store({ gpuFailures: 1e9, lastFailureAt: now }))).toEqual({ gpuFailures: 0, lastFailureAt: now });
    expect(readDevice(store({ gpuFailures: 2, lastFailureAt: now, lastFirst: { ms: 1200, delegate: 'TPU', at: now } }))).toEqual({ gpuFailures: 2, lastFailureAt: now });
    expect(readDevice(store({ gpuFailures: 2, lastFailureAt: now, lastFirst: { ms: 1200, delegate: 'GPU', at: now } })).lastFirst).toEqual({ ms: 1200, delegate: 'GPU', at: now });
    expect(readDevice(null)).toEqual({ gpuFailures: 0, lastFailureAt: 0 });
  });
});

describe('不無限重試', () => {
  it(`同一次開啟網頁：前 ${CONFIG.perf.maxGpuEpisodes} 次可以自動恢復，之後每一次都不行`, () => {
    expect(CONFIG.perf.maxGpuEpisodes).toBe(2);
    const g = new GpuEpisodes(CONFIG.perf.maxGpuEpisodes);
    expect([g.next(), g.next(), g.next(), g.next()]).toEqual([true, true, false, false]);
    expect(g.count).toBe(4);
  });
});

describe('相容性提醒', () => {
  it('沒有 WebGL2：說明沒有備援，指向不開相機的老師觀察記錄', () => {
    const w = warningsFor({ ...caps, webgl2: false }, { gpuFailures: 0, lastFailureAt: 0 }, now);
    expect(w.join('')).toMatch(/沒有可用的備援/);
    expect(w.join('')).toMatch(/老師觀察記錄/);
  });
  it('一般裝置沒有提醒；Intel 內顯、軟體繪圖、2 核、最近出過問題各有一條', () => {
    expect(warningsFor(caps, { gpuFailures: 0, lastFailureAt: 0 }, now)).toEqual([]);
    const w = warningsFor({ ...caps, renderer: 'ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics, OpenGL)', software: true, cores: 2 }, { gpuFailures: 2, lastFailureAt: now - DAY }, now);
    expect(w).toHaveLength(4);
  });
});

describe('在練習設定頁就先暖機', () => {
  const d = (ms: number, delegate: 'GPU' | 'CPU') => ({ gpuFailures: 0, lastFailureAt: 0, lastFirst: { ms, delegate, at: now } });
  it('上次用同一種方式而且夠快才做；沒有紀錄、太慢、換了方式都不做', () => {
    expect(quickFirst(d(QUICK_FIRST_MS - 1, 'GPU'), 'GPU')).toBe(true);
    expect(quickFirst(d(QUICK_FIRST_MS, 'GPU'), 'GPU')).toBe(false);
    expect(quickFirst(d(300, 'CPU'), 'GPU')).toBe(false);
    expect(quickFirst({ gpuFailures: 0, lastFailureAt: 0 }, 'GPU')).toBe(false);
  });
});
