/// <reference types="node" />
// 「驗證程度」不能只改標籤：升級的動作要寫清楚用幾支影片、誰標的、有沒有高中生；docs/FIELD-TEST.md 的清單要和動作檔一致。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ActionDef } from './schema';

const ALL = Object.values(import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>);
const level = (a: ActionDef) => a.science?.validation.level ?? 'none';
const doc = readFileSync('docs/FIELD-TEST.md', 'utf8');
/** 羽球和桌球都有「準備姿勢」：同名的要加上分類才分得出來 */
const shown = (a: ActionDef) => ALL.filter((x) => x.name === a.name).length > 1 ? `${a.name}（${a.category}）` : a.name;
const row = (head: string) => doc.split('\n').find((l) => l.startsWith(`| ${head} |`))!.split('|')[3].trim();

describe('驗證程度', () => {
  it('沒有任何動作在課堂驗證過', () => expect(ALL.filter((a) => level(a) === 'class')).toEqual([]));
  it('文件列的動作和動作檔一致', () => {
    const names = (l: string) => ALL.filter((a) => level(a) === l).map(shown).sort();
    expect(row('少數影片看過').split('、').sort()).toEqual(names('limited'));
    expect(row('比對過次數').split('、').sort()).toEqual(names('videos'));
    expect(row('實驗中')).toBe(`其餘 ${names('none').length} 個動作`);
  });
  it('「比對過次數」的說明寫了幾支影片、誰標的、沒有高中生', () => {
    for (const a of ALL.filter((x) => level(x) === 'videos')) for (const word of [/\d 支/, /AI 助理/, /不是獨立/]) expect(a.science!.validation.note, a.name).toMatch(word);
  });
});
