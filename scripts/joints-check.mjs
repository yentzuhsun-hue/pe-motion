// 每個關節在真人影片（dev/poses，只有座標）裡量得準不準。node scripts/joints-check.mjs。約 15 秒，不開瀏覽器。結果記在 docs/JOINTS.md
// 看四件事：看得到的比例、人站著不動時數字會晃幾度、3D 角度和畫面上的角度差多少（側面拍）、站直時量到幾度（真的應該接近 180／90）
import { readdirSync, readFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib';
const repo = process.argv[2] ?? new URL('..', import.meta.url).pathname.replace(/%20/g, ' '), dir = repo + '/dev/poses/';
const N = { nose: 0, l_ear: 7, r_ear: 8, l_sh: 11, r_sh: 12, l_el: 13, r_el: 14, l_wr: 15, r_wr: 16, l_pk: 17, r_pk: 18, l_ix: 19, r_ix: 20, l_hip: 23, r_hip: 24, l_kn: 25, r_kn: 26, l_an: 27, r_an: 28, l_he: 29, r_he: 30, l_ft: 31, r_ft: 32 };
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0), len = (a) => Math.sqrt(dot(a, a)), ang = (u, v) => (Math.acos(Math.max(-1, Math.min(1, dot(u, v) / ((len(u) * len(v)) || 1)))) * 180) / Math.PI;
const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
/** 關節：[名稱, 需要的點, 用座標算角度的函式] */
const side = (s) => { const n = (k) => N[`${s}_${k}`]; return {
  肩: [[n('hip'), n('sh'), n('el')], (P) => ang(sub(P[n('hip')], P[n('sh')]), sub(P[n('el')], P[n('sh')]))],
  肘: [[n('sh'), n('el'), n('wr')], (P) => ang(sub(P[n('sh')], P[n('el')]), sub(P[n('wr')], P[n('el')]))],
  腕: [[n('el'), n('wr'), n('ix'), n('pk')], (P) => ang(sub(P[n('el')], P[n('wr')]), sub(mid(P[n('ix')], P[n('pk')]), P[n('wr')]))],
  髖: [[n('sh'), n('hip'), n('kn')], (P) => ang(sub(P[n('sh')], P[n('hip')]), sub(P[n('kn')], P[n('hip')]))],
  膝: [[n('hip'), n('kn'), n('an')], (P) => ang(sub(P[n('hip')], P[n('kn')]), sub(P[n('an')], P[n('kn')]))],
  踝: [[n('kn'), n('an'), n('he'), n('ft')], (P) => ang(sub(P[n('kn')], P[n('an')]), sub(P[n('ft')], P[n('he')]))],
  踝_腳踝到腳尖: [[n('kn'), n('an'), n('ft')], (P) => ang(sub(P[n('kn')], P[n('an')]), sub(P[n('ft')], P[n('an')]))],
}; };
const Ls = side('l'), Rs = side('r'), mids = {
  頸: [[N.l_ear, N.r_ear, N.l_sh, N.r_sh, N.l_hip, N.r_hip], (P) => { const e = mid(P[N.l_ear], P[N.r_ear]), s = mid(P[N.l_sh], P[N.r_sh]), h = mid(P[N.l_hip], P[N.r_hip]); return ang(sub(e, s), sub(h, s)); }],
  軀幹傾斜: [[N.l_sh, N.r_sh, N.l_hip, N.r_hip], (P) => { const v = sub(mid(P[N.l_sh], P[N.r_sh]), mid(P[N.l_hip], P[N.r_hip])); return ang(v, v.map((_, i) => (i === 1 ? -1 : 0))); }],
  肩線傾斜: [[N.l_sh, N.r_sh], (P) => { const v = sub(P[N.l_sh], P[N.r_sh]); return (Math.asin(v[1] / (len(v) || 1)) * 180) / Math.PI; }],
  骨盆傾斜: [[N.l_hip, N.r_hip], (P) => { const v = sub(P[N.l_hip], P[N.r_hip]); return (Math.asin(v[1] / (len(v) || 1)) * 180) / Math.PI; }],
};
const names = [...Object.keys(Ls), ...Object.keys(mids)];
const q = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const out = Object.fromEntries(names.map((n) => [n, { seen: 0, all: 0, jit: [], d23: [], tall: [], jump: 0, steps: 0, lr: [] }]));
const load = (f) => { const d = JSON.parse(gunzipSync(readFileSync(dir + f))), asp = d.w / d.h; return d.frames.filter((x) => x.length > 1).map((x) => ({ t: x[0], P: Array.from({ length: 33 }, (_, i) => [x[1 + i * 3], x[2 + i * 3], x[3 + i * 3]]), I: Array.from({ length: 33 }, (_, i) => [x[100 + i * 2] * asp, x[101 + i * 2]]), v: Array.from({ length: 33 }, (_, i) => x[166 + i]) })); };
let stills = 0, talls = 0, frames = 0, clips = 0;
const each = (fr, fn) => { for (const n of names) for (const [s, set] of [['l', Ls], ['r', Rs], ['m', mids]]) if (set[n]) fn(n, s, set[n]); };
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json.gz') && !/rerun|_3d/.test(x))) {
  const fr = load(f); if (fr.length < 30) continue; clips++; frames += fr.length;
  const body = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28], torso = (x) => len(sub(mid(x.I[11], x.I[12]), mid(x.I[23], x.I[24])));
  // 站得最高的時候：肩到腳踝在畫面上的高度（和量角度的方法無關，只看畫面高度）
  const tall = fr.map((x) => { const a = Math.max(x.I[27][1], x.I[28][1]), s = Math.min(x.I[11][1], x.I[12][1]); return a - s; });
  const ok = fr.map((x) => [11, 12, 23, 24, 25, 26, 27, 28].every((i) => x.v[i] >= 60));
  fr.forEach((x, i) => {
    // 側面：畫面上兩肩很近（比軀幹短很多），手腳大致在畫面平面上
    const T = torso(x), sideways = len(sub(x.I[11], x.I[12])) < 0.3 * T && len(sub(x.I[23], x.I[24])) < 0.25 * T;
    each(fr, (n, s, [pts, fnc]) => { const o = out[n]; o.all++; if (!pts.every((k) => x.v[k] >= 50)) return; o.seen++; const a = fnc(x.P);
      if (sideways && s !== 'm') { const near = x.P[pts[1]][2] <= 0 ; if (near) o.d23.push(Math.abs(a - fnc(x.I))); } else if (sideways && (n === '頸' || n === '軀幹傾斜')) o.d23.push(Math.abs(a - fnc(x.I)));
      const p = fr[i - 1]; if (p && x.t - p.t < 60 && pts.every((k) => p.v[k] >= 50)) { o.steps++; if (Math.abs(a - fnc(p.P)) > 25) o.jump++; } });
  });
  // 不動的片段：0.5 秒內 12 個點在畫面上最多移動軀幹長的 5%
  for (let i = 0; i + 8 < fr.length;) {
    let j = i; while (j + 1 < fr.length && fr[j + 1].t - fr[i].t <= 500) j++;
    const w = fr.slice(i, j + 1), T = torso(fr[i]);
    if (w.length < 8 || !T) { i++; continue; }
    const move = Math.max(...body.filter((k) => w.every((x) => x.v[k] >= 50)).map((k) => Math.max(...w.map((x) => len(sub(x.I[k], w[0].I[k])))) / T));
    if (move > 0.05 || !Number.isFinite(move)) { i += 4; continue; }
    stills++;
    each(w, (n, s, [pts, fnc]) => { if (!w.every((x) => pts.every((k) => x.v[k] >= 50))) return; const a = w.map((x) => fnc(x.P)); out[n].jit.push((q(a, 0.95) - q(a, 0.05)) / 2); });
    // 站直：這段不動、而且是這支影片裡最高的 3%、上身直
    if (w.every((_, k) => ok[i + k]) && tall[i] > 0.97 * q(tall.filter((_, k) => ok[k]), 0.98) && w.every((x) => mids.軀幹傾斜[1](x.P) < 12) && /squat|lunge|jump|twist|burpee/.test(f)) { talls++; each(w, (n, s, [pts, fnc]) => { const a = fnc(w[0].P); if (pts.every((k) => w[0].v[k] >= 60)) { out[n].tall.push([a, f]); } }); }
    i = j + 1;
  }
}
console.log(`${clips} 支真人影片、${frames} 幀；不動的片段 ${stills} 段；站直 ${talls} 段`);
console.log('關節 | 看得到 | 不動時晃（中位／九成內） | 3D和畫面差（側面，中位／九成內） | 每秒跳動>25度的格 | 站直時量到（中位，一成–九成）支數');
for (const n of names) { const o = out[n], t = o.tall.map((x) => x[0]); console.log(`${n} | ${((100 * o.seen) / o.all).toFixed(0)}% | ±${q(o.jit, 0.5).toFixed(1)}／±${q(o.jit, 0.9).toFixed(1)} (${o.jit.length}) | ${q(o.d23, 0.5).toFixed(1)}／${q(o.d23, 0.9).toFixed(1)} (${o.d23.length}) | ${((100 * o.jump) / o.steps).toFixed(1)}% | ${q(t, 0.5).toFixed(0)}（${q(t, 0.1).toFixed(0)}–${q(t, 0.9).toFixed(0)}）${new Set(o.tall.map((x) => x[1])).size}支 ${t.length}段`); }
// 同一支影片重播 5 次：同一時刻量到的差多少
const ry = readdirSync(dir).filter((x) => x.startsWith('bsb_ryu')).map(load), base = ry[0], rep = Object.fromEntries(names.map((n) => [n, []]));
for (const o of ry.slice(1)) for (const x of base) { const y = o.reduce((a, b) => (Math.abs(b.t - x.t) < Math.abs(a.t - x.t) ? b : a)); if (Math.abs(y.t - x.t) > 6) continue; each(null, (n, s, [pts, fnc]) => { if (pts.every((k) => x.v[k] >= 50 && y.v[k] >= 50)) rep[n].push(Math.abs(fnc(x.P) - fnc(y.P))); }); }
console.log('重播同一支投球 5 次，同一時刻差幾度（中位／九成內）：', names.map((n) => `${n} ${q(rep[n], 0.5).toFixed(1)}／${q(rep[n], 0.9).toFixed(1)}`).join('、'));
