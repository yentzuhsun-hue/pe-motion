// 開發用：沒有鏡頭時，用假鏡頭 + 合成骨架測試整個流程。只在 npm run dev 時可用，不會進到 dist/。
// 用法（瀏覽器 console）：const sim = await (await import('/dev/sim.js')).setup();
//   sim.step(30) 推進 30 幀；sim.key('Space', ' ') 按鍵；sim.state.knee = 90 / sim.state.valgus = true 改姿勢
const N = ['nose','left_eye_inner','left_eye','left_eye_outer','right_eye_inner','right_eye','right_eye_outer','left_ear','right_ear','mouth_left','mouth_right','left_shoulder','right_shoulder','left_elbow','right_elbow','left_wrist','right_wrist','left_pinky','right_pinky','left_index','right_index','left_thumb','right_thumb','left_hip','right_hip','left_knee','right_knee','left_ankle','right_ankle','left_heel','right_heel','left_foot_index','right_foot_index'];

/** 依參數產生一具站姿骨架（世界座標，公尺，y 朝下，原點在髖） */
export function body({ knee = 170, valgus = false, armUp = 0, trunk = 8, dx = 0, size = 0.5, lift = 0 }) {
  const phi = (180 - knee) * Math.PI / 180, L = 0.45; const P = {};
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'left' : 'right'; const ax = 0.13 * s;
    const ankle = { x: ax, y: 0.9, z: 0 };
    const kn = { x: valgus ? 0.05 * s : ax, y: ankle.y - L, z: 0 };
    const hip = { x: 0.1 * s, y: kn.y - L * Math.cos(phi), z: -L * Math.sin(phi) };
    const tr = trunk * Math.PI / 180;
    const sh = { x: 0.18 * s, y: hip.y - 0.5 * Math.cos(tr), z: hip.z + 0.5 * Math.sin(tr) };
    // armUp：0 = 手垂下，1 = 手舉過頭伸直
    const a = armUp * Math.PI * 0.95;
    const el = { x: sh.x * 1.15, y: sh.y + 0.28 * Math.cos(a), z: sh.z - 0.28 * Math.sin(a) * 0.3 };
    const wr = { x: sh.x * 1.15, y: sh.y + 0.56 * Math.cos(a), z: sh.z - 0.56 * Math.sin(a) * 0.3 };
    Object.assign(P, { [`${side}_ankle`]: ankle, [`${side}_knee`]: kn, [`${side}_hip`]: hip, [`${side}_shoulder`]: sh,
      [`${side}_elbow`]: el, [`${side}_wrist`]: wr,
      [`${side}_heel`]: { x: ax, y: 0.95, z: 0.05 }, [`${side}_foot_index`]: { x: ax, y: 0.95, z: -0.12 } });
  }
  P.nose = { x: 0, y: P.left_shoulder.y - 0.22, z: P.left_shoulder.z };
  const world = N.map((n) => P[n] ?? P.nose);
  // dx：左右平移（測對位指引）；size：人在畫面裡的大小
  // lift：整個人離地多高（世界座標公尺 → 畫面），測起跳
  const image = world.map((p) => ({ x: 0.5 + dx + p.x * 0.7 * size / 0.5, y: 0.42 + (p.y - lift) * size, z: 0, visibility: 0.99 }));
  return { world, image, visibility: image.map(() => 0.99), raw: { world, image } };
}

export async function setup() {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d');
  setInterval(() => {
    const gr = g.createLinearGradient(0, 0, 0, 720); gr.addColorStop(0, '#3a4250'); gr.addColorStop(1, '#1d222a');
    g.fillStyle = gr; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#2a303a'; g.fillRect(0, 560, 1280, 160);
  }, 33);
  navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'fake', label: '測試鏡頭' }];
  const { App } = await import('/src/ui/app.ts');
  for (const id of ['btn-action', 'btn-settings', 'btn-report', 'btn-skeleton', 'student', 'hand']) {
    const el = document.getElementById(id); el.replaceWith(el.cloneNode(true));
  }
  const app = new App();
  await Promise.race([app.init(), new Promise((r) => setTimeout(r, 30000))]);
  app.coach.opts.voice = false; app.speaker.enabled = false;
  const origLoop = app.loop;
  app.loop = function (t) { if (!t || !t.__m) return; return origLoop.call(this, t.v); };
  const state = { knee: 170, valgus: false, armUp: 0, trunk: 8, gone: false, dx: 0, size: 0.5, lift: 0 };
  let last = 0;
  app.tracker.detect = (_v, now) => { if (now === last) return 'same'; last = now; return state.gone ? null : body(state); };
  let T = performance.now() + 100000;
  const step = (n = 1) => { for (let i = 0; i < n; i++) { T += 33; app.loop({ __m: 1, v: T }); } };
  const key = (code, k) => document.body.dispatchEvent(new KeyboardEvent('keydown', { code, key: k, bubbles: true }));
  return { app, state, step, key };
}
