// 第四階段 P0-5：照 validation/dataset.json 跑整條規則管線，算 Precision、Recall、F1、次數 MAE、非目標誤判、回饋延遲。
// VALIDATE_WRITE=1 時把結果寫成 docs/VALIDATION-v0.4.md 與 docs/validation/v0.4.json（npm run validate）。
// 重要：開發集（split = dev）是規則開發時看過的，數字會偏樂觀，不是驗證結果。
// 保留測試集（split = heldout）開發時沒看過，和開發集分開算、分開寫，不合併成一個數字。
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
interface Dataset { annotators: Record<string, string>; clips: Clip[]; positives: Pos[]; negativeSegments: Seg[]; negatives: Neg[]; heldout: { '//': string; rulesFrozenAt: string; outOfSpec: { file: string; action: string; why: string; expect: string }[] }; missing: { categories: string[]; splits: string[] } }

const D = JSON.parse(readFileSync('validation/dataset.json', 'utf8')) as Dataset;
const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const act = (id: string) => normalizeAction(ALL[`../actions/${id}.json`]);
const run = (file: string, id: string, o: ReplayOptions = {}) => { const d = loadDump(file), a = act(id); return replay(d, a, { ...(a.needs?.calibration ? { pxPerHeight: d.h * 0.7 } : {}), ...o }); };
const repTimes = (r: ReturnType<typeof run>) => r.events.flatMap((e) => (e.type === 'rep' ? [(e.t - 1000) / 1000] : []));
const clipOf = new Map(D.clips.map((c) => [c.file, c]));
const inSplit = (s: Clip['split']) => (x: { file: string }) => clipOf.get(x.file)?.split === s;
const used = [...D.positives, ...D.negatives, ...D.negativeSegments];
const have = used.filter(inSplit('dev')).every((x) => hasDump(x.file));
// 保留測試集的關鍵點檔還沒產生時（標註先提交、之後才跑系統），只跳過保留測試集那一節
const haveHeldout = [...used.filter(inSplit('heldout')), ...D.heldout.outOfSpec].every((x) => hasDump(x.file));
/** 引擎的 undetermined 也包含「無法確認是不是這個動作」的嘗試（verdict.ts 的 judge）。報告裡分開：
 *  品質無法判定 = 有算次數、但品質判斷不了的那幾下；無法確認 = 不算次數的嘗試 */
const split3 = (r: ReturnType<typeof run>) => {
  const c = r.last!.counts, unconfirmed = c.attempts - c.recognized, undetermined = r.events.filter((e) => e.type === 'rep' && e.verdict === 'undetermined').length;
  if (undetermined + unconfirmed < c.undetermined) throw new Error('計數不一致：無法判定的次數比有算的加沒算的還多');
  return { unconfirmed, undetermined };
};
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
  it('驗證集與初學者資料還是空的；保留測試集和開發集不共用影片與來源組，標註是跑系統之前做的', () => {
    expect(D.clips.filter((c) => c.split === 'validation' || c.split === 'beginner')).toEqual([]);
    expect(D.missing.splits).toEqual(['validation', 'beginner']);
    const ho = D.clips.filter((c) => c.split === 'heldout'), devGroups = new Set(D.clips.filter((c) => c.split === 'dev').map((c) => c.group));
    expect(ho.length).toBeGreaterThan(0);
    for (const c of ho) expect(devGroups.has(c.group), c.group).toBe(false);
    for (const p of [...D.positives, ...D.negativeSegments].filter(inSplit('heldout'))) expect(p.annotator).toBe('ai-frames-2026-12-12-heldout');
    for (const o of D.heldout.outOfSpec) expect(clipOf.get(o.file)?.split, o.file).toBe('heldout');
  });
});

/** 算一個分割裡每個動作的指標（只用這個分割的影片） */
function rowsFor(split: Clip['split']) {
  const pos = D.positives.filter(inSplit(split)), segs = D.negativeSegments.filter(inSplit(split)), negs = D.negatives.filter(inSplit(split));
  const actions = [...new Set([...pos.map((p) => p.action), ...negs.flatMap((n) => n.actions)])].sort();
  const rows = actions.map((id) => {
      let cnt: Counts = ZERO, evt: Counts = ZERO, segFp = 0, negFp = 0, negAchieved = 0, negRuns = 0, und = 0, rec = 0, unc = 0;
      const lat: number[] = [], maePairs: [number, number][] = [], clips: string[] = [], groups = new Set<string>(), negCats = new Set<string>(), detail: string[] = [];
      for (const p of pos.filter((x) => x.action === id)) {
        const r = run(p.file, id, p.hand ? { hand: p.hand } : {}), c = r.last!.counts, ts = repTimes(r);
        cnt = add(cnt, countLevel(c.recognized, p.count)); maePairs.push([c.recognized, p.count]); const u = split3(r); und += u.undetermined; unc += u.unconfirmed; rec += c.recognized;
        clips.push(p.file); groups.add(clipOf.get(p.file)!.group);
        let e = '';
        if (p.reps) { const m = matchEvents(ts, p.reps.map(([from, to]) => ({ from, to }))); evt = add(evt, m); lat.push(...m.latency); e = `，逐下對到 ${m.tp}／${p.reps.length}${m.fp ? `，多 ${m.fp} 次（${m.unmatched.map((t) => t.toFixed(1)).join('、')} 秒）` : ''}`; }
        detail.push(`${p.file}：標註 ${p.count}、系統 ${c.recognized}（品質無法判定 ${u.undetermined}${u.unconfirmed ? `；另有 ${u.unconfirmed} 次無法確認是不是這個動作，不算數` : ''}）${e}`);
      }
      for (const s of segs.filter((x) => x.action === id)) {
        const n = inSegment(repTimes(run(s.file, id)), s); segFp += n; s.categories.forEach((k) => negCats.add(k));
        if (n) detail.push(`${s.file} ${s.from}–${s.to} 秒（${s.what}）被算成 ${n} 下`);
      }
      for (const n of negs.filter((x) => x.actions.includes(id))) {
        const c = run(n.file, id).last!.counts; negRuns++; negFp += c.recognized; negAchieved += c.achieved; n.categories.forEach((k) => negCats.add(k));
        if (c.recognized) detail.push(`${n.file}（${n.categories.join('、')}）被算成 ${c.recognized} 次${c.achieved ? `，其中 ${c.achieved} 次「已達成」` : ''}`);
      }
      return { id, name: act(id).name, clips: clips.length, groups: groups.size, count: { ...cnt, ...prf(cnt) }, event: { ...evt, ...prf(evt) }, mae: mae(maePairs), undeterminedRate: rec ? und / rec : null, unconfirmed: unc,
        latency: { n: lat.length, median: quantile(lat, 0.5), p90: quantile(lat, 0.9), max: lat.length ? Math.max(...lat) : null }, segmentFp: segFp, negativeRuns: negRuns, negativeFp: negFp, negativeAchieved: negAchieved, negativeCategories: [...negCats].sort(), detail };
  });
  // 基本檢查：寫出來的數字和逐支影片加總一致
  for (const r of rows) expect(r.count.tp + r.count.fn).toBe(pos.filter((p) => p.action === r.id).reduce((s, p) => s + p.count, 0));
  return rows;
}
type Row = ReturnType<typeof rowsFor>[number];
const table = (rows: Row[]) => `| 動作 | 有標註的影片（來源組） | 次數 P / R / F1 | 逐下 P / R / F1 | 次數 MAE | 品質無法判定（有算的那幾下） | 無法確認（不算數） | 非目標片段誤算 | 非目標影片誤算（跑幾支） | 誤判成「已達成」 | 回饋延遲 中位數 / p90 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.map((r) => `| ${r.name} | ${r.clips ? `${r.clips}（${r.groups}）` : '沒有'} | ${r.clips ? `${pct(r.count.precision)} / ${pct(r.count.recall)} / ${pct(r.count.f1)}` : '—'} | ${r.event.tp + r.event.fn ? `${pct(r.event.precision)} / ${pct(r.event.recall)} / ${pct(r.event.f1)}` : '—'} | ${r.mae === null ? '—' : r.mae.toFixed(2)} | ${pct(r.undeterminedRate)} | ${r.clips ? r.unconfirmed : '—'} | ${r.segmentFp} | ${r.negativeFp}（${r.negativeRuns}） | ${r.negativeAchieved} | ${r.latency.n ? `${sec(r.latency.median)} / ${sec(r.latency.p90)}（${r.latency.n} 下）` : '—'} |`).join('\n')}`;
const details = (rows: Row[]) => rows.filter((r) => r.detail.length).map((r) => `**${r.name}**\n\n${r.detail.map((d) => `- ${d}`).join('\n')}`).join('\n\n');

describe.skipIf(!have)('指標', () => {
  it('開發集與保留測試集分開算；VALIDATE_WRITE=1 時寫成文件', () => {
    const rows = rowsFor('dev');
    // 穩定度：同一支影片換抽幀（不是獨立樣本），只做開發集
    const stability = D.positives.filter(inSplit('dev')).filter((p) => p.reps).flatMap((p) => [2, 3].map((every) => { const c = run(p.file, p.action, { every, ...(p.hand ? { hand: p.hand } : {}) }).last!.counts.recognized; return { file: p.file, action: p.action, every, truth: p.count, system: c }; }));

    // 保留測試集：只用凍結的規則跑一次；不符拍攝條件的只記錄系統怎麼反應，不算進指標
    const ho = haveHeldout ? rowsFor('heldout') : null;
    const oos = haveHeldout ? D.heldout.outOfSpec.map((o) => {
      const d = loadDump(o.file), rr = run(o.file, o.action), c = rr.last!.counts, seen = d.frames.filter((f) => f.length > 1).length;
      return { ...o, name: act(o.action).name, seen: d.frames.length ? seen / d.frames.length : 0, counts: c, split: split3(rr) };
    }) : [];
    if (!process.env.VALIDATE_WRITE) return;

    const allCats = ['走動', '撿東西', '彎腰', '轉身', '運球', '跨步', '揮拍', '多人'];
    const covered = new Set(rows.flatMap((r) => r.negativeCategories));
    const md = `# 驗證結果 v0.4（第四階段 P0-5）

> 由 \`npm run validate\`（\`src/validation/report.test.ts\`）照 [validation/dataset.json](../validation/dataset.json) 產生。產生日期 ${new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)}。

## 先說清楚

1. **「開發集」那幾節不是驗證結果。** 那些影片都在規則開發時看過、用來調過條件（split = dev），數字一定比真正獨立的資料好看。開發時沒看過的影片在「保留測試集」一節另外算，兩者不合併。驗證集、初學者資料目前是**空的**。
2. **次數和逐下時間都不是老師標的。** ${Object.entries(D.annotators).map(([k, v]) => `\`${k}\`：${v}`).join('；')}。
3. 全部是成人或選手的公開影片（保留測試集也是），沒有高中生、沒有課堂的固定鏡頭。**不能用來說明動作品質判定的科學效度。**
4. 同一支影片換抽幀重跑不是獨立樣本，放在最後「穩定度」，不算進樣本數。
5. 「無法確認」（不像這個動作、看不清楚）的嘗試不算數（學生畫面：整個人都拍到時說「沒做完整」，否則說「無法判定」）；「品質無法判定」的那一下有算次數，但不給達成或待改善。

## 資料分割

| 分割 | 影片 | 來源組（同一個人或同一個來源算一組） |
| --- | --- | --- |
${(['dev', 'validation', 'heldout', 'beginner'] as const).map((s) => { const cs = D.clips.filter((c) => c.split === s); return `| ${{ dev: '開發集（規則開發時用過）', validation: '驗證集', heldout: '保留測試集', beginner: '初學者／不標準動作' }[s]} | ${cs.length || '沒有'} | ${new Set(cs.map((c) => c.group)).size || '—'} |`; }).join('\n')}

## 開發集：每個動作

${table(rows)}

- 次數層級：每支影片 TP = 兩者較少的、多數的算 FP、少數的算 FN；不看時間。逐下層級：系統說「一下」的時間要落在標註的 [開始 − 0.5, 站直 + 1.5] 秒之間，一對一。
- 回饋延遲 = 系統說「這一下」的時間 − 標註的站直（或撐起）時間。這是規則判斷的延遲，**不含**鏡頭到畫面的延遲；標註本身有約 ±0.5 秒誤差。
- 非目標影片：用這個動作去判斷別的動作的影片，系統數到的次數都算誤判。

### 逐支影片（開發集）

${details(rows)}

${ho ? `## 保留測試集（開發時沒看過）

${D.heldout['//']}

- **樣本很少**：有標註次數的只有深蹲 2 支、伏地挺身 2 支（各來自不同來源）。一支影片多算或少算一下，百分比就差很多，不能當成穩定的準確率。
- **2026-12-22 起，這幾支不再算「沒看過」：** 為了降低「無法判定」，看過這幾支的關鍵點之後才改規則（把握門檻 0.65 → 0.55、看到一半以上的項目就判）。下面的數字會比真正沒看過的影片好看；第一次凍結跑的結果（伏地挺身 召回 13%、深蹲 88%）在 git 歷史裡。要知道真正的表現，需要新的影片。
- 標註是 AI 助理在跑系統之前看逐格圖做的（\`ai-frames-2026-12-12-heldout\`），沒有經過老師或第二位標註者確認。
- 全部是成人的公開影片，拍法和課堂不同（見「拍攝方式」）；**不是高中生、不是課堂、不能說明科學效度**。

| 影片 | 拍攝方式 |
| --- | --- |
${D.clips.filter((c) => c.split === 'heldout').map((c) => `| ${c.file} | ${c.view}（${c.who}，${typeof c.people === "number" ? `${c.people} 人` : c.people}） |`).join('\n')}

${table(ho)}

### 逐支影片（保留測試集）

${details(ho)}

### 不符拍攝條件的影片（只記錄，不算進指標）

| 影片 | 用哪個動作跑 | 為什麼不符 | 事先寫下的預期 | 看得到人的幀 | 系統數到 | 已達成 | 待改善 | 品質無法判定 | 無法確認（不算數） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${oos.map((o) => `| ${o.file} | ${o.name} | ${o.why} | ${o.expect} | ${pct(o.seen)} | ${o.counts.recognized} | ${o.counts.achieved} | ${o.counts.improve} | ${o.split.undetermined} | ${o.split.unconfirmed} |`).join('\n')}
` : '## 保留測試集\n\n關鍵點檔還沒產生，這一節沒有結果。'}

## 非目標動作的涵蓋（開發集）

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
    writeFileSync('docs/validation/v0.4.json', `${JSON.stringify({ generated: new Date().toISOString(), split: 'dev', rows: rows.map(({ detail: _d, ...r }) => r), stability, heldout: ho ? { rulesFrozenAt: D.heldout.rulesFrozenAt, rows: ho.map(({ detail: _d, ...r }) => r), outOfSpec: oos } : null }, null, 1)}\n`);
  }, 120_000);
});
