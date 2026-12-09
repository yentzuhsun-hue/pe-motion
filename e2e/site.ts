// 負責：給離線、Service Worker 測試用的靜態伺服器——放在 /proj-a/ 底下模擬 GitHub Pages 的專案路徑，不給任何安全標頭（和 GitHub Pages 一樣），
// 可以中途換檔案內容、做出「下一版」。用 pe.localhost 開（不是 localhost，所以 App 把它當成網站版）。
/// <reference types="node" />
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
/** 可以中途換內容的靜態伺服器 */
export class Site {
  over = new Map<string, Buffer | null>(); hits: string[] = []; server!: Server; url = '';
  read(p: string): Buffer | null { if (this.over.has(p)) return this.over.get(p)!; try { return readFileSync(join('dist', p)); } catch { return null; } }
  async open(): Promise<this> {
    this.server = createServer((q, r) => {
      const path = decodeURIComponent(new URL(q.url!, 'http://x').pathname);
      if (path === '/other/') { r.writeHead(200, { 'content-type': 'text/html' }).end('<title>別的專案</title>'); return; }
      const p = normalize(path.replace(/^\/proj-a\//, '')).replace(/^\.$/, 'index.html').replace(/^\/+/, '') || 'index.html'; this.hits.push(p);
      const b = path.startsWith('/proj-a/') ? this.read(p) : null;
      if (b) r.writeHead(200, { 'content-type': MIME[extname(p)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(b); else r.writeHead(404).end();
    });
    await new Promise<void>((ok) => this.server.listen(0, '127.0.0.1', ok));
    this.url = `http://pe.localhost:${(this.server.address() as { port: number }).port}/proj-a/`; return this;
  }
  async close() { this.server.closeAllConnections(); await new Promise((r) => this.server.close(r)); }
  /** 做出「下一版」：改一個檔案，並重新產生 sw.js 的清單 */
  next(mark: string, f: (files: { url: string; hash: string; size: number }[]) => void = () => {}) {
    const html = Buffer.from(readFileSync('dist/index.html', 'utf8').replace('<title>PE MOTION</title>', `<title>PE MOTION ${mark}</title>`)); this.over.set('index.html', html);
    const sw = readFileSync('dist/sw.js', 'utf8'), files = JSON.parse(/const FILES = (\[.*?\]);/.exec(sw)![1]) as { url: string; hash: string; size: number }[], i = files.find((x) => x.url === 'index.html')!;
    i.hash = createHash('sha256').update(html).digest('hex'); i.size = html.length; f(files);
    this.over.set('sw.js', Buffer.from(sw.replace(/const BUILD = '[^']*'/, `const BUILD = '${mark}'`).replace(/const FILES = \[.*?\];/, `const FILES = ${JSON.stringify(files)};`)));
  }
}
