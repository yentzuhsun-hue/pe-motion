// 產生首頁卡片的圖：public/brand/moves/<動作>.svg（24 張）。火柴人或 src/ui/cardArt.ts 改了以後重跑：node scripts/cards.mjs
//   使用者給的四張（card-*.svg）不在這裡，不會動到。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url)), out = process.argv[2] ?? `${root}public/brand/moves`;
const v = await createServer({ root, configFile: false, server: { middlewareMode: true, hmr: false, watch: null, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { CARDS, cardSvg, paletteFrom } = await v.ssrLoadModule('/src/ui/cardArt.ts'), p = paletteFrom(readFileSync(`${root}src/ui/theme/tokens.css`, 'utf8'));
  mkdirSync(out, { recursive: true });
  let size = 0;
  for (const id of Object.keys(CARDS)) { const s = cardSvg(id, p); size += s.length; writeFileSync(`${out}/${id}.svg`, s); }
  console.log(`${Object.keys(CARDS).length} 張，共 ${Math.round(size / 1024)} KB → ${out}`);
} finally { await v.close(); }
