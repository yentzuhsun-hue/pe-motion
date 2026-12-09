// 負責：照 Cloudflare Pages 文件的規則讀 _headers，讓本機測試用「同一份檔案、同一套比對規則」送出標頭。
// 規則（developers.cloudflare.com/pages/configuration/headers/）：
//   - 不縮排的一行是網址規則；縮排的「名稱: 值」是這條規則要加的標頭；「! 名稱」把前面規則加的同名標頭拿掉
//   - * 比對任意字元（含 /），:名稱 比對一段不含 / 的字
//   - 一個網址符合好幾條規則時，標頭全部加上；同名的用「, 」接起來
//   - 最多 100 條規則，每行最多 2,000 字
// 不負責：模擬 Cloudflare 的其他行為（壓縮、快取、HTTP/3）。這裡通過只代表「檔案寫法和比對結果」對，不代表真的部署過。
export const LIMITS = { rules: 100, line: 2000 };

export function parseHeaders(text) {
  const rules = [], errors = [];
  let cur = null;
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\r$/, '');
    if (line.length > LIMITS.line) errors.push(`第 ${i + 1} 行超過 ${LIMITS.line} 字`);
    if (!line.trim() || line.trim().startsWith('#')) return;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), set: [], detach: [] }; rules.push(cur); return; }
    if (!cur) { errors.push(`第 ${i + 1} 行：標頭前面沒有網址規則`); return; }
    const t = line.trim();
    if (t.startsWith('!')) { cur.detach.push(t.slice(1).trim().toLowerCase()); return; }
    const k = t.indexOf(':');
    if (k <= 0) { errors.push(`第 ${i + 1} 行：不是「名稱: 值」`); return; }
    cur.set.push([t.slice(0, k).trim(), t.slice(k + 1).trim()]);
  });
  if (rules.length > LIMITS.rules) errors.push(`規則 ${rules.length} 條，超過 ${LIMITS.rules} 條`);
  return { rules, errors };
}

const toRegex = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:[A-Za-z]\w*/g, '[^/]+')}$`);

/** 某個網址路徑最後會拿到的標頭（名稱一律小寫） */
export function headersFor(rules, pathname) {
  const out = new Map();
  for (const r of rules) {
    if (!toRegex(r.path).test(pathname)) continue;
    for (const d of r.detach) out.delete(d);
    for (const [k, v] of r.set) { const n = k.toLowerCase(); out.set(n, out.has(n) ? `${out.get(n)}, ${v}` : v); }
  }
  return Object.fromEntries(out);
}
