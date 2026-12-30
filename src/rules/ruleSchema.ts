// 負責：動作定義檔的嚴格結構——每個欄位的型別、長度、數量、範圍。沒列出的欄位一律拒收。
// 不負責：語意（參照存不存在、遲滯順序…見 schema.ts 的 validateAction）、匯入流程（registry.ts）。
// 上限都比內建規則實際用到的大好幾倍（內建最大 8.4 KB、22 個 metric、9 項檢查），夠老師自己寫，也擋得住塞爆。
import { arr, bool, either, ident, IDENT, match, nullable, num, obj, one, rec, text, tuple, variant, type Check } from '../security/guard';
import { CATEGORIES, MAX_LEAD_MS, type ActionDef } from './schema';

export const RULE_LIMITS = { maxBytes: 128 * 1024, maxDepth: 12, maxNodes: 12_000 } as const;

const val = num(-100_000, 100_000), ms = num(0, 60_000);
const range = tuple<[number | null, number | null]>([nullable(val), nullable(val)]);
/** 關鍵點名稱，可加「角色:」 */
const point = match(/^(?:[A-Za-z_][A-Za-z0-9_]{0,23}:)?[a-z_]{2,32}$/, '不是關鍵點名稱');
const pts2 = tuple<[string, string]>([point, point]), pts3 = tuple<[string, string, string]>([point, point, point]), pts4 = tuple<[string, string, string, string]>([point, point, point, point]);
const pts6 = tuple<[string, string, string, string, string, string]>([point, point, point, point, point, point]);
const fn = <T extends string>(...v: T[]) => one(...v);
/** 事件時間：landing+300ms */
const when = match(/^[A-Za-z_][A-Za-z0-9_]{0,47}(?:[+-]\d{1,5}ms)?$/, '事件時間寫法錯誤（例：takeoff、landing+300ms）');
const win = either<'rep' | [string, string]>(one('rep'), tuple<[string, string]>([when, when]));
const list = arr(ident, 12, 1);

const metric = variant<unknown>('fn', {
  angle: obj({ fn: fn('angle'), points: pts3 }), incline: obj({ fn: fn('incline'), points: pts2 }), ratio: obj({ fn: fn('ratio'), points: pts4 }),
  lineOffset: obj({ fn: fn('lineOffset'), points: pts3 }), height: obj({ fn: fn('height'), points: pts2 }), vertical: obj({ fn: fn('vertical'), points: pts2 }),
  kneeLine: obj({ fn: fn('kneeLine'), points: pts6 }),
  lateral: obj({ fn: fn('lateral'), points: pts4 }), absDiff: obj({ fn: fn('absDiff'), of: tuple<[string, string]>([ident, ident]) }),
  min: obj({ fn: fn('min'), of: list }, { all: bool }), max: obj({ fn: fn('max'), of: list }, { all: bool }), avg: obj({ fn: fn('avg'), of: list }, { all: bool }),
  mix: obj({ fn: fn('mix'), of: list, weights: arr(val, 12, 1) }),
  rate: obj({ fn: fn('rate'), of: ident }), median: obj({ fn: fn('median'), of: ident }, { ms: num(30, 600), frames: num(3, 15, true) }),
  kneeByHeight: obj({ fn: fn('kneeByHeight'), of: ident }, { leg: one('left', 'right'), fallback: one('count', 'depth') }), coalesce: obj({ fn: fn('coalesce'), of: list }), imgSpread: obj({ fn: fn('imgSpread'), points: pts4 }),
  stanceHeight: obj({ fn: fn('stanceHeight') }), imgX: obj({ fn: fn('imgX'), point }), torsoLen: obj({ fn: fn('torsoLen') }),
  speed: obj({ fn: fn('speed'), point }, { axis: one('any', 'h', 'up') }), elev: obj({ fn: fn('elev'), point }), xpos: obj({ fn: fn('xpos'), point }),
  distance: obj({ fn: fn('distance'), points: pts2 }), forward: obj({ fn: fn('forward'), points: pts2 }), yaw: obj({ fn: fn('yaw'), points: pts2 }),
  frontYaw: obj({ fn: fn('frontYaw'), points: pts2 }), twist: obj({ fn: fn('twist'), points: pts4 }),
  detrend: obj({ fn: fn('detrend'), of: ident, ms: num(1000, 20_000) }, { angle: bool, abs: bool }), abs: obj({ fn: fn('abs'), of: ident }),
  angSpeed: obj({ fn: fn('angSpeed'), points: pts2 }), vis: obj({ fn: fn('vis'), point }), imgDist: obj({ fn: fn('imgDist'), points: pts2 }),
  sizeRate: obj({ fn: fn('sizeRate') }, { role: ident }), ballAbove: obj({ fn: fn('ballAbove'), point }),
});

const agg = (k: string) => obj({ fn: fn(k), metric: ident, window: win });
/** 開始前也算進來的時間上限，和引擎留著的長度一樣（schema.ts 的 MAX_LEAD_MS） */
const aggLead = (k: string) => obj({ fn: fn(k), metric: ident, window: win }, { leadMs: num(0, MAX_LEAD_MS) });
const feature = variant<unknown>('fn', {
  min: aggLead('min'), max: aggLead('max'), mean: aggLead('mean'), range: agg('range'), turn: agg('turn'),
  duration: obj({ fn: fn('duration'), window: win }), valueAt: obj({ fn: fn('valueAt'), metric: ident, at: when }),
  rise: obj({ fn: fn('rise'), metric: ident, window: win }), still: obj({ fn: fn('still'), metric: ident, window: win, holdMs: num(100, 3000), within: num(0.0001, 100_000) }, { when: arr(obj({ metric: ident, range }), 6) }), timeBetween: obj({ fn: fn('timeBetween'), from: when, to: when }),
  count: obj({ fn: fn('count'), event: ident, window: win }), interval: obj({ fn: fn('interval'), event: ident, index: num(-20, -1, true), before: when }),
  deltaAt: obj({ fn: fn('deltaAt'), metric: ident, event: ident, index: num(-20, -1, true), before: when }, { abs: bool }),
  halfRise: obj({ fn: fn('halfRise'), metric: ident, window: win, minRise: num(0.0001, 100_000) }, { until: ident, leadMs: num(0, MAX_LEAD_MS), size: bool }),
  ratio: obj({ fn: fn('ratio'), a: ident, b: ident }), coalesce: obj({ fn: fn('coalesce'), of: list }),
  diff: obj({ fn: fn('diff'), a: ident, b: ident }, { abs: bool }), sameSide: obj({ fn: fn('sameSide'), event: ident }),
  vsClass: obj({ fn: fn('vsClass'), feature: ident, class: ident }),
});

const mq = obj({ metric: ident, range }), fq = obj({ feature: ident, range });
const cross = (k: string) => obj({ detector: fn(k), metric: ident, value: val }, { hysteresis: num(0, 100_000), armedWithinMs: num(1, 60_000) });
const peak = (k: string) => obj({ detector: fn(k), metric: ident, within: tuple<[string, string]>([when, when]) }, { peakStrict: bool });
const event = variant<unknown>('detector', {
  leaveGround: obj({ detector: fn('leaveGround'), metrics: tuple<[string, string]>([ident, ident]) }, { when: arr(obj({ metric: ident, range }, { must: bool }), 8) }),
  touchGround: obj({ detector: fn('touchGround'), metrics: tuple<[string, string]>([ident, ident]), after: ident }),
  footStrike: obj({ detector: fn('footStrike'), metrics: tuple<[string, string]>([ident, ident]) }),
  footPlant: obj({ detector: fn('footPlant'), feet: tuple<[[string, string], [string, string]]>([tuple<[string, string]>([ident, ident]), tuple<[string, string]>([ident, ident])]), minStep: num(0.01, 5) }),
  crossAbove: cross('crossAbove'), crossBelow: cross('crossBelow'), peak: peak('peak'), trough: peak('trough'),
  system: obj({ detector: fn('system') }), timer: obj({ detector: fn('timer'), after: ident, ms: num(1, 60_000) }),
  rise: obj({ detector: fn('rise'), metric: ident, after: ident, delta: num(0.0001, 100_000) }, { within: ms }),
});

const requires = arr(obj({ feature: ident, range }, { ifUnknown: one('count', 'reject'), hint: text(60) }), 12);
const repRule = either<unknown>(obj({ type: fn('hold'), phase: ident }), either<unknown>(
  obj({ type: fn('cycle'), direction: fn('up'), metric: ident, startAbove: val, enterAbove: val, exitBelow: val }, { requires, restBelow: val, relative: obj({ rise: val, fall: val, phases: tuple<[string, string, string]>([ident, ident, ident]) }, { floor: val }) }),
  obj({ type: fn('cycle'), metric: ident, startBelow: val, enterBelow: val, exitAbove: val }, { direction: fn('down'), requires }),
));

const label = text(40, 1), note = text(400), unit = text(12);
const url = match(/^https:\/\/[^\s"'<>`\\]{4,280}$/, '連結只能是 https 網址');
const measure = obj({ feature: ident, label, unit }, { digits: num(0, 4, true), heightCm: bool });

export const actionShape = obj({
  schemaVersion: one(2), id: ident, name: text(30, 1), mode: one('rep', 'trial'),
  view: one('side', 'front', 'oblique45', 'rearOblique'), viewHint: text(80, 1),
  landmarksRequired: arr(point, 33), metrics: rec(IDENT, metric, 60),
  display: arr(tuple<[string, string, string, number?, number?]>([ident, text(20, 1), unit, val, val], 3), 8),
  checks: arr(obj({ id: ident, label, range, cue: text(40, 1), severity: one('safety', 'form', 'polish'), parts: arr(point, 33) }, {
    metric: ident, feature: ident, phases: arr(ident, 12), praise: text(40, 1), slack: num(0, 100_000), weight: num(0, 100), minConfidence: num(0, 1), onlyFor: arr(ident, 8), infoType: one('measured', 'estimated', 'observe'),
  }), 24, 1),
  defaults: obj({ sets: num(1, 20, true), reps: num(1, 300, true) }), unit: one('下', '次', '秒', '球'),
}, {
  numPoses: one(1, 2), roles: obj({ names: arr(ident, 2, 1), assign: one('nearFirst', 'farFirst', 'leftFirst', 'rightFirst') }),
  category: one(...CATEGORIES), summary: text(120), guide: one('tall', 'wide'), features: rec(IDENT, feature, 60),
  phases: arr(obj({ id: ident, label, transitions: arr(obj({ to: ident, metric: ident, op: one('<', '>'), value: val }), 12) }), 12),
  repRule, events: rec(IDENT, event, 30),
  trigger: obj({ start: ident, end: ident, preRollMs: ms, cooldownMs: ms }, { orEnd: ident, keyEvent: ident, restartMs: ms, endPlusMs: ms, maxMs: ms, requires: arr(mq, 12), accept: arr(fq, 12) }),
  identify: obj({ need: num(1, 12, true), evidence: arr(obj({ feature: ident, range, label }), 12, 1) }, { hint: label }),
  ruleVersion: match(/^[0-9A-Za-z][0-9A-Za-z.\-]{0,19}$/, '規則版本格式錯誤（例：1.0.0）'), eventLabels: rec(IDENT, label, 30),
  science: obj({
    teaching: arr(note, 20), measures: arr(note, 20), thresholds: arr(obj({ check: ident, basis: one('literature', 'teaching', 'video'), note }), 24),
    sources: arr(obj({ title: text(300, 1), url }), 20), limits: arr(note, 20), novice: note, validation: obj({ level: one('none', 'limited', 'videos', 'class'), note }),
  }),
  classify: obj({ rules: arr(obj({ class: ident, when: arr(fq, 8, 1) }), 8, 1), default: ident }, { labels: rec(IDENT, label, 8) }),
  reportFields: arr(measure, 16), announce: measure, cannot: arr(note, 20),
  needs: obj({}, { calibration: bool, startSignal: bool, objects: arr(one('ball'), 1), minFps: num(1, 60), overheadBall: bool, wristSnap: bool }),
  tolerance: obj({}, { beginner: num(0.1, 10), normal: num(0.1, 10), advanced: num(0.1, 10) }),
}) as unknown as Check<ActionDef>;
