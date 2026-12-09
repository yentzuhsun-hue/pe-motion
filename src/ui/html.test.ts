import { describe, expect, it } from 'vitest';
import { escapeHtml, html, safeHttps, setHtml } from './html';
const SRC = import.meta.glob(['../**/*.ts', '!../**/*.test.ts'], { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

describe('html``：變數一律跳脫', () => {
  it('標籤、引號、反引號、陣列、null', () => {
    const x = `"><img src=x onerror=alert(1)>'\``;
    expect(String(html`<b title="${x}">${x}</b>`)).toBe('<b title="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&#39;&#96;">&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&#39;&#96;</b>');
    expect(String(html`${['<', html`<i></i>`, null, undefined, 0, false]}`)).toBe('&lt;<i></i>0false');
    expect(escapeHtml('a\u0000b\u0007c\nd')).toBe('abc\nd');
  });
  it('外部資料做不出 SafeHtml：JSON 物件、有 toString 的物件都會被跳脫；不能把 html 當函式呼叫', () => {
    expect(String(html`${{ toString: () => '<script>' } as unknown as string}`)).toBe('&lt;script&gt;');
    expect(() => (html as unknown as (s: string[]) => unknown)(['<script>'])).toThrow();
    expect(() => setHtml({} as Element, '<b>' as never)).toThrow();
  });
  it('外部連結只准 https', () => {
    expect(safeHttps('https://a.b/c?d=1')).toBe('https://a.b/c?d=1');
    for (const u of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', 'http://a.b', '//a.b', 'https://user:pw@a.b', 'vbscript:x', '']) expect(safeHttps(u), u).toBe('');
  });
});

describe('原始碼裡沒有不安全的寫法', () => {
  const code = (s: string) => s.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  it.each(Object.entries(SRC))('%s', (p, s) => {
    const c = code(s);
    expect(s, '看不見的控制字元（可以用來偽裝程式碼）').not.toMatch(new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u2069\\ufeff]'));
    if (!p.endsWith('/html.ts')) expect(c).not.toMatch(/\.(innerHTML|outerHTML)\s*[+=]|insertAdjacentHTML|createContextualFragment|setHTMLUnsafe|parseHTMLUnsafe/);
    expect(c, 'html`` 的陣列不要 join：會變成字串，標籤會被跳脫成文字').not.toMatch(/html`[^`]*`\)+\.join\(/);
    expect(c).not.toMatch(/\beval\s*\(|new Function\s*\(|document\.write|\.srcdoc|setTimeout\(\s*['"`]/);
    if (!/security\/spawn\.ts$/.test(p)) expect(c, '背景執行緒一律用 spawn()').not.toMatch(/new (Shared)?Worker\(/);
    if (!/(camera|latencyProbe|diag)\.ts$/.test(p)) expect(c, '只有鏡頭、喇叭檢查與裝置診斷頁的短測試可以要求裝置').not.toMatch(/getUserMedia|getDisplayMedia/);
    expect(c).not.toMatch(/\bindexedDB\b|document\.cookie|navigator\.sendBeacon\(|new (WebSocket|EventSource|RTCPeerConnection)\(/);
  });
});
