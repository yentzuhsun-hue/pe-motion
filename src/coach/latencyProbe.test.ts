// 喇叭延遲自我檢查：起點偵測要能在噪音中找到嗶聲，誤差在 1 毫秒內（48 kHz）。
import { describe, expect, it } from 'vitest';
import { findOnset } from './latencyProbe';

function recording(sr: number, onsetS: number, noise: number, seed = 1): Float32Array {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const buf = new Float32Array(Math.round(sr * 1));
  for (let i = 0; i < buf.length; i++) {
    const t = i / sr;
    buf[i] = noise * rnd() + (t >= onsetS ? 0.3 * Math.sin(2 * Math.PI * 1000 * (t - onsetS)) : 0);
  }
  return buf;
}

describe('喇叭延遲：嗶聲起點', () => {
  it('安靜環境：誤差 < 1 毫秒', () => {
    const sr = 48000, buf = recording(sr, 0.4123, 0.002);
    const i = findOnset(buf, Math.round(0.2 * sr), Math.round(0.3 * sr))!;
    expect(Math.abs(i / sr - 0.4123) * 1000).toBeLessThan(1);
  });
  it('有背景噪音（噪音振幅是嗶聲的 1/15）：誤差 < 1 毫秒', () => {
    const sr = 48000, buf = recording(sr, 0.35, 0.02, 7);
    const i = findOnset(buf, Math.round(0.1 * sr), Math.round(0.3 * sr))!;
    expect(Math.abs(i / sr - 0.35) * 1000).toBeLessThan(1);
  });
  it('沒錄到嗶聲 → null，不亂報', () => {
    const sr = 48000, buf = recording(sr, 5, 0.01);
    expect(findOnset(buf, 0, Math.round(0.3 * sr))).toBeNull();
  });
});
