/**
 * 第二夜《1024 号幽灵节点》· B3 机柜间控制台（WO-10，UI 层）。
 *
 * 只调用 `src/engine/night2.ts` 的接口，不复制任何规则判断：
 * - 顶部状态条：铭牌、B3 档案灯 6 盏、冷却余量表、回主控大厅（有现场时按两次）
 * - 灯阵（32 × 32）：亮着 / 封存（暗）/ 钳子左段 / 钳子右段；温度表读数所说的那一段描框（回声也照它说的描）
 * - 仪表台：钳臂滑轨 + 微调钮 + 点灯阵定位，左右台数明牌；下钳；计数表；温度表；左右闸刀；带护盖的拔电源
 * - 记录台：封存记录（可点选一行举证驳回）、红笔划掉的回声、倒带落点、巡检车 7 号的话头与「交给巡检车」、
 *   敲柜门与「过去看看」（放在离主操作最远的地方）
 * - 出事：3 秒盖章（结局名 + 短句 + 是否新档案入柜）→ 0.5 秒倒带（`rewindNight2`）
 *
 * - 守则夹 #02（WO-11）：右侧一列 / 手机底部抽屉；末页登记表的本班一行随现场填写；提示旁「翻开守则 · 第 N 页」
 * - 监控对质（WO-11）：点一行封存记录，灯阵上用红笔圈出那一段（只照玩家所选画，不判断真假）；举证钮在手里没记录或
 *   温度表没读数时变暗（仍可按，按了给提示）
 *
 * - 音效（WO-12）：`deriveNight2Cues` 从两帧现场推出声音；机柜风扇声床随冷却余量变急，盖章掐断、交班停转；
 *   柜门后三短一长，冷却每走 20 秒再敲一轮；扬声器按钮单独开关，偏好写进存档。
 * - 档案柜 · B3（WO-12）：顶部 6 盏灯就是把手，一按拉开 6 格档案卡。
 * - 交班（WO-12）：拔掉最后一台 → 1 秒后柜门自己弹开（纸带 + 019 工牌，可以翻过来看背面）
 *   → 再 1.2 秒交接班打印机吐纸 → 《异常复盘档案 #02》（本局真实数据）。
 * - 氛围拨杆（WO-13）：工具条最左，和第一夜同一只；原地换「深夜值班 / 科技馆断电夜」，现场原样保留，
 *   换台闪一下、滑出纸条，地址栏同步 `?skin=`；盖章演出中、档案层打开时不响应。
 *
 * - 新手引导与防误导（WO-14 插队单）：
 *   · 开机字幕后先做 8 台测试柜校准（2 × 4，编号醒目，3 钳，019 便利贴分三步带），右上角可「老值班员跳过自检」；
 *     守则第 3 页有「重开 8 台试手校准」（有现场时按两次）。自检通过后自动进 1024 台正式巡检，守则翻到第 3 页
 *     （跳过则翻到第 2 页）；
 *   · 冷却表在正式巡检第 1 钳之前待机；翻阅守则时暂停（手机：抽屉打开；桌面：点守则里的东西，点控制台恢复）；
 *   · 仪表台顶部常驻步骤条；左右台数相等时标牌亮绿「正中对齐」；夹偏一行现场注记；钳数不够时琥珀色预警条 +
 *     「回退至夹偏前」；
 *   · 灯阵左侧行首号标尺、悬停 #编号气泡、悬停 / 聚焦闸刀时虚线预览将被封存的一半；
 *   · 拔电源真护盖两步（先掀开，再拔；做别的操作自动合盖）；巡检车跑起来后可「叫停巡检车」撤回它摸过的步数；
 *   · 守则夹 4 枚索引贴（封面 / 总则与下钳 / 核验回声 / 登记表），贴在守则夹顶部一排。
 *
 * 本文件顶层导出的纯函数不碰 DOM，供 Vitest 在 node 环境里单测。
 */
import {
  BAD_ENDING_DURATION_MS,
  REWIND_DURATION_MS,
  SKINS,
  formatClock,
  nextLocale,
  nextSkin,
  resolveText,
  type Locale,
  type Skin,
  type TextKey,
} from '../engine/gameState';
import {
  NIGHT2_CALIBRATION_COLS,
  NIGHT2_ENDING_IDS,
  NIGHT2_GRID,
  answerKnock,
  cartRemark,
  cartStep,
  clampCounts,
  finishCalibration,
  isBalanced,
  isPerfectShift,
  isValidClamp,
  isWinnableNow,
  knockCabinet,
  litCount,
  night2Ending,
  offCenterCount,
  presentSeal,
  probe,
  pullPlug,
  recallCart,
  rewindNight2,
  rewindToWinnable,
  seal,
  skipCalibration,
  startCalibration,
  tickNight2,
  type CartRemark,
  type ClampSide,
  type Night2EndingId,
  type Night2Notice,
  type Night2State,
  type SealEntry,
} from '../engine/night2';
import { NIGHT2_RULEBOOK } from '../engine/rulebook';
import type { CueId } from '../engine/feedback';
import { deriveNight2Cues, fanLevel, night2Wall, renderDebrief02 } from '../engine/night2Feedback';
import { createSoundDeck } from './audio';
import { renderDebriefSheet } from './console';
import { mountFolder } from './folder';
import { night2Mood } from '../engine/bgm';
import type { BgmPlayer } from './bgm';
import { applyDocumentLocale, createLangSwitch, createMusicButton, syncSearchParam } from './toolbar';

// ─────────────────────────── 纯函数（不碰 DOM） ───────────────────────────

/** 灯阵一格：暗（封存）/ 钳子左段 / 钳子右段 / 亮着（只剩 1 台、或钳子用不上时）。 */
export type CellKind = 'sealed' | 'left' | 'right' | 'lit';

export interface CellView {
  readonly kind: CellKind;
  /** 落在温度表读数所说的那一段里（原样照读数的 from–to，回声也一样）。 */
  readonly framed: boolean;
  /** 钳口那一台。 */
  readonly clamp: boolean;
  /** 柜门后正在敲的那一格。 */
  readonly knock: boolean;
  /** 落在玩家手里那一行封存记录的区段里（红笔圈出，WO-11）。 */
  readonly held: boolean;
}

/**
 * 第 n 台的画法。读数挂着时，钳子停在读数的钳位；否则跟着玩家正在挪的钳子。
 * 只画引擎给的事实（亮着的段、钳位、读数区段），不判断读数真假。
 */
export function cellState(
  s: Pick<Night2State, 'lo' | 'hi' | 'pending' | 'knocked'>,
  n: number,
  clampK: number | null,
  knockAt: number | null,
  held: Pick<SealEntry, 'from' | 'to'> | null = null,
): CellView {
  const k = s.pending ? s.pending.k : clampK;
  const sealed = n < s.lo || n > s.hi;
  const kind: CellKind = sealed ? 'sealed' : k === null || !isValidClamp(s, k) ? 'lit' : n <= k ? 'left' : 'right';
  const framed = s.pending !== null && n >= s.pending.from && n <= s.pending.to;
  return {
    kind,
    framed,
    clamp: k !== null && n === k,
    knock: s.knocked && n === knockAt,
    held: held !== null && n >= held.from && n <= held.to,
  };
}

/** 把一格的画法压成一个短字符串（灯阵按格缓存，只改变化的格）。 */
export function cellCode(v: CellView): string {
  return `${v.kind}${v.framed ? ' f' : ''}${v.clamp ? ' c' : ''}${v.knock ? ' k' : ''}${v.held ? ' e' : ''}`;
}

/** 玩家手里那一行封存记录（点选的行号越界时视为没拿）。 */
export function heldRow(s: Pick<Night2State, 'sealedLog'>, selected: number | null): SealEntry | null {
  return selected === null ? null : (s.sealedLog[selected] ?? null);
}

/** 举证钮亮不亮：温度表上挂着读数、手里也拿着一行记录。只看「有没有」，不看对不对。 */
export function presentReady(s: Pick<Night2State, 'pending' | 'sealedLog'>, selected: number | null): boolean {
  return s.pending !== null && heldRow(s, selected) !== null;
}

/** 提示该翻到守则哪一页（`NIGHT2_RULEBOOK` 的页 id）；没有对应条款的提示返回 null。 */
export function noticePage(n: Night2Notice): string | null {
  switch (n) {
    case 'sealFirst':
    case 'nothingToSeal':
    case 'calibrateCenter':
    case 'calibrateHot':
      return 'seal';
    case 'onlyOne':
    case 'nothingToPresent':
    case 'noSuchRow':
    case 'calibratePlugEarly':
      return 'verify';
    case 'cartHalted':
      return 'cart';
    default:
      return null;
  }
}

/**
 * 钳子该停在哪：读数挂着时停在读数的钳位；原来的钳位仍合法就不动；
 * 否则（开局、每次封存后、倒带后）退回亮着那段的第一台。只剩 1 台时没有钳位。
 * 绝不默认放在正中：把钳子推到哪里，是玩家自己的推理。
 */
export function clampAfter(s: Pick<Night2State, 'lo' | 'hi' | 'pending'>, prevK: number | null): number | null {
  if (litCount(s) < 2) return null;
  if (s.pending) return s.pending.k;
  if (prevK !== null && isValidClamp(s, prevK)) return prevK;
  return s.lo;
}

/** 微调钮 / 滑轨：把钳位夹紧在 [lo, hi − 1] 里。 */
export function stepClamp(s: Pick<Night2State, 'lo' | 'hi'>, k: number, delta: number): number | null {
  if (litCount(s) < 2) return null;
  const want = Math.round(k + delta);
  return Math.min(s.hi - 1, Math.max(s.lo, want));
}

/** 出事入柜：档案柜按编号排序、去重；注明是新档案还是已在柜中。 */
export function fileNight2Ending(
  collected: readonly Night2EndingId[],
  id: Night2EndingId,
): { collected: readonly Night2EndingId[]; filing: 'new' | 'again' } {
  const filing = collected.includes(id) ? 'again' : 'new';
  const set = new Set<Night2EndingId>([...collected, id]);
  return { collected: NIGHT2_ENDING_IDS.filter((e) => set.has(e)), filing };
}

export function noticeKey(n: Night2Notice): TextKey {
  return `n2.notice.${n}` as TextKey;
}

export function remarkKey(r: CartRemark): TextKey {
  return `n2.cart.${r}` as TextKey;
}

export function endingKeys(id: Night2EndingId): { title: TextKey; caption: TextKey } {
  return { title: `ending.${id}` as TextKey, caption: `ending.${id}.caption` as TextKey };
}

/** 本层是否还有会丢掉的现场：开过工、没交班。 */
/**
 * 氛围拨杆与语言拨钮什么时候不响应（WO-13）：盖章演出中、档案柜或复盘档案打开时——
 * 和第一夜同一条规则，免得半截演出换了措辞。
 */
export function night2SkinLocked(view: { readonly ending: boolean; readonly layer: 'wall' | 'debrief' | null }): boolean {
  return view.ending || view.layer !== null;
}

export function hasLiveNight2(s: Pick<Night2State, 'phase' | 'status' | 'probes' | 'sealedLog' | 'struck'>, deaths: number): boolean {
  if (s.phase === 'calibration') return deaths > 0; // 试手校准不算现场
  if (s.status === 'cleared') return false;
  return deaths > 0 || s.probes > 0 || s.sealedLog.length > 0 || s.struck.length > 0;
}

// ─────────────────────────── WO-14 · 新手引导（纯函数） ───────────────────────────

/** 常驻步骤条：1 选位下钳 / 2 核对并处理读数 / 3 断电收尾。 */
export function night2Step(s: Pick<Night2State, 'lo' | 'hi' | 'pending'>): 1 | 2 | 3 {
  if (s.pending) return 2;
  return litCount(s) === 1 ? 3 : 1;
}

/** 校准阶段 019 便利贴说到哪一步：第 1 钳 / 第 1 次封存 / 收尾 / 自检通过。 */
export type CalibrationCue = 'step1' | 'step2' | 'step3' | 'passed';

export function calibrationCue(s: Pick<Night2State, 'status' | 'probes' | 'pending' | 'sealedLog'>): CalibrationCue {
  if (s.status === 'cleared') return 'passed';
  if (s.sealedLog.length === 0) return s.pending ? 'step2' : 'step1';
  return 'step3';
}

/**
 * 校准第 1 次封存时只亮正确的那只闸刀（另一只置灰）：左边偏热 → 拉右闸；左边正常 → 拉左闸。
 * 校准没有回声，读数一定是真的；其余时候（含正式巡检）返回 null，闸刀照常两只都能拉。
 */
export function guidedLever(s: Pick<Night2State, 'phase' | 'pending' | 'sealedLog'>): ClampSide | null {
  if (s.phase !== 'calibration' || !s.pending || s.sealedLog.length > 0) return null;
  return s.pending.verdict === 'hot' ? 'right' : 'left';
}

/** 冷却表为什么不走：待机（开机前、校准、正式巡检第 1 钳之前）/ 翻阅守则；在走时为 null。 */
export type CoolingPause = 'idle' | 'book' | null;

export function coolingPause(v: {
  readonly booted: boolean;
  readonly phase: Night2State['phase'];
  readonly clockStarted: boolean;
  /** 手机（≤ 900px，守则是底部抽屉）还是桌面。 */
  readonly narrow: boolean;
  readonly folderOpen: boolean;
  /** 桌面：点了守则里的东西、还没回到控制台。 */
  readonly bookHold: boolean;
}): CoolingPause {
  if (!v.booted || v.phase === 'calibration' || !v.clockStarted) return 'idle';
  if (v.narrow ? v.folderOpen : v.bookHold) return 'book';
  return null;
}

/**
 * 拔电源的真护盖：护盖合着时按一下只掀开；掀开后再按才拔。做别的操作（other）自动合盖。
 * 返回按完之后护盖开没开、这一下要不要真的拔。
 */
export function plugCoverStep(coverOpen: boolean, press: 'plug' | 'other'): { coverOpen: boolean; pull: boolean } {
  if (press === 'other') return { coverOpen: false, pull: false };
  return coverOpen ? { coverOpen: false, pull: true } : { coverOpen: true, pull: false };
}

/** 灯阵左侧标尺：每一行第一台的编号（32 × 32 时是 1、33、…、993）。 */
export function rulerLabels(size: number, cols: number): number[] {
  const out: number[] = [];
  for (let n = 1; n <= size; n += cols) out.push(n);
  return out;
}

/** 最近一钳是不是夹偏了：是就返回这一夜（现场还算数的）一共夹偏了几钳，供仪表台写一行注记。 */
export function offCenterNote(s: Pick<Night2State, 'readings' | 'history'>): number | null {
  const i = s.readings.length - 1;
  const r = s.readings[i];
  const before = s.history[i];
  if (!r || !before || isBalanced(before, r.k)) return null;
  return offCenterCount(s);
}

/** 钳数不够的琥珀色预警：正式巡检中、按现场明牌算剩下的钳不够收到 1 台时亮起。 */
export function showShortWarning(s: Pick<Night2State, 'phase' | 'status' | 'lo' | 'hi' | 'probes' | 'budget' | 'pending'>): boolean {
  return s.phase === 'patrol' && s.status === 'searching' && !isWinnableNow(s);
}

/** 进正式巡检时守则默认翻到哪一页：做完校准 → 第 3 页（下钳与封存图解）；跳过 → 第 2 页（总则）。 */
export function patrolFolderPage(fromCalibration: boolean): 'seal' | 'general' {
  return fromCalibration ? 'seal' : 'general';
}

/** 守则夹 4 枚索引贴：文字键与翻到的页。 */
export const NIGHT2_TABS: readonly { readonly key: TextKey; readonly page: string }[] = [
  { key: 'n2.tab.cover', page: 'cover' },
  { key: 'n2.tab.general', page: 'general' },
  { key: 'n2.tab.verify', page: 'verify' },
  { key: 'n2.tab.patrol', page: 'patrol' },
];

// ─────────────────────────── 控制台 ───────────────────────────

const BOOT_MS = 1600;
const BOOT_MS_REDUCED = 700;
const TICK_MS = 250;
const MAX_STEP_MS = 1000;
/** 巡检车摸一台的间隔（WO-14：放慢一点，留出按「叫停巡检车」的时间）。 */
const CART_STEP_MS = 450;
/** 自检通过的字条停留多久，再切进正式巡检。 */
const CAL_PASS_MS = 1400;
/** 守则夹变成底部抽屉的宽度（与样式表同一条线）。 */
const NARROW_QUERY = '(max-width: 900px)';
/** 驳回成立后，第七条原文停留多久。 */
const OVERRULE_MS = 4500;
const EXIT_CONFIRM_MS = 3000;
/** 冷却余量低于这个比例时转红。 */
const LOW_COOLING_RATIO = 0.2;
const NUDGES = [-100, -10, -1, 1, 10, 100] as const;
/** 拔掉最后一台之后，柜门多久自己弹开。 */
const CABINET_DELAY_MS = 1000;
/** 柜门弹开之后，打印机多久吐纸（与第一夜交班后吐纸同一节奏）。 */
const PRINTER_DELAY_MS = 1200;
/** 换台闪动与切换纸条的时长（与第一夜相同）。 */
const RETUNE_MS = 320;
const SKIN_NOTE_MS = 2400;

export interface Night2Report {
  readonly collected: readonly Night2EndingId[];
  readonly cleared: boolean;
  readonly usedMs: number;
}

export interface Night2Options {
  readonly skin: Skin;
  readonly locale?: Locale;
  /** 一页一台收音机（WO-10C），由入口创建；不传则没有背景音。 */
  readonly bgm?: BgmPlayer;
  /** 扬声器开局是否静音（存档，WO-12；两夜共用）。 */
  readonly muted?: boolean;
  /** 拨了语言拨钮、氛围拨杆，开关了收音机或扬声器时调用，由入口写进存档（WO-10C / WO-12 / WO-13）。 */
  onPrefs?(prefs: { readonly locale: Locale; readonly skin: Skin; readonly music: boolean; readonly muted: boolean }): void;
  /** 档案柜里已有的第二夜结局（存档）。 */
  readonly collected?: readonly Night2EndingId[];
  /** 出事入柜、交班时调用，由入口写进存档。 */
  onSave?(report: Night2Report): void;
  /** 「回主控大厅」确认后调用；不传则不显示这个按钮。 */
  onExit?(): void;
  /** 开局先做 8 台测试柜校准（WO-14），默认开；传 false 直接进正式巡检。 */
  readonly calibration?: boolean;
}

export interface Night2Handle {
  readonly root: HTMLElement;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, testid?: string): HTMLButtonElement {
  const b = el('button', className);
  b.type = 'button';
  if (testid) b.dataset.testid = testid;
  return b;
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function mountNight2(host: HTMLElement, initial: Night2State, options: Night2Options): Night2Handle {
  // WO-14：一张全新的正式巡检现场，开机字幕后先做 8 台测试柜校准
  const calibrateFirst =
    options.calibration !== false && initial.phase === 'patrol' && initial.status === 'searching' && !hasLiveNight2(initial, 0);
  let s = calibrateFirst ? startCalibration(initial.seed) : initial;
  /** 语言（WO-10C）与氛围（WO-13）都可以在值班中途拨，现场原样保留。 */
  const ctx: { locale: Locale; skin: Skin } = { locale: options.locale ?? 'zh-CN', skin: options.skin };
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, ctx, params);
  const knockAt = knockCabinet(s.seed);

  let clampK = clampAfter(s, null);
  let selectedRow: number | null = null;
  let collected: readonly Night2EndingId[] = [...(options.collected ?? [])];
  let deaths = 0;
  let ending: { id: Night2EndingId; at: number; filing: 'new' | 'again' } | null = null;
  let remark: CartRemark | null = cartRemark(null, s);
  let cartRunning = false;
  let cartTimer = 0;
  let overruleUntil = 0;
  let booted = false;
  /** 交班演出：柜门弹开、工牌翻过来、打印机吐纸（WO-12）。 */
  let cabinetOpen = false;
  let badgeFlipped = false;
  let printed = false;
  let showTimers: number[] = [];
  /** WO-14：拔电源护盖、巡检车出发前的现场（叫停用）、自检通过的过场、桌面翻守则暂停、重开校准的二次确认。 */
  let coverOpen = false;
  let cartStart: Night2State | null = null;
  let calPassing = false;
  let bookHold = false;
  let replayConfirm = false;
  let replayTimer = 0;
  let quietTurn = false;
  const narrowMq = typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY) : null;
  const narrow = (): boolean => narrowMq?.matches ?? false;

  const root = el('div', 's0 n2');
  root.dataset.skin = ctx.skin;
  root.dataset.night = '2';
  root.append(el('div', 'crt-layer crt-scan'), el('div', 'crt-layer crt-vignette'));

  // ── 顶部状态条 ──
  const bar = el('header', 'bar');
  const plate = el('div', 'plate');
  const plateName = el('strong', 'plate-name');
  const plateShift = el('span', 'plate-shift');
  plate.append(plateName, plateShift);

  const archive = button('archive n2-archive', 'n2-archive');
  archive.setAttribute('aria-haspopup', 'dialog');
  archive.setAttribute('aria-controls', 'n2-wall');
  const archiveText = el('span', 'archive-text');
  archiveText.setAttribute('aria-live', 'polite');
  const lamps = el('span', 'archive-lamps');
  lamps.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < NIGHT2_ENDING_IDS.length; i++) lamps.append(el('i'));
  archive.append(archiveText, lamps);

  const cooling = el('div', 'oxygen n2-cooling');
  cooling.dataset.testid = 'n2-cooling';
  const coolLabel = el('span', 'oxygen-label');
  const coolClock = el('span', 'oxygen-clock');
  const coolMeter = el('span', 'oxygen-meter');
  const coolFill = el('i');
  coolMeter.append(coolFill);
  const coolState = el('span', 'oxygen-state');
  cooling.append(coolLabel, coolClock, coolMeter, coolState);

  const exit = button('exit', 'exit');
  exit.hidden = !options.onExit;
  const lang = createLangSwitch();
  const music = createMusicButton();
  const bgm = options.bgm;
  music.node.hidden = !bgm;
  const speaker = button('speaker', 'speaker');
  // 氛围拨杆（WO-13）：和第一夜同一只，左右两档刻着两种夜晚的名字
  const skinSwitch = button('skin-switch', 'skin-switch');
  skinSwitch.setAttribute('role', 'switch');
  const skinLabel = el('span', 'skin-label');
  const skinTrack = el('span', 'skin-track');
  const skinOpts = SKINS.map((id) => {
    const opt = el('span', 'skin-opt');
    opt.dataset.skin = id;
    return opt;
  });
  const skinKnob = el('i', 'skin-knob');
  skinKnob.setAttribute('aria-hidden', 'true');
  skinTrack.append(...skinOpts, skinKnob);
  skinSwitch.append(skinLabel, skinTrack);
  const tools = el('div', 'bar-tools');
  tools.append(skinSwitch, lang.node, music.node, speaker, exit);
  bar.append(plate, archive, cooling, tools);

  // 切换后滑出的小纸条（读屏同步播报，不挡按钮）
  const skinNote = el('p', 'skin-note');
  skinNote.dataset.testid = 'skin-note';
  skinNote.setAttribute('role', 'status');
  skinNote.hidden = true;

  // ── 三块台面 ──
  const desk = el('main', 'n2-desk');
  const bays = el('div', 'n2-bays');
  const panel = (id: string): [HTMLElement, HTMLElement, HTMLElement] => {
    const card = el('section', 'bay n2-bay');
    card.dataset.bay = id;
    const head = el('header', 'bay-head');
    const lamp = el('span', 'bay-lamp');
    lamp.setAttribute('aria-hidden', 'true');
    const h = el('h2', 'bay-title');
    head.append(lamp, h);
    const inner = el('div', 'n2-screen');
    card.append(head, inner);
    bays.append(card);
    return [card, h, inner];
  };

  // 灯阵
  const [matrixCard, matrixTitle, matrixInner] = panel('matrix');
  const litLine = el('p', 'n2-lit');
  litLine.dataset.testid = 'n2-lit';
  const grid = el('div', 'n2-grid');
  grid.dataset.testid = 'n2-matrix';
  grid.setAttribute('role', 'img');
  // WO-14：灯阵左侧行首号标尺 + 悬停 #编号气泡
  const gridWrap = el('div', 'n2-grid-wrap');
  const ruler = el('div', 'n2-ruler');
  ruler.setAttribute('aria-hidden', 'true');
  const tip = el('span', 'n2-tip');
  tip.setAttribute('aria-hidden', 'true');
  tip.hidden = true;
  gridWrap.append(ruler, grid, tip);
  const gridHint = el('p', 'n2-grid-hint');
  const cells: HTMLElement[] = [];
  const cellCache: string[] = [];
  /** 按当前阶段重建灯阵（校准 8 台 2 × 4、带编号；正式巡检 1024 台 32 × 32、带行首标尺）。 */
  function buildGrid(): void {
    const cal = s.phase === 'calibration';
    const cols = cal ? NIGHT2_CALIBRATION_COLS : NIGHT2_GRID;
    grid.dataset.phase = s.phase;
    gridWrap.dataset.phase = s.phase;
    grid.style.setProperty('--cols', String(cols));
    cells.length = 0;
    cellCache.length = 0;
    const nodes: HTMLElement[] = [];
    for (let n = 1; n <= s.size; n++) {
      const c = el('i', 'n2-cell');
      c.dataset.n = String(n);
      if (cal) c.textContent = String(n);
      cells.push(c);
      cellCache.push('');
      nodes.push(c);
    }
    grid.replaceChildren(...nodes);
    const rows = rulerLabels(s.size, cols);
    ruler.style.setProperty('--rows', String(rows.length));
    ruler.replaceChildren(...(cal ? [] : rows.map((n) => el('span', 'n2-ruler-no', String(n)))));
    ruler.hidden = cal;
    tip.hidden = true;
  }
  buildGrid();
  const nameplate = el('p', 'n2-nameplate');
  // 交班后柜门自己弹开（WO-12）
  const cabinet = el('div', 'n2-cabinet');
  cabinet.dataset.testid = 'n2-cabinet';
  cabinet.hidden = true;
  const cabinetTitle = el('p', 'n2-cabinet-title');
  const cabinetOpenLine = el('p', 'n2-cabinet-open');
  const tape = el('div', 'n2-tape');
  tape.setAttribute('aria-hidden', 'true');
  const tapeSeed = String(s.seed)
    .split('')
    .reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
  for (let i = 0; i < 36; i++) {
    const hole = el('i');
    // 孔位只是装饰：由种子决定的一串孔，不编码任何东西（纸带上写了什么留给第三夜）
    if (((Math.imul(i + 1, 2654435761) ^ tapeSeed) >>> 0) % 5 < 2) hole.className = 'on';
    tape.append(hole);
  }
  const tapeLine = el('p', 'n2-tape-line');
  const badge = button('n2-badge', 'n2-badge');
  badge.dataset.flipped = 'false';
  const badgeFront = el('span', 'n2-badge-face n2-badge-front');
  const badgeBack = el('span', 'n2-badge-face n2-badge-back');
  badge.append(badgeFront, badgeBack);
  const badgeLine = el('p', 'n2-badge-line');
  const keepLine = el('p', 'n2-cabinet-keep');
  cabinet.append(cabinetTitle, cabinetOpenLine, tape, tapeLine, badgeLine, badge, keepLine);
  matrixInner.append(litLine, gridWrap, gridHint, nameplate, cabinet);

  // 仪表台
  const [gaugeCard, gaugeTitle, gaugeInner] = panel('gauge');
  // WO-14：常驻步骤条
  const stepBar = el('p', 'n2-stepbar');
  stepBar.dataset.testid = 'n2-step';
  const clampBox = el('div', 'n2-clamp');
  const clampAt = el('p', 'n2-clamp-at');
  clampAt.dataset.testid = 'n2-clamp-at';
  const counts = el('p', 'n2-counts');
  const countLeft = el('span', 'n2-count-left');
  const countRight = el('span', 'n2-count-right');
  const countMid = el('span', 'n2-count-mid');
  countMid.dataset.testid = 'n2-centered';
  counts.append(countLeft, countMid, countRight);
  const slider = el('input', 'n2-slider');
  slider.type = 'range';
  slider.step = '1';
  slider.dataset.testid = 'n2-clamp';
  const nudgeRow = el('div', 'n2-nudges');
  const nudges = NUDGES.map((d) => {
    const b = button('n2-nudge');
    b.dataset.delta = String(d);
    b.textContent = d > 0 ? `+${d}` : String(d);
    nudgeRow.append(b);
    return b;
  });
  const probeRow = el('div', 'n2-probe-row');
  const probeBtn = button('n2-probe', 'n2-probe');
  const budget = el('div', 'n2-budget');
  budget.dataset.testid = 'n2-budget';
  const budgetText = el('span', 'n2-budget-text');
  const budgetTicks = el('span', 'n2-ticks');
  budgetTicks.setAttribute('aria-hidden', 'true');
  function buildTicks(): void {
    budgetTicks.replaceChildren(...Array.from({ length: s.budget }, () => el('i')));
  }
  buildTicks();
  budget.append(budgetText, budgetTicks);
  probeRow.append(probeBtn, budget);
  clampBox.append(clampAt, counts, slider, nudgeRow, probeRow);

  const meter = el('div', 'n2-meter');
  const meterTitle = el('p', 'n2-meter-title');
  const reading = el('p', 'n2-reading');
  reading.dataset.testid = 'n2-reading';
  reading.setAttribute('aria-live', 'polite');
  const figures = el('p', 'n2-figures');
  meter.append(meterTitle, reading, figures);
  const offNote = el('p', 'n2-offcenter');
  offNote.dataset.testid = 'n2-offcenter';

  const levers = el('div', 'n2-levers');
  const sealLeft = button('n2-lever', 'n2-seal-left');
  sealLeft.dataset.side = 'left';
  const sealRight = button('n2-lever', 'n2-seal-right');
  sealRight.dataset.side = 'right';
  levers.append(sealLeft, sealRight);

  const noticeBox = el('div', 'n2-notice-box');
  const notice = el('p', 'n2-notice');
  notice.dataset.testid = 'n2-notice';
  notice.setAttribute('role', 'status');
  const noticeBook = button('n2-notice-book', 'n2-notice-book');
  noticeBox.append(notice, noticeBook);
  const overrule = el('p', 'n2-overrule');
  overrule.dataset.testid = 'n2-overrule';
  const cleared = el('p', 'n2-cleared');
  cleared.dataset.testid = 'n2-cleared';
  // WO-14：钳数不够时的琥珀色预警条 +「回退至夹偏前」
  const warnBox = el('div', 'n2-warn');
  warnBox.dataset.testid = 'n2-warn';
  warnBox.setAttribute('role', 'alert');
  const warnText = el('p', 'n2-warn-text');
  const warnBtn = button('n2-warn-go', 'n2-warn-rewind');
  warnBox.append(warnText, warnBtn);

  const plugBox = el('div', 'n2-plug-box');
  const plugCover = el('span', 'n2-plug-cover');
  plugCover.setAttribute('aria-hidden', 'true');
  const plug = button('n2-plug', 'n2-plug');
  const plugArmed = el('p', 'n2-plug-armed');
  plugArmed.dataset.testid = 'n2-plug-armed';
  plugArmed.setAttribute('role', 'status');
  plugBox.append(plugArmed, plugCover, plug);
  gaugeInner.append(stepBar, clampBox, meter, offNote, levers, noticeBox, warnBox, overrule, cleared, plugBox);

  // 记录台
  const [recordCard, recordTitle, recordInner] = panel('record');
  const logBox = el('div', 'n2-log');
  const logTitle = el('h3', 'n2-log-title');
  const logList = el('ol', 'n2-rows');
  logList.dataset.testid = 'n2-log';
  const logEmpty = el('p', 'n2-log-empty');
  const wasted = el('p', 'n2-wasted');
  wasted.dataset.testid = 'n2-wasted';
  const presentRow = el('div', 'n2-present-row');
  const present = button('objection n2-present', 'n2-present');
  const presentHint = el('p', 'n2-present-hint');
  presentHint.dataset.testid = 'n2-present-hint';
  presentRow.append(present, presentHint);
  logBox.append(logTitle, logEmpty, logList, wasted, presentRow);

  const cart = el('div', 'n2-cart');
  const cartName = el('p', 'n2-cart-name');
  const cartLine = el('p', 'n2-cart-line');
  cartLine.dataset.testid = 'n2-remark';
  cartLine.setAttribute('aria-live', 'polite');
  const cartBtn = button('n2-cart-go', 'n2-cart');
  cart.append(cartName, cartLine, cartBtn);

  const knock = el('div', 'n2-knock');
  knock.dataset.testid = 'n2-knock';
  const knockLine = el('p', 'n2-knock-line');
  const knockBtn = button('n2-knock-go', 'n2-knock-go');
  knock.append(knockLine, knockBtn);
  recordInner.append(logBox, cart, knock);

  // WO-14：校准阶段顶部的 019 便利贴 + 右上角「老值班员跳过自检」
  const calNote = el('div', 'n2-calnote');
  calNote.dataset.testid = 'n2-calnote';
  const calHead = el('div', 'n2-calnote-head');
  const calTitle = el('p', 'n2-calnote-title');
  const calSkip = button('n2-cal-skip', 'n2-cal-skip');
  calHead.append(calTitle, calSkip);
  const calText = el('p', 'n2-calnote-text');
  calText.setAttribute('aria-live', 'polite');
  calNote.append(calHead, calText);
  bays.prepend(calNote);

  // 交接班打印机（WO-12，与第一夜同一台）
  const printer = el('div', 'printer n2-printer');
  printer.hidden = true;
  const slipNote = el('p', 'printer-note');
  const slip = button('printer-slip', 'printer-slip');
  slip.setAttribute('aria-haspopup', 'dialog');
  printer.append(slipNote, slip);
  bays.append(printer);

  // 守则夹 #02（WO-11）
  const folder = mountFolder({
    pages: NIGHT2_RULEBOOK,
    testid: 'rulebook',
    handleKey: 'rb2.handle',
    context: () => ({
      locale: ctx.locale,
      skin: ctx.skin,
      // 校准阶段不往登记表上记；满分交班时签退栏盖章（WO-14）
      patrol:
        s.phase === 'patrol'
          ? { probes: s.probes, seals: s.sealedLog.length, cleared: s.status === 'cleared', perfect: isPerfectShift(s) }
          : undefined,
    }),
    t,
    onTurn: () => {
      if (!quietTurn) sound('page');
      queueMicrotask(paintFolderExtras);
    },
  });
  // WO-14：守则夹 4 枚索引贴（顶部一排） + 第 3 页「重开 8 台试手校准」
  const folderBody = folder.node.querySelector<HTMLElement>('.folder-body') ?? folder.node;
  const folderPaper = folder.node.querySelector<HTMLElement>('.paper');
  const tabs = el('nav', 'n2-tabs');
  tabs.dataset.testid = 'n2-tabs';
  const tabButtons = NIGHT2_TABS.map((tab) => {
    const b = button('n2-tab', `n2-tab-${tab.page}`);
    b.dataset.page = tab.page;
    b.addEventListener('click', () => turnFolderTo(tab.page, false));
    tabs.append(b);
    return b;
  });
  const replay = button('n2-replay', 'n2-replay');
  // 重开校准放在索引贴下面、纸页上面：放到页码条下面会把折角顶到「下一页」上，挡住点击
  folderBody.prepend(tabs, replay);
  desk.classList.add('has-folder');
  desk.append(bays, folder.scrim, folder.node);

  // ── 开机字幕 ──
  const boot = el('div', 'boot');
  boot.setAttribute('aria-hidden', 'true');
  const bootLines = (['n2.boot.1', 'n2.boot.2', 'n2.boot.3'] as const).map((k, i) => {
    const line = el('p', 'boot-line', t(k));
    line.style.setProperty('--i', String(i));
    return line;
  });
  boot.append(...bootLines, el('p', 'boot-skip', t('console.boot.skip')));

  // ── 盖章层 ──
  const endingLayer = el('div', 'ending');
  endingLayer.setAttribute('role', 'alert');
  endingLayer.dataset.testid = 'ending';
  const endingStamp = el('p', 'ending-stamp');
  const endingCaption = el('p', 'ending-caption');
  const endingFiled = el('p', 'ending-filed');
  const endingRewind = el('p', 'ending-rewind');
  endingLayer.append(endingStamp, endingCaption, endingFiled, endingRewind);

  // ── 档案柜 · B3（WO-12）──
  const wall = el('div', 'wall');
  wall.hidden = true;
  wall.id = 'n2-wall';
  wall.dataset.testid = 'wall';
  wall.setAttribute('role', 'dialog');
  wall.setAttribute('aria-modal', 'true');
  const wallPanel = el('div', 'wall-panel');
  const wallHead = el('header', 'wall-head');
  const wallTitle = el('h2', 'wall-title');
  wallTitle.id = 'n2-wall-title';
  wall.setAttribute('aria-labelledby', wallTitle.id);
  const wallSub = el('p', 'wall-sub');
  const wallClock = el('p', 'wall-clock');
  const wallClose = button('wall-close');
  wallHead.append(wallTitle, wallSub, wallClock, wallClose);
  const wallGrid = el('ol', 'wall-grid');
  const wallCards = NIGHT2_ENDING_IDS.map((id) => {
    const card = el('li', 'wall-card');
    card.dataset.ending = id;
    card.append(el('span', 'wall-no', `#${id}`), el('p', 'wall-stamp'), el('p', 'wall-caption'));
    wallGrid.append(card);
    return card;
  });
  wallPanel.append(wallHead, wallGrid);
  wall.append(wallPanel);

  // ── 《异常复盘档案 #02》（WO-12）──
  const debrief = el('div', 'debrief');
  debrief.hidden = true;
  debrief.dataset.testid = 'debrief';
  debrief.setAttribute('role', 'dialog');
  debrief.setAttribute('aria-modal', 'true');

  root.append(bar, skinNote, desk, endingLayer, wall, debrief, boot);
  host.replaceChildren(root);

  // ── 声音（WO-12）──
  const deck = createSoundDeck();
  if (options.muted) deck.setMuted(true);
  function sound(cue: CueId): void {
    root.dataset.cue = cue;
    deck.play(cue);
  }

  // ── 渲染 ──
  function layerOpen(): boolean {
    return !wall.hidden || !debrief.hidden;
  }
  function locked(): boolean {
    return !booted || ending !== null || cartRunning || calPassing || s.status !== 'searching' || layerOpen();
  }

  function paintCells(): void {
    const held = heldRow(s, selectedRow);
    for (let i = 0; i < cells.length; i++) {
      // 交班后最后一盏也熄掉，和交班那句话对上
      const code = s.status === 'cleared' ? 'sealed' : cellCode(cellState(s, i + 1, clampK, knockAt, held));
      if (code !== cellCache[i]) {
        cellCache[i] = code;
        cells[i]!.className = `n2-cell ${code}`;
      }
    }
  }

  function pause(): CoolingPause {
    return coolingPause({
      booted,
      phase: s.phase,
      clockStarted: s.clockStarted,
      narrow: narrow(),
      folderOpen: folder.isOpen(),
      bookHold,
    });
  }

  function paintCooling(): void {
    const ratio = s.coolingTotalMs > 0 ? s.coolingMs / s.coolingTotalMs : 0;
    const low = booted && s.status !== 'cleared' && ratio < LOW_COOLING_RATIO;
    const why = s.status === 'cleared' ? null : pause();
    coolLabel.textContent = t('n2.cooling');
    coolClock.textContent = formatClock(s.coolingMs);
    coolFill.style.width = `${Math.round(ratio * 100)}%`;
    cooling.dataset.low = String(low);
    cooling.dataset.safe = String(s.status === 'cleared');
    cooling.dataset.pause = why ?? 'none';
    coolState.textContent = t(
      s.status === 'cleared'
        ? 'n2.cooling.safe'
        : why === 'idle'
          ? 'n2.cooling.idle'
          : why === 'book'
            ? 'n2.cooling.book'
            : low
              ? 'n2.cooling.low'
              : 'n2.cooling.running',
    );
  }

  let logSig = '';
  function paintLog(): void {
    const sig = [ctx.skin, ctx.locale, s.phase, s.sealedLog.length, s.struck.length, selectedRow, locked(), s.wastedProbe, s.pending?.index ?? -1].join('|');
    if (sig === logSig) return;
    logSig = sig;
    logTitle.textContent = t('n2.log.title');
    logEmpty.textContent = t('n2.log.empty');
    logEmpty.hidden = s.sealedLog.length > 0;
    const items: HTMLElement[] = [];
    s.sealedLog.forEach((row, i) => {
      const li = el('li', 'n2-row-item');
      const b = button('n2-row', 'n2-row');
      b.dataset.row = String(i);
      b.dataset.from = String(row.from);
      b.dataset.to = String(row.to);
      b.setAttribute('aria-pressed', String(selectedRow === i));
      b.disabled = locked();
      b.append(el('span', 'n2-row-no', `#${i + 1}`), ` ${t('n2.log.row', { from: row.from, to: row.to, probe: row.probe })}`);
      b.addEventListener('click', () => {
        if (locked()) return;
        selectedRow = selectedRow === i ? null : i;
        paint();
      });
      li.append(b);
      for (const hit of s.struck.filter((x) => x.row === i)) {
        const strike = el('p', 'n2-struck');
        strike.append(el('del', 'ink-strike', t('n2.log.struck', { from: hit.reading.from, to: hit.reading.to })));
        li.append(strike);
      }
      items.push(li);
    });
    logList.replaceChildren(...items);
    wasted.hidden = s.wastedProbe === null;
    wasted.textContent = s.wastedProbe === null ? '' : t('n2.log.wasted', { n: s.wastedProbe });
    present.textContent = t('n2.present');
    present.disabled = locked();
    present.dataset.ready = String(presentReady(s, selectedRow));
    const held = heldRow(s, selectedRow);
    presentHint.textContent = held ? t('n2.present.held', { from: held.from, to: held.to }) : t('n2.present.pick');
    presentHint.dataset.held = String(held !== null);
  }

  function paint(): void {
    const n = litCount(s);
    root.dataset.lo = String(s.lo);
    root.dataset.hi = String(s.hi);
    root.dataset.probes = String(s.probes);
    root.dataset.status = s.status;
    root.dataset.cart = cartRunning ? 'running' : 'idle';
    root.dataset.knocked = String(s.knocked);
    root.dataset.booted = String(booted);
    root.dataset.phase = s.phase;
    root.dataset.locale = ctx.locale;
    root.lang = ctx.locale;
    paintTools();
    bootLines.forEach((line, i) => (line.textContent = t(`n2.boot.${i + 1}` as TextKey)));
    plateName.textContent = t('n2.plate');
    plateShift.textContent = t('n2.shift');
    archiveText.textContent = t('n2.archive', { count: collected.length, total: NIGHT2_ENDING_IDS.length });
    archive.setAttribute('aria-label', `${t('wall.open')} · ${archiveText.textContent}`);
    archive.setAttribute('aria-disabled', String(!booted || ending !== null));
    [...lamps.children].forEach((lamp, i) => lamp.classList.toggle('lit', i < collected.length));
    paintCooling();
    paintExit();

    const cal = s.phase === 'calibration';
    matrixTitle.textContent = t(cal ? 'n2.cal.matrix' : 'n2.bay.matrix');
    gaugeTitle.textContent = t('n2.bay.gauge');
    recordTitle.textContent = t('n2.bay.log');
    matrixCard.dataset.state = s.status === 'cleared' ? 'solved' : 'live';
    gaugeCard.dataset.state = s.pending ? 'live' : s.status === 'cleared' ? 'solved' : 'live';
    recordCard.dataset.state = s.knocked && s.status === 'searching' ? 'live' : s.status === 'cleared' ? 'solved' : 'live';

    litLine.textContent = s.status === 'cleared' ? t('n2.lit.done', { lo: s.lo }) : n === 1 ? t('n2.lit.one', { lo: s.lo }) : t('n2.lit', { count: n, lo: s.lo, hi: s.hi });
    grid.setAttribute('aria-label', t('n2.matrix.label', { count: n, lo: s.lo, hi: s.hi }));
    nameplate.textContent = t('n2.nameplate');
    nameplate.hidden = cal;
    gridHint.textContent = t('n2.grid.hint');
    gridHint.hidden = s.status !== 'searching' || litCount(s) < 2;
    grid.dataset.armed = String(s.pending !== null);
    paintCells();

    // 步骤条与校准便利贴（WO-14）
    stepBar.hidden = s.status !== 'searching';
    const stepNo = night2Step(s);
    stepBar.dataset.step = String(stepNo);
    stepBar.textContent = t(`n2.step.${stepNo}` as TextKey);
    calNote.hidden = !cal;
    if (cal) {
      const cue = calibrationCue(s);
      calNote.dataset.cue = cue;
      calTitle.textContent = t('n2.cal.title');
      calText.textContent = t(cue === 'passed' ? 'n2.cal.passed' : (`n2.cal.${cue}` as TextKey));
      calSkip.textContent = t('n2.cal.skip');
      calSkip.disabled = !booted || calPassing || ending !== null || layerOpen();
    }

    // 钳子
    const k = clampK;
    const sliderLive = !locked() && k !== null && !s.pending;
    if (k !== null) {
      const { left, right } = clampCounts(s, k);
      clampAt.textContent = t('n2.clamp.at', { k });
      countLeft.textContent = t('n2.clamp.left', { n: left });
      countRight.textContent = t('n2.clamp.right', { n: right });
      // 正中对齐：左右台数相等（奇数段相差 1 台也算正中）时标牌亮绿。只是明牌反馈，没有「一键居中」
      const centered = isBalanced(s, k);
      counts.dataset.centered = String(centered);
      countMid.textContent = centered ? `· ${t('n2.clamp.centered')}` : '';
      countMid.hidden = !centered;
      slider.min = String(s.lo);
      slider.max = String(Math.max(s.lo, s.hi - 1));
      slider.value = String(k);
    } else {
      clampAt.textContent = t('n2.clamp.none');
      countLeft.textContent = '';
      countRight.textContent = '';
      countMid.textContent = '';
      counts.dataset.centered = 'false';
    }
    counts.hidden = k === null;
    slider.hidden = k === null;
    nudgeRow.hidden = k === null;
    slider.disabled = !sliderLive;
    slider.setAttribute('aria-label', t('n2.clamp.slider'));
    nudges.forEach((b) => {
      b.disabled = !sliderLive;
      b.setAttribute('aria-label', t('n2.clamp.step', { n: b.dataset.delta! }));
    });
    probeBtn.textContent = t('n2.probe');
    probeBtn.disabled = locked();
    if (budgetTicks.children.length !== s.budget) buildTicks();
    budgetText.textContent = t('n2.probes', { used: s.probes, limit: s.budget });
    [...budgetTicks.children].forEach((tick, i) => tick.classList.toggle('used', i < s.probes));
    budget.dataset.used = String(s.probes);

    // 温度表：一律照引擎给的 from–to 显示
    meterTitle.textContent = t('n2.gauge.title');
    const r = s.pending;
    if (r) {
      reading.textContent = t(r.verdict === 'hot' ? 'n2.reading.hot' : 'n2.reading.normal', { from: r.from, to: r.to });
      reading.dataset.from = String(r.from);
      reading.dataset.to = String(r.to);
      reading.dataset.verdict = r.verdict;
      figures.textContent = t('n2.reading.figures', { celsius: r.celsius.toFixed(1), load: r.load });
    } else {
      reading.textContent = t('n2.reading.none');
      delete reading.dataset.from;
      delete reading.dataset.to;
      delete reading.dataset.verdict;
      figures.textContent = '';
    }
    meter.dataset.verdict = r ? r.verdict : 'none';

    // 夹偏注记（WO-14）：只说发生了什么，不扣分、不拦人
    const off = s.status === 'searching' && !cal ? offCenterNote(s) : null;
    offNote.hidden = off === null;
    offNote.textContent = off === null ? '' : off <= 1 ? t('n2.offcenter.first') : t('n2.offcenter.more', { n: off });

    // 闸刀：读数挂着时写出各自封存哪一段（这是钳位推出的明牌，不是读数真假）
    if (r) {
      sealLeft.textContent = t('n2.seal.left', { from: s.lo, to: r.k });
      sealRight.textContent = t('n2.seal.right', { from: r.k + 1, to: s.hi });
    } else {
      sealLeft.textContent = t('n2.seal.leftIdle');
      sealRight.textContent = t('n2.seal.rightIdle');
    }
    // 校准：第 1 钳之前闸刀不解锁；第 1 次封存只亮正确的那一只（WO-14）
    const guide = guidedLever(s);
    const calFirstClamp = cal && s.probes === 0 && !r;
    sealLeft.disabled = locked() || calFirstClamp || guide === 'right';
    sealRight.disabled = locked() || calFirstClamp || guide === 'left';
    sealLeft.dataset.guide = String(guide === 'left');
    sealRight.dataset.guide = String(guide === 'right');
    levers.dataset.armed = String(r !== null);

    notice.textContent = s.notice ? t(noticeKey(s.notice)) : '';
    notice.hidden = s.notice === null;
    const bookPage = s.notice ? noticePage(s.notice) : null;
    const bookIndex = bookPage ? NIGHT2_RULEBOOK.findIndex((p) => p.id === bookPage) : -1;
    noticeBook.hidden = bookIndex < 0;
    noticeBook.dataset.page = bookPage ?? '';
    noticeBook.textContent = bookIndex < 0 ? '' : t('n2.notice.book', { page: bookIndex + 1 });
    noticeBox.hidden = s.notice === null;
    const showOverrule = performance.now() < overruleUntil && s.status === 'searching';
    overrule.hidden = !showOverrule;
    overrule.textContent = t('n2.overrule');
    cleared.hidden = s.status !== 'cleared' || cal;
    cleared.textContent = t('n2.cleared');
    // 真护盖（WO-14）：合着时按钮写「掀开护盖」，掀开后才是「拔电源」
    plugBox.dataset.cover = coverOpen ? 'open' : 'shut';
    plug.textContent = t(coverOpen ? 'n2.plug' : 'n2.plug.open');
    plug.dataset.cover = coverOpen ? 'open' : 'shut';
    plug.disabled = locked() || (cal && s.sealedLog.length === 0);
    plugCover.textContent = t('n2.plug.cover');
    plugArmed.hidden = !coverOpen;
    plugArmed.textContent = coverOpen ? t('n2.plug.armed') : '';

    // 钳数不够的预警（WO-14）
    const short = showShortWarning(s) && ending === null;
    warnBox.hidden = !short;
    warnText.textContent = t('n2.warn.short', { over: s.budget + 1 });
    warnBtn.textContent = t('n2.warn.rewind');
    warnBtn.disabled = locked();

    paintLog();

    cartName.textContent = t('n2.cart.name');
    cartLine.textContent = remark ? t(remarkKey(remark)) : '';
    cartLine.dataset.remark = remark ?? 'none';
    cart.hidden = cal; // 校准阶段没有巡检车
    presentRow.hidden = cal;
    cartBtn.textContent = t(cartRunning ? 'n2.cart.stop' : 'n2.cart.go');
    cartBtn.dataset.running = String(cartRunning);
    // 巡检车跑起来以后，「叫停巡检车」一直能按
    cartBtn.disabled = cartRunning ? ending !== null : locked();

    knock.hidden = !s.knocked;
    knockLine.textContent = t('n2.knock.line');
    knockBtn.textContent = t('n2.knock.go');
    knockBtn.disabled = locked();

    paintCabinet();
    paintSpeaker();
    if (!wall.hidden) paintWall();
    deck.setFan(fanLevel(s, booted, ending !== null));
    folder.paint(0);
    paintFolderExtras();
  }

  /** 索引贴的字、当前页高亮；第 3 页才露出「重开 8 台试手校准」。 */
  function paintFolderExtras(): void {
    const page = folderPaper?.dataset.pageId ?? '';
    tabs.setAttribute('aria-label', t('n2.tabs'));
    NIGHT2_TABS.forEach((tab, i) => {
      const b = tabButtons[i]!;
      b.textContent = t(tab.key);
      b.setAttribute('aria-current', String(tab.page === page));
    });
    replay.hidden = page !== 'seal' || s.phase === 'calibration' || s.status === 'cleared';
    replay.textContent = t(replayConfirm ? 'n2.cal.replay.confirm' : 'n2.cal.replay');
    replay.dataset.confirm = String(replayConfirm);
    replay.disabled = locked();
  }

  /** 把守则翻到某一页：quiet 时不出翻页声；抽屉原来合着就还合着（只换页）。 */
  function turnFolderTo(page: string, quiet: boolean): void {
    const wasOpen = folder.isOpen();
    quietTurn = quiet;
    folder.openAt(page);
    quietTurn = false;
    if (!wasOpen && (quiet || !narrow())) folder.setOpen(false);
    paintFolderExtras();
  }

  function paintCabinet(): void {
    cabinet.hidden = !cabinetOpen;
    root.dataset.cabinet = cabinetOpen ? 'open' : 'shut';
    cabinetTitle.textContent = t('n2.cabinet.title', { n: s.lo });
    cabinetOpenLine.textContent = t('n2.cabinet.open', { n: s.lo });
    tapeLine.textContent = t('n2.cabinet.tape');
    badgeLine.textContent = t('n2.cabinet.badge');
    badge.dataset.flipped = String(badgeFlipped);
    badge.setAttribute('aria-pressed', String(badgeFlipped));
    badgeFront.textContent = badgeFlipped ? '' : `019 · ${t('n2.cabinet.flip')}`;
    badgeBack.textContent = badgeFlipped ? t('n2.cabinet.back') : '';
    badge.setAttribute('aria-label', badgeFlipped ? t('n2.cabinet.back') : t('n2.cabinet.flip'));
    keepLine.textContent = t('n2.cabinet.keep');
    printer.hidden = !printed;
    slipNote.textContent = t('printer.slip');
    slip.textContent = t('n2.printer.take');
  }

  function paintWall(): void {
    wallTitle.textContent = t('n2.wall.title');
    wallSub.textContent = t('wall.sub');
    wallClock.textContent = t('n2.wall.cooling', { clock: formatClock(s.coolingMs) });
    wallClose.textContent = t('wall.close');
    night2Wall(collected).forEach((slot, i) => {
      const card = wallCards[i]!;
      card.dataset.filed = String(slot.filed);
      const [, stamp, caption] = card.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      stamp.textContent = slot.filed ? t(slot.title) : t('wall.empty');
      caption.textContent = slot.filed ? t(slot.caption, { over: s.budget + 1 }) : '';
      caption.hidden = !slot.filed;
    });
  }

  // ── 盖章层 ──
  let rewindTimer = 0;
  function paintEnding(): void {
    if (ending) {
      window.clearTimeout(rewindTimer);
      root.dataset.ending = ending.id;
      endingLayer.dataset.phase = 'stamp';
      const keys = endingKeys(ending.id);
      endingStamp.textContent = t(keys.title);
      endingCaption.textContent = t(keys.caption, { over: s.budget + 1 });
      endingRewind.textContent = t('ending.rewind');
      endingFiled.dataset.filed = ending.filing;
      endingFiled.textContent =
        ending.filing === 'new'
          ? t('ending.filed.new', { count: collected.length, total: NIGHT2_ENDING_IDS.length })
          : t('ending.filed.again');
    } else if (endingLayer.dataset.phase === 'stamp') {
      endingLayer.dataset.phase = 'rewind';
      rewindTimer = window.setTimeout(() => {
        delete root.dataset.ending;
        delete endingLayer.dataset.phase;
      }, REWIND_DURATION_MS);
    }
  }

  // ── 扬声器（WO-12）──
  function paintSpeaker(): void {
    root.dataset.audio = deck.status;
    speaker.hidden = deck.status === 'none';
    speaker.textContent = t(deck.muted ? 'sound.off' : 'sound.on');
    speaker.setAttribute('aria-pressed', String(!deck.muted));
  }
  speaker.addEventListener('click', () => {
    deck.unlock();
    deck.setMuted(!deck.muted);
    paintSpeaker();
    prefs();
  });

  // ── 档案柜与复盘档案（对话层，WO-12）──
  let opener: HTMLElement | null = null;
  function openLayer(layer: HTMLElement, from: HTMLElement, focus: HTMLElement): void {
    opener = from;
    layer.hidden = false;
    root.dataset.layer = layer === wall ? 'wall' : 'debrief';
    folder.setOpen(false);
    paint();
    paintExit();
    focus.focus({ preventScroll: true });
  }
  function closeLayers(): boolean {
    if (!layerOpen()) return false;
    if (!wall.hidden) sound('drawer');
    wall.hidden = true;
    debrief.hidden = true;
    debrief.replaceChildren(); // 合上就收走：纸页只在打开时存在
    delete root.dataset.layer;
    paint();
    paintExit();
    opener?.focus({ preventScroll: true });
    opener = null;
    return true;
  }
  archive.addEventListener('click', () => {
    if (!booted || ending !== null || layerOpen()) return;
    sound('drawer');
    paintWall();
    openLayer(wall, archive, wallClose);
  });
  wallClose.addEventListener('click', () => closeLayers());
  wall.addEventListener('click', (e) => {
    if (e.target === wall) closeLayers();
  });
  slip.addEventListener('click', () => {
    if (s.status !== 'cleared' || layerOpen()) return;
    sound('printer');
    const doc = renderDebrief02(s, { locale: ctx.locale, skin: ctx.skin, deaths, collected });
    const focus = renderDebriefSheet(debrief, doc, () => closeLayers(), 'n2-debrief-title');
    openLayer(debrief, slip, focus);
  });
  badge.addEventListener('click', () => {
    if (!cabinetOpen || layerOpen()) return;
    badgeFlipped = !badgeFlipped;
    sound('n2.flip');
    paintCabinet();
  });

  // ── 氛围拨杆（WO-13）与语言拨钮、收音机（WO-10C）──
  function toolsLocked(): boolean {
    return night2SkinLocked({ ending: ending !== null, layer: !wall.hidden ? 'wall' : !debrief.hidden ? 'debrief' : null });
  }
  function paintSkinSwitch(): void {
    skinSwitch.setAttribute('aria-checked', String(ctx.skin === 'museum'));
    skinSwitch.dataset.skin = ctx.skin;
    skinSwitch.setAttribute('aria-label', t('ui.skin.switch', { name: t(`ui.skin.${ctx.skin}`) }));
    skinSwitch.setAttribute('aria-disabled', String(toolsLocked()));
    skinLabel.textContent = t('ui.skin.label');
    for (const opt of skinOpts) {
      const id = opt.dataset.skin as Skin;
      opt.textContent = t(`ui.skin.${id}`);
      opt.dataset.on = String(id === ctx.skin);
    }
  }
  let retuneTimer = 0;
  let noteTimer = 0;
  /** 换台闪一下（只改 CRT 层与台面亮度，不改尺寸），再滑出一张纸条。 */
  function retune(note: string): void {
    if (!reducedMotion()) {
      window.clearTimeout(retuneTimer);
      root.classList.remove('retune');
      void root.offsetWidth; // 重新触发动画
      root.classList.add('retune');
      retuneTimer = window.setTimeout(() => root.classList.remove('retune'), RETUNE_MS);
    }
    skinNote.textContent = note;
    skinNote.hidden = false;
    window.clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => (skinNote.hidden = true), SKIN_NOTE_MS);
  }
  skinSwitch.addEventListener('click', () => {
    if (toolsLocked()) return;
    ctx.skin = nextSkin(ctx.skin);
    root.dataset.skin = ctx.skin;
    sound('toggle');
    syncSearchParam('skin', ctx.skin);
    applyDocumentLocale(ctx.locale, t('ui.title'));
    paint(); // 现场 s、钳位、手里那行记录都不动，只换措辞与材质
    retune(t('n2.skin.switched', { name: t(`ui.skin.${ctx.skin}`) }));
    prefs();
  });

  function paintTools(): void {
    paintSkinSwitch();
    lang.paint(ctx.locale, t, toolsLocked());
    if (bgm) {
      bgm.setSkin(ctx.skin);
      bgm.setMood(night2Mood(s, booted, ending !== null));
      music.paint(bgm, t);
      root.dataset.music = bgm.status;
      root.dataset.bgm = bgm.mood;
    }
  }
  function prefs(): void {
    options.onPrefs?.({ locale: ctx.locale, skin: ctx.skin, music: bgm?.enabled ?? true, muted: deck.muted });
  }
  lang.node.addEventListener('click', () => {
    if (toolsLocked()) return;
    ctx.locale = nextLocale(ctx.locale);
    syncSearchParam('lang', ctx.locale);
    applyDocumentLocale(ctx.locale, t('ui.title'));
    paint();
    prefs();
  });
  music.node.addEventListener('click', () => {
    if (!bgm) return;
    bgm.unlock();
    bgm.setEnabled(!bgm.enabled);
    paintTools();
    prefs();
  });
  const unlockAudio = (): void => {
    const deckBefore = deck.status;
    deck.unlock();
    if (deck.status !== deckBefore) {
      paintSpeaker();
      deck.setFan(fanLevel(s, booted, ending !== null));
    }
    if (!bgm) return;
    const before = bgm.status;
    bgm.unlock();
    if (bgm.status !== before) paintTools();
  };
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('keydown', unlockAudio, true);

  // ── 存档与离岗 ──
  function persist(): void {
    options.onSave?.({ collected, cleared: s.status === 'cleared', usedMs: s.coolingTotalMs - s.coolingMs });
  }

  let exitConfirm = false;
  let exitTimer = 0;
  function paintExit(): void {
    exit.textContent = t(exitConfirm ? 'console.exit.confirm' : 'console.exit');
    exit.dataset.confirm = String(exitConfirm);
    exit.setAttribute('aria-disabled', String(ending !== null || layerOpen()));
  }
  exit.addEventListener('click', () => {
    // WO-14：巡检车跑着时也能回大厅（先把它叫停）
    if (!options.onExit || ending !== null || layerOpen()) return;
    if (cartRunning) haltCart();
    if (hasLiveNight2(s, deaths) && !exitConfirm) {
      exitConfirm = true;
      paintExit();
      window.clearTimeout(exitTimer);
      exitTimer = window.setTimeout(() => {
        exitConfirm = false;
        paintExit();
      }, EXIT_CONFIRM_MS);
      return;
    }
    window.clearTimeout(exitTimer);
    persist();
    options.onExit();
  });

  // ── 状态推进 ──
  /** 一步操作（或一次计时）之后的现场。`action` 为真时更新巡检车的话头。 */
  function commit(next: Night2State, action: boolean): void {
    if (next === s) return;
    const prev = s;
    s = next;
    const now = performance.now();
    for (const cue of deriveNight2Cues(prev, next, ctx.skin)) sound(cue);
    if (action) remark = cartRemark(prev, next);
    if (action) coverOpen = false; // 做了任何一步操作，护盖自动合上
    if (next.struck.length > prev.struck.length) overruleUntil = now + OVERRULE_MS;
    if (next.sealedLog !== prev.sealedLog || next.pending === null) selectedRow = null;
    clampK = clampAfter(next, clampK);
    if (next.status === 'fault' && prev.status !== 'fault') {
      const id = night2Ending(next)!;
      const filed = fileNight2Ending(collected, id);
      collected = filed.collected;
      deaths += 1;
      ending = { id, at: now, filing: filed.filing };
      stopCart();
      paintEnding();
      persist();
    }
    if (next.status === 'cleared' && prev.status !== 'cleared' && next.phase === 'calibration') {
      // 自检通过：便利贴写「自检通过」，停一下再切进 1024 台正式巡检
      calPassing = true;
      showTimers.push(
        window.setTimeout(() => {
          calPassing = false;
          enterPatrol(finishCalibration(s), true);
        }, CAL_PASS_MS),
      );
    } else if (next.status === 'cleared' && prev.status !== 'cleared') {
      stopCart();
      persist();
      startClearedShow();
    }
    paint();
  }

  /** 切进正式巡检（WO-14）：换灯阵、换计数表格数，守则翻到第 3 页（做完校准）或第 2 页（跳过）。 */
  function enterPatrol(next: Night2State, fromCalibration: boolean): void {
    s = next;
    clampK = clampAfter(s, null);
    selectedRow = null;
    remark = cartRemark(null, s);
    coverOpen = false;
    replayConfirm = false;
    buildGrid();
    buildTicks();
    turnFolderTo(patrolFolderPage(fromCalibration), true);
    paint();
  }

  /** 重开 8 台试手校准（WO-14）：本班还没下过正式钳时直接重开；有现场时按两次，清掉本班进度。 */
  function replayCalibration(): void {
    if (locked() || s.phase === 'calibration') return;
    if (hasLiveNight2(s, 0) && !replayConfirm) {
      replayConfirm = true;
      window.clearTimeout(replayTimer);
      replayTimer = window.setTimeout(() => {
        replayConfirm = false;
        paintFolderExtras();
      }, EXIT_CONFIRM_MS);
      paintFolderExtras();
      return;
    }
    window.clearTimeout(replayTimer);
    replayConfirm = false;
    s = startCalibration(s.seed);
    clampK = clampAfter(s, null);
    selectedRow = null;
    remark = cartRemark(null, s);
    coverOpen = false;
    buildGrid();
    buildTicks();
    folder.setOpen(false);
    paint();
  }

  /** 交班三拍：风扇停（已在 paint 里）→ 柜门自己弹开 → 打印机吐纸。翻不翻工牌都不挡打印机。 */
  function startClearedShow(): void {
    showTimers.forEach((id) => window.clearTimeout(id));
    showTimers = [
      window.setTimeout(() => {
        cabinetOpen = true;
        sound('n2.cabinet');
        paintCabinet();
      }, CABINET_DELAY_MS),
      window.setTimeout(() => {
        printed = true;
        sound('printer');
        paintCabinet();
        printer.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      }, CABINET_DELAY_MS + PRINTER_DELAY_MS),
    ];
  }

  function stopCart(): void {
    cartRunning = false;
    cartStart = null;
    window.clearTimeout(cartTimer);
  }

  /** 叫停巡检车（WO-14）：它这一趟摸过的钳与封存全部撤回，冷却余量照走。 */
  function haltCart(): void {
    if (!cartRunning) return;
    const start = cartStart;
    stopCart();
    if (start) commit(recallCart(start, s), true);
    else paint();
  }

  function cartTick(): void {
    if (!cartRunning) return;
    const next = cartStep(s);
    const done = next === s || next.status !== 'searching' || next.pending !== null || litCount(next) < 2 || next.notice !== null;
    if (done) {
      cartRunning = false;
      cartStart = null;
    }
    commit(next, true);
    if (!done) cartTimer = window.setTimeout(cartTick, CART_STEP_MS);
    else paint();
  }

  let lastTick = 0;
  function tick(): void {
    const now = performance.now();
    const step = Math.min(MAX_STEP_MS, Math.max(0, now - lastTick));
    lastTick = now;
    if (ending) {
      if (now - ending.at >= BAD_ENDING_DURATION_MS) {
        ending = null;
        paintEnding();
        const back = rewindNight2(s);
        for (const cue of deriveNight2Cues(s, back, ctx.skin)) sound(cue);
        s = back;
        clampK = clampAfter(s, null); // 倒带后钳子同样退回段首（读数挂着时仍停在读数钳位）
        selectedRow = null;
        remark = cartRemark(null, s);
        paint();
      }
      return;
    }
    if (document.hidden) return; // 切到别的页面时暂停冷却
    // WO-14：待机（校准、第 1 钳之前）与翻阅守则时不走字
    const why = pause();
    if (why !== null) {
      if (cooling.dataset.pause !== why) paintCooling();
      if (!overrule.hidden && now >= overruleUntil) paint();
      return;
    }
    const next = tickNight2(s, step);
    if (next.status !== s.status || next.knocked !== s.knocked) {
      commit(next, false); // 出事（冷却归零）或开始敲门：整块重画
      return;
    }
    for (const cue of deriveNight2Cues(s, next, ctx.skin)) sound(cue); // 敲门轮次、冷却告急
    s = next; // 平时只走冷却表，不重建记录台（免得按到一半按钮被换掉）
    paintCooling();
    deck.setFan(fanLevel(s, booted, false));
    if (!wall.hidden) wallClock.textContent = t('n2.wall.cooling', { clock: formatClock(s.coolingMs) });
    if (bgm) {
      bgm.setMood(night2Mood(s, booted, false));
      root.dataset.bgm = bgm.mood;
    }
    if (!overrule.hidden && now >= overruleUntil) paint();
  }

  // ── 交互 ──
  function act(next: Night2State): void {
    if (locked()) return;
    coverOpen = false; // 做了别的操作（含只给提示的拒绝），护盖自动合上
    commit(next, true);
    paint();
  }

  function setClamp(k: number | null): void {
    if (k === null || locked() || s.pending) return;
    if (!isValidClamp(s, k) || k === clampK) return;
    clampK = k;
    coverOpen = false;
    paint();
  }

  slider.addEventListener('input', () => setClamp(Number(slider.value)));
  nudges.forEach((b) =>
    b.addEventListener('click', () => {
      if (clampK === null) return;
      setClamp(stepClamp(s, clampK, Number(b.dataset.delta)));
    }),
  );
  grid.addEventListener('click', (e) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('.n2-cell');
    if (!cell) return;
    const n = Number(cell.dataset.n);
    // 点到最后一台（不能夹）时，夹在它前面一台
    setClamp(isValidClamp(s, n) ? n : n === s.hi ? stepClamp(s, n, 0) : null);
  });
  probeBtn.addEventListener('click', () => act(probe(s, clampK ?? s.lo)));
  const sealSide = (side: ClampSide) => () => act(seal(s, side));
  sealLeft.addEventListener('click', sealSide('left'));
  sealRight.addEventListener('click', sealSide('right'));
  // 真护盖：第 1 下掀开，第 2 下才拔（WO-14）
  plug.addEventListener('click', () => {
    if (locked()) return;
    const step = plugCoverStep(coverOpen, 'plug');
    if (step.pull) {
      act(pullPlug(s));
      return;
    }
    coverOpen = step.coverOpen;
    sound('toggle');
    paint();
  });
  warnBtn.addEventListener('click', () => {
    if (locked()) return;
    const back = rewindToWinnable(s);
    if (back === s) return;
    sound('rewind');
    commit(back, true);
  });
  calSkip.addEventListener('click', () => {
    if (!booted || calPassing || ending !== null || layerOpen() || s.phase !== 'calibration') return;
    sound('toggle');
    enterPatrol(skipCalibration(s), false);
  });
  replay.addEventListener('click', () => replayCalibration());
  // 悬停 / 聚焦闸刀：灯阵上虚线预览将被封存变暗的那一半（WO-14）
  for (const lever of [sealLeft, sealRight]) {
    const show = () => (grid.dataset.preview = lever.dataset.side!);
    const hide = () => delete grid.dataset.preview;
    lever.addEventListener('pointerenter', show);
    lever.addEventListener('focus', show);
    lever.addEventListener('pointerleave', hide);
    lever.addEventListener('blur', hide);
  }
  // 灯阵悬停气泡：#编号
  grid.addEventListener('pointerover', (e) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('.n2-cell');
    if (!cell || e.pointerType === 'touch') return;
    tip.textContent = `#${cell.dataset.n}`;
    // 灯阵外框（.n2-grid-wrap）是定位容器，格子的 offset 就是相对它的
    tip.style.left = `${cell.offsetLeft + cell.offsetWidth / 2}px`;
    tip.style.top = `${cell.offsetTop}px`;
    tip.hidden = false;
  });
  grid.addEventListener('pointerleave', () => (tip.hidden = true));
  // 翻阅守则暂停（桌面）：点守则里的东西 → 暂停；点控制台任何地方 → 恢复
  folder.node.addEventListener(
    'click',
    () => {
      if (narrow() || !booted) return;
      bookHold = true;
      paintCooling();
    },
    true,
  );
  bays.addEventListener(
    'pointerdown',
    () => {
      if (!bookHold) return;
      bookHold = false;
      paintCooling();
    },
    true,
  );
  present.addEventListener('click', () => act(presentSeal(s, selectedRow ?? -1)));
  knockBtn.addEventListener('click', () => act(answerKnock(s)));
  noticeBook.addEventListener('click', () => {
    const page = noticeBook.dataset.page;
    if (page) folder.openAt(page);
  });
  cartBtn.addEventListener('click', () => {
    if (cartRunning) {
      haltCart(); // WO-14：叫停巡检车
      return;
    }
    if (locked()) return;
    if (s.pending || litCount(s) < 2) {
      act(cartStep(s)); // 只会给提示（先处理读数 / 只剩一台）
      return;
    }
    coverOpen = false;
    cartStart = s;
    cartRunning = true;
    paint();
    cartTick();
  });

  function endBoot(): void {
    if (booted) return;
    booted = true;
    boot.classList.add('gone');
    window.setTimeout(() => boot.remove(), 400);
    lastTick = performance.now();
    window.setInterval(tick, TICK_MS);
    paint();
  }
  boot.addEventListener('click', endBoot);
  window.setTimeout(endBoot, reducedMotion() ? BOOT_MS_REDUCED : BOOT_MS);
  document.addEventListener('keydown', (e) => {
    if (!booted) {
      endBoot();
      return;
    }
    if (e.key === 'Escape') {
      if (closeLayers()) return;
      folder.setOpen(false);
      return;
    }
    if (layerOpen()) return; // 档案层开着时，方向键不翻守则
    // 方向键只在守则夹里（或没有任何控件获得焦点时）翻页，不和钳臂滑轨抢
    const focus = document.activeElement;
    const free = !focus || focus === document.body || folder.node.contains(focus);
    if (!free) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (!narrow()) bookHold = true; // 翻守则也算翻阅
      folder.turn(e.key === 'ArrowRight' ? 1 : -1);
      paintCooling();
    }
  });

  paint();
  return { root };
}
