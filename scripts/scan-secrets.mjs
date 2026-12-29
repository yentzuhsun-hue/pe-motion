// 負責：掃描目前檔案、整段 Git 歷史、正式建置產物，找金鑰、憑證、個人資料、不應該公開的檔案。
// 這是規則比對，抓得到常見格式，抓不到所有東西；GitHub 的 secret scanning 是另一道。
// 用法：node scripts/scan-secrets.mjs [--json]。有發現就以非 0 結束（給 CI 用）。只印出位置與遮住的片段，不印出完整內容。
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(import.meta.dirname, '..');
const RULES = [
  ['私鑰', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY/], ['GitHub 權杖', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/], ['AWS 金鑰', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['Google API 金鑰', /\bAIza[0-9A-Za-z_-]{35}\b/], ['Anthropic／OpenAI 金鑰', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/], ['Slack 權杖', /\bxox[abprs]-[0-9A-Za-z-]{10,}/], ['npm 權杖', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/], ['寫死的密碼', /(?:password|passwd|secret|api[_-]?key|access[_-]?token)["']?\s*[:=]\s*["'][^"'\s$<{]{12,}["']/i],
  ['個人電子郵件', /\b[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com|anthropic\.com|example\.(?:com|org)|types\b)(?:gmail|yahoo|hotmail|outlook|icloud|edu|[\w-]+\.edu)\.[A-Za-z.]{2,}\b/], ['台灣身分證字號', /\b[A-Z][12]\d{8}\b/], ['手機號碼', /\b09\d{2}-?\d{3}-?\d{3}\b/], ['使用者家目錄', /\/Users\/(?!me\/|USER)[a-z][\w.-]+\//],
];
/** 知道而且接受的：要寫理由 */
const ALLOW = [
  { rule: 'Google API 金鑰', file: /^(dist\/assets\/|node_modules)/, why: 'MediaPipe 套件內建的使用統計金鑰（公開在 npm 上，不是我們的）；那個連線被 CSP 擋掉' },
];
const BAD_FILES = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|jks|keystore|sqlite|db|csv|xlsx?|mov|avi|heic)|id_rsa.*|credentials.*|\.DS_Store|\.npmrc\.local)$/i;
const TEXT = /\.(ts|js|mjs|cjs|json|html|css|md|yml|yaml|svg|txt|command|npmrc|gitignore|toml|map)$|^[^.]+$/i;
const found = [], noted = [];
const mask = (s) => (s.length <= 10 ? `${s.slice(0, 3)}…` : `${s.slice(0, 6)}…（${s.length} 字）`);
const check = (where, file, text) => { for (const [name, re] of RULES) { const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`); for (const m of text.matchAll(g)) { const a = ALLOW.find((x) => x.rule === name && x.file.test(file)); (a ? noted : found).push({ where, file, rule: name, match: mask(m[0]), ...(a ? { why: a.why } : {}) }); } } };
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });

// 1. 目前版本庫裡的檔案
const tracked = git('ls-files', '-z').split('\0').filter(Boolean);
for (const f of tracked) { if (BAD_FILES.test(f)) found.push({ where: '目前檔案', file: f, rule: '不應該公開的檔案類型', match: '' }); if (TEXT.test(f) && existsSync(join(root, f)) && statSync(join(root, f)).size < 3e6) check('目前檔案', f, readFileSync(join(root, f), 'utf8')); }
// 2. 整段歷史：每個提交新增過的行、出現過的檔名、作者信箱
let file = '', commit = ''; const hist = new Set();
for (const l of git('log', '--all', '-p', '--no-color', '--unified=0', '--format=@@C %h', '--no-textconv').split('\n')) {
  if (l.startsWith('@@C ')) commit = l.slice(4); else if (l.startsWith('+++ b/')) { file = l.slice(6); hist.add(file); } else if (l.startsWith('+') && l.length < 20_000) check(`歷史 ${commit}`, file, l.slice(1));
}
for (const f of new Set(git('log', '--all', '--name-only', '--format=').split('\n').filter(Boolean))) if (BAD_FILES.test(f)) found.push({ where: '歷史', file: f, rule: '不應該公開的檔案類型', match: '' });
const emails = [...new Set(git('log', '--all', '--format=%ae%n%ce').split('\n').filter(Boolean))];
for (const e of emails) if (!/@users\.noreply\.github\.com$|^noreply@github\.com$/.test(e)) found.push({ where: '提交紀錄', file: '作者信箱', rule: '個人電子郵件', match: mask(e) });
// 3. 正式建置產物：只能有清單上的檔案，沒有原始碼對照表
const dist = join(root, 'dist'); let built = [];
if (existsSync(dist)) {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])); built = walk(dist).map((p) => relative(root, p));
  // 首頁卡片的圖：只認現有動作的名字（scripts/cards.mjs 產生）
  const moves = new Set(readdirSync(join(root, 'src/actions')).filter((f) => f.endsWith('.json')).map((f) => `dist/brand/moves/${f.replace(/json$/, 'svg')}`));
  for (const f of built) { if (moves.has(f)) continue; if (/\.map$/.test(f) || !/^dist\/((index|diag|404)\.html|_headers|sw\.js|manifest\.webmanifest|brand\/(?:alt\/)?[\w-]+\.(?:svg|png)|assets\/[\w.-]+\.(js|css)|models\/[\w.-]+\.(task|tflite)|mediapipe\/wasm\/[\w.-]+\.wasm|worklets\/pe-rec\.js)$/.test(f)) found.push({ where: '建置產物', file: f, rule: '不在預期清單的檔案', match: '' }); if (TEXT.test(f)) check('建置產物', f, readFileSync(join(root, f), 'utf8')); }
}
const uniq = (xs) => [...new Map(xs.map((x) => [JSON.stringify([x.file, x.rule, x.match]), x])).values()], bad = uniq(found), ok = uniq(noted);
if (process.argv.includes('--json')) console.log(JSON.stringify({ files: tracked.length, commits: Number(git('rev-list', '--all', '--count').trim()), built: built.length, found: bad, accepted: ok }, null, 1));
else {
  console.log(`掃描：目前 ${tracked.length} 個檔案、歷史 ${git('rev-list', '--all', '--count').trim()} 個提交（${hist.size} 個檔案）、建置產物 ${built.length} 個檔案、${emails.length} 個提交信箱`);
  for (const x of ok) console.log(`已知並接受：${x.rule}（${x.file}）：${x.why}`);
  for (const x of bad) console.log(`發現：${x.rule}｜${x.where}｜${x.file}｜${x.match}`);
  console.log(bad.length ? `共 ${bad.length} 項要處理` : '沒有發現');
}
process.exit(bad.length ? 1 : 0);
