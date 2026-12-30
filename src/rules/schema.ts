// 負責：動作定義檔（JSON）v2 的型別、驗證，以及把舊版（v1）定義自動升級成 v2。
// 新增動作只要照這個格式寫一份 JSON 放進 src/actions/，不用改任何 .ts。
// 不負責：執行規則（engine.ts）、計分（score.ts）、載入檔案（registry.ts）。
//
// 關鍵點名稱用 pose/landmarks.ts 的英文名，另外可用虛擬點：
// mid_hip = 左右髖中點，mid_shoulder、mid_knee… 以此類推（mid_ + 去掉 left_/right_ 的名稱）。
// best_hip = 左右兩側中看得比較清楚的那一側。同一個 metric 裡的 best_ 點一律取同一側（見 metrics.ts）。
// dom_wrist = 慣用手那一側（設定頁選左右手），off_wrist = 另一側。
//
// mode: "rep" = 反覆動作，每幀跑狀態機數次數（engine.ts）。
// mode: "trial" = 單次技術動作（扣球、上籃、起跑）：從逐幀量偵測事件（離地、著地、踏步…），
// 觸發事件出現就自動切出一次評量，算彙總量（features）、檢查、分數（trial.ts）。不需要按任何按鈕。

import type { ToleranceLevel } from '../config';
import { isLandmarkName } from '../pose/landmarks';

export const SCHEMA_VERSION = 2;

export type Severity = 'safety' | 'form' | 'polish';
export const SEVERITY_RANK: Record<Severity, number> = { safety: 0, form: 1, polish: 2 };
/** safety 的顯示名稱是「優先」：先提醒的項目。系統不從動作外觀判斷受傷風險，所以不叫「安全」 */
export const SEVERITY_LABEL: Record<Severity, string> = { safety: '優先', form: '動作', polish: '細節' };

/**
 * 每一項回饋是哪一種資訊（第四階段 P0-4）。第四種「無法判定」不是固定的類型：看不清楚、不確定是不是這個動作時，任何一項都會變成無法判定。
 * measured = 直接量測：骨架點在畫面上的位置、先後、次數、時間直接算出（例：手有沒有高過頭、反應時間），不需要推深度；仍受骨架點準不準影響。
 * estimated = 模型推估：要推第三維或物理量（3D 關節角度、角速度、距離、球的位置），單一鏡頭的誤差可能不小。
 * observe = 教學觀察提示：用外觀當代理指標，只提醒老師去看，不能確認真正的狀態（例：膝距比不等於膝足對位，左右膝角差不等於出力）。
 */
export type InfoType = 'measured' | 'estimated' | 'observe';
export const INFO_LABEL: Record<InfoType, string> = { measured: '直接量測', estimated: '模型推估', observe: '教學觀察提示' };
export const INFO_NOTE: Record<InfoType | 'undetermined', string> = {
  measured: '骨架點在畫面上的位置、先後、次數或時間直接算出，不需要推深度；骨架點本身仍可能有誤差。',
  estimated: '單一鏡頭推估的 3D 角度、速度、距離或球的位置，誤差可能不小，門檻附近請以老師觀察為準。',
  observe: '外觀的代理指標，只是提醒老師去看，不能確認真正的狀態（例如出力、關節受力、受傷風險）。',
  undetermined: '看不清楚、或不能確定是不是這個動作時，這一項不評，不代表做錯。',
};

export type SpeedAxis = 'any' | 'h' | 'up';

export type MetricDef =
  | { fn: 'angle'; points: [string, string, string] }        // 以中間點為頂點的夾角（度）
  | { fn: 'incline'; points: [string, string] }               // 線段與垂直線夾角（度）
  | { fn: 'ratio'; points: [string, string, string, string] } // 水平距離比 d(p0,p1)/d(p2,p3)
  | { fn: 'lineOffset'; points: [string, string, string] }    // p1 偏離 p0→p2 直線量，正 = 往下
  | { fn: 'height'; points: [string, string] }               // p0 比 p1 高多少（公尺），正 = 在上方
  | { fn: 'vertical'; points: [string, string] }             // p0 比 p1 高多少，以「身高」為單位（畫面座標，需要對位時的身高校正）
  | { fn: 'kneeLine'; points: [string, string, string, string, string, string] } // 左右髖、左右膝、左右踝：兩膝距離 ÷（兩髖距離與兩踝距離的平均）。1 = 膝蓋在髖和腳踝連線的中間，變小 = 往內靠；腳張多開都能比
  | { fn: 'lateral'; points: [string, string, string, string] } // p0 相對 p1 往慣用側偏多少（以 p2→p3 距離正規化）
  | { fn: 'absDiff'; of: [string, string] }                   // 兩個 metric 差的絕對值（左右對稱差）
  /** 多個 metric 取最小 / 最大 / 平均。all = 要全部都有值才算（例：前後腳的膝角，只看得到一隻腳時分不出是哪隻） */
  | { fn: 'min' | 'max' | 'avg'; of: string[]; all?: boolean }
  | { fn: 'mix'; of: string[]; weights: number[] }           // 幾個 metric 各乘上權重再相加；少一個就不給值。例：手抬多高（公尺）＋手肘張開幾度 ÷ 300
  | { fn: 'rate'; of: string }                                // 另一個 metric 每秒的變化量（角度 → 角速度）
  | { fn: 'median'; of: string; ms?: number; frames?: number } // 另一個 metric 最近 ms 毫秒（預設 133）的中位數：濾掉單幀跳動（手腕偶爾被認錯邊），延遲約 ms/2。frames 是舊寫法，當作 30 FPS 的幀數換算成毫秒
  | { fn: 'stanceHeight' }                                    // 髖部離較低那隻腳多高 ÷ 腿長（大腿＋小腿）：站直約 0.95，深蹲約 0.5。和身高、拍攝距離無關，用來分辨「身體有沒有往下」
  | { fn: 'imgX'; point: string }                             // 點在畫面的水平位置（以畫面高為單位）：看整個人有沒有移動
  /**
   * 膝蓋角度，從畫面上「髖部比腳踝高多少 ÷ 站直時高多少」換算（rules/standRef.ts）。只適用兩腳踩在原地一起蹲的動作。
   * of = 立體座標的膝角，只用來認「現在是不是站直」。還沒看過站直、人換了位置、鏡頭在動時不給值。
   * leg = 只看這一條腿，用髖到腳踝的直線距離（前後腳分開的弓箭步）；只在側面拍時給值，腿朝向鏡頭時畫面上會變短
   * fallback = 鏡頭動過、換算不出來時，改用立體座標的膝角扣掉平均偏差。沒動過鏡頭、只是還沒看過站直：count（計次用）用原本的立體角度；depth（評深度用）不給值
   */
  | { fn: 'kneeByHeight'; of: string; leg?: 'left' | 'right'; fallback?: 'count' | 'depth' }
  | { fn: 'coalesce'; of: string[] }                          // 依序取第一個有值的 metric
  | { fn: 'imgSpread'; points: [string, string, string, string] } // 畫面上的左右距離比 (p0−p1) ÷ (p2−p3)：不用推深度，斜著拍也準；側面拍（p2、p3 疊在一起）時不給值
  | { fn: 'torsoLen' }                                        // 軀幹在畫面上的長度（以畫面高為單位）：和 imgX 相除 = 移動了幾個軀幹長
  | { fn: 'speed'; point: string; axis?: SpeedAxis }          // 關鍵點相對髖部中心的速度（公尺/秒），見 kinematics.velocity
  | { fn: 'elev'; point: string }                             // 點在畫面中的高度，以「身高」為單位、往上為正（需要身高校正；用來判斷離地、著地、起跳高度）
  | { fn: 'xpos'; point: string }                             // 點在畫面中的水平位置，以「身高」為單位（需要身高校正；側面拍攝時可量步幅）
  | { fn: 'distance'; points: [string, string] }             // 兩點的三維距離（公尺），例：兩手腕距離 → 雙手持球
  | { fn: 'forward'; points: [string, string] }              // p0 在 p1 前方多少（公尺），「前」= 臉朝的方向（鼻子相對耳朵），適用側面拍攝
  | { fn: 'yaw'; points: [string, string] }                  // p0→p1 線段在水平面上的方向角（度，0–180），例：肩線轉動
  | { fn: 'frontYaw'; points: [string, string] }             // p0→p1 線段偏離「和鏡頭平行」幾度（−90–90，正對鏡頭 = 0）：正面拍時看肩線、髖線轉了多少
  | { fn: 'twist'; points: [string, string, string, string] } // p0→p1 和 p2→p3 在水平面上的夾角（−90–90 度），例：肩線相對髖線（肩髖分離）
  | { fn: 'detrend'; of: string; ms: number; angle?: boolean; abs?: boolean } // 另一個 metric 減去它最近 ms 毫秒的中位數：只看「相對剛才的姿勢」變了多少，固定的偏差（拍攝角度、手的位置）會扣掉。angle = 差值折成 −90–90 度；abs = 取絕對值
  | { fn: 'abs'; of: string }                                // 另一個 metric 的絕對值
  | { fn: 'angSpeed'; points: [string, string] }             // p0→p1 線段方向每秒轉幾度（不分方向），例：前臂角速度
  | { fn: 'vis'; point: string }                             // 點的 visibility（0–1）。不能拿來判斷有沒有背對鏡頭：真人影片裡，背對時鼻子也有 0.9 以上（AUDIT §53）
  | { fn: 'imgDist'; points: [string, string] }              // 兩點在畫面上的距離，以 p0 那個人的軀幹長度為單位（多人時不需要身高校正）
  | { fn: 'sizeRate'; role?: string }
  | { fn: 'ballAbove'; point: string };                      // 球心比 point 高幾個身高（畫面座標，需要身高校正與球體偵測；球碰到畫面邊緣時不給值）                       // 這個人在畫面上變小的速度（每秒，正 = 遠離鏡頭）；同一人前後比可看出減速

export type Op = '<' | '>';

export interface Transition { to: string; metric: string; op: Op; value: number }
export interface PhaseDef { id: string; label: string; transitions: Transition[] }

/**
 * 「這是不是目標動作」的條件：feature 有把握算出來、而且落在 range 外 = 明確不是這個動作，不算嘗試、也不給回饋。
 * 只能放「身分」條件（例：深蹲要兩膝都彎、髖部要往下；走路時只有一膝彎），不能放「做得好不好」的條件——
 * 那些寫在 checks，做不好仍然算一次。
 */
export interface RepRequirement {
  feature: string;
  range: [number | null, number | null];
  /** 這一下沒把握算出 feature 時怎麼辦：count = 照算（預設）；reject = 不確認（列為「無法判定」，不計入有效次數）。例：伏地挺身看不到腳時無法確認身體是橫的 */
  ifUnknown?: 'count' | 'reject';
  /** 只差這一項、而且比下限小時，跟學生說的一句話（例：做太快，先後量不到）。省略 = 安靜略過 */
  hint?: string;
}

export interface UpCycle { type: 'cycle'; direction: 'up'; metric: string; startAbove: number; enterAbove: number; exitBelow: number; restBelow?: number; relative?: RelativeCycle; requires?: RepRequirement[] }

/**
 * 往上型動作改看「相對變化」：連續墊球時手臂一直伸在前面，不會放到 exitBelow，只看固定門檻會一下都不算。
 * 從這一下之前（最近 0.6 秒）的最低點往上抬超過 rise 才算（startAbove、enterAbove 也要過）；從最高點放下 fall 以上、
 * 而且放下這一下幅度的一半，就算做完。phases 是「準備、進行中、到位」三個階段，由計次決定，不看 transitions。
 * floor：算幅度時，最低點最多只從這個高度算起。例：連續自傳時手一直舉在頭上，第一下是從身體旁邊舉上來的，
 * 不能要求手放回一半那麼低才算做完。
 */
export interface RelativeCycle { rise: number; fall: number; floor?: number; phases: [string, string, string] }

export type RepRule =
  /** 往下再回來的週期動作。遲滯：須先 < enterBelow，再 > exitAbove 才算一次；只過 startBelow 就回來算「半次」 */
  | { type: 'cycle'; direction?: 'down'; metric: string; startBelow: number; enterBelow: number; exitAbove: number; requires?: RepRequirement[] }
  /**
   * 往上再回來的週期動作（舉手投籃、揮拍）。須先 > enterAbove，再 < exitBelow 才算一次。
   * restBelow：手回到這裡就算「放下了」——開始前先到這裡才準備好，做完回到這裡就結束這一下。省略 = exitBelow。
   * 沒舉到 enterAbove 就放下的，仍要低於 exitBelow 才算「半次」：舉球前上下晃一下不會被切成兩下。
   */
  | UpCycle
  /** 維持型動作（棒式）：在 phase 內、且沒有安全違規時累計秒數；每滿一秒算一個評分區間 */
  | { type: 'hold'; phase: string };

/**
 * 事件時間的寫法：事件名稱，可加減毫秒。例："takeoff"、"landing+300ms"、"takeoff-2500ms"。
 * 事件名稱是 events 裡定義的，或 trigger 的 start / end。
 */
export type EventRef = string;

/**
 * 一次動作的彙總量。rep 模式的 window 只能是 "rep"（這一下從開始到結束）；
 * trial 模式的 window 是兩個事件時間 [開始, 結束]。
 */
export type FeatureDef =
  /** leadMs（只有 rep 視窗）：這一下開始前多久也算進來，但不會算到上一下。例：投籃是先蹲、手才往上，從手往上開始算會漏掉最彎的那一刻 */
  | { fn: 'min' | 'max' | 'mean'; metric: string; window: 'rep' | [EventRef, EventRef]; leadMs?: number }
  /** 這一次動作花了幾秒 */
  | { fn: 'duration'; window: 'rep' | [EventRef, EventRef] }
  /** 某個事件那一刻的值 */
  | { fn: 'valueAt'; metric: string; at: EventRef }
  /** 視窗內的最大值 − 視窗開始那一刻的值（例：起跳高度 = 髖部最高點 − 起跳前的髖部高度） */
  | { fn: 'rise'; metric: string; window: [EventRef, EventRef] }
  /**
   * 視窗內最後一段「不動」的中位數：連續 holdMs 毫秒，最大值和最小值差不到 within，when 的條件也都符合（例：跳之前站直的髖部高度）。
   * 沒有不動的一段就沒有值，不拿動作中的值代替
   */
  | { fn: 'still'; metric: string; window: [EventRef, EventRef]; holdMs: number; within: number; when?: { metric: string; range: [number | null, number | null] }[] }
  /** 從 from 到 to 幾秒；to 比 from 早時為負（例：雙臂上擺比起跳早多少） */
  | { fn: 'timeBetween'; from: EventRef; to: EventRef }
  /** 視窗內某個重複事件發生幾次（例：助跑步數） */
  | { fn: 'count'; event: string; window: [EventRef, EventRef] }
  /** before 之前某個重複事件的第 index 個間隔（秒），-1 = 最後一個間隔、-2 = 倒數第二個 */
  | { fn: 'interval'; event: string; index: number; before: EventRef }
  /** 某個 metric 在重複事件第 index 次與前一次之間的變化（例：髖部水平位置 → 步幅），abs = 取絕對值 */
  | { fn: 'deltaAt'; metric: string; event: string; index: number; before: EventRef; abs?: boolean }
  /** 兩個 feature 相除 */
  | { fn: 'ratio'; a: string; b: string }
  /** 依序取第一個有值的 feature（例：運球高度優先用球，看不到球時用手） */
  | { fn: 'coalesce'; of: string[] }
  /** 兩個 feature 相減（a − b），abs = 取絕對值 */
  | { fn: 'diff'; a: string; b: string; abs?: boolean }
  /** 視窗內最大值 − 最小值（例：肩線轉動幅度） */
  | { fn: 'range'; metric: string; window: 'rep' | [EventRef, EventRef] }
  /** 視窗內方向角（yaw，0–180 度）實際轉過的範圍：跨過 0／180 交界、左右點認反都不會被誤算成大轉動（例：骨盆有沒有轉身） */
  | { fn: 'turn'; metric: string; window: 'rep' | [EventRef, EventRef] }
  /**
   * 這個量「往上變最多的那一段」走到一半的時刻（從這一下開始算幾秒；開始前是負的）。幾個部位各算一個，相減就是誰先誰後（例：髖先轉、肩膀晚幾秒）。
   * 用走到一半的時刻，不用最快的那一格：單一鏡頭會把轉動的角度少算，但不會改變先後。
   * 變化不到 minRise 就沒有值（沒有動，談不上先後）。until：只看到這個量還有最高的八成為止，後面是轉回準備姿勢，不算。
   * size：不要時間，要這一段變了多少（例：手肘伸直了幾度，不含轉回來時放下手的那一次）。
   */
  | { fn: 'halfRise'; metric: string; window: 'rep'; minRise: number; until?: string; leadMs?: number; size?: boolean }
  /** 起跳腳（最後離地的那隻腳）和慣用手同一側 = 1，不同側 = 0（例：上籃同手同腳） */
  | { fn: 'sameSide'; event: string }
  /** 這次的 feature 減去「之前被分類為 class 的那幾次」的平均（例：切球的準備動作和自己的殺球比） */
  | { fn: 'vsClass'; feature: string; class: string };

/** trial 模式的分類（例：殺球／切球）。依序找第一個條件全部成立的類別，都不成立就是 default。信心度只寫進 console 與老師報告 */
export interface ClassifyDef {
  rules: { class: string; when: { feature: string; range: [number | null, number | null] }[] }[];
  default: string;
  /** 類別的中文名稱（給老師報告） */
  labels?: Record<string, string>;
}

/** trial 模式的事件偵測器（rules/events.ts） */
export type EventDef =
  /** 兩腳（elev metric）都離開地面超過門檻：起跳。when = 起跳那一刻還要滿足的條件（例：身體直立，排除波比跳往後跳成棒式）；must = 量不到也不算起跳 */
  | { detector: 'leaveGround'; metrics: [string, string]; when?: { metric: string; range: [number | null, number | null]; must?: boolean }[] }
  /** after 事件之後，任一腳回到地面：著地 */
  | { detector: 'touchGround'; metrics: [string, string]; after: string }
  /** 每一次踏步（任一腳從空中回到地面）。會重複發生 */
  | { detector: 'footStrike'; metrics: [string, string] }
  /** 每一次踏步，看腳在畫面上停住了沒（不看離地多高，助跑朝鏡頭來也能用）。feet = 左、右腳的 [水平, 垂直] 位置（xpos、elev）；minStep = 移動至少幾個身高才算一步。會重複發生 */
  | { detector: 'footPlant'; feet: [[string, string], [string, string]]; minStep: number }
  /** metric 往上（下）穿過 value，含遲滯。會重複發生 */
  | { detector: 'crossAbove' | 'crossBelow'; metric: string; value: number; hysteresis?: number; armedWithinMs?: number }
  /** within 兩個事件之間 metric 的最大（最小）值發生的時間 */
  | { detector: 'peak' | 'trough'; metric: string; within: [EventRef, EventRef]; peakStrict?: boolean }
  /** 系統事件：由 app 通知（例：起跑訊號 signal、「各就位」marks） */
  | { detector: 'system' }
  /** after 事件之後 ms 毫秒 */
  | { detector: 'timer'; after: string; ms: number }
  /**
   * after 事件之後，metric 第一次比「after 那一刻的值」多出 delta（或少於 −delta）的時間，
   * 再往回找到離基準不到 delta/3 的最後一幀（減少門檻延遲）。例：起跑訊號後腳第一次抬起 → 反應時間
   */
  | { detector: 'rise'; metric: string; after: string; delta: number; within?: number };

/** trial 模式：什麼時候切出一次評量 */
export interface TriggerDef {
  /** 開始事件（例：takeoff） */
  start: string;
  /** 結束事件（例：landing） */
  end: string;
  /** 另一個結束事件：和 end 哪個先發生就用哪個（例：球落回手上，或球飛出畫面沒回來、等滿 1.8 秒） */
  orEnd?: string;
  /**
   * 連續做的動作：還沒等到結束事件，開始事件又發生，而且離這次開始至少這麼久（毫秒）→ 這次到此為止，下一次從那裡開始。
   * 例：連續舉球，球落回來那一段沒看到，下一次碰球又往上飛。太接近的不理（球在最高點附近的跳動）。省略 = 不理
   */
  restartMs?: number;
  /** 結束事件之後再收多久的資料（看落地緩衝、收臂） */
  endPlusMs?: number;
  /** 開始事件之前要保留多久的資料（看助跑、擺臂） */
  preRollMs: number;
  /** 兩次評量之間的最短間隔 */
  cooldownMs: number;
  /** 開始之後最多等多久結束事件，等不到就放棄這次（不說話） */
  maxMs?: number;
  /** 開始那一刻要滿足的條件，不滿足就不算一次（例：起跳時身體是直立的，不是做波比跳趴下時腳離地） */
  requires?: { metric: string; range: [number | null, number | null] }[];
  /**
   * 結束後用 feature 再確認一次「這真的是這個動作」，任一項不符合就整次丟掉：不算次數、不講話，只記在 console。
   * 例：投球前身體是直立的、投完身體前傾不超過 90 度（不是波比跳趴下）。算不出來的項目不擋。
   */
  accept?: { feature: string; range: [number | null, number | null] }[];
  /** 重看、並排比較時對齊哪個事件；省略 = 開始事件。例：羽球的開始是舉手，每個人舉多久不一樣，要對齊「揮到最高」 */
  keyEvent?: string;
}

export interface CheckDef {
  id: string;
  label: string;
  /** 逐幀檢查：看這個 metric。與 feature 二選一 */
  metric?: string;
  /** 只在這些 phase 檢查；省略 = 全程。只用於逐幀檢查 */
  phases?: string[];
  /** 彙總檢查：一次動作結束時看這個 feature。與 metric 二選一 */
  feature?: string;
  /** [下限, 上限]，null = 不設限 */
  range: [number | null, number | null];
  /** 給學生的一句話：具體動作語言，不評論身體 */
  cue: string;
  /** 上一下沒做到、這一下做到時的稱讚（省略用通用的一句） */
  praise?: string;
  severity: Severity;
  /** 違規時要變色的骨架部位 */
  parts: string[];
  /** 寬鬆度縮放的基準量（與 metric 同單位），省略用 CONFIG.rules.defaultSlack */
  slack?: number;
  /** 計分權重，省略依 severity 用 CONFIG.score.weights */
  weight?: number;
  /** 用到的關鍵點可信度低於此值，這項就跳過：不顯示、不提示、不計分。省略用 CONFIG.rules.defaultMinConfidence */
  minConfidence?: number;
  /** trial 有 classify 時：只在這些類別檢查（例：["smash"]），其他類別不檢查也不計分 */
  onlyFor?: string[];
  /** 資訊類型（見 InfoType）。內建動作每一項都要寫；匯入的規則沒寫時一律當成「教學觀察提示」 */
  infoType?: InfoType;
}

/** 彙總量的 leadMs 最多多久；引擎也只留這麼長 */
export const MAX_LEAD_MS = 1500;

export const CATEGORIES = ['體能', '籃球', '排球', '桌球', '羽球', '田徑', '棒壘球'] as const;
export type Category = (typeof CATEGORIES)[number];

/** 老師細節的儀表：[metric, 標籤, 單位, 刻度下限?, 刻度上限?]。角度預設 0–180。 */
export type DisplayDef = [string, string, string, number?, number?];

export interface ActionDef {
  schemaVersion: 2;
  id: string;
  name: string;
  /** rep = 反覆動作，數次數；trial = 單次技術動作，一次一評 */
  mode: 'rep' | 'trial';
  /** 同時追幾個人，預設 1（接力 = 2） */
  numPoses?: 1 | 2;
  /** 多人時的角色：關鍵點寫成「角色:點」，例 "receiver:left_wrist"。assign = 兩人都出現時怎麼決定誰是誰 */
  roles?: { names: string[]; assign: 'nearFirst' | 'farFirst' | 'leftFirst' | 'rightFirst' };
  /** 分類，選單依此分組；省略 = 體能 */
  category?: Category;
  /** 一句話說明這個動作在練什麼 */
  summary?: string;
  view: 'side' | 'front' | 'oblique45' | 'rearOblique';
  viewHint: string;
  /** 對位框形狀：tall = 站姿（預設），wide = 趴姿 */
  guide?: 'tall' | 'wide';
  /** 計數最少需要看到的點。缺了會在畫面上給具體指引（例如「讓鏡頭看到你的腳踝」）。只影響單項檢查的點不要放這裡，那些看不到時會安靜跳過 */
  landmarksRequired: string[];
  metrics: Record<string, MetricDef>;
  features?: Record<string, FeatureDef>;
  display: DisplayDef[];
  /** rep 必填。trial 省略時用 TRIAL_PHASES（只給畫面顯示） */
  phases: PhaseDef[];
  /** rep 必填 */
  repRule?: RepRule;
  /** trial：事件偵測器 */
  events?: Record<string, EventDef>;
  /** trial 必填：何時切出一次評量 */
  trigger?: TriggerDef;
  /**
   * 選填：確認「真的是這個動作」的證據。看得清楚的證據裡至少 need 項成立才算有效辨識；
   * 都看得到、只差一項 = 待改善，說出少了什麼（不計入次數）；看不到、或差很多 = 無法確認（算一次嘗試，列為無法判定）。每一項都不是必要條件，所以某一項做不標準不會讓這一次消失。
   */
  identify?: { need: number; /** 證據一項都量不到時，要學生怎麼做（例：先站直不動，再往上跳）；省略 = 請他全身入鏡 */ hint?: string; evidence: { feature: string; range: [number | null, number | null]; label: string }[] };
  /** 規則版本：改門檻或判斷方式時要加號；不同版本的結果不能直接比較 */
  ruleVersion?: string;
  /** 事件的中文名稱（時間軸標記用） */
  eventLabels?: Record<string, string>;
  /** 規則的教學與科學依據（教師模式「規則說明」與 docs/RULES.md 用） */
  science?: ScienceNote;
  /** trial 選填：把每次評量分類（例：殺球／切球） */
  classify?: ClassifyDef;
  /** 老師報告要列的量（學生畫面不顯示）。heightCm = 這個量以身高為單位，另外用全班平均身高換算成公分（標為推估） */
  reportFields?: { feature: string; label: string; unit: string; digits?: number; heightCm?: boolean }[];
  /** trial 選填：每次評量後唸給學生聽的一個量（例：「反應 0.18 秒」），取代「好！第 N 次」 */
  announce?: { feature: string; label: string; unit: string; digits?: number };
  checks: CheckDef[];
  /**
   * 這個動作需要的前置條件。calibration = 要先完成身高校正才能開始（有用到 vertical / elev / xpos 時）；
   * startSignal = 由系統發出起跑口令與訊號（各就位 → 預備 → 隨機 1–3 秒 → 嗶），並偵測搶跑
   */
  needs?: {
    calibration?: boolean; startSignal?: boolean; objects?: 'ball'[];
    /** 每秒至少要分析幾張才抓得到這個動作（快速揮臂、起跳）。達不到時提醒老師會漏掉，不影響判斷 */
    minFps?: number;
    /** 球在頭上方飛的動作（舉球）：另外用「哪裡在動」找球（objects/ballMotion.ts），鏡頭要固定。要和 objects: ["ball"] 一起寫 */
    overheadBall?: boolean;
    /** 出手後看手腕有沒有往下壓（hands/）：側面拍才看得到；只是提醒，不影響評等 */
    wristSnap?: boolean;
  };
  /** 覆寫全域的寬鬆度倍率（見 CONFIG.rules.toleranceFactor） */
  tolerance?: Partial<Record<ToleranceLevel, number>>;
  defaults: { sets: number; reps: number };
  /** 這個動作系統看不到、不會判定的事（例：球有沒有打到、球速、出力、受傷風險）。給老師看，學生畫面不顯示 */
  cannot?: string[];
  /** 次數單位：「下」或「秒」 */
  unit: string;
}

/** 真人影片驗證程度：none = 沒有；limited = 少數幾支公開影片；videos = 有逐格計數比對（開發集）；class = 真實課堂 */
export type ValidationLevel = 'none' | 'limited' | 'videos' | 'class';
export const VALIDATION_LABEL: Record<ValidationLevel, string> = {
  none: '還沒有用真人影片驗證，或拿影片核對時沒有通過', limited: '只用少數公開影片看過，沒有量化準確率', videos: '用公開影片和逐格計數比對過次數（開發時用過的影片，不是獨立驗證）；動作品質沒有和專家比對', class: '在真實課堂驗證過',
};
export interface ScienceNote {
  /** 技術教學要點 */
  teaching: string[];
  /** 可量測的動作特徵（系統實際在量什麼） */
  measures: string[];
  /** 門檻怎麼來：literature = 有文獻；teaching = 依教學慣例；video = 用影片調的 */
  thresholds: { check: string; basis: 'literature' | 'teaching' | 'video'; note: string }[];
  sources: { title: string; url: string }[];
  limits: string[];
  /** 初學者適用性 */
  novice: string;
  validation: { level: ValidationLevel; note: string };
}

export const VIEW_LABEL: Record<ActionDef['view'], string> = { side: '側面', front: '正面', oblique45: '斜 45 度', rearOblique: '斜後方' };

/** trial 動作沒寫 phases 時的預設階段（只給老師細節顯示） */
export const TRIAL_PHASES: PhaseDef[] = [
  { id: 'waiting', label: '準備', transitions: [] },
  { id: 'inTrial', label: '動作中', transitions: [] },
  { id: 'review', label: '評量', transitions: [] },
];

/** 解析事件時間寫法："landing+300ms" → { name: 'landing', offsetMs: 300 } */
export function parseEventRef(ref: string): { name: string; offsetMs: number } | null {
  const m = /^([A-Za-z_][\w]*)(?:([+-])(\d+)ms)?$/.exec(ref);
  if (!m) return null;
  return { name: m[1], offsetMs: m[2] ? (m[2] === '-' ? -1 : 1) * parseInt(m[3], 10) : 0 };
}

/** trial 動作可用的事件名稱：events 裡的 + trigger 的 start / end */
export function eventNames(a: Pick<ActionDef, 'events' | 'trigger'>): Set<string> {
  const n = new Set(Object.keys(a.events ?? {}));
  if (a.trigger) { n.add(a.trigger.start); n.add(a.trigger.end); }
  return n;
}

/** feature 參照的 metric（給 checkMetric 與儀表用） */
export function featureMetric(f: FeatureDef): string | undefined {
  return 'metric' in f ? f.metric : undefined;
}

/** 補上 trial 動作省略的欄位 */
export function normalizeAction(a: ActionDef): ActionDef {
  if (a.mode === 'trial' && (!a.phases || a.phases.length === 0)) return { ...a, phases: TRIAL_PHASES };
  return a;
}

export function isPointName(s: string, roles?: string[]): boolean {
  const i = s.indexOf(':');
  if (i > 0) return !!roles?.includes(s.slice(0, i)) && isPointName(s.slice(i + 1));
  if (isLandmarkName(s)) return true;
  for (const pre of ['mid_', 'best_', 'dom_', 'off_']) if (s.startsWith(pre)) return isLandmarkName(`left_${s.slice(pre.length)}`);
  return false;
}

/** 這項檢查實際看的 metric（彙總檢查就看 feature 的來源 metric） */
export function checkMetric(a: Pick<ActionDef, 'features'>, c: CheckDef): string | undefined {
  if (c.metric) return c.metric;
  const f = c.feature ? a.features?.[c.feature] : undefined;
  return f ? featureMetric(f) : undefined;
}

/** 這項要先看過這個人站直才量得到（髖部高度換算的膝角）。沒評到時該說「先站直停一下」，不是換個角度拍 */
export function needsStanding(a: Pick<ActionDef, 'features' | 'metrics'>, c: CheckDef): boolean {
  const m = checkMetric(a, c);
  return !!m && a.metrics[m]?.fn === 'kneeByHeight';
}

/** metric 用到的關鍵點（不展開 of 參照） */
export function metricPoints(m: MetricDef): string[] {
  if ('points' in m) return m.points;
  if ('point' in m) return [m.point];
  return [];
}

/** metric 參照的其他 metric */
export function metricRefs(m: MetricDef): string[] {
  if (m.fn === 'rate' || m.fn === 'median' || m.fn === 'detrend' || m.fn === 'abs' || m.fn === 'kneeByHeight') return [m.of];
  if ('of' in m && Array.isArray(m.of)) return m.of;
  return [];
}

/** feature 參照的其他 feature */
export function featureRefs(f: FeatureDef | undefined): string[] {
  if (!f) return [];
  if (f.fn === 'ratio' || f.fn === 'diff') return [f.a, f.b];
  if (f.fn === 'coalesce') return f.of;
  return f.fn === 'vsClass' ? [f.feature] : [];
}

/** 找第一個循環參照；沒有就回傳 null。也擋住超過 64 層的長鏈 */
export function findCycle(names: string[], refs: (n: string) => string[]): string[] | null {
  const done = new Set<string>();
  const walk = (n: string, path: string[]): string[] | null => {
    if (path.includes(n)) return [...path.slice(path.indexOf(n)), n];
    if (done.has(n)) return null;
    if (path.length > 64) return path.slice(0, 4);
    for (const r of refs(n)) { const c = walk(r, [...path, n]); if (c) return c; }
    done.add(n);
    return null;
  };
  for (const n of names) { const c = walk(n, []); if (c) return c; }
  return null;
}

// ───────────── v1 → v2 ─────────────

interface CheckDefV1 extends Omit<CheckDef, 'feature'> { metric: string; evaluate?: 'frame' | 'repMin' | 'repMax' }

/**
 * 舊版定義檔（沒有 schemaVersion）自動升級：
 * evaluate: "repMin" / "repMax" 的檢查改成 feature（fn: min / max，window: rep），其餘欄位不變。
 * 已經是 v2 的原樣回傳。老師以前匯出的 JSON 因此仍可匯入。
 */
export function upgradeAction(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const a = raw as Record<string, unknown>;
  if (a.schemaVersion !== undefined) return raw;
  const features: Record<string, FeatureDef> = { ...((a.features as Record<string, FeatureDef>) ?? {}) };
  const checks = ((a.checks as CheckDefV1[]) ?? []).map((c) => {
    const { evaluate, ...rest } = c;
    if (evaluate !== 'repMin' && evaluate !== 'repMax') return rest;
    const fn = evaluate === 'repMin' ? 'min' : 'max';
    const name = `${c.metric}_${fn}`;
    features[name] = { fn, metric: c.metric, window: 'rep' };
    const { metric: _m, phases: _p, ...noMetric } = rest;
    return { ...noMetric, feature: name };
  });
  const { checks: _c, features: _f, ...others } = a;
  return { schemaVersion: SCHEMA_VERSION, ...others, mode: a.mode ?? 'rep', features, checks };
}

// ───────────── 驗證 ─────────────

const isRange = (r: unknown): boolean => Array.isArray(r) && r.length === 2 && r.every((x) => x === null || typeof x === 'number');

/** 驗證 v2 動作定義；回傳錯誤訊息陣列，空陣列代表合格。 */
export function validateAction(raw: unknown): string[] {
  const errs: string[] = [];
  const a = raw as Partial<ActionDef>;
  if (!a || typeof a !== 'object') return ['不是 JSON 物件'];
  if (a.schemaVersion !== SCHEMA_VERSION) errs.push(`schemaVersion 必須是 ${SCHEMA_VERSION}`);
  for (const k of ['id', 'name', 'view', 'viewHint', 'unit'] as const) {
    if (typeof a[k] !== 'string') errs.push(`缺少字串欄位 ${k}`);
  }
  if (a.mode !== 'rep' && a.mode !== 'trial') errs.push('mode 必須是 rep 或 trial');
  const trial = a.mode === 'trial';
  if (a.numPoses !== undefined && a.numPoses !== 1 && a.numPoses !== 2) errs.push('numPoses 只能是 1 或 2');
  if (a.roles && (a.numPoses ?? 1) < a.roles.names.length) errs.push('roles 的人數比 numPoses 多');
  if (a.view && !Object.hasOwn(VIEW_LABEL, a.view)) errs.push('view 必須是 side / front / oblique45 / rearOblique');
  if (a.category !== undefined && !(CATEGORIES as readonly string[]).includes(a.category)) errs.push(`category 必須是 ${CATEGORIES.join(' / ')}`);
  if (!a.defaults || typeof a.defaults.sets !== 'number' || typeof a.defaults.reps !== 'number') errs.push('缺少 defaults.sets / defaults.reps');
  if (a.tolerance) for (const [k, v] of Object.entries(a.tolerance)) {
    if (!['beginner', 'normal', 'advanced'].includes(k) || typeof v !== 'number' || v <= 0) errs.push(`tolerance.${k} 必須是正數`);
  }

  if (!Array.isArray(a.landmarksRequired)) errs.push('缺少 landmarksRequired');
  else for (const p of a.landmarksRequired) if (!isPointName(p, a.roles?.names)) errs.push(`landmarksRequired 有未知關鍵點 ${p}`);

  const metrics = a.metrics ?? {};
  if (!a.metrics) errs.push('缺少 metrics');
  for (const [name, m] of Object.entries(metrics)) {
    for (const p of metricPoints(m)) if (!isPointName(p, a.roles?.names)) errs.push(`metric ${name} 有未知關鍵點 ${p}`);
    for (const ref of metricRefs(m)) if (!Object.hasOwn(metrics, ref)) errs.push(`metric ${name} 參照不存在的 metric ${ref}`);
    if (m.fn === 'mix' && m.weights.length !== m.of.length) errs.push(`metric ${name} 的 weights 要和 of 一樣多個`);
    if (m.fn === 'sizeRate' && m.role !== undefined && !a.roles?.names.includes(m.role)) errs.push(`metric ${name} 的 role ${m.role} 不存在`);
    if (m.fn === 'median' && m.frames !== undefined && (!Number.isInteger(m.frames) || m.frames < 3 || m.frames > 15)) errs.push(`metric ${name} 的 frames 要是 3–15 的整數`);
    if (m.fn === 'median' && m.ms !== undefined && !(m.ms >= 30 && m.ms <= 600)) errs.push(`metric ${name} 的 ms 要在 30–600`);
    if (m.fn === 'detrend' && !(m.ms >= 1000 && m.ms <= 20000)) errs.push(`metric ${name} 的 ms 要在 1000–20000`);
    if (m.fn === 'speed' && m.axis !== undefined && !['any', 'h', 'up'].includes(m.axis)) errs.push(`metric ${name} 的 axis 必須是 any / h / up`);
  }
  const has = (m: string) => Object.hasOwn(metrics, m);
  const usesScale = Object.values(metrics).some((m) => m.fn === 'vertical' || m.fn === 'elev' || m.fn === 'xpos' || m.fn === 'ballAbove');
  if (Object.values(metrics).some((m) => m.fn === 'ballAbove') && !a.needs?.objects?.includes('ball')) errs.push('有用到 ballAbove 的動作要寫 "needs": { "objects": ["ball"] }');
  if (a.needs?.overheadBall && !(a.needs.objects?.includes('ball') && a.needs.calibration)) errs.push('needs.overheadBall 要和 "objects": ["ball"]、"calibration": true 一起寫（要知道身高才知道球多大）');
  if (usesScale && !a.needs?.calibration) errs.push('有用到 vertical / elev / xpos 的動作要寫 "needs": { "calibration": true }');

  // 事件與觸發（trial）
  const evNames = eventNames(a);
  const refOk = (ref: unknown, where: string) => {
    const r = typeof ref === 'string' ? parseEventRef(ref) : null;
    if (!r) errs.push(`${where} 的事件時間「${String(ref)}」寫法錯誤（例："takeoff"、"landing+300ms"）`);
    else if (!evNames.has(r.name)) errs.push(`${where} 用了不存在的事件 ${r.name}`);
  };
  if (trial) {
    const tr = a.trigger;
    if (!tr) errs.push('trial 動作必須有 trigger');
    else {
      if (!Object.hasOwn(a.events ?? {}, tr.start)) errs.push(`trigger.start ${tr.start} 必須是 events 裡的事件`);
      if (!Object.hasOwn(a.events ?? {}, tr.end)) errs.push(`trigger.end ${tr.end} 必須是 events 裡的事件`);
      if (tr.orEnd !== undefined && !Object.hasOwn(a.events ?? {}, tr.orEnd)) errs.push(`trigger.orEnd ${tr.orEnd} 必須是 events 裡的事件`);
      if (tr.keyEvent !== undefined && !Object.hasOwn(a.events ?? {}, tr.keyEvent)) errs.push(`trigger.keyEvent ${tr.keyEvent} 必須是 events 裡的事件`);
      if (!(tr.preRollMs >= 0) || !(tr.cooldownMs >= 0)) errs.push('trigger.preRollMs / cooldownMs 要是非負數');
      if (tr.restartMs !== undefined && (!(tr.restartMs > 0) || tr.endPlusMs)) errs.push('trigger.restartMs 要是正數，而且不能有 endPlusMs（下一次已經開始了，不能再等）');
      for (const q of tr.requires ?? []) {
        if (!has(q.metric)) errs.push(`trigger.requires 用了不存在的 metric ${q.metric}`);
        if (!isRange(q.range)) errs.push('trigger.requires 的 range 格式錯誤');
      }
      for (const q of tr.accept ?? []) {
        if (!Object.hasOwn(a.features ?? {}, q.feature)) errs.push(`trigger.accept 用了不存在的 feature ${q.feature}`);
        if (!isRange(q.range)) errs.push('trigger.accept 的 range 格式錯誤');
      }
    }
    for (const [name, e] of Object.entries(a.events ?? {})) {
      const ms: string[] = 'metrics' in e ? e.metrics : 'feet' in e ? e.feet.flat() : 'metric' in e ? [e.metric] : [];
      if (e.detector === 'footPlant' && !(e.minStep > 0)) errs.push(`event ${name} 的 minStep 要是正數`);
      for (const m of ms) if (!has(m)) errs.push(`event ${name} 用了不存在的 metric ${m}`);
      if (!['leaveGround', 'touchGround', 'footStrike', 'footPlant', 'crossAbove', 'crossBelow', 'peak', 'trough', 'system', 'timer', 'rise'].includes(e.detector)) errs.push(`event ${name} 的 detector 錯誤`);
      if ((e.detector === 'crossAbove' || e.detector === 'crossBelow') && e.armedWithinMs !== undefined && !(e.armedWithinMs > 0)) errs.push(`event ${name} 的 armedWithinMs 要大於 0`);
      if ((e.detector === 'timer' || e.detector === 'rise') && !evNames.has(e.after)) errs.push(`event ${name} 的 after 事件 ${e.after} 不存在`);
      if (e.detector === 'timer' && !(e.ms > 0)) errs.push(`event ${name} 的 ms 要是正數`);
      if (e.detector === 'rise' && !(e.delta > 0)) errs.push(`event ${name} 的 delta 要是正數`);
      if (e.detector === 'system' && name === 'signal' && !a.needs?.startSignal) errs.push('用到 signal 事件的動作要寫 "needs": { "startSignal": true }');
      if (e.detector === 'touchGround' && !evNames.has(e.after)) errs.push(`event ${name} 的 after 事件 ${e.after} 不存在`);
      if (e.detector === 'leaveGround') for (const q of e.when ?? []) if (!has(q.metric) || !isRange(q.range)) errs.push(`event ${name} 的 when 條件錯誤`);
      if (e.detector === 'peak' || e.detector === 'trough') e.within.forEach((w) => refOk(w, `event ${name}`));
    }
  } else if (a.events || a.trigger || a.classify) errs.push('events / trigger / classify 只用於 trial 動作');
  for (const r of a.reportFields ?? []) if (!Object.hasOwn(a.features ?? {}, r.feature)) errs.push(`reportFields 用了不存在的 feature ${r.feature}`);
  if (a.announce && !Object.hasOwn(a.features ?? {}, a.announce.feature)) errs.push(`announce 用了不存在的 feature ${a.announce.feature}`);
  const classes = new Set(a.classify ? [a.classify.default, ...a.classify.rules.map((r) => r.class)] : []);
  if (a.classify) for (const r of a.classify.rules) for (const q of r.when) {
    if (!Object.hasOwn(a.features ?? {}, q.feature)) errs.push(`classify 的 ${r.class} 用了不存在的 feature ${q.feature}`);
    if (!isRange(q.range)) errs.push(`classify 的 ${r.class} range 格式錯誤`);
  }

  const features = a.features ?? {};
  const FNS = ['min', 'max', 'mean', 'duration', 'valueAt', 'rise', 'still', 'timeBetween', 'count', 'interval', 'deltaAt', 'ratio', 'diff', 'range', 'turn', 'sameSide', 'vsClass', 'coalesce', 'halfRise'];
  for (const [name, f] of Object.entries(features)) {
    if (!FNS.includes(f.fn)) { errs.push(`feature ${name} 的 fn 錯誤`); continue; }
    const where = `feature ${name}`;
    if ('metric' in f && !has(f.metric)) errs.push(`${where} 用了不存在的 metric ${f.metric}`);
    if ((f.fn === 'min' || f.fn === 'max' || f.fn === 'mean') && !('metric' in f)) errs.push(`${where} 缺少 metric`);
    if ('window' in f) {
      if (f.window === 'rep') { if (trial) errs.push(`${where}：trial 動作的 window 要寫成 [開始事件, 結束事件]`); }
      else if (Array.isArray(f.window) && f.window.length === 2 && trial) f.window.forEach((w) => refOk(w, where));
      else errs.push(`${where} 的 window 錯誤（rep 動作只能寫 "rep"）`);
    }
    if (f.fn === 'halfRise') {
      if (trial) errs.push(`${where}：halfRise 只用於 rep 動作`);
      if (!(f.minRise > 0)) errs.push(`${where} 的 minRise 要大於 0`);
      if (f.until !== undefined && !has(f.until)) errs.push(`${where} 用了不存在的 metric ${f.until}`);
    }
    if (!trial && !['min', 'max', 'mean', 'range', 'turn', 'duration', 'ratio', 'diff', 'coalesce', 'halfRise'].includes(f.fn)) errs.push(`${where}：${f.fn} 只用於 trial 動作`);
    if (f.fn === 'turn' && has(f.metric) && a.metrics?.[f.metric]?.fn !== 'yaw') errs.push(`${where}：turn 只能用在 yaw（方向角）metric`);
    if (f.fn === 'valueAt') refOk(f.at, where);
    if (f.fn === 'timeBetween') { refOk(f.from, where); refOk(f.to, where); }
    if ((f.fn === 'count' || f.fn === 'interval' || f.fn === 'deltaAt') && !Object.hasOwn(a.events ?? {}, f.event)) errs.push(`${where} 用了不存在的事件 ${f.event}`);
    if (f.fn === 'interval' || f.fn === 'deltaAt') { refOk(f.before, where); if (!Number.isInteger(f.index) || f.index >= 0) errs.push(`${where} 的 index 要是負整數（-1 = 最後一個）`); }
    if (f.fn === 'coalesce') for (const x of f.of) if (!Object.hasOwn(features, x)) errs.push(`${where} 參照不存在的 feature ${x}`);
    if (f.fn === 'ratio' || f.fn === 'diff') for (const x of [f.a, f.b]) if (!Object.hasOwn(features, x)) errs.push(`${where} 參照不存在的 feature ${x}`);
    if (f.fn === 'sameSide') { const e = (a.events ?? {})[f.event]; if (!e || e.detector !== 'leaveGround') errs.push(`${where} 的 event 必須是 leaveGround 事件`); }
    if (f.fn === 'vsClass') {
      if (!Object.hasOwn(features, f.feature)) errs.push(`${where} 參照不存在的 feature ${f.feature}`);
      if (!a.classify) errs.push(`${where}：vsClass 需要 classify`);
    }
  }

  // 互相參照繞成一圈會讓每一幀無限遞迴
  for (const [kind, refs] of [['metric', (n: string) => (Object.hasOwn(metrics, n) ? metricRefs(metrics[n]) : [])], ['feature', (n: string) => featureRefs(features[n])]] as const) {
    const cyc = findCycle(Object.keys(kind === 'metric' ? metrics : features), refs);
    if (cyc) errs.push(`${kind} 互相參照繞成一圈：${cyc.join(' → ')}`);
  }

  if (a.identify) {
    if (!(a.identify.need >= 1) || a.identify.need > a.identify.evidence.length) errs.push('identify.need 要在 1 到證據數量之間');
    for (const q of a.identify.evidence) {
      if (!Object.hasOwn(features, q.feature)) errs.push(`identify 用了不存在的 feature ${q.feature}`);
      if (!isRange(q.range)) errs.push(`identify 的 ${q.feature} range 格式錯誤`);
    }
  }
  for (const t of a.science?.thresholds ?? []) if (!(a.checks ?? []).some((c) => c.id === t.check)) errs.push(`science.thresholds 的檢查 ${t.check} 不存在`);

  if (!trial && (!Array.isArray(a.phases) || a.phases.length === 0)) errs.push('phases 至少要有一個');
  const phaseIds = new Set((a.phases ?? []).map((p) => p.id));
  for (const p of a.phases ?? []) for (const t of p.transitions) {
    if (!phaseIds.has(t.to)) errs.push(`phase ${p.id} 轉移到不存在的 ${t.to}`);
    if (!has(t.metric)) errs.push(`phase ${p.id} 用了不存在的 metric ${t.metric}`);
  }

  const r = a.repRule;
  if (trial) { if (r) errs.push('trial 動作不用 repRule（用 trigger）'); }
  else if (!r) errs.push('缺少 repRule');
  else if (r.type === 'cycle') {
    if (!has(r.metric)) errs.push(`repRule 用了不存在的 metric ${r.metric}`);
    if (r.direction === 'up') {
      if (!(r.exitBelow < r.startAbove && r.startAbove < r.enterAbove)) errs.push('repRule（up）需滿足 exitBelow < startAbove < enterAbove（遲滯）');
      if (r.relative) {
        if (!(r.relative.rise > 0 && r.relative.fall > 0)) errs.push('repRule.relative 的 rise、fall 要大於 0');
        for (const p of r.relative.phases) if (!phaseIds.has(p)) errs.push(`repRule.relative 的階段 ${p} 不存在`);
        if (r.restBelow !== undefined) errs.push('repRule.relative 和 restBelow 不能一起用');
      }
      if (r.restBelow !== undefined && !(r.exitBelow <= r.restBelow && r.restBelow < r.startAbove)) errs.push('repRule（up）的 restBelow 要在 exitBelow 和 startAbove 之間');
    } else if (!(r.enterBelow < r.startBelow && r.startBelow < r.exitAbove)) errs.push('repRule 需滿足 enterBelow < startBelow < exitAbove（遲滯）');
    for (const q of r.requires ?? []) {
      const f = features[q.feature];
      if (!f) errs.push(`repRule.requires 用了不存在的 feature ${q.feature}`);
      if (!isRange(q.range)) errs.push('repRule.requires 的 range 必須是 [下限或 null, 上限或 null]');
      if (q.ifUnknown !== undefined && q.ifUnknown !== 'count' && q.ifUnknown !== 'reject') errs.push('repRule.requires 的 ifUnknown 必須是 count 或 reject');
      if (q.hint !== undefined && q.range[0] === null) errs.push('repRule.requires 有 hint 時要有下限');
    }
  } else if (r?.type === 'hold') {
    if (!phaseIds.has(r.phase)) errs.push(`repRule.phase ${r.phase} 不存在`);
  } else if (r) errs.push('repRule.type 必須是 cycle 或 hold');

  const ids = new Set<string>();
  for (const c of a.checks ?? []) {
    if (ids.has(c.id)) errs.push(`check id ${c.id} 重複`);
    ids.add(c.id);
    if (!!c.metric === !!c.feature) errs.push(`check ${c.id} 要指定 metric 或 feature 其中一個`);
    if (c.metric && !has(c.metric)) errs.push(`check ${c.id} 用了不存在的 metric ${c.metric}`);
    if (c.feature && !Object.hasOwn(features, c.feature)) errs.push(`check ${c.id} 用了不存在的 feature ${c.feature}`);
    if (c.feature && c.phases) errs.push(`check ${c.id}：彙總檢查不能指定 phases`);
    if (trial && c.metric) errs.push(`check ${c.id}：trial 動作的檢查要用 feature（一次評量結束時判斷）`);
    for (const k of c.onlyFor ?? []) if (!classes.has(k)) errs.push(`check ${c.id} 的 onlyFor 用了不存在的類別 ${k}`);
    if (!isRange(c.range)) errs.push(`check ${c.id} 的 range 必須是 [下限或 null, 上限或 null]`);
    if (!['safety', 'form', 'polish'].includes(c.severity)) errs.push(`check ${c.id} severity 錯誤`);
    if (typeof c.cue !== 'string' || !c.cue) errs.push(`check ${c.id} 缺少 cue`);
    if (c.praise !== undefined && (typeof c.praise !== 'string' || !c.praise)) errs.push(`check ${c.id} 的 praise 要是一句話`);
    if (c.weight !== undefined && !(c.weight >= 0)) errs.push(`check ${c.id} 的 weight 不能是負數`);
    if (c.minConfidence !== undefined && !(c.minConfidence >= 0 && c.minConfidence <= 1)) errs.push(`check ${c.id} 的 minConfidence 要在 0–1 之間`);
    for (const ph of c.phases ?? []) if (!phaseIds.has(ph)) errs.push(`check ${c.id} 用了不存在的 phase ${ph}`);
    for (const p of c.parts ?? []) if (!isPointName(p, a.roles?.names)) errs.push(`check ${c.id} 的 parts 有未知關鍵點 ${p}`);
  }
  for (const [m] of a.display ?? []) if (!has(m)) errs.push(`display 用了不存在的 metric ${m}`);
  return errs;
}

/** 一項回饋的資訊類型。沒寫的（匯入的規則）保守當成「教學觀察提示」 */
export const infoTypeOf = (c: Pick<CheckDef, 'infoType'>): InfoType => c.infoType ?? 'observe';
