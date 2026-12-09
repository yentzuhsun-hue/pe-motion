// Cloudflare Pages 的 _headers 讀法（scripts/cfheaders.mjs）：比對規則、同名標頭、拿掉標頭、上限。
// 這裡驗證的是「照 Cloudflare 文件寫的規則」，不是真的 Cloudflare 主機。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 純 JS 模組，沒有型別
import { headersFor, LIMITS, parseHeaders } from '../../scripts/cfheaders.mjs';

describe('Cloudflare _headers', () => {
  it('* 比對任意字元、:名稱比對一段；同名的接起來；! 拿掉前面規則加的', () => {
    const { rules, errors } = parseHeaders('/*\n  A: 1\n  Cache-Control: no-cache\n\n/assets/*\n  ! Cache-Control\n  Cache-Control: immutable\n/u/:id/x\n  A: 2\n');
    expect(errors).toEqual([]);
    expect(headersFor(rules, '/index.html')).toEqual({ a: '1', 'cache-control': 'no-cache' });
    expect(headersFor(rules, '/assets/main-x.js')).toEqual({ a: '1', 'cache-control': 'immutable' });
    expect(headersFor(rules, '/u/7/x')).toEqual({ a: '1, 2', 'cache-control': 'no-cache' });
    expect(headersFor(rules, '/u/7/8/x')).toEqual({ a: '1', 'cache-control': 'no-cache' });
  });
  it('格式錯、超過上限：列出問題', () => {
    expect(parseHeaders('  A: 1\n').errors[0]).toMatch(/前面沒有網址規則/);
    expect(parseHeaders('/*\n  沒有冒號\n').errors[0]).toMatch(/不是「名稱: 值」/);
    expect(parseHeaders(`/*\n  A: ${'x'.repeat(LIMITS.line)}\n`).errors[0]).toMatch(/超過 2000 字/);
    expect(parseHeaders(Array.from({ length: LIMITS.rules + 1 }, (_, i) => `/p${i}\n  A: 1`).join('\n')).errors.at(-1)).toMatch(/超過 100 條/);
  });
  it('專案的 deploy/_headers：網頁、模型、WASM、Service Worker 都拿到 deploy/headers.json 的每一個標頭', () => {
    const { rules, errors } = parseHeaders(readFileSync('deploy/_headers', 'utf8'));
    expect(errors).toEqual([]);
    const want = Object.entries(JSON.parse(readFileSync('deploy/headers.json', 'utf8')) as Record<string, string>).filter(([k]) => k !== '//');
    for (const p of ['/', '/index.html', '/diag', '/sw.js', '/assets/main-abc.js', '/models/pose_landmarker_lite.task', '/mediapipe/wasm/vision_wasm_internal.wasm']) {
      const got = headersFor(rules, p);
      for (const [k, v] of want) expect(got[k.toLowerCase()], `${p} ${k}`).toBe(v);
    }
  });
});
