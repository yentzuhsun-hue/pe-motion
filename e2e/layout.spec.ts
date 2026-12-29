// 驗收：各種 CSS viewport 的版面。首頁、練習設定、對位、進行中、暫停、詳細數字、動作比較、各頁：按得到（≥44×44、在畫面內、沒被蓋住）、
// 即時分析不捲動、影像沒變形、手機直放影像區夠大，並存截圖。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { expect, fakeCamera, hasVideo, noOverflow, openFile, shotDir, tapProblems, test, toHome, toSetup, V, VIEWPORTS, waitState } from './helpers';
import { primaryButton, type FlowContext, type State } from '../src/ui/flow';
// @ts-expect-error 純 JS 模組，沒有型別宣告
import { findTextProblems } from './textcheck.mjs';

const CAM = 'cdc_half_squat.webm', FILE = 'kb_goblet_squat.webm';
test.skip(() => !hasVideo(CAM) || !hasVideo(FILE), '沒有測試影片');

// 報告要在「有資料」時檢查：真的跑過一組的紀錄（e2e/make-report.mjs），複製成 8 位同學、兩個班
const seeded = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>).map(([k, v]) => {
  const d = JSON.parse(v) as { at: number; students?: { label: string }[] };
  if (d.students) { d.at = Date.now(); d.students = Array.from({ length: 8 }, (_, i) => ({ ...structuredClone(d.students![0]), label: `${i < 4 ? 701 : 702}班 ${(i % 4) + 11}號` })); }
  return [k, JSON.stringify(d)] as const;
});

for (const [kind, w, h] of VIEWPORTS) {
  test(`${kind} ${w}×${h}`, async ({ page, baseURL, browserName }) => {
    const shot = (n: string) => page.screenshot({ path: `${shotDir(browserName)}/${w}x${h}-${n}.jpg`, type: 'jpeg', quality: 72 });
    const check = async (where: string) => { await noOverflow(page); expect(await tapProblems(page), where).toEqual([]); };
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript((kv) => { for (const [k, v] of kv) sessionStorage.setItem(k, v); }, seeded);
    await fakeCamera(page, V(CAM), baseURL!);
    await page.goto(baseURL!);
    expect(await page.evaluate(() => (window as unknown as { __gum?: number }).__gum ?? 0), '還沒按就開了相機').toBe(0);
    await check('首頁'); await shot('1-home');
    await toSetup(page);
    await check('練習設定'); await shot('1b-setup');

    await page.click('#btn-open');
    await waitState(page, 'align');
    await page.waitForTimeout(800);
    await check('對位'); await shot('2-align');
    // 即時分析時沒有下方導覽
    await expect(page.locator('#tabbar')).toBeHidden();

    await openFile(page, FILE);
    await page.click('#btn-primary');
    await waitState(page, 'running');
    await page.waitForTimeout(2500);
    await check('進行中'); await shot('3-running');
    // 影像等比：畫布的內容比例 = 影片比例，而且用 contain 縮放（骨架與影像在同一張畫布上）
    const g = await page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#canvas')!, v = document.querySelector<HTMLVideoElement>('#video')!, s = getComputedStyle(c), st = c.parentElement!.getBoundingClientRect(); return { cv: c.width / c.height, vv: v.videoWidth / v.videoHeight, fit: s.objectFit, share: st.height / innerHeight, w: st.width / innerWidth }; });
    expect(g.cv).toBeCloseTo(g.vv, 2);
    expect(g.fit).toBe('contain');
    expect(g.share * g.w, '影像區至少佔畫面三成').toBeGreaterThan(0.3);
    // 一般手機直放（高 ≥ 700）：影像區至少佔畫面高度 65%（改版要求 65–75%）
    if (kind === 'phone' && h > w && h >= 700) expect(g.share, '手機直放影像區高度').toBeGreaterThanOrEqual(0.65);

    await page.click('#btn-primary'); // 暫停
    await waitState(page, 'paused');
    await check('暫停'); await shot('4-paused');
    await page.click('#btn-detail'); // 一下切到詳細數字
    await page.waitForTimeout(400);
    await check('教師模式'); await shot('4b-teacher');
    if (await page.locator('#detail-close').isVisible()) await page.click('#detail-close');

    // 動作比較：練習設定最上面選（停相機 → 首頁 → 卡片 → 動作比較 → 用影片）
    await toSetup(page, '#go-compare');
    await openFile(page, FILE);
    await page.waitForTimeout(400);
    await check('比較模式'); await shot('5-compare');
    await toHome(page);

    for (const [btn, dlg, n] of [['#btn-settings', '#settings-dialog', '6-settings'], ['#btn-report', '#report-dialog', '7-report'], ['#btn-help', '#help-dialog', '8-help'], ['#btn-action', '#picker-dialog', '9-picker']]) {
      if (btn === '#btn-action') await toSetup(page);
      await page.click(btn);
      await page.waitForTimeout(250);
      const o = await page.evaluate((s) => { const d = document.querySelector<HTMLElement>(s)!, r = d.getBoundingClientRect(); return { over: d.scrollWidth - d.clientWidth, page: d.classList.contains('page'), l: r.left, r: innerWidth - r.right, b: innerHeight - r.bottom, t: r.top }; }, dlg);
      expect(o.over, `${dlg} 內容超出寬度`).toBeLessThanOrEqual(1);
      // 整頁的畫面跟著頁面上下捲：只看左右
      expect(o.page ? Math.min(o.l, o.r) : Math.min(o.l, o.r, o.t, o.b), `${dlg} 超出畫面`).toBeGreaterThanOrEqual(-0.5);
      await noOverflow(page);
      expect(await tapProblems(page, dlg), dlg).toEqual([]);
      await shot(n);
      if (dlg === '#report-dialog') {
        expect(await page.locator('table.students tbody tr').count()).toBe(8);
        // 寬表格要在自己的框裡左右捲，捲到底時最後一欄看得到，不會把畫面撐開
        const t = await page.evaluate(() => { const w = document.querySelector('table.students')!.parentElement!; w.scrollIntoView({ block: 'center' }); w.scrollLeft = 9999; const l = w.querySelector('th:last-child')!.getBoundingClientRect(), b = w.getBoundingClientRect(); return { end: l.right - b.right, inside: b.right - innerWidth }; });
        expect(t.end, '最後一欄').toBeLessThanOrEqual(1); expect(t.inside).toBeLessThanOrEqual(0);
        await shot('7b-report-table');
      }
      await page.keyboard.press('Escape');
    }
  });
}

// 2026-12-27：主要按鈕的字長短不一。電腦上「從頭再看」把「下一位」擠出畫面 19 點，「下一次起跑」更多；只有走到那個狀態的畫面才看得到。
// 這裡不用一個一個走到：把 flow.ts 會給的每一種字都放上去量（示範時的「開始示範」和「開啟相機」一樣長）
const LABELS = (() => {
  const seen = new Map<string, { state: State; action: string; label: string; sub?: string }>(), yn = [false, true];
  for (const state of ['align', 'running', 'paused', 'rest', 'done', 'error'] as State[]) for (const canStart of yn) for (const armed of yn) for (const needHand of yn) for (const startSignal of yn) for (const signalBusy of yn) for (const fileEnded of yn) for (const replayArmed of yn) {
    const c: FlowContext = { state, canStart, armed, needHand, startSignal, signalBusy, fileEnded, replayArmed, hasAttempts: true, setNo: 9 }, { action, label, sub } = primaryButton(c);
    seen.set(`${state} ${label}`, { state, action, label, ...(sub ? { sub } : {}) });
  }
  return [...seen.values()];
})();
test('主要按鈕的每一種字：三個按鈕都在畫面裡、沒有疊到，字沒有跑出按鈕', async ({ page, baseURL }) => {
  expect(LABELS.map((l) => l.label)).toEqual(expect.arrayContaining(['開始', '自動開始', '先選慣用手', '下一次起跑', '從頭再看', '再按一次', '開始第 10 組']));
  await page.goto(baseURL!);
  await toSetup(page, '#go-file');
  await openFile(page, FILE);
  const bad: string[] = [];
  for (const [width, height] of [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [600, 960], [700, 900], [768, 1024], [820, 1180], [960, 600], [1024, 768], [1180, 820], [1200, 800], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [667, 375], [740, 360], [844, 390], [932, 430]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    for (const x of await page.evaluate((labels) => {
      const out: string[] = [], prim = document.getElementById('btn-primary')!, body = document.body, keep = { nodes: [...prim.childNodes], cls: prim.className, state: body.dataset.state };
      for (const l of labels) {
        body.dataset.state = l.state;
        const text = document.createElement('span'), icon = document.createElement('span');
        text.className = 'pb-text'; text.append(l.label); icon.dataset.icon = '';
        if (l.sub) { const s = document.createElement('small'); s.textContent = l.sub; text.append(s); }
        prim.replaceChildren(...(['arm', 'disarm', 'none'].includes(l.action) ? [] : [icon]), text);
        prim.classList.toggle('long', l.action === 'signal');
        const all = ['btn-camera', 'btn-primary', 'btn-next'].map((id) => document.getElementById(id)!).filter((e) => e.checkVisibility()).map((e) => ({ id: e.id, r: e.getBoundingClientRect(), over: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 }));
        for (const { id, r, over } of all) {
          if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`「${l.label}」${id} 超出畫面 ${Math.round(Math.max(-r.left, r.right - innerWidth))} 點`);
          if (over) out.push(`「${l.label}」${id} 的字跑出按鈕`);
          for (const o of all) if (o.id > id && r.left < o.r.right - 1 && o.r.left < r.right - 1 && r.top < o.r.bottom - 1 && o.r.top < r.bottom - 1) out.push(`「${l.label}」${id} 和 ${o.id} 疊在一起`);
        }
      }
      prim.replaceChildren(...keep.nodes); prim.className = keep.cls; body.dataset.state = keep.state;
      return out;
    }, LABELS)) bad.push(`${width}×${height}：${x}`);
  }
  expect(bad).toEqual([]);
});

/* 2026-12-27：做到兩位數、評等是「大致做到」、下面有角度時才看得到的問題，用第 1 下的畫面檢查不出來。
   iPad 直放（768×1024、744×1133）字跑出卡片、蓋到「關閉影片」；筆電（1280×800）暫停時三個按鈕排成三排，影像從 635 高縮到 538；
   「遠距大字」在 iPad 上，評等方塊整個蓋住「暫停」「下一位」。
   字是直接放進去量的：能證明放得下、按得到，不能證明真的做到那個次數時數字是對的（規則測試看那個） */
const CARDS: Record<string, { reps: string; of: string; chips: string[]; grade: string[] | null; num: string[] | null }> = {
  角度: { reps: '10', of: '/10 下', chips: ['8', '2', '0'], grade: ['B', '大致做到'], num: ['上一下', '膝角', '約 105°'] },
  手腕: { reps: '20', of: '/20 下', chips: ['12', '6', '2'], grade: ['B', '大致做到'], num: ['上一下', '手腕', '沒有壓下去'] },
  跳高: { reps: '10', of: '/10 次', chips: ['10', '0', '0'], grade: ['A', '到位'], num: ['上一次', '約', '45 公分'] },
  秒數: { reps: '105', of: '/120 秒', chips: ['98', '5', '2'], grade: ['—', '無法判定'], num: null },
  不顯示評等: { reps: '10', of: '/10 下', chips: ['8', '2', '0'], grade: null, num: ['上一下', '膝角', '約 105°'] },
};
test('計數卡放滿字（一般、遠距大字）：都在卡片裡、沒有蓋到按鈕；寬螢幕暫停時按鈕排一排，影像不變小', async ({ page, baseURL }) => {
  test.setTimeout(150_000);
  await page.goto(baseURL!);
  await toSetup(page, '#go-live');
  await openFile(page, FILE);
  await page.click('#btn-primary');
  await waitState(page, 'running');
  await page.waitForFunction(() => Number(document.getElementById('reps')!.textContent) >= 1, null, { timeout: 90_000 });
  await page.click('#btn-primary');
  await waitState(page, 'paused');
  const bad: string[] = [];
  const usual = [[320, 568], [360, 640], [390, 844], [600, 960], [700, 900], [744, 1133], [768, 1024], [820, 1180], [960, 600], [1024, 768], [1180, 820], [1200, 800], [1280, 720], [1366, 768], [1440, 900], [667, 375], [844, 390]];
  const far = [[744, 1133], [820, 1180], [1024, 768], [1180, 820], [1200, 900], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]];
  for (const [mode, width, height] of [...usual.map((x) => ['', ...x]), ...far.map((x) => ['遠距大字 ', ...x])] as [string, number, number][]) {
    await page.evaluate((on) => document.body.classList.toggle('far', on), !!mode);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    for (const [name, card] of Object.entries(CARDS)) {
      const extra = await page.evaluate((x) => {
        const $ = (id: string) => document.getElementById(id)!, bar = document.querySelector('.bar')!;
        $('reps').textContent = x.reps; $('reps').parentElement!.classList.toggle('n3', x.reps.length > 2); $('reps-target').textContent = x.of;
        document.querySelectorAll('#count-chips .vchip').forEach((c, i) => { c.querySelector('b')!.textContent = x.chips[i]; });
        const g = $('rep-grade'), n = $('rep-num');
        g.className = `rep-grade ${x.grade ? `g-${x.grade[0] === '—' ? 'none' : x.grade[0]}` : 'hidden'}`;
        if (x.grade) { g.querySelector('.rg-letter')!.textContent = x.grade[0]; g.querySelector('.rg-text small')!.textContent = '上一下'; g.querySelector('.rg-text b')!.textContent = x.grade[1]; }
        n.className = `rep-num ${x.num ? '' : 'hidden'} ${x.num?.[2].includes('公分') ? 'jump' : ''}`;
        n.replaceChildren(...(x.num ?? []).flatMap((t, i) => { const s = document.createElement('span'); s.className = ['rn-head', 'rn-k', 'rn-v'][i]; s.textContent = t; return [' ', s]; }));
        // 暫停時才有的那排按鈕，讓下面這一區多高了多少（窄螢幕本來就另外排一排，不算）
        const paused = bar.getBoundingClientRect().height, acts = $('acts'), was = acts.className;
        acts.classList.add('hidden'); const running = bar.getBoundingClientRect().height; acts.className = was;
        return innerWidth >= 1200 && innerHeight > 500 ? Math.round(paused - running) : 0;
      }, card);
      if (extra > 0) bad.push(`${mode}${width}×${height} ${name}：暫停時影像矮了 ${extra} 點`);
      bad.push(...[...await tapProblems(page, '.bar'), ...await page.evaluate(`(${findTextProblems})(".bar")`) as string[]].map((x) => `${mode}${width}×${height} ${name}：${x}`));
    }
  }
  expect(bad).toEqual([]);
});
