/// <reference types="node" />
// 驗收：首頁卡片的圖——每個動作都有、和現在的火柴人一樣、大小和使用者給的四張一樣、人和球都在圖裡。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ActionDef } from '../rules/schema';
import { CARD_ART, moveArt } from './brand';
import { CARDS, cardSvg, paletteFrom } from './cardArt';

const ROOT = join(__dirname, '..', '..'), DIR = join(ROOT, 'public/brand/moves');
const ACTIONS = Object.values(import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>);
const P = paletteFrom(readFileSync(join(ROOT, 'src/ui/theme/tokens.css'), 'utf8')), all = Object.keys(CARDS);

describe('首頁卡片的圖', () => {
  it('每個動作都有圖，沒有多的檔案；使用者給的四張照用，不另外畫；匯入的自訂動作沒有圖', () => {
    expect([...all, ...Object.keys(CARD_ART)].sort()).toEqual(ACTIONS.map((a) => a.id).sort());
    expect(readdirSync(DIR).sort()).toEqual(all.map((id) => `${id}.svg`).sort());
    for (const a of ACTIONS) expect(moveArt(a.id), a.id).toBe(CARD_ART[a.id] ?? `moves/${a.id}.svg`);
    expect(moveArt('自訂動作')).toBeNull();
  });
  it.each(all)('%s：檔案和現在的火柴人一樣（不一樣就重跑 node scripts/cards.mjs）', (id) => {
    const svg = cardSvg(id, P);
    expect(readFileSync(join(DIR, `${id}.svg`), 'utf8') === svg).toBe(true);
    expect(svg).toContain('viewBox="0 0 600 340" width="600" height="340"');
    // 沒有算壞的數字、沒有漏掉的顏色、不連到外面、沒有程式
    expect(svg).not.toMatch(/NaN|undefined|Infinity|<script|href|="var\(/);
  });
  it.each(all)('%s：人和球都在圖裡，離邊至少 8 點', (id) => {
    const svg = cardSvg(id, P), m = /<g transform="matrix\(([\d.]+) 0 0 [\d.]+ ([-\d.]+) ([-\d.]+)\)"/.exec(svg)!, [k, ox, oy] = m.slice(1).map(Number), body = svg.slice(m.index).split('<clipPath')[0]; // 轉體的箭頭另外畫，座標是卡片的點
    // 桌球桌本來就伸到圖外面，不算（線條，沒有填色的寬度）
    const pts = [...body.matchAll(/<path d="([^"]+)" fill="#/g)].flatMap(([, d]) => [...d.matchAll(/[ML](-?[\d.]+)[ ,](-?[\d.]+)/g)].map((q) => [ox + +q[1] * k, oy + +q[2] * k]));
    expect(pts.length).toBeGreaterThan(50);
    expect(Math.min(...pts.map((q) => q[0]))).toBeGreaterThan(8); expect(Math.max(...pts.map((q) => q[0]))).toBeLessThan(592);
    expect(Math.min(...pts.map((q) => q[1]))).toBeGreaterThan(8); expect(Math.max(...pts.map((q) => q[1]))).toBeLessThan(332);
  });
});
