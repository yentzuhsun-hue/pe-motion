// 負責：「怎麼做」——給完全沒做過的同學：動作步驟（再細一點、為什麼）、常犯的錯、身體怎麼擺（關鍵姿勢圖）、做的時候注意什麼（系統判斷的項目）、手機怎麼放；
// 有老師示範時可以直接看，沒有時說明怎麼錄。
// 最上面是標準示範動畫（demoPlayer.ts）：電腦照要點畫的，不用先錄。
// 不負責：錄示範、播放片段（ui/app.ts、ui/analysis.ts）。這裡沒有任何拍攝的影片：影片有版權，也不能存學生影像。
//
// 步驟是一般體育課的教學要點，照每個動作規則裡的檢查項目寫，不改任何判定；不是專家認證的標準動作，以老師示範為準。
// 細部講解、原因、出處的內容在 ui/howToDetail.ts，這裡只排版。

import { html, resetHtml, safeHttps, type SafeHtml } from './html';
import { ICON } from './icons';
import { buildFigure, figureSvg, isWide, sharedTop } from './figure';
import { HOW_TO_POSES } from './howToPoses';
import { detailPrinciples, detailRefs, HOW_TO_DETAIL, PRINCIPLES, REF_KIND_LABEL, REFS, whyBasis, type RefId, type StepDetail } from './howToDetail';
import { demoHtml, hasDemo, playDemo } from './demoPlayer';
import { setupDiagram } from './setupGuide';
import { checkMetric, SEVERITY_LABEL, type ActionDef, type CheckDef, type Severity } from '../rules/schema';
import { MEASURE_TEXT, measureKind, type MeasureKind } from './units';

/** 內建 29 個動作的步驟（3–5 步，一步一句）。匯入的自訂動作沒有，改用動作的一句說明 */
export const HOW_TO_STEPS: Record<string, string[]> = {
  squat: [
    '雙腳與肩同寬站好，腳尖稍微朝外。',
    '屁股往後坐、膝蓋彎，像要坐椅子一樣往下蹲。',
    '蹲到膝蓋彎約 90 度：膝蓋朝腳尖方向，胸口抬起來。',
    '腳掌踩穩，推地站直，回到開始的姿勢。',
  ],
  pushup: [
    '雙手放在肩膀正下方、比肩稍寬，雙腳往後伸直，用腳尖撐地。',
    '收緊腹部，從頭到腳成一直線。',
    '手肘彎曲，胸口往地板降，手肘彎到約 90 度。',
    '推地把身體撐回去，過程中身體一直保持一直線。',
  ],
  plank: [
    '手肘放在肩膀正下方，前臂貼地。',
    '雙腳往後伸直，用腳尖撐地。',
    '收緊腹部和臀部，從頭到腳成一直線，臀部不要往下掉，也不要翹高。',
    '眼睛看前面的地板，自然呼吸，維持到設定的秒數。',
  ],
  lunge: [
    '站直，雙手可以叉腰，眼睛看前方。',
    '一隻腳往前跨一大步。',
    '身體直直往下降：後腳膝蓋往地板靠近，前腳膝蓋約成直角，上身保持直立。',
    '前腳推地，兩腳收回來站直才算一下，換腳再做。',
  ],
  vertical_jump: [
    '雙腳與肩同寬，站直不動一下。這是量高度的起點。',
    '膝蓋彎、屁股往後蹲下去，雙臂同時往後擺。',
    '不要停，馬上用力蹬地，雙臂往上甩，往正上方跳。',
    '落在原來的地方，膝蓋彎曲，順勢緩衝。',
    '站直，等系統報幾公分，再跳下一次。',
  ],
  basketball_defense: [
    '雙腳張開，比肩膀寬。',
    '膝蓋彎曲、重心放低，膝蓋朝腳尖方向。',
    '上身抬起來，眼睛看對手。',
    '雙手張開、舉到腰部以上，維持這個姿勢。',
  ],
  basketball_shot: [
    '雙腳與肩同寬，投籃手在球的下方，另一手扶在球的側邊。',
    '先屈膝，把球舉到額頭前上方，手肘抬到眼睛高度。',
    '腳往上蹬，手臂往上伸直出手，手腕往下壓。',
    '身體保持直立，不要後仰，也不要往前撲。',
  ],
  bb_dribble: [
    '雙腳張開，膝蓋微彎、重心放低。',
    '用手指把球往下推，球彈起來不要超過腰。',
    '頭抬起來看前方，不要一直盯著球。',
    '另一隻手抬到腰的高度，保護球。',
  ],
  bb_layup: [
    '往籃框跑，雙手合攏把球收好。',
    '收球後只走兩步，第二步用出手手另一邊的腳起跳（右手上籃：左腳起跳）。',
    '起跳時帶著往前的速度，前臂往外轉，掌心朝上托著球往上舉。',
    '手臂往上伸直，掌心朝上，在最高點用手指把球輕輕送出去；落地時膝蓋彎曲。',
  ],
  bd_clear: [
    '側身站，持拍手在後，另一手在前。',
    '引拍：手肘抬到肩膀以上，另一手舉起來指向來球。',
    '轉身往上揮拍，手臂伸直，在最高點擊球。',
    '揮完收拍回到身前，準備下一球。',
  ],
  bd_overhead: [
    '側身準備，持拍手在後，另一手抬起來指向來球。',
    '肩膀先轉過來，手臂往上伸直，在頭的前上方揮拍。',
    '殺球：手臂揮快；切球：準備動作和殺球一樣，最後才放慢。',
    '擊完收拍回到身前，準備下一球。',
  ],
  bd_ready: [
    '站在場中央，雙腳與肩同寬或稍寬。',
    '膝蓋微彎，腳跟稍微離地，上身微微前傾。',
    '球拍舉在胸前，隨時準備往任何方向移動。',
  ],
  bs_pitch: [
    '側身站，不投球的那一側朝向目標。',
    '前腳膝蓋往胸前抬，抬到腰的高度，腳自然垂在膝蓋下面。',
    '前腳往目標跨一大步，同時把球往後拉開，手肘抬到和肩膀一樣高。',
    '轉身把球投出去，手順勢往下揮到另一邊的腰旁。',
  ],
  relay_downsweep: [
    '接棒的人等隊友跑到標記點就起跑，一直往前加速。',
    '接棒手往後伸直、抬到肩膀高度，掌心朝上，手固定不要晃。',
    '不要回頭看，相信傳棒的人。',
    '傳棒的人手臂往前伸直，把棒子由上往下壓進接棒的手。',
    '接到棒後不要減速，繼續加速往前跑。',
  ],
  relay_upsweep: [
    '接棒的人等隊友跑到標記點就起跑，一直往前加速。',
    '接棒手往後伸直、放在髖部高度，虎口張開朝下，手固定不要晃。',
    '不要回頭看，相信傳棒的人。',
    '傳棒的人手臂往前伸直，把棒子由下往上送進虎口。',
    '接到棒後不要減速，繼續加速往前跑。',
  ],
  track_crouch_start: [
    '各就位：雙手放在起跑線後、與肩同寬；兩腳踩在手的後面，後腳膝蓋跪地。',
    '預備：臀部抬高、略高於肩膀，前腳膝蓋約 90 度，肩膀略超過雙手，穩住不動。',
    '聽到嗶聲再出發，兩手同時推離地面。',
    '出發後身體保持前傾，第一步小步快頻，眼睛看前下方。',
  ],
  tt_forehand: [
    '雙腳比肩稍寬，膝蓋微彎、重心放低。',
    '引拍：轉腰帶動手臂往後，手肘微彎。',
    '往前上方揮拍，用轉腰帶動手臂，手臂不要打太直或夾太緊。',
    '收拍到額頭前，再回到準備姿勢。',
  ],
  tt_ready: [
    '面對球桌，雙腳比肩稍寬。',
    '膝蓋微彎，重心放在前腳掌，上身微微前傾。',
    '持拍手肘彎曲，球拍放在身體前方、腰部以上。',
  ],
  kinetic_chain: [
    '側身站，胸口對著鏡頭。慣用手舉到耳朵旁邊，另一隻手指向旁邊的目標。',
    '先轉髖：後腳跟離地，肚臍轉向目標，胸口還留在原地。',
    '數一拍，胸口才轉過去。手肘還是彎的。',
    '最後手肘伸直，手往目標送出去。停一下，再回到準備。',
  ],
  twist_hips: [
    '雙腳與肩同寬，雙手交叉放胸前，面向前方。',
    '胸口保持朝前不動，只把骨盆轉向一邊。',
    '回到中間，再轉向另一邊，左右輪流。',
    '先慢慢做，感覺上半身不動、只有骨盆在轉。',
  ],
  twist_shoulders: [
    '雙腳與肩同寬，雙手交叉放胸前，面向前方。',
    '肚臍和膝蓋保持朝前不動，只把胸口轉向一邊。',
    '回到中間，再轉向另一邊，左右輪流。',
    '先慢慢做，感覺骨盆不動、只有上半身在轉。',
  ],
  vb_approach_front: [
    '先站在起跳點讓系統校正，再往後退到助跑的起點。',
    '往鏡頭方向助跑，踏滿三步（右手攻擊：左腳、右腳跨大步、左腳快速併上）。',
    '最後一步短而快，後腳快速併上，雙腳與肩同寬。',
    '雙臂往後擺再往上帶，兩腳一起踩地起跳；落地時膝蓋彎曲。',
  ],
  vb_approach_side: [
    '側面對著鏡頭，從助跑的起點開始。',
    '助跑踏滿三步（右手攻擊：左腳、右腳跨大步、左腳快速併上）。',
    '倒數第二步跨大，把速度帶起來；最後一步短而快。',
    '後腳併上來，身體側開，雙臂往上帶，雙腳一起起跳；落地時膝蓋彎曲。',
  ],
  vb_serve_over: [
    '前後腳站開，擊球手另一邊的腳在前。',
    '擊球手先舉到耳朵旁邊；另一隻手伸直，把球往上送到擊球手的前上方。',
    '擊球手的手肘抬到肩膀以上，像拉弓一樣，前腳往前踏一步。',
    '手臂伸直，在頭的前上方擊球，不要等球到頭的後面。',
  ],
  vb_serve_under: [
    '前後腳站開，擊球手另一邊的腳在前。',
    '另一隻手把球拿在腰前。',
    '擊球的手臂打直，像鐘擺一樣先往後擺。',
    '往前擺，在腰的高度擊球，擊球後手臂順勢往前上方送。',
  ],
  vb_set_height: [
    '正面站好，雙手舉在額頭前上方，手指張開成碗的形狀。',
    '球落到額頭前上方時，手肘彎曲接住。',
    '膝蓋和手肘一起往上伸，用手指把球往上推。',
    '球越高越好，球的最高點也要在畫面裡。',
  ],
  vb_spike_jump: [
    '先站好看球。球從舉球員手上出來，才開始助跑。',
    '助跑由慢到快：第一步小、第二步大，最後一步馬上併上來，身體側開。',
    '雙臂先往後再往上擺，側身起跳。',
    '在空中轉正，到最高時手臂伸直揮臂；腹部收緊，不要過度後仰。',
    '面向球網落地，膝蓋彎曲，順勢緩衝。',
  ],
  volleyball_bump: [
    '雙腳與肩同寬，膝蓋彎曲、重心放低。',
    '雙手併攏、手臂打直，做出一個平台。',
    '用前臂碰球，靠腳往上送，手不要揮過肩膀。',
  ],
  volleyball_set: [
    '雙手舉在額頭前上方，兩手同高，手指張開成碗的形狀。',
    '球來的時候，手肘彎曲、膝蓋彎曲接住。',
    '膝蓋往上伸，手臂向前上方伸直，把球推出去。',
  ],
};

const RANK: Record<Severity, number> = { safety: 0, form: 1, polish: 2 };

export function howToSteps(a: ActionDef): string[] {
  return HOW_TO_STEPS[a.id] ?? [a.summary];
}

export interface HowToPoint {
  severity: Severity;
  text: string;
  /** live = 做的時候每一刻都在看（逐幀）；rep = 一下（一次）做完才判斷 */
  when: 'live' | 'rep';
  /** 量的是什麼（儀表上的名稱，例：膝角）；沒有就不寫 */
  measure?: string;
  kind?: MeasureKind;
  /** 系統實際用的門檻（含寬鬆度），teacher = 老師改過 */
  target?: { text: string; teacher: boolean };
}

/** 做的時候注意：每一項檢查的提示（優先的在前），同一句只列一次；老師關掉的項目不列 */
export function howToPoints(a: ActionDef, disabled: readonly string[] = [], targetOf?: (c: CheckDef) => HowToPoint['target'] | null): HowToPoint[] {
  const seen = new Set<string>();
  return a.checks
    .filter((c) => !disabled.includes(c.id))
    .map((c, i) => ({ c, i }))
    .sort((x, y) => RANK[x.c.severity] - RANK[y.c.severity] || x.i - y.i)
    .flatMap(({ c }) => {
      if (seen.has(c.cue)) return [];
      seen.add(c.cue);
      const m = checkMetric(a, c);
      const p: HowToPoint = { severity: c.severity, text: c.cue, when: c.feature ? 'rep' : 'live' };
      const label = m ? a.display.find(([d]) => d === m)?.[1] : undefined;
      if (label) p.measure = label;
      const kind = measureKind(a, m);
      if (kind) p.kind = kind;
      const t = targetOf?.(c);
      if (t) p.target = t;
      return [p];
    });
}

const WHEN_TEXT = { live: '做的時候隨時看', rep: '一下做完才判斷' } as const;

/** 圖的按鈕要念什麼：名稱＋圖上寫的度數（看得到的字，報讀軟體也要念得到） */
const zoomName = (name: string, svg: SafeHtml): string => {
  const deg = [...String(svg).matchAll(/pf-arc-t"[^>]*>([^<]+)</g)].map((m) => m[1]);
  return deg.length ? `${name}，圖上標 ${deg.join(' ')}` : name;
};

/**
 * 身體怎麼擺：每個關鍵時間點一張火柴人圖，旁邊寫每個部位怎麼放。同一個動作的圖用同一個比例。
 * 圖的姿勢用系統自己的量法量過，符合這個動作的檢查範圍（howToPoses.test.ts）。匯入的自訂動作沒有圖。
 */
export function keyPoses(a: ActionDef): SafeHtml | '' {
  const keys = HOW_TO_POSES[a.id];
  if (!keys) return '';
  const sets = keys.map((k) => ({ figs: (Array.isArray(k.pose) ? k.pose : [k.pose]).map(buildFigure), marks: k.marks }));
  const top = sharedTop(sets);
  let n = 0;
  return html`<section><h3>身體怎麼擺</h3>
    <ul class="pose-list">${keys.map((k, i) => { const svg = figureSvg(sets[i].figs, k.marks, top, k.name), name = zoomName(k.name, svg); return html`<li class="pose-card${isWide(sets[i].figs, k.marks, top) ? ' wide' : ''}${k.wrong ? ' wrong' : ''}">
      <figure><button type="button" class="pose-zoom" aria-expanded="false" data-name="${name}" aria-label="放大這張圖：${name}">${svg}</button><figcaption>${k.wrong ? k.name : `${++n}. ${k.name}`}</figcaption></figure>
      <ul class="pose-body">${k.body.map(([part, how]) => html`<li><b>${part}</b>${how}</li>`)}</ul></li>`; })}</ul>
    <p class="note">點一下圖可以放大。黃色是這張圖要注意的部位（寫著「不要」的圖是紅色），手上淡黃色的那一面是掌心；度數就是圖上畫的角度，當作<b>示意</b>；系統判斷用下面「系統會看這幾項」的目標。</p></section>`;
}

/** 出處的編號，例：[3]；同一個動作裡一份資料只有一個編號 */
const refNums = (order: readonly RefId[], ids: readonly RefId[] | undefined): SafeHtml | '' =>
  (ids?.length ? html`<span class="ref-n">${ids.map((r) => order.indexOf(r) + 1).sort((x, y) => x - y).map((n) => `[${n}]`).join('')}</span>` : '');

/** 一步：粗體是這一步做什麼，下面是再細一點的做法，最後是為什麼（標出根據是研究、教材還是力學原理） */
function stepHtml(text: string, d: StepDetail | undefined, order: readonly RefId[]): SafeHtml {
  if (!d) return html`<li><b class="st-main">${text}</b></li>`;
  const y = d.why, p = y?.p ? PRINCIPLES[y.p] : null, basis = y ? whyBasis(y) : null;
  const from = y?.refs ?? (p?.ref ? [p.ref] : undefined);
  return html`<li><b class="st-main">${text}</b><p class="st-more">${d.more} ${refNums(order, d.refs)}</p>${y ? html`
    <div class="st-why"><p class="why-head"><b>為什麼</b>${p ? html`<span class="why-p">${p.name}</span>` : ''}${basis ? html`<span class="why-from">根據：${basis} ${refNums(order, from)}</span>` : ''}</p><p>${y.text}</p></div>` : ''}</li>`;
}

/** 步驟＋細部講解。一打開只列步驟，細部講解和原因按「看詳細」才出現（2026-12-23 擁有者要求；每次打開都從只列步驟開始）。匯入的自訂動作沒有細部講解，也就沒有這個按鈕 */
export function stepsHtml(a: ActionDef): SafeHtml {
  const d = HOW_TO_DETAIL[a.id], order = d ? detailRefs(d) : [];
  return html`<section><div class="steps-head"><h3>步驟</h3>${d ? html`<button type="button" class="btn" id="howto-why" aria-expanded="false" aria-controls="howto-steps">看詳細</button>` : ''}</div>
      ${d?.rightHanded ? html`<p class="note">用右手做的寫法；慣用左手的同學，左右相反。</p>` : ''}
      <ol id="howto-steps" class="howto-steps${d ? ' brief' : ''}">${howToSteps(a).map((s, i) => stepHtml(s, d?.steps[i], order))}</ol></section>`;
}

/** 常犯的錯 → 怎麼改（接在姿勢圖後面，「不要這樣」的圖旁邊） */
export function mistakesHtml(a: ActionDef): SafeHtml | '' {
  const d = HOW_TO_DETAIL[a.id];
  return d ? html`<section><h3>常犯的錯，怎麼改</h3><ul class="howto-mistakes">${d.mistakes.map(([see, fix]) => html`<li><b>${see}</b><span>${fix}</span></li>`)}</ul></section>` : '';
}

/** 力學名詞、參考資料：平常收起來。links = false（課堂鎖定）只列名稱，不能點出去 */
export function sourcesHtml(a: ActionDef, links: boolean): SafeHtml | '' {
  const d = HOW_TO_DETAIL[a.id];
  if (!d) return '';
  const ps = detailPrinciples(d), refs = detailRefs(d);
  return html`<section class="howto-src">
    ${ps.length ? html`<details><summary>力學名詞是什麼意思（${ps.length} 個）</summary><dl>${ps.map((p) => html`<dt>${PRINCIPLES[p].name}</dt><dd>${PRINCIPLES[p].text}</dd>`)}</dl></details>` : ''}
    <details class="howto-refs"><summary>這些講解從哪裡來（${refs.length} 份資料）</summary>
      <p class="note">內容是讀過這些資料之後，用自己的話寫的；點進去大多是英文。研究大多找成人或選手來做，人數也不多，<b>高中生不一定一樣</b>。根據寫「教學要點」的，是體育課常見的說法，沒有特定出處。</p>
      <ol>${refs.map((id) => { const r = REFS[id], u = links ? safeHttps(r.url) : ''; return html`<li><span class="tag ref-${r.kind}">${REF_KIND_LABEL[r.kind]}</span> ${u ? html`<a href="${u}" target="_blank" rel="noreferrer noopener">${r.title}</a>` : html`<b>${r.title}</b>`}<small>${r.note}</small></li>`; })}</ol></details></section>`;
}

export interface HowToOptions {
  /** 這個動作已經錄好的老師示範（只在這次開著相機時的記憶體裡） */
  demos: { id: number; label: string }[];
  /** 現在可以錄老師示範（相機開著、沒有鎖定） */
  canRecord: boolean;
  disabled?: readonly string[];
  /** 參考資料可不可以點出去（課堂鎖定時不行） */
  links?: boolean;
  /** 慣用左手、而且這個動作分左右手：標準示範左右翻轉 */
  mirrored?: boolean;
  /** 這一項系統實際用的門檻（含寬鬆度、老師的設定） */
  targetOf?: (c: CheckDef) => HowToPoint['target'] | null;
  onWatch(id: number): void;
  onRecord(): void;
}

/** 停掉正在播的標準示範（關視窗、換動作） */
let stopDemo: () => void = () => {};

export function openHowTo(dlg: HTMLDialogElement, a: ActionDef, o: HowToOptions): void {
  const std = hasDemo(a.id), mirrored = o.mirrored ?? false;
  let demo: SafeHtml | '';
  if (o.demos.length) {
    demo = html`<div class="howto-demo">${o.demos.map((d) => html`<button class="btn big primary" data-watch="${d.id}"><span data-icon>${ICON.play}</span>看${d.label}</button>`)}</div>`;
  } else if (o.canRecord) {
    demo = html`<div class="howto-demo"><p>${std ? '想看真人做：請老師（或會做的同學）做一次，大家就能慢動作重看。' : '還沒有老師示範。請老師（或會做的同學）先做一次，大家就能慢動作重看。'}</p><button class="btn big" id="howto-record"><span data-icon>${ICON.user}</span>錄一次示範</button></div>`;
  } else {
    demo = std ? '' : html`<div class="howto-demo"><p>開相機之後，老師可以先錄一次示範，大家就能慢動作重看。</p></div>`;
  }
  const points = howToPoints(a, o.disabled, o.targetOf);
  const kinds = [...new Set(points.flatMap((p) => (p.kind ? [p.kind] : [])))];
  resetHtml(dlg, html`
  <div class="dlg-head"><h2 id="howto-title">${a.name}：怎麼做</h2><button class="btn" id="howto-close">關閉</button></div>
  <div class="dlg-body howto">
    ${demoHtml(a.id, a.name, mirrored)}
    ${demo}
    ${stepsHtml(a)}
    ${keyPoses(a)}
    ${mistakesHtml(a)}
    ${points.length ? html`<section><h3>做的時候注意（系統會看這幾項）</h3><ul class="howto-points">${points.map((p) => html`<li class="${p.severity}"><span class="tag ${p.severity}">${SEVERITY_LABEL[p.severity]}</span><span class="pt-text">${p.text}</span>
        <span class="pt-meta"><b class="when ${p.when}">${WHEN_TEXT[p.when]}</b>${p.measure ? html`<span>量${p.measure}</span>` : ''}${p.target ? html`<span>目標 ${p.target.text}${p.target.teacher ? html`<em>老師設定</em>` : ''}</span>` : ''}</span></li>`)}</ul>
      ${kinds.length ? html`<ul class="measure-legend">${kinds.map((k) => html`<li>${MEASURE_TEXT[k]}</li>`)}</ul>` : ''}</section>` : ''}
    <section><h3>手機怎麼放</h3><p>${a.viewHint}</p>${setupDiagram(a)}</section>
    ${sourcesHtml(a, o.links ?? true)}
    <p class="note">步驟和示意圖是一般體育課的教學要點，不是專家認證的標準動作；以老師的示範和說明為準。${std ? '標準示範是電腦照這些要點算出來的動畫，用系統自己的規則檢查過每一項都做到；不是拍真人的影片。' : ''}</p>
  </div>`);
  dlg.querySelector('#howto-close')!.addEventListener('click', () => dlg.close());
  const why = dlg.querySelector<HTMLButtonElement>('#howto-why');
  why?.addEventListener('click', () => {
    const brief = dlg.querySelector('.howto-steps')!.classList.toggle('brief');
    why.setAttribute('aria-expanded', String(!brief));
    why.textContent = brief ? '看詳細' : '收起';
  });
  // 點圖放大：那一張改成整排寬（手機上度數字太小時看得清楚），再點一次縮回
  dlg.querySelectorAll<HTMLButtonElement>('.pose-zoom').forEach((b) => b.addEventListener('click', () => {
    const on = b.closest('.pose-card')!.classList.toggle('zoomed');
    b.setAttribute('aria-expanded', String(on));
    b.setAttribute('aria-label', `${on ? '縮小' : '放大'}這張圖：${b.dataset.name}`);
    if (on) b.scrollIntoView({ block: 'nearest' });
  }));
  dlg.querySelectorAll<HTMLButtonElement>('[data-watch]').forEach((b) => b.addEventListener('click', () => { dlg.close(); o.onWatch(Number(b.dataset.watch)); }));
  dlg.querySelector('#howto-record')?.addEventListener('click', () => { dlg.close(); o.onRecord(); });
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0; // 視窗會記住上次捲到哪裡：換了動作再打開，也從最上面看起
  stopDemo();
  stopDemo = playDemo(dlg, a.id, mirrored);
  dlg.addEventListener('close', () => stopDemo(), { once: true });
}
