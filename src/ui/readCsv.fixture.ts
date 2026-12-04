// 只用於測試：照 RFC 4180 讀 CSV（試算表軟體的作法），可以換分隔符號，模擬不同地區設定的 Excel、Numbers、LibreOffice。
export function readCsv(raw: string, sep = ','): string[][] {
  const s = raw.replace(/^\uFEFF/, ''), rows: string[][] = [[]]; let cur = '', q = false, quoted = false;
  const end = () => { rows[rows.length - 1].push(cur); cur = ''; quoted = false; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"' && cur === '' && !quoted) { q = true; quoted = true; }
    else if (c === sep) end();
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; end(); rows.push([]); }
    else cur += c;
  }
  if (cur !== '' || rows[rows.length - 1].length) end(); else rows.pop();
  return rows;
}
