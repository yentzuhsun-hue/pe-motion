// 負責：課堂鎖定——學生操作時，動作規則、班級、校正、報告、清除資料都按不到，避免誤觸。
// 重要：這是「防誤觸」，不是安全的身分驗證，也不是存取控制。PIN 只有 4–6 位數，會用電腦的人可以從瀏覽器工具看到或刪掉它。
//       PIN 存成加鹽雜湊只是避免直接看到數字（老師常把同一組 PIN 用在別的地方），擋不住有心人。
// 不負責：哪些按鈕在鎖定時不能按（app.ts）。
import { match, obj, parseJson, run } from '../security/guard';

const KEY = 'pe-motion.lock';
const shape = obj({ salt: match(/^[0-9a-f]{32}$/, ''), hash: match(/^(?:[0-9a-f]{64}|none)$/, '') });
export const PIN_RE = /^\d{4,6}$/;

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
async function digest(salt: string, pin: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100_000 }, k, 256)));
}

export class ClassLock {
  private cur: { salt: string; hash: string } | null = null;
  private fails = 0;
  private waitUntil = 0;

  constructor() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw === null) return;
      const p = parseJson(raw, { maxBytes: 1000, maxDepth: 2 }), r = p.ok ? run(shape, p.value) : null;
      // 內容壞掉：當作「有鎖、沒有 PIN」，老師按一下就能解開，不會把自己鎖在外面
      this.cur = r?.ok ? r.value : { salt: '0'.repeat(32), hash: 'none' };
    } catch { /* 不能用 localStorage：沒有鎖 */ }
  }
  get on(): boolean { return this.cur !== null; }
  get hasPin(): boolean { return this.cur !== null && this.cur.hash !== 'none'; }

  async lock(pin: string): Promise<void> {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    this.cur = { salt, hash: PIN_RE.test(pin) ? await digest(salt, pin) : 'none' };
    try { localStorage.setItem(KEY, JSON.stringify(this.cur)); } catch { /* 重新整理後會解鎖，這一頁還是鎖著 */ }
  }
  /** 打錯 5 次之後每次要等 10 秒：只是讓亂按的人停下來 */
  waitMs(now = Date.now()): number { return Math.max(0, this.waitUntil - now); }
  async unlock(pin: string, now = Date.now()): Promise<boolean> {
    if (!this.cur) return true;
    if (this.waitMs(now)) return false;
    if (this.cur.hash !== 'none' && (await digest(this.cur.salt, pin)) !== this.cur.hash) { if (++this.fails >= 5) this.waitUntil = now + 10_000; return false; }
    this.cur = null; this.fails = 0;
    try { localStorage.removeItem(KEY); } catch { /* 同上 */ }
    return true;
  }
  /** 還原成剛安裝時用 */
  forget(): void { this.cur = null; this.fails = 0; try { localStorage.removeItem(KEY); } catch { /* 同上 */ } }
}
