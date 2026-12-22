// 驗證：下載進度只是數字，不影響核對。內容不對一律不用；有 Service Worker 時進度由它說，只聽自己要的那個檔案。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assetBytes, AssetLoadError, IntegrityError, loadVerified } from './assets';

const PATH = 'models/pose_landmarker_lite.task', BASE = 'http://localhost/';
const real = new Uint8Array(readFileSync(`public/${PATH}`)), CHUNK = 1 << 20;
/** 一塊一塊給的回應；at = 給到第幾塊時斷線 */
const chunks = (data: Uint8Array, at = Infinity) => {
  let i = 0;
  return new Response(new ReadableStream<Uint8Array>({ pull: (c) => { if (i >= at) c.error(new Error('斷線')); else if (i * CHUNK >= data.length) c.close(); else c.enqueue(data.slice(i * CHUNK, ++i * CHUNK)); } }));
};
afterEach(() => vi.unstubAllGlobals());

describe('下載分析用的檔案', () => {
  it('邊下載邊回報，拿到的內容和原檔一樣', async () => {
    let now = 0; vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
    vi.stubGlobal('navigator', {}); vi.stubGlobal('fetch', async () => chunks(real));
    const got: number[] = [];
    const out = await loadVerified(PATH, BASE, (n) => got.push(n));
    vi.restoreAllMocks();
    expect(out.byteLength).toBe(assetBytes(PATH));
    expect(Buffer.compare(out, real)).toBe(0);
    expect(got.length).toBeGreaterThan(3);
    expect(got).toEqual([...got].sort((a, b) => a - b));
    expect(got.at(-1)).toBe(real.length);
  });
  it('差一個位元組：進度走完了也不用；略過快取再抓一次還是不對就丟例外', async () => {
    const bad = real.slice(); bad[1000] ^= 1;
    const modes: unknown[] = [];
    vi.stubGlobal('navigator', {}); vi.stubGlobal('fetch', async (_: string, o: RequestInit) => { modes.push(o.cache); return chunks(bad); });
    await expect(loadVerified(PATH, BASE, () => {})).rejects.toBeInstanceOf(IntegrityError);
    expect(modes).toEqual(['default', 'reload']);
  });
  it('下載到一半斷線：說下載不到，不是內容不符', async () => {
    vi.stubGlobal('navigator', {}); vi.stubGlobal('fetch', async () => chunks(real, 2));
    await expect(loadVerified(PATH, BASE, () => {})).rejects.toBeInstanceOf(AssetLoadError);
  });
  it('有 Service Worker：只聽自己這個檔案的進度，格式不對的不理，結束就不再聽', async () => {
    const sw = Object.assign(new EventTarget(), { controller: {} }), say = (data: unknown) => sw.dispatchEvent(Object.assign(new Event('message'), { data }));
    vi.stubGlobal('navigator', { serviceWorker: sw });
    vi.stubGlobal('fetch', async () => { for (const d of [{ type: 'asset', url: PATH, got: 5 }, { type: 'asset', url: 'models/other.task', got: 6 }, { type: 'asset', url: PATH, got: '7' }, null, 'x', { type: 'status', got: 8 }]) say(d); return new Response(real); });
    const got: number[] = [];
    await loadVerified(PATH, BASE, (n) => got.push(n));
    say({ type: 'asset', url: PATH, got: 9 });
    expect(got).toEqual([5]);
  });
});
