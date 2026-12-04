// 負責：把 deploy/headers.json 轉成各主機的設定檔（Cloudflare Pages 與 Netlify 用同一種 _headers 格式；nginx）。用法：node scripts/headers.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './assets.mjs';
const h = Object.entries(JSON.parse(readFileSync(join(root, 'deploy/headers.json'), 'utf8'))).filter(([k]) => k !== '//');
writeFileSync(join(root, 'deploy/_headers'), `/*\n${h.map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n  Cache-Control: no-cache\n\n/assets/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n`);
writeFileSync(join(root, 'deploy/nginx.conf'), `# 放進 server { } 裡；root 指到 dist/。\n${h.map(([k, v]) => `add_header ${k} "${v.replace(/[\\"]/g, '\\$&')}" always;`).join('\n')}\nlocation / { try_files $uri $uri/ =404; }\ntypes { application/wasm wasm; }\n`);
console.log('deploy/_headers、deploy/nginx.conf');
