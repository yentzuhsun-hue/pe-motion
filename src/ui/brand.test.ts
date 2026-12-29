/// <reference types="node" />
// 驗收：標誌與品牌圖片——檔案都在、一天換一個、配對的底色對、首頁卡片的順序與名稱、manifest 和分享預覽、配色和指定的一樣、舊的螢光色沒有殘留。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ActionDef } from '../rules/schema';
import { brandUrl, CARD_ART, logoFile, lookOf } from './brand';
import { cardName, homeOrder } from './homePage';

const ROOT = join(__dirname, '..', '..'), read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const ACTIONS = Object.values(import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>);

describe('標誌', () => {
  it('一天換一個：連續 60 天都和前一天不同（跨月、跨年也是），同一天從早到晚都一樣', () => {
    for (let i = 0; i < 60; i++) {
      const day = (n: number, h = 12) => new Date(2026, 11, 1 + n, h, 30);
      expect(lookOf(day(i))).not.toBe(lookOf(day(i + 1)));
      expect(lookOf(day(i, 0))).toBe(lookOf(day(i, 23)));
    }
  });
  it('淺色底用 light、深色底用 dark；兩種標誌、每張卡片的檔案都在，網址帶內容的版本', () => {
    expect([logoFile(false, 'sprint'), logoFile(true, 'sprint'), logoFile(false, 'spike'), logoFile(true, 'spike')]).toEqual(['logo-light.svg', 'logo-dark.svg', 'alt/logo-spike-light.svg', 'alt/logo-spike-dark.svg']);
    for (const f of [logoFile(false, 'sprint'), logoFile(true, 'sprint'), logoFile(false, 'spike'), logoFile(true, 'spike'), 'logo-light.png', ...Object.values(CARD_ART)]) {
      expect(existsSync(join(ROOT, 'public/brand', f)), f).toBe(true);
      expect(brandUrl(f)).toMatch(/brand\/[\w/-]+\.(svg|png)\?v=[0-9a-f]{8}$/);
    }
    expect(() => brandUrl('沒有這個.svg')).toThrow();
  });
  it('一律用 <img> 載入：程式與網頁裡沒有貼標誌的 SVG 原始碼', () => {
    for (const f of ['index.html', 'diag.html']) expect(read(f)).not.toMatch(/<svg/);
  });
});

describe('首頁的卡片', () => {
  const s = { actions: ACTIONS, favorites: [] as string[], recent: ['squat'] };
  it('有圖的四個動作都存在；第一次打開從有圖的排起，每個動作剛好一張', () => {
    expect(homeOrder(s).slice(0, 4)).toEqual(['track_crouch_start', 'vb_spike_jump', 'bb_layup', 'bd_overhead']);
    expect(homeOrder(s).sort()).toEqual(ACTIONS.map((a) => a.id).sort());
  });
  it('收藏在最前面，再來是最近用過的；刪掉的自訂動作不會留空格', () => {
    expect(homeOrder({ ...s, favorites: ['plank', 'bb_layup'], recent: ['pushup', '不存在', 'squat'] }).slice(0, 7)).toEqual(['track_crouch_start', 'vb_spike_jump', 'bb_layup', 'bd_overhead', 'plank', 'pushup', 'squat']);
  });
  it('每張卡片的名稱都不一樣（桌球、羽球都有準備姿勢）', () => {
    const names = ACTIONS.map((a) => cardName(a, ACTIONS));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('主畫面圖示與分享預覽', () => {
  const m = JSON.parse(read('public/manifest.webmanifest')) as { name: string; short_name: string; theme_color: string; background_color: string; icons: { src: string; sizes: string; purpose?: string }[] };
  const css = read('src/ui/theme/tokens.css'), light = css.slice(css.indexOf(':root,')), v = (n: string, from = css) => new RegExp(`--${n}: ([^;]+);`).exec(from)![1];
  it('名稱、顏色（和 tokens 一樣）、圖示的檔案都在', () => {
    expect([m.name, m.short_name, m.theme_color, m.background_color]).toEqual(['PE MOTION', 'PE MOTION', v('brand-b'), v('bg', light)]);
    expect(m.icons.map((i) => [i.src, i.sizes, i.purpose])).toEqual([['brand/icon-192.png', '192x192', undefined], ['brand/icon-512.png', '512x512', undefined], ['brand/icon-maskable-512.png', '512x512', 'maskable']]);
    for (const i of m.icons) { const b = readFileSync(join(ROOT, 'public', i.src)); expect(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`).toBe(i.sizes); }
  });
  it('兩個網頁都有分頁圖示、主畫面圖示；分享預覽是正式網址的完整路徑', () => {
    for (const f of ['index.html', 'diag.html']) for (const x of ['brand/favicon.svg', 'brand/favicon-32.png', 'brand/apple-touch-icon.png']) expect(read(f), f).toContain(x);
    expect(read('index.html')).toContain('<meta property="og:title" content="PE MOTION" />');
    expect(read('index.html')).toContain('<meta property="og:image" content="https://yentzuhsun-hue.github.io/pe-motion/brand/og-image.png" />');
  });
  it('配色和指定的一樣', () => {
    const court = css.slice(css.indexOf('[data-theme="court"] {'));
    expect(['bg', 'surface', 'line', 'text', 'muted', 'primary', 'primary-deep', 'good', 'form', 'safety'].map((n) => v(n, light))).toEqual(['#f3f6fa', '#ffffff', '#d4dfeb', '#14223a', '#4b5b71', '#174f9d', '#153970', '#216444', '#8c550d', '#a3413d']);
    expect(['bg', 'surface', 'text', 'muted', 'form', 'safety'].map((n) => v(n, court))).toEqual(['#0b1b36', '#12294d', '#ffffff', '#a9c8f0', '#ffc233', '#f0705c']);
    expect([v('brand-a'), v('brand-b'), v('brand-c'), v('brand-gradient')]).toEqual(['#2b69bc', '#174585', '#0b234a', 'linear-gradient(135deg, var(--brand-a), var(--brand-b) 55%, var(--brand-c))']);
  });
  it('整個專案找不到舊的螢光藍、螢光綠', () => {
    const old = [['2e8b', 'ff'], ['00e5', 'a0']].map((x) => x.join('')), hits: string[] = [];
    const walk = (d: string): void => { for (const n of readdirSync(d)) { const p = join(d, n); if (/^(node_modules|dist.*|\.git|models|mediapipe|videos|audit)$/.test(n)) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|mjs|js|css|html|svg|json|md|webmanifest|yml|conf)$/.test(n) && statSync(p).size < 5e6 && old.some((o) => readFileSync(p, 'utf8').toLowerCase().includes(o))) hits.push(relative(ROOT, p)); } };
    walk(ROOT);
    expect(hits).toEqual([]);
  });
});
