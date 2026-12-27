/**
 * 第四夜 B5 对讲室 · 外间对讲台（WO-23，UI 层）。
 *
 * 只调 `engine/night4.ts` 的动作（`night4TurnRing / Ask / Accuse / Reply / Listen`、`rewindNight4`），
 * 不直接碰 `radio.ts` 的动作。
 *
 * 纪律（规格 §1.2–1.7、§3；STATE「第四夜对讲机引擎速查」）：玩家看得见的只有交接本上的五个方框字、
 * 拨号盘（外圈的数、内圈的字、拨了几格）、两路频道说出口的话，与录音条上每一句的波形（`waveShape` 照实画）。
 * 本文件**不得**读一句话是谁说的（`Utterance.speaker`），不得调用判对错、判复读、判哪一路是回声的纯函数；
 * 拨号盘拨对时不亮灯、不出声；录音条上所有波形同一种颜色，不标哪两条一样；同一行里两格永远按频道一、频道二排
 * （日志里 019 总是先说，照日志先后排就等于把他标了出来）。`tests/night4-desk.test.ts` 扫源码守着。
 *
 * 版面：顶部状态条 → 台面（双频道对讲机 / 拨号盘与交接本、问回拆穿键 / 录音条 / 019 说 / 墙上收台面板 /
 * 守则夹 #04）；盖章层（3 秒）→ 0.5 秒倒带。声音、档案柜 · B5 覆盖层与终章由 WO-25 接上。
 *
 * WO-24：守则夹 #04 六页（第 4 页 018 的纸条、第 5 页今晚的八行，红笔点一行划掉 / 再点擦掉，最多两笔），
 * 收台面板四只把手（点一下扳到另一头）与带护盖的「执行」→ `night4Toggle / night4Strike / night4Execute`；
 * `#BE-22`～`#BE-24` 照常盖章倒带（把手与红笔原样），交班落一枚金章「已交班 · 封线 / 上楼」，登记表本班一行签退。
 * 纪律（规格 §1.8 末条）：不读哪两行是被改的、不判把手拉对没有；红笔划对、把手拉对时不亮灯、不出声。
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
  CHANNELS,
  DIAL_SIZE,
  asksLeft,
  boxGroup,
  waveShape,
  type ChannelId,
  type RadioState,
  type UtteranceKind,
} from '../engine/radio';
import { HANDLES, HANDLES_START, type Finale, type HandleId, type Handles } from '../engine/wrapUp';
import type { CueId } from '../engine/feedback';
import type { Note021 } from '../engine/hub';
import {
  FINALE_BEATS,
  FINALE_END,
  HISS_EVERY_MS,
  NOTE_021,
  NOTE_BEAT,
  deriveNight4Cues,
  endingScene,
  finaleBeat,
  finaleCaption,
  floorsDark,
  hissCue,
  linesDark,
  night4Wall,
  noteGlyphs,
  renderDebrief04,
  stepCount,
  type EndingScene,
} from '../engine/night4Feedback';
import { NIGHT4_RULEBOOK, dutyClock, type RadioRegisterLive, type WrapLive } from '../engine/rulebook';
import {
  NIGHT4_ENDING_IDS,
  isPanelPowered,
  night4Accuse,
  night4Ask,
  night4Ending,
  night4Execute,
  night4Finale,
  night4Listen,
  night4Phase,
  night4Reply,
  night4Strike,
  night4Toggle,
  night4TurnRing,
  rewindNight4,
  type Night4EndingId,
  type Night4Notice,
  type Night4State,
} from '../engine/night4';
import type { BgmMood } from '../engine/bgm';
import type { BgmPlayer } from './bgm';
import { createSoundDeck } from './audio';
import { mountBriefing } from './briefing';
import { renderDebriefSheet } from './console';
import { mountFolder } from './folder';
import { GLYPH_STROKES, glyphId, glyphNode } from './glyphs';
import { applyDocumentLocale, createLangSwitch, createMusicButton, syncSearchParam } from './toolbar';

// ─────────────────────────── 纯函数（不碰 DOM） ───────────────────────────

export { GLYPH_STROKES, glyphId };

/**
 * 拨号盘上外圈每个数对着内圈哪个字（下标为外圈的数 0–9，值为字的序号）。
 * 守则第九条：内圈往前拨 r 格，外圈的 d 对着第 (d + r) 个字。只是把盘面画出来，不判断拨对没有。
 */
export function dialFace(ring: number): number[] {
  return Array.from({ length: DIAL_SIZE }, (_, d) => (((d + ring) % DIAL_SIZE) + DIAL_SIZE) % DIAL_SIZE);
}

/** 录音条上的一格：一路频道说的一句。**不带**这一句是谁说的。 */
export interface StripCell {
  readonly id: string;
  readonly channel: ChannelId;
  readonly kind: UtteranceKind;
  readonly round: number | null;
  readonly digit: number | null;
  readonly clip: string | null;
  /** 能不能点住当凭据：只有「某一问里的回答」（报了数的、或听不清的那一句）。 */
  readonly pickable: boolean;
}

export type StripRowKind = 'opening' | 'round' | 'after';

/** 录音条上的一行：开场一行两格、每一问一行两格（频道一在左、频道二在右），其余每句单独一行。 */
export interface StripRow {
  readonly key: string;
  readonly kind: StripRowKind;
  readonly round: number | null;
  /** 这一问玩家报的数（只有 round 行有）。 */
  readonly ask: number | null;
  readonly cells: readonly StripCell[];
}

function channelOrder(a: StripCell, b: StripCell): number {
  return CHANNELS.indexOf(a.channel) - CHANNELS.indexOf(b.channel);
}

/** 把今晚的对讲记录排成录音条。只读每一句的频道、种类、第几问、说出口的数与波形来源。 */
export function stripRows(r: RadioState): StripRow[] {
  const rows: { key: string; kind: StripRowKind; round: number | null; ask: number | null; cells: StripCell[] }[] = [];
  const roundRow = new Map<number, (typeof rows)[number]>();
  let opening: (typeof rows)[number] | null = null;
  for (const u of r.log) {
    const answerLike = (u.kind === 'answer' || u.kind === 'static') && u.round !== null;
    const cell: StripCell = {
      id: u.id,
      channel: u.channel,
      kind: u.kind,
      round: u.round,
      digit: u.digit,
      clip: u.clip,
      pickable: answerLike,
    };
    if (u.kind === 'opening') {
      if (!opening) {
        opening = { key: 'opening', kind: 'opening', round: null, ask: null, cells: [] };
        rows.push(opening);
      }
      opening.cells.push(cell);
      continue;
    }
    if (answerLike) {
      let row = roundRow.get(u.round!);
      if (!row) {
        row = { key: `round-${u.round}`, kind: 'round', round: u.round, ask: r.rounds[u.round!]?.n ?? null, cells: [] };
        roundRow.set(u.round!, row);
        rows.push(row);
      }
      row.cells.push(cell);
      continue;
    }
    rows.push({ key: `after-${u.id}`, kind: 'after', round: u.round, ask: null, cells: [cell] });
  }
  for (const row of rows) row.cells.sort(channelOrder);
  return rows;
}

export type ChannelLamp = 'idle' | 'talk' | 'hiss' | 'steady';

export interface ChannelFace {
  readonly lamp: ChannelLamp;
  /** 这一路最近说的一句；被拆穿的那一路只剩沙沙声（null）。 */
  readonly last: StripCell | null;
}

/** 一路频道的灯与最近一句：被拆穿只剩沙沙声；接通后另一路的灯常亮；其余两路的灯一样闪。 */
export function channelFace(r: RadioState, ch: ChannelId): ChannelFace {
  if (r.exposed === ch) return { lamp: 'hiss', last: null };
  const cells = stripRows(r).flatMap((row) => row.cells.filter((c) => c.channel === ch));
  const last = cells[cells.length - 1] ?? null;
  if (r.status === 'linked') return { lamp: 'steady', last };
  return { lamp: last ? 'talk' : 'idle', last };
}

/** 一句话 → 字典键与参数。 */
export function sayText(cell: Pick<StripCell, 'kind' | 'digit'>): { key: TextKey; params: Record<string, number> } {
  const params: Record<string, number> = cell.digit === null ? {} : { digit: cell.digit };
  return { key: `n4.say.${cell.kind}` as TextKey, params };
}

/** 波形：一条 clip 一种样子；接通那一句比别的长（规格 §6）；听不清的一律同一片静电。 */
export const STATIC_WAVE: readonly number[] = [0.2, 0.32, 0.18, 0.28, 0.22, 0.3, 0.16, 0.26, 0.24, 0.31, 0.19, 0.27];
export function wavePoints(seed: Night4State['radio']['seed'], cell: Pick<StripCell, 'kind' | 'clip'>): readonly number[] {
  if (cell.clip === null) return STATIC_WAVE;
  return waveShape(seed, cell.clip, cell.kind === 'linked' ? 40 : 24);
}

export type LocalNotice = 'pickFirst' | 'pickLine';

export function noticeKey4(n: Night4Notice | LocalNotice): TextKey {
  return `n4.notice.${n}` as TextKey;
}

export function endingKeys4(id: Night4EndingId): { title: TextKey; caption: TextKey } {
  return { title: `ending.${id}` as TextKey, caption: `ending.${id}.caption` as TextKey };
}

/** 结局入柜：新的记一张，已有的「此档案已在柜中」。 */
export function fileNight4Ending(
  collected: readonly Night4EndingId[],
  id: Night4EndingId,
): { collected: readonly Night4EndingId[]; filing: 'new' | 'again' } {
  if (collected.includes(id)) return { collected, filing: 'again' };
  return { collected: NIGHT4_ENDING_IDS.filter((e) => e === id || collected.includes(e)), filing: 'new' };
}

/** 本层有没有「现场」：出过事、拨过内圈、问过数、拆穿过、听过 019 说话、扳过把手或动过红笔，离岗时要按两次。 */
export function hasLiveNight4(s: Night4State, deaths: number): boolean {
  if (s.status === 'cleared') return false;
  if (deaths > 0 || s.status !== 'working') return true;
  const handlesMoved = HANDLES.some((h) => s.wrap.handles[h] !== HANDLES_START[h]);
  return s.radio.ring !== 0 || s.radio.rounds.length > 0 || s.radio.exposed !== null || s.heard > 0 || handlesMoved || s.wrap.struck.length > 0;
}

/** 守则第 5 页的现场：页上八行照印的先后、红笔划掉的行；面板上电（且没交班）才能拿红笔划。不带哪两行是被改的。 */
export function rulesLive(s: Night4State): WrapLive {
  return { lines: s.wrap.lines, struck: s.wrap.struck, live: isPanelPowered(s) && s.status !== 'cleared' };
}

/** 对讲登记表本班一行：这段对话问过几个数、认出了没有；交班后签退栏写交班时刻（23:00 起算在岗分钟）。 */
export function registerLive(s: Night4State, onDutyMs: number): RadioRegisterLive {
  return {
    asks: s.radio.rounds.length,
    linked: night4Phase(s) !== 'radio',
    signOut: s.status === 'cleared' ? dutyClock(onDutyMs) : null,
  };
}

/** 一只把手现在在哪一头：铭牌下刻的字（拉对拉错外观一样）。 */
export function handleFace(handles: Handles, h: HandleId): { on: boolean; key: TextKey } {
  const on = handles[h];
  return { on, key: `n4.handle.${h}.${on ? 'on' : 'off'}` as TextKey };
}

export function finaleKey(f: Finale): TextKey {
  return `n4.finale.${f}` as TextKey;
}

/** 守则夹 #04 某一页的页码（1 起）；找不到为 0。 */
export function bookPageNumber4(pageId: string): number {
  return NIGHT4_RULEBOOK.findIndex((p) => p.id === pageId) + 1;
}

/** 提示提到条款时，「翻开守则」翻到哪一页（只翻页，不给结论）。 */
export function noticePage4(n: Night4Notice | LocalNotice): string | null {
  switch (n) {
    case 'noAsksLeft': // 第五条
    case 'nothingToAnswer': // 第七、八条
    case 'pickLine': // 第六条：凭据
      return 'asks';
    case 'strikeLimit': // 第十条旁：改了两行，红笔两笔
    case 'panelOff': // 第十条：收台
      return 'wrap';
    default:
      return null;
  }
}

/** 「执行」护盖掀开后多久自己合上。 */
export const EXECUTE_COVER_MS = 4000;

/**
 * 第四夜的收音机情绪：盖章时静音；有人问着你数时紧一点。`hush`：终章「上楼」走到楼梯口，
 * 旧收音机的声音从楼下一路跟上来，到这里才听不见（规格 §7）。
 */
export function night4Mood(s: Night4State, booted: boolean, endingShown: boolean, hush = false): BgmMood {
  if (endingShown || s.status === 'fault' || hush) return 'hush';
  if (s.status === 'cleared') return 'cleared';
  if (!booted) return 'calm';
  return s.radio.pending !== null ? 'tense' : 'calm';
}

/** 点住的那一句现在还在录音条上、还能点吗（倒带后录音条清空就松手）。 */
export function heldAfter(r: RadioState, held: Held): Held {
  if (!held) return null;
  const cell = stripRows(r)
    .flatMap((row) => row.cells)
    .find((c) => c.pickable && c.round === held.round && c.channel === held.channel);
  return cell && r.exposed === null && r.status === 'listening' ? held : null;
}

export type Held = { readonly round: number; readonly channel: ChannelId } | null;

// ─────────────────────────── 挂载 ───────────────────────────

const TICK_MS = 200;
const EXIT_CONFIRM_MS = 3000;
const RETUNE_MS = 320;
const SKIN_NOTE_MS = 2400;
const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Night4Options {
  readonly skin: Skin;
  readonly locale?: Locale;
  readonly bgm?: BgmPlayer;
  readonly collected?: readonly Night4EndingId[];
  /** 扬声器静音偏好（四夜共用 `save.muted`，WO-25 起第四夜也有扬声器）。 */
  readonly muted?: boolean;
  onPrefs?(prefs: { readonly locale: Locale; readonly skin: Skin; readonly music: boolean; readonly muted: boolean }): void;
  /** 出事入柜、交班与贴好纸条时回调：`main.ts` 经 `hub.night4Result` / `recordFinale` / `recordNote` 写进存档。 */
  onSave?(report: Night4Report): void;
  onExit?(): void;
}

export interface Night4Report {
  readonly collected: readonly Night4EndingId[];
  readonly cleared: boolean;
  readonly usedMs: number;
  /** 交班走的拉法（没交班为 null）。 */
  readonly finale: Finale | null;
  /** 「上楼」时贴到电梯厅的那张纸条（没写为 null）。 */
  readonly note: Note021 | null;
}

export interface Night4Handle {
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

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function waveNode(points: readonly number[], className = 'n4-wave'): SVGSVGElement {
  const w = points.length * 4;
  const node = svg('svg', { viewBox: `0 0 ${w} 20`, class: className, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const d = points
    .map((p, i) => {
      const x = i * 4 + 2;
      const h = Math.max(0.6, p * 9);
      return `M${x} ${10 - h}V${10 + h}`;
    })
    .join('');
  node.append(svg('path', { d, class: 'n4-wave-line' }));
  return node;
}

/** 终章里 019 的剪影：只画轮廓，不画脸；手里一支红笔（规格 §7）。 */
function silhouette(): SVGSVGElement {
  const node = svg('svg', { viewBox: '0 0 80 160', class: 'n4-fin-person', 'aria-hidden': 'true' });
  node.append(
    svg('circle', { cx: 40, cy: 24, r: 14, class: 'n4-fin-body' }),
    svg('path', { d: 'M20 156V78c0-22 8-36 20-36s20 14 20 36v78z', class: 'n4-fin-body' }),
    svg('path', { d: 'M58 70l12 38-6 2-12-34z', class: 'n4-fin-body' }),
    svg('path', { d: 'M66 98l8 30', class: 'n4-fin-pen' }),
  );
  return node;
}

const SCENE_WAVE: readonly number[] = [0.3, 0.6, 0.85, 0.5, 0.95, 0.4, 0.7, 0.55, 0.9, 0.35, 0.65, 0.45, 0.8, 0.3];

/** 盖章层里的小场景：只照出事那一刻的把手位置与结局编号画，不读哪两行被改。 */
function sceneNodes(scene: EndingScene, t: (key: TextKey) => string, cut: ChannelId | null = null): HTMLElement[] {
  const lamp = (on: boolean, label: string) => {
    const box = el('span', 'n4-scene-lamp');
    box.dataset.on = String(on);
    const dot = el('i');
    dot.setAttribute('aria-hidden', 'true');
    box.append(dot, el('span', undefined, label));
    return box;
  };
  switch (scene.id) {
    case 'BE-19':
    case 'BE-20': {
      const box = el('div', 'n4-scene-waves');
      box.append(waveNode(SCENE_WAVE, 'n4-wave n4-scene-wave'));
      if (scene.id === 'BE-20') box.append(waveNode(SCENE_WAVE, 'n4-wave n4-scene-wave n4-scene-wave-2'));
      return [box];
    }
    case 'BE-21': {
      const box = el('div', 'n4-scene-lamps');
      // 被指着的那一路「咔」地断了，另一路还亮着
      box.append(...CHANNELS.map((ch) => lamp(ch !== (cut ?? 'ch1'), t(`n4.ch.${ch}` as TextKey))));
      return [box];
    }
    case 'BE-22': {
      const row = el('div', 'n4-scene-handles');
      for (const h of HANDLES) {
        const face = handleFace(scene.handles, h);
        const mini = el('span', 'n4-scene-handle');
        mini.dataset.handle = h;
        mini.dataset.on = String(face.on);
        // 都不拉：四只都不动，封线闸与应急梯门描边（纹丝不动），墙上两条守则自己抖；都拉：四只一起抖
        mini.dataset.still = String(scene.variant === 'neither');
        mini.dataset.key = String(scene.variant === 'neither' && (h === 'seal' || h === 'stairs'));
        const lever = el('i', 'n4-handle-lever');
        lever.setAttribute('aria-hidden', 'true');
        mini.append(lever, el('span', 'n4-scene-handle-name', t(`n4.handle.${h}` as TextKey)), el('span', 'n4-scene-handle-state', t(face.key)));
        row.append(mini);
      }
      const out: HTMLElement[] = [row];
      if (scene.variant === 'neither') {
        const rules = el('div', 'n4-scene-rules');
        rules.append(el('span', 'n4-scene-rule'), el('span', 'n4-scene-rule'));
        out.push(rules);
      }
      return out;
    }
    case 'BE-23': {
      const door = el('div', 'n4-scene-door');
      for (let i = 0; i < 3; i++) door.append(el('i', 'n4-scene-ring'));
      return [door];
    }
    case 'BE-24': {
      const stairs = el('div', 'n4-scene-stairs');
      for (let i = 0; i < 5; i++) {
        const step = el('i', 'n4-scene-step');
        step.style.setProperty('--k', String(i));
        stairs.append(step);
      }
      return [stairs];
    }
  }
}

function narrow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px)').matches;
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function mountNight4(host: HTMLElement, initial: Night4State, options: Night4Options): Night4Handle {
  let s = initial;
  const ctx: { locale: Locale; skin: Skin } = { locale: options.locale ?? 'zh-CN', skin: options.skin };
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, ctx, params);
  const bgm = options.bgm;

  let collected: readonly Night4EndingId[] = [...(options.collected ?? [])];
  let deaths = 0;
  let onDutyMs = 0;
  let booted = false;
  let pick: number | null = null;
  let held: Held = null;
  let local: LocalNotice | null = null;
  /** 最近一次动作在哪一块：提示写在那一块下面（对讲台 / 收台面板与守则第 5 页）。 */
  let area: 'desk' | 'panel' = 'desk';
  /** 「执行」的护盖掀开了没有。 */
  let armed = false;
  let armTimer = 0;
  let ending: { id: Night4EndingId; at: number; filing: 'new' | 'again'; channel: ChannelId | null; scene: EndingScene | null } | null = null;
  /** 本局出过的事（按先后，可重复）：复盘档案 #04 的倒带次数与「问了两遍」。 */
  const fell: Night4EndingId[] = [];
  /** 被拆穿那一路的沙沙声：攒够 HISS_EVERY_MS 响一阵。 */
  let hissMs = 0;
  let hissN = 0;
  /** 终章：交班后走了多久、走到第几拍、层开着没有。 */
  let fin: { finale: Finale; ms: number; beat: number } | null = null;
  let finOpen = false;
  /** 「上楼」的纸条：格数（1～9）、写了几个字、贴好没有。 */
  let noteCount = 1;
  let noteWritten = 0;
  let notePinnedNote: Note021 | null = null;
  let noteTimers: number[] = [];
  // 扬声器（WO-25）：声音只经 deriveNight4Cues（看得见的变化）与终章节拍表发出
  const deck = createSoundDeck();
  if (options.muted) deck.setMuted(true);

  const root = el('div', 's0 n4');
  root.dataset.skin = ctx.skin;
  root.dataset.night = '4';
  root.append(el('div', 'crt-layer crt-scan'), el('div', 'crt-layer crt-vignette'));

  // ── 顶部状态条 ──
  const bar = el('header', 'bar');
  const plate = el('div', 'plate');
  const plateName = el('strong', 'plate-name');
  const plateShift = el('span', 'plate-shift');
  plate.append(plateName, plateShift);
  const archive = button('archive n4-archive', 'n4-archive');
  archive.setAttribute('aria-haspopup', 'dialog');
  archive.setAttribute('aria-controls', 'n4-wall');
  const archiveText = el('span', 'archive-text');
  archiveText.setAttribute('aria-live', 'polite');
  const lamps = el('span', 'archive-lamps');
  lamps.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < NIGHT4_ENDING_IDS.length; i++) lamps.append(el('i'));
  archive.append(archiveText, lamps);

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
  bar.append(plate, archive, tools);
  const skinNote = el('p', 'skin-note');
  skinNote.dataset.testid = 'skin-note';
  skinNote.setAttribute('role', 'status');
  skinNote.hidden = true;

  // ── 台面 ──
  const desk = el('main', 'n4-desk');
  const bay = (id: string): [HTMLElement, HTMLElement, HTMLElement] => {
    const card = el('section', 'bay n4-bay');
    card.dataset.bay = id;
    const head = el('header', 'bay-head');
    const lamp = el('span', 'bay-lamp');
    lamp.setAttribute('aria-hidden', 'true');
    const h = el('h2', 'bay-title');
    head.append(lamp, h);
    const inner = el('div', 'n4-screen');
    card.append(head, inner);
    desk.append(card);
    return [card, h, inner];
  };

  // 双频道对讲机
  const [radioCard, radioTitle, radioInner] = bay('radio');
  const channelViews = CHANNELS.map((ch) => {
    const box = el('div', 'n4-ch');
    box.dataset.testid = `n4-ch-${ch}`;
    box.dataset.channel = ch;
    const head = el('div', 'n4-ch-head');
    const lampDot = el('i', 'n4-ch-lamp');
    lampDot.setAttribute('aria-hidden', 'true');
    const name = el('span', 'n4-ch-name');
    const state = el('span', 'n4-ch-state');
    head.append(lampDot, name, state);
    const window_ = el('div', 'n4-ch-window');
    const caption = el('p', 'n4-ch-say');
    caption.setAttribute('aria-live', 'polite');
    box.append(head, window_, caption);
    radioInner.append(box);
    return { ch, box, name, state, window_, caption, sig: '' };
  });
  const radioRow = el('div', 'n4-ch-row');
  radioRow.append(...channelViews.map((v) => v.box));
  radioInner.append(radioRow);

  // 拨号盘与交接本
  const [dialCard, dialTitle, dialInner] = bay('dial');
  const book = el('div', 'n4-book');
  const bookTitle = el('p', 'n4-book-title');
  const bookRow = el('div', 'n4-book-row');
  bookRow.dataset.testid = 'n4-book';
  for (const g of boxGroup(s.radio.turn)) bookRow.append(glyphNode(g, 'n4-glyph n4-book-glyph'));
  const bookNote = el('p', 'n4-book-note');
  book.append(bookTitle, bookRow, bookNote);

  const dial = el('div', 'n4-dial');
  dial.dataset.testid = 'n4-dial';
  const dialFaceNode = el('div', 'n4-dial-face');
  const outerBtns: HTMLButtonElement[] = [];
  const innerSlots: HTMLElement[] = [];
  for (let d = 0; d < DIAL_SIZE; d++) {
    const angle = `${d * (360 / DIAL_SIZE)}deg`;
    const outer = button('n4-outer', 'n4-outer');
    outer.dataset.digit = String(d);
    outer.style.setProperty('--a', angle);
    const num = el('span', 'n4-outer-num', String(d));
    outer.append(num);
    outerBtns.push(outer);
    const inner = el('span', 'n4-inner');
    inner.dataset.testid = 'n4-inner';
    inner.dataset.digit = String(d);
    inner.style.setProperty('--a', angle);
    innerSlots.push(inner);
    dialFaceNode.append(outer, inner);
  }
  const hub = el('div', 'n4-dial-hub');
  const turned = el('p', 'n4-dial-turned');
  turned.dataset.testid = 'n4-turned';
  hub.append(turned);
  dialFaceNode.append(hub);
  const turnRow = el('div', 'n4-turn-row');
  const backBtn = button('n4-btn n4-turn', 'n4-turn-back');
  backBtn.textContent = '◀';
  const fwdBtn = button('n4-btn n4-turn', 'n4-turn-forward');
  fwdBtn.textContent = '▶';
  turnRow.append(backBtn, fwdBtn);
  dial.append(dialFaceNode, turnRow);

  const legend = el('div', 'n4-legend');
  const legendTitle = el('p', 'n4-legend-title');
  const legendRow = el('div', 'n4-legend-row');
  legendRow.dataset.testid = 'n4-legend';
  const legendCells = Array.from({ length: DIAL_SIZE }, (_, d) => {
    const cell = el('span', 'n4-legend-cell');
    cell.dataset.digit = String(d);
    legendRow.append(cell);
    return cell;
  });
  legend.append(legendTitle, legendRow);

  const keys = el('div', 'n4-keys');
  const pickLine = el('p', 'n4-pick');
  pickLine.dataset.testid = 'n4-pick';
  const askBtn = button('n4-key n4-key-ask', 'n4-ask');
  const askName = el('strong', 'n4-key-name');
  const askPlate = el('span', 'n4-key-plate');
  askBtn.append(askName, askPlate);
  const replyBtn = button('n4-key n4-key-reply', 'n4-reply');
  const replyName = el('strong', 'n4-key-name');
  const replyPlate = el('span', 'n4-key-plate');
  replyBtn.append(replyName, replyPlate);
  const keyRow = el('div', 'n4-key-row');
  keyRow.append(askBtn, replyBtn);
  const asksLine = el('p', 'n4-asks');
  asksLine.dataset.testid = 'n4-asks';
  const accuseBtn = button('n4-key n4-key-accuse', 'n4-accuse');
  const accuseName = el('strong', 'n4-key-name');
  const accusePlate = el('span', 'n4-key-plate');
  accuseBtn.append(accuseName, accusePlate);
  const heldLine = el('p', 'n4-held');
  heldLine.dataset.testid = 'n4-held';
  const notice = el('p', 'n4-notice');
  notice.dataset.testid = 'n4-notice';
  notice.setAttribute('role', 'status');
  const noticeBook = button('n4-btn n4-book-btn', 'n4-notice-book');
  noticeBook.hidden = true;
  keys.append(pickLine, keyRow, asksLine, accuseBtn, heldLine, notice, noticeBook);
  dialInner.append(book, dial, legend, keys);

  // 录音条
  const [stripCard, stripTitle, stripInner] = bay('strip');
  const stripEmpty = el('p', 'n4-empty');
  const stripList = el('ol', 'n4-strip');
  stripList.dataset.testid = 'n4-strip';
  stripInner.append(stripEmpty, stripList);

  // 019 说
  const [briefCard, briefTitle, briefInner] = bay('brief');
  const briefEmpty = el('p', 'n4-empty');
  const briefList = el('ol', 'n4-brief');
  briefList.dataset.testid = 'n4-brief';
  const listenBtn = button('n4-key n4-key-listen', 'n4-listen');
  const listenName = el('strong', 'n4-key-name');
  const listenPlate = el('span', 'n4-key-plate');
  listenBtn.append(listenName, listenPlate);
  briefInner.append(briefEmpty, briefList, listenBtn);

  // 墙上收台面板：电源灯、四只把手、带护盖的「执行」、提示与「翻开守则 · 第 5 页」、交班金章（WO-24）
  const [panelCard, panelTitle, panelInner] = bay('panel');
  const panel = el('div', 'n4-panel');
  panel.dataset.testid = 'n4-panel';
  const panelLamp = el('p', 'n4-panel-lamp');
  const panelLampDot = el('i');
  panelLampDot.setAttribute('aria-hidden', 'true');
  const panelLampText = el('span');
  panelLamp.append(panelLampDot, panelLampText);
  const handleRow = el('div', 'n4-handles');
  const handleViews = HANDLES.map((h: HandleId) => {
    const box = button('n4-handle', 'n4-handle');
    box.dataset.handle = h;
    box.dataset.on = String(HANDLES_START[h]);
    box.setAttribute('role', 'switch');
    const lever = el('i', 'n4-handle-lever');
    lever.setAttribute('aria-hidden', 'true');
    const name = el('span', 'n4-handle-name');
    const state = el('span', 'n4-handle-state');
    box.append(lever, name, state);
    handleRow.append(box);
    return { h, box, name, state };
  });
  const execBox = el('div', 'n4-exec');
  const execBtn = button('n4-exec-key', 'n4-execute');
  const execName = el('strong', 'n4-key-name');
  const execPlate = el('span', 'n4-key-plate');
  execBtn.append(execName, execPlate);
  execBox.append(execBtn);
  const panelNotice = el('p', 'n4-notice n4-panel-notice');
  panelNotice.dataset.testid = 'n4-panel-notice';
  panelNotice.setAttribute('role', 'status');
  const panelBook = button('n4-btn n4-book-btn', 'n4-panel-book');
  panelBook.dataset.page = 'wrap';
  const handoff = el('div', 'n4-handoff');
  handoff.dataset.testid = 'n4-handoff';
  handoff.hidden = true;
  const handoffStamp = el('p', 'n4-handoff-stamp');
  const handoffLine = el('p', 'n4-handoff-line');
  const handoffAgain = button('n4-btn n4-handoff-again', 'n4-finale-again');
  handoffAgain.hidden = true;
  handoff.append(handoffStamp, handoffLine, handoffAgain);
  panel.append(panelLamp, handleRow, execBox, panelNotice, panelBook, handoff);
  panelInner.append(panel);

  // 守则夹 #04（WO-24）：宽屏一列常驻、手机上底部抽屉；第 5 页八行与登记表本班一行随现场
  const folder = mountFolder({
    pages: NIGHT4_RULEBOOK,
    testid: 'rulebook',
    handleKey: 'rb4.handle',
    context: () => ({ locale: ctx.locale, skin: ctx.skin, wrap: rulesLive(s), radioRegister: registerLive(s, onDutyMs) }),
    t,
  });
  folder.node.classList.add('n4-folder');
  const { turn: flipPage } = folder; // 只翻守则的页（源码纪律：本文件别处不许出现读格数的写法）
  const folderNotice = el('p', 'n4-notice n4-folder-notice');
  folderNotice.dataset.testid = 'n4-folder-notice';
  folderNotice.setAttribute('role', 'status');
  folder.node.querySelector('.folder-nav')?.before(folderNotice);
  desk.classList.add('has-folder');
  desk.append(folder.scrim, folder.node);

  // ── 进场简报（WO-24A：手动翻页三页，翻完才开表）与盖章层 ──
  const briefing = mountBriefing({ night: 4, t: (key, params) => t(key, params), onDone: () => endBoot() });

  const endingLayer = el('div', 'ending');
  endingLayer.setAttribute('role', 'alert');
  endingLayer.dataset.testid = 'ending';
  const endingStamp = el('p', 'ending-stamp');
  const endingCaption = el('p', 'ending-caption');
  const endingFiled = el('p', 'ending-filed');
  const endingRewind = el('p', 'ending-rewind');
  // WO-25：盖章层里一块小场景（#BE-22 按都拉 / 都不拉分两种演出），只照出事那一刻的把手位置画
  const sceneBox = el('div', 'n4-scene');
  sceneBox.dataset.testid = 'n4-scene';
  sceneBox.setAttribute('role', 'img');
  endingLayer.append(endingStamp, sceneBox, endingCaption, endingFiled, endingRewind);

  // ── 档案柜 · B5 与《异常复盘档案 #04》（WO-25） ──
  const wall = el('div', 'wall');
  wall.hidden = true;
  wall.id = 'n4-wall';
  wall.dataset.testid = 'wall';
  wall.setAttribute('role', 'dialog');
  wall.setAttribute('aria-modal', 'true');
  const wallPanel = el('div', 'wall-panel');
  const wallHead = el('header', 'wall-head');
  const wallTitle = el('h2', 'wall-title');
  wallTitle.id = 'n4-wall-title';
  wall.setAttribute('aria-labelledby', wallTitle.id);
  const wallSub = el('p', 'wall-sub');
  const wallClose = button('wall-close', 'wall-close');
  wallHead.append(wallTitle, wallSub, wallClose);
  const wallGrid = el('ol', 'wall-grid');
  const wallCards = NIGHT4_ENDING_IDS.map((id) => {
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

  // ── 终章（WO-25，规格 §7）：金章落定后全屏升起；两种拉法各走一条 ──
  const finLayer = el('div', 'n4-finale');
  finLayer.dataset.testid = 'n4-finale';
  finLayer.hidden = true;
  finLayer.setAttribute('role', 'dialog');
  finLayer.setAttribute('aria-modal', 'true');
  const finPanel = el('div', 'n4-fin-panel');
  finPanel.tabIndex = -1;
  const finTitle = el('h2', 'n4-fin-title');
  finTitle.id = 'n4-fin-title';
  finLayer.setAttribute('aria-labelledby', finTitle.id);
  const finStage = el('div', 'n4-fin-stage');
  const finRows = el('ol', 'n4-fin-rows');
  finRows.dataset.testid = 'n4-fin-rows';
  const finFigure = el('div', 'n4-fin-figure');
  finFigure.dataset.testid = 'n4-fin-figure';
  finFigure.setAttribute('role', 'img');
  finFigure.append(silhouette());
  const finMemo = el('figure', 'n4-fin-memo');
  finMemo.dataset.testid = 'n4-fin-memo';
  const finMemoText = el('blockquote', 'n4-fin-memo-text');
  const finMemoBy = el('figcaption', 'n4-fin-memo-by');
  finMemo.append(finMemoText, finMemoBy);
  finStage.append(finRows, finFigure, finMemo);
  const finCaption = el('p', 'n4-fin-caption');
  finCaption.dataset.testid = 'n4-fin-caption';
  finCaption.setAttribute('aria-live', 'polite');
  const finSignout = el('p', 'n4-fin-signout');
  finSignout.dataset.testid = 'n4-fin-signout';

  // 「上楼」：给 021 的纸条（格数 1～9，0 不算；字由老办法算，不由玩家乱填）
  const noteBox = el('section', 'n4-fin-note');
  noteBox.dataset.testid = 'n4-note';
  const noteTitle = el('h3', 'n4-fin-note-title');
  const notePlain = el('p', 'n4-fin-note-plain');
  const noteCountRow = el('div', 'n4-fin-note-count');
  const noteBack = button('n4-btn n4-turn', 'n4-note-back');
  noteBack.textContent = '◀';
  const noteCountText = el('span', 'n4-fin-note-n');
  noteCountText.dataset.testid = 'n4-note-count';
  const noteFwd = button('n4-btn n4-turn', 'n4-note-forward');
  noteFwd.textContent = '▶';
  noteCountRow.append(noteBack, noteCountText, noteFwd);
  const noteLegend = el('div', 'n4-legend-row n4-fin-note-legend');
  noteLegend.dataset.testid = 'n4-note-legend';
  const noteLegendCells = Array.from({ length: DIAL_SIZE }, (_, d) => {
    const cell = el('span', 'n4-legend-cell');
    cell.dataset.digit = String(d);
    noteLegend.append(cell);
    return cell;
  });
  const noteHint = el('p', 'n4-fin-note-hint');
  const noteSlots = el('div', 'n4-fin-note-slots');
  noteSlots.dataset.testid = 'n4-note-glyphs';
  const noteSlotEls = NOTE_021.map((d) => {
    const slot = el('span', 'n4-fin-note-slot');
    slot.dataset.digit = String(d);
    slot.append(el('small', 'n4-fin-note-digit', String(d)), el('span', 'n4-fin-note-mark'));
    noteSlots.append(slot);
    return slot;
  });
  const noteWrite = button('n4-key n4-fin-note-write', 'n4-note-write');
  const notePin = button('n4-key n4-fin-note-pin', 'n4-note-pin');
  // WO-27：五个字写满、还没贴之前，可以擦掉重写（不必再去改格数）
  const noteRewrite = button('n4-btn n4-fin-note-rewrite', 'n4-note-rewrite');
  const notePinned = el('p', 'n4-fin-note-pinned');
  noteBox.append(noteTitle, notePlain, noteCountRow, noteLegend, noteHint, noteSlots, noteWrite, notePin, noteRewrite, notePinned);

  const finFoot = el('div', 'n4-fin-foot');
  const finPrinter = el('div', 'printer n4-fin-printer');
  const finSlipNote = el('p', 'printer-note');
  const finSlip = button('printer-slip', 'printer-slip');
  finSlip.setAttribute('aria-haspopup', 'dialog');
  finPrinter.append(finSlipNote, finSlip);
  const finClose = button('n4-btn n4-fin-close', 'n4-finale-close');
  finFoot.append(finPrinter, finClose);
  finPanel.append(finTitle, finStage, finCaption, finSignout, noteBox, finFoot);
  finLayer.append(finPanel);

  root.append(bar, skinNote, desk, endingLayer, finLayer, wall, debrief, briefing.node);
  host.replaceChildren(root);

  // ── 画 ──
  function channelName(ch: ChannelId): string {
    return t(`n4.ch.${ch}` as TextKey);
  }

  function paintChannels(): void {
    for (const v of channelViews) {
      const face = channelFace(s.radio, v.ch);
      v.box.dataset.lamp = face.lamp;
      v.name.textContent = channelName(v.ch);
      v.state.textContent = t(`n4.lamp.${face.lamp}` as TextKey);
      if (face.last === null) {
        v.caption.textContent = t(face.lamp === 'hiss' ? 'n4.say.hiss' : 'n4.say.none');
        v.caption.dataset.kind = face.lamp === 'hiss' ? 'hiss' : 'none';
        delete v.caption.dataset.digit;
      } else {
        const say = sayText(face.last);
        v.caption.textContent = t(say.key, say.params);
        v.caption.dataset.kind = face.last.kind;
        if (face.last.digit === null) delete v.caption.dataset.digit;
        else v.caption.dataset.digit = String(face.last.digit);
      }
      const sig = face.last ? `${face.last.id}|${face.lamp}` : face.lamp;
      if (sig !== v.sig) {
        v.sig = sig;
        v.window_.replaceChildren(waveNode(face.last ? wavePoints(s.radio.seed, face.last) : STATIC_WAVE, 'n4-wave n4-ch-wave'));
        v.window_.dataset.quiet = String(face.last === null && face.lamp !== 'hiss');
      }
    }
  }

  function paintDial(): void {
    const face = dialFace(s.radio.ring);
    root.dataset.ring = String(s.radio.ring);
    outerBtns.forEach((b, d) => {
      b.setAttribute('aria-pressed', String(pick === d));
      b.setAttribute('aria-label', t('n4.dial.outer', { n: d }));
    });
    innerSlots.forEach((slot, d) => {
      const g = face[d]!;
      if (slot.dataset.glyph !== glyphId(g)) {
        slot.dataset.glyph = glyphId(g);
        slot.replaceChildren(glyphNode(g));
      }
    });
    legendCells.forEach((cell, d) => {
      const g = face[d]!;
      if (cell.dataset.glyph !== glyphId(g)) {
        cell.dataset.glyph = glyphId(g);
        cell.replaceChildren(el('span', 'n4-legend-num', String(d)), glyphNode(g));
      }
      cell.dataset.on = String(pick === d);
    });
    turned.textContent = t('n4.dial.turned', { n: s.radio.ring });
    backBtn.setAttribute('aria-label', t('n4.dial.back'));
    fwdBtn.setAttribute('aria-label', t('n4.dial.forward'));
    legendTitle.textContent = t('n4.dial.legend');
  }

  function paintKeys(): void {
    pickLine.textContent = pick === null ? t('n4.dial.pick.none') : t('n4.dial.pick', { n: pick });
    root.dataset.pick = pick === null ? '' : String(pick);
    const shown = pick === null ? '—' : String(pick);
    askName.textContent = t('n4.ask');
    askPlate.textContent = `${t('n4.ask.plate')} · ${shown}`;
    replyName.textContent = t('n4.reply');
    replyPlate.textContent = `${t('n4.reply.plate')} · ${shown}`;
    asksLine.textContent = t('n4.asks', { left: asksLeft(s.radio) });
    accuseName.textContent = t('n4.accuse');
    accusePlate.textContent = t('n4.accuse.plate');
    heldLine.textContent = held ? t('n4.accuse.picked', { n: held.round + 1, channel: channelName(held.channel) }) : '';
    heldLine.hidden = !held;
    const n: Night4Notice | LocalNotice | null = local ?? (area === 'desk' ? s.notice : null);
    notice.textContent = n ? t(noticeKey4(n)) : '';
    notice.dataset.notice = n ?? '';
    notice.hidden = !n;
    const page = n ? noticePage4(n) : null;
    noticeBook.hidden = !page;
    noticeBook.dataset.page = page ?? '';
    noticeBook.textContent = page ? t('n4.notice.book', { page: bookPageNumber4(page) }) : '';
    const linked = night4Phase(s) !== 'radio';
    for (const b of [askBtn, replyBtn, accuseBtn, backBtn, fwdBtn, ...outerBtns]) b.setAttribute('aria-disabled', String(locked()));
    keys.dataset.linked = String(linked);
  }

  let stripSig = '';
  function paintStrip(): void {
    const rows = stripRows(s.radio);
    stripEmpty.textContent = t('n4.strip.empty');
    stripEmpty.hidden = rows.length > 0;
    const sig = `${ctx.locale}|${ctx.skin}|${rows.map((r) => r.cells.map((c) => c.id).join(',')).join('/')}|${held ? `${held.round}${held.channel}` : ''}|${s.radio.exposed ?? ''}|${s.radio.status}`;
    if (sig === stripSig) return;
    stripSig = sig;
    const items = rows.map((row) => {
      const li = el('li', 'n4-row');
      li.dataset.kind = row.kind;
      const label =
        row.kind === 'opening'
          ? t('n4.strip.opening')
          : row.kind === 'round'
            ? t('n4.strip.round', { n: (row.round ?? 0) + 1, ask: row.ask ?? '' })
            : t('n4.strip.after');
      li.append(el('p', 'n4-row-label', label));
      const cellsBox = el('div', 'n4-row-cells');
      for (const c of row.cells) {
        const say = sayText(c);
        const text = t(say.key, say.params);
        const node: HTMLElement = c.pickable ? button('n4-cell', 'n4-cell') : el('div', 'n4-cell');
        node.dataset.channel = c.channel;
        node.dataset.kind = c.kind;
        if (c.round !== null) node.dataset.round = String(c.round);
        node.dataset.digit = c.digit === null ? '' : String(c.digit);
        if (c.pickable) {
          const on = held !== null && held.round === c.round && held.channel === c.channel;
          node.setAttribute('aria-pressed', String(on));
          node.setAttribute('aria-label', `${label} · ${channelName(c.channel)} · ${text}`);
          node.addEventListener('click', () => {
            if (locked()) return;
            local = null;
            held = on ? null : { round: c.round!, channel: c.channel };
            paint();
            stripList.querySelector<HTMLElement>(`[data-testid="n4-cell"][data-round="${c.round}"][data-channel="${c.channel}"]`)?.focus();
          });
        }
        const ch = el('span', 'n4-cell-ch', channelName(c.channel));
        const say_ = el('span', 'n4-cell-say', text);
        node.append(ch, waveNode(wavePoints(s.radio.seed, c)), say_);
        cellsBox.append(node);
      }
      li.append(cellsBox);
      return li;
    });
    stripList.replaceChildren(...items);
    stripList.dataset.rows = String(rows.length);
  }

  function paintBrief(): void {
    briefEmpty.textContent = t('n4.brief.empty');
    briefEmpty.hidden = s.heard > 0;
    const lines = Array.from({ length: s.heard }, (_, i) => {
      const li = el('li', 'n4-brief-line', t(`n4.line.${i + 1}` as TextKey));
      li.dataset.line = String(i + 1);
      return li;
    });
    briefList.replaceChildren(...lines);
    listenName.textContent = t('n4.listen');
    listenPlate.textContent = t('n4.listen.plate');
    const canHear = night4Phase(s) === 'briefing';
    listenBtn.hidden = night4Phase(s) === 'radio';
    listenBtn.dataset.ready = String(canHear);
    listenBtn.setAttribute('aria-disabled', String(locked() || !canHear));
    root.dataset.heard = String(s.heard);
  }

  function paintPanel(): void {
    const powered = isPanelPowered(s);
    panel.dataset.powered = String(powered);
    panelLampText.textContent = t(powered ? 'n4.panel.on' : 'n4.panel.off');
    for (const v of handleViews) {
      const face = handleFace(s.wrap.handles, v.h);
      const name = t(`n4.handle.${v.h}` as TextKey);
      const state = t(face.key);
      v.box.dataset.on = String(face.on);
      v.box.setAttribute('aria-checked', String(face.on));
      v.box.setAttribute('aria-label', t('n4.handle.toggle', { name, state }));
      v.name.textContent = name;
      v.state.textContent = state;
    }
    execBtn.dataset.armed = String(armed);
    execName.textContent = t('n4.execute');
    execPlate.textContent = t(armed ? 'n4.execute.armed' : 'n4.execute.cover');
    execBtn.title = t('n4.execute.plate');
    const n = area === 'panel' ? s.notice : null;
    for (const node of [panelNotice, folderNotice]) {
      node.textContent = n ? t(noticeKey4(n)) : '';
      node.dataset.notice = n ?? '';
      node.hidden = !n;
    }
    panelBook.textContent = t('n4.notice.book', { page: bookPageNumber4('wrap') });
    const finale = night4Finale(s);
    handoff.hidden = finale === null;
    panel.dataset.finale = finale ?? '';
    handoffStamp.textContent = finale ? t('n4.handoff.stamp', { finale: t(finaleKey(finale)) }) : '';
    handoffLine.textContent = finale ? t('n4.handoff.line') : '';
    handoffAgain.hidden = !fin || fin.beat < FINALE_END || finOpen;
    handoffAgain.textContent = finale ? t('n4.fin.title', { finale: t(finaleKey(finale)) }) : '';
    root.dataset.powered = String(powered);
    root.dataset.finale = finale ?? '';
    root.dataset.struck = s.wrap.struck.join(',');
    root.dataset.handles = HANDLES.map((h) => (s.wrap.handles[h] ? '1' : '0')).join('');
    folder.paint(0);
  }

  function paintSkinSwitch(): void {
    skinSwitch.setAttribute('aria-checked', String(ctx.skin === 'museum'));
    skinSwitch.setAttribute('aria-label', t('ui.skin.switch', { name: t(`ui.skin.${ctx.skin}`) }));
    skinSwitch.setAttribute('aria-disabled', String(locked()));
    skinLabel.textContent = t('ui.skin.label');
    for (const opt of skinOpts) {
      const id = opt.dataset.skin as Skin;
      opt.textContent = t(`ui.skin.${id}`);
      opt.dataset.on = String(id === ctx.skin);
    }
  }

  function paintTools(): void {
    paintSkinSwitch();
    lang.paint(ctx.locale, t, locked());
    if (bgm) {
      bgm.setSkin(ctx.skin);
      bgm.setMood(night4Mood(s, booted, ending !== null, finaleHush()));
      music.paint(bgm, t);
      root.dataset.music = bgm.status;
      root.dataset.bgm = bgm.mood;
    }
  }

  let rewindTimer = 0;
  function paintEnding(): void {
    if (ending) {
      window.clearTimeout(rewindTimer);
      root.dataset.ending = ending.id;
      endingLayer.dataset.phase = 'stamp';
      const keys4 = endingKeys4(ending.id);
      endingStamp.textContent = t(keys4.title);
      endingCaption.textContent = t(keys4.caption, ending.channel ? { channel: channelName(ending.channel) } : {});
      endingRewind.textContent = t('ending.rewind');
      endingFiled.dataset.filed = ending.filing;
      const scene = ending.scene;
      sceneBox.dataset.scene = scene?.id ?? '';
      sceneBox.dataset.variant = scene?.variant ?? '';
      endingLayer.dataset.variant = scene?.variant ?? '';
      sceneBox.setAttribute('aria-label', scene ? t(`n4.scene.${scene.id}${scene.variant ? `.${scene.variant}` : ''}` as TextKey) : '');
      sceneBox.replaceChildren(...(scene ? sceneNodes(scene, t, ending.channel) : []));
      endingFiled.textContent =
        ending.filing === 'new'
          ? t('ending.filed.new', { count: collected.length, total: NIGHT4_ENDING_IDS.length })
          : t('ending.filed.again');
    } else if (endingLayer.dataset.phase === 'stamp') {
      endingLayer.dataset.phase = 'rewind';
      rewindTimer = window.setTimeout(() => {
        delete root.dataset.ending;
        delete endingLayer.dataset.phase;
        // 收起后清空：隐藏层的字仍算在 textContent 里，切语言后会留下旧语言的字（WO-19 教训）
        for (const node of [endingStamp, endingCaption, endingFiled, endingRewind]) node.textContent = '';
        sceneBox.replaceChildren();
        sceneBox.removeAttribute('aria-label');
        delete endingLayer.dataset.variant;
      }, REWIND_DURATION_MS);
    }
  }

  function layerOpen(): boolean {
    return !wall.hidden || !debrief.hidden || finOpen;
  }

  function locked(): boolean {
    return ending !== null || !booted || layerOpen();
  }

  function finaleHush(): boolean {
    return !!fin && fin.finale === 'stairs' && fin.beat >= 7;
  }

  function paint(): void {
    root.dataset.booted = String(booted);
    root.dataset.status = s.status;
    root.dataset.phase = night4Phase(s);
    root.dataset.radio = s.radio.status;
    root.dataset.exposed = s.radio.exposed ?? '';
    root.dataset.held = held ? `${held.round}:${held.channel}` : '';
    root.dataset.locale = ctx.locale;
    root.lang = ctx.locale;
    plateName.textContent = t('n4.plate');
    plateShift.textContent = t('n4.shift');
    archiveText.textContent = t('n4.archive', { count: collected.length, total: NIGHT4_ENDING_IDS.length });
    archive.setAttribute('aria-label', t('wall.open'));
    archive.setAttribute('aria-disabled', String(!booted || ending !== null));
    Array.from(lamps.children).forEach((c, i) => c.classList.toggle('lit', collected.includes(NIGHT4_ENDING_IDS[i]!)));
    radioTitle.textContent = t('n4.bay.radio');
    dialTitle.textContent = t('n4.bay.dial');
    stripTitle.textContent = t('n4.bay.strip');
    briefTitle.textContent = t('n4.brief.title');
    panelTitle.textContent = t('n4.bay.panel');
    const phase = night4Phase(s);
    radioCard.dataset.state = phase === 'radio' ? 'live' : 'solved';
    dialCard.dataset.state = phase === 'radio' ? 'live' : 'solved';
    stripCard.dataset.state = s.radio.rounds.length > 0 ? 'live' : 'idle';
    briefCard.dataset.state = phase === 'briefing' ? 'live' : phase === 'radio' ? 'idle' : 'solved';
    panelCard.dataset.state = s.status === 'cleared' ? 'solved' : isPanelPowered(s) ? 'live' : 'idle';
    bookTitle.textContent = t('n4.book.title');
    bookNote.textContent = t('n4.book.note');
    exit.textContent = t(exitConfirm ? 'console.exit.confirm' : 'console.exit');
    exit.dataset.confirm = String(exitConfirm);
    exit.setAttribute('aria-disabled', String(ending !== null || layerOpen()));
    briefing.paint();
    paintChannels();
    paintDial();
    paintKeys();
    paintStrip();
    paintBrief();
    paintPanel();
    paintTools();
    paintSpeaker();
    paintWall(); // 合着也照当前语言重画：隐藏层的字仍算在 textContent 里（WO-19 教训）
    paintFinale();
  }

  // ── 状态推进 ──
  function commit(next: Night4State): void {
    const prev = s;
    s = next;
    held = heldAfter(s.radio, held);
    for (const cue of deriveNight4Cues(prev, next)) sound(cue);
    if (next.status === 'fault' && prev.status !== 'fault') {
      const id = night4Ending(next)!;
      const filed = fileNight4Ending(collected, id);
      collected = filed.collected;
      deaths += 1;
      fell.push(id);
      closeLayers(true); // 盖章不盖在档案柜底下
      // #BE-21 的短句要说被掐断的是哪一路（科技馆「你把一号台关掉了」）：就是玩家点住的那一路
      const channel = id === 'BE-21' && lastAccused ? lastAccused : null;
      ending = { id, at: performance.now(), filing: filed.filing, channel, scene: endingScene(next) };
      held = null;
      disarm();
      paintEnding();
      persist();
    }
    if (next.status === 'cleared' && prev.status !== 'cleared') {
      // 交班：金章落在面板上，登记表本班一行签退；存档记交班与走的拉法；1.6 秒后升起终章（WO-25）
      disarm();
      fin = { finale: night4Finale(next) ?? 'seal', ms: 0, beat: 0 };
      persist();
    }
    paint();
  }
  let lastAccused: ChannelId | null = null;

  function act(make: (cur: Night4State) => Night4State, where: 'desk' | 'panel' = 'desk'): void {
    if (locked()) return;
    local = null;
    area = where;
    commit(make(s));
  }

  function disarm(): void {
    armed = false;
    window.clearTimeout(armTimer);
  }

  for (const [d, b] of outerBtns.entries()) {
    b.addEventListener('click', () => {
      if (locked()) return;
      local = null;
      pick = pick === d ? null : d;
      paint();
    });
  }
  backBtn.addEventListener('click', () => act((cur) => night4TurnRing(cur, -1)));
  fwdBtn.addEventListener('click', () => act((cur) => night4TurnRing(cur, 1)));
  askBtn.addEventListener('click', () => {
    if (locked()) return;
    if (pick === null) {
      local = 'pickFirst';
      paint();
      return;
    }
    const n = pick;
    act((cur) => night4Ask(cur, n));
  });
  replyBtn.addEventListener('click', () => {
    if (locked()) return;
    if (pick === null) {
      local = 'pickFirst';
      paint();
      return;
    }
    const n = pick;
    act((cur) => night4Reply(cur, n));
  });
  accuseBtn.addEventListener('click', () => {
    if (locked()) return;
    if (!held) {
      // 引擎的提示优先：拆穿过了 / 对讲机不在等你时，照引擎说；否则只提醒先点住一句（不调引擎、不出事）
      const probe = night4Accuse(s, 'ch1', -1);
      if (probe.notice && probe.notice !== 'noSuchRound') {
        act(() => probe);
        return;
      }
      local = 'pickLine';
      paint();
      return;
    }
    const h = held;
    lastAccused = h.channel;
    act((cur) => night4Accuse(cur, h.channel, h.round));
  });
  listenBtn.addEventListener('click', () => act((cur) => night4Listen(cur)));

  // ── 收台面板与守则第 5 页（WO-24） ──
  for (const v of handleViews) {
    v.box.addEventListener('click', () => act((cur) => night4Toggle(cur, v.h), 'panel'));
  }
  execBtn.addEventListener('click', () => {
    if (locked()) return;
    // 两段式护盖：第一下掀开（护盖本身不判断任何东西），第二下才按下；没上电时照引擎给提示
    if (!armed && isPanelPowered(s) && s.status === 'working') {
      armed = true;
      sound('n4.cover');
      area = 'panel';
      local = null;
      window.clearTimeout(armTimer);
      armTimer = window.setTimeout(() => {
        armed = false;
        paint();
      }, EXECUTE_COVER_MS);
      paint();
      return;
    }
    disarm();
    act((cur) => night4Execute(cur), 'panel');
  });
  const openBook = (page: string | undefined): void => {
    if (page) folder.openAt(page);
  };
  panelBook.addEventListener('click', () => openBook(panelBook.dataset.page));
  noticeBook.addEventListener('click', () => openBook(noticeBook.dataset.page));
  folder.node.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act="strike"]') : null;
    if (!b) return;
    const line = Number(b.dataset.line);
    act((cur) => night4Strike(cur, line), 'panel');
    folder.node.querySelector<HTMLElement>(`[data-focus="strike-${line}"]`)?.focus();
  });

  // ── 扬声器、档案柜 · B5、终章与复盘档案 #04（WO-25） ──
  function sound(cue: CueId): void {
    root.dataset.cue = cue;
    deck.play(cue);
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

  /** 被拆穿那一路：每隔一阵沙沙一下，每第三阵夹一声很轻的「好」。封线之后线路里只剩寂静。 */
  function tickHiss(step: number): void {
    const sealed = s.status === 'cleared' && fin?.finale === 'seal';
    if (s.radio.exposed === null || sealed) return;
    hissMs += step;
    if (hissMs < HISS_EVERY_MS) return;
    hissMs = 0;
    sound(hissCue(hissN));
    hissN += 1;
  }

  function paintWall(): void {
    wallTitle.textContent = t('n4.wall.title');
    wallSub.textContent = t('wall.sub');
    wallClose.textContent = t('wall.close');
    night4Wall(collected).forEach((slot, i) => {
      const card = wallCards[i]!;
      card.dataset.filed = String(slot.filed);
      const [, stampEl, captionEl] = card.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      stampEl.textContent = slot.filed ? t(slot.title) : t('wall.empty');
      captionEl.textContent = slot.filed ? t(slot.caption, { channel: t('n4.wall.channel') }) : '';
      captionEl.hidden = !slot.filed;
    });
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
    if (wall.hidden && debrief.hidden) return false;
    if (!wall.hidden && !quiet) sound('drawer');
    wall.hidden = true;
    debrief.hidden = true;
    debrief.replaceChildren();
    if (finOpen) root.dataset.layer = 'finale';
    else delete root.dataset.layer;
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
  finSlip.addEventListener('click', () => {
    if (s.status !== 'cleared' || !debrief.hidden) return;
    sound('printer');
    const doc = renderDebrief04(s, { locale: ctx.locale, skin: ctx.skin, fell, collected, noteCount: notePinnedNote?.count ?? null });
    const focus = renderDebriefSheet(debrief, doc, () => closeLayers(), 'n4-debrief-title');
    openLayer(debrief, finSlip, focus);
  });

  /** 终章往前走：金章落定后升起，一拍一拍按节拍表走；「上楼」停在 019 递红笔那一拍，等纸条贴好。 */
  function tickFinale(step: number): void {
    if (!fin || fin.beat >= FINALE_END) return;
    fin.ms += step;
    const target = finaleBeat(fin.finale, fin.ms);
    if (target <= fin.beat) return;
    while (fin.beat < target) {
      fin.beat += 1;
      const cue = FINALE_BEATS[fin.finale][fin.beat - 1]?.cue;
      if (cue) sound(cue);
    }
    if (!finOpen && fin.beat >= 1) {
      finOpen = true;
      finLayer.hidden = false;
      root.dataset.layer = 'finale';
      folder.setOpen(false);
      paint();
      finPanel.focus({ preventScroll: true });
      return;
    }
    paint();
  }

  let finRowsSig = '';
  function paintFinale(): void {
    root.dataset.fin = fin ? String(fin.beat) : '';
    if (!fin) return;
    const { finale, beat } = fin;
    finLayer.dataset.finale = finale;
    finLayer.dataset.beat = String(beat);
    finTitle.textContent = t('n4.fin.title', { finale: t(finaleKey(finale)) });
    const rowKeys: TextKey[] =
      finale === 'seal'
        ? ['n4.fin.line.vent', 'n4.fin.line.lamps', 'n4.fin.line.telegraph', 'n4.fin.line.radio']
        : ['hall.floor.night-4', 'hall.floor.night-3', 'hall.floor.night-2', 'hall.floor.night-1'];
    const dark = finale === 'seal' ? linesDark(beat) : floorsDark(beat);
    const sig = `${ctx.locale}|${ctx.skin}|${finale}`;
    if (sig !== finRowsSig) {
      finRowsSig = sig;
      finRows.replaceChildren(
        ...rowKeys.map((k) => {
          const li = el('li', 'n4-fin-row');
          const dot = el('i', 'n4-fin-lamp');
          dot.setAttribute('aria-hidden', 'true');
          li.append(dot, el('span', 'n4-fin-row-name', t(k)));
          return li;
        }),
      );
    }
    Array.from(finRows.children).forEach((li, i) => ((li as HTMLElement).dataset.dark = String(i < dark)));
    finRows.dataset.dark = String(dark);
    finFigure.dataset.shown = String(beat >= 2);
    finFigure.setAttribute('aria-label', t('n4.fin.figure'));
    finMemo.hidden = finale !== 'stairs' || beat < 8;
    finMemo.dataset.flipped = String(beat >= 8);
    finMemoText.textContent = t('hall.note');
    finMemoBy.textContent = t('hall.note.by');
    finCaption.textContent = beat > 0 ? t(finaleCaption(finale, beat)) : '';
    const end = beat >= FINALE_END;
    finSignout.hidden = !(finale === 'seal' && end);
    const clock = dutyClock(onDutyMs);
    finSignout.textContent = t('n4.fin.seal.signout', { clock });
    // 纸条
    noteBox.hidden = finale !== 'stairs' || beat < NOTE_BEAT;
    noteTitle.textContent = t('n4.fin.note.title');
    notePlain.textContent = t('n4.fin.note.plain', { digits: NOTE_021.join(' ') });
    noteCountText.textContent = t('n4.fin.note.count', { n: noteCount });
    noteBox.dataset.count = String(noteCount);
    const pinned = notePinnedNote !== null;
    const writing = noteWritten > 0 && noteWritten < NOTE_021.length;
    for (const b of [noteBack, noteFwd]) b.setAttribute('aria-disabled', String(pinned || writing));
    noteBack.setAttribute('aria-label', t('n4.fin.note.back'));
    noteFwd.setAttribute('aria-label', t('n4.fin.note.forward'));
    const face = dialFace(noteCount);
    noteLegendCells.forEach((cell, d) => {
      const g = face[d]!;
      if (cell.dataset.glyph !== glyphId(g)) {
        cell.dataset.glyph = glyphId(g);
        cell.replaceChildren(el('span', 'n4-legend-num', String(d)), glyphNode(g));
      }
    });
    noteHint.textContent = t('n4.fin.note.hint', { n: noteCount });
    const marks = noteGlyphs(noteCount);
    noteSlotEls.forEach((slot, i) => {
      const mark = slot.querySelector<HTMLElement>('.n4-fin-note-mark')!;
      const want = i < noteWritten ? glyphId(marks[i]!) : '';
      if (mark.dataset.glyph !== want) {
        mark.dataset.glyph = want;
        mark.replaceChildren(...(i < noteWritten ? [glyphNode(marks[i]!)] : []));
      }
      slot.dataset.written = String(i < noteWritten);
    });
    noteSlots.dataset.written = String(noteWritten);
    noteWrite.textContent = t('n4.fin.note.write');
    noteWrite.hidden = pinned || noteWritten >= NOTE_021.length;
    noteWrite.setAttribute('aria-disabled', String(writing));
    notePin.textContent = t('n4.fin.note.pin');
    notePin.hidden = pinned || noteWritten < NOTE_021.length;
    noteRewrite.textContent = t('n4.fin.note.rewrite');
    noteRewrite.hidden = pinned || noteWritten < NOTE_021.length;
    notePinned.textContent = pinned ? t('n4.fin.note.pinned') : '';
    notePinned.hidden = !pinned;
    // 最后一拍：打印纸与「回到对讲台」
    finFoot.hidden = !end;
    finSlipNote.textContent = t('printer.slip');
    finSlip.textContent = t('n4.printer.take');
    finClose.textContent = t('n4.fin.close');
  }

  noteBack.addEventListener('click', () => turnNote(-1));
  noteFwd.addEventListener('click', () => turnNote(1));
  function turnNote(delta: number): void {
    if (!fin || notePinnedNote || (noteWritten > 0 && noteWritten < NOTE_021.length)) return;
    noteCount = stepCount(noteCount, delta);
    noteWritten = 0; // 换了格数要重写
    sound('n4.ratchet');
    paint();
  }
  noteWrite.addEventListener('click', () => {
    if (!fin || notePinnedNote || noteWritten > 0) return;
    noteTimers.forEach((id) => window.clearTimeout(id));
    noteTimers = NOTE_021.map((_, i) =>
      window.setTimeout(() => {
        noteWritten = i + 1;
        sound('n4.write');
        paint();
      }, 120 + i * 280),
    );
  });
  noteRewrite.addEventListener('click', () => {
    if (!fin || notePinnedNote || noteWritten < NOTE_021.length) return;
    noteTimers.forEach((id) => window.clearTimeout(id));
    noteTimers = [];
    noteWritten = 0;
    sound('n4.paper');
    paint();
    noteWrite.focus({ preventScroll: true });
  });
  notePin.addEventListener('click', () => {
    if (!fin || notePinnedNote || noteWritten < NOTE_021.length) return;
    notePinnedNote = { count: noteCount, glyphs: noteGlyphs(noteCount) };
    fin.beat = FINALE_END;
    sound('n4.paper');
    sound('printer');
    persist();
    paint();
    finClose.focus({ preventScroll: true });
  });
  finClose.addEventListener('click', () => {
    if (!fin || fin.beat < FINALE_END) return;
    closeLayers(true);
    finOpen = false;
    finLayer.hidden = true;
    delete root.dataset.layer;
    paint();
    handoffAgain.focus({ preventScroll: true });
  });
  handoffAgain.addEventListener('click', () => {
    if (!fin || fin.beat < FINALE_END || finOpen) return;
    finOpen = true;
    finLayer.hidden = false;
    root.dataset.layer = 'finale';
    paint();
    finClose.focus({ preventScroll: true });
  });

  // ── 工具条 ──
  let noteKey: TextKey | null = null;
  let noteTimer = 0;
  let retuneTimer = 0;
  function retune(): void {
    if (!reducedMotion()) {
      window.clearTimeout(retuneTimer);
      root.classList.remove('retune');
      void root.offsetWidth;
      root.classList.add('retune');
      retuneTimer = window.setTimeout(() => root.classList.remove('retune'), RETUNE_MS);
    }
    paintNote();
    skinNote.hidden = false;
    window.clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => {
      skinNote.hidden = true;
      skinNote.textContent = '';
      noteKey = null;
    }, SKIN_NOTE_MS);
  }
  function paintNote(): void {
    if (noteKey) skinNote.textContent = t(noteKey, { name: t(`ui.skin.${ctx.skin}`) });
  }
  function prefs(): void {
    options.onPrefs?.({ locale: ctx.locale, skin: ctx.skin, music: bgm?.enabled ?? true, muted: deck.muted });
  }
  function persist(): void {
    options.onSave?.({ collected, cleared: s.status === 'cleared', usedMs: onDutyMs, finale: night4Finale(s), note: notePinnedNote });
  }
  skinSwitch.addEventListener('click', () => {
    if (locked()) return;
    ctx.skin = nextSkin(ctx.skin);
    root.dataset.skin = ctx.skin;
    syncSearchParam('skin', ctx.skin);
    applyDocumentLocale(ctx.locale, t('ui.title'));
    noteKey = 'n4.skin.switched';
    paint();
    retune();
    prefs();
  });
  lang.node.addEventListener('click', () => {
    if (locked()) return;
    ctx.locale = nextLocale(ctx.locale);
    syncSearchParam('lang', ctx.locale);
    applyDocumentLocale(ctx.locale, t('ui.title'));
    paint();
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
    if (hasLiveNight4(s, deaths) && !exitConfirm) {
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

  // ── 计时：本夜没有倒计时，只走盖章与在岗时间 ──
  let lastTick = performance.now();
  function tick(): void {
    const now = performance.now();
    const step = Math.min(1000, Math.max(0, now - lastTick));
    lastTick = now;
    if (ending) {
      if (now - ending.at >= BAD_ENDING_DURATION_MS) {
        ending = null;
        paintEnding();
        s = rewindNight4(s);
        held = heldAfter(s.radio, held);
        if (s.radio.rounds.length === 0) pick = null; // 对话重来：外圈点住的数也松开（拨号盘原样）
        paint();
      }
      return;
    }
    if (document.hidden) return;
    if (s.status === 'working') onDutyMs += step;
    tickHiss(step);
    tickFinale(step);
  }

  function endBoot(): void {
    if (booted) return;
    booted = true;
    lastTick = performance.now();
    window.setInterval(tick, TICK_MS);
    paint();
  }
  document.addEventListener('keydown', (e) => {
    if (!booted) {
      briefing.key(e);
      return;
    }
    if (e.key === 'Escape' && closeLayers()) return;
    if (finOpen) {
      // 终章演出中不翻守则、不点拨号盘；最后一拍才能用 Esc 回到对讲台
      if (e.key === 'Escape' && fin && fin.beat >= FINALE_END) finClose.click();
      return;
    }
    if (e.key === 'Escape' && folder.isOpen() && narrow()) {
      folder.setOpen(false);
      return;
    }
    if (locked()) return;
    if (e.key === 'Escape' && held) {
      held = null;
      paint();
      return;
    }
    const focus = document.activeElement;
    const inDial = focus instanceof Node && dial.contains(focus);
    if (inDial && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      act((cur) => night4TurnRing(cur, e.key === 'ArrowRight' ? 1 : -1));
      return;
    }
    // 方向键翻守则：焦点在守则夹里或没有焦点时（手机上抽屉收着时不翻）
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const free = !focus || focus === document.body || folder.node.contains(focus);
      if (!free || (narrow() && !folder.isOpen())) return;
      e.preventDefault();
      flipPage(e.key === 'ArrowRight' ? 1 : -1);
      return;
    }
    if (/^[0-9]$/.test(e.key) && !(focus instanceof HTMLInputElement)) {
      local = null;
      pick = Number(e.key);
      paint();
    }
  });

  applyDocumentLocale(ctx.locale, t('ui.title'));
  paint();
  return { root };
}
