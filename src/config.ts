// 負責：全系統的預設門檻與可調參數集中在這裡，程式其他地方不得出現魔術數字。
// 不負責：動作本身的門檻（那些寫在 src/actions/*.json），也不負責儲存（見 ui/settings.ts）。

export const CONFIG = {
  pose: {
    /** 關鍵點 visibility 低於此值就不參與計算 */
    minVisibility: 0.5,
    /** 連續多久（毫秒）看不到人，就判定「離開畫面」 */
    lostAfterMs: 800,
    /** 連續多久看得到完整關鍵點，才允許從對位畫面開始 */
    alignHoldMs: 1000,
    /** 計數必要的關鍵點連續缺多久，才在畫面上給指引（避免一閃而過的遮擋也講話） */
    missingGuideMs: 1000,
    /**
     * 點落在畫面外超過這個比例（0–1 座標），visibility 一律當 0。
     * 腿出了畫面時模型常會「猜」出膝蓋、腳踝的位置，可見度還有 0.6–0.8，
     * 拿去算角度會數出不存在的一下（實測：CDC 半蹲影片鏡頭拉近時，膝蓋 y = 1.4、可見度 0.84）。
     * null = 關掉（量測對照用）。
     */
    offFrameMargin: 0.04 as number | null,
  },
  /**
   * 對位畫面的身高像素比自動校正：學生站直不動 holdMs，取「鼻子到腳跟」像素長度的中位數。
   * 畫面上只說「站直，看鏡頭」，不解釋原因。
   */
  calibration: {
    holdMs: 3000,
    /** 鼻子到腳跟約為身高的 0.9（成人人體計測平均值，個人差約 ±2%） */
    noseToHeelRatio: 0.9,
    /**
     * 髖角、膝角都要 ≥ 此值才算「站直」。實測真實影片站直時模型給的角度只有 156–175 度（不會到 180），
     * 160 會把大多數站姿擋掉；150 仍明顯高於深蹲開始的 140 度。
     */
    minStraightDeg: 150,
    /** 校正用的點 visibility 要 ≥ 此值 */
    minVisibility: 0.6,
    /** 身體長度或髖部位置的變化超過身體長度的這個比例，就當作在動，重新計時 */
    maxDrift: 0.04,
    /** 人在畫面中的高度（鼻到腳跟）不到畫面高度的這個比例，就請學生往前 */
    minBodyFrac: 0.4,
    /** 髖部中點的水平位置要在畫面這個範圍內（0–1），否則請學生往中間站 */
    centerBand: [0.25, 0.75] as [number, number],
    /** 身體的點離畫面邊緣不到畫面的這個比例，就當作貼到邊（模型對畫面外的點也會給位置） */
    edgeMargin: 0.02,
    /** 腳出下緣時，鼻子離上緣還有這麼多（畫面高的比例）才說「手機放低」，否則說「往後退」；頭出上緣時同理 */
    headRoom: 0.15,
    /** 整個人（含頭頂、腳底）佔畫面高的比例超過這個值，就不說「手機放低／放高」，改說「往後退」 */
    maxTiltFit: 0.85,
    /** 站位指引要連續出現這麼久才換（避免一幀一變、說法跳來跳去） */
    cueHoldMs: 600,
  },
  /** One Euro filter 預設參數（可在設定頁調整） */
  smoothing: {
    minCutoff: 1.2,
    beta: 0.02,
    dCutoff: 1.0,
  },
  privacy: {
    /** 切到別的分頁、鎖定螢幕多久後，自動停止相機並清掉影像 */
    hiddenStopMs: 120_000,
  },
  perf: {
    /** 向鏡頭要求的擷取幀率。高速動作（殺球、起跑）在 30 FPS 下會漏掉關鍵幀；鏡頭不支援時瀏覽器會給最接近的值 */
    captureFps: 60,
    targetFps: 30,
    /** 處理一張畫面（推論＋規則＋畫圖）平均超過 1000/此值 毫秒、持續 degradeAfterMs，就自動降一級 */
    degradeBelowFps: 20,
    /** 動作沒有自己寫 needs.minFps 時，姿態推論每秒至少幾次才可靠（深蹲、伏地挺身重播到 10 FPS 次數還正確） */
    minFps: 10,
    degradeAfterMs: 3000,
    /** 降級後至少等多久才考慮再降 */
    degradeCooldownMs: 4000,
    /** 顯示卡被瀏覽器收走後，等多久還拿不回來才放棄（Chrome 的封鎖約 2 分鐘） */
    recoverGiveUpMs: 150_000,
    /** 同一次開啟網頁，顯示卡出問題超過幾次就不再自動重試（改請老師換輕量模式或重新整理） */
    maxGpuEpisodes: 2,
    /** 鏡頭多久沒有新畫面就當作凍住，重新開啟；連續幾次都沒有畫面就請使用者處理 */
    cameraStallMs: 3000,
    cameraRestartMax: 3,
    /** 開鏡頭後等第一張畫面的上限（虛擬鏡頭、外接擷取盒可能要幾秒） */
    cameraFirstFrameMs: 10_000,
    /** 降級時鏡頭的長邊（px），長寬比不變 */
    lowResLongSide: 640,
    /** 推論平均耗時降到門檻的這個比例以下、持續 recoverAfterMs，就升回一級（短暫變慢不會整堂課都停在低畫質）；最多升回 maxUpgrades 次，避免來回跳 */
    recoverRatio: 0.6,
    recoverAfterMs: 45_000,
    maxUpgrades: 2,
    defaultWidth: 1280,
    defaultHeight: 720,
  },
  /**
   * 老師示範校正：老師在鏡頭前做幾次標準動作，系統把「老師的標準動作會被判錯」的檢查放寬到剛好通過。
   * 用途：門檻還沒用真人影片驗證過的動作、或這間教室的鏡頭角度與預設不同時，避免對學生說錯的話。
   */
  demo: {
    /** 要示範幾次 */
    attempts: 3,
    /** 放寬時在示範值外再多留的餘裕（× check.slack） */
    marginSlack: 0.5,
    /** 需要放寬超過 max(maxShiftSlack × slack, maxShiftRel × |門檻|) 就表示這一項在這個場地量不準，建議關掉 */
    maxShiftSlack: 2,
    maxShiftRel: 0.15,
  },
  /** 鏡頭移動偵測（capture/cameraMotion.ts） */
  cameraMotion: {
    /** 比對用的縮圖寬度（像素） */
    width: 96,
    /** 跟多久以前的畫面比（毫秒） */
    refAgeMs: 250,
    /** 平移搜尋範圍（縮圖像素；96 寬時 1 像素約畫面寬的 1%） */
    searchPx: 3,
    /** 最佳位移的差異要小於「不位移」的幾倍、且至少少多少灰階，才算有平移 */
    matchRatio: 0.8,
    minGain: 1.5,
    /** 人方框外再遮多少（正規化） */
    maskPad: 0.03,
    /** 多久算一次（毫秒）。把影片縮小再讀回來每次約 10 毫秒，每幀都做會讓分析從每秒 33 張掉到 24 張；平移用每 0.08 秒一次就看得出來 */
    everyMs: 80,
    /** 投票：最近多久（毫秒）。用時間不用幀數，快慢裝置的反應才一樣 */
    voteMs: 200,
    /** 判定在動之後，至少維持多久（毫秒） */
    holdMs: 600,
  },
  rules: {
    /**
     * 違規要持續多久（毫秒，從第一個違規樣本算起）才算數，避免單幀雜訊觸發提示。
     * 原本是「連續 4 幀」：30 FPS 等於 100 毫秒，但 60 FPS 只剩 50 毫秒、10 FPS 變成 300 毫秒，
     * 同一個動作在不同裝置上會有不同結果，所以改用時間。另外至少要 2 個樣本（見 minSamples）。
     */
    violationMinMs: 90,
    /** 任何「持續一段時間」的判斷至少要有幾個樣本（避免極低 FPS 時一個樣本就成立） */
    minSamples: 2,
    /** 寬鬆度倍率：effective = bound ± (倍率 - 1) × check.slack */
    toleranceFactor: { beginner: 1.5, normal: 1.0, advanced: 0.6 },
    /** check 沒寫 slack 時用的預設值（與 metric 同單位） */
    defaultSlack: 20,
    /**
     * check 沒寫 minConfidence 時用的門檻。metric 的可信度 = 它用到的關鍵點 visibility 的最小值。
     * 低於門檻的幀這項檢查跳過（不顯示、不提示、不計分）。比 pose.minVisibility 嚴，因為「算得出來」不等於「有把握講」。
     */
    defaultMinConfidence: 0.65,
    /** 一次動作中，一項檢查有把握的資料至少要涵蓋多久（毫秒）、幾個樣本才算「有評到」 */
    minEvalMs: 90,
    minEvalSamples: 3,
    /** 一次動作中，有把握的幀數至少要佔該項檢查應檢查幀數的比例，才算「有評到」 */
    minEvalCoverage: 0.5,
    /** 算變化率（角速度、速度）時，前後兩幀最多可以隔多久；超過就當作斷線，不算 */
    maxRateGapMs: 200,
    /**
     * 算速度、角速度時，和多久以前的樣本比（毫秒）。60 FPS 時跟前一幀（17 毫秒）比，座標抖動會被放大兩倍，
     * 固定用約 30 毫秒，各種幀率算出來的速度才能比較。
     */
    rateWindowMs: 30,
  },
  /**
   * trial 模式的事件偵測（單位：身高；需要對位時的身高校正；用未平滑的原始座標）。
   * 門檻是用波比跳影片的 3 次起跳逐幀標記調出來的：腳尖點、離地 0.07、著地 0.05、往回找 0.03 的起點，
   * 起跳誤差 +3 / −63 / −17 毫秒、著地誤差 −3 / −3 / +17 毫秒（30 FPS，一幀 33 毫秒）。
   */
  trial: {
    /** 地面高度 = 最近這段時間內兩腳高度的低百分位數 */
    groundWindowMs: 1000,
    groundPercentile: 0.1,
    /** 兩腳都比地面高出此值，才算離地 */
    liftThreshold: 0.07,
    /** 兩腳都離地要持續多久（毫秒）、至少幾個樣本才算起跳（濾掉單幀雜訊） */
    minAirMs: 25,
    minAirSamples: 2,
    /** 確認起跳後，往回找最後一幀還離地面不到此值的時間，起跳時間 = 下一幀（減少門檻造成的延遲） */
    onsetThreshold: 0.03,
    /** 任一腳回到離地面此值以內，算著地 */
    landThreshold: 0.05,
    /** 著地後至少隔多久才可能再起跳（濾掉落地回彈） */
    minGroundMs: 250,
    /** 離地超過這麼久還沒著地，當作判斷錯誤（例：看錯腳），重新開始。頂尖排球員扣球滯空也在 0.9 秒以內 */
    maxAirMs: 1000,
    /** 踏步：腳比地面高出 swingThreshold 算在空中，回到 contactThreshold 以內算踩地（尚未用真實助跑影片驗證） */
    swingThreshold: 0.05,
    contactThreshold: 0.025,
    /** 兩次踏步之間最短間隔（濾掉同一步的抖動） */
    minStrikeGapMs: 120,
    /** 開始事件後等結束事件的預設上限 */
    defaultMaxMs: 2500,
    /** valueAt 找最接近的那一幀，最多可以差多少 */
    valueAtToleranceMs: 70,
    /** interval / deltaAt 的 before 事件之後還算進來的寬限（最後一步常和起跳同一幀） */
    beforeSlackMs: 50,
    /** 一次評量結束後，「評量」階段停留多久（只給畫面顯示） */
    reviewMs: 1500,
  },
  /** 起跑口令與訊號（蹲踞式起跑） */
  start: {
    /** 「各就位」之後多久喊「預備」 */
    marksMs: 3500,
    /** 「預備」之後先等多久讓學生抬臀穩住，才開始量搶跑基準 */
    setSettleMs: 800,
    /** 「預備」穩住後到嗶聲的隨機延遲（防搶跑） */
    minDelayMs: 1000,
    maxDelayMs: 3000,
    /** 嗶聲：頻率、長度 */
    beepHz: 1000,
    beepMs: 150,
    /** 搶跑判定：預備姿勢穩住後，髖部或腳的高度變化超過此值（身高） */
    falseStartDelta: 0.02,
    /** 反應時間低於此值也算搶跑（田徑規則 0.1 秒） */
    minReactionS: 0.1,
    /** 喇叭延遲自我檢查（coach/latencyProbe.ts） */
    probe: {
      beeps: 5,
      /** 開始錄音到第一聲、每聲之間（毫秒） */
      leadMs: 500,
      gapMs: 600,
      /** 起點判定：超過噪音底 RMS 的幾倍、且至少多大（-1 到 1） */
      onsetFloorK: 6,
      onsetMin: 0.02,
      /** 假設的麥克風輸入延遲（毫秒），從往返時間扣掉 */
      assumedInputMs: 10,
      /** 補償上限（毫秒）：超過代表量錯了，不採用 */
      maxExtraMs: 500,
    },
  },
  /** 球體偵測（舉球高度、運球高度） */
  objects: {
    /**
     * 球體偵測最短間隔（毫秒）；中間的幀補點。球體模型在背景執行緒跑（objects/ballWorker.ts），
     * 上一張還沒算完就不送下一張，所以慢的裝置會自動變成算得完才送。
     */
    minIntervalMs: 100,
    /** 偵測分數門檻：實測真實影片裡的籃球分數只有 0.18–0.36，所以放低；只收 sports ball 類別 */
    minScore: 0.15,
    /** 兩次偵測隔超過這麼久，中間就當作沒有球（相關檢查安靜跳過） */
    maxGapMs: 300,
    /**
     * 需要球的動作，姿態先等球的結果再一起判斷，最多等這麼久（毫秒）。
     * 球在背景執行緒算，會比姿態晚約 0.1–0.2 秒；不等的話只能往前猜球的位置，最高點會不準。
     */
    maxWaitMs: 350,
  },
  score: {
    /** check 沒寫 weight 時，依 severity 的預設計分權重 */
    weights: { safety: 30, form: 20, polish: 10 },
    /** 有評到的權重不到總權重的這個比例：這次「無法判定」，不給分、不糾正動作 */
    minCoverage: 0.5,
    /** 沒有任何問題時，有評到的「安全＋動作」權重要到這個比例才敢說「已達成」；不到就是「無法判定」 */
    achievedCoverage: 0.7,
  },
  /** 動作評等 A／B／C（src/rules/grade.ts）。每一下的等第看「哪一類項目沒做到、幾項」，不看分數 */
  grade: {
    /** 一組至少要有幾下有等第，才給這組等第（目標次數比這個少時，做滿目標就可以） */
    minReps: 3,
    /** 有等第的次數至少要佔這組嘗試次數的這個比例（無法判定的太多就不給） */
    minShare: 0.5,
    /** 一組裡有等第的次數，這個比例以上是 C → 這組 C */
    setCShare: 0.5,
    /** 沒有 C，而且這個比例以上是 A → 這組 A；其餘 B */
    setAShare: 0.5,
  },
  /** 跟著人放大：只改顯示，分析用的永遠是整個畫面 */
  framing: {
    /** 最多放大幾倍（相對於整個畫面剛好放進影像區） */
    maxZoom: 2.5,
    /** 放大到動作範圍佔影像區（扣掉上方字幕）高度或寬度的這個比例；其餘是四周留白，跳高一點、手舉高一點不會馬上切到 */
    fill: 0.8,
    /** 動作範圍：取最近這麼久內人出現過的範圍（毫秒），一下一下蹲起、揮手時畫面不跟著晃 */
    windowMs: 2500,
    /** 需要拉遠（人變大、跑出去）時跟得快；拉近時慢慢來（時間常數，毫秒） */
    outMs: 160,
    inMs: 1200,
    /** 放大倍數差不到這麼多就不動，避免一直微微縮放 */
    deadZone: 0.06,
  },
  kinematics: {
    /** 水平距離比的分母（公尺）小於此值就不算，例如雙腳併攏時的膝距 / 踝距會被放大成雜訊 */
    minRatioDenominator: 0.06,
  },
  coach: {
    /** 同一句提示最短重複間隔 */
    repeatCueMs: 2000,
    /** 任一提示之後，最短多久才能換下一句 */
    minCueGapMs: 1200,
    /** 好的回饋（稱讚、報數）在畫面上停留多久 */
    goodCueMs: 1500,
    /** 上一組和這一組都至少評到幾次，才能說某一項「進步了」（不同次數、不同項目的總分不拿來比） */
    progressMinEvaluated: 3,
    /** 某一項的達成率至少提高多少才說進步 */
    progressMinGain: 0.3,
    /** 同一個問題在一組裡至少出現幾次，組間才提醒「下一組注意」 */
    setTipMinCount: 2,
    /** 正向提示（報數）的語音速率（一般） */
    speechRate: 1.1,
    /** 語音速度三段：慢（剛學、聽不習慣）、一般、快（熟了不想等） */
    speechRates: { slow: 0.85, normal: 1.1, fast: 1.3 },
    speechLang: 'zh-TW',
  },
  ui: {
    /** 骨架線寬（像素，以 720p 為基準等比縮放） */
    skeletonWidth: 4,
    jointRadius: 4.5,
  },
} as const;

export type ToleranceLevel = keyof typeof CONFIG.rules.toleranceFactor;
