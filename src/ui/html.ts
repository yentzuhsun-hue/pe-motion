// 負責：畫面上所有「用字串組 HTML」的唯一出口。
//   html`...`：模板裡的每一個變數都會自動跳脫（文字、屬性都安全），只有另一段 html`...` 才會原樣放進去。
//   setHtml()：把結果放進元素。瀏覽器支援 Trusted Types 時，其他地方直接寫 innerHTML 會被瀏覽器拒絕（index.html 的 CSP）。
//   data-css：需要動態樣式（長條寬度、分類顏色）時用它，不寫 style 屬性，CSP 才能不開放 unsafe-inline。
// 不負責：資料驗證（settings.ts、report.ts、ruleGuard.ts）。跳脫是最後一道，不是唯一一道。

/** 已經跳脫好的 HTML。只有 html`` 能產生，外部資料沒辦法偽裝（JSON 還原出來的物件不是這個類別） */
export class SafeHtml {
  readonly #v: string;
  private constructor(v: string) { this.#v = v; }
  toString(): string { return this.#v; }
  static #make = (v: string): SafeHtml => new SafeHtml(v);
  /** 只給 html`` 用：模板本身是程式碼裡的常數，變數都跳脫過 */
  static fromTemplate(strings: TemplateStringsArray, vals: readonly HtmlValue[]): SafeHtml {
    if (!Object.isFrozen(strings) || !('raw' in strings)) throw new TypeError('html 只能當標籤模板用');
    let out = strings[0];
    for (let i = 0; i < vals.length; i++) out += render(vals[i]) + strings[i + 1];
    return SafeHtml.#make(out);
  }
}

export type HtmlValue = SafeHtml | string | number | boolean | null | undefined | readonly HtmlValue[];

const MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
/** 文字與屬性都適用的跳脫。控制字元拿掉（換行、Tab 除外） */
export const escapeHtml = (s: unknown): string => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/[&<>"'`]/g, (c) => MAP[c]);

function render(v: HtmlValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof SafeHtml) return v.toString();
  if (Array.isArray(v)) return v.map(render).join('');
  return escapeHtml(v);
}

export function html(strings: TemplateStringsArray, ...vals: HtmlValue[]): SafeHtml { return SafeHtml.fromTemplate(strings, vals); }

/** 外部連結只准 https；其他（javascript:、data:…）回傳空字串，呼叫的人就不要做成連結 */
export function safeHttps(u: unknown): string {
  try { const x = new URL(String(u)); return x.protocol === 'https:' && !x.username && !x.password ? x.href : ''; } catch { return ''; }
}

interface Policy { createHTML(s: string): string }
const policy: Policy | null = (() => {
  const tt = (globalThis as unknown as { trustedTypes?: { createPolicy(n: string, r: object): Policy } }).trustedTypes;
  try { return tt?.createPolicy('pe-html', { createHTML: (s: string) => s }) ?? null; } catch { return null; }
})();

const last = new WeakMap<Element, string>();
/** 內容沒變就不動（每一幀都可能呼叫）。回傳有沒有真的更新 */
export function setHtml(el: Element, h: SafeHtml): boolean {
  if (!(h instanceof SafeHtml)) throw new TypeError('setHtml 只接受 html`` 的結果');
  const s = h.toString();
  if (last.get(el) === s && el.childNodes.length) return false;
  last.set(el, s);
  el.innerHTML = (policy ? policy.createHTML(s) : s) as string;
  applyCss(el);
  return true;
}
/** 對話框每次打開都要重建（事件要重新掛），不比對舊內容 */
export function resetHtml(el: Element, h: SafeHtml): void { last.delete(el); setHtml(el, h); }

// --h：長條的高度（repNumbers.ts），和 width、left 一樣只收百分比
const PROPS = new Set(['width', 'left', '--c', '--h']);
function applyCss(root: Element): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-css]')) {
    for (const d of el.dataset.css!.split(';')) {
      const i = d.indexOf(':'), k = d.slice(0, i).trim(), v = d.slice(i + 1).trim();
      if (PROPS.has(k) && /^(-?[\d.]+%|var\(--[\w-]+\))$/.test(v)) el.style.setProperty(k, v);
    }
  }
}
