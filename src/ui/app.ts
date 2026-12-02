// 負責：主畫面控制器——串起 capture → pose → rules → coach → 畫面，處理上課流程
// （對位 → 開始 → 暫停 → 組間休息 → 下一位）、鍵盤操作、效能自動降級、人離開畫面的恢復。
// 不負責：任何判斷邏輯或計算（交給 rules/、kinematics/、coach/）。

import { Camera, type CameraInfo } from '../capture/camera';
import { startHelp } from '../capture/cameraError';
import { Coach, Speaker, type CoachOutput, type Tone } from '../coach/coach';
import { Starter, WebAudioBeeper } from '../coach/starter';
import { FrameClock } from '../capture/frameClock';
import { CONFIG } from '../config';
import { autoModel, PoseTracker, type ModelVariant, type PoseOutput } from '../pose/landmarker';
import { Calibrator, placementHint, type Calibration, type CalibStatus } from '../pose/calibration';
import { PeopleTracker } from '../pose/people';
import { BallDetector } from '../objects/detector';
import { BallTrack } from '../objects/ballTrack';
import { boxOf, CameraMotion, type Box } from '../capture/cameraMotion';
import { clipWindow, focusClip, judgedFrame, ReplayBuffer, ReplayPlayer, ReplayRecorder, type ReplayFrame } from '../capture/replay';
import { LANDMARK_LABEL, type LandmarkName } from '../pose/landmarks';
import { effectiveRange, inRange, type EngineEvent, type FrameResult, type Range, type RepOutcome } from '../rules/engine';
import { createEngine } from '../rules/createEngine';
import { TrialEngine, type AnyEngine } from '../rules/trial';
import { MetricComputer, missingPoints, type PoseFrame } from '../rules/metrics';
import type { SetScore } from '../rules/score';
import { log } from '../log';
import { listActions } from '../rules/registry';
import { checkMetric, SEVERITY_LABEL, SEVERITY_RANK, VIEW_LABEL, type ActionDef, type CheckDef, type Severity } from '../rules/schema';
import { CATEGORY_COLOR, ICON, SPORT_ICON, VIEW_ICON } from './icons';
import { Overlay } from './overlay';
import { categoryOf, openPicker } from './picker';
import { SessionReport, type StudentRecord } from './report';
import { nextSeat, seatLabel } from './roster';
import { buildArc, resolveAngleMetric, type AngleArc } from './angleArc';
import type { PosePoint } from '../pose/landmarker';
import { openReport } from './reportDialog';
import { openDemoResult } from './demoDialog';
import { tuneFromDemo } from '../rules/demoTune';
import { openHelp } from './help';
import { loadSettings, saveSettings, type Settings } from './settings';
import { applyTheme } from './theme/theme';
import { openSettings } from './settingsDialog';

type State = 'loading' | 'align' | 'running' | 'paused' | 'rest' | 'done' | 'error';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function pointLabel(name: string): string {
  const base = name.replace(/^(mid|best|dom|off)_/, 'left_');
  return LANDMARK_LABEL[base as LandmarkName] ?? name;
}

/** 動作定義有用到慣用手（dom_ / off_）才需要顯示左右手切換 */
function usesHand(a: ActionDef): boolean {
  return /"(dom|off)_/.test(JSON.stringify(a));
}

/** 扣分明細：形狀 + 文字（不只靠顏色）。分數四捨五入到整數，扣不到 1 分的顯示「−1」以免看起來沒扣 */
function deductionList(items: { label: string; severity: Severity; deduction: number; note?: string }[]): string {
  if (!items.length) return '<p class="score-clean">' + ICON.check + '全部通過</p>';
  return `<ul class="score-items">${items.sort((x, y) => y.deduction - x.deduction).map((x) =>
    `<li class="${x.severity}"><span class="mk">${x.severity === 'safety' ? ICON.cross : ICON.bang}</span><span class="lbl">${x.label}</span>${x.note ? `<span class="note">${x.note}</span>` : ''}<b>−${Math.max(1, Math.round(x.deduction))}</b></li>`).join('')}</ul>`;
}

function fmt(v: number, unit: string): string {
  if (unit === '°') return `${Math.round(v)}`;
  if (unit === '×') return v.toFixed(1);
  return v.toFixed(2);
}

export class App {
  /** 老師示範校正進行中：收集到的示範結果（null = 不在示範） */
  private demo: RepOutcome[] | null = null;
  private settings: Settings = loadSettings();
  private actions: ActionDef[] = listActions();
  private action!: ActionDef;
  private checksById = new Map<string, CheckDef>();
  private engine!: AnyEngine;
  private metricComp!: MetricComputer;
  private speaker = new Speaker();
  private beeper = Object.assign(new WebAudioBeeper(), { extraMs: this.settings.audioExtraMs ?? 0 });
  /** 起跑口令：口令一定要唸出來（跟語音開關無關），學生才知道何時出發 */
  private starter = new Starter({ say: (t, u) => this.speaker.say(t, u) }, this.beeper);
  private frameClock = new FrameClock();
  /** 多人動作（接力）：跨幀身分與角色 */
  private people = new PeopleTracker();
  /** 球體偵測：只在需要球的動作載入 */
  private ballDet: BallDetector | null = null;
  private ballTrack = new BallTrack();
  /** 鏡頭移動偵測：只有用到「畫面絕對位置」或身高校正的動作才跑（約 1 毫秒／幀） */
  private camMotion = new CameraMotion();
  private camMovingSince: number | null = null;
  private coach!: Coach;
  private camera = new Camera($<HTMLVideoElement>('video'));
  private cameras: CameraInfo[] = [];
  private tracker = new PoseTracker(this.settings.smoothing);
  private overlay = new Overlay($<HTMLCanvasElement>('canvas'), $<HTMLVideoElement>('video'));
  private report = new SessionReport();
  private record: StudentRecord | null = null;
  private studentNo = 1;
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
  /** 最近一幀的數值（畫角度扇形、存進重播） */
  private lastValues: Record<string, number | undefined> = {};
  /** 這份報告已經寫過角度扇形的附註 */
  private arcNotedFor: SessionReport | null = null;
  /** 目前顯示中的重播畫面（已解碼）與它屬於哪一幀 */
  private replayShown: { frame: ReplayFrame; bm: ImageBitmap } | null = null;
  private replayDecoding: ReplayFrame | null = null;
  /** 有選班級時的座號 */
  private seat = 1;

  private state: State = 'loading';
  private setNo = 1;
  private pose: PoseOutput | null = null;
  private lastSeen = 0;
  private lost = true;
  private alignOkSince: number | null = null;
  /** 對位完成：位置正確且身高校正做完（畫面上的框變綠） */
  private alignReady = false;
  private calibrator = new Calibrator();
  /** 這位學生的身高像素比；換下一位或重新對位時重算 */
  private calibration: Calibration | null = null;
  private calibStatus: CalibStatus | null = null;
  private placement: 'closer' | 'center' | null = null;
  private lastResult: FrameResult | null = null;
  private lastCoach: CoachOutput = { text: '', tone: 'info', highlight: [] };
  /** 計數必要的點從什麼時候開始看不到（給指引要先等一下，避免一閃而過的遮擋也講話） */
  private missingSince: number | null = null;
  /** 組間休息畫面的扣分明細是否展開 */
  private scoreOpen = false;
  private restMessage = '';

  // 效能
  private frameTimes: number[] = [];
  private lowFpsSince: number | null = null;
  private lastDegradeAt = 0;
  private degradeLevel = 0;
  private skipToggle = false;
  private width: number = CONFIG.perf.defaultWidth;
  private height: number = CONFIG.perf.defaultHeight;
  private busy = false;
  /** 正在打開畫面來源；主迴圈只啟動一次 */
  private opening = false;
  private looping = false;

  async init(): Promise<void> {
    applyTheme(this.settings.theme);
    document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
      const name = el.dataset.icon as keyof typeof ICON;
      if (ICON[name]) el.innerHTML = ICON[name];
    });
    this.selectAction(this.settings.actionId, false);
    this.bindUI();
    this.updatePanel();
    const input = $<HTMLInputElement>('video-file');
    $('btn-retry').addEventListener('click', () => void this.openSource());
    $('btn-use-file').addEventListener('click', () => input.click());
    $('btn-source').addEventListener('click', () => { $('btn-source').blur(); input.click(); });
    $('btn-camera').addEventListener('click', () => { $('btn-camera').blur(); void this.openSource(); });
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      input.value = ''; // 選同一支也會再觸發
      if (f) void this.openSource(f);
    });
    await this.openSource();
  }

  /** 打開畫面來源（鏡頭，或使用者選的影片檔）、載入模型；打不開時告訴使用者怎麼做 */
  private async openSource(file?: File): Promise<void> {
    if (this.opening) return;
    this.opening = true;
    this.busy = true;
    $('align-actions').classList.add('hidden');
    $('interstitial').classList.add('hidden');
    this.state = 'loading';
    this.clearReplay();
    this.pose = null;
    this.lastSeen = 0;
    try {
      if (file) {
        this.setAlign('打開影片中…', '', '');
        await this.camera.startFile(file);
      } else {
        this.setAlign('開啟鏡頭中…', '', '瀏覽器詢問時，請按「允許」');
        await this.camera.start(this.width, this.height, this.settings.cameraId || undefined);
        this.cameras = await this.camera.list();
      }
      this.frameClock.attach(this.camera.video);
      this.setAlign('載入姿態模型中…', '模型存在這台電腦上，不需要網路', '');
      if (!this.looping) await this.tracker.load(this.pickModel(), this.action.numPoses ?? 1);
      this.tracker.resetSmoothing();
      this.metricComp.reset();
      this.toAlign();
    } catch (e) {
      this.state = 'error';
      const help = startHelp(e);
      this.setAlign(help.title, '', help.hint);
      $('align-actions').classList.remove('hidden');
      console.error(e);
      return;
    } finally {
      this.opening = false;
      this.busy = false;
      $('btn-camera').classList.toggle('hidden', !this.camera.isFile);
      if (this.camera.isFile) this.replayPlayer.delayOn = false; // 延遲畫面是給現場的學生看自己，影片用不到
      this.syncReplayButtons();
    }
    if (!this.looping) { this.looping = true; requestAnimationFrame((t) => this.loop(t)); }
  }

  private pickModel(): ModelVariant {
    if (this.degradeLevel >= 1) return 'lite';
    return this.settings.model === 'auto' ? autoModel() : this.settings.model;
  }

  // ───────────── 動作與流程 ─────────────

  private selectAction(id: string, resetCounts = true): void {
    this.demo = null; // 換動作就取消進行中的示範
    this.action = this.actions.find((a) => a.id === id) ?? this.actions[0];
    this.settings.actionId = this.action.id;
    if (resetCounts) { this.settings.sets = this.action.defaults.sets; this.settings.reps = this.action.defaults.reps; }
    this.checksById = new Map(this.action.checks.map((c) => [c.id, c]));
    this.engine = createEngine(this.action, this.engineOptions());
    this.metricComp = new MetricComputer(this.action.metrics);
    this.people = new PeopleTracker(this.action.roles?.names ?? [], this.action.roles?.assign ?? 'nearFirst');
    void this.ensurePoses();
    void this.ensureBall();
    this.coach = new Coach({ voice: this.settings.voice, formTiming: this.settings.formTiming }, this.speaker, this.action.unit, this.action.announce);
    this.record = null;
    this.setNo = 1;
    if (this.state !== 'loading' && this.state !== 'error') this.toAlign();
    const cat = categoryOf(this.action);
    const chip = $('btn-action');
    chip.style.setProperty('--cat', CATEGORY_COLOR[cat]);
    $('action-icon').innerHTML = SPORT_ICON[cat];
    $('action-name').textContent = this.action.name;
    $('align-view').innerHTML = VIEW_ICON[this.action.view];
    const handed = usesHand(this.action);
    $('hand').classList.toggle('hidden', !handed);
    this.syncHand();
    this.bands.clear();
    saveSettings(this.settings);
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

  /** 需要球的動作才載入球體偵測（很吃效能） */
  private async ensureBall(): Promise<void> {
    const need = !!this.action.needs?.objects?.includes('ball');
    this.ballTrack.reset();
    this.camMotion.reset(); this.camMovingSince = null;
    if (!need) { this.ballDet?.close(); this.ballDet = null; return; }
    if (this.ballDet) return;
    const d = new BallDetector();
    try { await d.load(); this.ballDet = d; log.info('球體偵測已載入', { 每幾幀一次: CONFIG.objects.everyNFrames, 運算: d.delegate }); }
    catch (e) { console.error('球體偵測載入失敗，球相關的檢查會安靜跳過', e); }
  }

  /** 動作需要偵測的人數和目前模型不同時，重新載入（接力 = 2 人） */
  private async ensurePoses(): Promise<void> {
    const n = this.action.numPoses ?? 1;
    if (this.tracker.numPoses === n || this.state === 'loading') return;
    this.busy = true;
    try { await this.tracker.load(this.tracker.variant, n); log.info(`同時偵測 ${n} 人`); }
    catch (e) { console.error(e); }
    finally { this.busy = false; }
  }

  private syncHand(): void {
    $('hand').querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.hand === this.settings.hand)));
  }

  private setHand(h: 'right' | 'left'): void {
    if (this.settings.hand === h) return;
    this.settings.hand = h;
    saveSettings(this.settings);
    this.syncHand();
    this.engine.interrupt();
    this.engine.setOptions(this.engineOptions());
    this.metricComp.reset();
    this.tracker.resetSmoothing();
  }

  /** 儀表上的「目標範圍」：同一個 metric 的所有檢查門檻取交集（已套用寬鬆度與老師微調） */
  private bands = new Map<string, Range | null>();
  private bandFor(metric: string): Range | null {
    if (this.bands.has(metric)) return this.bands.get(metric)!;
    const ov = this.settings.overrides[this.action.id] ?? {};
    const a = this.action;
    const rs = a.checks.filter((c) => checkMetric(a, c) === metric).map((c) => effectiveRange(c, this.settings.tolerance, ov[c.id], a.tolerance));
    let band: Range | null = null;
    if (rs.length) {
      const lo = Math.max(...rs.map((r) => r[0] ?? -Infinity));
      const hi = Math.min(...rs.map((r) => r[1] ?? Infinity));
      band = lo <= hi ? [Number.isFinite(lo) ? lo : null, Number.isFinite(hi) ? hi : null] : rs[0];
    }
    this.bands.set(metric, band);
    return band;
  }

  private toAlign(): void {
    this.state = 'align';
    this.alignOkSince = null;
    this.alignReady = false;
    this.calibrator.reset();
    this.calibration = null;
    this.calibStatus = null;
    this.engine.reset();
    this.coach.reset();
    this.camera.restartFile(true);
  }

  private start(): void {
    if (this.fileEnded()) { this.resetSet(); return; }
    if (this.state === 'align') {
      if (!this.canStart(performance.now())) { this.flashAlign(); return; }
      this.report.classHeightCm = this.settings.classHeightCm;
      if (!this.record && !this.demo) this.record = this.report.begin(this.studentLabel(), this.action, this.who());
      this.engine.reset();
      if (this.camera.isFile) { this.camera.restartFile(false); this.report.noteVideoFile(); }
      this.state = 'running';
      if (this.action.needs?.startSignal) this.beginStart();
      else this.speaker.say('開始', true);
    } else if (this.state === 'running' && this.action.needs?.startSignal) {
      // 起跑：口令進行中按空白 = 取消；否則 = 下一次起跑
      if (['marks', 'set', 'armed'].includes(this.starter.phase)) this.starter.cancel();
      else this.beginStart();
    } else if (this.state === 'running') {
      this.state = 'paused';
    } else if (this.state === 'paused') {
      this.state = 'running';
    } else if (this.state === 'rest') {
      this.setNo++;
      this.engine.reset();
        this.state = 'running';
      this.speaker.say(`第 ${this.setNo} 組開始`, true);
    }
  }

  /**
   * 可以開始了嗎：校正完成；或這個動作用不到身高校正、而且位置已經對好 alignHoldMs
   * （讓老師趕時間時不必等滿三秒）。
   */
  private canStart(now: number): boolean {
    if (this.alignReady) return true;
    if (this.action.needs?.calibration) return false;
    if (this.camera.isFile) return true; // 影片裡的人不會聽指示站好：用不到身高校正的動作直接開始
    return this.alignOkSince !== null && now - this.alignOkSince >= CONFIG.pose.alignHoldMs;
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

  private resetSet(): void {
    this.engine.reset();
    this.coach.reset();
    if (this.state === 'running' || this.state === 'paused') this.camera.restartFile(false);
    if (this.state === 'running' || this.state === 'paused') this.state = 'running';
  }

  private nextStudent(): void {
    const k = this.roster();
    if (k) {
      this.seat = nextSeat(k.size, this.seat, this.report.doneSeats(k.name));
    } else {
      const cur = $<HTMLInputElement>('student').value.trim();
      const m = /^(\d+)/.exec(cur);
      this.studentNo = m ? parseInt(m[1], 10) + 1 : this.studentNo + 1;
      $<HTMLInputElement>('student').value = `${this.studentNo}號`;
    }
    this.renderWho();
    this.clearReplay();
    this.record = null;
    this.setNo = 1;
    this.demo = null;
    this.coach.newStudent();
    if (this.engine instanceof TrialEngine) this.engine.newStudent();
    this.toAlign();
  }

  /** 目前選的班級（名單裡找得到才算）；null = 不分班 */
  private roster() {
    return this.settings.classes.find((c) => c.name === this.settings.currentClass) ?? null;
  }

  private who(): { klass: string; seat: number } | undefined {
    const k = this.roster();
    return k ? { klass: k.name, seat: this.seat } : undefined;
  }

  /**
   * 上方列的班級、座號：有選班級時顯示座號下拉（這堂課測過的打勾），
   * 不分班時顯示原本的座號／暱稱輸入框。
   */
  private renderWho(): void {
    const kSel = $<HTMLSelectElement>('klass'), seatSel = $<HTMLSelectElement>('seat'), input = $<HTMLInputElement>('student');
    const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const k = this.roster();
    kSel.innerHTML = this.settings.classes.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')
      + '<option value="">不分班</option><option value="__add">＋ 新增班級…</option>';
    kSel.value = k ? k.name : '';
    seatSel.classList.toggle('hidden', !k);
    input.classList.toggle('hidden', !!k);
    if (k) {
      this.seat = Math.min(Math.max(1, this.seat), k.size);
      const done = this.report.doneSeats(k.name);
      seatSel.innerHTML = Array.from({ length: k.size }, (_, i) => i + 1)
        .map((n) => `<option value="${n}">${n}號${done.has(n) ? ' ✓' : ''}</option>`).join('');
      seatSel.value = String(this.seat);
    }
  }

  private studentLabel(): string {
    const k = this.roster();
    if (k) return seatLabel(k.name, this.seat);
    const el = $<HTMLInputElement>('student');
    if (!el.value.trim()) el.value = `${this.studentNo}號`;
    return el.value.trim();
  }

  // ───────────── 主迴圈 ─────────────

  private loop(now: number): void {
    requestAnimationFrame((t) => this.loop(t));
    if (this.busy || this.state === 'error' || this.state === 'loading') return;
    if (this.tracker.contextLost) { void this.recoverModel(now); return; }
    this.syncFile();
    const video = this.camera.video;
    let fresh = false;

    // 降級第 3 級：每兩幀推論一次
    this.skipToggle = !this.skipToggle;
    // 降級第 3 級時隔幀推論；trial 動作觸發後的那一段（起跳、擊球）不跳幀，避免漏掉關鍵幀
    const skip = this.degradeLevel >= 3 && this.skipToggle && !this.engine.dense;
    if (!skip) {
      const t0 = performance.now();
      const res = this.tracker.detect(video, now);
      if (res !== 'same') {
        fresh = true;
        this.trackFps(now, performance.now() - t0);
        if (res) { this.pose = res; this.lastSeen = now; }
        else if (now - this.lastSeen > CONFIG.pose.lostAfterMs) this.pose = null;
      }
    }

    const wasLost = this.lost;
    this.lost = now - this.lastSeen > CONFIG.pose.lostAfterMs;
    if (this.lost && !wasLost) { this.engine.interrupt(); this.metricComp.reset(); this.tracker.resetSmoothing(); }

    if (fresh && this.ballDet) {
      const b = this.ballDet.detect(video, this.frameClock.timeOf(video) ?? now);
      if (b !== 'skip') this.ballTrack.push(b);
    }
    if (fresh) this.process(now);

    const liveT = this.frameClock.timeOf(video) ?? now;
    if (fresh && this.settings.replay) this.captureReplay(video, liveT);
    if (this.drawReplay(liveT, now)) return;

    const others = (this.action.numPoses ?? 1) > 1 && this.pose ? (this.pose.people ?? []).slice(1).map((pp) => pp.image) : [];
    const arcs = this.pose && !this.lost && this.state !== 'align' ? this.detailArcs(this.pose.image, this.lastValues) : [];
    if (arcs.length) this.noteArcs();
    this.overlay.draw(this.pose?.image ?? null, {
      arcs,
      others,
      ball: this.ballDet ? this.ballTrack.at(this.frameClock.timeOf(video) ?? now) : null,
      mirror: this.settings.mirror && !this.camera.isFile,
      skeletonOnly: this.settings.skeletonOnly,
      minVisibility: this.settings.minVisibility,
      highlight: this.lastCoach.highlight,
      highlightTone: this.lastCoach.tone,
      hand: this.settings.hand,
      showGuide: this.state === 'align',
      guide: this.action.guide ?? 'tall',
      guideReady: this.alignReady,
    });
  }

  // ───────────── 延遲重播 ─────────────

  /** 保留多久：延遲秒數與重看片段（最長 8 秒）取大的，再多 1 秒餘裕 */
  private replayKeepMs(): number { return Math.max(this.settings.replayDelaySec * 1000, 8000) + 1000; }

  /** 這一幀放進重播緩衝區；「只看骨架」時不留畫面，只留骨架座標 */
  private captureReplay(video: HTMLVideoElement, t: number): void {
    // 重播用未平滑的座標：慢動作時平滑造成的延遲看得出來，骨架會落後身體
    const f: ReplayFrame = { t, img: null, pose: this.lost ? null : this.pose?.raw?.image ?? this.pose?.image ?? null, highlight: this.lastCoach.highlight, tone: this.lastCoach.tone, values: this.lastValues };
    this.replayBuf.push(f);
    if (!this.settings.skeletonOnly && this.replayBuf.frames[this.replayBuf.frames.length - 1] === f) this.replayRec.capture(video, f);
  }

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
      mirror: this.settings.mirror && !this.camera.isFile,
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
   * 老師細節打開時：儀表上每個角度類的量都在骨架上畫扇形（目標範圍 = 儀表上的綠色區間）。
   * 老師細節關著時不畫，免得學生運動時畫面太雜。
   */
  private detailArcs(pose: PosePoint[], values: Record<string, number | undefined>): AngleArc[] {
    if ($('detail').classList.contains('hidden')) return [];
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
    const win = clipWindow(e.t, e.durationMs);
    const sure = e.score.score !== null;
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
    // 結束後那 0.3 秒還沒拍到：等一下再補（片段自己留著那些幀，之後被緩衝區丟掉也不影響）
    setTimeout(() => { if (this.lastClip === clip) clip.frames = this.replayBuf.slice(...win); }, 400);
    this.syncReplayButtons();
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
    $('btn-delay').classList.toggle('hidden', !on || this.camera.isFile);
    $('btn-replay').classList.toggle('hidden', !on);
    $('btn-delay').setAttribute('aria-pressed', String(on && this.replayPlayer.delayOn));
    $<HTMLButtonElement>('btn-replay').disabled = !this.lastClip;
  }

  /** 換下一位、切到別的分頁、關掉重播：畫面全部丟掉 */
  private clearReplay(): void {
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
    const scale = this.calibration && video.videoHeight
      ? { pxPerHeight: this.calibration.pxPerHeight * (video.videoHeight / this.calibration.videoH), videoW: video.videoWidth, videoH: video.videoHeight }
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
    frame.ball = this.ballDet ? this.ballTrack.at(frameT) : null;
    if (this.guardsCamera()) {
      const boxes: Box[] = [];
      for (const pp of this.pose?.people?.length ? this.pose.people : this.pose ? [this.pose] : []) { const b = boxOf(pp.image); if (b) boxes.push(b); }
      if (frame.ball) boxes.push({ x0: frame.ball.x - frame.ball.r, x1: frame.ball.x + frame.ball.r, y0: frame.ball.y - frame.ball.r, y1: frame.ball.y + frame.ball.r });
      frame.cameraMoving = this.camMotion.update(video, frameT, boxes);
      if (frame.cameraMoving && this.camMovingSince === null) log.info('鏡頭在動：畫面位置類的數值暫停計算', this.camMotion.last);
      this.camMovingSince = frame.cameraMoving ? (this.camMovingSince ?? now) : null;
    }
    const sample = this.metricComp.compute(frame, vis, frameT);
    this.lastValues = sample.values;
    this.missingSince = missing.length ? (this.missingSince ?? now) : null;

    if (this.state === 'align') {
      this.updateAlign(now, missing);
      this.renderAlign(missing);
      this.lastResult = null;
      this.lastCoach = { text: '', tone: 'info', highlight: [] };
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
      if (this.demo && !startText) this.lastCoach = { text: `老師示範：第 ${Math.min(this.demo.length + 1, CONFIG.demo.attempts)} / ${CONFIG.demo.attempts} 次`, tone: 'info', highlight: [] };
      // 計數必要的點持續看不到才給指引；只影響單項檢查的點看不到時，那些檢查已在引擎裡安靜跳過
      if (this.camMovingSince !== null && now - this.camMovingSince >= CONFIG.pose.missingGuideMs) {
        this.lastCoach = { text: '鏡頭請固定不動，放在腳架或桌上', tone: 'info', highlight: [] };
      } else if (missing.length && now - (this.missingSince ?? now) >= CONFIG.pose.missingGuideMs) {
        this.lastCoach = { text: `請往後退一步，讓鏡頭看到你的${pointLabel(missing[0])}`, tone: 'info', highlight: [] };
      }
      for (const e of r.events) {
        if (e.type !== 'rep' && e.type !== 'partial') continue;
        if (this.demo) { if (e.type === 'rep') this.demo.push(e); log.rep({ 老師示範: this.demo.length, 未通過: e.failed, 量到: e.measured }); continue; }
        if (e.type === 'rep') this.keepClip(e);
        if (this.record) {
          this.record.reps.push({
            t: Date.now(), set: this.setNo, n: e.type === 'rep' ? e.count : 0, partial: e.partial,
            failed: e.failed, skipped: e.skipped, score: e.partial ? null : e.score.score,
            ...(e.class ? { cls: e.class, classConf: e.classConf } : {}),
            measures: Object.fromEntries((this.action.reportFields ?? []).map((f) => [f.feature, e.features[f.feature]]).filter(([, v]) => typeof v === 'number')),
          });
        }
        log.rep({
          動作: this.action.id, 組: this.setNo, 第幾次: e.type === 'rep' ? e.count : '未完成',
          分數: e.score.score, 評到的權重比例: +e.score.coverage.toFixed(2), 未通過: e.failed, 跳過: e.skipped,
          ...(e.class ? { 分類: this.action.classify?.labels?.[e.class] ?? e.class, 分類信心度: e.classConf } : {}),
          秒數: +(e.durationMs / 1000).toFixed(2), 彙總量: e.features,
          ...this.trialTrace(),
        });
      }
      if (this.demo && this.demo.length >= CONFIG.demo.attempts) this.finishDemo();
      else if (!this.demo && r.repCount >= this.settings.reps) {
        this.scoreOpen = false;
        this.restMessage = this.coach.endSet(this.setNo, r.set.score);
        this.state = this.setNo >= this.settings.sets ? 'done' : 'rest';
        if (this.state === 'done') this.speaker.say('全部完成，辛苦了！');
      }
    } else if (this.state === 'running' || this.state === 'paused') {
      this.lastResult = this.engine.update(now, {}, this.action.landmarksRequired);
    } else if (this.state !== 'rest' && this.state !== 'done') {
      this.lastResult = null; // 休息與完成時保留最後結果，讓次數停在這組的成績
    }
    this.updatePanel();
  }

  // ───────────── 效能監控與自動降級 ─────────────

  /**
   * 降級依據是「推論耗時」而不是畫面 FPS：體育館光線暗時鏡頭本身會降到 15 FPS，
   * 那不是電腦算不動，降級也沒用。推論平均超過 1000 / degradeBelowFps 毫秒才降級。
   */
  private inferMs = 0;
  /** 模型剛載入的前幾幀含 GPU 暖機，耗時不具代表性，不列入平均 */
  private warmup = 15;
  private trackFps(now: number, inferMs: number): void {
    this.frameTimes.push(now);
    while (this.frameTimes.length && now - this.frameTimes[0] > 1000) this.frameTimes.shift();
    const fps = this.frameTimes.length;
    if (this.warmup > 0) this.warmup--;
    else this.inferMs = this.inferMs ? this.inferMs * 0.9 + inferMs * 0.1 : inferMs;
    const P = CONFIG.perf;
    const tooSlow = this.inferMs > 1000 / P.degradeBelowFps;
    if (tooSlow && document.visibilityState === 'visible') {
      this.lowFpsSince ??= now;
      if (now - this.lowFpsSince > P.degradeAfterMs && now - this.lastDegradeAt > P.degradeCooldownMs && this.degradeLevel < 3) {
        void this.degrade(now);
      }
    } else this.lowFpsSince = null;
    const modes = [this.tracker.variant, this.tracker.delegate, this.camera.resolution];
    if (this.ballDet) modes.push(`球每 ${CONFIG.objects.everyNFrames} 幀`);
    if (this.camera.captureFps) modes.unshift(`擷取 ${this.camera.captureFps}`);
    if (this.degradeLevel >= 3) modes.push('隔幀');
    const el = $('fps');
    el.textContent = `${String(fps).padStart(2, ' ')} FPS · ${modes.join(' · ')}`;
    el.title = `平均推論 ${Math.round(this.inferMs)} ms`;
    el.classList.toggle('warn', fps < P.degradeBelowFps || this.degradeLevel > 0);
  }

  private lastRecoverAt = -Infinity;
  /** 顯示卡資源被瀏覽器收走：重新載入模型；失敗就每 2 秒再試一次 */
  private async recoverModel(now: number): Promise<void> {
    if (now - this.lastRecoverAt < 2000) return;
    this.lastRecoverAt = now;
    this.busy = true;
    if (this.camera.isFile) this.camera.video.pause(); // 影片等模型回來再繼續，不漏掉中間的動作
    try {
      await this.tracker.load(this.tracker.variant);
      if (this.ballDet) { try { this.ballDet.close(); } catch { /* 已經失效 */ } this.ballDet = null; await this.ensureBall(); }
      this.metricComp.reset();
      log.info('顯示卡資源被收走，已重新載入模型', { 花費毫秒: Math.round(performance.now() - now) });
    } catch (e) { console.error('重新載入模型失敗，稍後再試', e); }
    finally { this.busy = false; this.frameTimes = []; this.warmup = 15; this.inferMs = 0; this.lastSeen = performance.now(); }
  }

  private async degrade(now: number): Promise<void> {
    this.lastDegradeAt = now;
    this.lowFpsSince = null;
    this.degradeLevel++;
    this.busy = true;
    try {
      if (this.degradeLevel === 1 && this.tracker.variant !== 'lite') await this.tracker.load('lite');
      else if (this.degradeLevel <= 2) {
        this.degradeLevel = 2;
        this.width = CONFIG.perf.lowResWidth; this.height = CONFIG.perf.lowResHeight;
        if (!this.camera.isFile) await this.camera.start(this.width, this.height, this.settings.cameraId || undefined);
        this.frameClock.attach(this.camera.video);
      }
      console.info('效能降級至第', this.degradeLevel, '級');
    } finally {
      this.busy = false; this.frameTimes = []; this.lastDegradeAt = performance.now();
      this.warmup = 15; this.inferMs = 0;
    }
  }

  // ───────────── 畫面 ─────────────

  private setAlign(title: string, _hint: string, status: string, cls = '', progress = 0): void {
    $('align').classList.remove('hidden');
    $('align-title').textContent = title;
    const st = $('align-status');
    st.textContent = status;
    st.className = `align-status ${cls}`;
    $('align-progress').style.width = `${Math.round(progress * 100)}%`;
  }

  /** 還沒對好位就按開始：只用文字顏色提示，不閃爍 */
  private flashAlign(): void {
    $('align-status').animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
  }

  /** 對位：位置指引 → 身高校正（站直不動三秒）→ 完成 */
  private updateAlign(now: number, missing: string[]): void {
    const p = this.pose && !this.lost ? this.pose : null;
    this.placement = null;
    if (!p || missing.length) {
      this.alignOkSince = null;
      if (!this.calibration) this.calibrator.reset();
      this.calibStatus = null;
    } else {
      this.alignOkSince ??= now;
      // 趴姿（棒式、伏地挺身）身體是橫的，「離太遠」用垂直高度判斷會誤判，所以只檢查有沒有在中間
      const hint = placementHint(p.image, p.visibility);
      this.placement = hint === 'closer' && this.action.guide === 'wide' ? null : hint;
      // 鏡頭在動時量到的身高像素比不可信：等鏡頭固定再量
      if ((this.placement || this.camMovingSince !== null) && !this.calibration) { this.calibrator.reset(); this.calibStatus = null; }
      else if (!this.calibration) {
        this.calibStatus = this.calibrator.push(now, p, this.camera.video.videoWidth, this.camera.video.videoHeight);
        if (this.calibStatus.phase === 'done') {
          this.calibration = this.calibStatus.result;
          const c = this.calibration;
          log.info('身高校正完成', {
            一個身高的像素: Math.round(c.pxPerHeight), 軀幹像素: Math.round(c.torsoPx),
            變異係數: +c.cv.toFixed(3), 樣本數: c.samples, 解析度: `${c.videoW}×${c.videoH}`,
            方法: `站直不動 ${CONFIG.calibration.holdMs / 1000} 秒，鼻子到腳跟像素中位數 ÷ ${CONFIG.calibration.noseToHeelRatio}`,
          });
        }
      }
    }
    this.alignReady = !!this.calibration && !!p && missing.length === 0 && !this.placement;
  }

  private renderAlign(missing: string[]): void {
    const a = this.action;
    const title = `${VIEW_LABEL[a.view]}站，全身入鏡`;
    if (this.camera.isFile && !a.needs?.calibration) return this.setAlign('影片準備好了', '', '按空白鍵，從開頭開始數', 'ready', 1);
    if (this.lost) return this.setAlign(title, a.viewHint, '請走進框裡', '');
    if (missing.length) {
      const parts = [...new Set(missing.map(pointLabel))].join('、');
      return this.setAlign(title, a.viewHint, `請往後退一步，讓鏡頭看到你的${parts}`, '');
    }
    if (this.camMovingSince !== null) return this.setAlign(title, a.viewHint, '鏡頭請固定不動，放在腳架或桌上', '');
    if (this.placement === 'closer') return this.setAlign(title, a.viewHint, '往前一步', '');
    if (this.placement === 'center') return this.setAlign(title, a.viewHint, '往畫面中間站一點', '');
    if (!this.alignReady) {
      const st = this.calibStatus;
      const prog = st?.phase === 'measuring' ? st.progress : 0;
      return this.setAlign(title, a.viewHint, '站直，看鏡頭', 'ready', Math.min(1, prog));
    }
    this.setAlign(title, a.viewHint, '準備好了，按空白鍵開始', 'ready', 1);
  }

  private showInterstitial(eyebrow: string, title: string, msg: string, keyHtml: string, set?: SetScore): void {
    $('interstitial').classList.remove('hidden');
    $('int-eyebrow').textContent = eyebrow;
    $('int-title').textContent = title;
    $('int-msg').textContent = msg;
    $('int-key').innerHTML = keyHtml;
    // 這組的平均分數；評到的項目太少（score = null）時整塊不出現，也不解釋
    const box = $('int-score');
    const has = !!set && set.score !== null;
    box.classList.toggle('hidden', !has);
    if (!has) return;
    $('int-score-val').textContent = String(set!.score);
    $('int-score-btn').setAttribute('aria-expanded', String(this.scoreOpen));
    const list = $('int-score-items');
    list.classList.toggle('hidden', !this.scoreOpen);
    list.innerHTML = deductionList(set!.items.filter((x) => x.deduction > 0).map((x) => ({ label: x.label, severity: x.severity, deduction: x.deduction, note: `${x.failed}/${x.evaluated} 次` })));
  }

  private updatePanel(): void {
    const a = this.action;
    const r = this.lastResult;
    const st = this.state;
    if (st !== 'align' && st !== 'loading' && st !== 'error') $('align').classList.add('hidden');
    $('lost').classList.toggle('hidden', !(this.lost && !this.replayPlayer.playingClip && (st === 'running' || st === 'paused')));

    // 一個大數字
    const reps = r?.repCount ?? 0;
    if (a.mode === 'trial') {
      // trial：大數字是這一次的分數；次數放在下方小字
      // 還沒有分數（還沒做、或這次評到的項目太少）時顯示次數
      const sc = r?.lastRep?.score.score;
      const has = sc !== null && sc !== undefined;
      $('reps').textContent = has ? String(sc) : String(reps);
      $('reps-target').textContent = has ? '分' : `/${this.settings.reps} ${a.unit}`;
    } else {
      $('reps').textContent = String(reps);
      $('reps-target').textContent = `/${this.settings.reps}${a.unit === '秒' ? ' 秒' : ''}`;
    }
    $('reps-bar').style.width = `${Math.min(100, (reps / Math.max(1, this.settings.reps)) * 100)}%`;

    // 組數圓點
    $('sets-label').textContent = a.mode === 'trial' ? `第 ${this.setNo} 組 · ${reps}/${this.settings.reps} 次` : `第 ${this.setNo} 組`;
    $('set-dots').innerHTML = Array.from({ length: this.settings.sets }, (_, i) => {
      const n = i + 1;
      const done = n < this.setNo || (n === this.setNo && (st === 'rest' || st === 'done'));
      return `<i class="${done ? 'done' : n === this.setNo ? 'now' : ''}"></i>`;
    }).join('');

    // 階段
    const live = st === 'running' && !!r;
    const stepper = $('phases');
    stepper.classList.toggle('idle', !live);
    stepper.innerHTML = a.phases.map((p) => `<span class="${live && r!.phase === p.id ? 'on' : ''}">${p.label}</span>`).join('');

    // 提示（轉播字幕）
    // 重看上一次時：字幕換成那一次要改的那一句（沒把握時不講）
    const replaying = this.replayPlayer.playingClip;
    const cue = replaying ? { text: this.lastClip?.cue?.text ?? '', tone: this.lastClip?.cue?.tone ?? 'info' } : this.lastCoach;
    const cueEl = $('cue');
    const showCue = replaying ? !!cue.text : st === 'running' && !this.lost && !!cue.text;
    cueEl.classList.toggle('hidden', !showCue);
    if (showCue) {
      cueEl.className = `cue ${cue.tone}`;
      const icon = ICON[cue.tone as keyof typeof ICON] ?? ICON.info;
      if (cueEl.dataset.text !== cue.text) {
        cueEl.dataset.text = cue.text;
        cueEl.querySelector('.cue-icon')!.innerHTML = icon;
        cueEl.querySelector('.cue-text')!.textContent = cue.text;
        cueEl.style.animation = 'none'; void cueEl.offsetWidth; cueEl.style.animation = '';
      }
    } else cueEl.dataset.text = '';

    // 暫停 / 組間休息 / 完成
    if (this.replayPlayer.playingClip) $('interstitial').classList.add('hidden');
    else if (this.fileEnded()) this.showInterstitial('影片播完了', `${reps} ${a.unit}`, '', '按 <kbd>空白</kbd> 從頭再看一次');
    else if (st === 'paused') this.showInterstitial('暫停', '暫停中', '', '按 <kbd>空白</kbd> 繼續');
    else if (st === 'rest') this.showInterstitial(`第 ${this.setNo} 組完成`, '休息一下', this.restMessage, `準備好按 <kbd>空白</kbd> 開始第 ${this.setNo + 1} 組`, r?.set);
    else if (st === 'done') this.showInterstitial('全部完成', '辛苦了！', this.restMessage, '按 <kbd>N</kbd> 換下一位', r?.set);
    else $('interstitial').classList.add('hidden');

    // 系統看到的：數值 + 目標範圍
    $('gauges').innerHTML = a.display.map(([m, label, unit, lo, hi]) => {
      const min = lo ?? (unit === '°' ? 0 : -1), max = hi ?? (unit === '°' ? 180 : 1);
      const pos = (x: number) => Math.max(0, Math.min(100, ((x - min) / (max - min)) * 100));
      const v = r?.metrics[m];
      const band = this.bandFor(m);
      const bandHtml = band ? `<i class="g-band" style="left:${pos(band[0] ?? min)}%;width:${pos(band[1] ?? max) - pos(band[0] ?? min)}%"></i>` : '';
      // 只有「每次動作結算」的檢查（例如下蹲深度）時，範圍是要「達到」的目標，平常不在範圍內不算錯
      const goalOnly = a.checks.filter((c) => checkMetric(a, c) === m).every((c) => !!c.feature);
      const okCls = v === undefined || !band ? '' : inRange(v, band) ? 'ok' : goalOnly ? '' : 'off';
      const mark = v === undefined ? '' : `<i class="g-mark ${okCls}" style="left:${pos(v)}%"></i>`;
      const unitTxt = unit === '°' ? '°' : unit === '×' ? '×' : unit === 'm' ? ' m' : '';
      return `<div class="gauge"><div class="g-head"><span class="g-label">${label}</span><span class="g-val">${v === undefined ? '—' : fmt(v, unit)}<small>${v === undefined ? '' : unitTxt}</small></span></div><div class="g-track">${bandHtml}${mark}</div></div>`;
    }).join('');

    // 動作檢查（老師細節）：形狀 + 顏色；看不清楚的項目直接不列出
    const off = new Set(this.settings.disabledChecks[a.id] ?? []);
    $('checks').innerHTML = a.checks.filter((c) => !off.has(c.id)).map((c) => {
      const status = r?.checks.find((x) => x.id === c.id)?.status ?? 'idle';
      if (status === 'skipped') return '';
      const mk = status === 'pass' ? ICON.check : status === 'fail' ? (c.severity === 'safety' ? ICON.cross : ICON.bang) : ICON.dash;
      return `<li class="${status} ${c.severity}"><span class="mk">${mk}</span><span class="lbl">${c.label}</span><span class="sev">${SEVERITY_LABEL[c.severity]}</span></li>`;
    }).join('');

    // 分數（老師細節）：上一次與這組平均；被跳過的項目不列
    const last = r?.lastRep && !r.lastRep.partial ? r.lastRep.score : null;
    const setScore = r?.set.score ?? null;
    $('score').innerHTML = last?.score == null && setScore === null ? '<p class="muted">做完一次就會出現</p>' : `
      <div class="score-row"><span>上一次</span><b>${last?.score ?? '—'}</b><span>這組平均</span><b>${setScore ?? '—'}</b></div>
      ${deductionList((last?.items ?? []).filter((x) => x.deduction > 0))}`;
  }

  // ───────────── 事件 ─────────────

  private bindUI(): void {
    $('btn-action').addEventListener('click', () => this.openPicker());
    $('btn-help').addEventListener('click', () => this.openHelp());
    $('hand').querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => {
      this.setHand(b.dataset.hand as 'right' | 'left'); b.blur(); this.updatePanel();
    }));
    $<HTMLInputElement>('student').value = `${this.studentNo}號`;
    $<HTMLInputElement>('student').addEventListener('change', () => { this.record = null; });
    const kSel = $<HTMLSelectElement>('klass'), seatSel = $<HTMLSelectElement>('seat');
    kSel.addEventListener('change', () => {
      kSel.blur();
      if (kSel.value === '__add') { this.renderWho(); void this.openSettings('classes'); return; }
      this.settings.currentClass = kSel.value;
      saveSettings(this.settings);
      const k = this.roster();
      // 換班：從這個班第一位還沒測的座號開始
      if (k) this.seat = nextSeat(k.size, 0, this.report.doneSeats(k.name));
      this.record = null;
      this.renderWho();
    });
    seatSel.addEventListener('change', () => { this.seat = parseInt(seatSel.value, 10) || 1; this.record = null; seatSel.blur(); });
    // 打開下拉前更新打勾（剛測完的同學）；只改文字，不重建選項，免得下拉被打斷
    const markDone = () => {
      const k = this.roster();
      if (!k) return;
      const done = this.report.doneSeats(k.name);
      for (const o of seatSel.options) o.textContent = `${o.value}號${done.has(Number(o.value)) ? ' ✓' : ''}`;
    };
    seatSel.addEventListener('pointerdown', markDone);
    seatSel.addEventListener('focus', markDone);
    this.renderWho();

    $('btn-delay').addEventListener('click', () => { this.toggleDelay(); $('btn-delay').blur(); });
    $('btn-replay').addEventListener('click', () => { this.playLastClip(); $('btn-replay').blur(); });
    // 切到別的分頁或縮小視窗：重播畫面全部丟掉
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.clearReplay(); });
    this.syncReplayButtons();

    const skBtn = $('btn-skeleton');
    const syncSk = () => skBtn.setAttribute('aria-pressed', String(this.settings.skeletonOnly));
    syncSk();
    skBtn.addEventListener('click', () => { this.settings.skeletonOnly = !this.settings.skeletonOnly; saveSettings(this.settings); syncSk(); skBtn.blur(); });

    $('int-score-btn').addEventListener('click', () => { this.scoreOpen = !this.scoreOpen; $('int-score-btn').blur(); this.updatePanel(); });

    $('btn-report').addEventListener('click', () => {
      this.report.audioExtraMs = this.settings.audioExtraMs;
      openReport($<HTMLDialogElement>('report-dialog'), this.report, this.settings.classes, () => { this.report = new SessionReport(); this.record = null; this.renderWho(); });
    });

    $('btn-settings').addEventListener('click', () => void this.openSettings());

    window.addEventListener('keydown', (e) => {
      const tgt = e.target instanceof HTMLElement ? e.target : null;
      if (tgt?.closest('input, select, textarea, dialog') || document.querySelector('dialog[open]')) {
        if (e.key === 'Enter' && tgt?.id === 'student') tgt.blur();
        return;
      }
      if (e.code === 'Space') { e.preventDefault(); this.start(); }
      else if (e.key === 'r' || e.key === 'R') this.resetSet();
      else if (e.key === 'v' || e.key === 'V') this.toggleDelay();
      else if (e.key === 'p' || e.key === 'P') this.playLastClip();
      else if (e.key === 'n' || e.key === 'N') this.nextStudent();
      else if (e.key === 'a' || e.key === 'A') { e.preventDefault(); this.openPicker(); }
      else if (e.key === 'd' || e.key === 'D') this.toggleDetail();
      else if ((e.key === 's' || e.key === 'S') && (this.state === 'rest' || this.state === 'done')) this.scoreOpen = !this.scoreOpen;
      else if (e.key === '?') this.openHelp();
      else if ((e.key === 'h' || e.key === 'H') && usesHand(this.action)) this.setHand(this.settings.hand === 'right' ? 'left' : 'right');
      else return;
      this.updatePanel();
    });
  }

  // ───────────── 老師示範校正 ─────────────

  private startDemo(): void {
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
    }, () => this.startDemo());
  }

  /** 這個動作會用到畫面絕對位置（腳離地高度、水平位置）或身高校正，才需要鏡頭移動偵測 */
  private guardsCamera(): boolean {
    return !!this.action.needs?.calibration || Object.values(this.action.metrics).some((m) => m.fn === 'elev' || m.fn === 'xpos');
  }

  private async openSettings(focus?: 'classes'): Promise<void> {
    this.cameras = await this.camera.list().catch(() => this.cameras);
    openSettings($<HTMLDialogElement>('settings-dialog'), this.settings, this.actions, this.cameras, (s, actionsChanged) => void this.applySettings(s, actionsChanged), () => this.startDemo(), focus);
  }

  private toggleDetail(): void {
    $('detail').classList.toggle('hidden');
  }

  private openHelp(): void {
    openHelp($<HTMLDialogElement>('help-dialog'), {
      handed: usesHand(this.action),
      detailOpen: !$('detail').classList.contains('hidden'),
      onToggleDetail: () => this.toggleDetail(),
    });
  }

  private openPicker(): void {
    openPicker($<HTMLDialogElement>('picker-dialog'), this.actions, this.action.id, (id) => {
      if (id !== this.action.id) this.selectAction(id);
      this.updatePanel();
    });
  }

  private async applySettings(s: Settings, actionsChanged: boolean): Promise<void> {
    const prev = this.settings;
    // 第一次建好班級名單（從上方列「新增班級…」來）：直接選第一班的 1 號
    if (!prev.classes.length && s.classes.length && !s.currentClass) { s.currentClass = s.classes[0].name; this.seat = 1; }
    this.settings = s;
    saveSettings(s);
    this.replayPlayer.delayMs = s.replayDelaySec * 1000;
    this.replayBuf.keepMs = this.replayKeepMs();
    if (!s.replay) { this.replayPlayer.delayOn = false; this.clearReplay(); }
    // 改成只看骨架：已經留著的畫面也丟掉
    if (s.skeletonOnly && !prev.skeletonOnly) this.clearReplay();
    this.syncReplayButtons();
    if (s.currentClass !== prev.currentClass || JSON.stringify(s.classes) !== JSON.stringify(prev.classes)) { this.record = null; this.renderWho(); }
    this.beeper.extraMs = s.audioExtraMs ?? 0;
    if (actionsChanged) this.actions = listActions();
    this.tracker.setSmoothing(s.smoothing);
    const actionChanged = prev.actionId !== s.actionId || actionsChanged;
    if (actionChanged) this.selectAction(s.actionId, false);
    else {
      this.engine.setOptions(this.engineOptions());
      this.coach.opts = { voice: s.voice, formTiming: s.formTiming };
    }
    this.busy = true;
    try {
      if (prev.cameraId !== s.cameraId) await this.camera.start(this.width, this.height, s.cameraId || undefined);
      if (prev.model !== s.model) {
        this.degradeLevel = 0; await this.tracker.load(this.pickModel()); this.warmup = 15; this.inferMs = 0;
      }
    } catch (e) { console.error(e); alert(`套用設定失敗：${e instanceof Error ? e.message : e}`); }
    finally { this.busy = false; }
    $('btn-skeleton').setAttribute('aria-pressed', String(s.skeletonOnly));
    if (prev.theme !== s.theme) applyTheme(s.theme);
    this.bands.clear();
    this.syncHand();
    this.updatePanel();
  }
}
