// 開發用：把 mp4（H.264）從頭依序解碼，每格只解一次，需要的時間點才交出來。只在 npm run dev 時可用，不會進到 dist/。
// 為什麼不用 <video> 一格一格跳：關鍵格隔 4 秒的影片，每跳一次都要從前一個關鍵格重新解碼一百多格，一支要跑十幾分鐘。
// 不負責：fragmented mp4、webm、聲音、畫面旋轉資訊。
const FOURCC = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));

/** 讀索引：每一格在檔案的哪裡、第幾秒顯示、是不是關鍵格 */
export async function openMp4(src) {
  const buf = await (await fetch(src)).arrayBuffer(), d = new DataView(buf);
  const kids = (a, b) => {
    const r = {};
    while (a + 8 <= b) {
      let n = d.getUint32(a), h = 8;
      if (n === 1) { n = Number(d.getBigUint64(a + 8)); h = 16; } else if (n === 0) n = b - a;
      (r[FOURCC(d, a + 4)] ??= []).push([a + h, a + n]);
      a += n;
    }
    return r;
  };
  const moov = kids(...kids(0, buf.byteLength).moov[0]);
  for (const t of moov.trak) {
    const mdia = kids(...kids(...t).mdia[0]);
    if (FOURCC(d, mdia.hdlr[0][0] + 8) !== 'vide') continue;
    const s = kids(...kids(...mdia.minf[0]).stbl[0]), at = (k) => s[k]?.[0]?.[0], mh = mdia.mdhd[0][0], scale = d.getUint32(mh + (d.getUint8(mh) ? 20 : 12));
    const e = at('stsd') + 8, w = d.getUint16(e + 32), h = d.getUint16(e + 34), [c0, c1] = kids(e + 86, e + d.getUint32(e)).avcC[0], hex = (o) => d.getUint8(c0 + o).toString(16).padStart(2, '0');
    const z = at('stsz'), n = d.getUint32(z + 8), same = d.getUint32(z + 4), size = (i) => same || d.getUint32(z + 12 + i * 4);
    const co = at('stco') ?? at('co64'), big = !at('stco'), chunkAt = (i) => (big ? Number(d.getBigUint64(co + 8 + i * 8)) : d.getUint32(co + 8 + i * 4));
    const frames = [];
    const c = at('stsc'), runs = d.getUint32(c + 4), chunks = d.getUint32(co + 4);
    for (let r = 0, i = 0; r < runs; r++) {
      const first = d.getUint32(c + 8 + r * 12) - 1, per = d.getUint32(c + 12 + r * 12), next = r + 1 < runs ? d.getUint32(c + 20 + r * 12) - 1 : chunks;
      for (let k = first; k < next; k++) for (let j = 0, o = chunkAt(k); j < per && i < n; j++, i++) { frames.push({ o, n: size(i), key: !at('stss'), t: 0 }); o += size(i); }
    }
    const tt = at('stts'); for (let r = 0, i = 0, v = 0; r < d.getUint32(tt + 4); r++) for (let j = 0; j < d.getUint32(tt + 8 + r * 8); j++, v += d.getUint32(tt + 12 + r * 8)) frames[i++].t = v;
    const ct = at('ctts'); if (ct) for (let r = 0, i = 0; r < d.getUint32(ct + 4); r++) for (let j = 0; j < d.getUint32(ct + 8 + r * 8); j++) frames[i++].t += d.getInt32(ct + 12 + r * 8);
    const ss = at('stss'); if (ss) for (let r = 0; r < d.getUint32(ss + 4); r++) frames[d.getUint32(ss + 8 + r * 4) - 1].key = true;
    // 第一張畫面當 0 秒（和播放器照 elst 算出來的時間一樣）
    const t0 = frames.reduce((m, f) => Math.min(m, f.t), Infinity); let end = 0;
    for (const f of frames) { f.t = (f.t - t0) / scale; end = Math.max(end, f.t); }
    return { buf, w, h, frames, dur: end + (frames.length > 1 ? end / (frames.length - 1) : 0), codec: `avc1.${hex(1)}${hex(2)}${hex(3)}`, description: new Uint8Array(buf, c0, c1 - c0) };
  }
  throw new Error('沒有影像軌');
}

/** 每秒取 fps 張（取那個時間點正在顯示的那一張），依序呼叫 onFrame(秒, VideoFrame)；onFrame 用完不用自己關 */
export async function seqFrames(m, { fps, from = 0, to = m.dur }, onFrame) {
  const cfg = { codec: m.codec, description: m.description, codedWidth: m.w, codedHeight: m.h, hardwareAcceleration: 'prefer-software' };
  if (!(await VideoDecoder.isConfigSupported(cfg)).supported) throw new Error('瀏覽器解不開 ' + m.codec);
  const out = []; let err = null, wake = () => {};
  const dec = new VideoDecoder({ output: (f) => { out.push(f); wake(); }, error: (e) => { err = e; wake(); } });
  dec.configure(cfg);
  let i = 0; for (let k = 0; k < m.frames.length; k++) if (m.frames[k].key && m.frames[k].t <= from + 1e-6) i = k;
  const at = (k) => from + k / fps; let k = 0, prev = null, done = false, fed = false;
  const emit = async (until) => { while (prev && at(k) < Math.min(until, to) - 1e-4) { if (at(k) >= prev.timestamp / 1e6 - 1e-4) await onFrame(at(k), prev); k++; } };
  while (!err) {
    while (i < m.frames.length && dec.decodeQueueSize + out.length < 8) { const f = m.frames[i++]; dec.decode(new EncodedVideoChunk({ type: f.key ? 'key' : 'delta', timestamp: Math.round(f.t * 1e6), data: new Uint8Array(m.buf, f.o, f.n) })); }
    if (i >= m.frames.length && !fed) { fed = true; dec.flush().then(() => { done = true; wake(); }, (e) => { err ??= e; wake(); }); }
    const f = out.shift();
    if (f) { await emit(f.timestamp / 1e6); prev?.close(); prev = f; if (at(k) >= to - 1e-4) break; continue; }
    if (done) { await emit(Infinity); break; }
    await new Promise((r) => { wake = r; setTimeout(r, 50); });
  }
  prev?.close(); for (const f of out) f.close();
  if (dec.state !== 'closed') dec.close();
  if (err) throw err;
}

/** 只解關鍵格（看截圖用，一支影片幾秒就好）：依序呼叫 onFrame(秒, VideoFrame) */
export async function keyFrames(m, onFrame) {
  const cfg = { codec: m.codec, description: m.description, codedWidth: m.w, codedHeight: m.h, hardwareAcceleration: 'prefer-software' }, out = []; let err = null;
  const dec = new VideoDecoder({ output: (f) => out.push(f), error: (e) => { err = e; } });
  dec.configure(cfg);
  for (const f of m.frames) {
    if (!f.key || err) continue;
    dec.decode(new EncodedVideoChunk({ type: 'key', timestamp: Math.round(f.t * 1e6), data: new Uint8Array(m.buf, f.o, f.n) }));
    await dec.flush();
    for (const v of out.splice(0)) { await onFrame(f.t, v); v.close(); }
  }
  if (dec.state !== 'closed') dec.close();
  if (err) throw err;
}
