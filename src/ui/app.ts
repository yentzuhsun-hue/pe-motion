// 負責：主畫面控制器——串起 capture → pose → rules → coach → 畫面，處理上課流程
// （對位 → 開始 → 暫停 → 組間休息 → 下一位）、鍵盤操作、效能自動降級、人離開畫面的恢復。
// 不負責：任何判斷邏輯或計算（交給 rules/、kinematics/、coach/）。

import { Camera, type CameraInfo } from '../capture/camera';
import { Coach, Speaker, type CoachOutput } from '../coach/coach';
import { Starter, WebAudioBeeper } from '../coach/starter';
import { FrameClock } from '../capture/frameClock';
import { CONFIG } from '../config';
import { autoModel, PoseTracker, type ModelVariant, type PoseOutput } from '../pose/landmarker';
import { Calibrator, placementHint, type Calibration, type CalibStatus } from '../pose/calibration';
import { PeopleTracker } from '../pose/people';
import { BallDetector } from '../objects/detector';
import { BallTrack } from '../objects/ballTrack';
import { boxOf, CameraMotion, type Box } from '../capture/cameraMotion';
import { LANDMARK_LABEL, type LandmarkName } from '../pose/landmarks';
import { effectiveRange, inRange, type FrameResult, type Range, type RepOutcome } from '../rules/engine';
import { createEngine } from '../rules/createEngine';
import { TrialEngine, type AnyEngine } from '../rules/trial';
import { MetricComputer, missingPoints, type PoseFrame } from '../rules/metrics';
import type { SetScore } from '../rules/score';
import { log } from '../log';
import { listActions } from '../rules/registry';
import { checkMetric, SEVERITY_LABEL, VIEW_LABEL, type ActionDef, type CheckDef, type Severity } from '../rules/schema';
import { CATEGORY_COLOR, ICON, SPORT_ICON, VIEW_ICON } from './icons';
import { Overlay } from './overlay';
import { categoryOf, openPicker } from './picker';
import { SessionReport, type StudentRecord } from './report';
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

  async init(): Promise<void> {
    applyTheme(this.settings.theme);
    document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
      const name = el.dataset.icon as keyof typeof ICON;
      if (ICON[name]) el.innerHTML = ICON[name];
    });
    this.selectAction(this.settings.actionId, false);
    this.bindUI();
    this.updatePanel();
    try {
      this.setAlign('開啟鏡頭中…', '第一次使用時，瀏覽器會詢問是否允許使用鏡頭', '');
      await this.camera.start(this.width, this.height, this.settings.cameraId || undefined);
      this.frameClock.attach(this.camera.video);
      this.cameras = await this.camera.list();
      this.setAlign('載入姿態模型中…', '模型存在這台電腦上，不需要網路', '');
      await this.tracker.load(this.pickModel(), this.action.numPoses ?? 1);
      this.state = 'align';
    } catch (e) {
      this.state = 'error';
      const msg = e instanceof Error ? e.message : String(e);
      const hint = /Permission|NotAllowed/i.test(msg) ? '請在網址列左邊允許使用鏡頭，然後重新整理。' : msg;
      this.setAlign('無法啟動', hint, '');
      console.error(e);
      return;
    }
    requestAnimationFrame((t) => this.loop(t));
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
  }

  private start(): void {
    if (this.state === 'align') {
      if (!this.canStart(performance.now())) { this.flashAlign(); return; }
      this.report.classHeightCm = this.settings.classHeightCm;
      if (!this.record && !this.demo) this.record = this.report.begin(this.studentLabel(), this.action);
      this.engine.reset();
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
    return this.alignOkSince !== null && now - this.alignOkSince >= CONFIG.pose.alignHoldMs;
  }

  private beginStart(): void {
    this.beeper.unlock(); // 瀏覽器要在按鍵當下才允許播放聲音
    this.starter.begin(this.frameClock.timeOf(this.camera.video) ?? performance.now());
  }

  private resetSet(): void {
    this.engine.reset();
    this.coach.reset();
    if (this.state === 'running' || this.state === 'paused') this.state = 'running';
  }

  private nextStudent(): void {
    const cur = $<HTMLInputElement>('student').value.trim();
    const m = /^(\d+)/.exec(cur);
    this.studentNo = m ? parseInt(m[1], 10) + 1 : this.studentNo + 1;
    $<HTMLInputElement>('student').value = `${this.studentNo}號`;
    this.record = null;
    this.setNo = 1;
    this.demo = null;
    this.coach.newStudent();
    if (this.engine instanceof TrialEngine) this.engine.newStudent();
    this.toAlign();
  }

  private studentLabel(): string {
    const el = $<HTMLInputElement>('student');
    if (!el.value.trim()) el.value = `${this.studentNo}號`;
    return el.value.trim();
  }

  // ───────────── 主迴圈 ─────────────

  private loop(now: number): void {
    requestAnimationFrame((t) => this.loop(t));
    if (this.busy) return;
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

    const others = (this.action.numPoses ?? 1) > 1 && this.pose ? (this.pose.people ?? []).slice(1).map((pp) => pp.image) : [];
    this.overlay.draw(this.pose?.image ?? null, {
      others,
      ball: this.ballDet ? this.ballTrack.at(this.frameClock.timeOf(video) ?? now) : null,
      mirror: this.settings.mirror,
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
        await this.camera.start(this.width, this.height, this.settings.cameraId || undefined);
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
    $('lost').classList.toggle('hidden', !(this.lost && (st === 'running' || st === 'paused')));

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
    const cue = this.lastCoach;
    const cueEl = $('cue');
    const showCue = st === 'running' && !this.lost && !!cue.text;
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
    if (st === 'paused') this.showInterstitial('暫停', '暫停中', '', '按 <kbd>空白</kbd> 繼續');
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

    const skBtn = $('btn-skeleton');
    const syncSk = () => skBtn.setAttribute('aria-pressed', String(this.settings.skeletonOnly));
    syncSk();
    skBtn.addEventListener('click', () => { this.settings.skeletonOnly = !this.settings.skeletonOnly; saveSettings(this.settings); syncSk(); skBtn.blur(); });

    $('int-score-btn').addEventListener('click', () => { this.scoreOpen = !this.scoreOpen; $('int-score-btn').blur(); this.updatePanel(); });

    $('btn-report').addEventListener('click', () => {
      this.report.audioExtraMs = this.settings.audioExtraMs;
      openReport($<HTMLDialogElement>('report-dialog'), this.report, () => { this.report = new SessionReport(); this.record = null; });
    });

    $('btn-settings').addEventListener('click', async () => {
      this.cameras = await this.camera.list().catch(() => this.cameras);
      openSettings($<HTMLDialogElement>('settings-dialog'), this.settings, this.actions, this.cameras, (s, actionsChanged) => void this.applySettings(s, actionsChanged), () => this.startDemo());
    });

    window.addEventListener('keydown', (e) => {
      const tgt = e.target instanceof HTMLElement ? e.target : null;
      if (tgt?.closest('input, select, textarea, dialog') || document.querySelector('dialog[open]')) {
        if (e.key === 'Enter' && tgt?.id === 'student') tgt.blur();
        return;
      }
      if (e.code === 'Space') { e.preventDefault(); this.start(); }
      else if (e.key === 'r' || e.key === 'R') this.resetSet();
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
    this.settings = s;
    saveSettings(s);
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
