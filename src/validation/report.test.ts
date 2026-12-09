// 第四階段 P0-5：照 validation/dataset.json 跑整條規則管線，算 Precision、Recall、F1、次數 MAE、非目標誤判、回饋延遲。
// VALIDATE_WRITE=1 時把結果寫成 docs/VALIDATION-v0.4.md 與 docs/validation/v0.4.json（npm run validate）。
// 重要：目前所有資料都是規則開發時看過的（split = dev），算出來的數字是「開發集」表現，會偏樂觀，不是驗證結果。
// 同一支影片換抽幀重跑不是獨立樣本，只放在「穩定度」一節，不加進樣本數。
/// <reference types="node" />
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasDump, loadDump, replay, type ReplayOptions } from '../rules/fixtures/replayPose';
import { normalizeAction, type ActionDef } from '../rules/schema';
import { add, countLevel, inSegment, mae, matchEvents, prf, quantile, ZERO, type Counts } from './metrics';

interface Clip { file: string; group: string; split: 'dev' | 'validation' | 'heldout' | 'beginner'; people: number | string; view: string; who: string }
interface Pos { file: string; action: string; count: number; reps?: [number, number][]; hand?: 'left' | 'right'; annotator: string; note?: string }
interface Seg { file: string; action: string; from: number; to: number; categories: string[]; what: string; annotator: string }
interface Neg { file: string; categories: string[]; actions: string[]; note?: string }
interface Dataset { annotators: Record<string, string>; clips: Clip[]; positives: Pos[]; negativeSegments: Seg[]; negatives: Neg[]; missing: { categories: string[]; splits: string[] } }

const D = JSON.parse(readFileSync('validation/dataset.json', 'utf8')) as Dataset;
const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const act = (id: string) => normalizeAction(ALL[`../actions/${id}.json`]);
const run = (file: string, id: string, o: ReplayOptions = {}) => { const d = loadDump(file), a = act(id); return replay(d, a, { ...(a.needs?.calibration ? { pxPerHeight: d.h * 0.7 } : {}), ...o }); };
const repTimes = (r: ReturnType<typeof run>) => r.events.flatMap((e) => (e.type === 'rep' ? [(e.t - 1000) / 1000] : []));
const have = [...D.positives, ...D.negatives, ...D.negativeSegments].every((x) => hasDump(x.file));
const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(0)}%`);
const sec = (x: number | null) => (x === null ? '—' : `${x.toFixed(2)} 秒`);

describe('驗證資料清單', () => {
  it('每一支用到的影片都登記了分割與來源組；同一組只在同一個分割', () => {
    const clip = new Map(D.clips.map((c) => [c.file, c]));
    for (const x of [...D.positives, ...D.negatives, ...D.negativeSegments]) expect(clip.has(x.file), x.file).toBe(true);
    const splitOf = new Map<string, string>();
    for (const c of D.clips) { expect(splitOf.get(c.group) ?? c.split, c.group).toBe(c.split); splitOf.set(c.group, c.split); }
    for (const p of [...D.positives, ...D.negativeSegments]) expect(Object.keys(D.annotators)).toContain(p.annotator);
  });
  it('只用真人影片：每支都在 dev/videos/SOURCES.md 登記來源；不引用合成骨架（合成骨架只在規則單元測試裡，不算進驗證報告）', () => {
    const src = readFileSync('dev/videos/SOURCES.md', 'utf8');
    for (const c of D.clips) expect(src, c.file).toContain(c.file);
    expect(JSON.stringify(D)).not.toMatch(/synth|合成|模擬/i);
  });
  it('目前沒有獨立的驗證集與保留測試集：照實記錄，不假裝有', () => {
    expect(D.clips.filter((c) => c.split !== 'dev')).toEqual([]);
    expect(D.missing.splits).toEqual(['validation', 'heldout', 'beginner']);
  });
});

describe.skipIf(!have)('指標（開發集）', () => {
  it('算出每個動作的指標；VALIDATE_WRITE=1 時寫成文件', () => {
    const actions = [...new Set([...D.positives.map((p) => p.action), ...D.negatives.flatMap((n) => n.actions)])].sort();
    const rows = actions.map((id) => {
      let cnt: Counts = ZERO, evt: Counts = ZERO, segFp = 0, negFp = 0, negAchieved = 0, negRuns = 0, und = 0, rec = 0;
      const lat: number[] = [], maePairs: [number, number][] = [], clips: string[] = [], groups = new Set<string>(), negCats = new Set<string>(), detail: string[] = [];
      for (const p of D.positives.filter((x) => x.action === id)) {
        const r = run(p.file, id, p.hand ? { hand: p.hand } : {}), c = r.last!.counts, ts = repTimes(r);
        cnt = add(cnt, countLevel(c.recognized, p.count)); maePairs.push([c.recognized, p.count]); und += c.undetermined; rec += c.recognized;
        clips.push(p.file); groups.add(D.clips.find((x) => x.file === p.file)!.group);
        let e = '';
        if (p.reps) { const m = matchEvents(ts, p.reps.map(([from, to]) => ({ from, to }))); evt = add(evt, m); lat.push(...m.latency); e = `，逐下對到 ${m.tp}／${p.reps.length}${m.fp ? `，多 ${m.fp} 次（${m.unmatched.map((t) => t.toFixed(1)).join('、')} 秒）` : ''}`; }
        detail.push(`${p.file}：標註 ${p.count}、系統 ${c.recognized}（品質無法判定 ${c.undetermined}）${e}`);
      }
      for (const s of D.negativeSegments.filter((x) => x.action === id)) {
        const n = inSegment(repTimes(run(s.file, id)), s); segFp += n; s.categories.forEach((k) => negCats.add(k));
        if (n) detail.push(`${s.file} ${s.from}–${s.to} 秒（${s.what}）被算成 ${n} 下`);
      }
      for (const n of D.negatives.filter((x) => x.actions.includes(id))) {
        const c = run(n.file, id).last!.counts; negRuns++; negFp += c.recognized; negAchieved += c.achieved; n.categories.forEach((k) => negCats.add(k));
        if (c.recognized) detail.push(`${n.file}（${n.categories.join('、')}）被算成 ${c.recognized} 次${c.achieved ? `，其中 ${c.achieved} 次「已達成」` : ''}`);
      }
      return { id, name: act(id).name, clips: clips.length, groups: groups.size, count: { ...cnt, ...prf(cnt) }, event: { ...evt, ...prf(evt) }, mae: mae(maePairs), undeterminedRate: rec ? und / rec : null,
        latency: { n: lat.length, median: quantile(lat, 0.5), p90: quantile(lat, 0.9), max: lat.length ? Math.max(...lat) : null }, segmentFp: segFp, negativeRuns: negRuns, negativeFp: negFp, negativeAchieved: negAchieved, negativeCategories: [...negCats].sort(), detail };
    });
    // 穩定度：同一支影片換抽幀（不是獨立樣本）
    const stability = D.positives.filter((p) => p.reps).flatMap((p) => [2, 3].map((every) => { const c = run(p.file, p.action, { every, ...(p.hand ? { hand: p.hand } : {}) }).last!.counts.recognized; return { file: p.file, action: p.action, every, truth: p.count, system: c }; }));

    // 基本檢查：寫出來的數字和逐支影片加總一致
    for (const r of rows) expect(r.count.tp + r.count.fn).toBe(D.positives.filter((p) => p.action === r.id).reduce((s, p) => s + p.count, 0));
    if (!process.env.VALIDATE_WRITE) return;

    const allCats = ['走動', '撿東西', '彎腰', '轉身', '運球', '跨步', '揮拍', '多人'];
    const covered = new Set(rows.flatMap((r) => r.negativeCategories));
    const md = `# 驗證結果 v0.4（第四階段 P0-5）

> 由 \`npm run validate\`（\`src/validation/report.test.ts\`）照 [validation/dataset.json](../validation/dataset.json) 產生。產生日期 ${new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)}。

## 先說清楚

1. **這不是驗證結果，是開發集的表現。** 所有影片都在規則開發時看過、用來調過條件（split = dev）。驗證集、保留測試集、初學者資料目前都是**空的**；開發集的數字一定比真正獨立的資料好看。
2. **次數和逐下時間都不是老師標的。** ${Object.entries(D.annotators).map(([k, v]) => `\`${k}\`：${v}`).join('；')}。
3. 全部是成人或選手的公開影片，沒有高中生、沒有課堂的固定鏡頭。**不能用來說明動作品質判定的科學效度。**
4. 同一支影片換抽幀重跑不是獨立樣本，放在最後「穩定度」，不算進樣本數。
5. 「無法確認」（不像這個動作、看不清楚）的嘗試不算數，也不算錯；「品質無法判定」的那一下有算次數，但不給達成或待改善。

## 資料分割

| 分割 | 影片 | 來源組（同一個人或同一個來源算一組） |
| --- | --- | --- |
${(['dev', 'validation', 'heldout', 'beginner'] as const).map((s) => { const cs = D.clips.filter((c) => c.split === s); return `| ${{ dev: '開發集（規則開發時用過）', validation: '驗證集', heldout: '保留測試集', beginner: '初學者／不標準動作' }[s]} | ${cs.length || '沒有'} | ${new Set(cs.map((c) => c.group)).size || '—'} |`; }).join('\n')}

## 每個動作

| 動作 | 有標註的影片（來源組） | 次數 P / R / F1 | 逐下 P / R / F1 | 次數 MAE | 品質無法判定 | 非目標片段誤算 | 非目標影片誤算（跑幾支） | 誤判成「已達成」 | 回饋延遲 中位數 / p90 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.map((r) => `| ${r.name} | ${r.clips ? `${r.clips}（${r.groups}）` : '沒有'} | ${r.clips ? `${pct(r.count.precision)} / ${pct(r.count.recall)} / ${pct(r.count.f1)}` : '—'} | ${r.event.tp + r.event.fn ? `${pct(r.event.precision)} / ${pct(r.event.recall)} / ${pct(r.event.f1)}` : '—'} | ${r.mae === null ? '—' : r.mae.toFixed(2)} | ${pct(r.undeterminedRate)} | ${r.segmentFp} | ${r.negativeFp}（${r.negativeRuns}） | ${r.negativeAchieved} | ${r.latency.n ? `${sec(r.latency.median)} / ${sec(r.latency.p90)}（${r.latency.n} 下）` : '—'} |`).join('\n')}

- 次數層級：每支影片 TP = 兩者較少的、多數的算 FP、少數的算 FN；不看時間。逐下層級：系統說「一下」的時間要落在標註的 [開始 − 0.5, 站直 + 1.5] 秒之間，一對一。
- 回饋延遲 = 系統說「這一下」的時間 − 標註的站直（或撐起）時間。這是規則判斷的延遲，**不含**鏡頭到畫面的延遲；標註本身有約 ±0.5 秒誤差。
- 非目標影片：用這個動作去判斷別的動作的影片，系統數到的次數都算誤判。

### 逐支影片

${rows.filter((r) => r.detail.length).map((r) => `**${r.name}**\n\n${r.detail.map((d) => `- ${d}`).join('\n')}`).join('\n\n')}

## 非目標動作的涵蓋

| 類別 | 有沒有資料 |
| --- | --- |
${allCats.map((k) => `| ${k} | ${covered.has(k) ? '有（見上表）' : '**沒有**'} |`).join('\n')}
| 遮擋 | 只有合成的：真人關鍵點把部分點設成看不見（\`src/rules/realVideo.test.ts\`），和真人資料分開 |

缺的：${D.missing.categories.join('、')}。

## 穩定度（同一支影片換抽幀，不是獨立樣本）

| 影片 | 動作 | 每幾幀取一幀 | 標註 | 系統 |
| --- | --- | --- | --- | --- |
${stability.map((s) => `| ${s.file} | ${act(s.action).name} | ${s.every} | ${s.truth} | ${s.system} |`).join('\n')}

## 要怎麼補成真正的驗證

1. 新的影片先決定分割再看：保留測試集的影片在規則改完、版本凍結前**不打開、不跑**。
2. 同一個人、同一節課的影片放同一組，只能在同一個分割。
3. 每一下的時間由老師（或兩位標註者各標一次再對照）標，標註格式就是 \`validation/dataset.json\` 的 \`reps\`。現有的 AI 標註可以用 \`node e2e/contact-sheet.mjs\` 產生逐格圖核對。
4. 需要的資料：高中生在課堂的固定鏡頭影片（要學校、學生本人與家長同意，只在本機處理），以及初學者、不標準的動作。下載公開影片需要專案擁有者同意。
`;
    mkdirSync('docs/validation', { recursive: true });
    writeFileSync('docs/VALIDATION-v0.4.md', md);
    writeFileSync('docs/validation/v0.4.json', `${JSON.stringify({ generated: new Date().toISOString(), split: 'dev', rows: rows.map(({ detail: _d, ...r }) => r), stability }, null, 1)}\n`);
  }, 120_000);
});
