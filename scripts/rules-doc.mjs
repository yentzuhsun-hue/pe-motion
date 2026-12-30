// 開發用：從 src/actions/*.json 產生 docs/RULES.md（規則依據總表），文件和程式用的門檻永遠一致。
// 用法：node scripts/rules-doc.mjs（改了動作定義後重跑）
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(import.meta.dirname, '..');
const dir = path.join(root, 'src/actions');
const A = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const VIEW = { side: '側面', front: '正面', oblique45: '斜 45 度', rearOblique: '斜後方' };
const LEVEL = { none: '還沒有用真人影片驗證，或拿影片核對時沒有通過', limited: '只用少數公開影片看過', videos: '用公開影片和逐格計數比對過次數（開發集）', class: '真實課堂驗證過' };
const BASIS = { literature: '有文獻支持方向，數字仍是教學初值', teaching: '教學慣例', video: '用影片調整' };
const SEV = { safety: '優先', form: '動作', polish: '細節' };
const INFO = { measured: '直接量測', estimated: '模型推估', observe: '教學觀察提示' };
const r = ([a, b]) => (a !== null && b !== null ? `${a} – ${b}` : a !== null ? `≥ ${a}` : b !== null ? `≤ ${b}` : '不限');
const order = ['squat', 'volleyball_bump', 'volleyball_set', 'vb_set_height', 'vb_approach_side', 'vb_approach_front', 'vb_spike_jump', 'vb_serve_over', 'basketball_shot', 'bb_layup', 'basketball_defense', 'bb_dribble', 'tt_forehand', 'bd_ready', 'bd_clear', 'bd_overhead', 'bs_pitch', 'track_crouch_start', 'pushup', 'lunge', 'plank', 'vertical_jump', 'kinetic_chain', 'twist_shoulders', 'twist_hips'];
const done = order.map((id) => A.find((a) => a.id === id)).filter((a) => a?.science);
const forgot = A.filter((a) => a.science && !order.includes(a.id)).map((a) => a.id);
if (forgot.length) throw new Error(`這些動作有寫依據，但沒有列進 order，文件會漏掉：${forgot.join('、')}`);
const rest = A.filter((a) => !a.science);
let o = `# 規則依據

> 這份文件由 \`scripts/rules-doc.mjs\` 從動作定義檔產生，門檻和程式實際使用的相同。教師模式的「規則依據與限制」顯示同一份內容。

## 先說清楚的三件事

1. **「已達成」的意思是「系統看得清楚的項目都在門檻內」，不是動作正確的證明。** 沒有任何一個動作的品質判定和專家評分比對過；和動作捕捉比對過的，只有深蹲和弓箭步的膝角、上身前傾（8–9 位成人，每個動作的「限制」寫了差多少）。
2. **看不看得清楚（visibility）不是判定準確率。** 它是姿態模型對「這個點在畫面上看不看得到」的估計；點看得很清楚，角度仍可能差很多：深蹲最低點，兩條腿都看得很清楚，立體座標的膝角和動作捕捉仍然差 22 度左右（所以深蹲換了量法）。
3. **膝距比（膝距 ÷ 踝距）只是膝蓋對齊的外觀。** 它不是膝關節受力，也不能預測受傷。

## 四種資訊類型

每一項回饋都標了它是哪一種資訊（教師模式與設定裡看得到，學生畫面不顯示）：

| 類型 | 意思 | 例子 |
| --- | --- | --- |
| 直接量測 | 骨架點在畫面上的位置、先後、次數或時間直接算出，不需要推深度；骨架點本身仍可能有誤差 | 手有沒有高過頭、起跑反應時間、身體是不是一直線（側面） |
| 模型推估 | 單一鏡頭推估的 3D 角度、速度、距離或球的位置，誤差可能不小 | 膝角、上半身前傾、揮臂角速度、球的最高點 |
| 教學觀察提示 | 外觀的代理指標，只提醒老師去看，不能確認真正的狀態 | 膝距比（不等於膝足對位）、左右膝角差（不等於出力） |
| 無法判定 | 沒拍到全身、或不能確定是不是這個動作時，這一項不評，不代表做錯 | 被擋住、離開畫面、不像這個動作 |

「優先」（程式裡叫 safety）的意思是「先提醒」，不是安全判斷：**系統不從動作外觀判斷受傷風險。**

文獻依公開摘要、開放全文或搜尋到的內容整理，沒有逐篇精讀全文。文獻多半研究成人或選手，支持的是「方向」（例如技巧好的人較多用腿），沒有任何一篇給出適用高中生的單一角度門檻。高中生的體型大多已接近成人，但多半是初學者、不是選手：成人文獻的方向可以參考，門檻仍要在課堂上確認。

| 動作 | 拍攝方向 | 看球嗎 | 驗證程度 |
| --- | --- | --- | --- |
${done.map((a) => `| [${a.name}](#${a.name}) | ${VIEW[a.view]} | ${a.needs?.objects?.includes('ball') ? '會' : '不會，只看身體'} | ${LEVEL[a.science.validation.level]} |`).join('\n')}
${rest.map((a) => `| ${a.name}（${a.category}） | ${VIEW[a.view]} | ${a.needs?.objects?.includes('ball') ? '會' : '不會，只看身體'} | 這一輪還沒整理依據，門檻是教學慣例的初值 |`).join('\n')}
`;
for (const a of done) {
  const s = a.science, T = new Map(s.thresholds.map((t) => [t.check, t]));
  const id = [...(a.repRule?.requires ?? []).map((q) => `\`${q.feature}\` ${r(q.range)}${q.ifUnknown === 'reject' ? '（看不到就不確認）' : ''}`), ...(a.trigger?.accept ?? []).map((q) => `\`${q.feature}\` ${r(q.range)}`)];
  o += `
## ${a.name}

規則版本 ${a.ruleVersion}｜建議拍攝：${a.viewHint}${a.needs?.minFps ? `｜每秒至少分析 ${a.needs.minFps} 張` : ''}

**教學要點**：${s.teaching.join('；')}。

**系統量什麼**：${s.measures.join('；')}。

**怎麼確認是這個動作**（和做得好不好分開）：${a.repRule?.type === 'cycle' ? `計次量 \`${a.repRule.metric}\` ${a.repRule.direction === 'up' ? `高於 ${a.repRule.enterAbove}` : `低於 ${a.repRule.enterBelow}`} 再回來；` : ''}${id.length ? `明確不符合就不算嘗試：${id.join('、')}。` : ''}${a.identify ? `特徵至少成立 ${a.identify.need} 項：${a.identify.evidence.map((e) => `${e.label}（\`${e.feature}\` ${r(e.range)}）`).join('、')}；不夠就不算次數：都看得到、只差一項時說出少了什麼（待改善），看不到或差很多才是無法判定。` : ''}

| 檢查 | 類別 | 資訊類型 | 門檻（寬鬆度「一般」） | 來源 | 說明 |
| --- | --- | --- | --- | --- | --- |
${a.checks.map((c) => `| ${c.label} | ${SEV[c.severity]} | ${INFO[c.infoType] ?? '教學觀察提示'} | \`${c.feature ?? c.metric}\` ${r(c.range)} | ${BASIS[T.get(c.id)?.basis] ?? '—'} | ${T.get(c.id)?.note ?? ''} |`).join('\n')}

**系統不會判定**
${(a.cannot ?? []).map((x) => `- ${x}`).join('\n')}

**限制**
${s.limits.map((x) => `- ${x}`).join('\n')}

**初學者**：${s.novice}

**真人影片驗證**：${LEVEL[s.validation.level]}。${s.validation.note}
${s.sources.length ? `\n**參考資料**\n${s.sources.map((x) => `- [${x.title}](${x.url})`).join('\n')}\n` : '\n**參考資料**：沒有找到可以直接引用的門檻，全部是教學慣例。\n'}`;
}
if (rest.length) {
  o += `\n## 還沒整理依據的動作\n\n門檻是教學慣例的初值，請以老師觀察為準。\n`;
  for (const a of rest) {
    o += `\n### ${a.name}（${a.category}）\n\n${a.checks.map((c) => `- ${c.label}：${SEV[c.severity]}，${INFO[c.infoType] ?? '教學觀察提示'}，\`${c.feature ?? c.metric}\` ${r(c.range)}`).join('\n')}\n\n**系統不會判定**：${(a.cannot ?? []).join('；')}\n`;
  }
}
fs.writeFileSync(path.join(root, 'docs/RULES.md'), o);
console.log(`docs/RULES.md：${done.length} 個動作有依據，${rest.length} 個還沒整理`);
