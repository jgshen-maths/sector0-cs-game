/**
 * 第三夜 B4 电报室 · 电报拼接台（WO-16，UI 层）。
 *
 * 只调 `engine/night3.ts` 的动作（`night3Place / Lift / Discard / Patch / Send`、`ringBell`、`pullLever`、`pressKey`、
 * `tickNight3`、`rewindNight3`），不直接碰 `telegraph.ts` 的动作（它们不查通道）。
 *
 * 纪律（规格 §1.4、§1.7、§3；STATE 速查）：玩家看得见的只有段号、共几段、段尾孔数、全文孔数、孔格与附言字样。
 * 本文件**不得**读纸带的来历 / 原孔格 / 原词，不得调用判孔、判真假、判互等的纯函数，
 * 也不替玩家数孔——灯箱上唯一的标记是玩家自己修过的那一个孔。`tests/night3-console.test.ts` 扫源码守着。
 *
 * 版面：顶部状态条 → 台面三块（电报机与托盘 / 拼接台与修孔灯箱 / 墙上三路通道面板）+ 交接本 + 电键；
 * 盖章层（3 秒，下方原样印出译码机刚打的东西）→ 0.5 秒倒带。
 *
 * 墙上面板（WO-17）：铆钉墙板 + 一机一排闸刀座（灯泡四态、待命刻字）、总闸翻牌（满格「咔」）、
 * 整块面板共用的一只预警灯与一根互等预警条（滴答三档）；补发铃响了一次，收报机那一排微微亮一下（不写字）；
 * 手机上拼接台顶上一条「墙上灯」镜子。预警灯、预警条与滴答**只看 `gridlockMs`**，四台机器的灯只看自己的杆子——
 * 不标出谁在等谁。面板的三个声音走两夜共用的扬声器（电报机、纸带与盖章的声音是 WO-19）。
 *
 * 守则夹 #03（WO-18）：宽屏叠在托盘那一列下面，手机上是底部抽屉；提示提到条款时多一枚「翻开守则 · 第 N 页」。
 * 铅笔对账：拿起铅笔后点纸带，只记下纸带上**印着的**段尾孔数并相加——不比对全文孔数、不说对错。
 * 交接本逐词排开，第三份最后那一组单独起一行，旁边翻到守则登记表页边；交班之后（且只在交班之后）
 * 用 `forgedReveal` 摊开那张掺进来的假段的账。
 */
import {
  BAD_ENDING_DURATION_MS,
  REWIND_DURATION_MS,
  SKINS,
  nextLocale,
  nextSkin,
  resolveText,
  type Locale,
  type Skin,
  type TextKey,
} from '../engine/gameState';
import {
  GRIDLOCK_MS,
  MACHINES,
  breakerFull,
  MACHINE_NEEDS,
  NIGHT3_ENDING_IDS,
  POWER_CAPACITY,
  isFull,
  isPartial,
  night3Discard,
  night3Ending,
  night3Lift,
  night3Patch,
  night3Place,
  night3Send,
  powerHeld,
  pressKey,
  pullLever,
  rewindNight3,
  ringBell,
  ringing,
  tickNight3,
  type Levers,
  type MachineId,
  type Night3EndingId,
  type Night3Notice,
  type Night3State,
} from '../engine/night3';
import {
  TAPE_COLS,
  TAPE_ROWS,
  TELEGRAM_COUNT,
  TELEGRAM_PLAN,
  forgedReveal,
  wordOf,
  type Holes,
  type NoteId,
  type PrintLine,
  type Strip,
} from '../engine/telegraph';
import { NIGHT3_RULEBOOK } from '../engine/rulebook';
import { mountFolder } from './folder';
import { mountBriefing, mountDemo, type DemoBeat } from './briefing';
import type { BgmMood } from '../engine/bgm';
import type { CueId } from '../engine/feedback';
import type { BgmPlayer } from './bgm';
import { createSoundDeck } from './audio';
import { renderDebriefSheet } from './console';
import { N3_SHOW, deriveNight3Cues, gridlockPercent, night3Wall, renderDebrief03 } from '../engine/night3Feedback';
import { applyDocumentLocale, createLangSwitch, createMusicButton, syncSearchParam } from './toolbar';

// ─────────────────────────── 纯函数（不碰 DOM） ───────────────────────────

/** 一张纸带上玩家看得见的东西：段头、孔格、段尾，或附言的字样。 */
export interface StripFace {
  readonly id: string;
  readonly kind: 'segment' | 'note';
  readonly telegram: number;
  /** 段号；附言没有段号，为 0。 */
  readonly seq: number;
  readonly total: number;
  /** 段头印的全文孔数。 */
  readonly fullCount: number;
  /** 段尾印的本段孔数。 */
  readonly tail: number;
  readonly holes: Holes;
  /** 玩家自己修过的那个孔。 */
  readonly patch: readonly [number, number] | null;
  readonly note: NoteId | null;
}

export function stripFace(strip: Strip): StripFace {
  return {
    id: strip.id,
    kind: strip.seq === 0 ? 'note' : 'segment',
    telegram: strip.telegram,
    seq: strip.seq,
    total: strip.total,
    fullCount: strip.fullCount,
    tail: strip.tail,
    holes: strip.holes,
    patch: strip.patch,
    note: strip.note,
  };
}

/** 一张纸带的样子签名：两张纸带签名相同，画出来就一模一样。 */
export function faceSig(f: StripFace): string {
  const holes = f.holes.map((row) => row.map((h) => (h ? '1' : '0')).join('')).join('/');
  return [f.kind, f.telegram, f.seq, f.total, f.fullCount, f.tail, holes, f.patch ? f.patch.join(',') : '-', f.note ?? '-'].join('|');
}

export type HoleLook = 'hole' | 'blank' | 'punched' | 'patched';

/** 孔格上的一格：有孔 / 没孔；玩家修过的那一格是「新打的孔」或「糊上了」。 */
export function holeLook(f: Pick<StripFace, 'holes' | 'patch'>, row: number, col: number): HoleLook {
  const has = f.holes[row]?.[col] === true;
  const mine = f.patch !== null && f.patch[0] === row && f.patch[1] === col;
  if (mine) return has ? 'punched' : 'patched';
  return has ? 'hole' : 'blank';
}

/** 孔格写成一串 0 / 1（逐行），给 data 属性与 e2e 读。 */
export function holesCode(holes: Holes): string {
  return holes.map((row) => row.map((h) => (h ? '1' : '0')).join('')).join('');
}

/** 手上拿着的那张纸带：从托盘拿的，还是从拼接台拿的。 */
export type Picked = { readonly from: 'tray' | 'board'; readonly id: string } | null;

/** 现场变了之后，手上那张还在不在原处（被撕了、被夹走了就空手）。 */
export function pickedAfter(s: Night3State, picked: Picked): Picked {
  if (!picked || s.status !== 'working') return s.status === 'fault' ? picked : null;
  if (picked.from === 'tray') return s.tape.tray.includes(picked.id) ? picked : null;
  return s.tape.board.includes(picked.id) ? picked : null;
}

/** 补发铃上的段号键：这一份有几段就有几个键（拼接台的夹子数，段头上也印着）。 */
export function bellSeqs(s: Night3State): number[] {
  return Array.from({ length: s.tape.board.length }, (_, i) => i + 1);
}

export function noticeKey(n: Night3Notice): TextKey {
  return `n3.notice.${n}` as TextKey;
}

export function endingKeys3(id: Night3EndingId): { title: TextKey; caption: TextKey } {
  return { title: `ending.${id}` as TextKey, caption: `ending.${id}.caption` as TextKey };
}

/** 译码机打出的一行 → 字典键（空夹子打一道横线，附言打「码本里没有」）。 */
export function printKey(line: Pick<PrintLine, 'word' | 'flaw'>): TextKey {
  if (line.flaw === 'blank' || line.word === null) return line.flaw === 'note' ? 'n3.print.note' : 'n3.print.blank';
  return `n3.word.${line.word}` as TextKey;
}

export function wordKey(word: string): TextKey {
  return `n3.word.${word}` as TextKey;
}

/** 提示提到条款时，「翻开守则」翻到哪一页（只翻页，不给结论）。 */
export function noticePage3(n: Night3Notice): string | null {
  switch (n) {
    case 'alreadyHave':
      return 'sorting'; // 第五条：补发
    case 'noHoles':
      return 'sorting'; // 第四条：附言不是电报
    case 'onePatch':
      return 'holes'; // 第八条：只准动一个孔
    case 'laneTaken':
    case 'bellOff':
    case 'patcherOff':
    case 'decoderOff':
      return 'lanes'; // 第九条：一次给齐
    default:
      return null;
  }
}

/** 守则夹 #03 某一页的页码（1 起）；找不到为 0。 */
export function bookPageNumber(pageId: string): number {
  return NIGHT3_RULEBOOK.findIndex((p) => p.id === pageId) + 1;
}

/** 第三份最后那一组：码本里查不到（规格 §6，内容留给第四夜）。 */
export const CODEBOOK_GROUP = wordOf(TELEGRAM_COUNT, TELEGRAM_PLAN[TELEGRAM_COUNT - 1]!.segments);

/**
 * 铅笔对账（WO-18）：记下哪几张纸带。只认托盘和拼接台上还在的纸带；
 * 点一张没记过的就记下，记过的再点一次划掉；附言没有段尾，不记（返回 `note`）。
 */
export function pencilToggle(tally: readonly string[], s: Night3State, id: string): { tally: string[]; refused: 'note' | null } {
  const strip = s.tape.strips[id];
  const here = s.tape.tray.includes(id) || s.tape.board.includes(id);
  if (!strip || !here) return { tally: [...tally], refused: null };
  if (stripFace(strip).kind === 'note') return { tally: [...tally], refused: 'note' };
  return tally.includes(id) ? { tally: tally.filter((x) => x !== id), refused: null } : { tally: [...tally, id], refused: null };
}

/** 现场变了以后，铅笔记录里只留还在托盘或拼接台上的纸带（撕掉的、送走的自动划掉）。 */
export function pencilAfter(tally: readonly string[], s: Night3State): string[] {
  return tally.filter((id) => s.tape.tray.includes(id) || s.tape.board.includes(id));
}

/** 铅笔那一行：只把纸带上印着的段尾孔数加起来（记的先后就是加的先后）。 */
export function pencilLine(tally: readonly string[], s: Night3State): { terms: number[]; sum: number } {
  const terms = tally.map((id) => stripFace(s.tape.strips[id]!).tail);
  return { terms, sum: terms.reduce((a, b) => a + b, 0) };
}

/** 本层有没有「现场」：出过事、手上动过纸带、拉过杆子或译出过一份，离岗时要按两次。 */
export function hasLiveNight3(s: Night3State, deaths: number): boolean {
  // 交过班就没有要丢的现场了：交班那一刻已写进存档，离岗按一次就走（同第二夜；WO-20 封版后从大厅进出时发现）
  if (s.status === 'cleared') return false;
  if (deaths > 0 || s.status !== 'working') return true;
  if (s.tape.stage > 0 || s.tape.board.some((x) => x !== null) || s.tape.discarded.length > 0) return true;
  return MACHINES.some((m) => s.levers[m].some(Boolean));
}

export type MachineLamp = 'off' | 'partial' | 'full' | 'standby';

/** 机器上的指示灯：没通电 / 没拿齐 / 开工；收报机拿齐了但电报机不响 = 待命（WO-15 审计：别让人以为补发铃坏了）。 */
export function machineLamp(levers: Levers, m: MachineId, ringingNow: boolean): MachineLamp {
  if (isFull(levers, m)) return m === 'receiver' && !ringingNow ? 'standby' : 'full';
  return isPartial(levers, m) ? 'partial' : 'off';
}

/** 电键护盖：护盖合着时按一下只是掀开；掀开后按电键才算按下。做了别的事护盖自己合上。 */
export function keyCoverStep(open: boolean, press: 'key' | 'other'): { open: boolean; pressed: boolean } {
  if (press === 'other') return { open: false, pressed: false };
  return open ? { open: false, pressed: true } : { open: true, pressed: false };
}

/** 第三夜的收音机情绪：盖章时静音，交班落下来，电报机响着时紧一点。 */
export function night3Mood(s: Night3State, booted: boolean, endingShown: boolean): BgmMood {
  if (endingShown || s.status === 'fault') return 'hush';
  if (s.status === 'cleared') return 'cleared';
  if (!booted) return 'calm';
  return ringing(s) ? 'tense' : 'calm';
}

// ── 墙上面板的声光（WO-17）：只读杆子、总闸格数与预警条走了多久，不读「谁在等谁」 ──

export type GridlockStage = 0 | 1 | 2 | 3;

/** 预警条分三档：前一半、再 2 秒、最后 2 秒（0 = 没在走）。 */
export function gridlockStage(ms: number): GridlockStage {
  if (!(ms > 0)) return 0;
  if (ms < GRIDLOCK_MS / 2) return 1;
  if (ms < GRIDLOCK_MS - 2000) return 2;
  return 3;
}

/** 预警滴答落在哪些时刻（毫秒）：一开始走就滴一下，前一半每 1 秒、再 2 秒每 0.5 秒、最后 2 秒每 0.25 秒；走满那一刻不滴（那是盖章）。 */
export const GRIDLOCK_TICKS: readonly number[] = (() => {
  const points: number[] = [1];
  for (let ms = 1000; ms < GRIDLOCK_MS / 2; ms += 1000) points.push(ms);
  for (let ms = GRIDLOCK_MS / 2; ms < GRIDLOCK_MS - 2000; ms += 500) points.push(ms);
  for (let ms = GRIDLOCK_MS - 2000; ms < GRIDLOCK_MS; ms += 250) points.push(ms);
  return points;
})();

/** 预警条从 prevMs 走到 nextMs，跨过了几个滴答点（归零或倒退为 0）。 */
export function gridlockTicks(prevMs: number, nextMs: number): number {
  if (!(nextMs > prevMs)) return 0;
  return GRIDLOCK_TICKS.filter((p) => p > prevMs && p <= nextMs).length;
}

/** 补发铃响了一次（补发次数加一）：收报机那一排要微微亮一下。 */
export function bellRang(prev: Night3State, next: Night3State): boolean {
  return next.tape.resends > prev.tape.resends;
}

/** 两帧现场之间墙上面板该响的声音：闸刀拉上 / 放下、总闸满格「咔」、预警滴答（科技馆换木鱼）。 */
export function night3PanelCues(prev: Night3State, next: Night3State, skin: Skin): CueId[] {
  const cues: CueId[] = [];
  let up = false;
  let down = false;
  for (const m of MACHINES) {
    next.levers[m].forEach((x, i) => {
      const was = prev.levers[m][i] === true;
      if (x && !was) up = true;
      if (!x && was) down = true;
    });
  }
  if (up) cues.push('n3.leverUp');
  if (down) cues.push('n3.leverDown');
  if (next.status !== 'fault' && breakerFull(next.levers) && !breakerFull(prev.levers)) cues.push('n3.full');
  if (next.status === 'working' && gridlockTicks(prev.gridlockMs, next.gridlockMs) > 0) {
    cues.push(skin === 'museum' ? 'n3.tickSoft' : 'n3.tick');
  }
  return cues;
}

/** 结局入柜：新的记一张，已有的「此档案已在柜中」。 */
export function fileNight3Ending(
  collected: readonly Night3EndingId[],
  id: Night3EndingId,
): { collected: readonly Night3EndingId[]; filing: 'new' | 'again' } {
  if (collected.includes(id)) return { collected, filing: 'again' };
  return { collected: NIGHT3_ENDING_IDS.filter((e) => e === id || collected.includes(e)), filing: 'new' };
}

// ── WO-24A：常驻步骤条、翻阅停表、Demo 的固定示意孔格 ──

export type Night3Step = 1 | 2 | 3 | 4;

/**
 * 顶部步骤条走到第几步：**只看桌面上看得见的东西**（电报机响没响、托盘里有没有纸带、拼接台夹满没有、
 * 玩家自己修过的孔、译码机那排杆子拉没拉），不看哪段错孔、谁在等谁。交班后不显示（null）。
 * - 拼接台夹满：玩家修过孔或已经去拉译码机 → 4，否则 → 3（核对完去拉译码机就进 4，系统不判孔对不对）；
 * - 托盘里有纸带 → 2；电报机在响、托盘空 → 1；都没有（缺段等补发）→ 2。
 */
export function night3Step(s: Night3State): Night3Step | null {
  if (s.status === 'cleared') return null;
  const board = s.tape.board;
  if (board.length > 0 && board.every((id) => id !== null)) {
    const patched = board.some((id) => id !== null && stripFace(s.tape.strips[id]!).patch !== null);
    return patched || s.levers.decoder.some(Boolean) ? 4 : 3;
  }
  if (s.tape.tray.length > 0) return 2;
  if (s.tape.incoming.length > 0) return 1;
  return 2;
}

/** 台面停不停表：开工前 / 演示中 → idle；手机抽屉拉开、桌面点了守则夹里的东西 → book（同第二夜）；在走 → null。 */
export function night3Pause(v: {
  readonly booted: boolean;
  readonly demo: boolean;
  readonly narrow: boolean;
  readonly folderOpen: boolean;
  readonly bookHold: boolean;
}): 'idle' | 'book' | null {
  if (!v.booted || v.demo) return 'idle';
  if (v.narrow ? v.folderOpen : v.bookHold) return 'book';
  return null;
}

/**
 * Demo 第 3 拍的固定示意孔格（5 × 6，与今晚任何一张纸带无关）：第 3 横行与第 6 竖列各是单数，
 * 交在多打的那一个孔上；点掉它，横竖全成双数。
 */
export const DEMO_HOLES: readonly (readonly boolean[])[] = [
  [true, true, false, false, false, false],
  [false, true, true, false, false, false],
  [true, false, true, false, false, true],
  [false, false, false, true, true, false],
  [false, false, false, true, true, false],
];
export const DEMO_CROSS: readonly [number, number] = [2, 5];

/** 示意孔格每一横行、每一竖列的孔数（Demo 气泡里写在格子边上）。 */
export function demoCounts(holes: readonly (readonly boolean[])[]): { rows: number[]; cols: number[] } {
  const rows = holes.map((row) => row.filter(Boolean).length);
  const cols = (holes[0] ?? []).map((_, c) => holes.filter((row) => row[c]).length);
  return { rows, cols };
}

// ─────────────────────────── 挂载 ───────────────────────────

const TICK_MS = 250;
const MAX_STEP_MS = 1000;
const EXIT_CONFIRM_MS = 3000;
const KEY_COVER_MS = 3000;
const RETUNE_MS = 320;
const SKIN_NOTE_MS = 2400;
/** 补发铃响完，收报机那一排微亮多久。 */
export const BECKON_MS = 1600;

export interface Night3Options {
  readonly skin: Skin;
  readonly locale?: Locale;
  readonly bgm?: BgmPlayer;
  readonly collected?: readonly Night3EndingId[];
  /** 扬声器静音偏好（两夜共用 `save.muted`，WO-17 起第三夜也有扬声器）。 */
  readonly muted?: boolean;
  onPrefs?(prefs: { readonly locale: Locale; readonly skin: Skin; readonly music: boolean; readonly muted: boolean }): void;
  /** 出事入柜与交班时回调（WO-20 封版）：`main.ts` 经 `hub.night3Result` 写进存档。 */
  onSave?(report: Night3Report): void;
  onExit?(): void;
}

/** 写进存档的一局结果：档案柜（含开局带进来的）、是否交班、在岗时间（毫秒）。 */
export interface Night3Report {
  readonly collected: readonly Night3EndingId[];
  readonly cleared: boolean;
  readonly usedMs: number;
}

export interface Night3Handle {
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

function narrow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px)').matches;
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function mountNight3(host: HTMLElement, initial: Night3State, options: Night3Options): Night3Handle {
  let s = initial;
  const ctx: { locale: Locale; skin: Skin } = { locale: options.locale ?? 'zh-CN', skin: options.skin };
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, ctx, params);
  const bgm = options.bgm;

  let picked: Picked = null;
  let collected: readonly Night3EndingId[] = [...(options.collected ?? [])];
  /** 本局出过的事（按先后，复盘档案 #03 用；WO-19）。 */
  const fell: Night3EndingId[] = [];
  let deaths = 0;
  /** 在岗时间（WO-20）：开机后台面在走、没在盖章、页面没隐藏时累加，交班那一刻定格。 */
  let onDutyMs = 0;
  /** 交班四拍走到第几拍（0 还没交班 / 刚交班，1 附言落下，2 对讲机亮，3 对讲机灭，4 打印机吐纸；WO-19）。 */
  let beat = 0;
  let showTimers: number[] = [];
  let ending: { id: Night3EndingId; at: number; filing: 'new' | 'again'; print: readonly PrintLine[] | null } | null = null;
  let booted = false;
  /** WO-24A：演示开着（开局自动一次；守则夹首页可以重看），开着时台面冻结。 */
  let demoOn = false;
  /** 桌面：点了守则夹里的东西、还没回到控制台（同第二夜，台面停表）。 */
  let bookHold = false;
  let coverOpen = false;
  let coverTimer = 0;
  let beckon = false;
  let beckonTimer = 0;
  let fullKicks = 0;
  /** 铅笔对账（WO-18）：拿没拿着铅笔、记下了哪几张、刚才点了附言没有。 */
  let pencil = false;
  let tally: string[] = [];
  let pencilWarn = false;

  const root = el('div', 's0 n3');
  root.dataset.skin = ctx.skin;
  root.dataset.night = '3';
  root.append(el('div', 'crt-layer crt-scan'), el('div', 'crt-layer crt-vignette'));

  // ── 顶部状态条 ──
  const bar = el('header', 'bar');
  const plate = el('div', 'plate');
  const plateName = el('strong', 'plate-name');
  const plateShift = el('span', 'plate-shift');
  plate.append(plateName, plateShift);
  // 档案灯就是档案柜 · B4 的把手（WO-19：与前两夜同一只柜子，一按拉开）
  const archive = button('archive n3-archive', 'n3-archive');
  archive.setAttribute('aria-haspopup', 'dialog');
  archive.setAttribute('aria-controls', 'n3-wall');
  const archiveText = el('span', 'archive-text');
  archiveText.setAttribute('aria-live', 'polite');
  const lamps = el('span', 'archive-lamps');
  lamps.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < NIGHT3_ENDING_IDS.length; i++) lamps.append(el('i'));
  archive.append(archiveText, lamps);
  const stage = el('p', 'n3-stage');
  stage.dataset.testid = 'n3-stage';

  const exit = button('exit', 'exit');
  exit.hidden = !options.onExit;
  const lang = createLangSwitch();
  const music = createMusicButton();
  music.node.hidden = !bgm;
  const speaker = button('speaker', 'speaker');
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
  bar.append(plate, archive, stage, tools);
  const skinNote = el('p', 'skin-note');
  skinNote.dataset.testid = 'skin-note';
  skinNote.setAttribute('role', 'status');
  skinNote.hidden = true;
  // WO-24A：常驻步骤条（对齐 B3 的 n2.step.*，只看桌面可见状态）
  const stepBar = el('p', 'n3-stepbar');
  stepBar.dataset.testid = 'n3-step';
  stepBar.setAttribute('aria-live', 'polite');

  // ── 台面 ──
  const desk = el('main', 'n3-desk');
  const bay = (id: string): [HTMLElement, HTMLElement, HTMLElement] => {
    const card = el('section', 'bay n3-bay');
    card.dataset.bay = id;
    const head = el('header', 'bay-head');
    const lamp = el('span', 'bay-lamp');
    lamp.setAttribute('aria-hidden', 'true');
    const h = el('h2', 'bay-title');
    head.append(lamp, h);
    const inner = el('div', 'n3-screen');
    card.append(head, inner);
    desk.append(card);
    return [card, h, inner];
  };

  // 电报机与托盘
  const [trayCard, trayTitle, trayInner] = bay('tray');
  const ringLine = el('p', 'n3-ring');
  ringLine.dataset.testid = 'n3-ring';
  const trayHead = el('div', 'n3-tray-head');
  const trayName = el('h3', 'n3-sub');
  const trayCount = el('span', 'n3-tray-count');
  trayHead.append(trayName, trayCount);
  const tray = el('div', 'n3-tray');
  tray.dataset.testid = 'n3-tray';
  const trayEmpty = el('p', 'n3-empty');
  const hand = el('div', 'n3-hand');
  hand.dataset.testid = 'n3-hand';
  const handLine = el('p', 'n3-hand-line');
  handLine.setAttribute('aria-live', 'polite');
  const handBtns = el('div', 'n3-hand-btns');
  const backBtn = button('n3-btn', 'n3-back');
  backBtn.dataset.focus = 'back';
  const liftBtn = button('n3-btn', 'n3-lift');
  liftBtn.dataset.focus = 'lift';
  const discardBtn = button('n3-btn n3-btn-tear', 'n3-discard');
  discardBtn.dataset.focus = 'discard';
  handBtns.append(backBtn, liftBtn, discardBtn);
  hand.append(handLine, handBtns);
  const logBox = el('div', 'n3-log');
  const logTitle = el('h3', 'n3-sub');
  const logList = el('ol', 'n3-log-list');
  logList.dataset.testid = 'n3-log';
  const logEmpty = el('p', 'n3-empty');
  logBox.append(logTitle, logEmpty, logList);
  // 交班卡（WO-19，规格 §7）：最后一张附言 → 墙角对讲机亮一下 → 打印机吐纸；紧挨着交接本
  const showCard = el('section', 'n3-show');
  showCard.dataset.testid = 'n3-show';
  showCard.hidden = true;
  const showTitle = el('h3', 'n3-sub');
  const showNoteLine = el('p', 'n3-show-line');
  const lastNote = el('p', 'n3-last-note');
  lastNote.dataset.testid = 'n3-last-note';
  const lastNoteHead = el('span', 'n3-last-note-head');
  const lastNoteText = el('span', 'n3-last-note-text');
  lastNote.append(lastNoteHead, lastNoteText);
  const showRadio = el('p', 'n3-show-line n3-show-radio');
  showRadio.dataset.testid = 'n3-show-radio';
  const showRadioLamp = el('i', 'n3-radio-lamp');
  showRadioLamp.setAttribute('aria-hidden', 'true');
  const showRadioText = el('span');
  showRadio.append(showRadioLamp, showRadioText);
  const printer = el('div', 'printer n3-printer');
  printer.hidden = true;
  const slipNote = el('p', 'printer-note');
  const slip = button('printer-slip', 'printer-slip');
  slip.setAttribute('aria-haspopup', 'dialog');
  printer.append(slipNote, slip);
  showCard.append(showTitle, showNoteLine, lastNote, showRadio, printer);
  trayInner.append(ringLine, trayHead, tray, trayEmpty, hand, showCard, logBox);

  // 拼接台与修孔灯箱
  const [boardCard, boardTitle, boardInner] = bay('board');
  // 手机上的「墙上灯」镜子（≤ 900px 才显示）：只复述墙上已经亮着的灯、总闸格数与预警条
  const mirror = el('div', 'n3-mirror');
  mirror.dataset.testid = 'n3-mirror';
  const mirrorTitle = el('span', 'n3-mirror-title');
  const mirrorLamps = el('span', 'n3-mirror-lamps');
  const mirrorLampEls = MACHINES.map((m) => {
    const lamp = el('span', 'n3-mirror-lamp');
    lamp.dataset.mirror = m;
    const bulb = el('i', 'n3-bulb');
    bulb.setAttribute('aria-hidden', 'true');
    const name = el('span', 'n3-mirror-name');
    lamp.append(bulb, name);
    mirrorLamps.append(lamp);
    return { m, lamp, name };
  });
  const mirrorBreaker = el('span', 'n3-mirror-breaker');
  const mirrorMeter = el('span', 'n3-gridlock-meter n3-mirror-meter');
  mirrorMeter.setAttribute('aria-hidden', 'true');
  const mirrorFill = el('i');
  mirrorMeter.append(mirrorFill);
  const toPanel = button('n3-btn n3-jump', 'n3-to-panel');
  mirror.append(mirrorTitle, mirrorLamps, mirrorBreaker, mirrorMeter, toPanel);
  const boardHead = el('div', 'n3-tray-head');
  const boardName = el('h3', 'n3-sub');
  const boardPlate = el('p', 'n3-plate');
  boardHead.append(boardName);
  const board = el('div', 'n3-board');
  board.dataset.testid = 'n3-board';
  const sendRow = el('div', 'n3-send-row');
  const sendBtn = button('n3-send', 'n3-send');
  sendBtn.dataset.focus = 'send';
  const sendPlate = el('p', 'n3-plate');
  sendRow.append(sendBtn, sendPlate);
  const lightbox = el('div', 'n3-lightbox');
  lightbox.dataset.testid = 'n3-lightbox';
  const lightTitle = el('h3', 'n3-sub');
  const lightHead = el('p', 'n3-light-head');
  const lightGrid = el('div', 'n3-light-grid');
  lightGrid.setAttribute('role', 'group');
  const lightTail = el('p', 'n3-light-tail');
  const lightEmpty = el('p', 'n3-empty');
  const lightPlate = el('p', 'n3-plate');
  lightbox.append(lightTitle, lightHead, lightEmpty, lightGrid, lightTail, lightPlate);
  const bell = el('div', 'n3-bell');
  bell.dataset.testid = 'n3-bell';
  const bellTitle = el('h3', 'n3-sub');
  const bellKeys = el('div', 'n3-bell-keys');
  const bellPlate = el('p', 'n3-plate');
  bell.append(bellTitle, bellKeys, bellPlate);
  const pencilBox = el('div', 'n3-pencil');
  pencilBox.dataset.testid = 'n3-pencil';
  const pencilTitle = el('h3', 'n3-sub');
  const pencilLineEl = el('p', 'n3-pencil-line');
  pencilLineEl.dataset.testid = 'n3-pencil-line';
  pencilLineEl.setAttribute('aria-live', 'polite');
  const pencilWarnEl = el('p', 'n3-pencil-warn');
  pencilWarnEl.setAttribute('role', 'status');
  const pencilBtns = el('div', 'n3-hand-btns');
  const pencilToggleBtn = button('n3-btn n3-pencil-btn', 'n3-pencil-toggle');
  pencilToggleBtn.dataset.focus = 'pencil';
  const pencilErase = button('n3-btn', 'n3-pencil-erase');
  pencilErase.dataset.focus = 'pencil-erase';
  pencilBtns.append(pencilToggleBtn, pencilErase);
  const pencilPlate = el('p', 'n3-plate');
  pencilBox.append(pencilTitle, pencilLineEl, pencilWarnEl, pencilBtns, pencilPlate);
  const noticeRow = el('div', 'n3-notice-row');
  const notice = el('p', 'n3-notice');
  notice.dataset.testid = 'n3-notice';
  notice.setAttribute('role', 'status');
  const noticeBook = button('n3-btn n3-notice-book', 'n3-notice-book');
  noticeBook.dataset.focus = 'notice-book';
  noticeRow.append(notice, noticeBook);
  const cleared = el('p', 'n3-cleared');
  cleared.dataset.testid = 'n3-cleared';
  boardInner.append(mirror, boardHead, boardPlate, board, sendRow, pencilBox, noticeRow, cleared, lightbox, bell);

  // 墙上三路通道面板（WO-17：铆钉墙板、总预警灯、闸刀座、总闸翻牌、预警条声光）
  const [panelCard, panelTitle, panelInner] = bay('panel');
  panelInner.classList.add('n3-wall');
  const wallTop = el('div', 'n3-wall-top');
  const beacon = el('span', 'n3-beacon');
  beacon.dataset.testid = 'n3-beacon';
  beacon.setAttribute('aria-hidden', 'true');
  const toBoard = button('n3-btn n3-jump', 'n3-to-board');
  // 墙角那台一直没通电的对讲机（WO-19：第一次以实物出现；整夜灯灭，交班时自己亮一下绿灯）
  const radio = el('span', 'n3-radio');
  radio.dataset.testid = 'n3-radio';
  radio.dataset.lit = 'false';
  const radioLamp = el('i', 'n3-radio-lamp');
  radioLamp.setAttribute('aria-hidden', 'true');
  const radioName = el('span', 'n3-radio-name');
  radio.append(radioLamp, radioName);
  wallTop.append(beacon, radio, toBoard);
  const panelPlate = el('p', 'n3-plate');
  const machinesBox = el('div', 'n3-machines');
  machinesBox.dataset.testid = 'n3-panel';
  const meters = el('div', 'n3-meters');
  const breaker = el('div', 'n3-breaker');
  breaker.dataset.testid = 'n3-breaker';
  const breakerText = el('span', 'n3-breaker-text');
  const breakerCells = el('span', 'n3-breaker-cells');
  breakerCells.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < POWER_CAPACITY; i++) breakerCells.append(el('i'));
  const breakerFlag = el('span', 'n3-breaker-flag');
  breakerFlag.dataset.testid = 'n3-breaker-flag';
  breakerFlag.dataset.kicked = '0';
  breaker.append(breakerText, breakerCells, breakerFlag);
  const gridlock = el('div', 'n3-gridlock');
  gridlock.dataset.testid = 'n3-gridlock';
  const gridlockText = el('span', 'n3-gridlock-text');
  const gridlockMeter = el('span', 'n3-gridlock-meter');
  const gridlockFill = el('i');
  gridlockMeter.append(gridlockFill);
  gridlock.append(gridlockText, gridlockMeter);
  meters.append(breaker, gridlock);
  // 电键：单独一块铜底座 + 护盖（防误触；规则不变：按下即 #BE-18）
  const keyBox = el('div', 'n3-keybox');
  keyBox.dataset.testid = 'n3-keybox';
  const keyTitle = el('h3', 'n3-sub');
  const keyPlate = el('p', 'n3-plate');
  const keyCover = button('n3-key-cover', 'n3-key-cover');
  keyCover.dataset.focus = 'cover';
  const keyBtn = button('n3-key', 'n3-key');
  keyBtn.dataset.focus = 'key';
  const keyOpen = el('p', 'n3-key-open');
  keyOpen.setAttribute('role', 'status');
  keyBox.append(keyTitle, keyCover, keyBtn, keyOpen, keyPlate);
  panelInner.append(wallTop, panelPlate, machinesBox, meters, keyBox);

  // 守则夹 #03（WO-18）：宽屏叠在托盘那一列下面，手机上是底部抽屉；本班登记表一行随现场
  const folder = mountFolder({
    pages: NIGHT3_RULEBOOK,
    testid: 'rulebook',
    handleKey: 'rb3.handle',
    onTurn: () => queueMicrotask(paintDemoReplay), // 首页才露出「重看操作 Demo」
    context: () => ({
      locale: ctx.locale,
      skin: ctx.skin,
      register: { received: s.tape.printouts.length, resends: s.tape.resends, cleared: s.status === 'cleared' },
    }),
    t,
  });
  folder.node.classList.add('n3-folder');
  desk.classList.add('has-folder');
  trayCard.after(folder.scrim, folder.node);

  // ── 进场简报（WO-24A：手动翻页三页）→ 4 拍过场 Demo → 开表 ──
  const briefing = mountBriefing({ night: 3, t: (key, params) => t(key, params), onDone: () => openDemo() });
  const demo = mountDemo({
    beats: demoBeats(),
    t: (key, params) => t(key, params),
    keys: {
      title: 'n3.demo.title',
      tag: 'n3.demo.tag',
      beat: 'n3.demo.beat',
      next: 'n3.demo.next',
      again: 'n3.demo.again',
      start: 'n3.demo.start',
      skip: 'n3.demo.skip',
    },
    onBeat: (d) => {
      root.dataset.demo = String(d.beat + 1);
      root.dataset.demoStatus = d.status;
    },
    onClose: () => closeDemo(),
  });
  // 守则夹 #03 首页：「重看操作 Demo」（安全态可按：没在盖章、没开档案柜、没交班）
  const demoReplay = button('n3-btn n3-demo-replay', 'n3-demo-replay');
  folder.node.querySelector<HTMLElement>('.folder-body')?.prepend(demoReplay);

  /** 四拍：每一拍框住真面板上的几个控件；气泡里的示意图是固定的一张，与今晚的现场无关。 */
  function demoBeats(): DemoBeat[] {
    const row = (m: MachineId) => machinesBox.querySelector<HTMLElement>(`.n3-machine[data-machine="${m}"]`);
    return [
      {
        line: 'n3.demo.1',
        note: 'n3.demo.1.note',
        targets: () => [
          { el: row('receiver'), tone: 'focus' },
          { el: breaker, tone: 'focus' },
          { el: tray, tone: 'focus' },
        ],
        mini: () => demoMiniPower(),
      },
      {
        line: 'n3.demo.2',
        note: 'n3.demo.2.note',
        targets: () => [
          { el: board, tone: 'focus' },
          { el: tray, tone: 'focus' },
          { el: bell, tone: 'focus' },
        ],
        mini: () => demoMiniSplice(),
      },
      {
        line: 'n3.demo.3',
        note: 'n3.demo.3.note',
        targets: () => [
          { el: lightbox, tone: 'focus' },
          { el: row('patcher'), tone: 'focus' },
        ],
        mini: () => demoMiniHoles(),
      },
      {
        line: 'n3.demo.4',
        note: 'n3.demo.4.note',
        targets: () => [
          { el: row('decoder'), tone: 'focus' },
          { el: sendBtn, tone: 'focus' },
          { el: keyCover, tone: 'danger' }, // 只框电键本身（整块铜底座太高，手机上会和气泡抢地方）
        ],
        mini: () => demoMiniSend(),
      },
    ];
  }

  function chip(text: string, kind = ''): HTMLElement {
    const c = el('span', `demo-chip${kind ? ` ${kind}` : ''}`, text);
    return c;
  }

  function demoLever(lane: string, up: boolean): HTMLElement {
    const l = el('span', 'demo-lever', t(`n3.lane.${lane}` as TextKey));
    l.dataset.up = String(up);
    return l;
  }

  /** 第 1 拍：收报机那一排拉齐（电 + 通讯），总闸 3 格里用了 1 格，纸带落进托盘。 */
  function demoMiniPower(): HTMLElement {
    const box = el('div', 'demo-mini-power');
    const machine = el('p', 'demo-mini-row');
    machine.append(el('b', 'demo-mini-name', t('n3.machine.receiver')), ...MACHINE_NEEDS.receiver.map((lane) => demoLever(lane, true)));
    const cells = el('p', 'demo-mini-row');
    const meter = el('span', 'demo-cells');
    for (let i = 0; i < POWER_CAPACITY; i++) meter.append(el('i', i < 1 ? 'on' : ''));
    cells.append(el('b', 'demo-mini-name', t('n3.breaker', { used: 1, capacity: POWER_CAPACITY })), meter);
    const drop = el('p', 'demo-mini-row demo-drop');
    drop.append(chip(t('n3.demo.mini.seg', { seq: 2 }), 'falling'), el('span', 'demo-arrow', '↓'), el('b', 'demo-mini-name', t('n3.tray.title')));
    box.append(machine, cells, drop);
    return box;
  }

  /** 第 2 拍：托盘里乱序的一把（附言、重复、缺段）→ 拼接台按段号排好。 */
  function demoMiniSplice(): HTMLElement {
    const box = el('div', 'demo-mini-splice');
    const from = el('p', 'demo-mini-row');
    from.append(
      el('b', 'demo-mini-name', t('n3.tray.title')),
      chip(t('n3.demo.mini.seg', { seq: 2 })),
      chip(`${t('n3.strip.note')} · ${t('n3.demo.mini.tear')}`, 'torn'),
      chip(t('n3.demo.mini.seg', { seq: 1 })),
      chip(`${t('n3.demo.mini.seg', { seq: 1 })} · ${t('n3.demo.mini.dup')}`, 'torn'),
    );
    const to = el('p', 'demo-mini-row');
    to.append(
      el('b', 'demo-mini-name', t('n3.demo.mini.order')),
      chip(t('n3.demo.mini.seg', { seq: 1 }), 'placed'),
      chip(t('n3.demo.mini.seg', { seq: 2 }), 'placed'),
      chip(t('n3.demo.mini.missing', { seq: 3 }), 'gap'),
      el('span', 'demo-arrow', '→'),
      el('b', 'demo-mini-name', t('n3.machine.bell')),
    );
    box.append(from, to);
    return box;
  }

  /** 第 3 拍：固定示意孔格，单数的那一横行与那一竖列描红，交叉的孔圈出来。 */
  function demoMiniHoles(): HTMLElement {
    const box = el('div', 'demo-mini-holes');
    const counts = demoCounts(DEMO_HOLES);
    const grid = el('div', 'demo-grid');
    grid.style.setProperty('--cols', String(TAPE_COLS + 1));
    for (let r = 0; r < TAPE_ROWS; r++) {
      for (let c = 0; c < TAPE_COLS; c++) {
        const cell = el('i');
        cell.dataset.hole = String(DEMO_HOLES[r]![c] === true);
        if (counts.rows[r]! % 2 === 1) cell.dataset.oddRow = 'true';
        if (counts.cols[c]! % 2 === 1) cell.dataset.oddCol = 'true';
        if (r === DEMO_CROSS[0] && c === DEMO_CROSS[1]) cell.dataset.cross = 'true';
        grid.append(cell);
      }
      const n = el('span', 'demo-count', String(counts.rows[r]));
      n.dataset.odd = String(counts.rows[r]! % 2 === 1);
      grid.append(n);
    }
    for (let c = 0; c < TAPE_COLS; c++) {
      const n = el('span', 'demo-count', String(counts.cols[c]));
      n.dataset.odd = String(counts.cols[c]! % 2 === 1);
      grid.append(n);
    }
    grid.append(el('span', 'demo-count'));
    const legend = el('p', 'demo-mini-row');
    legend.append(chip(t('n3.demo.mini.odd'), 'odd'), el('span', 'demo-arrow', '→'), chip(t('n3.demo.mini.fix'), 'fix'), el('span', 'demo-arrow', '→'), chip(t('n3.demo.mini.even'), 'placed'));
    box.append(grid, legend);
    return box;
  }

  /** 第 4 拍：收报机那排放下，译码机那排拉齐（电 2 + 冷却），电键红框。 */
  function demoMiniSend(): HTMLElement {
    const box = el('div', 'demo-mini-send');
    const off = el('p', 'demo-mini-row');
    off.append(el('b', 'demo-mini-name', t('n3.machine.receiver')), ...MACHINE_NEEDS.receiver.map((lane) => demoLever(lane, false)), chip(t('n3.demo.mini.down')));
    const on = el('p', 'demo-mini-row');
    on.append(el('b', 'demo-mini-name', t('n3.machine.decoder')), ...MACHINE_NEEDS.decoder.map((lane) => demoLever(lane, true)));
    const key = el('p', 'demo-mini-row');
    key.append(el('b', 'demo-mini-name', t('n3.key.title')), chip(t('n3.demo.mini.never'), 'danger'));
    box.append(off, on, key);
    return box;
  }

  function openDemo(): void {
    if (demo.isOpen()) return;
    demoOn = true;
    if (narrow()) folder.setOpen(false);
    root.dataset.demo = '1';
    paint();
    demo.open();
  }

  function closeDemo(): void {
    demoOn = false;
    delete root.dataset.demo;
    delete root.dataset.demoStatus;
    if (!booted) {
      endBoot();
      return;
    }
    lastTick = performance.now(); // 演示期间冻结的时间不补
    paint();
  }

  const endingLayer = el('div', 'ending');
  endingLayer.setAttribute('role', 'alert');
  endingLayer.dataset.testid = 'ending';
  const endingStamp = el('p', 'ending-stamp');
  const endingCaption = el('p', 'ending-caption');
  const endingPrint = el('div', 'n3-print');
  endingPrint.dataset.testid = 'n3-print';
  const endingFiled = el('p', 'ending-filed');
  const endingRewind = el('p', 'ending-rewind');
  endingLayer.append(endingStamp, endingCaption, endingPrint, endingFiled, endingRewind);

  // ── 档案柜 · B4 与《异常复盘档案 #03》（WO-19）──
  const wall = el('div', 'wall');
  wall.hidden = true;
  wall.id = 'n3-wall';
  wall.dataset.testid = 'wall';
  wall.setAttribute('role', 'dialog');
  wall.setAttribute('aria-modal', 'true');
  const wallPanel = el('div', 'wall-panel');
  const wallHead = el('header', 'wall-head');
  const wallTitle = el('h2', 'wall-title');
  wallTitle.id = 'n3-wall-title';
  wall.setAttribute('aria-labelledby', wallTitle.id);
  const wallSub = el('p', 'wall-sub');
  const wallClock = el('p', 'wall-clock');
  wallClock.dataset.testid = 'wall-gridlock';
  const wallClose = button('wall-close', 'wall-close');
  wallHead.append(wallTitle, wallSub, wallClock, wallClose);
  const wallGrid = el('ol', 'wall-grid');
  const wallCards = NIGHT3_ENDING_IDS.map((id) => {
    const card = el('li', 'wall-card');
    card.dataset.ending = id;
    card.append(el('span', 'wall-no', `#${id}`), el('p', 'wall-stamp'), el('p', 'wall-caption'));
    wallGrid.append(card);
    return card;
  });
  wallPanel.append(wallHead, wallGrid);
  wall.append(wallPanel);
  const debrief = el('div', 'debrief');
  debrief.hidden = true;
  debrief.dataset.testid = 'debrief';
  debrief.setAttribute('role', 'dialog');
  debrief.setAttribute('aria-modal', 'true');

  root.append(bar, skinNote, stepBar, desk, endingLayer, wall, debrief, briefing.node, demo.node);
  host.replaceChildren(root);

  // ── 绘制 ──
  const sigs = { tray: '', board: '', light: '', bell: '', panel: '', log: '' };

  /** 重建一块之前记下焦点，重建之后还给同一个按钮（按 data-focus）。 */
  function keepFocus(rebuild: () => void): void {
    const active = document.activeElement as HTMLElement | null;
    const key = active && root.contains(active) ? active.dataset.focus : undefined;
    rebuild();
    if (key) root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`)?.focus();
  }

  function layerOpen(): boolean {
    return !wall.hidden || !debrief.hidden;
  }

  function locked(): boolean {
    return !booted || demoOn || ending !== null || layerOpen() || s.status !== 'working';
  }

  function pause(): 'idle' | 'book' | null {
    return night3Pause({ booted, demo: demoOn, narrow: narrow(), folderOpen: folder.isOpen(), bookHold });
  }

  function paintStep(): void {
    const n = night3Step(s);
    stepBar.hidden = n === null;
    stepBar.dataset.step = String(n ?? 0);
    stepBar.textContent = n === null ? '' : t(`n3.step.${n}` as TextKey);
  }

  function paintDemoReplay(): void {
    demoReplay.hidden = folder.pageId() !== 'cover';
    demoReplay.textContent = t('n3.demo.replay');
    demoReplay.disabled = locked();
  }

  function faceOf(id: string): StripFace {
    return stripFace(s.tape.strips[id]!);
  }

  function headText(f: StripFace): string {
    return f.kind === 'note' ? t('n3.strip.note') : t('n3.strip.head', { telegram: f.telegram, seq: f.seq, total: f.total });
  }

  function stripLabel(f: StripFace): string {
    const sep = ctx.locale === 'en' ? ': ' : '：';
    return f.kind === 'note' ? `${t('n3.strip.note')}${sep}${t(`n3.${f.note}` as TextKey)}` : `${headText(f)} · ${t('n3.strip.tail', { count: f.tail })}`;
  }

  /** 托盘与夹子上的小纸带。 */
  function stripCard(f: StripFace): HTMLElement {
    const card = el('span', 'n3-strip');
    card.dataset.kind = f.kind;
    if (f.kind === 'note') {
      card.append(el('span', 'n3-strip-head n3-note-head', t('n3.strip.note')), el('span', 'n3-note-text', t(`n3.${f.note}` as TextKey)));
      return card;
    }
    const head = el('span', 'n3-strip-head', headText(f));
    const full = el('span', 'n3-strip-full', t('n3.strip.full', { count: f.fullCount }));
    const holes = el('span', 'n3-mini');
    holes.setAttribute('aria-hidden', 'true');
    for (let r = 0; r < TAPE_ROWS; r++) {
      for (let c = 0; c < TAPE_COLS; c++) {
        const i = el('i');
        i.dataset.look = holeLook(f, r, c);
        holes.append(i);
      }
    }
    const tail = el('span', 'n3-strip-tail', t('n3.strip.tail', { count: f.tail }));
    card.append(head, full, holes, tail);
    return card;
  }

  function markStrip(node: HTMLElement, f: StripFace): void {
    node.dataset.id = f.id;
    node.dataset.kind = f.kind;
    node.dataset.telegram = String(f.telegram);
    node.dataset.seq = String(f.seq);
    if (f.kind === 'segment') {
      node.dataset.tail = String(f.tail);
      node.dataset.full = String(f.fullCount);
      node.dataset.holes = holesCode(f.holes);
    }
  }

  /** 铅笔记过的纸带：右上角一个铅笔小勾（不分真假，只说「记过」）。 */
  function tickMark(): HTMLElement {
    const tick = el('span', 'n3-tick', '✓');
    tick.setAttribute('aria-hidden', 'true');
    return tick;
  }

  function tallyLabel(id: string, label: string): string {
    return tally.includes(id) ? `${label} · ${t('n3.pencil.tick')}` : label;
  }

  function paintPencil(): void {
    pencilTitle.textContent = t('n3.pencil.title');
    pencilPlate.textContent = t('n3.pencil.plate');
    pencilBox.dataset.on = String(pencil);
    pencilBox.hidden = s.status === 'cleared';
    root.dataset.pencil = String(pencil);
    const line = pencilLine(tally, s);
    pencilLineEl.dataset.sum = String(line.sum);
    pencilLineEl.dataset.count = String(line.terms.length);
    pencilLineEl.textContent =
      line.terms.length > 0 ? t('n3.pencil.sum', { terms: line.terms.join(' + '), sum: line.sum }) : t('n3.pencil.empty');
    pencilWarnEl.textContent = pencilWarn ? t('n3.pencil.note') : '';
    pencilWarnEl.hidden = !pencilWarn;
    pencilToggleBtn.textContent = t(pencil ? 'n3.pencil.drop' : 'n3.pencil.take');
    pencilToggleBtn.setAttribute('aria-pressed', String(pencil));
    pencilErase.textContent = t('n3.pencil.erase');
    pencilErase.hidden = tally.length === 0;
  }

  function paintTray(): void {
    const sig = [ctx.locale, ctx.skin, picked?.id ?? '', locked(), pencil, tally.join(','), ...s.tape.tray.map((id) => faceSig(faceOf(id)) + id)].join('#');
    if (sig === sigs.tray) return;
    sigs.tray = sig;
    keepFocus(() => {
      const nodes = s.tape.tray.map((id) => {
        const f = faceOf(id);
        const b = button('n3-pick', 'n3-strip');
        markStrip(b, f);
        b.dataset.focus = `tray-${id}`;
        const on = picked?.id === id;
        b.dataset.picked = String(on);
        b.setAttribute('aria-pressed', String(on));
        b.setAttribute('aria-label', tallyLabel(id, stripLabel(f)));
        b.dataset.tallied = String(tally.includes(id));
        b.append(stripCard(f));
        if (tally.includes(id)) b.append(tickMark());
        return b;
      });
      tray.replaceChildren(...nodes);
    });
    trayEmpty.hidden = s.tape.tray.length > 0;
  }

  function paintBoard(): void {
    const slots = s.tape.board;
    const sig = [ctx.locale, ctx.skin, picked?.id ?? '', locked(), pencil, tally.join(','), ...slots.map((id) => (id ? faceSig(faceOf(id)) + id : '-'))].join('#');
    if (sig === sigs.board) return;
    sigs.board = sig;
    keepFocus(() => {
      const nodes = slots.map((id, i) => {
        const b = button('n3-clip', 'n3-clip');
        b.dataset.slot = String(i);
        b.dataset.focus = `clip-${i}`;
        const clipName = t('n3.board.clip', { n: i + 1 });
        const jaw = el('span', 'n3-jaw');
        jaw.setAttribute('aria-hidden', 'true');
        b.append(jaw);
        if (id) {
          const f = faceOf(id);
          markStrip(b, f);
          const on = picked?.id === id;
          b.dataset.picked = String(on);
          b.setAttribute('aria-pressed', String(on));
          b.setAttribute('aria-label', tallyLabel(id, `${clipName}${ctx.locale === 'en' ? ': ' : '：'}${stripLabel(f)}`));
          b.dataset.tallied = String(tally.includes(id));
          b.append(stripCard(f));
          if (tally.includes(id)) b.append(tickMark());
        } else {
          b.dataset.empty = 'true';
          b.setAttribute('aria-label', `${clipName}${ctx.locale === 'en' ? ': ' : '：'}${t('n3.board.empty')}`);
          b.append(el('span', 'n3-clip-empty', t('n3.board.empty')));
        }
        return b;
      });
      board.replaceChildren(...nodes);
    });
  }

  function paintLightbox(): void {
    const f = picked ? faceOf(picked.id) : null;
    const sig = [ctx.locale, ctx.skin, locked(), f ? faceSig(f) + f.id : '-'].join('#');
    if (sig === sigs.light) return;
    sigs.light = sig;
    lightTitle.textContent = t('n3.lightbox.title');
    lightPlate.textContent = t('n3.lightbox.plate');
    lightbox.dataset.holding = f ? f.kind : 'none';
    lightEmpty.textContent = f?.kind === 'note' ? t('n3.lightbox.note') : f ? '' : t('n3.lightbox.empty');
    if (!f || f.kind === 'note') {
      lightEmpty.hidden = false;
      lightHead.textContent = f ? t('n3.strip.note') : '';
      lightHead.hidden = !f;
      lightTail.hidden = true;
      lightTail.textContent = '';
      lightGrid.replaceChildren();
      lightGrid.hidden = true;
      return;
    }
    lightEmpty.hidden = true;
    lightHead.hidden = false;
    lightTail.hidden = false;
    lightGrid.hidden = false;
    lightHead.textContent = `${headText(f)} · ${t('n3.strip.full', { count: f.fullCount })} · ${t('n3.strip.from')}`;
    lightTail.textContent = t('n3.strip.tail', { count: f.tail });
    lightGrid.setAttribute('aria-label', headText(f));
    keepFocus(() => {
      const cells: HTMLElement[] = [];
      for (let r = 0; r < TAPE_ROWS; r++) {
        for (let c = 0; c < TAPE_COLS; c++) {
          const look = holeLook(f, r, c);
          const b = button('n3-hole', 'n3-hole');
          b.dataset.row = String(r);
          b.dataset.col = String(c);
          b.dataset.look = look;
          b.dataset.focus = `hole-${r}-${c}`;
          b.setAttribute('aria-label', t('n3.hole', { row: r + 1, col: c + 1, state: t(`n3.hole.${look}` as TextKey) }));
          cells.push(b);
        }
      }
      lightGrid.replaceChildren(...cells);
    });
  }

  function paintBell(): void {
    const seqs = bellSeqs(s);
    const sig = [ctx.locale, ctx.skin, seqs.length].join('#');
    bellTitle.textContent = t('n3.bell.title');
    bellPlate.textContent = t('n3.bell.plate');
    if (sig === sigs.bell) return;
    sigs.bell = sig;
    keepFocus(() => {
      bellKeys.replaceChildren(
        ...seqs.map((seq) => {
          const b = button('n3-bell-key', 'n3-bell-key');
          b.dataset.seq = String(seq);
          b.dataset.focus = `bell-${seq}`;
          b.textContent = String(seq);
          b.setAttribute('aria-label', `${t('n3.bell.title')} · ${seq}`);
          return b;
        }),
      );
    });
  }

  function paintPanel(): void {
    const ring = ringing(s);
    const sig = [ctx.locale, ctx.skin, ring, ...MACHINES.map((m) => s.levers[m].map((x) => (x ? 1 : 0)).join(''))].join('#');
    if (sig !== sigs.panel) {
      sigs.panel = sig;
      keepFocus(() => {
        machinesBox.replaceChildren(
          ...MACHINES.map((m) => {
            const row = el('div', 'n3-machine');
            row.dataset.machine = m;
            const lamp = machineLamp(s.levers, m, ring);
            row.dataset.lamp = lamp;
            const bulb = el('i', 'n3-bulb');
            bulb.setAttribute('aria-hidden', 'true');
            const name = el('span', 'n3-machine-name', t(`n3.machine.${m}` as TextKey));
            const lampText = el('span', 'n3-machine-lamp', t(`n3.lamp.${lamp}` as TextKey));
            const levers = el('span', 'n3-levers');
            MACHINE_NEEDS[m].forEach((lane, i) => {
              const up = s.levers[m][i] === true;
              const b = button('n3-lever', 'n3-lever');
              b.dataset.machine = m;
              b.dataset.lever = String(i);
              b.dataset.lane = lane;
              b.dataset.up = String(up);
              b.dataset.focus = `lever-${m}-${i}`;
              b.setAttribute('aria-pressed', String(up));
              b.setAttribute(
                'aria-label',
                t('n3.lever', {
                  machine: t(`n3.machine.${m}` as TextKey),
                  lane: t(`n3.lane.${lane}` as TextKey),
                  state: t(up ? 'n3.lever.up' : 'n3.lever.down'),
                }),
              );
              const slotEl = el('span', 'n3-lever-slot');
              slotEl.setAttribute('aria-hidden', 'true');
              const knob = el('i', 'n3-lever-knob');
              slotEl.append(knob);
              b.append(slotEl, el('span', 'n3-lever-lane', t(`n3.lane.${lane}` as TextKey)));
              levers.append(b);
            });
            row.append(bulb, name, lampText, levers);
            // 待命：收报机拿齐了但电报机不响——刻字说的是它自己的工作方式，不点名别的机器
            if (lamp === 'standby') row.append(el('span', 'n3-machine-note', t('n3.lamp.standby.note')));
            return row;
          }),
        );
      });
    }
    machinesBox.querySelector<HTMLElement>('.n3-machine[data-machine="receiver"]')?.setAttribute('data-beckon', String(beckon));
    const used = powerHeld(s.levers);
    const full = breakerFull(s.levers);
    breaker.dataset.used = String(used);
    breaker.dataset.full = String(full);
    breaker.dataset.kick = String(fullKicks);
    if (breakerFlag.dataset.kicked !== String(fullKicks)) {
      // 满格「咔」：翻牌重新翻一次（先摘掉动画类、强制回流再挂上）
      breakerFlag.dataset.kicked = String(fullKicks);
      breakerFlag.classList.remove('kick');
      void breakerFlag.offsetWidth;
      breakerFlag.classList.add('kick');
    }
    breakerText.textContent = t('n3.breaker', { used, capacity: POWER_CAPACITY });
    breakerFlag.textContent = full ? t('n3.breaker.full') : '';
    breakerFlag.dataset.full = String(full);
    Array.from(breakerCells.children).forEach((c, i) => c.classList.toggle('on', i < used));
    // 镜子：和墙上同一套灯态（只看各自的杆子）
    mirrorTitle.textContent = t('n3.mirror.title');
    for (const { m, lamp, name } of mirrorLampEls) {
      lamp.dataset.lamp = machineLamp(s.levers, m, ring);
      name.textContent = t(`n3.machine.${m}` as TextKey);
    }
    mirrorBreaker.textContent = t('n3.breaker', { used, capacity: POWER_CAPACITY });
    mirrorBreaker.dataset.full = String(full);
    toPanel.textContent = t('n3.mirror.toPanel');
    toBoard.textContent = t('n3.mirror.toBoard');
    paintGridlock();
  }

  /** 预警灯、预警条与镜子里的细条：整块面板共用一只，只看预警条走了多久。 */
  function paintGridlock(): void {
    const ratio = Math.max(0, Math.min(1, s.gridlockMs / GRIDLOCK_MS));
    const stageNow = String(gridlockStage(s.gridlockMs));
    gridlock.dataset.level = ratio > 0 ? 'on' : 'off';
    gridlock.dataset.stage = stageNow;
    beacon.dataset.stage = stageNow;
    mirror.dataset.stage = stageNow;
    const paused = pause() === 'book' && s.status === 'working';
    gridlock.dataset.paused = String(paused);
    root.dataset.paused = pause() ?? '';
    gridlockText.textContent = paused ? t('n3.gridlock.book') : t('n3.gridlock');
    const width = `${Math.round(ratio * 100)}%`;
    gridlockFill.style.width = width;
    mirrorFill.style.width = width;
  }

  /**
   * 交接本：一份一条，逐词排开（019 的求救信读得出口气）；第三份最后那一组单独起一行、方框字，
   * 旁边一枚「翻开守则 · 第 6 页」（登记表页边：「那是写给你的……带下去。」）。
   * 交班之后才有的红笔一行：掺进来的那张假段的账（`forgedReveal` 交班前一律为 null）。
   */
  function paintLog(): void {
    const reveal = forgedReveal(s.tape);
    const sig = [ctx.locale, ctx.skin, s.tape.printouts.length, reveal ? `${reveal.stripId}:${reveal.where}` : '-'].join('#');
    logTitle.textContent = t('n3.log.title');
    logEmpty.textContent = t('n3.log.empty');
    logEmpty.hidden = s.tape.printouts.length > 0;
    if (sig === sigs.log) return;
    sigs.log = sig;
    const registerPage = bookPageNumber('register');
    keepFocus(() => {
      logList.replaceChildren(
        ...s.tape.printouts.map((words, i) => {
          const li = el('li', 'n3-log-item');
          li.dataset.telegram = String(i + 1);
          const said = el('span', 'n3-log-words');
          const group = words.find((w) => w === CODEBOOK_GROUP);
          words
            .filter((w) => w !== CODEBOOK_GROUP)
            .forEach((w, j) => {
              if (j > 0) said.append(el('span', 'n3-log-sep', ' / '));
              const word = el('span', 'n3-log-word', t(wordKey(w)));
              word.dataset.word = w;
              said.append(word);
            });
          li.append(el('strong', undefined, t('n3.log.item', { n: i + 1 })), said);
          if (group) {
            const row = el('p', 'n3-log-codebook');
            row.dataset.testid = 'n3-log-codebook';
            row.title = t('n3.log.codebook');
            row.append(el('span', 'n3-log-codebook-text', t(wordKey(group))));
            const open = button('n3-btn n3-notice-book', 'n3-log-book');
            open.dataset.page = 'register';
            open.dataset.focus = 'log-book';
            open.textContent = t('n3.notice.book', { page: registerPage });
            row.append(open);
            li.append(row);
          }
          if (reveal && i === TELEGRAM_COUNT - 1) {
            const red = el('p', 'n3-log-reveal');
            red.dataset.testid = 'n3-reveal';
            red.dataset.where = reveal.where;
            red.textContent = `${t('n3.reveal', { seq: reveal.seq, tail: reveal.forgedTail, sum: reveal.withForged, full: reveal.fullCount })}${
              ctx.locale === 'en' ? ' ' : ''
            }${t(reveal.where === 'discarded' ? 'n3.reveal.discarded' : 'n3.reveal.left')}`;
            li.append(red);
          }
          return li;
        }),
      );
    });
  }

  function paintHand(): void {
    handLine.textContent = t(pencil ? 'n3.hand.pencil' : picked ? (picked.from === 'tray' ? 'n3.hand.tray' : 'n3.hand.board') : 'n3.hand.none');
    hand.dataset.from = pencil ? 'pencil' : (picked?.from ?? 'none');
    backBtn.textContent = t('n3.hand.back');
    liftBtn.textContent = t('n3.hand.lift');
    discardBtn.textContent = t('n3.hand.discard');
    backBtn.hidden = !picked;
    liftBtn.hidden = picked?.from !== 'board';
    discardBtn.hidden = picked?.from !== 'tray';
  }

  function paintKey(): void {
    keyTitle.textContent = t('n3.key.title');
    keyPlate.textContent = t('n3.key.plate');
    keyCover.textContent = t('n3.key.cover');
    keyBtn.textContent = t('n3.key.press');
    keyOpen.textContent = coverOpen ? t('n3.key.open') : '';
    keyBox.dataset.cover = coverOpen ? 'open' : 'closed';
    keyCover.hidden = coverOpen;
    keyBtn.hidden = !coverOpen;
  }

  function paintSkinSwitch(): void {
    skinSwitch.setAttribute('aria-checked', String(ctx.skin === 'museum'));
    skinSwitch.setAttribute('aria-label', t('ui.skin.switch', { name: t(`ui.skin.${ctx.skin}`) }));
    skinSwitch.setAttribute('aria-disabled', String(toolsLocked()));
    skinLabel.textContent = t('ui.skin.label');
    for (const opt of skinOpts) {
      const id = opt.dataset.skin as Skin;
      opt.textContent = t(`ui.skin.${id}`);
      opt.dataset.on = String(id === ctx.skin);
    }
  }

  function toolsLocked(): boolean {
    return ending !== null || layerOpen();
  }

  function paintTools(): void {
    paintSkinSwitch();
    lang.paint(ctx.locale, t, toolsLocked());
    if (bgm) {
      bgm.setSkin(ctx.skin);
      bgm.setMood(night3Mood(s, booted, ending !== null));
      music.paint(bgm, t);
      root.dataset.music = bgm.status;
      root.dataset.bgm = bgm.mood;
    }
  }

  function paintEnding(): void {
    if (ending) {
      window.clearTimeout(rewindTimer);
      root.dataset.ending = ending.id;
      endingLayer.dataset.phase = 'stamp';
      const keys = endingKeys3(ending.id);
      endingStamp.textContent = t(keys.title);
      endingCaption.textContent = t(keys.caption);
      endingRewind.textContent = t('ending.rewind');
      endingFiled.dataset.filed = ending.filing;
      endingFiled.textContent =
        ending.filing === 'new'
          ? t('ending.filed.new', { count: collected.length, total: NIGHT3_ENDING_IDS.length })
          : t('ending.filed.again');
      const print = ending.print;
      endingPrint.hidden = !print;
      if (print) {
        const title = el('p', 'n3-print-title', t('n3.print.title'));
        const lines = print.map((line) => {
          const p = el('p', 'n3-print-line', t(printKey(line)));
          p.dataset.flaw = line.flaw;
          return p;
        });
        endingPrint.replaceChildren(title, ...lines);
      }
    } else if (endingLayer.dataset.phase === 'stamp') {
      endingLayer.dataset.phase = 'rewind';
      rewindTimer = window.setTimeout(() => {
        delete root.dataset.ending;
        delete endingLayer.dataset.phase;
        // 收起后清空：隐藏层的字仍算在 textContent 里，切语言后会留下旧语言的字
        for (const node of [endingStamp, endingCaption, endingFiled, endingRewind]) node.textContent = '';
        endingPrint.replaceChildren();
      }, REWIND_DURATION_MS);
    }
  }
  let rewindTimer = 0;

  function paint(): void {
    root.dataset.booted = String(booted);
    root.dataset.status = s.status;
    root.dataset.stage = String(s.tape.stage);
    root.dataset.ringing = String(ringing(s));
    root.dataset.picked = picked?.id ?? '';
    root.dataset.locale = ctx.locale;
    root.lang = ctx.locale;
    plateName.textContent = t('n3.plate');
    plateShift.textContent = t('n3.shift');
    archiveText.textContent = t('n3.archive', { count: collected.length, total: NIGHT3_ENDING_IDS.length });
    Array.from(lamps.children).forEach((c, i) => c.classList.toggle('lit', collected.includes(NIGHT3_ENDING_IDS[i]!)));
    stage.textContent =
      s.status === 'cleared' ? t('n3.stage.done') : t('n3.stage', { n: Math.min(s.tape.stage + 1, TELEGRAM_COUNT), total: TELEGRAM_COUNT });
    trayTitle.textContent = t('n3.bay.tray');
    boardTitle.textContent = t('n3.bay.board');
    panelTitle.textContent = t('n3.bay.panel');
    trayCard.dataset.state = ringing(s) ? 'live' : s.status === 'cleared' ? 'solved' : 'idle';
    boardCard.dataset.state = picked ? 'live' : s.status === 'cleared' ? 'solved' : 'idle';
    panelCard.dataset.state = MACHINES.some((m) => isFull(s.levers, m)) ? 'live' : 'idle';
    ringLine.textContent = t(ringing(s) ? 'n3.ring.on' : 'n3.ring.off');
    ringLine.dataset.on = String(ringing(s));
    trayName.textContent = t('n3.tray.title');
    trayCount.textContent = t('n3.tray.count', { count: s.tape.tray.length });
    trayEmpty.textContent = t('n3.tray.empty');
    boardName.textContent = t('n3.board.title');
    boardPlate.textContent = t('n3.board.plate');
    sendBtn.textContent = t('n3.send');
    sendPlate.textContent = t('n3.send.plate');
    panelPlate.textContent = t('n3.panel.plate');
    const n = s.notice;
    notice.textContent = n ? t(noticeKey(n)) : '';
    notice.dataset.notice = n ?? '';
    // 拿着铅笔时不挂旧提示（WO-18 审计意见 2）；放下铅笔后提示仍是引擎原样
    notice.hidden = !n || pencil;
    noticeRow.hidden = !n || pencil;
    const bookPage = n ? noticePage3(n) : null;
    noticeBook.hidden = !bookPage;
    noticeBook.dataset.page = bookPage ?? '';
    noticeBook.textContent = bookPage ? t('n3.notice.book', { page: bookPageNumber(bookPage) }) : '';
    cleared.textContent = s.status === 'cleared' ? t('n3.cleared') : '';
    cleared.hidden = s.status !== 'cleared';
    exit.textContent = t(exitConfirm ? 'console.exit.confirm' : 'console.exit');
    exit.dataset.confirm = String(exitConfirm);
    exit.setAttribute('aria-disabled', String(ending !== null || layerOpen()));
    briefing.paint();
    demo.paint();
    paintStep();
    paintDemoReplay();
    paintTray();
    paintBoard();
    paintLightbox();
    paintBell();
    paintPanel();
    paintLog();
    paintHand();
    paintKey();
    paintPencil();
    paintShow();
    paintWall(); // 合着也照当前语言重画：隐藏层的字仍算在 textContent 里（与盖章层同一个坑）
    folder.paint(0);
    paintTools();
    paintSpeaker();
  }

  // ── 状态推进 ──
  function commit(next: Night3State): void {
    if (next === s) return;
    const prev = s;
    s = next;
    picked = pickedAfter(s, picked);
    tally = pencilAfter(tally, s);
    if (next.status === 'cleared') pencil = false;
    for (const cue of deriveNight3Cues(prev, next)) sound(cue);
    panelFeedback(prev, next);
    if (next.status === 'fault' && prev.status !== 'fault') {
      const id = night3Ending(next)!;
      const filed = fileNight3Ending(collected, id);
      collected = filed.collected;
      deaths += 1;
      fell.push(id);
      closeLayers(true); // 盖章不盖在档案柜底下
      const print = next.tape.lastPrint && next.tape.status === 'fault' ? next.tape.lastPrint : null;
      ending = { id, at: performance.now(), filing: filed.filing, print };
      closeCover();
      paintEnding();
      persist();
    }
    if (next.status === 'cleared') picked = null;
    if (next.status === 'cleared' && prev.status !== 'cleared') {
      startShow();
      persist();
    }
    paint();
  }

  // ── 扬声器与面板声光（WO-17）──
  const deck = createSoundDeck();
  if (options.muted) deck.setMuted(true);
  function sound(cue: CueId): void {
    root.dataset.cue = cue;
    deck.play(cue);
  }
  function panelFeedback(prev: Night3State, next: Night3State): void {
    for (const cue of night3PanelCues(prev, next, ctx.skin)) sound(cue);
    if (breakerFull(next.levers) && !breakerFull(prev.levers) && next.status !== 'fault') fullKicks += 1;
    if (bellRang(prev, next)) {
      beckon = true;
      window.clearTimeout(beckonTimer);
      beckonTimer = window.setTimeout(() => {
        beckon = false;
        paintPanel();
      }, BECKON_MS);
    }
  }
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

  /** 玩家做了一步：护盖自己合上，然后推进现场。 */
  function act(next: Night3State): void {
    if (locked()) return;
    closeCover();
    if (next === s) {
      paint();
      return;
    }
    commit(next);
  }

  function closeCover(): void {
    if (!coverOpen) return;
    coverOpen = false;
    window.clearTimeout(coverTimer);
  }

  // 托盘：点一张＝拿起，再点一次＝放回
  tray.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-testid="n3-strip"]');
    if (!b || locked()) return;
    const id = b.dataset.id!;
    if (pencil) {
      jot(id);
      return;
    }
    picked = picked?.id === id ? null : { from: 'tray', id };
    closeCover();
    paint();
  });
  // 拼接台：手上有纸带就夹上去（夹子上已有的退回托盘 / 互换）；空手点夹着的纸带＝拿起
  board.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-testid="n3-clip"]');
    if (!b || locked()) return;
    const slot = Number(b.dataset.slot);
    const here = s.tape.board[slot] ?? null;
    if (pencil) {
      if (here) jot(here);
      return;
    }
    if (picked) {
      if (picked.from === 'board' && here === picked.id) {
        picked = null;
        closeCover();
        paint();
        return;
      }
      const id = picked.id;
      picked = null;
      act(night3Place(s, id, slot));
      return;
    }
    if (here) {
      picked = { from: 'board', id: here };
      closeCover();
      paint();
    }
  });
  /** 铅笔点一张纸带：记下或划掉它段尾印着的孔数；附言没有段尾。 */
  function jot(id: string): void {
    const next = pencilToggle(tally, s, id);
    tally = next.tally;
    pencilWarn = next.refused === 'note';
    closeCover();
    paint();
  }
  function setPencil(on: boolean): void {
    pencil = on;
    pencilWarn = false;
    if (on) picked = null;
    paint();
  }
  pencilToggleBtn.addEventListener('click', () => {
    if (locked()) return;
    closeCover();
    setPencil(!pencil);
  });
  pencilErase.addEventListener('click', () => {
    if (locked()) return;
    tally = [];
    pencilWarn = false;
    paint();
  });
  noticeBook.addEventListener('click', () => {
    const page = noticeBook.dataset.page;
    if (page) folder.openAt(page);
  });
  logList.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-testid="n3-log-book"]');
    if (b?.dataset.page) folder.openAt(b.dataset.page);
  });

  backBtn.addEventListener('click', () => {
    picked = null;
    closeCover();
    paint();
  });
  liftBtn.addEventListener('click', () => {
    if (picked?.from !== 'board') return;
    const slot = s.tape.board.indexOf(picked.id);
    picked = null;
    act(night3Lift(s, slot));
  });
  discardBtn.addEventListener('click', () => {
    if (picked?.from !== 'tray') return;
    const id = picked.id;
    picked = null;
    act(night3Discard(s, id));
  });
  lightGrid.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-testid="n3-hole"]');
    if (!b || !picked) return;
    act(night3Patch(s, picked.id, Number(b.dataset.row), Number(b.dataset.col)));
  });
  bellKeys.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-testid="n3-bell-key"]');
    if (!b) return;
    act(ringBell(s, Number(b.dataset.seq)));
  });
  sendBtn.addEventListener('click', () => {
    picked = null;
    act(night3Send(s));
  });
  machinesBox.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-testid="n3-lever"]');
    if (!b) return;
    act(pullLever(s, b.dataset.machine as MachineId, Number(b.dataset.lever)));
  });
  toPanel.addEventListener('click', () => {
    panelCard.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  });
  toBoard.addEventListener('click', () => {
    boardCard.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  });
  keyCover.addEventListener('click', () => {
    if (locked()) return;
    const step = keyCoverStep(coverOpen, 'key');
    coverOpen = step.open;
    window.clearTimeout(coverTimer);
    coverTimer = window.setTimeout(() => {
      coverOpen = false;
      paintKey();
    }, KEY_COVER_MS);
    paintKey();
    keyBtn.focus();
  });
  keyBtn.addEventListener('click', () => {
    if (locked() || !coverOpen) return;
    const step = keyCoverStep(coverOpen, 'key');
    coverOpen = step.open;
    window.clearTimeout(coverTimer);
    if (step.pressed) commit(pressKey(s));
  });

  // ── 档案柜 · B4、交班四拍与《异常复盘档案 #03》（WO-19）──
  function paintWallClock(): void {
    const pct = gridlockPercent(s.gridlockMs);
    wallClock.textContent = pct > 0 ? t('n3.wall.gridlock.on', { pct }) : t('n3.wall.gridlock.off');
    wallClock.dataset.on = String(pct > 0);
  }
  function paintWall(): void {
    wallTitle.textContent = t('n3.wall.title');
    wallSub.textContent = t('wall.sub');
    wallClose.textContent = t('wall.close');
    paintWallClock();
    night3Wall(collected).forEach((slot, i) => {
      const card = wallCards[i]!;
      card.dataset.filed = String(slot.filed);
      const [, stampEl, captionEl] = card.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      stampEl.textContent = slot.filed ? t(slot.title) : t('wall.empty');
      captionEl.textContent = slot.filed ? t(slot.caption) : '';
      captionEl.hidden = !slot.filed;
    });
  }
  function paintShow(): void {
    radioName.textContent = t('n3.radio.name');
    radio.dataset.lit = String(beat === 2);
    root.dataset.show = String(beat);
    showCard.hidden = s.status !== 'cleared';
    showTitle.textContent = t('n3.show.title');
    showNoteLine.textContent = t('n3.show.note');
    showNoteLine.hidden = beat < 1;
    lastNote.hidden = beat < 1;
    lastNoteHead.textContent = t('n3.strip.note');
    lastNoteText.textContent = t('n3.show.lastNote');
    showRadio.hidden = beat < 2;
    showRadio.dataset.lit = String(beat === 2);
    showRadioText.textContent = t('n3.show.radio');
    printer.hidden = beat < 4;
    slipNote.textContent = t('printer.slip');
    slip.textContent = t('n3.printer.take');
  }
  /** 交班四拍：最后一组停住（交班铃已在送译那一下）→ 最后一张附言 → 对讲机绿灯一闪 → 打印机吐纸。不等任何操作。 */
  function startShow(): void {
    showTimers.forEach((id) => window.clearTimeout(id));
    const at = (ms: number, next: number, cue: CueId | null, scroll = false) =>
      window.setTimeout(() => {
        beat = next;
        if (cue) sound(cue);
        paintShow();
        if (scroll) showCard.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      }, ms);
    showTimers = [
      at(N3_SHOW.lastNote, 1, 'n3.lastNote', true),
      at(N3_SHOW.radio, 2, 'n3.radio'),
      at(N3_SHOW.radioOff, 3, null),
      at(N3_SHOW.printer, 4, 'printer'),
    ];
  }
  let opener: HTMLElement | null = null;
  function openLayer(layer: HTMLElement, from: HTMLElement, focus: HTMLElement): void {
    opener = from;
    layer.hidden = false;
    root.dataset.layer = layer === wall ? 'wall' : 'debrief';
    folder.setOpen(false);
    paint();
    focus.focus({ preventScroll: true });
  }
  /** 合上档案柜与复盘档案（合上就收走纸页）；`quiet` = 出事时顺手合上，不响抽屉声、不还焦点。 */
  function closeLayers(quiet = false): boolean {
    if (!layerOpen()) return false;
    if (!wall.hidden && !quiet) sound('drawer');
    wall.hidden = true;
    debrief.hidden = true;
    debrief.replaceChildren();
    delete root.dataset.layer;
    if (!quiet) opener?.focus({ preventScroll: true });
    opener = null;
    paint();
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
    const doc = renderDebrief03(s, { locale: ctx.locale, skin: ctx.skin, fell, collected });
    const focus = renderDebriefSheet(debrief, doc, () => closeLayers(), 'n3-debrief-title');
    openLayer(debrief, slip, focus);
  });

  // ── 氛围拨杆、语言拨钮、收音机 ──
  let retuneTimer = 0;
  let noteTimer = 0;
  /** 纸条记住自己是哪一句，切语言时按新语言重画（WO-19 审计意见 1）。 */
  let noteKey: TextKey | null = null;
  let noteParams: Record<string, string | number> | undefined;
  function paintNote(): void {
    if (noteKey && !skinNote.hidden) skinNote.textContent = t(noteKey, noteParams);
  }
  function retune(note: string): void {
    if (!reducedMotion()) {
      window.clearTimeout(retuneTimer);
      root.classList.remove('retune');
      void root.offsetWidth;
      root.classList.add('retune');
      retuneTimer = window.setTimeout(() => root.classList.remove('retune'), RETUNE_MS);
    }
    skinNote.textContent = note;
    skinNote.hidden = false;
    window.clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => {
      skinNote.hidden = true;
      skinNote.textContent = '';
      noteKey = null;
    }, SKIN_NOTE_MS);
  }
  function prefs(): void {
    options.onPrefs?.({ locale: ctx.locale, skin: ctx.skin, music: bgm?.enabled ?? true, muted: deck.muted });
  }
  function persist(): void {
    options.onSave?.({ collected, cleared: s.status === 'cleared', usedMs: onDutyMs });
  }
  skinSwitch.addEventListener('click', () => {
    if (toolsLocked()) return;
    ctx.skin = nextSkin(ctx.skin);
    root.dataset.skin = ctx.skin;
    syncSearchParam('skin', ctx.skin);
    applyDocumentLocale(ctx.locale, t('ui.title'));
    paint();
    noteKey = 'n3.skin.switched';
    noteParams = { name: t(`ui.skin.${ctx.skin}`) };
    retune(t(noteKey, noteParams));
    prefs();
  });
  lang.node.addEventListener('click', () => {
    if (toolsLocked()) return;
    ctx.locale = nextLocale(ctx.locale);
    syncSearchParam('lang', ctx.locale);
    applyDocumentLocale(ctx.locale, t('ui.title'));
    paint();
    if (noteKey) noteParams = { name: t(`ui.skin.${ctx.skin}`) };
    paintNote();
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
    if (deck.status !== deckBefore) paintSpeaker();
    if (!bgm) return;
    const before = bgm.status;
    bgm.unlock();
    if (bgm.status !== before) paintTools();
  };
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('keydown', unlockAudio, true);

  // ── 离岗 ──
  let exitConfirm = false;
  let exitTimer = 0;
  exit.addEventListener('click', () => {
    if (!options.onExit || ending !== null || layerOpen()) return;
    if (hasLiveNight3(s, deaths) && !exitConfirm) {
      exitConfirm = true;
      paint();
      window.clearTimeout(exitTimer);
      exitTimer = window.setTimeout(() => {
        exitConfirm = false;
        paint();
      }, EXIT_CONFIRM_MS);
      return;
    }
    window.clearTimeout(exitTimer);
    options.onExit();
  });

  // ── 计时 ──
  let lastTick = performance.now();
  function tick(): void {
    const now = performance.now();
    const step = Math.min(MAX_STEP_MS, Math.max(0, now - lastTick));
    lastTick = now;
    if (ending) {
      if (now - ending.at >= BAD_ENDING_DURATION_MS) {
        ending = null;
        paintEnding();
        s = rewindNight3(s);
        picked = pickedAfter(s, picked);
        tally = pencilAfter(tally, s);
        paint();
      }
      return;
    }
    if (root.dataset.paused !== (pause() ?? '')) paintGridlock(); // 手机抽屉拉开 / 合上
    if (document.hidden || s.status !== 'working') return;
    if (pause() !== null) {
      paintGridlock(); // 预警条上写「翻阅守则中 · 台面停表」
      return; // WO-24A：演示中、翻阅守则时台面停表（收报与互等预警条都等你）
    }
    onDutyMs += step;
    const next = tickNight3(s, step);
    if (next === s) return;
    if (next.status !== s.status || next.tape !== s.tape || next.levers !== s.levers) {
      commit(next);
      return;
    }
    const prev = s;
    s = next; // 只有计时在走（收报进度、互等预警条）
    panelFeedback(prev, next); // 预警滴答
    paintGridlock();
    if (!wall.hidden) paintWallClock();
  }

  function endBoot(): void {
    if (booted) return;
    booted = true;
    lastTick = performance.now();
    window.setInterval(tick, TICK_MS);
    paint();
  }
  // 翻阅守则停表（WO-24A，同第二夜）：桌面点守则夹里的东西 → 停；点台面任何地方 → 走
  folder.node.addEventListener(
    'click',
    () => {
      if (narrow() || !booted || demoOn) return;
      bookHold = true;
      paintGridlock();
    },
    true,
  );
  desk.addEventListener(
    'pointerdown',
    (e) => {
      if (!bookHold || folder.node.contains(e.target as Node)) return;
      bookHold = false;
      paintGridlock();
    },
    true,
  );
  demoReplay.addEventListener('click', () => {
    if (locked()) return;
    bookHold = false;
    openDemo();
  });
  document.addEventListener('keydown', (e) => {
    if (demoOn) {
      demo.key(e);
      return;
    }
    if (!booted) {
      briefing.key(e);
      return;
    }
    if (e.key === 'Escape') {
      if (closeLayers()) return;
      if (folder.isOpen() && narrow()) {
        folder.setOpen(false);
        return;
      }
      if (pencil && !locked()) {
        setPencil(false);
        return;
      }
      if (picked && !locked()) {
        picked = null;
        paint();
      }
      return;
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ending === null && !layerOpen()) {
      const focus = document.activeElement;
      const free = !focus || focus === document.body || folder.node.contains(focus);
      if (!free) return;
      if (narrow() && !folder.isOpen()) return;
      e.preventDefault();
      if (!narrow()) bookHold = true; // 翻守则也算翻阅
      folder.turn(e.key === 'ArrowRight' ? 1 : -1);
      paintGridlock();
    }
  });

  applyDocumentLocale(ctx.locale, t('ui.title'));
  paint();
  return { root };
}
