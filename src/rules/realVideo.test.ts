// 真人影片回歸測試：用公開影片的關鍵點（dev/poses，沒有影像）重跑整條規則管線。
// 能證明的：次數和逐格數（開發時由 AI 助理數，未經老師確認）的一致、非目標動作不會被算成達成、遮擋與低幀率時的行為。
// 不能證明的：動作品質判定的科學效度（沒有專家評分可比；和動作捕捉比過的只有深蹲、弓箭步的角度，見 AUDIT.md 第 58 節），也不代表高中生的課堂表現。
// 注意：這些影片也用來調整辨識條件，不是獨立的測試資料。
import { describe, expect, it } from 'vitest';
import { hasDump, loadDump, replay, type ReplayOptions } from './fixtures/replayPose';
import { gradeSet } from './grade';
import { usesImagePosition } from './metrics';
import { normalizeAction, type ActionDef } from './schema';

const ALL = import.meta.glob('../actions/*.json', { eager: true, import: 'default' }) as Record<string, ActionDef>;
const act = (id: string) => normalizeAction(ALL[`../actions/${id}.json`]);
const run = (file: string, id: string, o: ReplayOptions = {}) => { const d = loadDump(file), a = act(id); return replay(d, a, { ...(a.needs?.calibration ? { pxPerHeight: d.h * 0.7 } : {}), ...o }); };
const real = (file: string) => it.skipIf(!hasDump(file));

/** 這台電腦上有關鍵點的影片（保留測試集 ho_ 除外） */
const poseFiles = (): string[] => Object.keys(import.meta.glob('../../dev/poses/*.json.gz', { eager: false })).map((f) => f.split('/').pop()!.replace(/\.json\.gz$/, '')).filter((f) => !f.includes('rerun') && !f.startsWith('ho_'));

describe('次數：和逐格數的比', () => {
  // [檔案, 動作, 逐格數的次數, 系統有效辨識, 說明]
  it.skipIf(!hasDump('kb_goblet_squat.webm')).each([
    ['kb_goblet_squat.webm', 'squat', 2, 2, ''], ['kb_racked_squat.webm', 'squat', 5, 5, ''], ['kb_racked_squats_side.webm', 'squat', 5, 5, '側面'],
    ['squat_demo_side.webm', 'squat', 2, 2, ''], ['cdc_half_squat.webm', 'squat', 2, 2, '第 3 次被影片剪接切斷，不算在內'], ['squat_frontal_raise.webm', 'squat', 6, 6, '10.8 秒甩壺鈴不算（3.0.0 以前會多算一次）'], ['pushups_interval.webm', 'pushup', 5, 5, ''],
  ])('%s（%s）逐格數 %d 次 → 系統 %d 次 %s', (file, id, _truth, want) => {
    if (!hasDump(file)) return;
    expect(run(file, id).last!.counts.recognized).toBe(want);
  });

  it.skipIf(!hasDump('kb_goblet_squat.webm')).each([1, 2, 3])('深蹲、伏地挺身：每 %d 幀取一幀（約 30／15／10 FPS），次數相同', (every) => {
    expect(run('kb_goblet_squat.webm', 'squat', { every }).last!.counts).toMatchObject({ recognized: 2, achieved: 2 });
    expect(run('kb_racked_squat.webm', 'squat', { every }).last!.counts.recognized).toBe(5);
    if (hasDump('pushups_interval.webm')) expect(run('pushups_interval.webm', 'pushup', { every }).last!.counts).toMatchObject({ recognized: 5, achieved: 5 });
  });
});

describe('照看得到的判，看不到的不猜', () => {
  real('kb_racked_squats_side.webm')('側面拍的深蹲：看不到兩邊膝蓋，照看得到的前傾和深度判，膝蓋對齊列為沒評到、不糾正', () => {
    const r = run('kb_racked_squats_side.webm', 'squat');
    expect(r.last!.counts).toMatchObject({ recognized: 5, achieved: 5, improve: 0, undetermined: 0 });
    for (const e of r.events) if (e.type === 'rep') expect(e.skipped).toContain('knee_valgus');
    expect(r.events.filter((e) => e.type === 'violation')).toEqual([]);
  });

  real('kb_goblet_squat.webm')('遮擋：第二下時兩條小腿被擋住 → 那一下不會被說成達成或待改善', () => {
    const r = run('kb_goblet_squat.webm', 'squat', { hide: { from: 15, to: 23, points: ['left_knee', 'right_knee', 'left_ankle', 'right_ankle'] } });
    expect(r.last!.counts).toMatchObject({ achieved: 1, improve: 0 });
    expect(r.events.filter((e) => e.type === 'violation')).toEqual([]);
  });

  real('kb_goblet_squat.webm')('遮擋：只擋住一條腿 → 次數照算，左右對稱與膝蓋對齊不評', () => {
    const r = run('kb_goblet_squat.webm', 'squat', { hide: { from: 0, to: 99, points: ['left_knee', 'left_ankle'] } });
    expect(r.last!.counts).toMatchObject({ recognized: 2, improve: 0 });
    for (const e of r.events) if (e.type === 'rep') expect(e.skipped).toEqual(expect.arrayContaining(['knee_valgus', 'asymmetry']));
  });
});

describe('非目標動作：不會被算成「已達成」', () => {
  const NEG: [string, string, string][] = [
    ['bb_dribbling.webm', 'squat', '運球教學、多人入鏡、走動'], ['relay_evd_001.webm', 'squat', '接力跑、多人'], ['burpee.webm', 'squat', '波比跳'], ['bsb_ryu_480p.webm', 'squat', '投球'],
    ['pushups_interval.webm', 'squat', '伏地挺身'], ['kb_racked_squat.webm', 'lunge', '深蹲'], ['burpee.webm', 'lunge', '波比跳'], ['kb_racked_squat.webm', 'pushup', '深蹲'],
    ['relay_evd_001.webm', 'pushup', '接力跑'], ['kb_racked_squat.webm', 'volleyball_bump', '深蹲'], ['relay_evd_001.webm', 'volleyball_bump', '接力跑'], ['pushups_interval.webm', 'volleyball_set', '伏地挺身'],
    ['kb_goblet_squat.webm', 'basketball_shot', '深蹲'], ['kb_racked_squat.webm', 'bs_pitch', '深蹲'], ['relay_evd_001.webm', 'bs_pitch', '接力跑'], ['kb_racked_squat.webm', 'bd_overhead', '深蹲'], ['kb_goblet_squat.webm', 'vb_spike_jump', '深蹲'],
  ];
  it.skipIf(!hasDump('burpee.webm')).each(NEG)('%s 用「%s」判斷（實際是%s）', (file, id) => {
    if (!hasDump(file)) return;
    expect(run(file, id).last!.counts.achieved).toBe(0);
  });

  // 同一支投球影片：存的那份，加上評估 MediaPipe 1.3.0 時重播的 4 份（1.2.3、1.3.0 各兩輪，每次抓到的幀不同）。
  // 每份再用 6 種抽幀方式重跑（每 1／2／3 幀取一幀、從不同幀開始）。修正前 30 組裡有 16 組被算成 1–2 次深蹲。
  const PITCH_RUNS = ['bsb_ryu_480p.webm', ...['123a', '123b', '130', '130c'].map((r) => `bsb_ryu_480p.webm.rerun-${r}`)];
  const SAMPLING = [[1, 0], [2, 0], [2, 1], [3, 0], [3, 1], [3, 2]] as const;
  real('bsb_ryu_480p.webm')('投球：5 份關鍵點 × 6 種抽幀，深蹲都不算任何嘗試（投球時骨盆轉超過 90 度）', () => {
    for (const f of PITCH_RUNS) if (hasDump(f)) for (const [every, offset] of SAMPLING) {
      expect(run(f, 'squat', { every, offset }).last!.counts.attempts, `${f} 每 ${every} 幀取第 ${offset} 幀`).toBe(0);
    }
  });
  real('relay_evd_001.webm')('接力跑、走動的人：深蹲不算任何嘗試', () => expect(run('relay_evd_001.webm', 'squat').last!.counts.attempts).toBe(0));
  real('burpee.webm')('波比跳：深蹲不算任何嘗試，也不給任何糾正', () => {
    const r = run('burpee.webm', 'squat');
    expect(r.last!.counts.attempts).toBe(0);
    expect(r.events.some((e) => e.type === 'violation')).toBe(false);
  });
  real('bb_dribbling.webm')('多人入鏡：追蹤對象換人時有偵測到', () => expect(run('bb_dribbling.webm', 'squat').switches).toBeGreaterThan(0));
  real('kb_racked_squat.webm')('只有一個人時不會誤判換人', () => {
    for (const f of ['kb_goblet_squat.webm', 'kb_racked_squat.webm', 'squat_demo_side.webm', 'pushups_interval.webm', 'burpee.webm']) if (hasDump(f)) expect(run(f, 'squat').switches, f).toBe(0);
  });
});

describe('投球：品質不標準不會讓一次投球消失', () => {
  real('bsb_ryu_480p.webm')('真實投球 2 次都有辨識；看得到的項目不夠時品質是無法判定', () => {
    expect(run('bsb_ryu_480p.webm', 'bs_pitch', { hand: 'left' }).last!.counts).toMatchObject({ attempts: 2, recognized: 2 });
  });
  real('bsb_ryu_480p.webm')('已知限制：每秒只分析約 14 張時會漏掉投球（needs.minFps 會提醒老師）', () => {
    expect(act('bs_pitch').needs?.minFps).toBe(20);
    expect(run('bsb_ryu_480p.webm', 'bs_pitch', { hand: 'left', every: 2 }).last!.counts.recognized).toBeLessThan(2);
  });
});

describe('鏡頭移動、慣用手、很低的幀率', () => {
  real('kb_goblet_squat.webm')('手持鏡頭慢慢平移：偵測到鏡頭在動時，深蹲次數與判定照常；沒有偵測的話每一下都會被當成走動而漏掉', () => {
    for (const pan of [0.05, -0.1]) {
      expect(run('kb_goblet_squat.webm', 'squat', { pan }).last!.counts.attempts, '沒有偵測（v0.2 的行為）').toBe(0);
      expect(run('kb_goblet_squat.webm', 'squat', { pan, guard: true }).last!.counts).toMatchObject({ recognized: 2, achieved: 2 });
      expect(run('kb_racked_squat.webm', 'squat', { pan, guard: true }).last!.counts.recognized).toBe(5);
    }
  });
  it('用到畫面位置的動作都會開鏡頭移動偵測', () => {
    expect(usesImagePosition(act('squat'))).toBe(true); expect(usesImagePosition(act('vb_spike_jump'))).toBe(true); expect(usesImagePosition(act('plank'))).toBe(false);
    for (const a of Object.values(ALL)) if (/"(imgX|elev|xpos)"/.test(JSON.stringify(a.metrics))) expect(usesImagePosition(a), a.id).toBe(true);
  });
  real('kb_goblet_squat.webm')('小幅晃動（畫面寬的 1%）、每秒只分析 5 張：深蹲次數不變', () => { for (const o of [{ shake: 0.01 }, { every: 6 }]) expect(run('kb_goblet_squat.webm', 'squat', o).last!.counts).toMatchObject({ recognized: 2, achieved: 2 }); });
  real('bsb_ryu_480p.webm')('慣用手設錯：左投設成右手，抓不到真正的那 2 球，也不會說「已達成」（已知限制：仍可能冒出 1 次「待改善」，所以每位同學都要確認慣用手）', () => {
    const c = run('bsb_ryu_480p.webm', 'bs_pitch', { hand: 'right' }).last!.counts; expect(c.recognized).toBeLessThan(2); expect(c.achieved).toBe(0);
    for (const id of ['vb_serve_under', 'vb_serve_over', 'basketball_shot', 'bd_clear']) for (const hand of ['left', 'right'] as const) expect(run('bsb_ryu_480p.webm', id, { hand }).last!.counts.achieved, `${id} ${hand}`).toBe(0);
  });
});

describe('肩髖分離（轉肩／轉髖）', () => {
  // 唯一一支目標影片：Pexels 7746665，成人上半身左右轉與伸展，手持拍攝，腳不在畫面裡。
  // 2.5–4.1 秒有一次大轉身（看影片：肩膀幾乎轉到側面、骨盆也明顯跟著轉），其他時間是手臂伸展、繞圈。
  real('pxs_twist_7746665.mp4')('大轉身算 1 次嘗試；看不到腳無法確認是站著不動，列為無法判定，不說達成', () => {
    for (const id of ['twist_shoulders', 'twist_hips']) {
      const r = run('pxs_twist_7746665.mp4', id);
      expect(r.last!.counts, id).toMatchObject({ attempts: 1, recognized: 0, achieved: 0, undetermined: 1 });
      const e = r.events.find((x) => x.type === 'partial') as { t: number; features: Record<string, number> } | undefined;
      expect(e && e.t / 1000 - 1, id).toBeGreaterThan(3.5); expect(e!.t / 1000 - 1, id).toBeLessThan(4.6);
      // 量到的和看影片的印象一致：分離不到 30 度，骨盆／肩膀都跟著轉了很多（整個人轉身）
      expect(e!.features.sep_peak, id).toBeLessThan(30);
      expect(e!.features[id === 'twist_shoulders' ? 'hip_peak' : 'sh_peak'], id).toBeGreaterThan(30);
    }
  });
  it('非目標動作（其他影片裡有的）：不會被說成「已達成」；被算成一下的都是整個人轉身（待改善）', () => {
    const files = Object.keys(import.meta.glob('../../dev/poses/*.json.gz', { eager: false })).map((f) => f.split('/').pop()!.replace(/\.json\.gz$/, ''))
      .filter((f) => !f.includes('rerun') && !f.startsWith('pxs_twist'));
    expect(files.length).toBeGreaterThan(10);
    // 2026-12-21 新加的影片（籃球防守、起跑等）：只檢查「不會說達成」，不算進下面的上限（上限是 12-14 那 44 支定的）
    const added = /^(pxs_(plank|lunge|pushup|bbdef|start|vb)_|tt_topspin|bbshot_|start_)|@/;
    let shoulders = 0, hips = 0;
    for (const f of files) {
      if (!hasDump(f)) continue;
      const a = run(f, 'twist_shoulders').last!.counts, b = run(f, 'twist_hips').last!.counts;
      expect(a.achieved, f).toBe(0); expect(b.achieved, f).toBe(0);
      if (!added.test(f)) { shoulders += a.recognized; hips += b.recognized; }
    }
    // 2026-12-14 在 44 支影片上：轉肩 3 次、轉髖 5 次，全部是待改善。變多就是辨識條件變鬆了。
    // 2026-12-21 新的 43 支：籃球一對一（pxs_bbdef_8834659）轉肩 1 次、跨欄起跑（start_hurdles_1）轉髖 1 次，都是待改善
    // 2026-12-25 裁切出來的（檔名有 @）：桌球教學 tt_lesson_ko 轉肩 2 次、轉髖 2 次，羽球 8053487 轉髖 1 次，都是待改善
    expect(shoulders).toBeLessThanOrEqual(3); expect(hips).toBeLessThanOrEqual(5);
  }, 180_000);
});

describe('原地跳高：從站直算起的髖部高度', () => {
  // 陸軍示範（一位成人，正面，每秒 30 張）：影片裡是跳完才站直，所以把那兩段倒著播，變成「站直 → 跳 → 落地」。
  // 倒著播的是真人的關鍵點和真的雜訊，但蹲下和落地的樣子對調了，所以只驗證高度，不驗證動作的對錯。
  const back = (f: string, from: number, to: number) => {
    const d = loadDump(f);
    const fr = d.frames.filter((x) => x[0] >= from && x[0] <= to).map((x) => [to - x[0], ...x.slice(1)]).reverse();
    const z = fr[fr.length - 1];
    for (let i = 1; i <= 36; i++) fr.push([z[0] + i * 33.4, ...z.slice(1)]); // 片段在落地後太早結束：最後一格停住，讓評量收得完
    return { ...d, frames: fr };
  };
  real('army_squat_jump.webm')('同一下，每秒 30／15／10 張、取不同的張：高度差不到 0.01 個身高（約 1.5 公分）', () => {
    for (const [from, to, want] of [[17_400, 23_300, 0.2], [27_900, 33_800, 0.183]] as const) {
      const got: number[] = [];
      for (const [every, offset] of [[1, 0], [2, 0], [2, 1], [3, 0], [3, 1], [3, 2]]) {
        const r = replay(back('army_squat_jump.webm', from, to), act('vertical_jump'), { every, offset });
        expect(r.calibrated).toBe(true);
        const e = r.events.filter((x) => x.type === 'rep');
        expect(e, `每 ${every} 張取一張`).toHaveLength(1);
        if (e[0].type === 'rep') got.push(e[0].features.jump!);
      }
      expect(Math.max(...got) - Math.min(...got)).toBeLessThan(0.01);
      for (const v of got) expect(Math.abs(v - want)).toBeLessThan(0.01);
    }
  });

  real('burpee.webm')('沒有先站直不動（波比跳、投籃、上籃…）：不給高度、不算次數', () => {
    // 慢動作的扣球影片（pxs_spike_*）不放：放慢 4 倍後，「不動 0.3 秒」沒有意義，而且那真的是一次跳躍
    const files = ['burpee.webm', 'bbshot_s001.webm', 'bbshot_s004.webm', 'pxs_layup_5192157.mp4', 'bsb_olmos_480p.webm', 'bsb_ryu_480p.webm', 'bsb_wjohnson.webm', 'relay_evd_001.webm', 'kb_goblet_squat.webm', 'lunge_forward.webm', 'pxs_bbdef_6249627.mp4'];
    for (const f of files) if (hasDump(f)) expect(run(f, 'vertical_jump', { pxPerHeight: loadDump(f).h * 0.6 }).events.filter((e) => e.type === 'rep').length, f).toBe(0);
  });
});

describe('評等 A／B／C：真人影片', () => {
  // 只證明等第和「已達成／待改善／無法判定」一致、規則照寫的算；沒有老師打的等第可比，不代表等第正確。
  real('pushups_interval.webm')('伏地挺身 5 下都做到 → 5 個 A，這組 A', () => {
    const r = run('pushups_interval.webm', 'pushup').last!;
    expect(r.grades).toEqual({ A: 5, B: 0, C: 0 });
    expect(gradeSet(r.grades, r.counts.attempts).grade).toBe('A');
  });

  real('navy_plank.webm')('棒式：塌腰（安全）的那幾秒是 C，一半以上是 C → 這組 C', () => {
    const { last, events } = run('navy_plank.webm', 'plank');
    const sag = events.filter((e) => (e.type === 'rep' || e.type === 'partial') && e.failed.includes('hip_sag') && e.verdict !== 'undetermined');
    expect(sag.length).toBeGreaterThan(0);
    for (const e of sag) expect((e as { grade: string | null }).grade).toBe('C');
    expect(gradeSet(last!.grades, last!.counts.attempts).grade).toBe('C');
  });

  real('kb_racked_squats_side.webm')('側面拍的深蹲：看得到的前傾和深度都做到 → A（膝蓋對齊沒評到，畫面上會另外寫）', () => {
    const r = run('kb_racked_squats_side.webm', 'squat').last!;
    expect(r.grades).toEqual({ A: 5, B: 0, C: 0 });
    expect(gradeSet(r.grades, r.counts.attempts)).toMatchObject({ grade: 'A' });
  });
});

describe('2026-12-21 新影片（成人、Pexels／Commons；次數由 AI 助理看逐格圖數，未經老師確認）', () => {
  // 拍攝條件符合的：次數和逐格數一致
  real('pxs_pushup_4945123.mp4')('伏地挺身，斜側面室內：逐格 8 下 → 8 下、都 A', () => {
    const r = run('pxs_pushup_4945123.mp4', 'pushup').last!;
    expect(r.counts.recognized).toBe(8);
    expect(r.grades).toEqual({ A: 8, B: 0, C: 0 });
  });
  real('pxs_pushup_4964650.mp4')('伏地挺身，正側面戶外：逐格 5 下 → 5 下（深度不夠 → B；縮圖太小，深度判得對不對沒辦法核對）', () => {
    const r = run('pxs_pushup_4964650.mp4', 'pushup').last!;
    expect(r.counts.recognized).toBe(5);
    expect(r.grades.C).toBe(0);
  });
  real('pxs_lunge_6525491.mp4')('弓箭步，正側面：從站姿開始、站回來的完整一下只有 1 下（開頭已經蹲著、結尾停在最低點）→ 1 下', () => {
    expect(run('pxs_lunge_6525491.mp4', 'lunge').last!.counts.recognized).toBe(1);
  });
  it.skipIf(!hasDump('pxs_pushup_4964651.mp4')).each(['pxs_pushup_4964651.mp4', 'pxs_pushup_8435123.mp4'])('伏地挺身，戶外 %s：逐格完整 3 下（結尾第 4 下沒做完）→ 3 下', (f) => {
    expect(run(f, 'pushup').last!.counts.recognized).toBe(3);
  });
  real('pxs_plank_6023273.mp4')('棒式，正側面：膝蓋離地之後身體一直線 → 每一秒都 A', () => {
    const r = run('pxs_plank_6023273.mp4', 'plank', { from: 1.5 }).last!;
    expect(r.grades.A).toBeGreaterThanOrEqual(7);
    expect(r.grades.B + r.grades.C).toBe(0);
    expect(gradeSet(r.grades, r.counts.attempts).grade).toBe('A');
  });
  real('pxs_plank_6286164.mp4')('棒式，正側面撐 19 秒、身體一直線 → 每一秒都 A', () => {
    const r = run('pxs_plank_6286164.mp4', 'plank').last!;
    expect(r.grades).toEqual({ A: 19, B: 0, C: 0 });
  });
  // 弓箭步 2.1.0：站回來看骨盆高度，不看膝角（站直時膝角常只量到 150–158 度，2.0.0 要超過 160 度，這兩支都是 0 下）
  it.skipIf(!hasDump('pxs_lunge_8233053.mp4')).each([['pxs_lunge_8233053.mp4', 2, '正面；第 3 下沒站回來'], ['pxs_lunge_31035743.mp4', 3, '斜前方；第 4 下沒站回來']] as const)('弓箭步 %s：逐格完整 %d 下（%s），每 1–4 幀取一幀都一樣', (f, n, _why) => {
    if (!hasDump(f)) return;
    for (const every of [1, 2, 3, 4]) expect(run(f, 'lunge', { every }).last!.counts.recognized, `每 ${every} 幀`).toBe(n);
  });
  real('pxs_lunge_8233162.mp4')('弓箭步：前後腳不收回來的原地弓箭步（逐格 2 下）不算，教學步驟寫「兩腳收回來站直才算一下」', () => {
    expect(run('pxs_lunge_8233162.mp4', 'lunge').last!.counts.recognized).toBe(0);
  });
  // 鏡頭從頭跟拍的影片：用網站自己的偵測程式（capture/cameraMotion.ts）跑出來的「鏡頭在動」時間。重播只有骨架、沒有背景，要另外給
  const MOVING: Record<string, [number, number][]> = { 'pxs_bs_5182917.mp4': [[0.48, 3.68], [4.72, 5.76], [6, 8.56], [8.8, 16], [16.32, 17]] };
  real('pxs_bs_5182917.mp4')('投球（鏡頭一直跟著動，人在畫面上小了一成）選成弓箭步：不會把變小看成膝蓋彎到 84 度', () => {
    const deep = (o: ReplayOptions) => run('pxs_bs_5182917.mp4', 'lunge', o).events.flatMap((e) => (e.type === 'rep' ? [e.features.knee_front_min] : []));
    expect(Math.min(...deep({}) as number[]), '不知道鏡頭在動時').toBeLessThan(90);
    expect(Math.min(...deep({ guard: MOVING['pxs_bs_5182917.mp4'] }) as number[])).toBeGreaterThan(100);
  });
  it('弓箭步的非目標影片：誤算不比 2.0.0 多（17 次，其中 2 次「已達成」，都是扣球助跑）', () => {
    const files = poseFiles().filter((f) => !f.includes('lunge'));
    let n = 0; const achieved: string[] = [];
    // 裁切出來的新影片（檔名有 @）不算進 17 次的上限：桌球教學 tt_lesson_ko 另外誤算 1 次，待改善
    for (const f of files) { if (!hasDump(f)) continue; const c = run(f, 'lunge', { guard: MOVING[f] }).last?.counts; n += f.includes('@') ? 0 : c?.recognized ?? 0; if (c?.achieved) achieved.push(f); }
    expect(n).toBeLessThanOrEqual(17);
    expect(achieved.filter((f) => !f.startsWith('pxs_spike'))).toEqual([]);
  }, 60_000);
  real('pxs_plank_6525496.mp4')('棒式，臀部明顯翹高（逐格圖看得出來）→ 臀部太高、每一秒 B，這組 B', () => {
    const { last, events } = run('pxs_plank_6525496.mp4', 'plank');
    expect(events.some((e) => e.type === 'rep' && e.failed.includes('hip_pike'))).toBe(true);
    expect(gradeSet(last!.grades, last!.counts.attempts).grade).toBe('B');
  });
  it.skipIf(!hasDump('pxs_vb_10350524.mp4')).each(['pxs_vb_10350524.mp4', 'pxs_vb_10350522.mp4'])('排球高手發球示範（黑底、全身）%s：1 次發球 → 1 次', (f) => {
    expect(run(f, 'vb_serve_over').last!.counts.recognized).toBe(1);
  });

  // 高手發球的 5 支都是站著發 1 次；6216953 擊球時後腳已經跟上來，拋球時才看得到前後站
  it.skipIf(!hasDump('pxs_vb_6216953.mp4')).each(([['pxs_vb_6216953.mp4', 1], ['pxs_vb_6216856.mp4', 1], ['pxs_vb_6217332.mp4', 2], ['pxs_vb_6217332.mp4', 3]] as const).filter(([f]) => hasDump(f)))('高手發球（慢動作、鏡頭會移動）%s 還原 %d 倍：逐格 1 次 → 1 次，不說兩腳沒有前後站；選錯慣用手不算', (f, slow) => {
    for (const every of [1, 2]) {
      const { last, events } = run(f, 'vb_serve_over', { every, slow });
      expect(last!.counts.recognized, `每 ${every} 幀`).toBe(1);
      expect(events.flatMap((e) => (e.type === 'rep' ? e.failed : [])), `每 ${every} 幀`).not.toContain('feet_square');
    }
    expect(run(f, 'vb_serve_over', { hand: 'left' }).last!.counts.attempts).toBe(0);
  });
  // 運球 2.1.1：門檻 0.04 時，第一支 21 下只算 19 下（另外 2 下手的幅度小）
  real('pxs_dribble_6070825.mp4')('運球，原地正面單手連續拍：逐格 21 下 → 21 下；每秒 12 張時少 1–3 下', () => {
    const n = (every: number, offset = 0) => run('pxs_dribble_6070825.mp4', 'bb_dribble', { hand: 'left', every, offset }).last!.counts.recognized;
    expect(n(1)).toBe(21);
    for (const offset of [0, 1]) expect(n(2, offset), `從第 ${offset} 幀`).toBeGreaterThanOrEqual(18);
    expect(run('pxs_dribble_6070825.mp4', 'bb_dribble', { hand: 'right' }).last!.counts.recognized, '選錯手').toBe(0);
  });
  real('mk_dribble_2272.mp4')('運球，側面邊走邊拍（慢動作）：逐格做完 11 下 → 11 下，彈到胸口會說「運球太高」', () => {
    const { last, events } = run('mk_dribble_2272.mp4', 'bb_dribble', { hand: 'left' });
    expect(last!.counts.recognized).toBe(11);
    expect(events.filter((e) => e.type === 'rep' && e.failed.includes('high_dribble')).length).toBe(11);
  });
  // 同一支影片，用網站本身的找法把球也錄下來：看得到球的那幾下，高度改用球量；次數只看手，不能因為看到球就變多或變少
  real('pxs_dribble_6070825.mp4@drball')('運球，有球和只看手：次數一樣；看得到球的那幾下用球量高度', () => {
    for (const [f, hand] of [['pxs_dribble_6070825.mp4@drball', 'left'], ['pxs_dribble_6070825.mp4@drball', 'right'], ['pxs_dribble_6070829.mp4@drball', 'left'], ['pxs_dribble_6070829.mp4@drball', 'right']] as const) {
      if (!hasDump(f)) continue;
      const d = loadDump(f), o: ReplayOptions = { hand, pxPerHeight: d.h * 0.434 }, a = act('bb_dribble');
      const withBall = replay(d, a, o), handOnly = replay({ ...d, balls: undefined }, a, o);
      expect(withBall.last!.counts.recognized, `${f} ${hand}`).toBe(handOnly.last!.counts.recognized);
    }
    const reps = run('pxs_dribble_6070825.mp4@drball', 'bb_dribble', { hand: 'left', pxPerHeight: loadDump('pxs_dribble_6070825.mp4@drball').h * 0.434 }).events.filter((e) => e.type === 'rep');
    expect(reps.length).toBe(10);
    expect(reps.filter((e) => (e as { sources?: Record<string, string> }).sources?.dribble_top === 'ball_top').length).toBeGreaterThanOrEqual(3);
  });
  // 桌球正手 2.1.0：以前看手有沒有橫過身體，斜著拍就數不到（6 下→0 下、4 下→3 下而且時間對不上）；改看手腕從最近的低點升高多少
  real('tt_cozza.webm')('桌球正手，從斜後方拍、和對手一來一往：逐格 6 下 → 6 下；張數減半也一樣', () => {
    const n = (o: ReplayOptions) => run('tt_cozza.webm', 'tt_forehand', { from: 0.6, to: 8.9, ...o }).last!.counts.recognized;
    expect([n({}), n({ every: 2 }), n({ every: 2, offset: 1 }), n({ hand: 'left' })]).toEqual([6, 6, 6, 0]);
  });
  real('pxs_tt_992596.mp4')('桌球正手，戶外側面、鏡頭慢慢移動：逐格 4 下（2.9、4.0、5.4、7.0 秒）→ 4 下', () => {
    const { last, events } = run('pxs_tt_992596.mp4', 'tt_forehand');
    expect(last!.counts.recognized).toBe(4);
    const at = events.flatMap((e) => (e.type === 'rep' ? [(e.t - 1000) / 1000] : []));
    [2.9, 4.0, 5.4, 7.0].forEach((t, i) => { expect(at[i]).toBeGreaterThan(t); expect(at[i]).toBeLessThan(t + 0.7); });
  });
  // 起跳扣球 2.0.2：2.0.1 量「手最快那一刻」，門檻 0.2 個身高，手臂伸直擊球也會被說太低
  real('pxs_spike_10350519.mp4')('起跳扣球，定點自拋自扣（慢動作約 2.3 倍）：逐格 1 次 → 1 次；手臂伸直，不說手太低', () => {
    const { last, events } = run('pxs_spike_10350519.mp4', 'vb_spike_jump', { slow: 2.3 });
    expect(last!.counts.recognized).toBe(1);
    expect(events.flatMap((e) => (e.type === 'rep' ? e.failed : []))).toEqual([]);
  });
  // 低手傳球 2.1.0：連續墊球時手臂不會放下來（最低 57–73 度），2.0.0 要先放到 45 度以下，這支是 0 下
  real('pxs_bump_6217270.mp4')('低手傳球，連續自我墊球（慢動作）：逐格 4 下，影片結束前做完 3 下 → 3 下；手臂打直、雙手併攏，不說做錯', () => {
    for (const slow of [2.5, 3, 3.3, 4]) for (const every of [1, 2]) {
      const { last, events } = run('pxs_bump_6217270.mp4', 'volleyball_bump', { slow, every }), why = `放慢 ${slow} 倍、每 ${every} 幀`;
      expect(last!.counts.recognized, why).toBe(3);
      expect(events.flatMap((e) => (e.type === 'rep' ? e.failed : [])), why).not.toContain('straight');
    }
  });
  it('低手傳球的非目標影片：最多誤算 1 次（2.0.0 是 25 次），沒有一次說「已達成」。已知問題：助跑時兩手一起往前擺，8 段裡有 4 段被算 1 次', () => {
    let n = 0, ok = 0;
    // 教學片裡真的低手傳球（@bp）不算誤判；2.2.0 起，正面拍的低手發球（@su2）會被算 2 次，已知問題
    if (hasDump('ia_vf.mp4@spA')) expect(['spA', 'spB', 'spC', 'spD', 'spE', 'spF', 'pauseX', 'jumpJ'].map((k) => run(`ia_vf.mp4@${k}`, 'volleyball_bump').last!.counts.recognized)).toEqual([1, 0, 1, 0, 1, 0, 1, 0]);
    for (const f of poseFiles()) { if (f.includes('bump') || f.includes('@bp') || f.startsWith('ia_vf') || f === 'ia_vbskills.mp4@su2') continue; const c = run(f, 'volleyball_bump').last?.counts; n += c?.recognized ?? 0; ok += c?.achieved ?? 0; }
    expect(n).toBeLessThanOrEqual(1);
    expect(ok).toBe(0);
  }, 60_000);
  // 逐格量撐了幾秒（膝蓋離地到影片結束）。6023268 是已知問題：開頭跪著 2.4 秒也算進去
  it.skipIf(!hasDump('pxs_plank_7801972.mp4')).each([['6023273', 8.1, 1], ['6023258', 11.3, 1], ['6151146', 5.9, 1], ['6525496', 8, 1], ['7801972', 9, 1.1], ['6286164', 19.8, 1], ['6023268', 6.8, 2.3]] as const)('棒式 %s：逐格撐 %d 秒，系統的秒數差在 %d 秒內', (id, sec, tol) => {
    expect(Math.abs(run(`pxs_plank_${id}.mp4`, 'plank').last!.repCount - sec)).toBeLessThanOrEqual(tol);
  });
  real('pxs_lunge_8171292.mp4')('原地弓箭步（前後腳不收回來）→ 0 下；31035750 中間的深蹲會多算 1 下（已知問題）', () => {
    expect(run('pxs_lunge_8171292.mp4', 'lunge').last!.counts.recognized).toBe(0);
    expect(run('pxs_lunge_31035750.mp4', 'lunge').last!.counts.recognized).toBeLessThanOrEqual(1);
  });

  // 已知問題：先記錄現況（AUDIT 25）
  real('pxs_plank_6023268.mp4')('已知問題：棒式開頭 2 秒膝蓋跪著（逐格圖看得到）→ 系統照樣給 A（分不出膝蓋有沒有著地）', () => {
    expect(run('pxs_plank_6023268.mp4', 'plank', { to: 2.1 }).last!.grades).toEqual({ A: 2, B: 0, C: 0 });
  });
  it.skipIf(!hasDump('bbshot_s001.webm')).each(['bbshot_s001.webm', 'bbshot_s002.webm', 'bbshot_s003.webm', 'bbshot_s005.webm', 'bbshot_s006.webm', 'bbshot_s007.webm', 'bbshot_s008.webm', 'bbshot_s009.webm'])('籃球出手（研究用影片）%s：1 次 → 1 次', (f) => {
    expect(run(f, 'basketball_shot').last!.counts.recognized).toBe(1);
  });
  // 投籃是先蹲、手才往上：s005 的膝蓋最彎約 106 度，發生在手舉起來之前。以前只從手舉起來才開始看，量到 169 度、說「沒有屈膝」
  real('bbshot_s005.webm')('籃球出手（研究用影片）s005：有蹲就不說「沒有屈膝」', () => {
    const e = run('bbshot_s005.webm', 'basketball_shot').events.find((q) => q.type === 'rep');
    expect(e?.type === 'rep' && e.features.knee_min).toBeLessThan(120);
    expect(e?.type === 'rep' && e.failed).not.toContain('knee_dip');
  });
});

describe('2026-12-25 減少「實驗中」用的影片（成人；次數與秒數由 AI 助理看逐格圖數，未經老師確認）', () => {
  // 檔名後面的 @：只裁出畫面裡那一個人再算關鍵點
  const euro = 'bd_euro23_wankdorf.webm';
  // 逐格看到的「蹲低準備」：長度（秒）、從第幾秒開始。站著、走路的那幾秒都不能算進去
  it.skipIf(!hasDump(`${euro}@rb1`)).each([
    [`${euro}@rb1`, 'left', 2.8, 42.9], [`${euro}@rb2`, 'left', 4.3, 85.5], [`${euro}@rb3`, 'left', 3.1, 15.1],
    [`${euro}@rc1`, 'right', 5.1, 85.7], [`${euro}@rc2`, 'right', 3.5, 15.1], ['pxs_bd_8053487.mp4@p1', 'right', 1.3, 8.45],
  ] as const)('羽球準備姿勢 %s（%s 手）：逐格約 %d 秒，系統少 0.5 秒到多 1.5 秒；取一半的張數也一樣', (f, hand, sec, begin) => {
    for (const every of [1, 2]) {
      const r = run(f, 'bd_ready', { hand, every, from: f.endsWith('@rb1') ? 40.4 : undefined });
      if (process.env.SHOW) console.log('\n@', f, every, sec, r.last!.holdSeconds.toFixed(1));
      // 多算的是接著跨步救球、揮拍前蹲一下、兩腳張開站著的時候
      expect(r.last!.holdSeconds - sec, `每 ${every} 幀`).toBeGreaterThan(-0.5);
      expect(r.last!.holdSeconds - sec, `每 ${every} 幀`).toBeLessThan(1.5);
      const first = r.events.find((e) => e.type === 'rep')!;
      // 最多早 0.8 秒開始算：rb3 蹲下去之前，兩腳已經張開站著
      if (f.startsWith(euro)) expect((first.t - 1000) / 1000, '蹲下去之前不算').toBeGreaterThan(begin - 0.8);
    }
  });
  real('pxs_bd_8053487.mp4')('羽球準備姿勢：前 5 秒站著、拍子垂著 → 一秒都不算', () => {
    expect(run('pxs_bd_8053487.mp4', 'bd_ready', { to: 5 }).last!.counts.attempts).toBe(0);
  });

  // 起跑：影片裡沒有 App 的嗶聲，口令時間由測試指定；只核對「離地的時間」，不是真的反應時間
  const starts = [
    { f: 'start_wide_s001.webm@side', slow: 1, h: 0.61, marks: 4.6, set: 5.8, off: 7.53, signal: 7.3, to: 7.94, within: 0.07 },
    { f: 'start_wide_s002.webm@side', slow: 1, h: 0.61, marks: 4.6, set: 6.3, off: 7.8, signal: 7.55, to: 8.21, within: 0.11 },
    { f: 'mk_start_32800.mp4', slow: 2, h: 1.36, marks: 3.6, set: 5.0, off: 7.25, signal: 6.9, to: 8.1, within: 0.03 },
  ];
  it.skipIf(!hasDump(starts[0].f)).each(starts)('蹲踞式起跑 $f：口令換 4 種時間、張數減半，都辨識到 1 次；不會冤枉人搶跑', ({ f, slow, h, marks, set, off, signal, to, within }) => {
    for (const every of [1, 2]) for (const ds of [0, -0.1, -0.2, 0.05]) {
      const r = run(f, 'track_crouch_start', { slow, from: marks, to, every, tail: 2.5, pxPerHeight: loadDump(f).h * h, start: { marks, set, signal: signal + ds } });
      const e = r.events.find((x) => x.type === 'rep'), name = `每 ${every} 幀、口令 ${ds}`;
      expect(r.last!.counts.attempts, name).toBe(1);
      expect(e?.type === 'rep' && e.failed, name).not.toContain('too_fast');
      if (e?.type === 'rep' && e.verdict !== 'undetermined') expect(Math.abs(e.features.reaction! - (off - signal - ds) / slow), name).toBeLessThanOrEqual(within);
    }
  });

  // 上籃：單腳起跳的兩支（同一批示範）。雙腳起跳的 s006 數不到，頭上投籃和勾射也會被算成上籃
  it.skipIf(!hasDump('bbshot_s003.webm')).each(['bbshot_s003.webm', 'bbshot_s008.webm'])('上籃（單腳起跳）%s：1 次 → 1 次，身高比例差一點、張數減半也一樣', (f) => {
    for (const every of [1, 2]) for (const h of [0.3, 0.4, 0.5, 0.6]) expect(run(f, 'bb_layup', { every, pxPerHeight: loadDump(f).h * h }).last!.counts.attempts, `每 ${every} 幀、比例 ${h}`).toBe(1);
  });
  // 放慢倍數用騰空時髖部的拋物線估（重力 9.81、身高 1.75–1.95 公尺），身高比例從骨架量，都不是挑數得到的數字
  it.skipIf(!hasDump('mk_2288.mp4@a')).each([['mk_2288.mp4@a', 'right', [8.1, 8.3, 8.5], [0.5, 0.53, 0.55]], ['mk_44447.mp4@a', 'left', [1.6, 1.7], [0.45, 0.5, 0.55]]] as const)('上籃（另外兩個人）%s（%s 手）：1 次 → 1 次，不會說同手同腳', (f, hand, slows, hs) => {
    for (const every of [1, 2]) for (const slow of slows) for (const h of hs) {
      const r = run(f, 'bb_layup', { hand, slow, every, pxPerHeight: loadDump(f).h * h }), e = r.events.find((x) => x.type === 'rep'), name = `每 ${every} 幀、放慢 ${slow}、比例 ${h}`;
      if (process.env.SHOW) console.log('\n@', f, name, r.last!.counts.attempts, e?.type === 'rep' ? `${e.verdict} ${e.failed}` : '');
      expect(r.last!.counts.attempts, name).toBe(1);
      expect(e?.type === 'rep' && e.failed, name).not.toContain('same_hand_foot'); // 兩個人都是雙腳起跳
    }
  });
  it.skipIf(!hasDump('mk_44445.mp4@a')).each([['mk_44445.mp4@a', 0.41], ['mk_44448.mp4@a', 0.52]] as const)('已知問題：從背後拍的上籃 %s，手被身體擋住 → 不判定，也不會把跑步的一步說成做對', (f, h) => {
    const r = run(f, 'bb_layup', { slow: 1.7, pxPerHeight: loadDump(f).h * h });
    expect(r.last!.counts.recognized).toBe(0);
  });

  // 逐格看到的防守站姿：#67 正面 0–3.4 秒（之後轉成側面，兩腳前後重疊，不算）；#75 2.3–4.15 秒（2.8 秒以前腿被擋住）
  it.skipIf(!hasDump('mk_44462.mp4@d')).each([['mk_44462.mp4@d', 0, 3.4], ['mk_44465.mp4@d', 1.6, 1.85]] as const)('防守站姿 %s（從 %d 秒）：逐格約 %d 秒，系統少 0.5 秒到多 0.5 秒；取一半的張數也一樣', (f, from, sec) => {
    for (const every of [1, 2]) {
      const r = run(f, 'basketball_defense', { from, every });
      if (process.env.SHOW) console.log('\n@', f, every, sec, r.last!.holdSeconds.toFixed(1), r.events.map((e) => e.type === 'rep' ? e.failed.join('+') : '').join(' '));
      expect(Math.abs(r.last!.holdSeconds - sec), `每 ${every} 幀`).toBeLessThan(0.5);
      for (const e of r.events) if (e.type === 'rep') expect(e.failed, '腳張開、膝蓋沒有往內靠').not.toContain('valgus');
    }
  });
  it.skipIf(!hasDump(`${euro}@rb1`)).each([[`${euro}@rb1`, 38, 42.6], [`${euro}@rb2`, 80, 85.4], [`${euro}@rb3`, 11, 14.8], [`${euro}@rc1`, 80, 85.6], ['pxs_bd_8053487.mp4', 0, 5]] as const)('防守站姿：站著、走路（%s 的 %d–%d 秒）→ 一次都不算', (f, from, to) => {
    const r = run(f, 'basketball_defense', { from, to });
    expect(r.last!.counts.attempts).toBe(0); expect(r.last!.holdSeconds).toBeLessThan(1);
  });

  real('bbshot_s006.webm')('已知問題：雙腳起跳的上籃（s006）數不到', () => {
    expect(run('bbshot_s006.webm', 'bb_layup', { pxPerHeight: loadDump('bbshot_s006.webm').h * 0.5 }).last!.counts.attempts).toBe(0);
  });
});

describe('2026-12-25 教學影片（成人；次數由 AI 助理先看逐格圖數好，再和系統比，未經老師確認）', () => {
  const FRAMES = [[1, 0], [2, 0], [2, 1], [3, 0], [3, 1], [3, 2]] as const;
  const times = (r: ReturnType<typeof replay>) => r.events.flatMap((e) => (e.type === 'rep' ? [(e.t - 1000) / 1000] : []));

  // 高遠球、切球與殺球 3.0.0（同一套量法）：門檻看著 BadminSense 4 位球員的影片訂，那些影片不放進專案，結果寫在 AUDIT.md 58。
  // 轉肩選 45 度而不是 60 度的時候也看過下面這幾支，所以這裡不是獨立驗證
  describe.each(['bd_clear', 'bd_overhead'])('過頭揮拍（%s）', (id) => {
    const waits = ['ra1', 'ra2', 'rb1', 'rb2', 'rb3', 'rc1', 'rc2'].map((k) => `bd_euro23_wankdorf.webm@${k}`);
    real('ia_bdfund.mp4@cl1')('教練從斜前方示範，逐格在 325.1、328.1 秒揮拍 → 剛好 2 次，沒有多算；張數減到一半、三分之一也一樣', () => {
      for (const [every, offset] of FRAMES) {
        const at = times(run('ia_bdfund.mp4@cl1', id, { every, offset })), name = `每 ${every} 幀、從第 ${offset} 幀`;
        expect(at, name).toHaveLength(2);
        [325.1, 328.1].forEach((t, i) => { expect(at[i], name).toBeGreaterThan(t); expect(at[i], name).toBeLessThan(t + 1); });
      }
    });
    real('pxs_bd_8053487.mp4@p1')('場上那 1 次：全程正面站著、只用手臂打，肩膀沒有轉 → 不算次數，但是有說少了什麼', () => {
      for (const every of [1, 2]) {
        const ev = run('pxs_bd_8053487.mp4@p1', id, { every }).events;
        expect(ev.filter((e) => e.type === 'rep')).toHaveLength(0);
        expect(ev.filter((e) => e.type === 'partial')).toEqual([expect.objectContaining({ lacking: ['肩膀有轉動'], verdict: 'improve' })]);
      }
    });
    real('ia_bdfund.mp4@cl2')('已知問題：同一位教練從背後拍，揮拍 6 次只數到 1 次（手和臉被身體擋住）', () => {
      expect(run('ia_bdfund.mp4@cl2', id).last!.counts.recognized).toBe(1);
    });
    // 逐格看到球拍揮到最高的時間（秒）。m1 是肩膀高度的平抽，不是過頭揮拍
    const strokes = { m1: [], m2: [75.08], m3: [95.05], w1: [4.04], w2: [20.8], f1: [86, 88.15] } as Record<string, number[]>, seg = (k: string) => `bd_euro23_wankdorf.webm@${k}`;
    it.skipIf(!Object.keys(strokes).every((k) => hasDump(seg(k))))('比賽影片的 6 次過頭揮拍數對 5 次，平抽那 1 次不算；已知問題：m3 的骨架跳到後面的人，揮拍前就先算了（2.0.0 只數到 1 次）', () => {
      const at = Object.fromEntries(Object.keys(strokes).map((k) => [k, times(run(seg(k), id, { tail: 1.2 }))]));
      expect(at.m1).toEqual([]);
      const hit = Object.entries(strokes).flatMap(([k, ts]) => ts.filter((t) => at[k].some((x) => x > t && x < t + 1)).map(() => k));
      expect(hit).toEqual(['m2', 'w1', 'w2', 'f1', 'f1']);
    });
    it.skipIf(!waits.every(hasDump))('比賽中等球、走動的 7 段，另一位球員站著 → 一次都不算', () => {
      for (const f of [...waits, 'pxs_bd_8053487.mp4@p2']) expect(run(f, id).last!.counts.recognized, f).toBe(0);
    });
  });

  // 上手傳球 2.1.0：看「手往上推＋手肘張開」。2.0.0 要手放回身體旁邊才算下一下，連續自傳會全部黏成 1 下。規則就是看著這兩支影片改的
  // [檔案, 起, 迄, 逐格次數, 每張都看時系統的次數, 張數減半時最少幾次]
  it.skipIf(!hasDump('ia_vbdrills.mp4@setM')).each([
    ['ia_vbskills.mp4@se4', 220, 241.6, 3, 3, 3], ['ia_vbdrills.mp4@setM', 345.9, 357.1, 7, 7, 7], ['ia_vbdrills.mp4@setR', 345.9, 356.9, 7, 7, 6], ['ia_vbdrills.mp4@setL', 345.9, 353.2, 5, 5, 5],
    ['ia_vbskills.mp4@se2', 182, 206.9, 3, 3, 3], ['ia_vbskills.mp4@se3', 207.6, 219.7, 2, 2, 2], ['ia_vbskills.mp4@se1', 170, 181.7, 4, 3, 3], ['ia_vbdrills.mp4@set11', 349.6, 354.3, 3, 2, 1],
  ] as const)('上手傳球 %s（%d–%d 秒）：逐格 %d 下 → 系統 %d 下（張數減半時至少 %d 下），都不說手臂沒伸直、直臂接球', (f, from, to, truth, want, half) => {
    const { last, events } = run(f, 'volleyball_set', { from, to });
    expect(last!.counts.recognized).toBe(want);
    expect(events.flatMap((e) => (e.type === 'rep' ? e.failed : [])).filter((x) => x !== 'level')).toEqual([]);
    for (const offset of [0, 1]) {
      const n = run(f, 'volleyball_set', { from, to, every: 2, offset }).last!.counts.recognized;
      expect(n, `從第 ${offset} 幀`).toBeGreaterThanOrEqual(half);
      expect(n, `從第 ${offset} 幀`).toBeLessThanOrEqual(truth);
    }
  });
  it('上手傳球的非目標影片：誤算最多 26 次（2.0.0 是 35 次，那時少 8 段影片），最多的是籃球 10 次、低手傳球 5 次', () => {
    let n = 0;
    for (const f of poseFiles()) if (!/@(se\d|set|mixC|toss|wide)/.test(f)) n += run(f, 'volleyball_set').last?.counts.recognized ?? 0;
    expect(n).toBeLessThanOrEqual(26);
  }, 60_000);
  // 規則改完之後，拿 2020 年的兩支教學片核對（另外 2 位成人）：沒有通過，掛回「實驗中」。手一直舉在頭上、只輕輕推，只看身體分不出來
  // [檔案, 逐格的上手傳球次數, 系統的次數, 說明]
  it.skipIf(!hasDump('ia_pe.mp4@set3a')).each([
    ['ia_pe.mp4@set3a', 2, 1, ''], ['ia_pe.mp4@set3b', 5, 2, ''], ['ia_bp.mp4@setB', 5, 1, ''], ['ia_bp.mp4@mixC', 2, 3, '其中 1 次其實是低手傳球'],
    ['ia_pe.mp4@toss1a', 0, 1, '自己拋球再接住 1 次'], ['ia_pe.mp4@toss1b', 0, 2, '自己拋球再接住 2 次'], ['ia_pe.mp4@toss2a', 0, 1, '自己拋球再接住 1 次'], ['ia_pe.mp4@toss2b', 0, 1, '自己拋球再接住 2 次'],
  ] as const)('已知問題：上手傳球 %s，逐格 %d 次 → 系統 %d 次 %s', (f, _truth, want, _note) => {
    expect(run(f, 'volleyball_set').last!.counts.recognized).toBe(want);
  });

  // 低手傳球 2.2.0：第一次蹲得很低，前傾量到 71 度，2.1.0 的上限是 70 度
  real('ia_vbskills.mp4@bp4')('低手傳球，1962 年教學片（從斜前方、由上往下拍）：逐格 4 次 → 4 次，張數減半也一樣；手臂打直，不說手臂彎曲、手揮太高', () => {
    for (const [every, offset] of FRAMES.slice(0, 3)) {
      const { last, events } = run('ia_vbskills.mp4@bp4', 'volleyball_bump', { every, offset }), name = `每 ${every} 幀、從第 ${offset} 幀`;
      expect(last!.counts.recognized, name).toBe(4);
      expect(events.flatMap((e) => (e.type === 'rep' ? e.failed : [])), name).toEqual([]);
    }
  });
  real('ia_vbskills.mp4@bp3')('單手低手救球 3 次 → 不算低手傳球。已知問題：同一段另外 2 次雙手傳球，頭在畫面外，也沒有數到', () => {
    expect(run('ia_vbskills.mp4@bp3', 'volleyball_bump').last!.counts.recognized).toBe(0);
  });

  // 規則改完之後，拿 2020 年的教學片核對（另一位成人）
  real('ia_bp.mp4@bpA')('低手傳球，2020 年教學片：逐格連續 6 次 → 6 次都有找到，4 次算進去、2 次說看不清楚（身體轉向側面，遠的那隻手被擋住）', () => {
    expect(run('ia_bp.mp4@bpA', 'volleyball_bump').last!.counts).toMatchObject({ attempts: 6, recognized: 4 });
  });
  // 舉球高度 2.2.0：球是用網站本身的找法錄下來的（找球模型＋頭上方哪裡在動，docs/BALL.md），身高和 App 對位時一樣。
  // 規則和找球的做法就是看著這些影片調的，不是獨立驗證
  // f 檔案、h 身高佔畫面高、eye 逐格看到的碰球時間（秒）、miss 系統漏掉的是第幾次
  it.skipIf(!hasDump('ia_vbdrills.mp4@setMball')).each([
    { f: 'ia_vbdrills.mp4@setMball', h: 0.383, eye: [347.1, 348.4, 349.75, 351.05, 352.65, 354.2, 355.7], miss: [], why: '' },
    { f: 'ia_vbdrills.mp4@setRball', h: 0.432, eye: [346.3, 347.78, 349.25, 350.7, 352.25, 353.65, 355.25], miss: [1], why: '（影片開始後 0.4 秒，背景還沒認好）' },
    { f: 'ia_vbdrills.mp4@setLball', h: 0.413, eye: [346.7, 348.05, 349.4, 350.8, 352.2], miss: [5], why: '（影片結束時球還沒掉下來）' },
    { f: 'ia_vbdrills.mp4@set11ball', h: 0.469, eye: [350.22, 351.97, 353.83], miss: [1, 3], why: '（剛走進畫面；球還沒掉下來就走出畫面）' },
    { f: 'ia_pe.mp4@set3a', h: 0.528, eye: [106.65, 111.3], miss: [], why: '' },
    { f: 'ia_pe.mp4@set3b', h: 0.523, eye: [115.55, 116.55, 117.75, 119.45, 120.6], miss: [], why: '' },
    { f: 'ia_pe.mp4@wide3b', h: 0.523, eye: [115.55, 116.55, 117.75, 119.45, 120.6], miss: [], why: '（同一段，整張橫的畫面）' },
  ] as { f: string; h: number; eye: number[]; miss: number[]; why: string }[])('舉球高度 $f：逐格 $eye.length 次，漏掉第 $miss 次$why；張數減半、身高 ×0.92、×1.08 也一樣', ({ f, h, eye, miss }) => {
    if (!hasDump(f)) return;
    const want = eye.filter((_, i) => !miss.includes(i + 1));
    for (const [every, offset, k] of [[1, 0, 1], [2, 0, 1], [2, 1, 1], [1, 0, 0.92], [1, 0, 1.08]] as const) {
      const r = run(f, 'vb_set_height', { every, offset, pxPerHeight: loadDump(f).h * h * k }), at = times(r), name = `每 ${every} 幀、從第 ${offset} 幀、身高 ×${k}`;
      expect(r.last!.counts.recognized, name).toBe(want.length);
      // 切出來的時間是球開始往下掉（或 1.8 秒到了）
      want.forEach((t, i) => { expect(at[i], name).toBeGreaterThan(t); expect(at[i], name).toBeLessThan(t + 2); });
    }
  });
  it.skipIf(!hasDump('ia_pe.mp4@toss1a')).each([
    ['ia_pe.mp4@toss1a', 0.514, '自己拋球再接住 1 次'], ['ia_pe.mp4@toss1b', 0.52, '自己拋球再接住 2 次'], ['ia_pe.mp4@toss2a', 0.529, '自己拋球再接住 1 次'], ['ia_pe.mp4@toss2b', 0.498, '自己拋球再接住 2 次'],
    ['ia_bp.mp4@bpA', 0.347, '低手傳球 6 次'], ['ia_bp.mp4@setB', 0.44, '已知問題：舉球 5 次，但鏡頭一直慢慢移動，找不到球'], ['ia_bp.mp4@mixC', 0.396, '已知問題：舉球 2 次，鏡頭同樣在移動'],
  ] as const)('舉球高度 %s（身高佔畫面 %d）：%s → 0 次', (f, h, _why) => {
    for (const [every, offset, k] of [[1, 0, 1], [2, 0, 1], [2, 1, 1], [1, 0, 0.92], [1, 0, 1.08]] as const)
      expect(run(f, 'vb_set_height', { every, offset, pxPerHeight: loadDump(f).h * h * k }).last!.counts.recognized, `每 ${every} 幀、從第 ${offset} 幀、身高 ×${k}`).toBe(0);
  });

  real('ia_bp.mp4@mixC')('已知問題：一下低手、一下上手輪流做，2 次低手都沒有數到', () => {
    expect(run('ia_bp.mp4@mixC', 'volleyball_bump').last!.counts.recognized).toBe(0);
  });

  // 低手發球 2.1.0：只有一個真人，還是「實驗中」
  real('ia_vbskills.mp4@su1')('低手發球，側面：逐格 2 次（81.3、88.3 秒擊球）→ 2 次。已知問題：張數減半只剩 1 次（揮臂最快的那一瞬間沒拍到，速度量得太低）', () => {
    const at = times(run('ia_vbskills.mp4@su1', 'vb_serve_under'));
    expect(at).toHaveLength(2);
    [81.3, 88.3].forEach((t, i) => { expect(at[i]).toBeGreaterThan(t); expect(at[i]).toBeLessThan(t + 1.5); });
    for (const offset of [0, 1]) expect(run('ia_vbskills.mp4@su1', 'vb_serve_under', { every: 2, offset }).last!.counts.recognized).toBe(1);
  });
  // 攻擊步伐（側面）2.1.0：踏步改看「腳停住沒有」。鏡頭固定的影片只有這一支、一個人，還是「實驗中」
  // [片段, 逐格看到的第 1、2、3 步和起跳（秒）]
  it.skipIf(!hasDump('ia_vf.mp4@spA')).each([
    ['spA', [168.57, 169.15, 169.4, 169.72]], ['spB', [192.83, 193.3, 193.52, 193.77]], ['spC', [198.88, 199.35, 199.57, 199.8]],
    ['spD', [284.1, 284.57, 284.77, 285.1]], ['spE', [290.17, 290.65, 290.9, 291.12]], ['spF', [297.47, 298.07, 298.28, 298.6]],
  ] as const)('攻擊步伐（側面）%s：逐格 3 步、起跳 1 次 → 1 次、3 步；張數減半也一樣', (k, eye) => {
    const f = `ia_vf.mp4@${k}`;
    for (const [every, offset] of FRAMES.slice(0, 3)) {
      const reps = run(f, 'vb_approach_side', { every, offset, pxPerHeight: loadDump(f).h * 0.6 }).events.flatMap((e) => (e.type === 'rep' ? [e] : [])), name = `每 ${every} 幀、從第 ${offset} 幀`;
      expect(reps, name).toHaveLength(1);
      expect((reps[0].t - 1000) / 1000, name).toBeGreaterThan(eye[3]); expect((reps[0].t - 1000) / 1000, name).toBeLessThan(eye[3] + 1.3);
      expect(reps[0].features?.steps, name).toBe(3);
    }
  });
  it.skipIf(!hasDump('ia_vf.mp4@pauseX')).each(['pauseX', 'jumpJ'])('停在蹲姿再跳、站著直接跳（%s）→ 不算攻擊步伐', (k) => {
    for (const [every, offset] of FRAMES.slice(0, 3)) expect(run(`ia_vf.mp4@${k}`, 'vb_approach_side', { every, offset, pxPerHeight: loadDump(`ia_vf.mp4@${k}`).h * 0.6 }).last!.counts.recognized).toBe(0);
  });
  real('ia_vbdrills.mp4@sp1')('助跑起跳（11 號，正常速度）：逐格 1 次 → 攻擊步伐（正面）、起跳扣球都是 1 次；身高比例差一點也一樣。已知問題：鏡頭跟著人轉，腳在畫面上幾乎沒有移動，攻擊步伐（側面）有時數不到', () => {
    for (const h of [0.66, 0.72, 0.78]) {
      const o = { pxPerHeight: loadDump('ia_vbdrills.mp4@sp1').h * h };
      for (const every of [1, 2]) for (const id of ['vb_approach_front', 'vb_spike_jump']) expect(run('ia_vbdrills.mp4@sp1', id, { every, ...o }).last!.counts.recognized, `${id} 每 ${every} 幀、比例 ${h}`).toBe(1);
      expect(run('ia_vbdrills.mp4@sp1', 'vb_approach_side', o).last!.counts.recognized, `側面、比例 ${h}`).toBeLessThanOrEqual(1);
    }
  });
  it.skipIf(!hasDump('ia_vbdrills.mp4@sp2')).each([['sp2', 2.4, 0.76], ['sp3', 2.5, 0.82], ['sp4', 2.5, 0.85]] as const)('已知問題：慢動作的助跑起跳 %s，起跳時腳在畫面外 → 沒有數到', (k, slow, h) => {
    expect(run(`ia_vbdrills.mp4@${k}`, 'vb_approach_front', { slow, pxPerHeight: loadDump(`ia_vbdrills.mp4@${k}`).h * h }).last!.counts.attempts).toBe(0);
  });
});

describe('動力鏈（慢動作分解）：只驗不會亂說達成', () => {
  // 沒有「有人慢慢做髖 → 肩 → 手」的真人影片，所以抓不抓得到還沒驗證；這裡只確認別的運動不會被說成做對了
  it.skipIf(!hasDump('kb_goblet_squat.webm'))('其他運動的真人影片：沒有一下被說「已達成」', { timeout: 60_000 }, () => {
    const wrong = poseFiles().flatMap((f) => { const n = run(f, 'kinetic_chain').last?.counts.achieved ?? 0; return n ? [`${f} ${n}`] : []; });
    expect(wrong).toEqual([]);
  });
});
