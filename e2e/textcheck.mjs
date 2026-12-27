// 負責：找出畫面上被擋到、被切到的字，和大得不像話的圖示（在瀏覽器裡跑；測試和一次性的檢查腳本共用）。
// 不負責：按鈕按不按得到（helpers.ts 的 tapProblems）、整頁左右捲（noOverflow）。
/** 回傳 ['跑出框外 「回即時」 #an-close', …]；空陣列 = 沒有。root = 只看這裡面（開著視窗時給視窗） */
export function findTextProblems(root = 'body') {
  const out = new Map(), R = document.querySelector(root);
  if (!R) return [`找不到 ${root}`];
  const say = (kind, el, s) => { const k = `${kind} 「${s.trim().slice(0, 24)}」 ${el.id ? '#' + el.id : (el.closest('[id]') ? '#' + el.closest('[id]').id + ' ' : '') + el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '')}`; out.set(k, true); };
  const css = new Map(), st = (e) => { let c = css.get(e); if (!c) css.set(e, c = getComputedStyle(e)); return c; };
  // 看不見的、只給螢幕報讀用的不算
  const shown = (e) => { if (e.checkVisibility && !e.checkVisibility({ contentVisibilityAuto: true })) return false; /* 收起來的 <details> */ for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const c = st(x); if (c.display === 'none' || c.visibility === 'hidden' || Number(c.opacity) < 0.1) return false; if ((c.clipPath !== 'none' && x.offsetWidth <= 2) || (x.offsetWidth <= 1 && x.offsetHeight <= 1 && c.overflow === 'hidden')) return false; } return true; };
  const alpha = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return c === 'transparent' ? 0 : 1; const p = m[1].split(/[ ,/]+/); return p.length > 3 ? parseFloat(p[3]) : 1; };
  const paints = (e) => { const c = st(e); return Number(c.opacity) > 0.1 && (alpha(c.backgroundColor) > 0.15 || c.backgroundImage !== 'none' || /^(IMG|VIDEO|CANVAS)$/.test(e.tagName) || [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())); };
  const lines = [];
  // 固定在畫面上的（下方導覽列、浮在上面的卡片）：頁面怎麼捲都在同一個位置，彼此還是要比有沒有疊到
  const HELD = {}, held = (e, to) => { for (let x = e; x && x !== to; x = x.parentElement) if (st(x).position === 'fixed') return true; return false; };
  const stuck = (e, to) => { for (let x = e; x && x !== to; x = x.parentElement) if (/sticky|fixed/.test(st(x).position)) return true; return false; };
  // 網站的 CSP 擋掉 <style>，用 adoptedStyleSheets 才有效；沒有的話，點不到的浮層會被當成不存在
  const free = new CSSStyleSheet(); free.replaceSync('*{pointer-events:auto!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, free]; css.clear();
  try {
    const w = document.createTreeWalker(R, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement;
      if (!n.data.trim() || !el || /^(SCRIPT|STYLE|OPTION|OPTGROUP|TITLE)$/.test(el.tagName) || el.closest('svg, select, [aria-hidden=true].bg') || !shown(el)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const rects = () => [...rg.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
      let rs = rects(); if (!rs.length) continue;
      // 可以捲的地方（整頁、清單）：捲出去的先捲回來再看
      const scroller = (() => { for (let x = el.parentElement; x; x = x.parentElement) { const c = st(x); if (/(auto|scroll)/.test(c.overflowY + c.overflowX) && (x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1)) return x; } const d = document.scrollingElement; return d.scrollHeight > innerHeight + 1 ? d : null; })();
      // scrollIntoView 連 overflow: hidden 的外框也會捲：每一層都記下來，看完全部捲回去
      const keep = []; if (scroller) { for (let x = el; x; x = x.parentElement) keep.push([x, x.scrollTop, x.scrollLeft]); keep.push([document.scrollingElement, document.scrollingElement.scrollTop, 0]); }
      if (scroller) { el.scrollIntoView({ block: 'center', inline: 'center' }); rs = rects(); }
      // 左邊有一欄黏住不動的表（每位學生的座號）：捲到中間時，旁邊那一欄的字會剛好躲到它後面。跟人用手指一樣，往回捲到它旁邊再看；還是放不下才算有問題
      const side = scroller && scroller.scrollLeft > 0 && [...(el.closest('tr')?.children ?? [])].find((c) => !c.contains(el) && st(c).position === 'sticky');
      const over = side ? side.getBoundingClientRect().right - Math.min(...rs.map((r) => r.left)) : 0;
      if (over > 0) {
        scroller.scrollLeft -= over + 2; rs = rects();
        if (Math.max(...rs.map((r) => r.right)) > scroller.getBoundingClientRect().right + 1.5) say('黏住的那一欄旁邊放不下', el, n.data);
      }
      for (const r of rs) {
        const s = n.data;
        // 1 跑出自己的框（按鈕、標籤、有底色或框線的小塊）
        for (let x = el; x && x !== R.parentElement; x = x.parentElement) {
          const c = st(x); if (c.display === 'inline' || c.display === 'contents') continue;
          const box = x.matches('button, a, label, summary, [role=button], [role=radio]') || alpha(c.backgroundColor) > 0.15 || parseFloat(c.borderLeftWidth) > 0, b = x.getBoundingClientRect();
          const cut = c.overflowX !== 'visible' || c.overflowY !== 'visible', scrolls = /(auto|scroll)/.test(c.overflowX + c.overflowY);
          if (scrolls) break;
          if ((box || cut) && (r.left < b.left - 1.5 || r.right > b.right + 1.5)) { say(c.textOverflow === 'ellipsis' ? '被縮成…' : cut ? '左右被切掉' : '跑出框外', el, s); break; }
          // 文字框比看到的字高（上下各有約兩成的空白）：大字的行高又設得小，框會超出一點，字沒有
          const pad = 4 + 0.2 * parseFloat(st(el).fontSize);
          if ((box || cut) && (r.top < b.top - pad || r.bottom > b.bottom + pad)) { say(cut ? '上下被切掉' : '跑出框外（上下）', el, s); break; }
          if (st(x).position === 'fixed') break;
        }
        // 2 超出螢幕
        if (r.left < -1.5 || r.right > innerWidth + 1.5 || (!scroller && (r.top < -4 || r.bottom > innerHeight + 4))) { say('超出螢幕', el, s); continue; }
        // 3 被別的東西蓋住
        for (const f of [0.08, 0.5, 0.92]) {
          const x = r.left + r.width * f, y = r.top + r.height / 2;
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
          const stack = document.elementsFromPoint(x, y);
          if (!stack.some((q) => q === el || el.contains(q))) continue; // 斜的、圓角外：這一點不在字上
          if (stack[0].closest('.result') && !el.closest('.result')) continue; // 結果頁本來就蓋住整個影像區
          for (const top of stack) { if (top === el || top.contains(el) || el.contains(top)) break; if (paints(top)) { say(`被蓋住（上面是 ${top.id || top.className || top.tagName}）`, el, s); break; } }
        }
        if (!scroller) lines.push([el, s, r, null]);
      }
      for (const [x, t, l] of keep) { if (x.scrollTop !== t) x.scrollTop = t; if (x.scrollLeft !== l) x.scrollLeft = l; }
      // 可以捲的地方：全部捲回原位再量，大家的位置才是同一個基準；黏在邊上不跟著捲的（標題列）不算。
      // 上面「捲到中間」會連藏起來的外框一起左右捲：用那時候的位置，並排的三個字會量到同一個地方
      const at = !scroller ? null : !stuck(el, scroller) ? scroller : held(el, scroller) ? HELD : null;
      if (at) for (const r of rects()) lines.push([el, n.data, r, at]);
    }
    // 4 選單：放不下的選項（每一個都可能被選到，不只看現在選的）
    const g = document.createElement('canvas').getContext('2d');
    for (const e of R.querySelectorAll('select')) {
      if (!shown(e) || !e.clientWidth || !e.options.length) continue;
      const c = st(e); g.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
      const room = e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
      // 參考選單：旁邊那顆「暫停標準示範」換成別的片段就收起來，選單會變寬。它還在的時候只看選到的
      const loop = e.id === 'ref-pick' && document.getElementById('ref-loop'), opts = loop && shown(loop) ? [...e.selectedOptions] : [...e.options];
      const [s, need] = opts.map((o) => o.textContent.trim()).map((t) => [t, g.measureText(t).width]).sort((a, b) => b[1] - a[1])[0];
      if (need > room + 1) say(`選單放不下（${Math.round(room)}／${Math.round(need)}）`, e, s);
    }
    // 5 單行縮成 …
    for (const e of R.querySelectorAll('*')) if (st(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1 && shown(e) && e.textContent.trim() && !e.matches('select')) say('被縮成…', e, e.textContent);
    // 6 字疊在字上。大字的框比看到的字高很多（94 點的數字，上面空 23、下面空 19 點）：超過 40 點的字先扣掉一部分空白
    const ink = (e, r) => { const f = parseFloat(st(e).fontSize), d = f > 40 ? f * 0.16 : 0; return [r.top + d, r.bottom - d]; };
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const [a, sa, p, wa] = lines[i], [b, sb, q, wb] = lines[j];
      if (wa !== wb || a === b || a.contains(b) || b.contains(a)) continue;
      if (Math.min(p.right, q.right) - Math.max(p.left, q.left) <= 3) continue;
      const [pt, pb] = ink(a, p), [qt, qb] = ink(b, q);
      if (Math.min(pb, qb) - Math.max(pt, qt) > 5) say(`疊到「${sb.trim().slice(0, 12)}」`, a, sa);
    }
    // 7 圖示忘了指定大小：會變成 300 點寬，把旁邊的字擠開
    for (const e of R.querySelectorAll('[data-icon]')) { const b = e.getBoundingClientRect(); if ((b.width > 96 || b.height > 96) && shown(e)) say(`圖示太大（${Math.round(b.width)}×${Math.round(b.height)}）`, e, e.parentElement.textContent); }
    // 8 要左右捲才看得到的字：旁邊沒寫「左右滑」就等於被切掉（分類標籤那一排例外：右邊露出半個，看得出來還有）
    for (const e of R.querySelectorAll('*')) {
      if (e.scrollWidth <= e.clientWidth + 2 || !/(auto|scroll)/.test(st(e).overflowX) || e.matches('.tabs, textarea, input') || !shown(e)) continue;
      const tip = e.closest('.wide-table')?.querySelector('.swipe');
      if (!tip || !shown(tip)) say(`要左右捲才看得到（${e.clientWidth}／${e.scrollWidth}）`, e, e.textContent);
    }
    // 9 字太小：圖裡的字（SVG）跟著圖縮小，換算成在螢幕上是幾點。畫在畫布上的字這裡看不到（text.spec.ts 另外查）
    for (const e of R.querySelectorAll('*')) {
      if (/^(script|style|option|optgroup|title|desc)$/i.test(e.tagName) || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || !shown(e)) continue;
      const px = parseFloat(st(e).fontSize) * (e.ownerSVGElement ? Math.abs(e.getScreenCTM().d) : 1);
      if (px > 0 && px < 10) say(`字太小（${px.toFixed(1)} 點）`, e, e.textContent); // 0 是故意收起來、只給螢幕報讀的（計數旁邊的「已達成」，畫面上用圖示）
    }
  } finally { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== free); }
  return [...out.keys()];
}
