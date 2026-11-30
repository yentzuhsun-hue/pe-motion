/// <reference types="node" />
// 驗收：切換三組主題不會有任何硬寫的色碼殘留。
// 掃描 src/ 與 index.html，除了 tokens.css 以外不得出現 #hex、rgb()、rgba()、hsl()、hsla()。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..');
const ALLOWED = new Set(['src/ui/theme/tokens.css']);
const COLOR = /#[0-9a-fA-F]{3,8}\b(?![\w-])|\b(?:rgba?|hsla?)\s*\(/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|css|html)$/.test(n) && !n.endsWith('.test.ts') ? [p] : [];
  });
}

describe('配色 tokens', () => {
  it('tokens.css 以外沒有任何色碼', () => {
    const hits: string[] = [];
    for (const f of [...files(join(ROOT, 'src')), join(ROOT, 'index.html')]) {
      const rel = relative(ROOT, f);
      if (ALLOWED.has(rel)) continue;
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        // 略過 HTML 實體（&#39;）與 URL 片段
        const clean = line.replace(/&#\d+;/g, '');
        for (const m of clean.matchAll(COLOR)) hits.push(`${rel}:${i + 1}  ${m[0]}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('三組主題都定義了相同的變數', () => {
    const css = readFileSync(join(ROOT, 'src/ui/theme/tokens.css'), 'utf8');
    const blocks = css.split(/:root\[data-theme="/).slice(1).map((b) => b.slice(0, b.indexOf('\n}')));
    // 預設主題（淺色）以 `:root,` 開頭，拿它當比對基準
    const start = css.indexOf(':root,');
    const court = css.slice(start, css.indexOf('\n}', start));
    const vars = (s: string) => [...s.matchAll(/--([\w-]+):/g)].map((m) => m[1]).sort();
    expect(blocks).toHaveLength(3);
    for (const b of blocks) expect(vars(b)).toEqual(vars(court));
  });
});
