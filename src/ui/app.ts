// 負責：主畫面控制器——串起 capture → pose → rules → coach → 畫面，處理上課流程
// （首頁 → 練習設定 → 對位 → 開始 → 暫停 → 結果 → 下一位）、鍵盤操作、效能自動降級、人離開畫面的恢復。
// 畫面切換與上一頁交給 nav.ts；相機開著時一定在「即時分析」畫面，關掉就回到練習設定。
// 不負責：任何判斷邏輯或計算（交給 rules/、kinematics/、coach/）。

import { Camera, isSuperseded, ultraWideCamera, type CameraInfo, type Facing } from '../capture/camera';
import { startHelp } from '../capture/cameraError';
import { Coach, Speaker, type CoachOutput, type Tone } from '../coach/coach';
import { Starter, WebAudioBeeper } from '../coach/starter';
import { FrameClock } from '../capture/frameClock';
import { CONFIG } from '../config';
import { autoModel, PoseTracker, type ModelVariant, type PoseOutput } from '../pose/landmarker';
import { chooseDelegate, forgetDevice, GpuEpisodes, LIGHT_MAX_FPS, quickFirst, readDevice } from '../pose/device';
import { AlignGate, blockingMissing, type AlignOutput } from '../pose/alignGate';
import { PLACEMENT_TEXT, placementCue, SteadyCue, type Calibration, type Placement, type PlacementResult } from '../pose/calibration';
import { framingNeeds } from './framing';
import { PeopleTracker } from '../pose/people';
import { BallDetector } from '../objects/detector';
import { BallTrack, type BallOwner } from '../objects/ballTrack';
import { boxOf, CameraMotion, type Box } from '../capture/cameraMotion';
import { clipWindow, focusClip, judgedFrame, ReplayBuffer, ReplayPlayer, ReplayRecorder, type ReplayFrame } from '../capture/replay';
import { LANDMARK_INDEX, LANDMARK_LABEL, type LandmarkName } from '../pose/landmarks';
import { effectiveRange, type EngineEvent, type FrameResult, type Range, type RepOutcome } from '../rules/engine';
import { createEngine } from '../rules/createEngine';
import { TrialEngine, type AnyEngine } from '../rules/trial';
import { MetricComputer, missingPoints, usesImagePosition, type PoseFrame } from '../rules/metrics';
import { log } from '../log';
import { listActions, removeAllCustom } from '../rules/registry';
import { checkMetric, SEVERITY_RANK, VIEW_LABEL, type ActionDef, type CheckDef } from '../rules/schema';
import { unseenNotes } from './clipFeedback';
import { ICON, SPORT_ICON, VIEW_ICON } from './icons';
import { Overlay } from './overlay';
import { AutoFrame, bodyBox, IDENTITY, type View } from './autoFrame';
import { categoryOf, LEVEL_SHORT, levelOf, openPicker } from './picker';
import { setupDiagram } from './setupGuide';
import { Nav, setNav, type Screen } from './nav';
import { renderHome } from './homePage';
import { openObserve } from './observeDialog';
import { SessionReport, type RepRecord, type StudentRecord } from './report';
import { nextSeat, seatLabel } from './roster';
import { buildArc, resolveAngleMetric, type AngleArc } from './angleArc';
import type { PosePoint } from '../pose/landmarker';
import { openReport } from './reportDialog';
import { openDemoResult } from './demoDialog';
import { tuneFromDemo } from '../rules/demoTune';
import { openHelp } from './help';
import { pillFor } from './pill';
import { afterPrimary, allowed, ArmedConfirm, primaryButton, replayNeedsConfirm, unfinished, type Command, type FlowContext, type PrimaryAction, type State } from './flow';
import { ask } from './ask';
import { Analysis } from './analysis';
import { ClipStore, clipMarks, repMarks, type Clip, type ClipCheck, type Mark } from './clips';
import { openHowTo } from './howTo';
import { actionName } from './actionName';
import { stdClip } from './stdClip';
import { BODY_MAX, BODY_MIN, bodyNote, JUMP_ACTION, JUMP_FEATURE, jumpBarsHtml, jumpSet, jumpText, parseBody, toCm } from './jumpHeight';
import { CHAIN_ACTION, chainHtml, chainLast, chainReps } from './chainTimes';
import { degText, REP_GAP_MAX_MS, REP_NUMBER, repBarsHtml, repNumbers, trendText, type RepNumbers, type RepNumberSpec } from './repNumbers';
import { renderClip } from './exportClip';
import { MAX_SET_MS, SetRecorder, videoType } from './setRecorder';
import { openVideos, videoName, type VideoItem } from './videoDialog';
import { targetRange } from './targetRange';
import { TeacherPanel } from './teacherPanel';
import { jointAngles } from '../kinematics/joints';
import { HandTracker } from '../hands/handTracker';
import { WRIST_CUE, WRIST_FEATURE, WRIST_LABEL, wristText, type WristResult } from '../hands/wrist';
import { PerfMonitor } from '../perf/monitor';
import { SubjectGuard } from '../pose/subjectGuard';
import { ruleKey, ruleVersion } from '../rules/ruleKey';
import { VERDICT_LABEL } from '../rules/verdict';
import { countsText, gradeSet, GRADE_LABEL, GRADE_REP_NOTE, GRADE_SET_NOTE } from '../rules/grade';
import { MOVED_TO, VERSION } from '../version';
import { html, resetHtml, safeHttps, setHtml, type SafeHtml } from './html';
import { forgetSettings, loadSettings, saveSettings, type Mode, type Settings } from './settings';
import { applyTheme, measuring, onThemeChange } from './theme/theme';
import { syncLogos } from './brand';
import { openSettings } from './settingsDialog';
import { withTeacherCues } from '../rules/teacherCue';
import { rangeText, unitOf } from './units';
import { openClass } from './classDialog';
import { ClassLock } from './lock';
import { removeOffline } from '../offline/client';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function pointLabel(name: string): string {
  const base = name.replace(/^(mid|best|dom|off)_/, 'left_');
  return LANDMARK_LABEL[base as LandmarkName] ?? name;
}

/** 動作定義有用到慣用手（dom_ / off_）才需要顯示左右手切換 */
function usesHand(a: ActionDef): boolean {
  return /"(dom|off)_/.test(JSON.stringify(a));
}

/** 鏡頭暫時被拿走時的說明（對位卡片、提示列共用） */
const CAM_MUTED_TEXT = '鏡頭暫停中：來電或別的 App 正在用鏡頭，結束後回到這裡';

export class App {
  /** 老師示範校正進行中：收集到的示範結果（null = 不在示範） */
  private demo: RepOutcome[] | null = null;
  /** 按了「開始拍攝校正」但相機還沒開：開好就接著校正 */
  private demoNext = false;
  private settings: Settings = loadSettings();
  private actions: ActionDef[] = listActions();
  private action!: ActionDef;
  private checksById = new Map<string, CheckDef>();
  /** 鏡頭暫時沒有畫面（來電、別的 App 拿走） */
  private camMuted = false;
  /** 這一下分析時最長的幀間隔（毫秒）、上一張的時間：間隔太長可能漏掉最低點，那一下不列角度（repNumbers.ts） */
  private repGapMax = 0;
  private lastEvalT: number | null = null;
  private lastEvalMoving = true;
  private slowReps = new WeakSet<RepRecord>();
  private engine!: AnyEngine;
  private metricComp!: MetricComputer;
  private speaker = new Speaker();
  private beeper = Object.assign(new WebAudioBeeper(), { extraMs: this.settings.audioExtraMs ?? 0 });
  /** 起跑口令：口令一定要唸出來（跟語音開關無關），學生才知道何時出發 */
  private starter = new Starter({ say: (t, u) => this.speaker.say(t, u) }, this.beeper);
  private frameClock = new FrameClock((n, now) => { for (let i = 0; i < n; i++) this.perf.camera.tick(now); });
  /** 多人動作（接力）：跨幀身分與角色 */
  private people = new PeopleTracker();
  /** 球體偵測：只在需要球的動作載入 */
  private ballDet: BallDetector | null = null;
  /** 投籃：出手後看手腕（hands/）。載入失敗、裝置太慢時是 null，其他檢查照常 */
  private hands: HandTracker | null = null;
  /** 上一下的手腕結果（計數旁邊顯示）；連續幾下手腕是直的 */
  private lastWrist: { set: number; n: number; r: WristResult | null } | null = null;
  private straightRun = 0;
  private ballTrack = new BallTrack();
  /** 鏡頭移動偵測：只有用到「畫面絕對位置」或身高校正的動作才跑（約 1 毫秒／幀） */
  private camMotion = new CameraMotion();
  private camMovingSince: number | null = null;
  /** 拍攝條件編號：開鏡頭／換影片、鏡頭被移動時加一；身高校正每完成一次加一。片段帶著它，比較時才知道能不能並列數值 */
  private camSession = 0;
  private calibSession = 0;
  private coach!: Coach;
  private camera = new Camera($<HTMLVideoElement>('video'));
  private cameras: CameraInfo[] = [];
  private tracker = new PoseTracker(this.settings.smoothing);
  private overlay = new Overlay($<HTMLCanvasElement>('canvas'), $<HTMLVideoElement>('video'));
  /** 跟著人放大（只改顯示） */
  private autoFrame = new AutoFrame(CONFIG.framing);
  private frameView: View = IDENTITY;
  /** 影像區大小（CSS 像素） */
  private stageSize = { w: 0, h: 0 };
  /** 上方提示字幕佔的高度：放大時人放在字幕下面（量一次記住，字幕沒出現時也照留） */
  private cueReserve = 64;
  private cueMeasuredAt = 0;
  private stageEl = document.querySelector<HTMLElement>('#live .stage')!;
  private report = SessionReport.restore();
  private lock = new ClassLock();
  private record: StudentRecord | null = null;
  private studentNo = 1;
  /** 不分班時的座號或暱稱 */
  private nick = '1號';
  /** 延遲重播：最近幾秒的畫面（只在記憶體）、播放狀態、上一次動作的片段 */
  private replayBuf = new ReplayBuffer(this.replayKeepMs());
  private replayPlayer = new ReplayPlayer(this.settings.replayDelaySec * 1000);
  private replayRec = new ReplayRecorder();
  private lastClip: {
    frames: ReplayFrame[]; n: number; highlight: string[]; tone: Tone;
    arc: { metric: string; range: Range; label: string; goal: boolean } | null;
    /** 停在哪一刻：用哪個量、目標範圍、是不是「要達到一次」的目標 */
    judge: { metric: string; range: Range; goal: boolean } | null;
    /** 重看時字幕上的那一句（沒把握時沒有） */
    cue: { text: string; tone: Tone } | null;
  } | null = null;
  /** 換人、重設時加一：還在等補畫面的片段就作廢 */
  private clipStamp = 0;
  /** 剛做完那一下的片段還在等結尾拍完（0.4 秒）；「詳細分析」「存影片」要先等它存好，不然會少最後一下 */
  private clipSaving: Promise<void> | null = null;
  /** 最近的動作階段變化（片段時間軸的標記） */
  private phaseLog: Mark[] = [];
  /** 最近一幀的數值（畫角度扇形、存進重播） */
  private lastValues: Record<string, number | undefined> = {};
  /** 這份報告已經寫過角度扇形的附註 */
  private arcNotedFor: SessionReport | null = null;
  /** 目前顯示中的重播畫面（已解碼）與它屬於哪一幀 */
  private replayShown: { frame: ReplayFrame; bm: ImageBitmap } | null = null;
  private replayDecoding: ReplayFrame | null = null;
  /** 有選班級時的座號 */
  private seat = 1;
  /** 這位同學的慣用手確認過了（動作用不到慣用手時不看） */
  private handOk = false;
  private handKey = '';
  /** 這堂課確認過的慣用手（標籤 → 手），只在記憶體；同一位同學回來時不用再問 */
  private handMemory = new Map<string, 'right' | 'left'>();
  /** 原地跳高換算公分用的身高：只放在記憶體，不寫進設定、紀錄、報告 */
  private bodyMemory = new Map<string, number>();
  private armed = new ArmedConfirm();
  /** 片段：學生最近幾次與老師示範（只在記憶體） */
  private clips = new ClipStore();
  /** 整組錄影（練習設定的「錄下整組」）：只在記憶體，按「存影片」才會變成檔案 */
  private setRec = new SetRecorder();
  private analysis = new Analysis({
    action: () => this.action,
    clips: () => ({ student: this.clips.of('student', this.action.id), demo: this.clips.of('demo', this.action.id) }),
    std: () => stdClip(this.action),
    hand: () => (usesHand(this.action) ? this.settings.hand : 'right'),
    compare: () => this.settings.mode === 'compare',
    mirrorLive: () => this.mirrorLive(),
    teacher: () => this.settings.mode === 'teacher',
    onChange: () => { if (this.ready) this.updatePanel(); },
    onSave: (c, m) => void this.openVideo(c, m),
    band: (m) => this.bandFor(m),
  });
  /** 下一次有效動作存成老師示範，不列入學生紀錄 */
  private recordingDemo = false;
  private teacher = new TeacherPanel();
  private perf = new PerfMonitor();
  private guard = new SubjectGuard();
  private lastRejected: Extract<EngineEvent, { type: 'rejected' }> | null = null;
  private lastPanelAt = 0;
  /** 影片寬高比：手機轉向時會變，要重新對位 */
  private videoShape = '';
  /** 因為手機轉向而重新對位：開始時接著做，不從頭 */
  private resumeAfterAlign = false;
  /** 需要球的動作：姿態先排隊，等球的結果再一起判斷 */
  private queue: { frame: PoseFrame; t: number; missing: string[] }[] = [];

  private state: State = 'off';
  private setNo = 1;
  private pose: PoseOutput | null = null;
  private lastSeen = 0;
  private lost = true;
  /** 對位：站好了沒、身高校正（換下一位或重新對位時重算） */
  private gate = new AlignGate();
  private alignOut: AlignOutput | null = null;
  /** 按了「自動開始」：對好位就開始 */
  private armedStart = false;
  /** 站位指引（穩定過的）、這一幀身體貼到哪幾邊、髖部在畫面上的位置（畫箭頭用） */
  private placement: Placement | null = null;
  private placementSteady = new SteadyCue<Placement>(CONFIG.calibration.cueHoldMs, CONFIG.calibration.cueClearMs);
  private placementRaw: PlacementResult | null = null;
  private lastResult: FrameResult | null = null;
  private lastCoach: CoachOutput = { text: '', tone: 'info', highlight: [] };
  /** 計數必要的點從什麼時候開始看不到（給指引要先等一下，避免一閃而過的遮擋也講話） */
  private missingSince: number | null = null;
  /** 一定要看到球的動作（舉球高度）：從什麼時候開始沒看到球 */
  private noBallSince: number | null = null;
  private restMessage = '';

  // 效能
  private frameTimes: number[] = [];
  private lowFpsSince: number | null = null;
  private lastDegradeAt = 0;
  private fastSince: number | null = null;
  private upgrades = 0;
  private degradeLevel = 0;
  private width: number = CONFIG.perf.defaultWidth;
  private height: number = CONFIG.perf.defaultHeight;
  private busy = false;
  /** 正在打開畫面來源；主迴圈只啟動一次 */
  /** 第一次設定好動作之後才更新畫面 */
  private ready = false;
  /** 畫面切換（首頁、練習設定、即時分析…）與瀏覽器的上一頁 */
  private nav!: Nav;
  /** 從首頁哪個入口進來：即時分析（相機）、影片分析（選影片）、動作比較 */
  private intent: 'live' | 'file' | 'compare' = 'live';
  /** 開相機練習時的畫面（student，或打開了詳細數字的 teacher）；看影片、和示範比較結束後回到這個 */
  private liveMode: Mode = this.settings.mode === 'compare' ? 'student' : this.settings.mode;
  /** 開啟中的哪一步：等相機授權、開影片、載入模型（狀態列顯示不同的字） */
  private loadPhase: 'permission' | 'file' | 'model' = 'permission';
  private pillKey = '';
  private resultKey = '';
  /** 評等小方塊上次顯示的是哪一次（換了才跳一下） */
  private gradeKey = '';
  private looping = false;

  async init(): Promise<void> {
    onThemeChange(syncLogos); // 標誌配合底色換版本（淺色底、深色底各一張）
    applyTheme(this.settings.theme);
    document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
      const name = el.dataset.icon as keyof typeof ICON;
      if (ICON[name]) setHtml(el, ICON[name]);
    });
    $('version').textContent = VERSION.text;
    // 搬家提示：只告訴老師新網址，不會自動把班級名單或設定帶過去（不同網址的資料本來就分開）
    const moved = safeHttps(MOVED_TO);
    if (moved) { setHtml($('moved'), html`<b>網站搬家了</b>：新網址 <a href="${moved}" rel="noopener noreferrer">${moved}</a>。這個舊網址會再保留一段時間；班級名單、設定、自訂動作<b>不會自動搬過去</b>，需要的請在新網址重新設定。`); $('moved').classList.remove('hidden'); }
    this.clips.onChange = () => { this.analysis.refresh(); this.syncReplayButtons(); };
    this.setRec.onChange = () => { if (this.ready) this.updatePanel(); };
    // 重新整理一律回首頁（nav.ts）：不會停在即時分析，也不會自動開相機
    this.nav = new Nav({ leave: (f, t) => this.leaveScreen(f, t), entered: (sc, f) => this.enteredScreen(sc, f) });
    setNav(this.nav);
    $('nav-home').setAttribute('aria-current', 'page');
    this.selectAction(this.settings.actionId, false);
    // 影像區大小：跟著人放大要知道放大到哪裡為止
    new ResizeObserver(([e]) => { this.stageSize = { w: e.contentRect.width, h: e.contentRect.height }; }).observe(this.stageEl);
    new ResizeObserver(([e]) => { this.guideCard = (e.target as HTMLElement).offsetHeight; }).observe(document.querySelector('.align-card')!);
    this.ready = true;
    this.bindUI();
    this.setMode(this.lock.on ? 'student' : this.liveMode);
    this.syncLock();
    this.showOff();
    this.renderHomePage();
    // 頁面載入後不自動開相機：要使用者按「開啟相機」才開（隱私，也讓 iPad 允許播放聲音）
    requestAnimationFrame((t) => this.loop(t));
  }

  /** 什麼都還沒開始：可以直接換新版 */
  get idle(): boolean { return this.state === 'off' && this.report.empty && !document.querySelector('dialog[open]'); }
  /** 有新版本，但已經在上課：讓老師決定。紀錄會保留（同一個分頁） */
  offerUpdate(apply: () => void): void {
    this.updateNote('有新版本，已經下載核對好。', true);
    $('btn-update').onclick = () => { $('update').classList.add('hidden'); void (async () => { if (await this.settleSet('更新')) { this.shutdown(); this.showOff(); apply(); } })(); };
    $('btn-update-later').onclick = () => $('update').classList.add('hidden');
  }
  private updateNote(msg: string, button: boolean): void {
    $('update-text').textContent = msg;
    $('btn-update').classList.toggle('hidden', !button);
    $('update').classList.remove('hidden');
  }
  /** 老師按了更新，但另一個分頁正在上課 */
  updateBlocked(): void { this.updateNote('另一個分頁正在上課，那邊結束後再更新。', true); }
  /** 別的分頁已經換成新版：這個分頁繼續用，下課後重新整理 */
  staleTab(): void {
    this.updateNote('別的分頁已經換成新版。這個分頁可以繼續用，下課後請重新整理。', false);
    $('btn-update-later').onclick = () => $('update').classList.add('hidden');
  }

  /** 相機關掉了：回到練習設定（navigate = false：瀏覽器已經在換頁，或頁面正要離開） */
  private showOff(navigate = true): void {
    this.state = 'off';
    $('align').classList.add('hidden');
    $('align-actions').classList.add('hidden');
    this.toggleSheet(false);
    const who = document.getElementById('who-sheet') as HTMLDialogElement | null;
    if (who?.open) who.close(); // 換人小視窗跟著關（控制項搬回設定頁）
    this.setSolo('');
    this.renderSetup();
    this.updatePanel();
    if (navigate) this.nav?.leaveLive();
  }

  // ───────────── 畫面切換 ─────────────

  /** 瀏覽器的上一頁：離開即時分析 = 停止相機（做到一半先問；選「回去繼續」就留下） */
  private async leaveScreen(from: Screen, _to: Screen): Promise<boolean> {
    if (from !== 'live' || this.state === 'off') return true;
    if (this.state !== 'loading' && !(await this.settleSet('停止相機'))) return false;
    this.shutdown();
    this.showOff(false);
    return true;
  }

  private enteredScreen(sc: Screen, _from: Screen): void {
    measuring(sc === 'live' && this.state !== 'off'); // 測量畫面換成深色配色，離開就換回來
    syncLogos(); // 一天換一個標誌：網頁開著過了半夜也會換
    document.querySelectorAll<HTMLElement>('[data-nav]').forEach((b) => {
      const on = b.dataset.nav === sc || (b.dataset.nav === 'records' && sc === 'class');
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    // 用瀏覽器的「下一頁」回到即時分析，但相機已經關了：改到練習設定
    if (sc === 'live' && this.state === 'off') { this.nav.go('setup', true); return; }
    if (this.lock.on && (sc === 'records' || sc === 'settings' || sc === 'pick')) { this.nav.home(); return; }
    if (this.demoNext && sc !== 'setup' && sc !== 'live') { this.demoNext = false; this.setNotice(null); } // 去了別的地方：不校正了
    if (sc === 'home') this.renderHomePage();
    if (sc === 'setup') {
      this.renderSetup(); this.warmUp();
      if (this.demoNext) this.setNotice(`拍攝校正：手機放好，按「開啟相機」。老師在鏡頭前做 ${CONFIG.demo.attempts} 次標準動作。`);
    }
    // 用上一頁／下一頁回到整頁的畫面：內容重新畫（關掉時已經清掉）
    const page: Partial<Record<Screen, [string, () => void]>> = {
      records: ['report-dialog', () => this.openReport()], settings: ['settings-dialog', () => void this.openSettings()],
      pick: ['picker-dialog', () => this.openPicker()], class: ['class-dialog', () => this.openClass()],
    };
    const pg = page[sc];
    if (pg && !$<HTMLDialogElement>(pg[0]).open) pg[1]();
    window.scrollTo(0, 0);
  }

  /** 動作比較只看參考（ref）或學生（me）；'' = 兩個一起 */
  private setSolo(v: string): void {
    if (v) document.body.dataset.solo = v; else delete document.body.dataset.solo;
    document.querySelectorAll<HTMLButtonElement>('.pane-solo').forEach((b) => {
      const on = b.dataset.solo === v;
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', on ? '兩個畫面一起看' : b.dataset.solo === 'ref' ? '只看參考畫面' : '只看學生畫面');
    });
  }

  /** 練習設定頁上方的提示（例如自動停止相機的原因）；null = 收起來 */
  private setNotice(text: string | null): void {
    const n = $('setup-notice');
    n.classList.toggle('hidden', !text);
    n.querySelector('span:last-child')!.textContent = text ?? '';
    if (text) setHtml(n.querySelector('[data-icon]')!, ICON.bang);
  }

  /** 練習設定最上面選的「用什麼方式看」：決定主要按鈕和畫面模式 */
  private startIntent(i: 'live' | 'file' | 'compare'): void {
    if (this.lock.on) i = 'live'; // 鎖定：學生只能做即時練習
    this.intent = i;
    if (!this.lock.on) this.setMode(i === 'compare' ? 'compare' : i === 'file' ? 'teacher' : this.liveMode);
    this.renderSetup();
  }

  private renderHomePage(): void {
    renderHome($('home-actions'), $('home-jump'), { actions: this.actions, favorites: this.settings.favorites, currentId: this.action.id, locked: this.lock.on },
      (id) => {
        this.startIntent('live');
        if (id !== this.action.id && !this.blocked()) this.selectAction(id);
        this.nav.go('setup');
      });
  }

  /** 遠距大字：學生站遠或投影時用。全螢幕（瀏覽器不給就只放大）、只留次數與提示、字放大 */
  private toggleFar(): void { this.setFar(!document.body.classList.contains('far')); }
  private setFar(on: boolean): void {
    document.body.classList.toggle('far', on);
    $('btn-far').setAttribute('aria-pressed', String(on));
    if (on && !document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => { /* iPhone Safari 等不支援：只放大字 */ });
    if (!on && document.fullscreenElement && !this.ownFull) void document.exitFullscreen().catch(() => {});
  }

  /** 開鏡頭都走這裡：沒有指定哪一台時，用設定裡的前或後鏡頭 */
  private startCamera(): Promise<void> {
    this.camera.facingPref = this.settings.facing;
    this.camMuted = false; // 新的鏡頭串流一開始都有畫面
    return this.camera.start(this.width, this.height, this.settings.cameraId || undefined);
  }

  /** 鏡像只給前鏡頭（像照鏡子）；後鏡頭拍別人，左右照實際 */
  private mirrorLive(): boolean { return this.settings.mirror && !this.camera.isFile && this.camera.facing !== 'environment'; }

  /** 手機、平板：用觸控為主的裝置（全螢幕、轉向只在這些裝置自動做） */
  private touchFirst(): boolean { return matchMedia('(pointer: coarse)').matches; }

  /** 這次開相機時由程式打開的全螢幕（離開即時分析時關掉）；遠距大字自己開的不算 */
  private ownFull = false;
  /** 「轉橫的／轉直的」鎖住了螢幕方向（離開即時分析時解開） */
  private orientLocked = false;

  /**
   * 全螢幕：藏起網址列和瀏覽器的按鈕，影像大一點。一定要在按鈕的點擊裡呼叫（瀏覽器規定）。
   * iPhone 的 Safari 不支援網頁全螢幕：照舊顯示，不算錯。
   */
  private enterFullscreen(): Promise<void> {
    if (document.fullscreenElement) return Promise.resolve();
    const el = document.documentElement;
    if (!el.requestFullscreen) return Promise.reject(new Error('不支援全螢幕'));
    this.ownFull = true;
    return el.requestFullscreen({ navigationUI: 'hide' }).catch((e: unknown) => { this.ownFull = false; throw e; });
  }

  /** 離開即時分析：解開螢幕方向、關掉這次自動打開的全螢幕 */
  private leaveFullscreen(): void {
    if (this.orientLocked) { this.orientLocked = false; try { screen.orientation?.unlock?.(); } catch { /* 不支援 */ } }
    if (this.ownFull && document.fullscreenElement && !document.body.classList.contains('far')) void document.exitFullscreen().catch(() => {});
    this.ownFull = false;
  }

  /** 前後鏡頭：換成另一邊（設定裡指定的鏡頭改回「預設」），再對位一次（位置、身高比例都要重新量） */
  private async switchFacing(): Promise<void> {
    const want: Facing = (this.camera.facing || this.settings.facing) === 'environment' ? 'user' : 'environment';
    await this.reopenWith({ facing: want, cameraId: '' }, () => !this.camera.facing || this.camera.facing === want,
      want === 'environment' ? '換不到後鏡頭，繼續用原本的鏡頭' : '換不到前鏡頭，繼續用原本的鏡頭');
  }

  /**
   * 換鏡頭（前後、超廣角）都走這裡：換成功才記住；換不過去（打不開、或瀏覽器給的不是要的那一台）就開回原本的鏡頭，
   * 設定不變，下次開相機不會卡在打不開的那一台。got = 換好之後檢查是不是要的那一台。
   */
  private async reopenWith(next: { facing: Facing; cameraId: string }, got: () => boolean, failText: string): Promise<void> {
    if (this.busy || this.camera.isFile || this.state !== 'align') return;
    const before = { facing: this.settings.facing, cameraId: this.settings.cameraId };
    const restore = () => { this.settings.facing = before.facing; this.settings.cameraId = before.cameraId; };
    this.busy = true;
    this.setAlign('換鏡頭中…', '', '');
    let failed: unknown = null;
    try {
      Object.assign(this.settings, next);
      await this.startCamera();
      // 瀏覽器只把 facingMode 當成「希望」：手機只有一邊能用時會給回同一邊
      if (!got()) failed = Object.assign(new Error('不是要的那一台鏡頭'), { name: 'WrongCamera' });
    } catch (e) {
      if (isSuperseded(e)) { restore(); this.busy = false; return; }
      failed = e;
    }
    if (failed) {
      restore();
      log.info('換鏡頭失敗，開回原本的鏡頭', { 要: next, 原因: (failed as Error).name });
      try { await this.startCamera(); }
      catch (e) { this.busy = false; this.fail(e); return; }
    } else this.save();
    this.cameras = await this.camera.list().catch(() => this.cameras);
    this.busy = false;
    this.frameClock.touch();
    this.lastSeen = performance.now();
    this.realign();
    if (failed) this.noteAlign(failText);
    log.info('換鏡頭', { 要: next, 實際: this.camera.facing || '沒有回報', 成功: !failed });
    this.updatePanel();
  }

  /**
   * 縮放的幾段：鏡頭能縮放時是 廣角（最小值 < 1 才有）、1 倍、2 倍；不能縮放但有超廣角鏡頭（iPhone 後鏡頭）時是 一般、超廣角。
   * 都沒有就是空的（按鈕不出現）。
   */
  private zoomStops(): { label: string; zoom?: number; device?: string; on: boolean }[] {
    const r = this.camera.zoomRange();
    const fmt = (z: number) => String(Math.round(z * 10) / 10);
    if (r) {
      const zs = [...new Set([r.min < 1 ? r.min : null, 1, r.max >= 2 ? 2 : null].filter((z): z is number => z !== null && z >= r.min && z <= r.max))];
      const near = zs.reduce((b, z) => (Math.abs(z - r.value) < Math.abs(b - r.value) ? z : b), zs[0]);
      return zs.map((z) => ({ label: z < 1 ? `廣角 ${fmt(z)}×` : `${fmt(z)}×`, zoom: z, on: z === near }));
    }
    const uw = ultraWideCamera(this.cameras);
    if (!uw || (this.camera.facing || this.settings.facing) !== 'environment') return [];
    const onUw = this.camera.deviceId === uw.deviceId;
    return [{ label: '一般', device: '', on: !onUw }, { label: '超廣角', device: uw.deviceId, on: onUw }];
  }

  /** 換下一段縮放。畫面大小變了，身高比例要重新量，所以重新對位；不記住（下次開相機回到 1 倍） */
  private async cycleZoom(): Promise<void> {
    if (this.busy || this.state !== 'align') return;
    const stops = this.zoomStops(), i = stops.findIndex((x) => x.on), next = stops[(i + 1) % stops.length];
    if (!next) return;
    if (next.zoom !== undefined) {
      const got = await this.camera.setZoom(next.zoom);
      if (got === null) { this.noteAlign('這台手機的鏡頭不能縮放'); this.updatePanel(); return; }
      log.info('鏡頭縮放', { 要: next.zoom, 實際: got });
      this.realign();
      this.updatePanel();
      return;
    }
    const id = next.device ?? '';
    await this.reopenWith({ facing: 'environment', cameraId: id }, () => !id || !this.camera.deviceId || this.camera.deviceId === id,
      id ? '換不到超廣角，繼續用原本的鏡頭' : '換不回一般鏡頭，繼續用超廣角');
  }

  /**
   * 轉成橫的／直的：全螢幕後鎖住螢幕方向（Android 的 Chrome、三星瀏覽器）。手機關了自動旋轉、放在腳架上也轉得過來。
   * 不支援的瀏覽器（iPhone、電腦）說明怎麼自己轉。
   */
  private async toggleOrientation(): Promise<void> {
    const toLand = innerHeight > innerWidth;
    const so = screen.orientation as (ScreenOrientation & { lock?: (o: 'landscape' | 'portrait') => Promise<void> }) | undefined;
    try {
      await this.enterFullscreen();
      if (!so?.lock) throw new Error('不支援鎖定方向');
      await so.lock(toLand ? 'landscape' : 'portrait');
      this.orientLocked = true;
      log.info('鎖定螢幕方向', { 方向: toLand ? '橫' : '直' });
    } catch {
      await ask(toLand ? '請把手機轉成橫的' : '請把手機轉成直的', `這個瀏覽器不能從網頁轉向：直接把手機${toLand ? '橫放' : '直放'}就好。如果畫面沒有跟著轉，先打開手機的「自動旋轉」（關掉「直向鎖定」）。`, [], '知道了');
    }
    this.updatePanel();
  }

  /** 換鏡頭之後：位置、身高比例、動作狀態都不能沿用，從對位重新開始 */
  private realign(): void {
    this.clearReplay();
    this.engine.interrupt(); this.metricComp.reset(); this.tracker.resetSmoothing(); this.guard.reset(); this.queue = [];
    this.gate.reset(); this.alignOut = null;
    this.pose = null;
    this.toAlign();
  }

  /** 怎麼做：步驟、注意什麼、手機怎麼放；有老師示範就可以直接看 */
  private openHowTo(): void {
    const live = this.state !== 'off' && this.state !== 'loading' && this.state !== 'error';
    const demos = this.clips.of('demo', this.action.id).filter((c) => c.frames.length > 0).map((c) => ({ id: c.id, label: c.label }));
    openHowTo($<HTMLDialogElement>('howto-dialog'), this.action, {
      demos,
      canRecord: live && !this.lock.on && !this.recordingDemo,
      disabled: this.settings.disabledChecks[this.action.id] ?? [],
      links: !this.lock.on,
      mirrored: usesHand(this.action) && this.settings.hand === 'left',
      targetOf: (c) => {
        const a = this.action, s = this.settings, ov = s.overrides[a.id]?.[c.id];
        const r = effectiveRange(c, s.tolerance, ov, a.tolerance);
        return r[0] === null && r[1] === null ? null : { text: rangeText(r, unitOf(a, c)), teacher: !!ov };
      },
      onWatch: (id) => this.analysis.open(id),
      onRecord: () => void this.startDemoClip(),
    });
  }

  /** 「錄下整組」：瀏覽器不能錄就不顯示；鎖定時不能改、也不錄 */
  private renderRecordSwitch(): void {
    const on = this.settings.recordSet && !this.lock.on;
    $('record-field').classList.toggle('hidden', !videoType());
    const box = $<HTMLInputElement>('set-record');
    box.checked = on; box.disabled = this.lock.on;
    $('record-note').textContent = this.lock.on ? '課堂鎖定時不錄影' : `做完可以存成影片，一組最多 ${MAX_SET_MS / 60_000} 分鐘；沒存就清掉`;
    $('off-text').textContent = on && videoType() ? '只在這台裝置處理，不上傳。錄影沒按儲存就清掉。' : '只在這台裝置處理，不上傳、不自動存影片。';
  }

  /** 練習設定頁：動作、站位圖、組數次數、語音、主要按鈕（換動作、換學生、改設定之後都要更新） */
  private renderSetup(): void {
    const a = this.action;
    $('action-meta').textContent = `${VIEW_LABEL[a.view]}拍・${LEVEL_SHORT[levelOf(a)]}`;
    setHtml($('setup-fig'), setupDiagram(a));
    // 上面一行小字（共／每組）、下面數字：窄的手機、放大文字時才放得下
    $('set-sets').querySelector('b')!.textContent = `${this.settings.sets} 組`;
    $('set-reps').querySelector('b')!.textContent = `${this.settings.reps} ${a.unit}`;
    $<HTMLInputElement>('set-voice').checked = this.settings.voice;
    this.renderRecordSwitch();
    document.querySelectorAll<HTMLButtonElement>('#voice-rate button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.rate === this.settings.voiceRate)));
    document.querySelectorAll<HTMLButtonElement>('#start-kind button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.go === this.intent)));
    document.body.dataset.intent = this.intent;
    // 看影片：主要按鈕換成「選影片」，相機變成次要
    const file = this.intent === 'file';
    $('btn-open').className = file ? 'btn big' : 'primary-btn';
    $('btn-source').className = file ? 'primary-btn' : 'btn big';
    $('btn-source').querySelector('span:last-child')!.textContent = file ? '選一支影片' : '用影片';
    $('btn-open').querySelector('span:last-child')!.textContent = file ? '改用相機' : '開啟相機';
    $('btn-open').closest('.cta-row')!.classList.toggle('file-first', file);
  }

  /** 練習設定頁的組數、次數（和設定頁同樣的範圍） */
  private stepSetting(k: 'sets' | 'reps', d: number): void {
    if (this.blocked()) return;
    const max = k === 'sets' ? 20 : 300;
    const v = Math.min(max, Math.max(1, this.settings[k] + d));
    if (v === this.settings[k]) return;
    this.settings[k] = v;
    this.save();
    this.renderSetup();
  }

  /** 老師觀察記錄（不開相機）：每次打開是這位同學的新的一組，紀錄標成老師觀察 */
  private openObserve(): void {
    if (this.blocked() || this.state !== 'off') return;
    const action = this.action, label = this.studentLabel() || '匿名', who = this.who(), target = this.settings.reps;
    let rec: StudentRecord | null = null;
    const SET = 1;
    const mine = () => rec?.reps.filter((r) => r.set === SET) ?? [];
    openObserve($<HTMLDialogElement>('observe-dialog'), {
      action, who: label, target,
      add: (verdict, failed) => {
        if (!rec) { rec = this.report.begin(label, action, who, { source: 'observe' }); this.report.startSet(rec, SET, target); }
        rec.reps.push({ t: Date.now(), set: SET, n: mine().length + 1, partial: false, failed, kind: 'recognized', verdict });
        this.report.persist();
      },
      undo: () => { if (rec) { rec.reps.pop(); this.report.persist(); } },
      counts: () => { const xs = mine(); return { n: xs.length, achieved: xs.filter((r) => r.verdict === 'achieved').length, improve: xs.filter((r) => r.verdict === 'improve').length }; },
      close: () => {
        if (!rec) return;
        if (mine().length) this.report.closeSet(rec, SET, mine().length >= target ? 'complete' : 'ended'); else this.report.discardSet(rec, SET);
        this.report.persist();
        this.renderWho();
      },
    });
  }

  /** 每次開啟、停止都加一：等授權、載入模型期間如果被取消或換成別的來源，晚到的結果一律作廢 */
  private openSeq = 0;

  private async openSource(file?: File): Promise<void> {
    const seq = ++this.openSeq, stale = () => seq !== this.openSeq;
    this.camSession++;
    this.busy = true;
    this.loadPhase = file ? 'file' : 'permission';
    this.setNotice(null);
    this.armed.cancel();
    $('align-actions').classList.add('hidden');
    $('interstitial').classList.add('hidden');
    this.state = 'loading';
    this.nav.go('live');
    this.releaseImages('student');
    this.pose = null;
    this.lastSeen = -Infinity;
    this.updatePanel();
    clearTimeout(this.warmTimer);
    const n = this.action.numPoses ?? 1, fresh = this.poseNeeded(n) || this.tracker.stage === 'first';
    this.tracker.onStage = this.tracker.onProgress = null;
    // 相機和分析引擎同時準備，不排隊。相機先失敗時，引擎的錯誤不用另外報
    let camReady = false;
    const pose = this.readyPose(n, () => !camReady && !stale() && this.state === 'loading');
    pose.catch(() => {});
    try {
      if (file) {
        this.setAlign('打開影片中…', '', '');
        await this.camera.startFile(file);
      } else {
        this.setAlign('開啟相機中…', '', '瀏覽器詢問時，請按「允許」');
        if (this.degradeLevel >= 2) this.degradeLevel = 1; // 重新開相機：從原本的解析度開始，太慢會再降
        this.upgrades = 0; this.fastSince = null;
        await this.startCamera();
        const list = await this.camera.list();
        if (stale()) return;
        this.cameras = list;
      }
      if (stale()) return;
      camReady = true;
      this.frameClock.attach(this.camera.video);
      this.restarts = 0;
      this.camera.onEnded = () => { if (!this.camera.isFile && this.state !== 'off') this.fail(Object.assign(new Error('鏡頭中斷'), { name: 'NotReadableError' })); };
      this.camera.onMute = (m) => this.onCamMute(m);
      if (fresh) {
        this.loadPhase = 'model';
        this.updatePanel();
        const show = () => {
          if (stale()) return;
          const st = this.tracker.stage, pct = Math.round(this.tracker.progress * 100);
          if (st === 'model') this.setAlign(pct > 0 && pct < 100 ? `下載分析檔案… ${pct}%` : '下載分析檔案…', '', '第一次需要下載，之後會比較快', '', this.tracker.progress);
          else if (st === 'init') this.setAlign('啟動分析引擎…', '', '');
          else if (st === 'first') this.setAlign('快好了…', '', '第一次比較久，畫面停一下是正常的');
        };
        this.tracker.onStage = this.tracker.onProgress = show;
        show();
        await pose;
        this.tracker.onStage = this.tracker.onProgress = null;
        if (stale()) return;
        this.perf.infer.reset(); this.warmup = 15;
      }
      void this.ensureBall(); void this.ensureHands();
      this.resetPipeline();
      this.state = 'align';
      this.camera.restartFile(true);
      if (this.demoNext) void this.startDemo();
    } catch (e) {
      if (!stale()) this.fail(e);
    } finally {
      if (!stale()) {
        this.busy = false;
        this.frameClock.touch();
        if (this.camera.isFile) this.replayPlayer.delayOn = false; // 延遲畫面是給現場的學生看自己，影片用不到
        this.syncReplayButtons();
        this.updatePanel();
      }
    }
  }

  private fail(e: unknown): void {
    if (isSuperseded(e)) return; // 使用者自己停止或改來源，不是錯誤
    this.state = 'error';
    const help = startHelp(e);
    this.setAlign(help.title, '', help.hint);
    $('align-actions').classList.remove('hidden');
    console.error('[app]', (e as Error)?.name ?? '錯誤', (e as Error)?.message ?? '');
    this.updatePanel();
  }

  /** 停相機：鏡頭燈熄掉，影像、骨架、片段全部清掉，畫面塗白 */
  private async stopCamera(): Promise<void> {
    if (this.state !== 'loading' && !(await this.settleSet('停止相機'))) return;
    this.shutdown();
    this.showOff();
  }

  /** 不問任何問題，立刻釋放相機與影像（停相機、離開頁面都走這裡） */
  private shutdown(): void {
    this.openSeq++;
    this.busy = false;
    this.camera.stop();
    this.beeper.close();
    this.releaseImages('all');
    this.ballDet?.close(); this.ballDet = null;
    this.hands?.close(); this.hands = null;
    this.replayRec.dispose();
    this.speaker.stop();
    this.pose = null;
    this.lastResult = null;
    this.lastCoach = { text: '', tone: 'info', highlight: [] };
    this.resetPipeline();
    this.overlay.clear();
    this.resetFraming();
    this.tracker.blank(); // 模型的顯示卡貼圖裡還有最後一張畫面，用空白蓋掉
    this.leaveFullscreen();
  }

  // ───────────── 課堂資料 ─────────────

  /** 結束課堂：停相機、清影像與示範、清這堂課的紀錄。班級名單留著 */
  private async endClass(): Promise<void> {
    if (!(await this.settleSet('結束課堂'))) return;
    if (!this.report.empty) {
      const a = await ask('結束課堂？', `這堂課有 ${this.report.allTotals().students} 位、${this.report.allTotals().attempts} 次紀錄。結束後紀錄就刪掉了。`, [{ id: 'report', label: '先看報告、匯出', tone: 'primary' }, { id: 'end', label: '結束並清除', tone: 'danger' }]);
      if (!a) return;
      if (a === 'report') { this.openReport(); return; }
    }
    this.shutdown();
    this.closePose();
    this.clearSession();
    this.showOff();
  }

  /** 清掉這堂課的紀錄。舊的紀錄物件作廢，晚到的寫入不會把它存回來 */
  private clearSession(): void {
    this.report.destroy();
    this.report = new SessionReport();
    this.handMemory.clear(); this.bodyMemory.clear();
    this.nick = '1號'; this.studentNo = 1; this.seat = 1;
    this.freshStudent();
    if (this.state !== 'off' && this.state !== 'loading' && this.state !== 'error') this.toAlign();
    this.renderWho(); this.syncHand(); this.updatePanel();
  }

  /** 清除全部學生資料：加上班級名單，並通知其他分頁 */
  private clearStudents(fromOtherTab = false): void {
    if (!fromOtherTab) SessionReport.markCleared();
    this.releaseImages('all');
    this.settings.classes = []; this.settings.currentClass = ''; this.settings.classesUsedAt = 0;
    this.save();
    this.clearSession();
  }

  private async factoryReset(): Promise<void> {
    this.shutdown(); this.closePose();
    SessionReport.markCleared();
    this.report.destroy();
    removeAllCustom(); this.lock.forget(); forgetDevice();
    await removeOffline();
    this.frozen = true; // 之後不要再存任何設定
    forgetSettings();
    location.reload();
  }

  /** 過期的紀錄真的刪掉（分頁一直開著也算） */
  private sweep(): void { if (this.report.expired() && this.state !== 'running') { this.clearSession(); log.info('課堂紀錄已超過保存期限，自動刪除'); } }

  private frozen = false;
  /** 畫面只記「開相機練習」要不要看詳細數字：看過影片、比較過一次，下次開相機不會變成那個樣子 */
  private save(): void { if (!this.frozen && !saveSettings({ ...this.settings, mode: this.liveMode })) log.info('設定沒有存進瀏覽器（空間不足或無痕視窗），這次使用不受影響'); }

  private openClass(): void {
    this.pauseForDialog();
    openClass($<HTMLDialogElement>('class-dialog'), {
      report: this.report, settings: this.settings, lock: this.lock,
      onLocked: () => this.syncLock(), openReport: () => this.openReport(), endClass: () => this.endClass(),
      clearSession: () => this.clearSession(), clearStudents: () => this.clearStudents(), factoryReset: () => this.factoryReset(),
    });
  }

  /** 鎖定時：學生模式、只留練習需要的按鈕。真正擋的是各個操作開頭的 blocked()，不只是把按鈕藏起來 */
  private syncLock(): void {
    const on = this.lock.on;
    document.body.dataset.locked = String(on);
    if (on && this.settings.mode !== 'student') this.setMode('student');
    $<HTMLSelectElement>('klass').disabled = on;
    $<HTMLButtonElement>('btn-action').disabled = on;
    $('btn-class').setAttribute('aria-label', on ? '課堂已鎖定，按這裡解鎖' : '課堂與資料');
    if (on) this.toggleSheet(false);
    if (this.nav.screen === 'home') this.renderHomePage(); // 鎖定時首頁只剩老師選好的那一張
    this.updatePanel();
  }
  /**
   * 鏡頭暫時被拿走（iPhone 來電、別的 App 開相機）：做到一半就先暫停（這一組的紀錄留著）、不出聲、說明為什麼停；
   * 鏡頭回來後不自動開始，請同學站好按「繼續」（中間可能移動過）。
   */
  private onCamMute(muted: boolean): void {
    if (this.camera.isFile || this.state === 'off' || this.state === 'loading' || this.state === 'error') return;
    this.camMuted = muted;
    if (muted) {
      if (this.state === 'running') void this.runPrimary('pause');
      this.speaker.stop();
      if (!this.gate.calibration) this.gate.reset(); // 還沒對好就從頭對；身高已經量好的留著
      $('live-text').textContent = CAM_MUTED_TEXT;
      if (this.state === 'align') this.guide(CAM_MUTED_TEXT);
      console.info('[capture] 鏡頭暫時沒有畫面（mute）');
    } else {
      this.frameClock.touch();
      this.noteAlign(this.state === 'paused' ? '鏡頭回來了，站好之後按「繼續」' : '鏡頭回來了');
      console.info('[capture] 鏡頭畫面回來了（unmute）');
    }
    this.updatePanel();
  }

  /** 靜音按鈕：圖示、按下狀態、唸給螢幕閱讀器的說明，和設定一致 */
  private syncMute(): void {
    const b = $('btn-mute'), on = this.settings.voice;
    b.setAttribute('aria-pressed', String(!on));
    b.setAttribute('aria-label', on ? '語音提示：開，按一下靜音' : '已靜音，按一下打開語音提示');
    b.title = on ? '靜音' : '打開語音';
    setHtml(b.querySelector('[data-icon]')!, on ? ICON.sound : ICON.mute);
    b.classList.toggle('hidden', !this.speaker.enabled);
  }

  private blocked(): boolean {
    if (!this.lock.on) return false;
    $('live-text').textContent = '課堂已鎖定，請老師解鎖';
    return true;
  }

  private openReport(): void {
    this.pauseForDialog();
    this.report.audioExtraMs = this.settings.audioExtraMs;
    openReport($<HTMLDialogElement>('report-dialog'), this.report, this.settings.classes, () => this.clearSession());
  }

  /** 影像與片段：student = 只清這位學生的；all = 連老師示範一起清 */
  private releaseImages(scope: 'student' | 'all'): void {
    this.clearReplay();
    this.setRec.clear();
    // 「存影片」視窗還開著的話（例：離開太久自動停止），裡面那一支也要清掉
    const vd = $<HTMLDialogElement>('video-dialog');
    if (vd.open) vd.close();
    if (scope === 'all') this.clips.clearAll(); else this.clips.clearStudent();
    this.analysis.reset();
  }

  /** 這次為什麼用這種推論方式（給效能面板與診斷頁） */
  private engineWhy = '';
  /** 依設定與這台裝置的顯示卡紀錄選推論方式，再載入模型。輕量 = CPU 推論、每秒最多 15 次 */
  private loadPose(variant: ModelVariant, n: number = this.action.numPoses ?? 1): Promise<void> {
    const c = chooseDelegate(this.settings.engine, readDevice()), key = `${variant}|${n}|${c.delegate}`;
    if (this.posing?.key === key) return this.posing.p; // 同樣的正在準備（例：設定頁先開始了）：等同一個，不要從頭來
    this.tracker.maxFps = c.light ? LIGHT_MAX_FPS : 0;
    this.engineWhy = c.why;
    const p: Promise<void> = this.tracker.load(variant, n, c.delegate).finally(() => { if (this.posing?.p === p) this.posing = null; });
    this.posing = { key, p };
    return p;
  }
  /** 正在準備的分析引擎 */
  private posing: { key: string; p: Promise<void> } | null = null;
  private closePose(): void { this.posing = null; this.tracker.close(); }
  private poseNeeded(n: number): boolean { return !this.tracker.loaded || this.tracker.contextLost || this.tracker.numPoses !== n; }

  private warmTimer = 0;
  /**
   * 練習設定頁：先在背景把分析引擎下載、啟動好，不開相機。
   * 以前全部排在按「開啟相機」之後，每次都要在「準備分析引擎」等好幾秒。
   * 省流量模式、拿不到 WebGL 的裝置不先做（後者只能用老師觀察記錄，用不到引擎）。
   */
  private warmUp(): void {
    clearTimeout(this.warmTimer);
    // 晚一點點：換頁的畫面先出來；連續換動作時只準備最後一個
    this.warmTimer = window.setTimeout(() => {
      const n = this.action.numPoses ?? 1;
      if (this.state !== 'off' || this.nav.screen !== 'setup' || document.visibilityState !== 'visible' || !this.poseNeeded(n)) return;
      if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData || !PoseTracker.gpuAvailable()) return;
      this.loadPose(this.pickModel(), n).then(() => {
        // 上次夠快的裝置：趁沒有人在操作時連暖機也先做。不知道多快的等按了「開啟相機」再做，那時畫面上有說明
        const go = () => { if (this.state === 'off' && this.nav.screen === 'setup' && quickFirst(readDevice(), this.tracker.delegate)) this.tracker.warm(); };
        if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 300);
      }).catch((e) => console.warn('先準備分析引擎沒有成功，開相機時會再試', (e as Error)?.message ?? e));
    }, 250);
  }

  /** 開相機、開影片時：引擎準備好，並且趁等相機的時候先暖機 */
  private async readyPose(n: number, waiting: () => boolean): Promise<void> {
    if (this.poseNeeded(n)) await this.loadPose(this.pickModel(), n);
    if (this.poseNeeded(n)) await this.loadPose(this.pickModel(), n); // 準備到一半被關掉（例：結束課堂）：再來一次
    if (this.tracker.stage !== 'first' || !waiting()) return; // 相機已經有畫面就不用暖機，直接分析真的畫面比較快
    if (!quickFirst(readDevice(), this.tracker.delegate)) $('align-status').textContent = '第一次比較久，畫面停一下是正常的。瀏覽器詢問時，請按「允許」';
    await new Promise((r) => setTimeout(r, 30)); // 讓上面的字先畫出來，暖機時網頁會停一下
    if (waiting()) this.tracker.warm();
  }

  private pickModel(): ModelVariant {
    if (this.degradeLevel >= 1) return 'lite';
    return this.settings.model === 'auto' ? autoModel() : this.settings.model;
  }

  // ───────────── 動作與流程 ─────────────

  private selectAction(id: string, resetCounts = true): void {
    this.demo = null; // 換動作就取消進行中的示範
    this.recordingDemo = false;
    const def = this.actions.find((a) => a.id === id) ?? this.actions[0];
    // 老師改過門檻的那幾項：提示句裡的度數換成老師的門檻（說的和判斷的一致）
    this.action = withTeacherCues(def, this.settings.overrides[def.id]);
    this.replayBuf.keepMs = this.replayKeepMs();
    this.settings.actionId = this.action.id;
    this.settings.recent = [this.action.id, ...this.settings.recent.filter((x) => x !== this.action.id)].slice(0, 6); // 最近用過
    if (resetCounts) { this.settings.sets = this.action.defaults.sets; this.settings.reps = this.action.defaults.reps; }
    this.checksById = new Map(this.action.checks.map((c) => [c.id, c]));
    this.engine = createEngine(this.action, this.engineOptions());
    this.metricComp = new MetricComputer(this.action.metrics);
    this.people = new PeopleTracker(this.action.roles?.names ?? [], this.action.roles?.assign ?? 'nearFirst');
    this.coach = new Coach({ voice: this.settings.voice, formTiming: this.settings.formTiming }, this.speaker, this.action.unit, this.action.announce, VIEW_LABEL[this.action.view],
      this.isJump ? (e) => this.jumpNote(e) : undefined, this.action.identify?.hint);
    this.freshStudent();
    if (this.state !== 'off' && this.state !== 'loading' && this.state !== 'error') { void this.ensurePoses(); void this.ensureBall(); void this.ensureHands(); this.toAlign(); }
    const cat = categoryOf(this.action);
    setHtml($('action-icon'), SPORT_ICON[cat]);
    setHtml($('action-name'), actionName(this.action.name));
    setHtml($('live-action'), actionName(this.action.name));
    setHtml($('align-view'), VIEW_ICON[this.action.view]);
    this.bands.clear();
    this.teacher.reset();
    this.renderWho();
    this.syncHand();
    this.save();
    if (this.nav?.screen === 'home') this.renderHomePage();
  }

  /** trial 動作：各事件相對起跳（開始事件）的毫秒數，只寫進 console */
  private trialTrace(): Record<string, unknown> {
    const eng = this.engine;
    if (!(eng instanceof TrialEngine) || !eng.lastTrace) return {};
    const tr = eng.lastTrace;
    return { 事件時間_毫秒: Object.fromEntries(Object.entries(tr.events).map(([k, v]) => [k, v === undefined ? null : Math.round(v - tr.start)])) };
  }

  private engineOptions() {
    const s = this.settings, id = this.action.id;
    return { tolerance: s.tolerance, overrides: s.overrides[id] ?? {}, disabled: s.disabledChecks[id] ?? [], minConfidence: s.minConfidence, hand: s.hand };
  }

  /** 目前的規則指紋：換了寬鬆度、門檻、開關就會不同 */
  private modelTag(): string { return `${this.tracker.loaded ? this.tracker.variant : this.pickModel()}${this.tracker.loaded && this.tracker.delegate === 'CPU' ? '+cpu' : ''}`; }
  private ruleInfo() { return { version: ruleVersion(this.action), key: ruleKey(this.action, this.engineOptions(), this.modelTag()), tolerance: this.settings.tolerance }; }

  /** 需要球的動作才載入球體偵測（背景執行緒） */
  private async ensureBall(): Promise<void> {
    const need = !!this.action.needs?.objects?.includes('ball');
    this.ballTrack.reset();
    this.ballDet?.forget();
    if (!need) { this.ballDet?.close(); this.ballDet = null; return; }
    if (this.ballDet) return;
    const d = new BallDetector((boxes) => {
      this.ballTrack.push(boxes, this.ballOwner());
      this.perf.ball.tick(performance.now());
      this.perf.ballMs = d.lastMs;
      if (d.results === 1) log.info('球體偵測第一個結果', { 背景執行緒毫秒: Math.round(d.lastMs) });
    });
    this.ballDet = d;
    try { await d.load(); log.info('球體偵測已載入（背景執行緒、CPU）', { 最短間隔毫秒: CONFIG.objects.minIntervalMs }); }
    catch (e) { console.error('球體偵測載入失敗，球相關的檢查列為無法判定', e); d.close(); if (this.ballDet === d) this.ballDet = null; }
  }

  /** 練習的人在畫面上的位置和身高：從幾顆候選裡挑出他的球，不拿隔壁的球、牆上的圓形標誌。還沒對好位、看不到人時沒有 */
  private ballOwner(): BallOwner | null {
    const v = this.camera.video, cal = this.gate.calibration, p = this.lost ? null : this.pose?.raw.image;
    return cal && p && v.videoHeight ? { x: p[0].x, y: p[0].y, h: cal.pxPerHeight / cal.videoH, aspect: v.videoWidth / v.videoHeight, hands: [p[15], p[16]] } : null;
  }

  /** 投籃才載入手部模型（背景執行緒）。太慢而降級時不送圖（loop），先顧骨架 */
  private async ensureHands(): Promise<void> {
    if (!this.action.needs?.wristSnap) { this.hands?.close(); this.hands = null; return; }
    if (this.hands) return;
    const h = this.hands = new HandTracker();
    try { await h.load(); log.info('手部模型已載入（背景執行緒、CPU）'); }
    catch (e) { console.warn('手部模型沒有載入，這次不看手腕', e); h.close(); if (this.hands === h) this.hands = null; }
  }

  /** 一次動作做完：這一下的手腕。連續 2 下都是直的才提醒 */
  private noteWrist(now: number, e: Extract<EngineEvent, { type: 'rep' | 'partial' }>): WristResult | null {
    if (!this.hands) return null;
    const w = this.hands.finish();
    if (e.type !== 'rep') return null;
    this.lastWrist = { set: this.setNo, n: e.count, r: w };
    log.info('出手後的手腕', { 第幾次: e.count, 結果: w ? WRIST_LABEL[w.verdict] : '沒看清楚', ...(w ? { 往前彎: w.deg, 幾格: w.n } : {}), 送出: this.hands.sent, 採用: this.hands.used, 每次毫秒: Math.round(this.hands.lastMs) });
    this.straightRun = w?.verdict === 'straight' ? this.straightRun + 1 : w ? 0 : this.straightRun;
    if (this.straightRun >= 2 && this.coach.remind(now, WRIST_CUE)) { this.straightRun = 0; this.lastCoach = { text: WRIST_CUE, tone: 'info', highlight: [] }; }
    return w;
  }

  /** 動作需要偵測的人數和目前模型不同時，重新載入（接力 = 2 人） */
  private async ensurePoses(): Promise<void> {
    const n = this.action.numPoses ?? 1;
    if (this.tracker.numPoses === n || !this.tracker.loaded || this.state === 'loading') return;
    this.busy = true;
    try { await this.loadPose(this.tracker.variant, n); log.info(`同時偵測 ${n} 人`); }
    catch (e) { console.error(e); }
    finally { this.busy = false; }
  }

  private get isJump(): boolean { return this.action.id === JUMP_ACTION; }

  /** 換算公分用的身高：這位同學自己填的，沒填用全班平均 */
  private get bodyCm(): number { return this.bodyMemory.get(this.studentLabel()) ?? this.settings.classHeightCm; }

  /** 跳完那一次要報的話。這時候這一次還沒寫進紀錄，紀錄裡最高的就是「之前最高」 */
  private jumpNote(e: Extract<EngineEvent, { type: 'rep' | 'partial' }>): string | undefined {
    const v = e.features[JUMP_FEATURE];
    if (e.type !== 'rep' || v === undefined || this.demo || this.recordingDemo) return undefined;
    return jumpText(v, this.record ? jumpSet(this.record.reps, this.setNo).best : null, this.bodyCm);
  }

  private setBody(v: number | null): void {
    if (v === null) this.bodyMemory.delete(this.studentLabel());
    else this.bodyMemory.set(this.studentLabel(), Math.min(BODY_MAX, Math.max(BODY_MIN, v)));
    this.syncBody();
    this.updatePanel();
  }

  /** 練習設定、結果頁各有一個身高欄位，內容一樣。正在打字的那一格不動 */
  private syncBody(): void {
    $('body-field').classList.toggle('hidden', !this.isJump);
    const own = this.bodyMemory.get(this.studentLabel());
    document.querySelectorAll<HTMLInputElement>('input.body-cm').forEach((i) => {
      i.placeholder = String(this.settings.classHeightCm);
      if (i !== document.activeElement) i.value = own === undefined ? '' : String(own);
    });
  }

  private syncHand(): void {
    this.syncBody();
    const used = usesHand(this.action);
    const locked = this.state === 'running' || this.state === 'paused';
    $('hand-field').classList.toggle('hidden', !used);
    $('align-hand').classList.toggle('hidden', !used || this.state !== 'align' || this.handOk);
    document.querySelectorAll<HTMLButtonElement>('#hand button, #align-hand button').forEach((b) => {
      b.setAttribute('aria-checked', String(this.handOk && b.dataset.hand === this.settings.hand));
      b.disabled = locked;
      b.title = locked ? '做的時候不能換，先結束或重設這組' : '';
    });
  }

  /** 選慣用手 = 確認。做到一半不能換（前後兩半會用不同手判斷） */
  private setHand(h: 'right' | 'left'): void {
    if (this.state === 'running' || this.state === 'paused') return;
    this.handOk = true;
    this.handMemory.set(this.studentLabel(), h);
    if (this.settings.hand !== h) {
      this.settings.hand = h;
      this.save();
      this.engine.interrupt();
      this.engine.setOptions(this.engineOptions());
      this.metricComp.reset();
      this.tracker.resetSmoothing();
    }
    this.syncHand();
    this.updatePanel();
  }

  /** 儀表上的「目標範圍」（已套用寬鬆度與老師微調） */
  private bands = new Map<string, Range | null>();
  private bandFor(metric: string): Range | null {
    if (this.bands.has(metric)) return this.bands.get(metric)!;
    const ov = this.settings.overrides[this.action.id] ?? {};
    const a = this.action;
    const band = targetRange(a, metric, (c) => effectiveRange(c, this.settings.tolerance, ov[c.id], a.tolerance));
    this.bands.set(metric, band);
    return band;
  }

  /** 分析管線全部歸零：引擎、計次、語音、動作階段、平滑、追蹤對象、球、校正 */
  private resetPipeline(): void {
    this.engine.reset();
    if (this.engine instanceof TrialEngine) this.engine.newStudent();
    this.coach.reset();
    this.starter.cancel();
    this.metricComp.reset();
    this.tracker.resetSmoothing();
    this.guard.reset();
    this.people = new PeopleTracker(this.action.roles?.names ?? [], this.action.roles?.assign ?? 'nearFirst');
    this.ballTrack.reset();
    this.hands?.reset(); this.lastWrist = null; this.straightRun = 0;
    this.camMotion.reset(); this.camMovingSince = null;
    this.queue = [];
    this.gate.reset(); this.alignOut = null;
    this.armedStart = false;
    this.placement = null;
    this.placementSteady.reset();
    this.placementRaw = null;
    this.missingSince = null; this.noBallSince = null;
    this.lastResult = null;
    this.lastRejected = null;
    this.lastValues = {};
    this.lastCoach = { text: '', tone: 'info', highlight: [] };
    this.resumeAfterAlign = false;
  }

  private toAlign(): void {
    this.resetPipeline();
    this.state = 'align';
    this.camera.restartFile(true);
    this.syncHand();
  }

  // ───────────── 指令（鍵盤與觸控共用） ─────────────

  private flow(): FlowContext {
    return {
      state: this.state, canStart: this.canStart(), armed: this.armedStart, needHand: usesHand(this.action) && !this.handOk,
      startSignal: !!this.action.needs?.startSignal, signalBusy: ['marks', 'set', 'armed'].includes(this.starter.phase),
      fileEnded: this.fileEnded(), replayArmed: this.armed.isArmed('replay', performance.now()), hasAttempts: this.hasAttempts(), setNo: this.setNo,
    };
  }

  private hasAttempts(): boolean { return (this.lastResult?.counts.attempts ?? 0) > 0 || !!this.record?.reps.some((r) => r.set === this.setNo); }

  /** 所有操作的唯一入口：鍵盤、按鈕都走這裡 */
  private async dispatch(cmd: Command): Promise<void> {
    const c = this.flow();
    if (cmd === 'primary') {
      const b = primaryButton(c);
      if (!b.enabled) this.flashAlign();
      else if (!replayNeedsConfirm(b.action, c) || this.confirmTwice('replay')) await this.runPrimary(b.action);
      return;
    }
    if (!allowed(cmd, c) || (cmd === 'reset' && this.lock.on)) return;
    if (cmd === 'reset') {
      // 已經做了幾下才需要按兩次；還沒做就直接重來
      if (c.hasAttempts && !this.confirmTwice('reset')) return;
      this.resetSet();
    } else if (cmd === 'endSet') this.finishSet('ended');
    else if (cmd === 'next') await this.nextStudent();
    else if (cmd === 'stopCamera') await this.stopCamera();
    this.updatePanel();
  }

  /** 會刪掉次數的操作要按兩次：第一次只把按鈕改成「再按一次」，3 秒內再按才回傳 true */
  private confirmTwice(id: 'reset' | 'replay'): boolean {
    if (this.armed.press(id, performance.now())) return true;
    this.updatePanel(); setTimeout(() => this.updatePanel(), 3100);
    return false;
  }

  private async runPrimary(a: PrimaryAction): Promise<void> {
    this.armed.cancel();
    this.beeper.unlock(); // 手勢當下解鎖聲音（iPad 需要）
    if (a === 'open' || a === 'retry') { await this.openSource(); return; }
    if (a === 'cancelOpen') { this.shutdown(); this.showOff(); return; }
    if (a === 'nextStudent') { await this.nextStudent(); return; }
    if (a === 'replayFile') { this.resetSet(); this.updatePanel(); return; } // 按下去就要變，不能等下一張影像算完
    // 手機第一次開相機時，等授權太久，全螢幕會要不到：按「開始」時再要一次
    if ((a === 'start' || a === 'signal' || a === 'arm') && this.touchFirst() && !this.camera.isFile && !document.fullscreenElement) void this.enterFullscreen().catch(() => {});
    if (a === 'signal') this.beginStart();
    else if (a === 'cancelSignal') this.starter.cancel();
    else if (a === 'arm' || a === 'disarm') this.armedStart = a === 'arm';
    else if (a === 'start') this.beginSet(1);
    else if (a === 'nextSet') this.beginSet(this.setNo + 1);
    else if (a === 'pause') { this.speaker.stop(); this.engine.interrupt(); this.metricComp.reset(); }
    if (a !== 'start' && a !== 'nextSet') this.state = afterPrimary(a, this.state);
    this.syncHand();
    this.updatePanel();
  }

  /** 開始第 no 組 */
  private beginSet(no: number): void {
    if (this.resumeAfterAlign) { this.resumeAfterAlign = false; this.state = 'running'; return; }
    this.setNo = no;
    this.report.classHeightCm = this.settings.classHeightCm;
    this.analysis.open(null);
    if (!this.demo && !this.recordingDemo) {
      this.record ??= this.report.begin(this.studentLabel(), this.action, this.who(), { hand: usesHand(this.action) ? this.settings.hand : undefined, rule: this.ruleInfo() });
      this.report.startSet(this.record, no, this.settings.reps);
    }
    this.beginRecording(no);
    this.engine.reset();
    this.coach.reset();
    this.lastResult = null;
    if (this.camera.isFile) { if (no === 1) this.camera.restartFile(false); this.report.noteVideoFile(); }
    this.state = 'running';
    if (this.action.needs?.startSignal) this.beginStart();
    else this.speaker.say(no === 1 ? '開始' : `第 ${no} 組開始`, true);
  }

  /** 一組結束：做滿（complete）或老師按「結束這組」（ended） */
  private finishSet(status: 'complete' | 'ended'): void {
    const r = this.lastResult;
    this.restMessage = this.coach.endSet(this.setNo, { set: r?.set, key: this.record?.rule?.key, achieved: r?.counts.achieved, checks: this.checksById });
    if (this.record) { this.report.closeSet(this.record, this.setNo, status); this.report.persist(); }
    this.starter.cancel();
    this.setRec.finish();
    this.state = this.setNo >= this.settings.sets ? 'done' : 'rest';
    if (this.state === 'done') this.speaker.say('全部完成，辛苦了！');
    this.renderWho();
    this.syncHand();
  }

  /**
   * 這一組做到一半時，換人、換動作、換設定、停相機之前先問：保留、不要、或回去繼續。
   * 回傳 false = 使用者選擇回去，呼叫的人要取消那個操作。
   * 有錄整組而且還沒存：接著問要不要存（keepsVideos = 這個操作不會清掉影片，不用問）。
   */
  private async settleSet(what: string, keepsVideos = false): Promise<boolean> {
    return (await this.settleReps(what)) && (keepsVideos || (await this.settleVideos(what)));
  }

  /** 錄好的整組影片還沒存，接下來就要清掉了：先問一次 */
  private async settleVideos(what: string): Promise<boolean> {
    if (this.setRec.pending) await this.setRec.pending;
    const n = this.setRec.unsaved;
    if (!n || this.lock.on) return true;
    const a = await ask('影片還沒存', `${this.studentLabel()} 有 ${n} 組錄影還沒存。${what}之後就清掉，找不回來。`, [
      { id: 'save', label: '先存影片', tone: 'primary' }, { id: 'drop', label: '不用存，清掉', tone: 'danger' },
    ], '回去');
    if (a === 'drop') return true;
    const seq = this.openSeq;
    if (a === 'save') await this.openVideo();
    // 看完、存好就接著做原本要做的事；還有沒存的、或視窗開著時已經自動停止，就留下來
    return a === 'save' && !this.setRec.unsaved && seq === this.openSeq;
  }

  private async settleReps(what: string): Promise<boolean> {
    if (!unfinished(this.flow())) {
      this.setRec.discard();
      this.starter.cancel();
      // 開始了但一次都還沒做：不留空的紀錄
      if (this.record && (this.state === 'running' || this.state === 'paused')) this.report.discardSet(this.record, this.setNo);
      return true;
    }
    // 鎖定時學生不能刪紀錄：一律保留
    if (this.lock.on) { if (this.record) { this.report.closeSet(this.record, this.setNo, 'saved'); this.report.persist(); } return true; }
    const was = this.state;
    if (was === 'running') this.state = 'paused';
    this.updatePanel();
    const n = this.lastResult?.counts.attempts ?? 0;
    const a = await ask(`這一組還沒做完`, `${this.studentLabel()} 第 ${this.setNo} 組已經做了 ${n} 次。${what}之前，要保留這一組嗎？`, [
      { id: 'save', label: '保留這一組', tone: 'primary' }, { id: 'drop', label: '不要這一組', tone: 'danger' },
    ], '回去繼續');
    if (!a) { this.updatePanel(); return false; }
    if (this.record) { if (a === 'save') this.report.closeSet(this.record, this.setNo, 'saved'); else this.report.discardSet(this.record, this.setNo); this.report.persist(); }
    if (a === 'save') this.setRec.finish(); else this.setRec.discard();
    return true;
  }

  /** 換了一位同學（或換了項目）：前一位的影像、骨架、計次、語音、校正全部清掉 */
  private freshStudent(): void {
    this.releaseImages('student');
    this.record = null;
    this.setNo = 1;
    this.demo = null;
    this.recordingDemo = false;
    this.restMessage = '';
    this.armed.cancel();
    this.coach.newStudent();
    this.resetPipeline();
    // 慣用手：這堂課確認過就沿用，否則要重新確認
    const known = this.handMemory.get(this.studentLabel());
    this.handOk = known !== undefined;
    if (known && known !== this.settings.hand) { this.settings.hand = known; this.engine.setOptions(this.engineOptions()); }
  }

  /**
   * 換同學的唯一流程：按「下一位」、改班級、改座號、改暱稱都走這裡。
   * apply 改成新的同學；使用者選擇回去繼續時，畫面上的選單要還原（renderWho）。
   */
  private async switchStudent(apply: () => void): Promise<boolean> {
    if (!(await this.settleSet('換同學'))) { this.renderWho(); return false; }
    apply();
    this.save();
    this.freshStudent();
    this.renderWho();
    if (this.state !== 'off' && this.state !== 'loading' && this.state !== 'error') this.toAlign();
    this.syncHand();
    this.updatePanel();
    return true;
  }

  /** 可以開始了嗎：位置對好了；這個動作要用到身高時，身高也量好了（pose/alignGate.ts） */
  private canStart(): boolean {
    if (this.gate.ready) return true;
    return this.camera.isFile && !this.action.needs?.calibration; // 影片裡的人不會聽指示站好：用不到身高校正的動作直接開始
  }

  private beginStart(): void {
    this.beeper.unlock(); // 瀏覽器要在按鍵當下才允許播放聲音
    this.starter.begin(this.frameClock.timeOf(this.camera.video) ?? performance.now());
  }

  /** 影片檔已經播到底（循環播放時不會發生） */
  private fileEnded(): boolean { return this.camera.isFile && this.camera.video.ended && this.state === 'paused'; }

  /** 影片檔的播放跟著流程走：暫停、休息、完成時停住；計數中播到底就停下來 */
  private syncFile(): void {
    if (!this.camera.isFile) return;
    const v = this.camera.video;
    if (this.state === 'running' && v.ended) { this.state = 'paused'; this.updatePanel(); }
    const play = this.state === 'align' || this.state === 'running';
    if (play && v.paused && !v.ended) void v.play().catch(() => {});
    else if (!play && !v.paused) v.pause();
  }

  /** 重設這組：這一組已經記下的次數也一起刪掉，重做才不會變成兩份 */
  private resetSet(): void {
    this.engine.reset();
    this.coach.reset();
    this.starter.cancel();
    this.speaker.stop();
    this.lastResult = null;
    this.clips.clearStudent();
    this.analysis.open(null);
    if (this.record) this.report.startSet(this.record, this.setNo, this.settings.reps);
    this.beginRecording(this.setNo);
    if (this.state === 'running' || this.state === 'paused') { this.camera.restartFile(false); this.state = 'running'; }
  }

  private async nextStudent(): Promise<void> {
    await this.switchStudent(() => {
      const k = this.roster();
      if (k) { this.seat = nextSeat(k.size, this.seat, this.report.doneSeats(k.name, this.action.id)); return; }
      const m = /^(\d+)/.exec(this.nick);
      this.studentNo = m ? parseInt(m[1], 10) + 1 : this.studentNo + 1;
      this.nick = `${this.studentNo}號`;
    });
  }

  /** 目前選的班級（名單裡找得到才算）；null = 不分班 */
  private roster() {
    return this.settings.classes.find((c) => c.name === this.settings.currentClass) ?? null;
  }

  private who(): { klass: string; seat: number } | undefined {
    const k = this.roster();
    return k ? { klass: k.name, seat: this.seat } : undefined;
  }

  private renderWho(): void {
    const kSel = $<HTMLSelectElement>('klass'), seatSel = $<HTMLSelectElement>('seat'), input = $<HTMLInputElement>('student');
    const k = this.roster();
    // 練習中（換人小視窗）不放「新增班級」：那要到設定頁，會關掉相機
    const canAdd = document.body.dataset.screen !== 'live';
    resetHtml(kSel, html`${this.settings.classes.map((c) => html`<option value="${c.name}">${c.name}</option>`)}<option value="">匿名</option>${canAdd ? html`<option value="__add">＋ 新增班級…</option>` : ''}`);
    kSel.value = k ? k.name : '';
    seatSel.classList.toggle('hidden', !k);
    input.classList.toggle('hidden', !!k);
    input.value = this.nick;
    if (k) {
      this.seat = Math.min(Math.max(1, this.seat), k.size);
      resetHtml(seatSel, html`${Array.from({ length: k.size }, (_, i) => html`<option value="${i + 1}">${this.seatText(k.name, i + 1)}</option>`)}`);
      seatSel.value = String(this.seat);
    }
    const label = this.studentLabel();
    const kl = this.roster();
    setHtml($('live-who'), kl ? html`<small>${kl.name}</small> <span>${this.seat}號</span>` : html`${label}`);
    $('btn-who').setAttribute('aria-label', `換人：目前是 ${label}`);
    this.renderSetup();
  }

  /** 座號後面的記號：✓ 這個項目測過、½ 只做到一半 */
  private seatText(klass: string, n: number): string {
    const id = this.action.id;
    return `${n}號${this.report.partialSeats(klass, id).has(n) ? ' ½' : this.report.doneSeats(klass, id).has(n) ? ' ✓' : ''}`;
  }

  private studentLabel(): string {
    const k = this.roster();
    return k ? seatLabel(k.name, this.seat) : this.nick;
  }

  // ───────────── 主迴圈 ─────────────

  private loop(now: number): void {
    requestAnimationFrame((t) => this.loop(t));
    if (now - this.lastLoopAt > 1000) this.frameClock.touch(); // 是網頁自己卡住（例：第一次推論），不是鏡頭凍住
    this.lastLoopAt = now;
    if (this.state !== 'running') this.setRec.idle();
    if (this.busy || this.state === 'error' || this.state === 'loading' || this.state === 'off') return;
    if (this.tracker.contextLost) { void this.recoverModel(now); return; }
    if (this.cameraStalled()) return;
    this.syncFile();
    this.checkShape();
    // 老師在看片段、而且沒有人在做：不必一直推論
    // 先回到整個畫面：即時畫面如果還放大著，會從片段下面那一排按鈕後面露出來
    if (this.analysis.showingClip && this.state !== 'running') { this.resetFraming(); return; }
    const video = this.camera.video;
    let fresh = false;

    const t0 = performance.now();
    const res = this.tracker.detect(video, now);
    if (res !== 'same') {
      fresh = true;
      if (this.recoverTries && now - this.lastRecoverAt > 5000) { this.recoverTries = 0; this.recoverFrom = null; } // 穩定 5 秒就算恢復
      this.perf.pose.tick(now);
      this.trackFps(now, performance.now() - t0);
      if (res) { this.pose = res; this.lastSeen = now; }
      else if (now - this.lastSeen > CONFIG.pose.lostAfterMs) this.pose = null;
    }

    const wasLost = this.lost;
    this.lost = now - this.lastSeen > CONFIG.pose.lostAfterMs;
    if (this.lost && !wasLost) { this.engine.interrupt(); this.metricComp.reset(); this.tracker.resetSmoothing(); this.queue = []; }

    const frameT = this.frameClock.timeOf(video) ?? now;
    if (fresh) {
      this.ballDet?.offer(video, frameT, this.pose && !this.lost ? { image: this.pose.raw.image, h: this.ballOwner()?.h ?? 0 } : undefined, !!this.action.needs?.overheadBall && !this.settings.skeletonOnly);
      if (this.state === 'running' && !this.lost && !this.demo && !this.recordingDemo && this.degradeLevel < 2) this.hands?.offer(video, res && res !== 'same' ? { image: res.raw.image, visibility: res.visibility } : null, this.settings.hand, frameT);
      else this.hands?.reset();
      this.process(now);
    }
    if (fresh && this.settings.replay) this.captureReplay(video, frameT);
    if (fresh && this.setRec.recording && this.state === 'running') this.recordFrame(video, frameT, now);
    const replaying = this.drawReplay(frameT, now);
    if (replaying || fresh) this.perf.render.tick(now);
    if (replaying && fresh) this.trackLoad(now, performance.now() - t0);
    if (replaying || !fresh) return; // 沒有新畫面就不重畫，省電

    const layers = this.liveLayers(frameT, this.pose?.image ?? null);
    if (layers.arcs.length) this.noteArcs();
    this.updateFraming(now, layers.ball);
    this.overlay.draw(this.pose?.image ?? null, {
      ...layers,
      // 暫停、休息時中間有一張卡片：角度的牌子先不畫，不然會被卡片蓋掉一半
      ...(this.state === 'paused' || this.state === 'rest' ? { arcs: [] } : {}),
      showGuide: this.state === 'align',
      guide: this.action.guide ?? 'tall',
      guideReady: this.gate.ready,
      guideTop: this.guideTop(),
      placement: this.state === 'align' && this.placementRaw ? { cue: this.placement, edges: this.placementRaw.edges, center: this.placementRaw.center } : null,
    });
    this.trackLoad(now, performance.now() - t0);
    // 回饋延遲：這一幀拍下 → 骨架與提示都更新完
    if (!this.camera.isFile && this.frameClock.source !== 'none') this.perf.latency.push(performance.now() - frameT);
  }

  /** 即時畫面疊在影像上的東西：骨架、角度、球。螢幕上的和錄下來的用同一份 */
  private liveLayers(frameT: number, pose: PosePoint[] | null) {
    const s = this.settings;
    return {
      arcs: pose && !this.lost && this.state !== 'align'
        ? s.mode === 'student' ? this.coachArcs(pose, this.lastValues) : this.detailArcs(pose, this.lastValues)
        : [],
      others: (this.action.numPoses ?? 1) > 1 && this.pose ? (this.pose.people ?? []).slice(1).map((pp) => pp.image) : [],
      ball: this.ballDet ? this.ballTrack.now(frameT) : null,
      mirror: this.mirrorLive(), skeletonOnly: s.skeletonOnly, minVisibility: s.minVisibility,
      highlight: this.lastCoach.highlight, highlightTone: this.lastCoach.tone, hand: s.hand,
    };
  }

  // ───────────── 錄下整組 ─────────────

  /** 要不要錄：練習設定打開了、瀏覽器能錄。輕量模式錄小一點（處理器同時要分析和壓影片）。鎖定時不錄（學生不能存，錄了也只是清掉）；老師示範有自己的片段 */
  private beginRecording(no: number): void {
    if (this.settings.recordSet && !this.lock.on && !this.demo && !this.recordingDemo && videoType()) this.setRec.begin(no, this.tracker.maxFps ? 960 : 1280);
    else { this.setRec.discard(); this.setRec.why = null; }
  }

  private recordFrame(video: HTMLVideoElement, frameT: number, now: number): void {
    // 用沒有平滑的座標，和重播一樣：影片會被停格、慢放，平滑造成的慢半拍看得出來
    const a = this.action, pose = this.lost ? null : this.pose?.raw?.image ?? this.pose?.image ?? null;
    this.setRec.frame({ el: video, w: video.videoWidth, h: video.videoHeight }, pose, this.liveLayers(frameT, pose),
      `${a.name}　第 ${this.setNo} 組　${this.lastResult?.repCount ?? 0} ${a.unit}`, now);
  }

  /** 可以存的影片：整組（新的在前）、這位同學最近幾次、老師示範 */
  private videoItems(clip?: Clip, mirror?: boolean): VideoItem[] {
    const who = this.studentLabel(), action = this.action.name;
    const sets = [...this.setRec.videos].reverse().map((v): VideoItem => ({
      key: `s${v.id}`, label: v.label, blob: v.blob, ms: v.ms, hasImage: v.hasImage, who,
      ...(v.cut ? { note: { limit: `只錄到前 ${MAX_SET_MS / 60_000} 分鐘`, rotate: '只錄到手機轉向之前', stopped: '中途停了，後面沒錄到' }[v.cut] } : {}),
      name: videoName({ action, who, label: v.label, at: v.at }), onSaved: () => { v.saved = true; },
    }));
    const clips = [...[...this.clips.of('student', this.action.id)].reverse(), ...this.clips.of('demo', this.action.id), ...(clip?.std ? [clip] : [])].filter((c) => c.frames.length > 1);
    return [...sets, ...clips.map((c): VideoItem => {
      const owner = c.std ? '標準示範' : c.owner === 'demo' ? '老師' : who;
      return {
        key: `c${c.id}`, label: c.label, ms: c.frames[c.frames.length - 1].t - c.frames[0].t, hasImage: c.frames.some((f) => f.img), who: owner,
        render: (p, signal) => renderClip(c, c === clip && mirror !== undefined ? mirror : this.mirrorLive(), p, signal),
        name: videoName({ action, who: owner, label: c.label, at: new Date() }),
      };
    })];
  }

  /** 「存影片」視窗。clip = 正在看的那一段；沒有就先選剛做完的整組 */
  private async openVideo(clip?: Clip, mirror?: boolean): Promise<void> {
    if (this.blocked()) return;
    if (this.setRec.pending) await this.setRec.pending;
    await this.clipSaving;
    const items = this.videoItems(clip, mirror);
    if (!items.length) return;
    this.pauseForDialog();
    await openVideos($<HTMLDialogElement>('video-dialog'), {
      items, ...(clip ? { first: `c${clip.id}` } : {}),
      ...(videoType() ? { hint: this.setRec.note() ?? undefined } : {}),
    });
    this.updatePanel();
  }

  private restarts = 0;
  /**
   * 鏡頭凍住（顯示卡重設、USB 鬆脫時會發生，串流仍顯示正常）：重新開啟同一個鏡頭，次數與校正都保留。
   * 不處理的話，系統會對著一張不動的畫面一直分析，看起來正常、次數卻不會動。
   */
  private cameraStalled(): boolean {
    const P = CONFIG.perf;
    if (this.camera.isFile || document.visibilityState !== 'visible') return false;
    const ms = this.frameClock.stalledMs();
    if (ms < P.cameraStallMs) { if (ms < 200 && this.restarts && performance.now() - this.restartedAt > 5000) this.restarts = 0; return false; }
    if (this.restarts >= P.cameraRestartMax) {
      this.restarts = 0; this.camera.stop();
      this.fail(Object.assign(new Error('鏡頭沒有畫面'), { name: 'CameraStalledError' }));
      return true;
    }
    this.restarts++; this.restartedAt = performance.now();
    this.engine.interrupt(); this.metricComp.reset(); this.tracker.resetSmoothing(); this.guard.reset(); this.queue = [];
    this.pose = null;
    if (this.state === 'align') this.setAlign('鏡頭正在恢復', '', '先等一下');
    else this.lastCoach = { text: '先停一下，鏡頭正在恢復', tone: 'info', highlight: [] };
    this.updatePanel();
    log.info('鏡頭沒有新畫面，重新開啟', { 停了幾毫秒: Math.round(ms), 第幾次: this.restarts });
    this.busy = true;
    void this.reopenCamera()
      .then(async () => { if (this.degradeLevel >= 2) await this.camera.setLongSide(P.lowResLongSide); })
      .catch((e) => { if (this.state !== 'off') this.fail(e); })
      .finally(() => { this.busy = false; this.frameClock.touch(); this.lastSeen = performance.now(); });
    return true;
  }
  private restartedAt = -Infinity;
  private lastLoopAt = 0;

  /**
   * 凍住後重開：剛關掉的鏡頭有時還沒放開（手機相機、Chrome 的擷取服務），會說「正在被別的程式使用」。
   * 這種錯誤等一下（0.8、1.6 秒）再試，最多三次；其他錯誤（拒絕授權、拔掉）照舊直接請使用者處理。
   */
  private async reopenCamera(): Promise<void> {
    const off = (): boolean => this.state === 'off'; // 等待期間使用者可能按了關閉
    for (let i = 0; ; i++) {
      try { await this.startCamera(); return; }
      catch (e) {
        const name = (e as { name?: string }).name;
        if (i >= 2 || off() || (name !== 'NotReadableError' && name !== 'AbortError')) throw e;
        log.info('鏡頭還沒放開，等一下再開', { 第幾次: i + 1 });
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
        if (off()) throw e;
      }
    }
  }

  /** 手機轉向、鏡頭換解析度：畫面寬高比變了，位置和身高比例都不能沿用 */
  private checkShape(): void {
    const v = this.camera.video;
    if (!v.videoWidth) return;
    const shape = (v.videoWidth / v.videoHeight).toFixed(2);
    if (shape === this.videoShape) return;
    const first = this.videoShape === '';
    this.videoShape = shape;
    if (first || this.camera.isFile) return;
    log.info('畫面方向或比例改變，重新對位', { 寬高: `${v.videoWidth}×${v.videoHeight}` });
    this.clearReplay();
    this.engine.interrupt(); this.metricComp.reset(); this.tracker.resetSmoothing(); this.guard.reset(); this.queue = [];
    this.gate.reset(); this.alignOut = null;
    if (this.state === 'running' || this.state === 'paused') {
      if (this.action.needs?.calibration) { this.state = 'align'; this.resumeAfterAlign = true; this.syncHand(); }
      else this.state = 'paused';
    }
  }

  // ───────────── 延遲重播 ─────────────

  /** 保留多久：延遲秒數與重看片段（最長 8 秒）取大的，再多 1 秒餘裕 */
  /** 緩衝區留多久。慢動作分解一下最多 12 秒，要留到最前面的「髖先轉」 */
  private replayKeepMs(): number { return Math.max(this.settings.replayDelaySec * 1000, this.action?.repRule?.type === 'cycle' && this.action.eventLabels ? 14_000 : 8000) + 1000; }

  /** 這一幀放進重播緩衝區；「只看骨架」時不留畫面，只留骨架座標 */
  private captureReplay(video: HTMLVideoElement, t: number): void {
    // 重播 30 FPS 就夠看；60 FPS 的鏡頭隔一幀存，記憶體減半
    const prev = this.replayBuf.frames[this.replayBuf.frames.length - 1];
    if (prev && t - prev.t < (this.degradeLevel >= 3 ? 60 : 28)) return;
    // 重播用未平滑的座標：慢動作時平滑造成的延遲看得出來，骨架會落後身體
    const f: ReplayFrame = { t, img: null, pose: this.lost ? null : this.pose?.raw?.image ?? this.pose?.image ?? null, highlight: this.lastCoach.highlight, tone: this.lastCoach.tone, values: this.lost || !this.pose ? this.lastValues : { ...this.lastValues, ...jointAngles(this.pose.raw?.world ?? this.pose.world, this.pose.visibility, this.settings.minVisibility) } };
    this.replayBuf.push(f);
    if (!this.settings.skeletonOnly && this.replayBuf.frames[this.replayBuf.frames.length - 1] === f) this.replayRec.capture(video, f);
  }

  /** 現在要不要跟著人放大：只在練習中（含暫停）的即時畫面；對位、比較、看片段、延遲畫面、錄示範時看整個畫面 */
  private framingActive(): boolean {
    return this.settings.autoFrame && (this.state === 'running' || this.state === 'paused') && this.settings.mode !== 'compare'
      && !this.analysis.showingClip && !this.replayPlayer.delayOn && !this.recordingDemo;
  }

  /** 每一幀：算出放大與位移，套到畫布上（CSS transform，影像區 overflow: hidden） */
  private updateFraming(now: number, ball: { x: number; y: number; r: number } | null): void {
    const v = this.camera.video;
    const video = { w: v.videoWidth || 1280, h: v.videoHeight || 720 };
    // 字幕高度：半秒量一次（字幕有出現時）。最多留影像區高度的 20%
    if (now - this.cueMeasuredAt > 500 && !$('cue').classList.contains('hidden')) {
      this.cueMeasuredAt = now;
      const sb = this.stageEl.getBoundingClientRect(), cb = $('cue').getBoundingClientRect();
      if (cb.height > 0) this.cueReserve = Math.max(0, Math.min(0.2 * sb.height, cb.bottom - sb.top + 6));
    }
    const box = this.pose && !this.lost ? bodyBox(this.pose.image, this.settings.minVisibility, this.mirrorLive(), ball) : null;
    this.applyFrame(this.autoFrame.update(now, box, this.framingActive(), this.stageSize, video, Math.min(this.cueReserve, 0.2 * this.stageSize.h)));
  }

  private applyFrame(view: View): void {
    this.overlay.zoom = view.s;
    const f = this.frameView;
    if (Math.abs(f.s - view.s) < 1e-3 && Math.abs(f.tx - view.tx) < 0.2 && Math.abs(f.ty - view.ty) < 0.2) return;
    this.frameView = view;
    const c = $('canvas');
    c.style.transform = view.s === 1 ? '' : `translate(${view.tx.toFixed(1)}px, ${view.ty.toFixed(1)}px) scale(${view.s.toFixed(4)})`;
    // 給測試、除錯看現在有沒有放大（倍數看畫布的 transform）。不要用 class framed：那是另一個樣式的名字
    const on = view.s > 1 ? 'on' : '';
    if (document.body.dataset.zoom !== on) document.body.dataset.zoom = on;
  }

  /** 停相機、重播時：立刻回到整個畫面 */
  private resetFraming(): void { this.autoFrame.reset(); this.applyFrame(IDENTITY); }

  /** 延遲畫面或重看中：畫重播並回傳 true；即時畫面回傳 false */
  private drawReplay(liveT: number, now: number): boolean {
    const badge = $('replay-badge');
    const v = this.settings.replay ? this.replayPlayer.view(this.replayBuf, liveT, now) : { mode: 'live' as const, frame: null };
    if (v.mode === 'live' || !v.frame) {
      // 延遲畫面剛打開、還不到 N 秒：先看即時畫面，右下角倒數
      if (v.mode === 'delay') {
        const left = Math.ceil((this.replayPlayer.delayMs - this.replayBuf.span(liveT)) / 1000);
        this.setBadge(`${Math.max(1, left)} 秒後開始延遲`, 'delay');
      } else badge.classList.add('hidden');
      return false;
    }
    const f = v.frame;
    // 重播的是以前的畫面：不跟著現在的人放大，直接回到整個畫面
    this.resetFraming();
    // 解碼要等一下：先畫上一張已解碼的畫面，好了再換
    if (f.img && this.replayShown?.frame !== f && this.replayDecoding !== f && !this.replayDecoding) {
      this.replayDecoding = f;
      createImageBitmap(f.img).then((bm) => {
        this.replayShown?.bm.close();
        this.replayShown = { frame: f, bm };
      }, () => undefined).finally(() => { this.replayDecoding = null; });
    }
    const clip = v.mode === 'clip' ? this.lastClip : null;
    // 骨架跟著「畫面上那一張」走，解碼慢一拍時兩者也不會錯開
    const shown = this.settings.skeletonOnly ? f : this.replayShown?.frame ?? f;
    const vw = this.camera.video.videoWidth || 1280, vh = this.camera.video.videoHeight || 720;
    let arcs: AngleArc[] = [];
    if (clip?.arc && shown.pose && shown.values) {
      const one = buildArc(this.action, clip.arc.metric, shown.pose, shown.values, { w: vw, h: vh, hand: this.settings.hand, minVis: this.settings.minVisibility, range: clip.arc.range, label: clip.arc.label, tone: clip.tone, goal: clip.arc.goal });
      if (one) arcs = [one];
    } else if (!clip && shown.pose && shown.values) arcs = this.detailArcs(shown.pose, shown.values);
    if (arcs.length) this.noteArcs();
    this.overlay.draw(shown.pose, {
      arcs,
      mirror: this.mirrorLive(),
      skeletonOnly: this.settings.skeletonOnly,
      minVisibility: this.settings.minVisibility,
      highlight: clip ? clip.highlight : shown.highlight,
      highlightTone: clip ? clip.tone : shown.tone,
      hand: this.settings.hand,
      showGuide: false, guide: this.action.guide ?? 'tall', guideReady: false,
      source: this.settings.skeletonOnly ? null : this.replayShown?.bm ?? null,
    });
    if (clip) this.setBadge(`重看第 ${clip.n} 次・${v.frozen ? '就是這一刻' : '慢動作'}`, 'clip', v.progress);
    else this.setBadge(`${this.settings.replayDelaySec} 秒前`, 'delay');
    return true;
  }

  /** 儀表上這個量的名稱（例：膝角） */
  private displayLabel(metric: string): string | undefined {
    return this.action.display.find(([m]) => m === metric)?.[1];
  }

  /**
   * 教師、比較模式：儀表上每個角度類的量都在骨架上畫扇形（目標範圍 = 儀表上的主色區間）。
   * 學生模式不畫，免得運動時畫面太雜。
   */
  private detailArcs(pose: PosePoint[], values: Record<string, number | undefined>): AngleArc[] {
    if (this.settings.mode === 'student') return [];
    const vw = this.camera.video.videoWidth || 1280, vh = this.camera.video.videoHeight || 720;
    const out: AngleArc[] = [];
    for (const [m, label] of this.action.display) {
      if (!resolveAngleMetric(this.action, m, values)) continue;
      const band = this.bandFor(m);
      const cs = this.action.checks.filter((c) => checkMetric(this.action, c) === m);
      const tone = cs[0]?.severity ?? 'form';
      // 和儀表一樣：這個量只有「每次動作結算」的檢查時，平常不在範圍內不算錯
      const goal = cs.length > 0 && cs.every((c) => !!c.feature);
      const arc = buildArc(this.action, m, pose, values, { w: vw, h: vh, hand: this.settings.hand, minVis: this.settings.minVisibility, range: band, label, tone, goal });
      if (arc) out.push(arc);
    }
    return out;
  }

  /**
   * 學生畫面：只畫「現在這句提示」那一項的角度——目前幾度、目標範圍、往哪邊修正的箭頭（一次只有一項）。
   * 那一項量的不是角度（距離、速度、時間…）、或看不清楚那幾個點時不畫，只有文字和變色的部位。
   * 目標用老師調過的門檻（effectiveRange），和提示、結果頁一致。
   */
  private coachArcs(pose: PosePoint[], values: Record<string, number | undefined>): AngleArc[] {
    if (this.state !== 'running') return [];
    const c = this.lastCoach.check ? this.checksById.get(this.lastCoach.check) : undefined;
    const m = c ? checkMetric(this.action, c) : undefined;
    if (!c || !m || !resolveAngleMetric(this.action, m, values)) return [];
    const a = this.action, s = this.settings;
    const range = effectiveRange(c, s.tolerance, s.overrides[a.id]?.[c.id], a.tolerance);
    const vw = this.camera.video.videoWidth || 1280, vh = this.camera.video.videoHeight || 720;
    const arc = buildArc(a, m, pose, values, { w: vw, h: vh, hand: s.hand, minVis: s.minVisibility, range, label: this.displayLabel(m) ?? c.label, tone: c.severity, goal: !!c.feature, arrow: true });
    return arc ? [arc] : [];
  }

  /** 第一次畫角度扇形時，在老師報告附註寫一次推估方法與誤差 */
  private noteArcs(): void {
    if (this.arcNotedFor === this.report) return;
    this.arcNotedFor = this.report;
    this.report.noteAngleArcs();
  }

  private setBadge(text: string, kind: 'delay' | 'clip', progress?: number): void {
    const badge = $('replay-badge');
    badge.classList.remove('hidden');
    badge.classList.toggle('clip', kind === 'clip');
    $('replay-text').textContent = text;
    $('replay-progress').style.width = progress === undefined ? '0' : `${Math.round(progress * 100)}%`;
  }

  /** 一次動作做完：把那一段存成「重看上一次」的片段。沒把握（不給分）時不標示部位 */
  private keepClip(e: Extract<EngineEvent, { type: 'rep' }>): void {
    if (!this.settings.replay) return;
    const win = clipWindow(e.t, e.durationMs, repMarks(this.action, e)[0]?.t);
    const sure = e.verdict !== 'undetermined';
    const failed = sure ? e.failed.map((id) => this.checksById.get(id)).filter((c): c is CheckDef => !!c) : [];
    const worst = failed.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])[0];
    // 沒做到的那一項如果量的是角度：重看時在那個關節畫扇形
    const m = worst ? checkMetric(this.action, worst) : undefined;
    const range = worst ? effectiveRange(worst, this.settings.tolerance, this.settings.overrides[this.action.id]?.[worst.id], this.action.tolerance) : null;
    const arc = worst && m && range && resolveAngleMetric(this.action, m)
      ? { metric: m, range, label: this.displayLabel(m) ?? worst.label, goal: !!worst.feature }
      : null;
    // 停在被判斷的那一刻：整次動作的最低／最高／平均，或每一幀都在看的量才停；「某個時間點的值」不停（那一刻不在片段的數值裡）
    const ffn = worst?.feature ? this.action.features?.[worst.feature]?.fn : undefined;
    const judge = worst && m && range && (!worst.feature || ffn === 'min' || ffn === 'max' || ffn === 'mean')
      ? { metric: m, range, goal: !!worst.feature } : null;
    const cue = !sure ? null : worst ? { text: worst.cue, tone: worst.severity as Tone } : { text: '這一次都做到了，很好！', tone: 'good' as Tone };
    const clip = {
      frames: this.replayBuf.slice(...win), n: e.count,
      highlight: worst ? worst.parts ?? [] : [],
      tone: (worst ? worst.severity : 'good') as Tone,
      arc, judge, cue,
    };
    this.lastClip = clip;
    // 結束後那 0.3 秒還沒拍到：等一下再補（片段自己留著那些幀，之後被緩衝區丟掉也不影響）。
    // 這段時間內換了人或重設，就不存
    const stamp = this.clipStamp;
    const saving = new Promise<void>((done) => setTimeout(done, 400)).then(() => {
      if (this.clipSaving === saving) this.clipSaving = null;
      if (stamp !== this.clipStamp) return;
      if (this.lastClip === clip) clip.frames = this.replayBuf.slice(...win);
      // 計秒的動作每秒都有一筆，只留每 5 秒一段
      if (this.action.unit === '秒' && e.count % 5) return;
      this.addClip(e, this.replayBuf.slice(...win));
    });
    this.clipSaving = saving;
    this.syncReplayButtons();
  }

  /** 存成可以逐格分析、並排比較的片段（只在記憶體） */
  private addClip(e: Extract<EngineEvent, { type: 'rep' }>, frames: ReplayFrame[]): void {
    if (frames.length < 3) return;
    const v = this.camera.video, eng = this.engine;
    const { marks, keyT } = clipMarks(this.action, eng instanceof TrialEngine ? eng.lastTrace : null, frames, e, this.phaseLog);
    const demo = this.recordingDemo;
    const n = demo ? this.clips.of('demo', this.action.id).length + 1 : e.count;
    const c = this.clips.add({
      owner: demo ? 'demo' : 'student', actionId: this.action.id, label: demo ? `老師示範 ${n}` : `第 ${this.setNo} 組第 ${n} ${this.action.unit}`, n, frames,
      w: v.videoWidth || 1280, h: v.videoHeight || 720, hand: this.settings.hand, verdict: e.verdict, failed: e.failed,
      checks: this.clipChecks(e), skipped: e.skipped, ...(e.reason ? { reason: e.reason } : {}),
      marks, keyT, ruleKey: this.ruleInfo().key,
      ctx: { model: this.modelTag(), calib: this.gate.calibration ? this.calibSession : 0, camera: this.camSession, usesPosition: this.guardsCamera() },
    });
    if (demo) {
      this.recordingDemo = false;
      this.speaker.say('示範錄好了', true);
      // 動作比較：放在參考畫面；其他模式沒有參考畫面，直接播一次
      if (this.settings.mode === 'compare') this.analysis.openRef(c.id); else this.analysis.open(c.id);
      this.toAlign();
      this.updatePanel();
    }
  }

  /** 這一次每項有評到的檢查：通過與否、量到的值（沒通過時取超過最多的那一端）、當時的範圍 */
  private clipChecks(e: Extract<EngineEvent, { type: 'rep' }>): ClipCheck[] {
    const ov = this.settings.overrides[this.action.id] ?? {};
    return e.score.items.flatMap((it) => {
      const c = this.checksById.get(it.id);
      if (!c || it.status === 'skipped') return [];
      const range = effectiveRange(c, this.settings.tolerance, ov[c.id], this.action.tolerance), m = e.measured?.[c.id];
      const value = !m ? undefined : it.status === 'fail' && range[0] !== null && m[0] < range[0] ? m[0] : it.status === 'fail' && range[1] !== null ? m[1] : (m[0] + m[1]) / 2;
      return [{ id: c.id, status: it.status, ...(value !== undefined && Number.isFinite(value) ? { value } : {}), range }];
    });
  }

  /** 老師示範：下一次有效動作存成示範片段，不列入任何學生的紀錄 */
  private async startDemoClip(): Promise<void> {
    if (!(await this.settleSet('錄老師示範', true))) return;
    this.record = null;
    this.setNo = 1;
    this.recordingDemo = true;
    this.toAlign();
    this.speaker.say('老師示範，請做一次', true);
    this.updatePanel();
  }

  private playLastClip(): void {
    if (!this.settings.replay || !this.lastClip) return;
    if (this.replayPlayer.playingClip) { this.replayPlayer.stopClip(); return; }
    const j = this.lastClip.judge;
    const at = j ? judgedFrame(this.lastClip.frames, j.metric, j.range, j.goal) : null;
    this.replayPlayer.playClip(at ? focusClip(this.lastClip.frames, at.t) : this.lastClip.frames, performance.now(), at?.t ?? null);
  }

  private toggleDelay(): void {
    if (this.camera.isFile) return;
    if (!this.settings.replay) return;
    this.replayPlayer.delayOn = !this.replayPlayer.delayOn;
    this.syncReplayButtons();
  }

  private syncReplayButtons(): void {
    const on = this.settings.replay;
    $('btn-delay').setAttribute('aria-pressed', String(on && this.replayPlayer.delayOn));
    $<HTMLButtonElement>('btn-replay').disabled = !this.lastClip;
  }

  /** 換下一位、切到別的分頁、關掉重播：畫面全部丟掉 */
  private clearReplay(): void {
    this.clipStamp++;
    this.ballDet?.forget();
    this.phaseLog = [];
    this.replayBuf.clear();
    this.replayRec.reset();
    this.replayPlayer.stopClip();
    this.lastClip = null;
    this.replayShown?.bm.close();
    this.replayShown = null;
    this.syncReplayButtons();
  }

  private process(now: number): void {
    const video = this.camera.video;
    // 解析度在校正後可能因為降級而改變：依高度比例換算身高像素比
    const cal = this.gate.calibration;
    const scale = cal && video.videoHeight
      ? { pxPerHeight: cal.pxPerHeight * (video.videoHeight / cal.videoH), videoW: video.videoWidth, videoH: video.videoHeight }
      : null;
    // trial 動作（起跳、著地、踏步的時間點）用未平滑的原始座標：平滑會讓快速動作的時間延遲 0.1 秒以上
    const src = this.pose && this.action.mode === 'trial' ? this.pose.raw : this.pose;
    const frame: PoseFrame = this.pose && src && !this.lost
      ? { world: src.world, image: src.image, visibility: this.pose.visibility, hand: this.settings.hand, scale, aspect: video.videoWidth / Math.max(1, video.videoHeight) }
      : { world: null, visibility: [] };
    if ((this.action.numPoses ?? 1) > 1 && this.pose && !this.lost) {
      this.people.update(this.pose.people ?? [], now);
      frame.people = this.people.byRole(now);
    }
    const vis = this.settings.minVisibility;
    const missing = frame.world ? missingPoints(this.action.landmarksRequired, frame, vis) : this.action.landmarksRequired;
    // 起跑反應時間要和嗶聲同一個時間基準：用鏡頭實際拍下這一幀的時間（有提供時）
    const frameT = this.frameClock.timeOf(this.camera.video) ?? now;
    // 追蹤對象突然換人（有人從前面走過、多人入鏡）：中斷進行中的那一次，不把兩個人接在一起
    if (this.pose && !this.lost && (this.action.numPoses ?? 1) === 1 && this.guard.update(frameT, this.pose.raw.image, video.videoWidth / Math.max(1, video.videoHeight))) {
      log.info('追蹤對象換人，中斷進行中的動作', { 次數: this.guard.switches });
      this.engine.interrupt(); this.metricComp.reset(); this.tracker.resetSmoothing(); this.queue = []; this.hands?.reset();
    }
    const ballNow = this.ballDet ? this.ballTrack.now(frameT) : null;
    if (this.guardsCamera()) {
      const boxes: Box[] = [];
      for (const pp of this.pose?.people?.length ? this.pose.people : this.pose ? [this.pose] : []) { const b = boxOf(pp.image); if (b) boxes.push(b); }
      if (ballNow) boxes.push({ x0: ballNow.x - ballNow.r, x1: ballNow.x + ballNow.r, y0: ballNow.y - ballNow.r, y1: ballNow.y + ballNow.r });
      frame.cameraMoving = this.camMotion.update(video, frameT, boxes);
      if (frame.cameraMoving && this.camMovingSince === null) { log.info('鏡頭在動：畫面位置類的數值暫停計算', this.camMotion.last); this.camSession++; }
      this.camMovingSince = frame.cameraMoving ? (this.camMovingSince ?? now) : null;
    }
    this.missingSince = missing.length ? (this.missingSince ?? now) : null;
    if (!this.ballDet) { this.evaluate(now, frame, frameT, missing); this.updatePanel(); return; }
    // 球在背景執行緒算，比姿態晚到：先排隊，等到後面又看到球（前後都有才量得準），再一起判斷。
    // 已經很久沒看到球，或等太久，就不等了
    const O = CONFIG.objects, covered = this.ballDet.coveredT, seen = this.ballTrack.lastT;
    this.queue.push({ frame, t: frameT, missing });
    while (this.queue.length && (this.queue[0].t <= seen || (this.queue[0].t <= covered && covered - seen > O.maxGapMs) || frameT - this.queue[0].t > O.maxWaitMs)) {
      const q = this.queue.shift()!;
      q.frame.ball = this.ballTrack.at(q.t);
      this.evaluate(now, q.frame, q.t, q.missing);
    }
    this.updatePanel();
  }

  /** 一幀的關鍵點 → 數值 → 引擎 → 回饋 */
  private evaluate(now: number, frame: PoseFrame, frameT: number, missing: string[]): void {
    const sample = this.metricComp.compute(frame, this.settings.minVisibility, frameT);
    this.lastValues = sample.values;
    // 分析中兩張之間隔多久；暫停、對位、看不到人的時候不算（恢復後從新的一張開始量）。
    // 往下的週期動作（深蹲、伏地挺身）只算動作中的間隔：站著、撐著不動時漏幾張不會漏掉最低點
    if (this.state === 'running' && !this.lost) {
      const rr = this.action.repRule;
      const down = rr?.type === 'cycle' && rr.direction !== 'up' ? rr : null, v = down ? sample.values[down.metric] : undefined;
      const moving = !down || v === undefined || v < down.startBelow;
      if (this.lastEvalT !== null && (moving || this.lastEvalMoving)) this.repGapMax = Math.max(this.repGapMax, frameT - this.lastEvalT);
      this.lastEvalT = frameT;
      this.lastEvalMoving = moving;
    } else { this.lastEvalT = null; this.noBallSince = null; }

    if (this.state === 'align') {
      missing = this.updateAlign(now, missing);
      this.renderAlign(missing);
      this.lastResult = null;
      this.lastCoach = { text: '', tone: 'info', highlight: [] };
      // 按過「自動開始」：站好、慣用手也選好了就開始；正在看說明、重看片段時不開始（不要在視窗背後偷偷計次）
      if (this.armedStart && this.gate.ready && !this.camMuted && !this.flow().needHand && !document.querySelector('dialog[open]') && !document.body.classList.contains('clip-open')) { this.armedStart = false; void this.runPrimary('start'); }
    } else if (this.state === 'running' && !this.lost) {
      let startText = '', falseStart = false;
      if (this.action.needs?.startSignal) {
        const st = this.starter.update(frameT, [sample.values.hip_e, sample.values.foot_l, sample.values.foot_r]);
        for (const ev of st.events) if (this.engine instanceof TrialEngine) this.engine.notify(ev.name, ev.t);
        if (st.events.some((e) => e.name === 'signal')) log.info('起跑訊號', { 時間基準: this.frameClock.source, 嗶聲輸出時間: Math.round(st.events[0].t) });
        startText = st.text; falseStart = st.falseStart;
      }
      const r = this.engine.update(frameT, sample.values, missing, sample.conf);
      this.lastResult = r;
      this.lastCoach = this.coach.onFrame(now, r, this.checksById);
      if (startText) this.lastCoach = { text: startText, tone: falseStart || this.starter.phase === 'false' ? 'form' : 'info', highlight: [] };
      // 老師示範時不提示動作問題（示範的目的就是找出會誤判的項目），只顯示進度
      if (this.recordingDemo && !startText) this.lastCoach = { text: '老師示範：請做一次', tone: 'info', highlight: [] };
      if (this.demo && !startText) this.lastCoach = { text: `老師示範：第 ${Math.min(this.demo.length + 1, CONFIG.demo.attempts)} / ${CONFIG.demo.attempts} 次`, tone: 'info', highlight: [] };
      this.noBallSince = this.action.needs?.overheadBall && !frame.ball ? (this.noBallSince ?? now) : null;
      // 計數必要的點持續看不到才給指引；只影響單項檢查的點看不到時，那些檢查已在引擎裡安靜跳過
      if (this.camMovingSince !== null && now - this.camMovingSince >= CONFIG.pose.missingGuideMs) {
        this.lastCoach = { text: '鏡頭請固定不動，放在腳架或桌上', tone: 'info', highlight: [] };
      } else if (missing.length && now - (this.missingSince ?? now) >= CONFIG.pose.missingGuideMs) {
        this.updatePlacement(now, this.pose && !this.lost ? this.pose : null);
        this.lastCoach = { text: this.missingText(missing.slice(0, 1)), tone: 'info', highlight: [] };
      } else if (this.noBallSince !== null && now - this.noBallSince >= CONFIG.objects.missingGuideMs) {
        // 看不到球就不會計次：要說出來，不然同學只看到一直是 0 次
        this.lastCoach = { text: this.noBallText(), tone: 'info', highlight: [] };
      }
      this.teacher.push(frameT, this.action.display[0] ? sample.values[this.action.display[0][0]] : undefined, r.phase);
      for (const e of r.events) {
        if (e.type === 'phase') { const l = this.action.phases.find((x) => x.id === e.to)?.label; if (l) this.phaseLog.push({ t: e.t, label: l }); while (this.phaseLog.length > 40) this.phaseLog.shift(); continue; }
        if (e.type === 'rejected') { this.lastRejected = e; this.hands?.reset(); log.info('不是目標動作，不算嘗試', { 動作: this.action.id, 不符合: e.by, 量到: e.features }); if (e.hint && !this.demo && !this.recordingDemo && this.coach.remind(now, e.hint)) this.lastCoach = { text: e.hint, tone: 'info', highlight: [] }; continue; }
        if (e.type !== 'rep' && e.type !== 'partial') continue;
        if (this.demo) { if (e.type === 'rep') this.demo.push(e); log.rep({ 老師示範: this.demo.length, 未通過: e.failed, 量到: e.measured }); continue; }
        if (e.type === 'rep') this.keepClip(e);
        const wrist = this.noteWrist(now, e);
        const gap = this.repGapMax, slowRep = gap > REP_GAP_MAX_MS;
        this.repGapMax = 0;
        if (this.record && !this.recordingDemo) {
          this.record.reps.push({
            t: Date.now(), set: this.setNo, n: e.type === 'rep' ? e.count : 0, partial: e.partial,
            kind: e.kind, verdict: e.verdict, coverage: +e.score.coverage.toFixed(2), ...(e.reason ? { reason: e.reason } : {}), ...(e.lacking ? { lacking: e.lacking } : {}), ...(e.sources ? { sources: e.sources } : {}),
            failed: e.failed, skipped: e.skipped, score: e.partial ? null : e.score.score, ...(e.grade ? { grade: e.grade } : {}),
            ...(e.class ? { cls: e.class, classConf: e.classConf } : {}),
            measures: { ...Object.fromEntries((this.action.reportFields ?? []).map((f) => [f.feature, e.features[f.feature]]).filter(([, v]) => typeof v === 'number')), ...(wrist ? { [WRIST_FEATURE]: wrist.deg } : {}) },
          });
          if (slowRep) this.slowReps.add(this.record.reps[this.record.reps.length - 1]);
          this.report.persist();
        }
        log.rep({
          動作: this.action.id, 組: this.setNo, 第幾次: e.type === 'rep' ? e.count : '無法確認', 判定: VERDICT_LABEL[e.verdict], ...(e.evidence ? { 證據: e.evidence } : {}),
          評等: e.grade ?? '無', 分數: e.score.score, 評到的權重比例: +e.score.coverage.toFixed(2), 未通過: e.failed, 跳過: e.skipped,
          ...(e.class ? { 分類: this.action.classify?.labels?.[e.class] ?? e.class, 分類信心度: e.classConf } : {}),
          秒數: +(e.durationMs / 1000).toFixed(2), 彙總量: e.features, 最長幀間隔毫秒: Math.round(gap),
          ...this.trialTrace(),
        });
      }
      if (this.demo && this.demo.length >= CONFIG.demo.attempts) this.finishDemo();
      else if (!this.demo && !this.recordingDemo && r.repCount >= this.settings.reps) this.finishSet('complete');
    } else if (this.state === 'running' || this.state === 'paused') {
      if (this.lost) this.lastResult = this.engine.update(now, {}, this.action.landmarksRequired);
    } else if (this.state !== 'rest' && this.state !== 'done') {
      this.lastResult = null; // 休息與完成時保留最後結果，讓次數停在這組的成績
    }
  }

  // ───────────── 效能監控與自動降級 ─────────────

  /**
   * 降級依據是「處理一張畫面總共花多久」（推論＋規則＋畫圖），不是畫面 FPS：體育館光線暗時鏡頭本身會降到 15 FPS，
   * 那不是電腦算不動，降級也沒用。只看推論也不夠：慢的電腦上，推論以外的部分也會拖慢（CPU 放慢 6 倍實測）。
   */
  private workMs = 0;
  private modelText = '';
  /** 模型剛載入的前幾幀含 GPU 暖機，耗時不具代表性，不列入平均 */
  private warmup = 15;
  private trackFps(now: number, inferMs: number): void {
    this.frameTimes.push(now);
    while (this.frameTimes.length && now - this.frameTimes[0] > 1000) this.frameTimes.shift();
    if (!this.warmup) this.perf.infer.push(inferMs);
    const t = this.tracker.timings;
    const modes = [this.tracker.variant, this.tracker.maxFps ? `輕量（CPU，每秒最多 ${this.tracker.maxFps} 次）` : this.tracker.delegate, this.camera.resolution];
    if (t.first !== undefined) modes.push(`載入 ${t.model ?? '—'}＋${t.init ?? '—'}＋首次 ${t.first} 毫秒`);
    if (this.engineWhy && this.engineWhy !== '自動') modes.push(this.engineWhy);
    if (this.camera.captureFps) modes.unshift(`擷取 ${this.camera.captureFps}`);
    if (this.degradeLevel >= 3) modes.push('面板與重播減量');
    this.modelText = `${modes.join('・')}${this.degradeLevel ? `・降級第 ${this.degradeLevel} 級` : ''}`;
  }

  private trackLoad(now: number, workMs: number): void {
    if (this.warmup > 0) { this.warmup--; return; }
    this.workMs = this.workMs ? this.workMs * 0.9 + workMs * 0.1 : workMs;
    const P = CONFIG.perf, limit = 1000 / P.degradeBelowFps;
    if (this.workMs > limit && document.visibilityState === 'visible') {
      this.lowFpsSince ??= now;
      if (now - this.lowFpsSince > P.degradeAfterMs && now - this.lastDegradeAt > P.degradeCooldownMs && this.degradeLevel < 3) void this.degrade(now);
    } else this.lowFpsSince = null;
    if (this.degradeLevel < 2 || this.workMs >= limit * P.recoverRatio) this.fastSince = null;
    else if (now - (this.fastSince ??= now) > P.recoverAfterMs && this.upgrades < P.maxUpgrades) void this.upgrade();
  }

  private lastRecoverAt = -Infinity;
  private recoverTries = 0;
  /** 這次開啟網頁以來，顯示卡出問題幾次（每次＝從被收走到恢復或放棄） */
  private gpuEpisodes = new GpuEpisodes(CONFIG.perf.maxGpuEpisodes);
  /** 從什麼時候開始在等顯示卡恢復；null = 正常 */
  private recoverFrom: number | null = null;
  /** 顯示卡資源被瀏覽器收走、或推論出錯：重新載入模型 */
  private async recoverModel(now: number): Promise<void> {
    // 失敗越多次等越久（最多每 10 秒一次）。
    // 顯示卡出錯後，Chrome 會封鎖這個網站的 WebGL 約 2 分鐘；網頁自己 location.reload() 解不開（實測），
    // 只有瀏覽器的重新整理或等時間過才會恢復。所以要等超過 2 分鐘才放棄，等的時候告訴使用者。
    if (now - this.lastRecoverAt < Math.min(10_000, 1500 * (1 + this.recoverTries))) return;
    this.lastRecoverAt = now;
    if (this.recoverFrom === null) {
      // 新的一次「顯示卡出問題」。同一次開啟網頁出問題超過上限就不再自動重試：不無限重試、不自動重新整理
      if (!this.gpuEpisodes.next()) {
        this.camera.stop();
        this.closePose();
        this.fail(Object.assign(new Error('顯示卡一直出問題'), { name: 'GpuUnstableError' }));
        return;
      }
    }
    this.recoverFrom ??= now;
    if (this.camera.isFile) this.camera.video.pause(); // 影片等模型回來再繼續，不漏掉中間的動作
    if (now - this.recoverFrom > CONFIG.perf.recoverGiveUpMs) {
      this.recoverTries = 0; this.recoverFrom = null;
      this.camera.stop();
      this.fail(Object.assign(new Error('模型無法恢復'), { name: 'ModelError' }));
      return;
    }
    this.recoverTries++;
    if (!PoseTracker.gpuAvailable()) {
      log.info('顯示卡資源還沒恢復，稍後再試', { 第幾次: this.recoverTries });
      if (this.state === 'align') this.setAlign('系統正在恢復', '', '先等一下，最多 2 分鐘');
      else this.lastCoach = { text: '先停一下，系統正在恢復', tone: 'info', highlight: [] };
      this.updatePanel();
      return;
    }
    this.busy = true;
    try {
      await this.loadPose(this.tracker.variant, this.tracker.numPoses);
      if (this.ballDet) { try { this.ballDet.close(); } catch { /* 已經失效 */ } this.ballDet = null; await this.ensureBall(); }
      this.metricComp.reset();
      log.info('顯示卡資源被收走，已重新載入模型', { 花費毫秒: Math.round(performance.now() - now) });
    } catch (e) { console.error('重新載入模型失敗，稍後再試', e); }
    finally { this.busy = false; this.frameTimes = []; this.warmup = 15; this.workMs = 0; this.lastSeen = performance.now(); }
  }

  /**
   * 降級：第 1 級換 lite 模型，第 2 級鏡頭解析度減半（長寬比不變、鏡頭不中斷），第 3 級少做不影響判定的事（教師面板每秒更新 2 次、重播每秒 15 張）。
   * 不隔幀推論：那會讓判定更差，畫面也不會更順。
   * 每一級都不動狀態、次數與校正，做到一半也不會被打斷。已經是 lite 就直接跳到第 2 級。
   */
  private async degrade(now: number): Promise<void> {
    this.lastDegradeAt = now; this.lowFpsSince = null; this.fastSince = null;
    if (this.degradeLevel === 0 && this.tracker.variant === 'lite') this.degradeLevel = 1;
    this.degradeLevel++;
    if (this.degradeLevel === 2 && !(await this.camera.setLongSide(CONFIG.perf.lowResLongSide))) this.degradeLevel = 3; // 影片檔或鏡頭不肯改：跳到第 3 級
    if (this.degradeLevel === 1) {
      this.busy = true;
      try { await this.loadPose('lite', this.tracker.numPoses); } finally { this.busy = false; }
      this.report.noteModelSwitch();
    }
    console.info('效能降級至第', this.degradeLevel, '級');
    this.afterLevelChange();
  }

  /** 又變快了：升回一級。模型不換回 full（換模型要停一下，而且 full 就是太慢才換掉的） */
  private async upgrade(): Promise<void> {
    this.upgrades++; this.fastSince = null;
    if (this.degradeLevel === 3) this.degradeLevel = 2;
    else if (this.degradeLevel === 2) { await this.camera.setLongSide(CONFIG.perf.defaultWidth); this.degradeLevel = 1; }
    console.info('效能恢復，升回第', this.degradeLevel, '級');
    this.afterLevelChange();
  }

  private afterLevelChange(): void { this.frameTimes = []; this.lastDegradeAt = performance.now(); this.warmup = 15; this.workMs = 0; }

  // ───────────── 畫面 ─────────────

  private setAlign(title: string, hint: string, status: string, cls = '', progress = 0): void {
    if (this.state !== 'off') $('align').classList.remove('hidden');
    $('align-hint').textContent = hint;
    $('align-title').textContent = title;
    $('align').classList.remove('guiding');
    const st = $('align-status');
    st.textContent = status;
    st.className = `align-status ${cls}`;
    $('align-progress').style.width = `${Math.round(progress * 100)}%`;
  }

  /** 還沒對好位就按開始：只用文字顏色提示，不閃爍 */
  private flashAlign(): void {
    $('align-status').animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
  }

  /**
   * 站位指引：往哪裡移、手機怎麼調（placementCue）。穩定 0.6 秒才換，提示不會跳來跳去。
   * 計數中只在必要的點看不到時才用（取代「往後退一步」：腳被切掉但頭上還有空間時，說「手機放低」）。
   */
  private updatePlacement(now: number, p: PoseOutput | null): void {
    const raw = p ? placementCue(p.image, p.visibility, { need: framingNeeds(this.action), mirror: this.mirrorLive(), wide: this.action.guide === 'wide' }) : null;
    this.placementRaw = raw;
    this.placement = this.placementSteady.push(now, raw?.cue ?? null);
  }

  /** 對位卡片上暫時顯示的一句話（例：換不到後鏡頭）：從第一次出現在畫面上算 3 秒（模型還在載入時先留著），也給報讀軟體唸 */
  private alignNote: { text: string; until: number } | null = null;
  private noteAlign(text: string): void {
    this.alignNote = { text, until: 0 };
    $('live-text').textContent = text;
  }

  /** 必要的點看不到：說是哪裡，以及怎麼移（沒有更具體的方向時說往後退） */
  private missingText(missing: string[]): string {
    const parts = [...new Set(missing.map(pointLabel))].join('、');
    const how = this.placement && this.placement !== 'forward' ? PLACEMENT_TEXT[this.placement] : '請往後退一步';
    return `${how}，讓鏡頭看到你的${parts}`;
  }

  /** 一定要看到球的動作一直沒看到球：原因不同，要做的事也不同（模型沒載好時，叫人把手機放穩沒有用） */
  private noBallText(): string {
    if (!this.ballDet) return `看球的功能沒有載入：請${this.camera.isFile ? '關閉影片' : '停止相機'}，再開一次`;
    if (this.settings.skeletonOnly) return '看不到球：開著「只看骨架」時常常看不到';
    return '看不到球：手機放穩，球留在畫面裡';
  }

  /** 對位：位置指引 → 站好（要用到身高的動作順便量身高）→ 可以開始。回傳真的要提醒的缺點 */
  private updateAlign(now: number, missing: string[]): string[] {
    const p = this.pose && !this.lost ? this.pose : null, v = this.camera.video;
    this.updatePlacement(now, p);
    const block = p ? blockingMissing(missing, p.visibility, this.settings.minVisibility) : missing;
    this.alignOut = this.gate.push({ t: now, pose: p, missing: block, placement: this.placement, cameraMoving: this.camMovingSince !== null, videoW: v.videoWidth, videoH: v.videoHeight }, !!this.action.needs?.calibration);
    const c = this.gate.calibration;
    if (this.alignOut.calibrated && c) {
      this.calibSession++;
      log.info('身高校正完成', {
        一個身高的像素: Math.round(c.pxPerHeight), 軀幹像素: Math.round(c.torsoPx),
        變異係數: +c.cv.toFixed(3), 樣本數: c.samples, 解析度: `${c.videoW}×${c.videoH}`,
        方法: `站直不動 ${CONFIG.calibration.holdMs / 1000} 秒，鼻子到腳跟像素中位數 ÷ ${CONFIG.calibration.noseToHeelRatio}`,
      });
    }
    return block;
  }

  /** 鏡頭實際給的（前或後、解析度、每秒幾張、縮放）和這台裝置每秒實際分析幾張。都是「拿到的值」，不是要求的值 */
  private camInfo(): { text: string; got: number; slow: boolean } {
    if (this.camera.isFile || !this.camera.live) return { text: '', got: 0, slow: false };
    const f = this.camera.facing, v = this.camera.video, z = this.camera.zoomRange();
    const need = this.action.needs?.minFps ?? CONFIG.perf.minFps, got = Math.round(this.perf.pose.fps(performance.now()));
    const parts = [f === 'environment' ? '後鏡頭' : f === 'user' ? '前鏡頭' : '鏡頭', v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : ''];
    if (this.camera.captureFps) parts.push(`每秒拍 ${this.camera.captureFps} 張`);
    if (z && Math.abs(z.value - 1) > 0.05) parts.push(`縮放 ${Math.round(z.value * 10) / 10}×`);
    if (this.mirrorLive()) parts.push('鏡像');
    if (got) parts.push(`每秒分析 ${got} 張`);
    return { text: parts.filter(Boolean).join('・'), got, slow: got > 0 && got < need };
  }

  /** 對位卡片最下面一行：這台裝置分析得比這個動作需要的少時才出現。鏡頭的細節在老師的「效能」（data-cam 給測試讀） */
  private renderCamLine(): void {
    const el = $('align-cam'), c = this.camInfo();
    const warn = c.slow ? `這台裝置每秒只分析 ${c.got} 張，可能漏掉動作` : '';
    if (el.dataset.cam !== c.text) el.dataset.cam = c.text;
    if (el.textContent !== warn) el.textContent = warn;
  }

  /** 指示卡的高度（變了才量）：取景框要排在它下面，頭才不會被蓋住 */
  private guideCard = 0;
  /** 取景框的上緣（0–1，影片高度的比例） */
  private guideTop(): number {
    const v = this.camera.video, { w, h } = this.stageSize, c = this.guideCard;
    if (!c || !v.videoWidth || !h || w > h) return 0.08; // 橫放：指示在左上角，不在框的上面
    const shown = v.videoHeight * Math.min(w / v.videoWidth, h / v.videoHeight);
    return Math.min(0.3, Math.max(0.08, (c + 18 - (h - shown) / 2) / shown));
  }

  /** 對位時的一句指示：現在要做什麼是主角（大字），怎麼站是小字 */
  private guide(status: string, cls = '', progress = 0, hint = this.demo ? `拍攝校正：老師做 ${CONFIG.demo.attempts} 次標準動作` : this.action.viewHint): void {
    this.setAlign(`${VIEW_LABEL[this.action.view]}站，全身入鏡`, hint, status, cls, progress);
    $('align').classList.add('guiding');
  }

  private renderAlign(missing: string[]): void {
    const a = this.action;
    this.renderCamLine();
    if (usesHand(a) && !this.handOk) return this.guide('先選這位同學用哪隻手', '');
    if (this.camera.isFile && !a.needs?.calibration) return this.setAlign('影片準備好了', '', '按「開始」，從頭開始數', 'ready', 1);
    if (this.recordingDemo) this.setAlign('老師示範', '', '', '');
    if (this.alignNote) {
      const now = performance.now();
      if (!this.alignNote.until) this.alignNote.until = now + 3000;
      if (now < this.alignNote.until) return this.guide(this.alignNote.text, '');
      this.alignNote = null;
    }
    if (this.camMuted) return this.guide(CAM_MUTED_TEXT, '');
    // 可以開始就說可以開始：文字、上面的狀態、按鈕都看同一個判斷（一兩張沒抓到人時才不會互相矛盾）
    if (this.gate.ready) return this.guide('準備好了，按「開始」', 'ready', 1, this.camMovingSince !== null ? '鏡頭請固定不動，放在腳架或桌上' : this.placement === 'forward' ? '往前一步會更準' : undefined);
    if (this.lost) return this.guide('請走進框裡', '');
    if (missing.length) return this.guide(this.missingText(missing), '');
    if (this.camMovingSince !== null) return this.guide('鏡頭請固定不動，放在腳架或桌上', '');
    if (this.placement && this.placement !== 'forward') return this.guide(PLACEMENT_TEXT[this.placement], '');
    const o = this.alignOut;
    // 一直量不到身高時，說出缺什麼，不要只叫人站著等
    const why = o?.waiting === 'notVisible' ? '讓鏡頭看到你的頭和腳' : o?.waiting === 'notStraight' ? '膝蓋伸直，站好' : '';
    this.guide(why || (a.needs?.calibration ? '站直，不要動' : '很好，先不要動'), why ? '' : 'ready', o?.progress ?? 0);
  }

  private showInterstitial(eyebrow: string, title: string, msg: string, counts?: FrameResult['counts']): void {
    $('interstitial').classList.remove('hidden');
    $('int-eyebrow').textContent = eyebrow;
    $('int-title').textContent = title;
    $('int-msg').textContent = msg;
    $('int-counts').classList.toggle('hidden', !counts?.attempts);
    if (counts) setHtml($('int-counts'), this.countChips(counts));
  }

  /** 已達成／待改善／無法判定。顏色之外一定有形狀與文字 */
  private countChips(c: FrameResult['counts']): SafeHtml {
    const chip = (cls: string, icon: SafeHtml, label: string, n: number) => html`<span class="vchip ${cls}${n ? '' : ' zero'}"><i>${icon}</i><span>${label}</span><b>${n}</b></span>`;
    return html`${chip('achieved', ICON.check, '已達成', c.achieved)}${chip('improve', ICON.up, '待改善', c.improve)}${chip('undetermined', ICON.question, '無法判定', c.undetermined)}`;
  }

  private updatePanel(): void {
    const a = this.action;
    const r = this.lastResult;
    const st = this.state;
    const c = this.flow();
    document.body.dataset.state = st;
    // 慣用手的問題只在對位時出現：狀態或確認結果一變就更新，不靠各個流程自己記得呼叫
    const hk = `${st}|${this.handOk}|${this.settings.hand}|${this.action.id}`;
    if (hk !== this.handKey) { this.handKey = hk; this.syncHand(); }
    if (st !== 'align' && st !== 'loading' && st !== 'error') $('align').classList.add('hidden');
    const replaying = this.replayPlayer.playingClip;
    $('lost').classList.toggle('hidden', !(this.lost && !replaying && !this.analysis.showingClip && st === 'running'));

    // 操作列：主要按鈕的文字與能不能按，完全由 flow.ts 決定
    const pb = primaryButton(c), prim = $<HTMLButtonElement>('btn-primary');
    const icon = { open: ICON.camera, retry: ICON.camera, start: ICON.play, pause: ICON.pause, resume: ICON.play, nextSet: ICON.play, nextStudent: ICON.next, signal: ICON.play, cancelSignal: ICON.close, replayFile: ICON.replay, cancelOpen: ICON.close, arm: '', disarm: '', none: '' }[pb.action];
    setHtml(prim, html`${icon ? html`<span data-icon>${icon}</span>` : ''}<span class="pb-text">${this.recordingDemo && pb.action === 'start' ? '開始示範' : pb.label}${pb.sub ? html`<small>${pb.sub}</small>` : ''}</span>`);
    prim.setAttribute('aria-disabled', String(!pb.enabled));
    prim.classList.toggle('waiting', !pb.enabled);
    prim.classList.toggle('arm', pb.action === 'arm' || pb.action === 'disarm');
    prim.classList.toggle('armed', pb.action === 'disarm');
    prim.classList.toggle('calm', pb.action === 'pause' || pb.action === 'cancelSignal');
    prim.classList.toggle('long', pb.action === 'signal'); // 「下一次起跑」五個大字：寬的畫面先收起圖示
    const armed = this.armed.isArmed('reset', performance.now());
    const reset = $<HTMLButtonElement>('btn-reset');
    reset.disabled = this.lock.on || !allowed('reset', c); // 鎖定時不能刪掉做過的次數
    reset.classList.toggle('armed', armed);
    reset.querySelector('.lbl')!.textContent = armed ? '再按一次' : '重來這組';
    $<HTMLButtonElement>('btn-end').disabled = !allowed('endSet', c);
    $<HTMLButtonElement>('btn-next').disabled = !allowed('next', c);
    const live = st !== 'off' && st !== 'loading' && st !== 'error';
    $('btn-camera').querySelector('.lbl')!.textContent = this.camera.isFile ? '關閉影片' : '停止相機';
    $<HTMLButtonElement>('btn-demo-clip').disabled = !live;
    $('btn-demo-clip').classList.toggle('armed', this.recordingDemo);
    // 下面那一排永遠是「停止相機｜大按鈕｜下一位」，位置不跟著狀態變（做到一半按下一位會先問）；
    // 其他操作（結束這組、重來這組、重看…）只在用得到的狀態出現，做的時候那一排收起來，影像才大
    const vis = (id: string, on: boolean) => $(id).classList.toggle('hidden', !on);
    vis('btn-camera', live);
    vis('btn-next', allowed('next', c) && (st === 'align' || st === 'running' || st === 'paused' || st === 'rest' || st === 'done'));
    vis('btn-end', st === 'paused' && allowed('endSet', c));
    vis('btn-reset', st === 'paused' && !this.lock.on && allowed('reset', c));
    vis('btn-replay', this.settings.replay && !!this.lastClip && (st === 'align' || st === 'paused'));
    vis('btn-delay', this.settings.replay && !this.camera.isFile && (st === 'align' || st === 'paused' || (st === 'running' && this.replayPlayer.delayOn)));
    vis('btn-demo-clip', this.recordingDemo || (this.settings.mode === 'compare' && !this.lock.on && st === 'align'));
    // 對位時才換鏡頭、轉向（做到一半換，位置和身高比例都不能用）
    const cam = live && !this.camera.isFile && st === 'align' && !this.recordingDemo;
    vis('btn-facing', cam && this.cameras.length > 1);
    if (st === 'align') this.renderCamLine();
    const zs = cam ? this.zoomStops() : [], zon = zs.find((x) => x.on);
    vis('btn-zoom', zs.length > 1);
    if (zs.length > 1) {
      $('btn-zoom').querySelector('.lbl')!.textContent = zon?.label ?? zs[0].label;
      $('btn-zoom').setAttribute('aria-label', `鏡頭：${zon?.label ?? zs[0].label}，按一下換成${zs[(zs.indexOf(zon ?? zs[0]) + 1) % zs.length].label}`);
    }
    $('btn-facing').setAttribute('aria-label', (this.camera.facing || this.settings.facing) === 'environment' ? '換成前鏡頭' : '換成後鏡頭');
    vis('btn-orient', cam && this.touchFirst());
    $('btn-orient').querySelector('.lbl')!.textContent = innerHeight > innerWidth ? '轉橫的' : '轉直的';
    vis('align-howto', st === 'align' && !this.recordingDemo);
    $('acts').classList.toggle('hidden', !$('acts').querySelector('.act:not(.hidden)'));
    this.renderPill(st, c);

    // 一個大數字：有效辨識的次數（動作不標準也算一次，做得好不好看旁邊三格）
    const reps = r?.repCount ?? 0;
    $('reps').textContent = String(reps);
    $('reps').parentElement!.classList.toggle('n3', reps > 99); // 三位數（棒式 120 秒）：字小一點，評等才放得下
    $('reps-target').textContent = `/${this.demo ? CONFIG.demo.attempts : this.settings.reps} ${a.unit}`;
    $('reps-bar').style.width = `${Math.min(100, (reps / Math.max(1, this.settings.reps)) * 100)}%`;
    const counts = r?.counts ?? { attempts: 0, recognized: 0, achieved: 0, improve: 0, undetermined: 0 };
    setHtml($('count-chips'), this.countChips(counts));
    this.renderRepNum(st);
    this.renderRepGrade(st, r);

    // 組數圓點
    $('sets-label').textContent = this.recordingDemo ? '老師示範' : `第 ${this.setNo} 組`;
    const dots = Array.from({ length: Math.min(10, this.settings.sets) }, (_, i) => {
      const n = i + 1;
      const done = n < this.setNo || (n === this.setNo && (st === 'rest' || st === 'done'));
      return html`<i class="${done ? 'done' : n === this.setNo ? 'now' : ''}"></i>`;
    });
    setHtml($('set-dots'), html`${dots}`);

    // 提示（轉播字幕）。重看上一次時：字幕換成那一次要改的那一句（沒把握時不講）
    const cue = replaying ? { text: this.lastClip?.cue?.text ?? '', tone: this.lastClip?.cue?.tone ?? 'info' } : this.lastCoach;
    const cueEl = $('cue');
    const showCue = replaying ? !!cue.text : st === 'running' && !this.lost && !this.analysis.showingClip && !!cue.text;
    cueEl.classList.toggle('hidden', !showCue);
    if (showCue) {
      cueEl.className = `cue ${cue.tone}`;
      const ic = ICON[cue.tone as keyof typeof ICON] ?? ICON.info;
      if (cueEl.dataset.text !== cue.text) {
        cueEl.dataset.text = cue.text;
        setHtml(cueEl.querySelector('.cue-icon')!, ic);
        cueEl.querySelector('.cue-text')!.textContent = cue.text;
        $('live-text').textContent = cue.text; // 給報讀軟體
        cueEl.style.animation = 'none'; void cueEl.offsetWidth; cueEl.style.animation = '';
      }
    } else cueEl.dataset.text = '';

    // 暫停 / 組間休息 / 完成
    if (replaying || this.analysis.showingClip) $('interstitial').classList.add('hidden');
    else if (c.fileEnded) this.showInterstitial('影片播完了', `${reps} ${a.unit}`, '', counts);
    else if (st === 'paused') this.showInterstitial('暫停中', `這組 ${reps} ${a.unit}`, '按「繼續」接著數');
    else $('interstitial').classList.add('hidden');
    this.renderResult(st, reps, counts, !!replaying);

    const slow = this.tooSlow(performance.now());
    const waiting = this.tracker.contextLost && this.recoverFrom !== null && st !== 'off' && st !== 'error';
    $('slow').classList.toggle('hidden', !slow && !waiting);
    if (waiting) $('slow').textContent = '給老師：瀏覽器暫停了顯示卡，約 2 分鐘內會自己恢復。按瀏覽器的重新整理有時比較快（實測 1 秒到 108 秒都有），紀錄會保留';
    else if (slow) $('slow').textContent = '這台裝置太慢，快的動作可能會漏掉';

    // 教師面板：每秒更新 8 次就夠，不必每一幀重畫（降級時 2 次）
    const now = performance.now();
    if (this.settings.mode === 'teacher' && now - this.lastPanelAt > (this.degradeLevel >= 3 ? 500 : 125)) { this.lastPanelAt = now; this.renderTeacher(now); }
  }

  /** 上方的狀態：載入、等授權、對位、分析中、暫停、休息、完成、錯誤——文字＋圖示＋顏色，不只靠顏色 */
  private renderPill(st: State, c: FlowContext): void {
    const [text, icon, tone] = pillFor(st, {
      engine: this.loadPhase === 'model', demo: !!this.recordingDemo, canStart: c.canStart,
      recording: this.setRec.recording, gpuWait: this.tracker.contextLost && this.recoverFrom !== null,
    });
    const key = `${text}|${tone}`;
    if (key === this.pillKey) return;
    this.pillKey = key;
    const pill = $('live-status');
    pill.className = `status-pill ${tone}`;
    setHtml(pill.querySelector('i')!, ICON[icon]);
    pill.querySelector('span')!.textContent = text;
  }

  /** 練習結果（一組做完、全部做完）：辨識到幾次、三種結果（文字＋圖示＋數字）、一句技術建議。不打百分比分數 */
  /** 深蹲、伏地挺身：這一組每一下的角度和目標（repNumbers.ts）。老師示範、沒有紀錄時是 null */
  private repNums(): (RepNumbers & { spec: RepNumberSpec; target: Range | null }) | null {
    const spec = REP_NUMBER[this.action.id];
    if (!spec || !this.record || this.demo || this.recordingDemo) return null;
    const a = this.action, s = this.settings, c = this.checksById.get(spec.check);
    const target = c && !(s.disabledChecks[a.id] ?? []).includes(c.id) ? effectiveRange(c, s.tolerance, s.overrides[a.id]?.[c.id], a.tolerance) : null;
    return { spec, target, ...repNumbers(this.record.reps, this.setNo, spec, target, (r) => this.slowReps.has(r)) };
  }

  /** 練習中計數旁邊：「上一下 膝角 約 55°」 */
  private renderRepNum(st: State): void {
    const el = $('rep-num');
    el.classList.toggle('jump', this.isJump);
    if (this.isJump) { this.renderJump(st, el); return; }
    if (this.action.needs?.wristSnap) { this.renderWrist(st, el); return; }
    if (this.action.id === CHAIN_ACTION) { this.renderChain(st, el); return; }
    const rn = st === 'running' || st === 'paused' ? this.repNums() : null;
    // 最近的這一下沒有數字（看不到關節、分析太慢）就不顯示，不留著前一下的
    const last = rn?.nums[rn.nums.length - 1];
    el.classList.toggle('hidden', !last || last.n !== rn?.total);
    if (!rn || !last) return;
    // 分成三段，只在段和段之間換行，不會斷成「…約／45°」。手機直放時「上一下」收起來（rn-head）
    const parts: [string, string][] = [['rn-head', '上一下'], ['rn-k', rn.spec.short], ['rn-v', degText(last.deg, rn.spec)]];
    if (el.textContent !== parts.map((x) => x[1]).join(' ')) {
      const spans = parts.map(([cls, text]) => { const sp = document.createElement('span'); sp.className = cls; sp.textContent = text; return sp; });
      el.replaceChildren(spans[0], ' ', spans[1], ' ', spans[2]);
    }
    el.classList.toggle('no', last.ok === false);
  }

  /** 原地跳高，計數旁邊：「上一次 約 36 公分」。這一次沒量到就不顯示，不留著前一次的 */
  private renderJump(st: State, el: HTMLElement): void {
    const last = (st === 'running' || st === 'paused') && this.record && !this.demo && !this.recordingDemo ? jumpSet(this.record.reps, this.setNo).last : null;
    el.classList.toggle('hidden', !last);
    el.classList.remove('no');
    if (!last) return;
    const parts: [string, string][] = [['rn-head', '上一次'], ['rn-k', '約'], ['rn-v', `${toCm(last.rise, this.bodyCm)} 公分`]];
    if (el.textContent !== parts.map((x) => x[1]).join(' ')) el.replaceChildren(...parts.flatMap(([cls, text], i) => { const sp = document.createElement('span'); sp.className = cls; sp.textContent = text; return i ? [' ', sp] : [sp]; }));
  }

  /** 動力鏈，計數旁邊：「上一下 肩 晚約 0.5 秒」。這一下沒量到就不顯示 */
  private renderChain(st: State, el: HTMLElement): void {
    const last = (st === 'running' || st === 'paused') && this.settings.formTiming === 'live' && this.record && !this.demo && !this.recordingDemo ? chainLast(this.record.reps, this.setNo) : null;
    el.classList.toggle('hidden', !last);
    el.classList.toggle('no', last?.ok === false);
    if (!last) return;
    const parts: [string, string][] = [['rn-head', '上一下'], ['rn-k', '肩'], ['rn-v', last.text]];
    if (el.textContent !== parts.map((x) => x[1]).join(' ')) el.replaceChildren(...parts.flatMap(([cls, text], i) => { const sp = document.createElement('span'); sp.className = cls; sp.textContent = text; return i ? [' ', sp] : [sp]; }));
  }

  /** 投籃，計數旁邊：「上一下 手腕 有壓下去」。沒看清楚、不確定的那一下不顯示 */
  private renderWrist(st: State, el: HTMLElement): void {
    const w = this.lastWrist, v = w?.set === this.setNo && w.n === this.lastResult?.repCount ? w.r?.verdict : undefined;
    const show = (st === 'running' || st === 'paused') && this.settings.formTiming === 'live' && (v === 'snap' || v === 'straight');
    el.classList.toggle('hidden', !show);
    if (!show) return;
    const parts: [string, string][] = [['rn-head', '上一下'], ['rn-k', '手腕'], ['rn-v', WRIST_LABEL[v]]];
    if (el.textContent !== parts.map((x) => x[1]).join(' ')) el.replaceChildren(...parts.flatMap(([cls, text], i) => { const sp = document.createElement('span'); sp.className = cls; sp.textContent = text; return i ? [' ', sp] : [sp]; }));
    el.classList.toggle('no', v === 'straight');
  }

  /** 投籃，一組做完：手腕那一句話。這台裝置沒有看手腕時照實說 */
  private wristNote(): string {
    if (!this.action.needs?.wristSnap || !this.record || this.demo || this.recordingDemo) return '';
    const degs = this.record.reps.filter((r) => r.set === this.setNo && !r.partial).map((r) => r.measures?.[WRIST_FEATURE]);
    if ((!this.hands?.ready || this.degradeLevel >= 2) && !degs.some((d) => d !== undefined)) return degs.length ? '手腕：這台裝置這次沒有看手腕，其他項目照常。' : '';
    return wristText(degs, this.action.unit);
  }

  /**
   * 練習中次數旁邊：上一下的評等。「一組做完再講」時不顯示（等第會透露哪裡沒做到），一組做完在結果裡看。
   * 上一下無法判定時顯示「—」，不留著前一下的等第。
   */
  private renderRepGrade(st: State, r: FrameResult | null): void {
    const el = $('rep-grade');
    const o = r?.lastRep ?? null;
    const show = !!o && (st === 'running' || st === 'paused') && this.settings.formTiming === 'live' && !this.recordingDemo && !this.demo;
    el.classList.toggle('hidden', !show);
    if (!show || !o) { if (!show) this.gradeKey = ''; return; }
    const g = o.grade;
    // 沒有等第的兩種：沒做完整（不算次數）、無法判定
    const none = o.verdict === 'improve' ? '沒做完整' : '無法判定';
    const key = `${this.setNo}|${r!.counts.attempts}|${g}`;
    if (key === this.gradeKey) return;
    const fresh = this.gradeKey !== '';
    this.gradeKey = key;
    // 維持型（棒式等，每一秒評一次）說「剛剛」；其他照動作的單位：上一下、上一次
    const prev = this.action.repRule?.type === 'hold' ? '剛剛' : `上一${this.action.unit}`;
    el.className = `rep-grade g-${g ?? 'none'}`;
    el.querySelector('.rg-letter')!.textContent = g ?? '—';
    el.querySelector('.rg-text small')!.textContent = prev;
    el.querySelector('.rg-text b')!.textContent = g ? GRADE_LABEL[g] : none;
    el.setAttribute('aria-label', g ? `${prev}評等 ${g}，${GRADE_LABEL[g]}：${GRADE_REP_NOTE[g]}` : `${prev}${none}，不評等`);
    el.title = g ? `${prev}：${g} ${GRADE_LABEL[g]}（${GRADE_REP_NOTE[g]}）` : `${prev}${none}，不評等`;
    // 新的一下才跳一下（剛打開、切換狀態不跳）
    if (fresh) { void el.offsetWidth; el.classList.add('pop'); }
  }

  private renderResult(st: State, reps: number, counts: FrameResult['counts'], replaying: boolean): void {
    const show = (st === 'rest' || st === 'done') && !replaying && !this.analysis.showingClip;
    $('result').classList.toggle('hidden', !show);
    $('res-replay').classList.toggle('hidden', !(this.settings.replay && this.lastClip));
    $('res-detail').classList.toggle('hidden', this.lock.on);
    $('res-video').classList.toggle('hidden', this.lock.on || !videoType() || !(this.setRec.videos.length || this.setRec.pending || this.clips.of('student', this.action.id).length));
    if (!show) {
      // 收起來就清掉（上面有前一位的座號）：換人之後不會留在看不到的地方
      if (this.resultKey) { this.resultKey = ''; for (const id of ['res-eyebrow', 'res-title', 'res-msg', 'res-reps-trend', 'res-grade-title', 'res-grade-note', 'res-grade-counts', 'res-unseen', 'res-wrist']) $(id).textContent = ''; setHtml($('res-verdicts'), html``); setHtml($('res-reps-chart'), html``); }
      return;
    }
    const who = this.studentLabel();
    const rn = this.repNums();
    const grades = this.lastResult?.grades ?? { A: 0, B: 0, C: 0 };
    const sg = gradeSet(grades, counts.attempts, this.settings.reps);
    const key = JSON.stringify([st, this.setNo, reps, counts, grades, this.restMessage, who, rn?.nums, rn?.target, rn?.slow, this.wristNote(), this.isJump && [this.bodyCm, this.bodyMemory.has(this.studentLabel())]]);
    if (key === this.resultKey) return;
    this.resultKey = key;
    const unit = this.action.unit;
    $('res-eyebrow').textContent = `${who}・${st === 'done' ? `${this.settings.sets} 組全部完成` : `第 ${this.setNo} 組完成`}`;
    $('res-title').textContent = `辨識到 ${reps} ${unit}`;
    const row = (cls: string, icon: SafeHtml, label: string, n: number, note: string) =>
      html`<li class="${cls}${n ? '' : ' zero'}"><i>${icon}</i><span class="rv-text"><b>${label}</b><small>${note}</small></span><em>${n}</em></li>`;
    setHtml($('res-verdicts'), html`${row('achieved', ICON.check, '已達成', counts.achieved, '看得到的要求都做到')}${row('improve', ICON.up, '待改善', counts.improve, '有要求沒做到，或沒做完整')}${row('undetermined', ICON.question, '無法判定', counts.undetermined, '沒拍到全身，或不像這個動作')}`);
    // 這組的評等：沒有任何一次（例：影片裡沒做到動作）就整塊收起來
    const gradeOn = counts.attempts > 0;
    $('res-grade').classList.toggle('hidden', !gradeOn);
    $('res-grade-legend').classList.toggle('hidden', !gradeOn);
    $('res-grade').className = `res-grade g-${sg.grade ?? 'none'}${gradeOn ? '' : ' hidden'}`;
    $('res-grade').querySelector('.rg-letter')!.textContent = sg.grade ?? '—';
    $('res-grade-title').textContent = sg.grade ? `這組評等 ${sg.grade}：${GRADE_LABEL[sg.grade]}` : '這組先不評等';
    // 單位跟著動作：每一下、每一秒（棒式）、每一次
    const u = this.action.unit;
    $('res-grade-note').textContent = sg.grade
      ? GRADE_SET_NOTE[sg.grade]
      : `評得到的只有 ${sg.graded} ${u}，要至少 ${Math.min(CONFIG.grade.minReps, this.settings.reps)} ${u}、而且佔一半以上才評等`;
    // 整組大多沒評到的項目（細節類除外）：寫出來，不能讓人以為也做到了
    const set = this.lastResult?.set, un = this.action.checks.filter((c) => c.severity !== 'polish' && set?.items.some((i) => i.id === c.id && i.evaluated * 2 < set.scored));
    $('res-unseen').textContent = unseenNotes(this.action, un).map((n) => `${n.title}：${n.text}`).join('');
    $('res-unseen').classList.toggle('hidden', !un.length);
    const wrist = this.wristNote();
    $('res-wrist').textContent = wrist;
    $('res-wrist').classList.toggle('hidden', !wrist);
    $('res-grade-counts').textContent = sg.graded ? `每一${u}：${countsText(sg.counts)}` : '';
    $('res-msg').textContent = this.restMessage;
    $('res-msg').closest('.res-advice')!.classList.toggle('hidden', !this.restMessage);
    // 每一下的角度：沒有數字（別的動作、都沒評到）就整塊收起來
    const js = this.isJump && this.record && !this.demo && !this.recordingDemo ? jumpSet(this.record.reps, this.setNo) : null;
    const has = !!rn && rn.nums.length > 0;
    const chain = this.action.id === CHAIN_ACTION && this.record && !this.demo && !this.recordingDemo ? chainReps(this.record.reps, this.setNo).list : [];
    $('res-reps').classList.toggle('hidden', !has && !rn?.slow && !js?.best && !chain.length);
    const slowNote = rn?.slow ? `有 ${rn.slow} 下這台裝置分析得太慢，可能漏掉最低點，沒有列出角度。` : '';
    const trend = [has ? trendText(rn.nums, rn.spec) : null, slowNote].filter(Boolean).join('') || null;
    const top = js?.best ? toCm(js.best.rise, this.bodyCm) : null;
    $('res-reps').classList.toggle('jump', !!js);
    $('res-reps-title').textContent = top !== null ? `這組最高：約 ${top} 公分` : rn ? `${rn.spec.label}（約）` : chain.length ? '每一下的順序（約）' : '';
    setHtml($('res-reps-chart'), js?.best ? jumpBarsHtml(js, this.bodyCm) : has ? repBarsHtml(rn.nums, rn.spec, rn.target) : chain.length ? chainHtml(chain) : html``);
    $('res-body').classList.toggle('hidden', top === null);
    $('res-body-note').textContent = top !== null ? bodyNote(this.bodyMemory.get(this.studentLabel()) ?? null, this.settings.classHeightCm) : '';
    $('res-reps-trend').textContent = trend ?? '';
    $('res-reps-trend').classList.toggle('hidden', !trend);
    const gradeSay = !gradeOn ? '' : sg.grade ? `這組評等 ${sg.grade}，${GRADE_LABEL[sg.grade]}。` : '這組先不評等。';
    $('live-text').textContent = `${$('res-eyebrow').textContent}。辨識到 ${reps} ${unit}：${gradeSay}已達成 ${counts.achieved}、待改善 ${counts.improve}、無法判定 ${counts.undetermined}。${top !== null ? `最高約 ${top} 公分。` : ''}${this.restMessage}${trend ?? ''}${wrist}`;
  }

  /** 寬螢幕：詳細數字固定在右邊，不是拉起來的面板（和 styles.css 同一個條件） */
  private wideDetail(): boolean { return matchMedia('(min-width: 1100px) and (min-height: 600px)').matches; }

  /** 詳細數字：手機、平板是影像下面（橫放在右邊）的面板，看完收起來；大螢幕固定在右邊 */
  private toggleSheet(open = !document.body.classList.contains('sheet-open')): void {
    if (open) this.lastPanelAt = 0;
    // 寬螢幕沒有要拉起的面板，Esc 也不用先關它
    const wide = this.wideDetail(), sheet = open && !wide;
    document.body.classList.toggle('sheet-open', sheet);
    $('btn-detail').setAttribute('aria-pressed', String(sheet || (wide && this.settings.mode === 'teacher')));
  }

  /** 結果頁的「詳細分析」：切到詳細數字；有這位同學的片段就打開最近一次（逐格、曲線），沒有就打開數據面板 */
  private async showDetail(): Promise<void> {
    if (this.blocked()) return;
    // 一做完就按：等最後一下存好（不到半秒）再開，不然會開到前一下，或只有數據面板。等的時候換了人、開始下一組就不開
    const stamp = this.clipStamp, st = this.state;
    await this.clipSaving;
    if (stamp !== this.clipStamp || st !== this.state) return;
    if (this.settings.mode === 'student') this.setMode('teacher');
    const mine = this.clips.of('student', this.action.id);
    const last = mine[mine.length - 1];
    if (last) this.analysis.open(last.id); else this.toggleSheet(true);
    this.updatePanel();
  }

  private renderTeacher(now: number): void {
    const a = this.action, s = this.settings;
    const pts = [...new Set(a.landmarksRequired.map(pointLabel))].slice(0, 6).map((label) => {
      const names = a.landmarksRequired.filter((n) => pointLabel(n) === label);
      const v = this.pose && !this.lost ? Math.min(...names.map((n) => this.pointVis(n))) : 0;
      return { label, vis: v };
    });
    this.teacher.render({
      joints: () => (this.lost || !this.pose ? {} : jointAngles(this.pose.world, this.pose.visibility, s.minVisibility)),
      action: a, result: this.lastResult, running: this.state === 'running', disabled: new Set(s.disabledChecks[a.id] ?? []),
      range: (c) => effectiveRange(c, s.tolerance, s.overrides[a.id]?.[c.id], a.tolerance), band: (m) => this.bandFor(m),
      ruleVersion: ruleVersion(a), ruleKey: this.ruleInfo().key, toleranceLabel: { beginner: '初學', normal: '一般', advanced: '進階' }[s.tolerance],
      quality: { points: pts, switches: this.guard.switches, cameraMoving: this.camMovingSince !== null, calibrated: a.needs?.calibration ? !!this.gate.calibration : null, people: a.numPoses ?? 1 },
      perf: this.perf.snapshot(now, { ball: !!this.ballDet, basis: this.camera.isFile ? 'none' : this.frameClock.source as 'capture' | 'display' | 'callback' | 'none', bufferBytes: this.replayBuf.bytes() + this.clips.bytes() + this.setRec.bytes }),
      model: this.modelText, camera: this.camInfo().text, rejected: this.lastRejected, tooSlow: this.tooSlow(now),
    });
  }

  private slowSince: number | null = null;
  /** 這個動作需要的分析速度，裝置持續 3 秒達不到：快速動作會漏掉，要讓老師知道（也寫進報告附註） */
  private tooSlow(now: number): { need: number; got: number } | null {
    const need = this.action.needs?.minFps ?? CONFIG.perf.minFps, got = this.perf.pose.fps(now);
    if (got >= need || this.state !== 'running' || document.visibilityState !== 'visible') { this.slowSince = null; return null; }
    this.slowSince ??= now;
    if (now - this.slowSince < 3000) return null;
    this.report.noteSlow(this.action.name, need);
    return { need, got };
  }

  /** 某個點（含 best_ / mid_ / dom_ 虛擬點）現在看得多清楚 */
  private pointVis(name: string): number {
    const p = this.pose;
    if (!p) return 0;
    const m = /^(?:\w+:)?(mid|best|dom|off)_(.+)$/.exec(name);
    const v = (n: string) => p.visibility[LANDMARK_INDEX[n as LandmarkName]] ?? 0;
    if (!m) return v(name.replace(/^\w+:/, ''));
    const l = v(`left_${m[2]}`), q = v(`right_${m[2]}`);
    if (m[1] === 'mid') return Math.min(l, q);
    if (m[1] === 'best') return Math.max(l, q);
    const dom = this.settings.hand === 'right' ? q : l;
    return m[1] === 'dom' ? dom : this.settings.hand === 'right' ? l : q;
  }

  /** 學生練習／教師分析／動作比較 */
  private setMode(m: Mode): void {
    if (m !== 'student' && this.blocked()) return;
    this.settings.mode = m;
    if (this.intent === 'live' && m !== 'compare') this.liveMode = m;
    this.toggleSheet(m === 'teacher' && document.body.classList.contains('sheet-open'));
    if (m !== 'compare') this.setSolo('');
    this.save();
    document.body.dataset.mode = m;
    if (m === 'student') this.analysis.reset(); else this.analysis.refresh();
    this.updatePanel();
  }

  // ───────────── 事件 ─────────────

  private bindUI(): void {
    // 用手指或滑鼠按的才移開焦點（之後按空白鍵、簡報器才會是「開始」）；用鍵盤按的要留著，關掉對話框後才回得來
    const tap = (id: string, f: () => void) => $(id).addEventListener('click', (e) => { if ((e as PointerEvent).detail > 0) $(id).blur(); f(); });
    tap('btn-primary', () => void this.dispatch('primary'));
    tap('btn-end', () => void this.dispatch('endSet'));
    tap('btn-reset', () => void this.dispatch('reset'));
    tap('btn-next', () => void this.dispatch('next'));
    tap('btn-camera', () => { if (this.state === 'off' || this.state === 'error') void this.openSource(); else void this.dispatch('stopCamera'); });
    tap('btn-class', () => this.openClass());
    tap('btn-unlock', () => this.openClass());
    tap('btn-delay', () => this.toggleDelay());
    tap('btn-replay', () => this.playLastClip());
    tap('res-video', () => void this.openVideo());
    tap('res-replay', () => this.playLastClip());
    tap('res-detail', () => void this.showDetail());
    // 練習設定最上面：開相機練習、看影片、和示範比較
    for (const i of ['live', 'file', 'compare'] as const) tap(`go-${i}`, () => this.startIntent(i));
    // 標誌：回首頁。按著 ⌘、Ctrl 點的照瀏覽器的（在新分頁打開）
    $('brand').addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); if (e.detail > 0) $('brand').blur(); this.nav.home(); });
    document.querySelectorAll<HTMLButtonElement>('[data-back]').forEach((b) => b.addEventListener('click', () => this.nav.back()));
    tap('nav-home', () => this.nav.home());
    // 手機、平板開相機：先全螢幕（要在點擊當下要求；不支援或被拒絕就照舊）
    tap('btn-open', () => { if (this.touchFirst()) void this.enterFullscreen().catch(() => {}); void this.openSource(); });
    tap('btn-facing', () => void this.switchFacing());
    tap('btn-zoom', () => void this.cycleZoom());
    tap('btn-orient', () => void this.toggleOrientation());
    tap('btn-howto', () => this.openHowTo());
    tap('align-howto', () => this.openHowTo());
    tap('btn-observe', () => this.openObserve());
    tap('btn-setup-settings', () => void this.openSettings());
    // 即時分析左上角：停止相機並回到練習設定（做到一半先問）
    // 動作比較只看一邊：再按一次兩邊一起
    document.querySelectorAll<HTMLButtonElement>('.pane-solo').forEach((b) => b.addEventListener('click', () => this.setSolo(document.body.dataset.solo === b.dataset.solo ? '' : b.dataset.solo!)));
    // 即時分析中調規則與門檻（比較工具、詳細數字裡）：設定蓋在上面，不關相機
    tap('an-rules', () => void this.openSettings());
    tap('detail-rules', () => void this.openSettings());
    tap('btn-live-back', () => { if (this.state === 'error' || this.state === 'off') { this.shutdown(); this.showOff(); } else void this.dispatch('stopCamera'); });
    // 練習、比較時按「詳細數字」：一下就打開，再按一次收起來。寬螢幕的固定在右邊，收起來就是回到剛才的畫面
    tap('btn-detail', () => {
      if (this.settings.mode === 'teacher' && this.wideDetail()) { this.setMode(this.intent === 'compare' ? 'compare' : 'student'); return; }
      if (this.settings.mode === 'teacher') { this.toggleSheet(); return; }
      if (this.blocked()) return;
      this.setMode('teacher'); this.toggleSheet(true);
    });
    tap('detail-close', () => this.toggleSheet(false));
    document.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => b.addEventListener('click', () => this.stepSetting(b.dataset.step as 'sets' | 'reps', Number(b.dataset.d))));
    // 語音開關和即時畫面的靜音同一件事：像音量鍵，鎖定時也可以（不影響判斷與紀錄）
    $('set-voice').addEventListener('change', () => {
      this.settings.voice = $<HTMLInputElement>('set-voice').checked;
      if (!this.settings.voice) this.speaker.stop();
      this.coach.opts = { ...this.coach.opts, voice: this.settings.voice };
      this.save(); this.syncMute();
    });
    $('set-record').addEventListener('change', () => {
      if (!this.lock.on) { this.settings.recordSet = $<HTMLInputElement>('set-record').checked; this.save(); }
      this.renderRecordSwitch();
    });
    // 說話速度：學生自己調（剛學聽慢一點、熟了快一點），不影響判斷，鎖定時也可以
    document.querySelectorAll<HTMLButtonElement>('#voice-rate button').forEach((b) => b.addEventListener('click', () => {
      b.blur();
      this.settings.voiceRate = b.dataset.rate as Settings['voiceRate'];
      this.speaker.rate = CONFIG.coach.speechRates[this.settings.voiceRate];
      this.save(); this.renderSetup();
    }));
    tap('btn-demo-clip', () => { if (this.recordingDemo) { this.recordingDemo = false; this.toAlign(); this.updatePanel(); } else void this.startDemoClip(); });
    tap('btn-action', () => this.openPicker());
    tap('btn-far', () => this.toggleFar());
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) { this.ownFull = false; if (document.body.classList.contains('far')) this.setFar(false); }
      this.updatePanel();
    });
    tap('btn-help', () => this.openHelp());
    document.querySelectorAll<HTMLInputElement>('input.body-cm').forEach((i) => {
      // 打到一半（例：只打了 1、16）不換算，打完整了才算；離開欄位時把不合理的數字清掉
      i.addEventListener('input', () => { const v = parseBody(i.value); if (v !== null || i.value === '') this.setBody(v); });
      i.addEventListener('blur', () => { this.syncBody(); });
      i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-body]').forEach((b) => b.addEventListener('click', () => this.setBody(this.bodyCm + Number(b.dataset.body))));
    document.querySelectorAll<HTMLButtonElement>('#hand button, #align-hand button').forEach((b) => b.addEventListener('click', () => { b.blur(); this.setHand(b.dataset.hand as 'right' | 'left'); }));

    // 影片檔
    const file = $<HTMLInputElement>('video-file');
    const pickFile = () => void (async () => { if (!this.blocked() && await this.settleSet('換成影片')) file.click(); })();
    tap('btn-source', pickFile);
    tap('btn-use-file', () => { if (!this.blocked()) file.click(); });
    tap('btn-retry', () => void this.openSource());
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = ''; // 選同一支也會再觸發
      if (f && !this.blocked()) void this.openSource(f);
    });

    // 學生：三種改法都走 switchStudent；換人小視窗開著、換成功就關掉
    const whoDone = (ok: boolean) => { const d = $<HTMLDialogElement>('who-sheet'); if (ok && d.open) d.close(); };
    const kSel = $<HTMLSelectElement>('klass'), seatSel = $<HTMLSelectElement>('seat'), input = $<HTMLInputElement>('student');
    kSel.addEventListener('change', () => {
      kSel.blur();
      const v = kSel.value;
      if (this.blocked()) { this.renderWho(); return; }
      if (v === '__add') { this.renderWho(); void this.openSettings('classes'); return; }
      void this.switchStudent(() => {
        this.settings.currentClass = v;
        const k = this.roster();
        // 換班：從這個班這個項目第一位還沒測的座號開始
        if (k) this.seat = nextSeat(k.size, 0, this.report.doneSeats(k.name, this.action.id));
      }).then(whoDone);
    });
    seatSel.addEventListener('change', () => { const n = parseInt(seatSel.value, 10) || 1; seatSel.blur(); void this.switchStudent(() => { this.seat = n; }).then(whoDone); });
    input.addEventListener('change', () => {
      const v = input.value.trim().slice(0, 12) || this.nick;
      if (v !== this.nick) void this.switchStudent(() => { this.nick = v; }).then(whoDone); else this.renderWho();
    });
    // 練習中換人：同一組控制項搬進小視窗，關掉時搬回設定頁
    const whoSheet = $<HTMLDialogElement>('who-sheet');
    $('btn-who').addEventListener('click', () => { $('who-slot').append($('who-group')); this.renderWho(); whoSheet.showModal(); });
    $('who-done').addEventListener('click', () => whoSheet.close());
    whoSheet.addEventListener('close', () => { $('who-home').append($('who-group')); this.renderWho(); });
    // 打開下拉前更新記號（剛測完的同學）；只改文字，不重建選項，免得下拉被打斷
    const mark = () => { const k = this.roster(); if (k) for (const o of seatSel.options) o.textContent = this.seatText(k.name, Number(o.value)); };
    seatSel.addEventListener('pointerdown', mark);
    seatSel.addEventListener('focus', mark);

    // 切到別的分頁或縮小視窗：重播畫面全部丟掉；離開頁面：相機與所有影像都釋放
    // 切走太久（老師去做別的事、裝置被拿走）：相機自動停掉，紀錄保留
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
    document.addEventListener('visibilitychange', () => {
      clearTimeout(hiddenTimer);
      if (document.visibilityState === 'visible') { this.frameClock.touch(); this.sweep(); syncLogos(); if (this.nav.screen === 'setup') this.warmUp(); return; }
      this.clearReplay();
      this.setRec.idle();
      if (this.state === 'running' && !this.camera.isFile) void this.runPrimary('pause');
      // 相機沒開：先準備好的分析引擎也放掉，不在背景佔記憶體；回到練習設定會再準備
      hiddenTimer = setTimeout(() => { if (this.state === 'off') this.closePose(); else this.autoStop(); }, CONFIG.privacy.hiddenStopMs);
    });
    // 離開頁面：不管現在是什麼狀態（包含還在等授權），相機、影像、模型全部釋放
    window.addEventListener('pagehide', () => { this.shutdown(); this.closePose(); this.showOff(false); });
    // 從上一頁快取回來（iPhone Safari 常見）：相機已經關了，不要停在即時分析
    window.addEventListener('pageshow', (e) => { if (e.persisted && this.state === 'off') this.nav.leaveLive(); });
    // 別的分頁按了「清除全部學生資料」：這裡也清掉
    window.addEventListener('storage', (e) => { if (e.key === SessionReport.clearedKey && e.newValue) this.clearStudents(true); });
    setInterval(() => this.sweep(), 60_000);
    this.syncReplayButtons();

    // 靜音：像手機的音量鍵一樣，誰都可以按（鎖定時也可以），只關這個網頁的語音；嗶聲（起跑、計時）照樣有
    this.speaker.rate = CONFIG.coach.speechRates[this.settings.voiceRate];
    this.syncMute();
    tap('btn-mute', () => {
      this.settings.voice = !this.settings.voice;
      if (!this.settings.voice) this.speaker.stop();
      this.coach.opts = { ...this.coach.opts, voice: this.settings.voice };
      this.save(); this.syncMute();
      $<HTMLInputElement>('set-voice').checked = this.settings.voice;
    });

    const skBtn = $('btn-skeleton');
    const syncSk = () => skBtn.setAttribute('aria-pressed', String(this.settings.skeletonOnly));
    syncSk();
    tap('btn-skeleton', () => {
      this.settings.skeletonOnly = !this.settings.skeletonOnly;
      this.save(); syncSk();
      if (this.settings.skeletonOnly) this.dropImages();
    });

    tap('btn-report', () => { if (!this.blocked()) this.openReport(); });
    tap('btn-settings', () => void this.openSettings());

    window.addEventListener('keydown', (e) => {
      const tgt = e.target instanceof HTMLElement ? e.target : null;
      // 整頁的畫面（選動作、課堂紀錄、設定…）是非強制回應的 dialog：Esc 由這裡處理成「回上一頁」
      const modal = document.querySelector('dialog:modal');
      if (e.key === 'Escape' && !modal && !(tgt instanceof HTMLInputElement && tgt.value && tgt.type === 'search')) {
        if (document.body.classList.contains('sheet-open')) { this.toggleSheet(false); return; }
        if (this.nav.screen !== 'home' && this.nav.screen !== 'live') { e.preventDefault(); this.nav.back(); return; }
      }
      if (tgt?.closest('input, select, textarea, dialog') || modal) {
        if (e.key === 'Enter' && tgt?.id === 'student') tgt.blur();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (this.nav.screen !== 'live' && k !== 'a' && k !== '?') return;
      // 鍵盤焦點在某個按鈕上時，空白鍵是「按那個按鈕」，不要同時觸發開始
      if (e.code === 'Space') { if (tgt?.closest('button')) return; e.preventDefault(); void this.dispatch('primary'); }
      else if (k === 'r') void this.dispatch('reset');
      else if (k === 'e') void this.dispatch('endSet');
      else if (k === 'n') void this.dispatch('next');
      else if (k === 'v') this.toggleDelay();
      else if (k === 'p') this.playLastClip();
      else if (k === 'a') { e.preventDefault(); this.openPicker(); }
      else if (k === 'd') this.setMode(this.settings.mode === 'teacher' ? 'student' : 'teacher');
      else if (k === 'c') this.setMode(this.settings.mode === 'compare' ? 'student' : 'compare');
      else if (k === '?') this.openHelp();
      else if (k === 'h' && usesHand(this.action)) this.setHand(this.handOk && this.settings.hand === 'right' ? 'left' : this.handOk ? 'right' : this.settings.hand);
      else if (this.analysis.active && e.key === 'ArrowLeft') this.analysis.step(-1);
      else if (this.analysis.active && e.key === 'ArrowRight') this.analysis.step(1);
      else return;
      this.updatePanel();
    });
  }

  private autoStop(): void {
    if (document.visibilityState === 'visible' || this.state === 'off') return;
    if (this.record) { if (unfinished(this.flow())) this.report.closeSet(this.record, this.setNo, 'saved'); this.report.persist(); }
    const lost = this.setRec.unsaved > 0 || this.setRec.active;
    this.shutdown(); this.freshStudent(); this.showOff();
    const msg = `離開太久，已自動停止相機。紀錄還在${lost ? '，沒存的影片已經清掉' : ''}。`;
    $('align-status').textContent = msg;
    this.setNotice(msg); // 回到練習設定頁時看得到為什麼停了
  }

  /** 開「只看骨架」：已經留著的影像（延遲、重看、所有片段）立刻丟掉，只留骨架座標 */
  private dropImages(): void {
    for (const f of this.replayBuf.frames) f.img = null;
    if (this.lastClip) for (const f of this.lastClip.frames) f.img = null;
    this.replayRec.reset();
    this.replayShown?.bm.close();
    this.replayShown = null;
    this.clips.stripImages();
    this.setRec.dropImages();
    this.ballDet?.forget();
    this.overlay.clear();
  }

  // ───────────── 老師示範校正 ─────────────

  private async startDemo(): Promise<void> {
    if (this.blocked()) return;
    // 從下方的「設定」進來時相機沒有開：先到練習設定放好手機，按了「開啟相機」再開始
    this.demoNext = ['off', 'loading', 'error'].includes(this.state);
    if (this.state === 'off') { this.startIntent('live'); this.nav.go('setup', this.nav.screen === 'settings'); }
    if (this.demoNext) return;
    if (!(await this.settleSet('老師示範校正', true))) return;
    this.record = null;
    this.setNo = 1;
    this.demo = [];
    this.toAlign();
    this.speaker.say(`老師示範：請做 ${CONFIG.demo.attempts} 次標準動作`, true);
    this.updatePanel();
  }

  private finishDemo(): void {
    const outs = this.demo ?? [];
    this.demo = null;
    const id = this.action.id;
    const res = tuneFromDemo(this.action, outs, this.settings.tolerance, this.settings.overrides[id], this.settings.disabledChecks[id]);
    log.info('老師示範校正', res);
    this.speaker.say('示範完成', true);
    this.toAlign();
    openDemoResult($<HTMLDialogElement>('demo-dialog'), this.action, res, () => {
      const s = structuredClone(this.settings);
      s.overrides[id] = res.overrides;
      if (!Object.keys(res.overrides).length) delete s.overrides[id];
      const off = [...new Set([...(s.disabledChecks[id] ?? []), ...res.disable])];
      if (off.length) s.disabledChecks[id] = off;
      this.report.addNote(`${this.action.name}：門檻已用老師示範校正（${res.attempts} 次；放寬 ${res.items.filter((x) => x.status === 'widened').map((x) => x.label).join('、') || '無'}；關閉 ${res.items.filter((x) => x.status === 'off').map((x) => x.label).join('、') || '無'}）。`);
      void this.applySettings(s, false);
    }, () => void this.startDemo());
  }

  /** 這個動作會用到畫面絕對位置（腳離地高度、水平位置）或身高校正，才需要鏡頭移動偵測 */
  private guardsCamera(): boolean {
    return usesImagePosition(this.action);
  }

  private async openSettings(focus?: 'classes'): Promise<void> {
    if (this.blocked()) return;
    this.pauseForDialog();
    this.cameras = await this.camera.list().catch(() => this.cameras);
    // 拍攝校正要等設定套用完才開始：套用時會把畫面重設，同時進行的話校正會被取消
    let applied: Promise<boolean> = Promise.resolve(true);
    openSettings($<HTMLDialogElement>('settings-dialog'), this.settings, this.actions, this.cameras, (s, actionsChanged) => { applied = this.applySettings(s, actionsChanged); },
      () => void applied.then((ok) => { if (ok) void this.startDemo(); }), focus);
  }


  /** 打開設定、報告、選單時，正在做的先暫停：學生不會被對話框擋住還繼續計次 */
  private pauseForDialog(): void { if (this.state === 'running' && !this.action.needs?.startSignal) void this.runPrimary('pause'); }

  private openHelp(): void {
    this.pauseForDialog();
    openHelp($<HTMLDialogElement>('help-dialog'), { handed: usesHand(this.action) });
  }

  private openPicker(): void {
    if (this.blocked()) return;
    this.pauseForDialog();
    const st = { recent: this.settings.recent, favorites: this.settings.favorites, teacher: this.settings.mode === 'teacher' };
    openPicker($<HTMLDialogElement>('picker-dialog'), this.actions, this.action.id, st, (id) => void (async () => {
      if (id !== this.action.id && (await this.settleSet('換動作'))) this.selectAction(id);
      this.updatePanel();
    })(), (id, on) => {
      // 收藏：最多 12 個，最新收藏的排前面
      this.settings.favorites = on ? [id, ...this.settings.favorites.filter((x) => x !== id)].slice(0, 12) : this.settings.favorites.filter((x) => x !== id);
      st.favorites = this.settings.favorites; this.save();
    });
  }

  /** 回傳 false = 做到一半，使用者選擇回去繼續，設定沒有套用 */
  private async applySettings(s: Settings, actionsChanged: boolean): Promise<boolean> {
    const prev = this.settings;
    // 會改變「誰」「做什麼」「怎麼判斷」的設定，做到一半時先處理這一組；同一份紀錄不混用兩種規則
    const keyOf = (x: Settings) => JSON.stringify([x.actionId, x.currentClass, x.tolerance, x.overrides[x.actionId], x.disabledChecks[x.actionId], x.minConfidence, x.minVisibility, x.hand]);
    const changed = actionsChanged || keyOf(prev) !== keyOf(s);
    if (changed && !(await this.settleSet('套用新設定'))) return false;
    // 第一次建好班級名單（從上方列「新增班級…」來）：直接選第一班的 1 號
    if (!prev.classes.length && s.classes.length && !s.currentClass) { s.currentClass = s.classes[0].name; this.seat = 1; }
    this.settings = s;
    if (s.classes.length) s.classesUsedAt = Date.now();
    this.save();
    this.replayPlayer.delayMs = s.replayDelaySec * 1000;
    this.replayBuf.keepMs = this.replayKeepMs();
    if (!s.replay) { this.replayPlayer.delayOn = false; this.clearReplay(); }
    // 改成只看骨架：已經留著的畫面也丟掉
    if (s.skeletonOnly && !prev.skeletonOnly) this.dropImages();
    this.syncReplayButtons();
    if (s.currentClass !== prev.currentClass || JSON.stringify(s.classes) !== JSON.stringify(prev.classes)) this.renderWho();
    this.beeper.extraMs = s.audioExtraMs ?? 0;
    if (actionsChanged) this.actions = listActions();
    this.tracker.setSmoothing(s.smoothing);
    const actionChanged = prev.actionId !== s.actionId || actionsChanged;
    if (actionChanged) this.selectAction(s.actionId, false);
    else if (changed) {
      if (JSON.stringify(prev.overrides[s.actionId]) !== JSON.stringify(s.overrides[s.actionId])) {
        this.action = withTeacherCues(this.actions.find((a) => a.id === s.actionId) ?? this.action, s.overrides[s.actionId]);
        this.checksById = new Map(this.action.checks.map((c) => [c.id, c]));
      }
      this.engine.setOptions(this.engineOptions());
      if (s.hand !== prev.hand) this.handMemory.set(this.studentLabel(), s.hand);
      this.freshStudent();
      if (this.state !== 'off' && this.state !== 'loading' && this.state !== 'error') this.toAlign();
    }
    if (!actionChanged) {
      this.coach.opts = { voice: s.voice, formTiming: s.formTiming };
    }
    this.speaker.rate = CONFIG.coach.speechRates[s.voiceRate];
    this.syncMute();
    this.busy = true;
    try {
      if ((prev.cameraId !== s.cameraId || prev.facing !== s.facing) && this.state !== 'off' && !this.camera.isFile) await this.startCamera();
      if ((prev.model !== s.model || prev.engine !== s.engine) && (this.tracker.loaded || this.posing)) {
        this.degradeLevel = 0;
        if (this.state === 'off') { this.closePose(); this.warmUp(); } // 沒在用：關掉舊的，回到練習設定或開相機時用新的設定載入
        else { await this.loadPose(this.pickModel(), this.tracker.numPoses); this.warmup = 15; this.workMs = 0; }
      }
    } catch (e) { this.fail(e); }
    finally { this.busy = false; }
    $('btn-skeleton').setAttribute('aria-pressed', String(s.skeletonOnly));
    if (prev.theme !== s.theme) applyTheme(s.theme);
    this.bands.clear();
    this.syncHand();
    this.renderSetup();
    this.updatePanel();
    return true;
  }
}
