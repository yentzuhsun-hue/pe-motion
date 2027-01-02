// 負責：「怎麼做」裡每個內建動作的關鍵姿勢圖：畫哪幾個時間點、每張圖標哪個部位，和「身體怎麼擺」（部位：怎麼放）。
// 不負責：畫圖（ui/figure.ts）、對話框（ui/howTo.ts）。
//
// 每張圖的姿勢都用系統自己的量法量過（howToPoses.test.ts）：verify 列的檢查項目，圖上的數值要在目標範圍內（預設寬鬆度）；
// wrong 的圖（「不要這樣」）反過來，fails 列的項目要量得出「沒做到」。
// 所以圖上看到的角度、高度，就是系統要的；但姿勢是照規則和一般體育課的教學要點畫的示意，不是專家認證的標準動作。
// 計次、節奏、速度、步數這些要看連續動作，靜態的圖看不出來，沒有 verify。
//
// 方向的寫法見 figure.ts：[離正下方幾度, 方位]，方位 0 = 身體正前方、90 = 身體右側、180 = 後方。
// 手掌、掌心、手指怎麼寫見 figure.ts 的 Arm；手腕彎多少、前臂轉多少系統量不到（只有投籃出手後的壓腕會另外看，docs/HANDS.md），照教材和文獻畫（docs/ANGLES-LITERATURE.md「手腕和前臂的轉動」）。
// 側面圖（side）的人面向右邊、右手在靠近鏡頭的那一側；正面圖（front）面向鏡頭。

import { ballKindOf, planted, type Leg, type Marks, type PoseSpec } from './figure';

export interface KeyPose {
  /** 這個時間點叫什麼（預備、最低點、出手…） */
  name: string;
  pose: PoseSpec | PoseSpec[];
  marks?: Marks;
  /** 身體怎麼擺：[部位, 怎麼放]，2–4 行 */
  body: [string, string][];
  /** 兩個人時，每個人在動作定義裡的角色（例：接力的 receiver、passer） */
  roles?: string[];
  /** 這張圖要符合哪些檢查項目（check id） */
  verify?: string[];
  /** 「不要這樣」的圖：fails 列的檢查項目要量得出沒做到 */
  wrong?: boolean;
  fails?: string[];
}

/** 膝蓋彎成 knee 度的兩隻腳（大腿往前、小腿往後，膝蓋朝腳尖），spread = 兩腳往外張幾度 */
function legs(knee: number, spread = 10): { lLeg: Leg; rLeg: Leg } {
  const bend = 180 - knee, t = bend * 0.62, k = bend - t;
  return { lLeg: [[t, -spread], [k, 180 - spread]], rLeg: [[t, spread], [k, 180 + spread]] };
}
/** 兩腳張開比肩寬、膝蓋微彎（防守、準備姿勢） */
const WIDE: { lLeg: Leg; rLeg: Leg } = { lLeg: [[40, -45], [8, -95]], rLeg: [[40, 45], [8, 95]] };

/** 投球前兩手合在胸前（球在手套裡）：手肘自然垂在身體兩旁 */
export const GLOVE: Pick<PoseSpec, 'lArm' | 'rArm'> = { lArm: [[22, -38], [118, 38], [100, 62], [70, 150], 0.7], rArm: [[22, 38], [118, -38], [100, -62], [70, -150], 0.7] };

/** 膝蓋微彎站著：骨盆轉的時候，膝蓋跟著指向那一邊，才看得出髖關節在轉 */
export const SOFT = legs(145, 8);
/**
 * 動力鏈分解的腿：兩隻腳踩在同一個地方，只有骨盆在轉、後腳跟跟著離地。角度是先定好腳和骨盆的位置再反過來算的
 * （前腳先斜斜朝目標 50 度、整隻不動；後腳用前腳掌當軸心轉；重心從兩腳中間往前腳移 15 公分），不要單獨改其中一個。
 */
const CHAIN_LEGS: Record<'ready' | 'hips' | 'chest' | 'hand', { lLeg: Leg; rLeg: Leg }> = {
  ready: { lLeg: [[27, -73], [12, -156], [90, -50]], rLeg: [[22, 51], [20, 165], [90, 12]] },
  hips: { lLeg: [[32, -9], [7, -129], [90, 2]], rLeg: [[21, 115], [39, 179], [66, 30]] },
  chest: { lLeg: [[31, 12], [5, -108], [90, 24]], rLeg: [[25, 162], [40, -179], [52, 26]] },
  hand: { lLeg: [[33, 17], [7, -146], [90, 30]], rLeg: [[25, 164], [45, -177], [40, 20]] },
};
/** 慣用手舉在耳朵旁邊，另一隻手指向目標 */
const COCKED = [[88, 90], [168, -90], [160, -60], [90, 0], 0.45] as const, POINT = [[90, -90], [92, -90], null, [60, 0], 0.2] as const;

export const HOW_TO_POSES: Record<string, KeyPose[]> = {
  // 最低點的小腿、大腿、上身照真人量的（動作捕捉，膝角 80–105 度的 54 下、8 人，中位數：小腿前傾 33 度、大腿離垂直 57 度、上身 31 度；AUDIT.md 第 58 節）
  squat: [
    {
      name: '站好', pose: { view: 'front' },
      body: [['腳', '與肩同寬，腳尖稍微朝外'], ['身體', '站直，眼睛看前方']],
      verify: ['depth'],
    },
    {
      name: '最低點', pose: { view: 'side', trunk: [35, 0], lArm: [[80, 0], [80, 0], null, [0, 0], 0], rArm: [[80, 0], [80, 0], null, [0, 0], 0], lLeg: [[58, 0], [32, 180]], rLeg: [[58, 0], [32, 180]] },
      marks: { hi: ['rThigh', 'trunk'], arc: [['right_hip', 'right_knee', 'right_ankle']], lean: true },
      body: [['膝蓋', '彎到約 90 度，朝腳尖方向'], ['上身', '胸口抬起，前傾不超過 50 度'], ['屁股', '往後坐，像要坐椅子'], ['腳跟', '踩穩，不要離地']],
      verify: ['depth', 'trunk_lean', 'asymmetry'], // 膝蓋對齊要從正面或斜前方才量得到（下一張圖）
    },
    {
      name: '最低點（正面）', pose: { view: 'front', trunk: [35, 0], lArm: [[80, 0], [80, 0], null, [0, 0], 0], rArm: [[80, 0], [80, 0], null, [0, 0], 0], lLeg: [[58, -20], [32, 160]], rLeg: [[58, 20], [32, -160]] },
      marks: { hi: ['lThigh', 'lShank', 'rThigh', 'rShank'] },
      body: [['膝蓋', '往外推，朝腳尖的方向'], ['兩邊', '彎得一樣多，身體不歪一邊']],
      verify: ['knee_valgus', 'asymmetry'],
    },
    {
      name: '不要：膝蓋往內夾', wrong: true, pose: { view: 'front', trunk: [35, 0], lArm: [[80, 0], [80, 0], null, [0, 0], 0], rArm: [[80, 0], [80, 0], null, [0, 0], 0], lLeg: [[58, 8], [32, 188]], rLeg: [[58, -8], [32, 172]] },
      marks: { hi: ['lThigh', 'lShank', 'rThigh', 'rShank'], auto: false },
      body: [['膝蓋', '往外推，和腳尖同一個方向']],
      fails: ['knee_valgus'],
    },
  ],

  lunge: [
    { name: '站好', pose: { view: 'front' }, body: [['腳', '與肩同寬站好'], ['上身', '站直，眼睛看前方']], verify: ['depth'] },
    {
      name: '最低點', pose: { view: 'side', trunk: [5, 0], rLeg: [[88, 0], [2, 180]], lLeg: [[22, 180], [97, 180], [33, 0]], lArm: [[5, 0], [5, 0]], rArm: [[5, 0], [5, 0]] },
      marks: { hi: ['rThigh', 'rShank', 'lThigh'], arc: [['right_hip', 'right_knee', 'right_ankle']], vert: 'midHip' },
      body: [['前腳', '膝蓋約 90 度，在腳踝正上方'], ['後腳', '膝蓋往地板靠近'], ['上身', '保持直立，不往前倒']],
      verify: ['depth', 'trunk_lean'],
    },
    {
      name: '不要：上身往前倒', wrong: true, pose: { view: 'side', trunk: [40, 0], rLeg: [[88, 0], [2, 180]], lLeg: [[22, 180], [97, 180], [33, 0]], lArm: [[30, 0], [30, 0]], rArm: [[30, 0], [30, 0]] },
      marks: { hi: ['trunk'], lean: true, auto: false },
      body: [['上身', '挺直，眼睛看前方']],
      fails: ['trunk_lean'],
    },
  ],

  vertical_jump: [
    {
      name: '站直', pose: { view: 'front' },
      body: [['腳', '與肩同寬，平踩在地上'], ['身體', '站直不動，眼睛看前方']],
      verify: ['drift'],
    },
    {
      name: '蹲下擺臂', pose: { view: 'side', trunk: [38, 0], look: 6, ...legs(95, 0), lArm: [[48, 180], [40, 180]], rArm: [[48, 180], [40, 180]] },
      marks: { hi: ['rUpper', 'rFore', 'rThigh'], arc: [['right_hip', 'right_knee', 'right_ankle']] },
      body: [['膝蓋', '彎曲，準備往上跳'], ['雙臂', '往身體後面擺'], ['腳跟', '還踩在地上']],
      verify: ['no_dip'],
    },
    {
      name: '最高點', pose: { view: 'side', trunk: [2, 0], air: 0.5, look: -10, lArm: [[168, 0], [172, 0]], rArm: [[168, 0], [172, 0]], lLeg: [[3, 0], [8, 180], [22, 0]], rLeg: [[3, 0], [8, 180], [22, 0]] },
      marks: { hi: ['rUpper', 'rFore', 'trunk'] },
      body: [['雙臂', '往上甩，帶著身體'], ['身體', '伸直，往正上方跳'], ['腳', '蹬完地，腳尖朝下']],
      verify: ['no_arms', 'drift'],
    },
    {
      name: '落地', pose: { view: 'side', trunk: [28, 0], ...legs(110, 0), lArm: [[50, 0], [70, 0]], rArm: [[50, 0], [70, 0]] },
      marks: { hi: ['rThigh', 'rShank'], arc: [['right_hip', 'right_knee', 'right_ankle']] },
      body: [['膝蓋', '彎曲，順勢緩衝'], ['腳', '兩腳一起，落在原來的地方']],
      verify: ['stiff_landing', 'drift'],
    },
  ],
  pushup: [
    {
      name: '撐起來', pose: { view: 'side', trunk: [71, 0], look: 60, lArm: [[0, 0], [0, 0], [90, 0], [0, 0], 0], rArm: [[0, 0], [0, 0], [90, 0], [0, 0], 0], lLeg: [[71.5, 180], [71.5, 180], [25, 0]], rLeg: [[71.5, 180], [71.5, 180], [25, 0]] },
      marks: { hi: ['trunk', 'rThigh', 'rShank'], line: [['right_shoulder', 'right_ankle']] },
      body: [['身體', '從頭到腳跟成一直線'], ['手', '撐在肩膀正下方'], ['腹部', '收緊，臀部不掉下去']],
      verify: ['hip_sag', 'hip_pike', 'head_drop', 'depth'],
    },
    {
      name: '最低點', pose: { view: 'side', trunk: [79, 0], look: 60, lArm: [[55, 180], [35, 0], [90, 0], [0, 0], 0], rArm: [[55, 180], [35, 0], [90, 0], [0, 0], 0], lLeg: [[79, 180], [79, 180], [25, 0]], rLeg: [[79, 180], [79, 180], [25, 0]] },
      marks: { hi: ['rUpper', 'rFore'], arc: [['right_shoulder', 'right_elbow', 'right_wrist']], line: [['right_shoulder', 'right_ankle']] },
      body: [['手肘', '彎到約 90 度，胸口靠近地板'], ['身體', '還是一直線'], ['頭', '跟身體成一直線，看前面地板']],
      verify: ['hip_sag', 'hip_pike', 'head_drop', 'depth'],
    },
    {
      name: '不要：屁股翹太高', wrong: true, pose: { view: 'side', trunk: [101, 0], look: 60, lArm: [[0, 0], [0, 0], [90, 0], [0, 0], 0], rArm: [[0, 0], [0, 0], [90, 0], [0, 0], 0], lLeg: [[51, 180], [51, 180], [25, 0]], rLeg: [[51, 180], [51, 180], [25, 0]] },
      marks: { hi: ['trunk'], line: [['right_shoulder', 'right_ankle']], arc: [['right_shoulder', 'right_hip', 'right_ankle']] },
      body: [['屁股', '放低，和肩膀、腳跟同一直線']],
      fails: ['hip_pike'],
    },
  ],

  plank: [
    {
      name: '棒式', pose: { view: 'side', trunk: [81, 0], look: 65, lArm: [[0, 0], [90, 0], null, [0, 0], 0.1], rArm: [[0, 0], [90, 0], null, [0, 0], 0.1], lLeg: [[81, 180], [81, 180], [20, 0]], rLeg: [[81, 180], [81, 180], [20, 0]] },
      marks: { hi: ['trunk', 'rThigh', 'rShank', 'rUpper'], line: [['right_shoulder', 'right_ankle']] },
      body: [['身體', '從頭到腳跟成一直線'], ['手肘', '放在肩膀正下方'], ['頭', '看前面的地板，不要垂下去'], ['腹部', '收緊']],
      verify: ['hip_sag', 'hip_pike', 'head_drop', 'elbow_under'],
    },
    {
      name: '不要：屁股往下掉', wrong: true, pose: { view: 'side', spine: -30, trunk: [64, 0], look: 50, lArm: [[0, 0], [90, 0], null, [0, 0], 0.1], rArm: [[0, 0], [90, 0], null, [0, 0], 0.1], lLeg: [[89, 180], [89, 180], [20, 0]], rLeg: [[89, 180], [89, 180], [20, 0]] },
      marks: { hi: ['trunk'], line: [['right_shoulder', 'right_ankle']], arc: [['right_shoulder', 'right_hip', 'right_ankle']] },
      body: [['腹部', '收緊，把屁股撐回一直線']],
      fails: ['hip_sag'],
    },
  ],

  basketball_defense: [
    {
      name: '防守站姿（正面）', pose: { view: 'front', trunk: [30, 0], ...WIDE, lArm: [[75, -90], [110, -90], [120, -85], [90, 0], 0], rArm: [[75, 90], [110, 90], [120, 85], [90, 0], 0] },
      marks: { hi: ['lThigh', 'rThigh', 'lUpper', 'lFore', 'rUpper', 'rFore'] },
      body: [['腳', '張開，比肩膀寬'], ['膝蓋', '彎曲，朝腳尖的方向'], ['手', '張開，舉到腰部以上']],
      verify: ['valgus', 'too_high', 'stance', 'hands', 'lean'],
    },
    {
      name: '側面', pose: { view: 'side', trunk: [30, 0], ...WIDE, lArm: [[75, -75], [110, -60], [125, -60], [80, 0], 0], rArm: [[75, 75], [110, 60], [125, 60], [80, 0], 0] },
      marks: { hi: ['trunk'], lean: true },
      body: [['上身', '微微前傾，不超過 45 度'], ['眼睛', '看對手，不看地上'], ['重心', '放低，在兩腳中間']],
      verify: ['too_high', 'lean'],
    },
    {
      name: '不要：站得太高', wrong: true, pose: { view: 'front', trunk: [10, 0], lLeg: [[8, -40], [2, -95]], rLeg: [[8, 40], [2, 95]], lArm: [[75, -75], [110, -60], [125, -60], [80, 0], 0], rArm: [[75, 75], [110, 60], [125, 60], [80, 0], 0] },
      marks: { hi: ['lThigh', 'rThigh'] },
      body: [['膝蓋', '再彎一點，重心放低']],
      fails: ['too_high'],
    },
  ],

  basketball_shot: [
    {
      name: '屈膝舉球', pose: { view: 'side', trunk: [10, 0], ...legs(110, 0), rArm: [[106, 0], [164, 180], [100, 180], [170, 0], 0.15], lArm: [[132, 22], [137, 105], [168, 60], [92, 90], 0.12] },
      marks: { hi: ['rUpper', 'rFore', 'rThigh', 'rShank'], arc: [['right_hip', 'right_knee', 'right_ankle'], ['right_shoulder', 'right_elbow', 'right_wrist']], ball: { at: 'right_hand' } },
      body: [['膝蓋', '先彎，準備往上蹬'], ['手肘', '在球正下方，抬到眼睛高度'], ['手腕', '往後彎，掌心朝上托住球'], ['另一手', '扶在球的側邊']],
      verify: ['knee_dip', 'arm_extend', 'elbow_high', 'lean'],
    },
    {
      name: '出手', pose: { view: 'side', trunk: [5, 0], rArm: [[160, 0], [165, 0], [80, 0], [10, 180], 0.15], lArm: [[110, -20], [130, 0], null, [90, 90], 0.1], lLeg: [[0, -4], [0, 0], [55, 0]], rLeg: [[0, 4], [0, 0], [55, 0]] },
      marks: { hi: ['rUpper', 'rFore'], arc: [['right_shoulder', 'right_elbow', 'right_wrist']], ball: { at: 'right_wrist', dx: 0.27, dy: -0.27 } },
      body: [['腳', '往上蹬，身體直直往上'], ['手臂', '往上伸直出手'], ['手腕', '往下壓，手指最後指向籃框']],
      verify: ['knee_dip', 'arm_extend', 'elbow_high', 'lean'],
    },
  ],

  bb_dribble: [
    {
      name: '運球（正面）', pose: { view: 'front', trunk: [20, 0], ...WIDE, rArm: [[34, 78], [38, 45], [72, 45], [18, 225], 0.1], lArm: [[46, -52], [88, 58], [92, 62], [40, -30], 0.3] },
      marks: { hi: ['rUpper', 'rFore', 'lUpper', 'lFore'], ball: { at: 'right_index', dy: 0.3 } },
      body: [['運球手', '用手指往下推，球不超過腰'], ['另一手', '抬到腰的高度，保護球'], ['膝蓋', '微彎，重心放低']],
      verify: ['upright', 'head_down', 'no_guard'],
    },
    {
      name: '側面', pose: { view: 'side', trunk: [20, 0], ...WIDE, rArm: [[34, 78], [38, 45], [72, 45], [18, 225], 0.1], lArm: [[46, -52], [88, 58], [92, 62], [40, -30], 0.3] },
      marks: { hi: ['head', 'trunk'], ball: { at: 'right_index', dx: 0.05, dy: 0.3 } },
      body: [['頭', '抬起來，看前方'], ['上身', '微微前傾']],
      verify: ['upright', 'head_down', 'no_guard'],
    },
  ],

  bb_layup: [
    {
      name: '收球', pose: { view: 'side', trunk: [12, 0], hips: -8, rLeg: [[30, 0], [8, 0]], lLeg: [[25, 180], [70, 180], [0, 0]], lArm: [[40, 10], [100, 18], [110, 8], [90, 90], 0.15], rArm: [[40, -10], [100, -18], [110, -8], [90, -90], 0.15] },
      marks: { hi: ['rFore', 'lFore'], ball: { at: 'right_index', dx: 0.06 } },
      body: [['雙手', '合攏，把球收好'], ['腳步', '收球後開始算兩步']],
    },
    {
      name: '第二步起跳', pose: { view: 'side', trunk: [8, 0], hips: -10, lLeg: [[8, 180], [13, 180], [50, 0]], rLeg: [[100, 0], [15, 180]], rArm: [[95, 0], [150, 0], [100, 0], [170, 180], 0.15], lArm: [[80, -5], [125, 0], [130, 0], [90, 90], 0.15] },
      marks: { hi: ['lThigh', 'lShank', 'rThigh', 'rFore'], ball: { at: 'right_hand' }, turn: [['rFore', 'out']] },
      body: [['起跳腳', '右手上籃用左腳起跳'], ['右膝', '往上抬，帶身體往上'], ['前臂', '往外轉（外旋），掌心朝上托著球']],
    },
    {
      name: '出手', pose: { view: 'side', trunk: [3, 0], air: 0.4, hips: -8, rLeg: [[90, 0], [10, 180], [65, 0]], lLeg: [[10, 180], [30, 180], [28, 0]], rArm: [[170, 0], [174, 0], [112, 0], [158, 180], 0.1], lArm: [[60, -10], [60, 0]] },
      marks: { hi: ['rUpper', 'rFore'], ball: { at: 'right_hand' } },
      body: [['手臂', '往上伸直'], ['掌心', '朝上，像端著盤子'], ['出手', '在跳到最高的時候，用手指輕輕往上送']],
      verify: ['low_release'],
    },
  ],

  bd_ready: [
    {
      name: '準備姿勢（正面）', pose: { view: 'front', trunk: [15, 0], ...WIDE, rArm: [[50, 30], [100, 0], [115, -5], [90, -90], 1], lArm: [[40, -30], [95, 0]] },
      marks: { hi: ['lThigh', 'rThigh', 'rFore'], racket: 'right_wrist' },
      body: [['腳', '與肩同寬或稍寬'], ['膝蓋', '微彎，腳跟稍微離地'], ['球拍', '舉在胸前']],
      verify: ['knees', 'stance', 'racket', 'lean'],
    },
    {
      name: '側面', pose: { view: 'side', trunk: [15, 0], ...WIDE, rArm: [[50, 30], [100, 0], [115, -5], [90, -90], 1], lArm: [[40, -30], [95, 0]] },
      marks: { hi: ['trunk'], lean: true, racket: 'right_wrist' },
      body: [['上身', '微微前傾'], ['重心', '在前腳掌，隨時能移動']],
      verify: ['knees', 'lean', 'racket'],
    },
  ],

  bd_clear: [
    {
      name: '引拍', pose: { view: 'side', spine: -10, chest: 80, hips: 50, turnHead: -80, look: -25, rArm: [[100, 100], [170, 100], [118, 100], [142, -70], 1], lArm: [[140, -80], [150, -80], null, [90, 0]] },
      marks: { hi: ['rUpper', 'lUpper', 'lFore'], racket: 'right_wrist', turn: [['rFore', 'out']] },
      body: [['身體', '側身，持拍手在後'], ['手肘', '抬到肩膀以上'], ['前臂', '往外轉（外旋），拍頭往後倒'], ['另一手', '舉起來指向來球']],
      verify: ['elbow_up', 'balance', 'no_rotation'],
    },
    {
      name: '擊球', pose: { view: 'side', trunk: [5, 0], look: -20, rArm: [[165, 0], [170, 0], [160, -10], [85, 25], 1], lArm: [[40, -30], [60, 0]] },
      marks: { hi: ['rUpper', 'rFore'], arc: [['right_shoulder', 'right_elbow', 'right_wrist']], racket: 'right_wrist', ball: { at: 'racket', dx: 0.08, dy: -0.08, aim: { x: -0.5, y: 0.86, z: 0 } }, turn: [['rFore', 'in']] },
      body: [['手臂', '往上伸直'], ['前臂', '往內轉（內旋），把拍頭甩出去'], ['擊球點', '在頭的前上方最高點']],
      verify: ['extend', 'no_rotation'],
    },
    {
      name: '收拍', pose: { view: 'side', spine: 10, trunk: [15, 0], chest: -15, turnHead: 12, ...planted(-12, [[10, 180], [44, 180], [42, 0]], [[24, 0], [2, 180]]), rArm: [[45, -40], [60, -60], [48, -65], [80, 35], 1], lArm: [[30, -30], [60, 0]] },
      marks: { hi: ['rFore'], racket: 'right_wrist' },
      body: [['球拍', '順著揮到身體另一側，拇指朝下'], ['腳', '跟著往前一步']],
    },
  ],

  bd_overhead: [
    {
      name: '側身準備', pose: { view: 'side', spine: -10, chest: 80, hips: 50, turnHead: -80, look: -25, rArm: [[100, 100], [170, 100], [118, 100], [142, -70], 1], lArm: [[140, -80], [150, -80], null, [90, 0]] },
      marks: { hi: ['lUpper', 'lFore'], racket: 'right_wrist', turn: [['rFore', 'out']] },
      body: [['身體', '側身，持拍手在後'], ['另一手', '抬起來指向來球'], ['前臂', '往外轉（外旋），拍頭往後倒']],
      verify: ['no_point', 'elbow_up', 'no_rotation'],
    },
    {
      name: '擊球', pose: { view: 'side', trunk: [5, 0], look: -20, rArm: [[155, 0], [165, 0], [150, -10], [70, 25], 1], lArm: [[40, -30], [60, 0]] },
      marks: { hi: ['rUpper', 'rFore'], racket: 'right_wrist', ball: { at: 'racket', dx: 0.08, dy: -0.08, aim: { x: -0.5, y: 0.86, z: 0 } }, turn: [['rFore', 'in']] },
      body: [['肩膀', '先轉過來面向球網'], ['手臂', '伸直，在頭的前上方揮拍'], ['前臂', '往內轉（內旋），把拍頭甩出去']],
      verify: ['no_rotation', 'extend'],
    },
    {
      name: '收拍', pose: { view: 'side', spine: 10, trunk: [15, 0], chest: -8, turnHead: 6, ...planted(-8, [[10, 180], [44, 180], [42, 0]], [[24, 0], [2, 180]]), rArm: [[30, -20], [50, -20], [45, -30], [80, 50], 1], lArm: [[30, -30], [60, 0]] },
      marks: { hi: ['rFore'], racket: 'right_wrist' },
      body: [['球拍', '收回到身前'], ['準備', '回到準備姿勢接下一球']],
    },
  ],

  // 抬腿：髖關節「關起來」，大腿在身體前面、往後腳那邊收；腳留在膝蓋下面（docs/HOWTO-SOURCES.md）。大腿往目標那邊張開就變成側抬腿了
  bs_pitch: [
    {
      name: '抬腿', pose: { view: 'front', turnHead: -90, hips: 18, chest: 12, lLeg: [[98, 24], [8, 204], [48, 18]], rLeg: [[7, -1], [12, 179]], ...GLOVE },
      marks: { glove: 'left', hi: ['lThigh'], ball: { at: 'right_index', dx: 0, dy: 0 } },
      body: [['身體', '側身，手套那側朝向目標'], ['前腳', '膝蓋往胸前抬，抬到腰的高度'], ['小腿', '自然垂下，腳在膝蓋下面，不要往旁邊甩'], ['兩手', '合在胸前']],
      verify: ['no_leg_lift'],
    },
    {
      name: '跨步、拉開', pose: { view: 'front', spine: -8, turnHead: -90, trunk: [5, -60], hips: -30, lLeg: [[52, -60], [8, -60], [90, -50]], rLeg: [[42, 120], [30, 120], [90, 25]], rArm: [[95, 90], [130, 90], [140, 90], [90, 0], 0.45], lArm: [[95, -90], [95, -90], null, [60, 0], 0.2] },
      marks: { glove: 'left', hi: ['rUpper', 'rFore', 'lThigh'], ball: { at: 'right_hand' }, turn: [['rUpper', 'out']] },
      body: [['前腳', '往目標跨一大步'], ['投球手', '往後拉開，手肘和肩同高'], ['上臂', '往外轉（外旋），手往後倒'], ['手套手', '指向目標']],
      verify: ['low_elbow', 'no_arm_back'],
    },
    {
      name: '投出去之後', pose: { view: 'side', spine: 24, trunk: [35, 0], lLeg: [[40, 0], [10, 0]], rLeg: [[40, 180], [60, 180], [5, 0]], rArm: [[35, -35], [45, -35], [40, -40], [80, 60], 0.3], lArm: [[34, -50], [124, 10], null, null, 0.7] },
      marks: { glove: 'left', hi: ['rUpper', 'rFore'], turn: [['rUpper', 'in']] },
      body: [['身體', '轉過來面向目標'], ['上臂', '往內轉（內旋），出手後拇指朝下'], ['投球手', '往下揮到另一邊的腰旁']],
      verify: ['no_follow'],
    },
  ],

  relay_downsweep: [
    {
      name: '交接棒（側面看）', roles: ['receiver', 'passer'],
      pose: [
        { view: 'side', dx: 0.75, trunk: [10, 0], hips: -8, rLeg: [[40, 0], [30, 180]], lLeg: [[25, 180], [80, 180], [10, 180]], rArm: [[80, 180], [80, 180], [80, 180], [180, 0], 0], lArm: [[50, 0], [95, 0], null, null, 0.7] },
        { view: 'side', dx: -0.78, trunk: [10, 0], hips: 8, lLeg: [[40, 0], [30, 180]], rLeg: [[25, 180], [80, 180], [10, 180]], lArm: [[85, 0], [85, 0], null, [45, 90], 1], rArm: [[40, 180], [80, 0], null, null, 0.7] },
      ],
      marks: { hi: ['rUpper', 'rFore', 'lUpper', 'lFore'], baton: [1, 'left_wrist'] },
      body: [['接棒手', '往後伸直，抬到肩膀高度'], ['掌心', '朝上，手固定不要晃'], ['眼睛', '看前面，不要回頭'], ['傳棒手', '往前伸直，由上往下壓']],
      verify: ['reach', 'hand_pos', 'pass_extend', 'too_close'],
    },
  ],

  relay_upsweep: [
    {
      name: '交接棒（側面看）', roles: ['receiver', 'passer'],
      pose: [
        { view: 'side', dx: 0.75, trunk: [10, 0], hips: -8, rLeg: [[40, 0], [30, 180]], lLeg: [[25, 180], [80, 180], [10, 180]], rArm: [[45, 180], [45, 180], [40, 150], [60, -160], 0], lArm: [[50, 0], [95, 0], null, null, 0.7] },
        { view: 'side', dx: -0.4, trunk: [10, 0], hips: 8, lLeg: [[40, 0], [30, 180]], rLeg: [[25, 180], [80, 180], [10, 180]], lArm: [[45, 0], [45, 0], null, [110, 60], 1], rArm: [[40, 180], [80, 0], null, null, 0.7] },
      ],
      marks: { hi: ['rUpper', 'rFore', 'lUpper', 'lFore'], baton: [1, 'left_wrist'] },
      body: [['接棒手', '往後伸直，放在髖部高度'], ['虎口', '張開朝下'], ['眼睛', '看前面，不要回頭'], ['傳棒手', '往前伸直，由下往上送']],
      verify: ['reach', 'hand_pos', 'pass_extend', 'too_close'],
    },
  ],

  track_crouch_start: [
    {
      // 手、兩腳尖的位置和「預備」一樣（前腳尖在手後面約 44 公分、後腳尖約 82 公分），只有屁股和後膝不同
      name: '各就位', pose: { view: 'side', spine: 14, trunk: [74.9, 0], look: 72, lLeg: [[61.6, 0], [73.1, 180], [51, 0]], rLeg: [[11.2, 0], [107.3, 180], [16.7, 0]], lArm: [[0.8, 0], [0.8, 0], [90, 0], [0, 0], 0], rArm: [[0.8, 0], [0.8, 0], [90, 0], [0, 0], 0] },
      // 不標度數：文獻只有「預備」時的膝角，這一格系統也不量膝蓋
      marks: { hi: ['lThigh', 'lShank', 'rShank'], auto: false },
      body: [['手', '與肩同寬，放在起跑線後'], ['前腳', '腳掌踩穩前面的起跑架'], ['後腳', '膝蓋跪在地上']],
    },
    {
      name: '預備', pose: { view: 'side', spine: 10, trunk: [105.8, 0], look: 74, lLeg: [[29.5, 0], [60.5, 180], [62.2, 0]], rLeg: [[9.8, 180], [69.7, 180], [33.6, 0]], lArm: [[9.1, 180], [9.1, 180], [90, 0], [0, 0], 0], rArm: [[9.1, 180], [9.1, 180], [90, 0], [0, 0], 0] },
      marks: { hi: ['lThigh', 'lShank', 'rThigh', 'rShank'], arc: [['left_hip', 'left_knee', 'left_ankle'], ['right_hip', 'right_knee', 'right_ankle']] },
      body: [['前腳', '膝蓋約 90 度'], ['後腳', '膝蓋約 115–130 度'], ['臀部', '抬高，略高於肩膀'], ['肩膀', '往前，略超過雙手']],
      verify: ['set_front_knee', 'set_rear_knee', 'shoulders_back', 'hips_low'],
    },
    {
      name: '出發', pose: { view: 'side', trunk: [45, 0], look: 30, hips: -8, rLeg: [[80, 0], [40, 180], [60, 0]], lLeg: [[30, 180], [40, 180], [22, 0]], lArm: [[60, 0], [100, 0], null, null, 0.7], rArm: [[40, 180], [80, 0], null, null, 0.7] },
      marks: { hi: ['trunk'], lean: true },
      body: [['身體', '保持前傾，不要馬上站直'], ['腳步', '小步快頻'], ['眼睛', '看前下方']],
      verify: ['early_upright'],
    },
  ],

  tt_ready: [
    {
      name: '準備姿勢（正面）', pose: { view: 'front', trunk: [20, 0], ...WIDE, rArm: [[40, 25], [95, 0], [104, -32], [92, -122], 1], lArm: [[40, -25], [95, 0]] },
      marks: { hi: ['lThigh', 'rThigh', 'rUpper', 'rFore'], racket: 'right_wrist', bat: true },
      body: [['腳', '比肩稍寬'], ['持拍手', '手肘彎，球拍在身體前'], ['球拍', '舉到腰部以上']],
      verify: ['knees', 'stance', 'elbow', 'racket', 'lean'],
    },
    {
      name: '側面', pose: { view: 'side', trunk: [20, 0], ...WIDE, rArm: [[40, 25], [95, 0], [104, -32], [92, -122], 1], lArm: [[40, -25], [95, 0]] },
      marks: { hi: ['trunk'], lean: true, racket: 'right_wrist', bat: true },
      body: [['膝蓋', '微彎，重心在前腳掌'], ['上身', '微微前傾']],
      verify: ['knees', 'elbow', 'racket', 'lean'],
    },
  ],

  tt_forehand: [
    {
      name: '引拍', pose: { view: 'front', trunk: [20, 0], chest: 35, turnHead: -20, ...planted(22, WIDE.lLeg, WIDE.rLeg), rArm: [[25, 110], [75, 60], [62, 78], [82, -20], 1], lArm: [[40, -62], [88, -8], null, null, 0.5] },
      marks: { hi: ['rUpper', 'rFore', 'trunk'], arc: [['right_shoulder', 'right_elbow', 'right_wrist']], racket: 'right_wrist', bat: true },
      body: [['腰', '往右轉，帶手臂往後'], ['手肘', '微彎，不要夾太緊'], ['膝蓋', '微彎，重心放低']],
      verify: ['elbow', 'knees'],
    },
    {
      name: '收拍', pose: { view: 'front', trunk: [15, 0], chest: -35, turnHead: 20, ...planted(-22, WIDE.lLeg, WIDE.rLeg), rArm: [[98, -8], [142, -62], [128, -78], [62, -30], 1], lArm: [[40, -40], [80, -20]] },
      marks: { hi: ['rUpper', 'rFore'], racket: 'right_wrist', bat: true, turn: [['rUpper', 'in']] },
      body: [['揮拍', '往前上方，用轉腰帶動'], ['上臂', '往內轉（內旋），帶動前臂收進來'], ['收拍', '到額頭前']],
      verify: ['elbow', 'knees', 'finish'],
    },
  ],

  // 丟球的站法、慢慢做：目標在左邊（畫面右邊）。髖轉過去時胸口還對著鏡頭，肩膀和手依序跟上
  kinetic_chain: [
    {
      name: '準備', pose: { view: 'front', turnHead: -75, ...CHAIN_LEGS.ready, rArm: COCKED, lArm: POINT },
      marks: { hi: ['rUpper', 'rFore'] },
      body: [['身體', '側身站，胸口對鏡頭'], ['慣用手', '舉在耳朵旁邊，手肘彎'], ['另一隻手', '指向旁邊的目標']],
    },
    {
      name: '髖先轉', pose: { view: 'front', chest: -8, turnHead: -70, hips: -52, ...CHAIN_LEGS.hips, rArm: COCKED, lArm: POINT },
      marks: { hi: ['lThigh', 'rThigh'] },
      body: [['肚臍', '轉向目標，後腳跟離地'], ['胸口', '留在原地，還對著鏡頭']],
      verify: ['hip_small'],
    },
    {
      name: '肩膀跟上', pose: { view: 'front', chest: -68, turnHead: -20, hips: -74, ...CHAIN_LEGS.chest, rArm: [[92, 62], [160, 60], [150, 50], [90, 0], 0.45], lArm: [[50, -60], [112, -20], null, null, 0.5] },
      marks: { hi: ['trunk'] },
      body: [['胸口', '數一拍，才轉向目標'], ['手肘', '還是彎的，先不要伸出去']],
      verify: ['hip_small'],
    },
    {
      name: '手最後出去', pose: { view: 'front', trunk: [10, 0], chest: -84, turnHead: -4, hips: -80, ...CHAIN_LEGS.hand, rArm: [[94, 12], [92, 6], [80, 4], [20, 0], 0.3], lArm: [[36, -54], [122, -8], null, null, 0.6] },
      marks: { hi: ['rUpper', 'rFore'] },
      body: [['手肘', '最後才伸直'], ['手', '往目標送出去，停一下']],
      verify: ['hip_small'],
    },
  ],

  twist_hips: [
    { name: '中間', pose: { view: 'front', ...SOFT, lArm: [[45, 40], [95, 85], [130, 125], [70, 195], 0.55], rArm: [[45, -40], [95, -85], [130, -125], [70, -195], 0.55] }, body: [['腳', '與肩同寬'], ['手', '交叉放胸前，面向前方']] },
    {
      name: '轉骨盆', pose: { view: 'front', ...planted(38, SOFT.lLeg, SOFT.rLeg, 0.7), lArm: [[45, 40], [95, 85], [130, 125], [70, 195], 0.55], rArm: [[45, -40], [95, -85], [130, -125], [70, -195], 0.55] },
      marks: { hi: ['lThigh', 'rThigh'] },
      body: [['胸口', '保持朝前不動'], ['骨盆', '轉向一邊，膝蓋跟著轉']],
      verify: ['low_sep', 'shoulders_follow'],
    },
  ],

  twist_shoulders: [
    { name: '中間', pose: { view: 'front', lArm: [[45, 40], [95, 85], [130, 125], [70, 195], 0.55], rArm: [[45, -40], [95, -85], [130, -125], [70, -195], 0.55] }, body: [['腳', '與肩同寬'], ['手', '交叉放胸前，面向前方']] },
    {
      name: '轉胸口', pose: { view: 'front', chest: 40, lArm: [[45, 40], [95, 85], [130, 125], [70, 195], 0.55], rArm: [[45, -40], [95, -85], [130, -125], [70, -195], 0.55] },
      marks: { hi: ['trunk', 'lUpper', 'rUpper'] },
      body: [['肚臍、膝蓋', '保持朝前不動'], ['胸口', '轉向一邊']],
      verify: ['low_sep', 'hips_follow'],
    },
  ],

  vb_approach_front: [
    {
      name: '倒數第二步', pose: { view: 'side', trunk: [25, 0], hips: 8, rLeg: [[45, 0], [20, 180]], lLeg: [[30, 180], [60, 180], [10, 0]], lArm: [[60, 180], [70, 180]], rArm: [[60, 180], [70, 180]] },
      marks: { hi: ['rThigh', 'rShank'] },
      body: [['倒數第二步', '跨大，把速度帶起來'], ['雙臂', '往後擺']],
    },
    {
      name: '併步（正面）', pose: { view: 'front', trunk: [30, -25], hips: 40, chest: 30, turnHead: -30, ...legs(115, 12), lArm: [[70, 170], [70, 170]], rArm: [[70, 160], [70, 160]] },
      marks: { hi: ['lShank', 'rShank'] },
      body: [['最後一步', '短而快，身體側開'], ['雙腳', '與肩同寬，一起踩地']],
      verify: ['stance_width'],
    },
    {
      name: '起跳', pose: { view: 'side', trunk: [5, 0], air: 0.35, hips: 40, chest: 42, turnHead: -38, lLeg: [[10, 0], [15, 180], [32, 0]], rLeg: [[6, 0], [22, 180], [28, 0]], lArm: [[165, -20], [170, -20]], rArm: [[165, -20], [170, -20]] },
      marks: { hi: ['lUpper', 'rUpper'] },
      body: [['雙臂', '從後面往上帶'], ['起跳', '雙腳一起往上跳']],
    },
  ],

  vb_approach_side: [
    {
      name: '倒數第二步', pose: { view: 'side', trunk: [25, 0], hips: 8, rLeg: [[45, 0], [20, 180]], lLeg: [[30, 180], [60, 180], [10, 0]], lArm: [[60, 180], [70, 180]], rArm: [[60, 180], [70, 180]] },
      marks: { hi: ['rThigh', 'rShank'] },
      body: [['倒數第二步', '跨大，把速度帶起來'], ['雙臂', '往後擺']],
    },
    {
      name: '併步', pose: { view: 'side', trunk: [30, -25], hips: 40, chest: 30, turnHead: -30, ...legs(115, 6), lArm: [[70, 170], [70, 170]], rArm: [[70, 160], [70, 160]] },
      marks: { hi: ['lShank', 'rShank'] },
      body: [['後腳', '快速併上來，踩在前面一點'], ['身體', '側開，不要正對球網'], ['雙腳', '一起踩地，準備起跳']],
      verify: ['feet_apart'],
    },
    {
      name: '起跳', pose: { view: 'side', trunk: [5, 0], air: 0.35, hips: 40, chest: 42, turnHead: -38, lLeg: [[10, 0], [15, 180], [32, 0]], rLeg: [[6, 0], [22, 180], [28, 0]], lArm: [[165, -20], [170, -20]], rArm: [[165, -20], [170, -20]] },
      marks: { hi: ['lUpper', 'rUpper'] },
      body: [['雙臂', '從後面往上帶'], ['起跳', '雙腳一起往上跳']],
    },
  ],

  vb_serve_over: [
    {
      // 剛離手：手臂伸直、手在肩膀上面一點；球在擊球手那一側肩膀的前面（出處：docs/HOWTO-SOURCES.md）
      name: '拋球', pose: { view: 'side', hips: 22, chest: 30, turnHead: -28, look: -14, ...planted(22, [[16, 0], [4, 180]], [[5, 180], [18, 180]]), lArm: [[108, -2], [108, -2], [98, -2], [172, 180], 0.05], rArm: [[102, 128], [160, 40], [165, 150], [108, 0], 0.1] },
      marks: { hi: ['lUpper', 'lFore'], ball: { at: 'left_hand', dy: -0.2 } },
      body: [['擊球手', '先舉到耳朵旁邊等著'], ['拋球手', '手臂伸直往上送，手到肩膀的高度就放開'], ['球', '在擊球手那一側肩膀的前面']],
      verify: ['feet_square', 'low_toss'],
    },
    {
      name: '拉弓', pose: { view: 'side', spine: -16, hips: 22, chest: 36, turnHead: -34, look: -34, ...planted(22, [[18, 0], [4, 180]], [[11, 180], [21, 180], [76, 0]]), lArm: [[132, -14], [126, 0]], rArm: [[108, 120], [165, 120], [150, 170], [118, -10], 0.1] },
      marks: { hi: ['rUpper', 'rFore'], ball: { at: 'nose', dx: 0.34, dy: -0.66 }, turn: [['rUpper', 'out']] },
      body: [['擊球手', '手肘抬到肩膀以上，像拉弓'], ['上臂', '往外轉（外旋），手掌往後倒'], ['拋球手那一側的腳', '往球的方向踏一步'], ['眼睛', '看著球']],
      verify: ['feet_square', 'low_elbow'],
    },
    {
      name: '擊球', pose: { view: 'side', trunk: [8, 0], look: -20, ...planted(-6, [[12, 0], [6, 180]], [[15, 180], [35, 180], [52, 0]]), lArm: [[40, -20], [60, 0]], rArm: [[162, 0], [172, 0], [172, 0], [85, 0], 0.05] },
      marks: { hi: ['rUpper', 'rFore'], ball: { at: 'right_hand' }, turn: [['rUpper', 'in']] },
      body: [['手臂', '伸直，在頭的前上方擊球'], ['上臂', '往內轉（內旋），手腕固定'], ['擊球點', '在身體前面，不要等到頭後面']],
      verify: ['low_contact', 'behind'],
    },
  ],

  vb_serve_under: [
    {
      name: '往後擺', pose: { view: 'side', trunk: [18, 0], chest: 16, turnHead: -14, ...planted(8, [[20, 0], [6, 180]], [[5, 180], [21, 180]]), lArm: [[30, -10], [80, -16], [88, -16], [178, 0], 0.15], rArm: [[50, 166], [50, 166], null, [40, -14], 1] },
      marks: { hi: ['rUpper', 'rFore'], ball: { at: 'left_hand' } },
      body: [['腳', '前後站開，擊球手另一邊的腳在前'], ['擊球手', '打直，像鐘擺先往後擺'], ['另一手', '把球拿在腰前']],
      verify: ['no_backswing', 'feet_square'],
    },
    {
      name: '擊球', pose: { view: 'side', trunk: [15, 0], lLeg: [[20, 0], [6, 180]], rLeg: [[8, 180], [24, 180], [74, 0]], lArm: [[30, -40], [50, -40]], rArm: [[25, 0], [25, 0], null, [115, 0], 1] },
      marks: { hi: ['rUpper', 'rFore'], arc: [['right_shoulder', 'right_elbow', 'right_wrist']], ball: { at: 'right_index', dx: 0.14, dy: -0.02 } },
      body: [['手臂', '打直'], ['擊球點', '在腰的高度']],
      verify: ['bent_arm', 'high_contact', 'feet_square'],
    },
    {
      name: '送出', pose: { view: 'side', trunk: [8, 0], chest: -14, turnHead: 12, ...planted(-10, [[20, 0], [6, 180]], [[15, 180], [36, 180], [57, 0]]), lArm: [[30, -40], [50, -40]], rArm: [[97, 14], [97, 14], null, [173, 194], 1] },
      marks: { hi: ['rUpper', 'rFore'] },
      body: [['手臂', '順勢往前上方送'], ['重心', '移到前腳']],
      verify: ['no_follow'],
    },
  ],

  vb_set_height: [
    {
      name: '接球', pose: { view: 'front', ...legs(140, 10), lArm: [[140, -30], [146, 70], [155, 190], [118, 10], 0.25], rArm: [[140, 30], [146, -70], [155, 170], [118, -10], 0.25] },
      marks: { hi: ['lFore', 'rFore'], ball: { at: 'head', dy: -0.42 } },
      body: [['手', '在額頭前上方，手指張開成碗形'], ['手肘', '彎曲接住球'], ['膝蓋', '微彎']],
      verify: ['low_release'],
    },
    {
      name: '推出', pose: { view: 'front', lArm: [[170, -90], [175, -90], [140, -20], [50, -20], 0.1], rArm: [[170, 90], [175, 90], [140, 20], [50, 20], 0.1] },
      marks: { hi: ['lUpper', 'lFore', 'rUpper', 'rFore'], ball: { at: 'head', dy: -0.95 } },
      body: [['膝蓋、手肘', '一起往上伸直'], ['手腕、手指', '往上撥，把球送出去']],
      verify: ['low_release'],
    },
  ],

  vb_spike_jump: [
    {
      name: '準備起跳', pose: { view: 'side', trunk: [33, -28], hips: 45, chest: 35, turnHead: -35, ...legs(110, 6), lArm: [[70, 170], [70, 170]], rArm: [[70, 160], [70, 160]] },
      marks: { hi: ['lUpper', 'rUpper', 'rThigh'] },
      body: [['腳', '擊球手另一邊的腳在前'], ['身體', '側開，不要正對球網'], ['雙臂', '先往後擺'], ['膝蓋', '彎曲，準備往上跳']],
      verify: ['over_arch'],
    },
    {
      name: '側身起跳', pose: { view: 'side', spine: -14, trunk: [4, 180], air: 0.3, hips: 42, chest: 58, turnHead: -50, look: -22, lLeg: [[8, 0], [40, 180], [24, 0]], rLeg: [[4, 180], [44, 180], [20, 0]], lArm: [[148, -50], [155, -50]], rArm: [[112, 88], [160, 40], [150, 60], [96, -20], 0.1] },
      marks: { hi: ['lUpper', 'rUpper', 'trunk'], auto: false },
      body: [['身體', '側身跳起來，擊球手另一邊的肩在前'], ['另一手', '指向球'], ['擊球手', '手肘往後拉，像拉弓']],
      verify: ['over_arch'],
    },
    {
      name: '最高點揮臂', pose: { view: 'side', trunk: [5, 0], air: 0.5, look: -20, rArm: [[165, 0], [170, 0], [140, 0], [50, 0], 0.05], lArm: [[115, 0], [120, 0]], hips: 4, lLeg: [[25, 0], [40, 180], [22, 0]], rLeg: [[15, 0], [45, 180], [16, 0]] },
      marks: { hi: ['rUpper', 'rFore', 'trunk'], ball: { at: 'right_hand' }, turn: [['rUpper', 'in']] },
      body: [['身體', '從側身轉正，髖部先轉、肩膀跟著轉'], ['揮臂手', '伸直，在最高點揮'], ['上臂', '往內轉（內旋），手腕往下壓'], ['腹部', '收緊，不要過度後仰']],
      verify: ['low_contact', 'over_arch'],
    },
    {
      name: '落地', pose: { view: 'side', trunk: [25, 0], ...legs(110, 0), lArm: [[50, 0], [70, 0]], rArm: [[50, 0], [70, 0]] },
      marks: { hi: ['rThigh', 'rShank'], arc: [['right_hip', 'right_knee', 'right_ankle']] },
      body: [['膝蓋', '彎曲，順勢緩衝'], ['落地', '雙腳一起落地，肩膀正對球網']],
      verify: ['stiff_landing', 'over_arch'],
    },
  ],

  volleyball_bump: [
    {
      name: '準備（側面）', pose: { view: 'side', spine: 10, trunk: [30, 0], ...legs(130, 0), lArm: [[46.4, 18], [46.4, 18], [26, 14], [116, 14], 0.6], rArm: [[46.4, -18], [46.4, -18], [26, -14], [116, -14], 0.6] },
      marks: { hi: ['rUpper', 'rFore', 'rThigh'], arc: [['right_hip', 'right_knee', 'right_ankle']], turn: [['rFore', 'out']] },
      body: [['膝蓋', '彎曲，重心放低'], ['手臂', '打直，往前下方伸'], ['前臂', '往外轉（外旋），手腕往下壓'], ['上身', '微微前傾']],
      verify: ['straight', 'overswing', 'legs', 'platform'],
    },
    {
      name: '擊球（正面）', pose: { view: 'front', spine: 10, trunk: [20, 0], ...legs(145, 12), lArm: [[70, 18], [70, 18], [48, 14], [138, 14], 0.6], rArm: [[70, -18], [70, -18], [48, -14], [138, -14], 0.6] },
      marks: { hi: ['lFore', 'rFore'], ball: { at: 'right_wrist', dx: 0.11, dy: -0.12 } },
      body: [['雙手', '併攏，做出平台'], ['擊球', '用前臂碰球，靠腳往上送'], ['手', '不要揮過肩膀']],
      verify: ['straight', 'overswing', 'legs', 'platform'],
    },
  ],

  volleyball_set: [
    {
      name: '接球點', pose: { view: 'front', ...legs(145, 10), lArm: [[140, -30], [146, 70], [155, 190], [118, 10], 0.25], rArm: [[140, 30], [146, -70], [155, 170], [118, -10], 0.25] },
      marks: { hi: ['lUpper', 'lFore', 'rUpper', 'rFore'], ball: { at: 'head', dy: -0.42 } },
      body: [['手', '在額頭前上方，兩手同高'], ['手肘', '先彎曲接住球'], ['膝蓋', '先彎']],
      verify: ['shape', 'level', 'extend', 'legs'],
    },
    {
      name: '推出', pose: { view: 'front', lArm: [[170, -90], [175, -90], [140, -20], [50, -20], 0.1], rArm: [[170, 90], [175, 90], [140, 20], [50, 20], 0.1] },
      marks: { hi: ['lUpper', 'lFore', 'rUpper', 'rFore'], ball: { at: 'head', dy: -0.9 } },
      body: [['膝蓋、手肘', '一起往上伸直'], ['手臂', '向前上方推出'], ['手腕', '最後往前撥，掌心朝前']],
      verify: ['level', 'extend', 'legs'],
    },
  ],
};
// 球照動作畫：排球、籃球、棒球的顏色和縫線不一樣
for (const [id, keys] of Object.entries(HOW_TO_POSES)) for (const k of keys) if (k.marks?.ball) k.marks = { ...k.marks, ball: { ...k.marks.ball, kind: ballKindOf(id) } };
