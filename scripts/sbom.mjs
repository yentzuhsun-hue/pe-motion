// 負責：產生 SBOM（軟體物料清單，CycloneDX 1.5）。npm 產生套件的部分，這裡補上模型與 WASM（含來源網址、SHA-256、授權），並分清楚哪些真的會交付給使用者。
// 輸出：docs/security/sbom.cdx.json（機器讀）、docs/security/THIRD_PARTY.md（人讀）。用法：npm run sbom
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lock, root } from './assets.mjs';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const bom = JSON.parse(execFileSync(npm, ['sbom', '--sbom-format', 'cyclonedx', '--package-lock-only'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')), pl = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
const prod = new Set(Object.entries(pl).filter(([k, v]) => k && !v.dev && !v.devOptional && !v.optional).map(([k]) => k.replace(/^.*node_modules\//, '')));
delete bom.serialNumber; bom.metadata.timestamp = undefined; // 每次一樣的內容才好比對差異
for (const c of bom.components) c.scope = prod.has(c.group ? `${c.group}/${c.name}` : c.name) ? 'required' : 'excluded'; // excluded：只在開發、測試、建置時用，不會交付
bom.components.push(...lock.map((f) => ({
  type: f.path.endsWith('.wasm') ? 'library' : 'machine-learning-model', 'bom-ref': `asset:${f.path}`, name: f.name, version: f.version, scope: 'required', supplier: { name: f.supplier },
  hashes: [{ alg: 'SHA-256', content: f.sha256 }], licenses: [{ license: { id: f.license } }], externalReferences: [{ type: 'distribution', url: f.url ?? `https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-${f.version}.tgz` }, { type: 'documentation', url: f.docs }],
  properties: [{ name: 'path', value: `public/${f.path}` }, { name: 'bytes', value: String(f.bytes) }],
})));
writeFileSync(join(root, 'docs/security/sbom.cdx.json'), `${JSON.stringify(bom, null, 1)}\n`);

const lic = (c) => c.licenses?.map((l) => l.license?.id ?? l.license?.name ?? l.expression).join('、') || '沒有標示';
const rows = (xs) => xs.map((c) => `| ${c.group ? `${c.group}/` : ''}${c.name} | ${c.version} | ${lic(c)} |`).join('\n');
const dev = bom.components.filter((c) => c.scope === 'excluded'), ship = bom.components.filter((c) => c.scope === 'required' && !c['bom-ref'].startsWith('asset:')), count = {};
for (const c of dev) count[lic(c)] = (count[lic(c)] ?? 0) + 1;
writeFileSync(join(root, 'docs/security/THIRD_PARTY.md'), `# 第三方軟體與授權

> 由 \`npm run sbom\` 產生（PE MOTION ${pkg.version}）。機器可讀的完整清單：[sbom.cdx.json](sbom.cdx.json)（CycloneDX ${bom.specVersion}）。

## 會交付到使用者瀏覽器的

| 套件 | 版本 | 授權 |
| --- | --- | --- |
${rows(ship)}

| 模型與 WASM | 版本 | 大小 | 授權 | SHA-256 | 來源 |
| --- | --- | --- | --- | --- | --- |
${lock.map((f) => `| ${f.name} | ${f.version} | ${(f.bytes / 1048576).toFixed(1)} MB | ${f.license} | \`${f.sha256}\` | ${f.url ? `[固定版本網址](${f.url})` : `npm 套件 @mediapipe/tasks-vision ${f.version}`} |`).join('\n')}

模型的授權依 Google 的說明頁與模型卡；使用前請自行確認最新條款。MediaPipe 套件內建把使用統計送到 Google 的功能，本專案用 CSP 擋掉（見 docs/NETWORK.md）。

## 只在開發、測試、建置時使用（不會交付）

共 ${dev.length} 個套件：${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n} 個`).join('、')}。直接使用的：${Object.entries(pkg.devDependencies).map(([k, v]) => `${k} ${v}`).join('、')}。

## 測試資料

\`dev/poses/\` 是公開影片的關鍵點（沒有影像），影片作者與授權見 [dev/videos/SOURCES.md](../../dev/videos/SOURCES.md)。
`);
console.log(`SBOM：${bom.components.length} 個元件，其中交付 ${ship.length + lock.length} 個`);
