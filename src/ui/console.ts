/**
 * 值班控制台外壳（UI 层）：只调用引擎接口取文本与状态，不复制任何规则判断。
 *
 * - 顶部状态条：机房铭牌、异常死亡档案徽章（6 盏指示灯）、应急供氧表
 * - 三个谜题工位：B2 通风阀、隔离门监控（WO-03 接通）、防爆门配电板（WO-04 接通）
 * - 计时循环：开机后由引擎推进供氧；坏结局 3 秒盖章演出 → 0.5 秒倒带回到出事前
 * - 牛皮纸守则夹：桌面端常驻右侧，手机端为底部抽屉；按钮 / 折角 / 键盘 / 滑动翻页
 * - CRT 开机字幕：自动淡出，点击或按键立刻跳过
 * - 音效（WO-05）：引擎状态前后对比出声音提示，交给 Web Audio 合成器；第一次点击 / 按键解锁
 * - 盖章墙（WO-05）：死亡档案徽章即档案柜把手，6 格档案墙；盖章时注明是否新档案入柜
 * - 交接班打印机（WO-05）：第一夜通关后吐出纸条，点开黑底琥珀《异常复盘档案 #01》
 * - 氛围拨杆（WO-06）：「深夜值班 / 科技馆断电夜」一键切换，只换文本与材质，现场进度原样保留；
 *   拨动时换台闪一下、滑出一张小纸条，并同步地址栏 `?skin=`（不跳转、不留历史）
 * - 存档与离岗（WO-07）：出事、通关、拨氛围、开关扬声器时回调 `onSave`；顶部「回主控大厅」
 *   在本层还有未完成的现场时要按两次（3 秒内）才离开；盖章演出与档案层打开时不响应
 */
import {
  ENDING_IDS,
  REWIND_DURATION_MS,
  archiveBadge,
  endingTitleKey,
  formatClock,
  isNightCleared,
  isTextKey,
  nextLocale,
  nextSkin,
  oxygenRatio,
  resolveText,
  setLocale,
  setSkin,
  SKINS,
  type EndingId,
  type GameState,
  type TextKey,
} from '../engine/gameState';
import {
  LOW_OXYGEN_RATIO,
  deriveCues,
  endingFiling,
  humLevel,
  renderDebrief,
  stampWall,
  sweepSchedule,
  type CueId,
  type DebriefDoc,
} from '../engine/feedback';
import {
  createShift,
  shiftAutoRewind,
  shiftFlip,
  shiftPresent,
  shiftProbe,
  shiftPull,
  shiftSelfCheck,
  shiftTick,
  shiftTrust,
  shiftWire,
  type ShiftState,
} from '../engine/shift';
import { createSoundDeck } from './audio';
import { mountBriefing } from './briefing';
import { glyphNode } from './glyphs';
import { night1Mood } from '../engine/bgm';
import type { BgmPlayer } from './bgm';
import { applyDocumentLocale, createLangSwitch, createMusicButton, syncSearchParam } from './toolbar';
import { gateSymbol, mountCircuitBay, type CircuitAction } from './circuit';
import { BENCH_START, cycleBenchGate, toggleBench, type BenchState, type BenchSwitch } from '../engine/circuit';
import { mountLogBay, mountValveBay, type BayView, type ShiftAction } from './puzzles';
import {
  NIGHT1_RULEBOOK,
  SLIPS_START,
  canTurn,
  createRulebook,
  peelSlip,
  renderPage,
  turnPage,
  unlockSlips,
  type RenderedBench,
  type RenderedBlock,
  type RulebookState,
  type SlipsState,
} from '../engine/rulebook';

const SWIPE_PX = 48;
/** 计时循环步长；单步最多扣 1 秒，防止后台节流后一次扣掉一大截。 */
const TICK_MS = 250;
const MAX_STEP_MS = 1000;
/** 通关后交班铃响过多久，打印机吐出复盘档案纸条。 */
const PRINTER_DELAY_MS = 1200;
/** 氛围拨杆：换台闪烁时长、切换纸条停留时长。 */
const RETUNE_MS = 320;
const SKIN_NOTE_MS = 2400;
/** 「回主控大厅」两次确认的有效时间。 */
const EXIT_CONFIRM_MS = 3000;
const BAYS: ReadonlyArray<{ id: string; title: TextKey }> = [
  { id: 'valve', title: 'console.bay.valve' },
  { id: 'log', title: 'console.bay.log' },
  { id: 'circuit', title: 'console.bay.circuit' },
];

export interface ConsoleHandle {
  update(state: GameState): void;
  readonly root: HTMLElement;
}

/** 偏好：随存档保存（WO-07）。 */
export interface ConsolePrefs {
  readonly muted: boolean;
  /** 收音机（BGM）是否开着（WO-10C）。 */
  readonly music: boolean;
}

export interface ConsoleOptions {
  /** 开局时扬声器是否静音（存档里的偏好）。 */
  readonly muted?: boolean;
  /** 一页一台收音机（WO-10C），由入口创建；不传则没有背景音。 */
  readonly bgm?: BgmPlayer;
  /** 档案柜、交班记录、氛围或扬声器有变化时调用，由入口写进存档。 */
  onSave?(game: GameState, prefs: ConsolePrefs): void;
  /** 玩家按下「回主控大厅」并确认后调用；不传则不显示这个按钮。 */
  onExit?(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function actButton(className: string, act: string, text: string): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.dataset.act = act;
  b.dataset.focus = act;
  return b;
}

/** 练习台示意图：两只拨钮 → 插座上的标准门（可并脚）→ 可选的并脚 NAND → 灯。 */
function benchDiagram(b: RenderedBench): SVGSVGElement {
  const diagram = svgEl('svg', { class: 'bench-diagram', viewBox: '0 0 270 84', 'aria-hidden': 'true' });
  const left = b.switches[0]!;
  const right = b.switches[1]!;
  const oneLeg = b.gate === 'NOT';
  const wire = (d: string, on: boolean) => svgEl('path', { class: 'bench-wire', d, 'data-on': String(on) });
  // 拨钮端子
  diagram.append(svgEl('circle', { class: 'bench-dot', cx: 12, cy: oneLeg ? 42 : 30, r: 6, 'data-on': String(left.on) }));
  if (!oneLeg)
    diagram.append(
      svgEl('circle', { class: 'bench-dot', cx: 12, cy: 54, r: 6, 'data-on': String(right.on), 'data-live': String(right.live) }),
    );
  // 插座门：脚在 y = 30 / 54（NOT 在 42），出电口在 x = 132
  if (oneLeg) diagram.append(wire('M18 42 H70', left.on));
  else if (b.tied) {
    diagram.append(wire('M18 30 H70', left.on), wire('M44 30 V54 H70', left.on));
  } else diagram.append(wire('M18 30 H70', left.on), wire('M18 54 H70', right.on));
  diagram.append(gateSymbol(b.gate, 100, 42, 30));
  let tail = 132;
  if (b.chained) {
    diagram.append(wire('M132 42 H150 M150 30 V54 M150 30 H158 M150 54 H158', b.firstOn));
    diagram.append(gateSymbol('NAND', 182, 42, 24));
    tail = 214;
  }
  diagram.append(wire(`M${tail} 42 H238`, b.lampLit));
  diagram.append(svgEl('circle', { class: 'bench-bulb', cx: 248, cy: 42, r: 10, 'data-lit': String(b.lampLit) }));
  return diagram;
}

function renderBench(b: RenderedBench): HTMLElement {
  const box = el('div', 'bench');
  box.dataset.testid = 'bench';
  box.dataset.gate = b.gate;
  box.dataset.lamp = b.lampLit ? 'lit' : 'dark';
  const head = el('div', 'bench-head');
  head.append(el('span', 'bench-socket', b.socket), actButton('bench-swap', 'bench-swap', b.swap));
  const switches = el('div', 'bench-switches');
  for (const sw of b.switches) {
    const btn = actButton('bench-switch', `bench-${sw.key}`, sw.state ? `${sw.label} · ${sw.state}` : sw.label);
    btn.dataset.switch = sw.key;
    btn.setAttribute('aria-pressed', String(sw.on));
    btn.disabled = !sw.live;
    switches.append(btn);
  }
  const lamp = el('p', 'bench-lamp');
  const bulb = el('span', 'bench-led');
  bulb.dataset.lit = String(b.lampLit);
  bulb.setAttribute('aria-hidden', 'true');
  lamp.append(bulb, b.lampLine);
  const reading = el('p', 'bench-reading', b.reading);
  reading.dataset.testid = 'bench-reading';
  box.append(head, benchDiagram(b), switches, lamp, reading);
  if (b.hint) box.append(el('p', 'bench-hint', b.hint));
  return box;
}

/** 守则块的画法；第二夜守则夹（`ui/folder.ts`）共用（WO-11）。 */
export function renderRulebookBlock(block: RenderedBlock): HTMLElement {
  return renderBlock(block);
}

function renderBlock(block: RenderedBlock): HTMLElement {
  switch (block.kind) {
    case 'patrol': {
      const table = el('table', 'signin patrol');
      table.dataset.testid = 'patrol';
      const head = el('tr');
      for (const c of block.columns) head.append(el('th', undefined, c));
      table.append(el('thead'), el('tbody'));
      table.tHead!.append(head);
      for (const r of block.rows) {
        const tr = el('tr', r.isPlayer ? 'signin-you' : undefined);
        if (r.isPlayer) tr.dataset.testid = 'patrol-you';
        tr.append(
          el('td', undefined, r.isPlayer ? `${r.id}${block.playerMark}` : r.id),
          el('td', 'patrol-probes', r.probes),
          el('td', 'patrol-seals', r.seals),
          el('td', r.torn ? 'patrol-torn' : 'patrol-out', r.signOut),
        );
        table.tBodies[0]!.append(tr);
      }
      return table;
    }
    case 'register': {
      // 第三夜收报登记表（WO-18）：019 的备注写在他那一行下面单独一行
      const table = el('table', 'signin patrol register');
      table.dataset.testid = 'register';
      const head = el('tr');
      for (const c of block.columns) head.append(el('th', undefined, c));
      table.append(el('thead'), el('tbody'));
      table.tHead!.append(head);
      for (const r of block.rows) {
        const tr = el('tr', r.isPlayer ? 'signin-you' : undefined);
        if (r.isPlayer) tr.dataset.testid = 'register-you';
        tr.append(
          el('td', undefined, r.isPlayer ? `${r.id}${block.playerMark}` : r.id),
          el('td', 'register-received', r.received),
          el('td', 'register-resends', r.resends),
          el('td', r.torn ? 'patrol-torn' : 'patrol-out', r.signOut),
        );
        table.tBodies[0]!.append(tr);
        if (r.remark) {
          const note = el('tr', 'register-remark-row');
          const cell = el('td', 'ink-note register-remark', r.remark);
          cell.colSpan = 4;
          note.append(cell);
          table.tBodies[0]!.append(note);
        }
      }
      return table;
    }
    case 'holegrid': {
      // 019 手绘的孔格：一横一竖两道红线交在一个孔上（WO-18）
      const box = el('figure', 'holegrid');
      box.dataset.testid = 'holegrid';
      const grid = el('div', 'holegrid-grid');
      grid.setAttribute('role', 'img');
      grid.setAttribute('aria-label', block.label);
      block.holes.forEach((row, r) =>
        row.forEach((on, c) => {
          const i = el('i');
          i.dataset.hole = String(on);
          if (r === block.row) i.classList.add('on-row');
          if (c === block.col) i.classList.add('on-col');
          if (r === block.row && c === block.col) i.classList.add('cross');
          grid.append(i);
        }),
      );
      box.append(grid, el('figcaption', 'ink-note holegrid-caption', block.caption));
      return box;
    }
    case 'sketch': {
      const box = el('figure', 'sketch');
      box.dataset.testid = 'sketch';
      box.append(el('figcaption', 'ink-note sketch-title', block.title));
      const boxes = el('div', 'sketch-boxes');
      boxes.setAttribute('aria-hidden', 'true');
      boxes.append(el('span', 'sketch-box sketch-left', block.left), el('span', 'sketch-jaw'), el('span', 'sketch-box', block.right));
      box.append(boxes, el('p', 'ink-note sketch-line', block.hot), el('p', 'ink-note sketch-line', block.normal));
      return box;
    }
    case 'bench':
      return renderBench(block);
    case 'slips': {
      const box = el('div', 'slips');
      box.dataset.testid = 'slips';
      box.dataset.locked = String(block.locked !== null);
      box.append(el('p', 'paper-clause', block.intro));
      if (block.locked) box.append(el('p', 'slips-locked', block.locked));
      const list = el('ol', 'slips-list');
      for (const sl of block.slips) {
        const li = el('li', 'slip');
        li.dataset.n = String(sl.n);
        li.dataset.open = String(sl.text !== null);
        if (sl.text) li.append(el('p', 'ink-note slip-text', sl.text));
        else if (sl.action) li.append(actButton('slip-tape', 'slip-peel', sl.action));
        else {
          const tape = el('p', 'slip-sealed', sl.waiting ?? '');
          if (!sl.waiting) tape.setAttribute('aria-hidden', 'true');
          li.append(tape);
        }
        list.append(li);
      }
      box.append(list);
      return box;
    }
    case 'radioRegister': {
      // 第四夜对讲登记表（WO-24）：019 的备注写在他那一行下面单独一行
      const table = el('table', 'signin patrol register radio-register');
      table.dataset.testid = 'radio-register';
      const head = el('tr');
      for (const c of block.columns) head.append(el('th', undefined, c));
      table.append(el('thead'), el('tbody'));
      table.tHead!.append(head);
      for (const r of block.rows) {
        const tr = el('tr', r.isPlayer ? 'signin-you' : undefined);
        if (r.isPlayer) tr.dataset.testid = 'radio-register-you';
        tr.append(
          el('td', undefined, r.isPlayer ? `${r.id}${block.playerMark}` : r.id),
          el('td', 'radio-register-asks', r.asks),
          el('td', 'radio-register-known', r.known),
          el('td', r.torn ? 'patrol-torn' : 'patrol-out', r.signOut),
        );
        table.tBodies[0]!.append(tr);
        if (r.remark) {
          const note = el('tr', 'register-remark-row');
          const cell = el('td', 'ink-note register-remark', r.remark);
          cell.colSpan = 4;
          note.append(cell);
          table.tBodies[0]!.append(note);
        }
      }
      return table;
    }
    case 'example': {
      // 第四夜第 4 页：018 留给 019 的纸条，五个方框字与对讲台上同形，红笔墨色（WO-24）
      const box = el('figure', 'rb-example');
      box.dataset.testid = 'rb-example';
      box.append(el('p', 'ink-note rb-example-lead', block.lead));
      const row = el('div', 'rb-example-row');
      row.setAttribute('role', 'img');
      row.setAttribute('aria-label', block.label);
      for (const g of block.glyphs) row.append(glyphNode(g, 'n4-glyph rb-example-glyph'));
      box.append(row, el('figcaption', 'ink-note rb-example-tail', block.tail));
      return box;
    }
    case 'rules': {
      // 第四夜第 5 页：八行同一种块、同一种字，只按页上先后；上电后每行是红笔能点的按钮（WO-24）
      const list = el('ol', 'rb-rules');
      list.dataset.testid = 'rb-rules';
      list.dataset.live = String(block.live);
      for (const line of block.lines) {
        const li = el('li', 'rb-rule');
        li.dataset.line = String(line.index);
        li.dataset.struck = String(line.struck);
        if (block.live) {
          const b = actButton('rb-rule-text', 'strike', line.text);
          b.dataset.line = String(line.index);
          b.dataset.focus = `strike-${line.index}`;
          b.setAttribute('aria-pressed', String(line.struck));
          li.append(b);
        } else li.append(el('span', 'rb-rule-text', line.text));
        list.append(li);
      }
      const wrap = el('div', 'rb-rules-box');
      wrap.append(list);
      if (block.hint) wrap.append(el('p', 'rb-rules-hint', block.hint));
      return wrap;
    }
    case 'title':
      return el('h3', 'paper-title', block.text);
    case 'subtitle':
      return el('p', 'paper-sub', block.text);
    case 'stamp':
      return el('p', 'paper-stamp', block.text);
    case 'heading':
      return el('h3', 'paper-heading', block.text);
    case 'note':
      return el('p', 'ink-note', block.text);
    case 'clause': {
      const p = el('p', 'paper-clause');
      for (const seg of block.segments) {
        if (seg.kind === 'text') p.append(seg.text);
        else if (seg.kind === 'struck') p.append(el('del', 'ink-strike', seg.text));
        else p.append(el('ins', 'ink-fix', seg.text));
      }
      return p;
    }
    case 'signin': {
      const table = el('table', 'signin');
      const head = el('tr');
      for (const c of block.columns) head.append(el('th', undefined, c));
      table.append(el('thead'), el('tbody'));
      table.tHead!.append(head);
      for (const r of block.rows) {
        const tr = el('tr', r.isPlayer ? 'signin-you' : undefined);
        tr.append(el('td', undefined, r.isPlayer ? `${r.id}${block.playerMark}` : r.id), el('td', undefined, r.signIn));
        const out = el('td', r.smudged ? 'signin-smudge' : undefined, r.signOut);
        if (r.smudged) out.setAttribute('aria-label', '—');
        tr.append(out);
        table.tBodies[0]!.append(tr);
      }
      return table;
    }
  }
}

function captionKey(id: EndingId): TextKey | null {
  const key = `ending.${id}.caption`;
  return isTextKey(key) ? key : null;
}

export function mountConsole(host: HTMLElement, initial: GameState, options: ConsoleOptions = {}): ConsoleHandle {
  let shift: ShiftState = createShift(initial);
  let state = shift.game;
  let book: RulebookState = createRulebook(NIGHT1_RULEBOOK.length);
  /** 守则附页的两个小状态：试电练习台的拨钮、019 胶带草稿撕到第几张。只在守则里用，不影响判定。 */
  let bench: BenchState = BENCH_START;
  let slips: SlipsState = SLIPS_START;
  /** 上次画到纸上的内容签名；内容没变就不重建，免得每 250 毫秒抢走焦点、打断点击。 */
  let paperSignature = '';
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, state, params);

  const root = el('div', 's0');
  root.dataset.booted = 'false';
  root.dataset.skin = state.skin;
  root.append(el('div', 'crt-layer crt-scan'), el('div', 'crt-layer crt-vignette'));

  // ── 顶部状态条 ──
  const bar = el('header', 'bar');
  const plate = el('div', 'plate');
  const plateName = el('strong', 'plate-name');
  const plateShift = el('span', 'plate-shift');
  plate.append(plateName, plateShift);

  const archive = el('button', 'archive');
  archive.type = 'button';
  archive.dataset.testid = 'archive-badge';
  archive.setAttribute('aria-haspopup', 'dialog');
  const archiveText = el('span', 'archive-text');
  archiveText.setAttribute('aria-live', 'polite');
  const lamps = el('span', 'archive-lamps');
  lamps.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < ENDING_IDS.length; i++) lamps.append(el('i'));
  archive.append(archiveText, lamps);

  const oxygen = el('div', 'oxygen');
  const oxLabel = el('span', 'oxygen-label');
  const oxClock = el('span', 'oxygen-clock');
  const oxMeter = el('span', 'oxygen-meter');
  const oxFill = el('i');
  oxMeter.append(oxFill);
  const oxState = el('span', 'oxygen-state');
  oxygen.append(oxLabel, oxClock, oxMeter, oxState);
  const speaker = el('button', 'speaker');
  speaker.type = 'button';
  speaker.dataset.testid = 'speaker';
  // 氛围拨杆：左右两档，刻着两种夜晚的名字
  const skinSwitch = el('button', 'skin-switch');
  skinSwitch.type = 'button';
  skinSwitch.dataset.testid = 'skin-switch';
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
  // 离岗：回主控大厅（只在入口提供了 onExit 时出现）
  const exit = el('button', 'exit');
  exit.type = 'button';
  exit.dataset.testid = 'exit';
  exit.hidden = !options.onExit;
  // 语言拨钮与收音机（WO-10C）
  const lang = createLangSwitch();
  const music = createMusicButton();
  const bgm = options.bgm;
  music.node.hidden = !bgm;
  const tools = el('div', 'bar-tools');
  tools.append(skinSwitch, lang.node, music.node, speaker, exit);
  bar.append(plate, archive, oxygen, tools);

  // 切换后滑出的小纸条（读屏同步播报）
  const skinNote = el('p', 'skin-note');
  skinNote.dataset.testid = 'skin-note';
  skinNote.setAttribute('role', 'status');
  skinNote.hidden = true;

  // ── 工位 ──
  const desk = el('main', 'desk');
  const bays = el('section', 'bays');
  const bayTitles: Array<[HTMLElement, TextKey]> = [];
  const bayCards: HTMLElement[] = [];
  const bayScreens = new Map<string, HTMLElement>();
  for (const bay of BAYS) {
    const card = el('article', 'bay');
    card.dataset.bay = bay.id;
    const head = el('header', 'bay-head');
    const lamp = el('span', 'bay-lamp');
    lamp.setAttribute('aria-hidden', 'true');
    const h = el('h2', 'bay-title');
    head.append(lamp, h);
    const screen = el('div', 'bay-screen');
    card.append(head, screen);
    bays.append(card);
    bayTitles.push([h, bay.title]);
    bayCards.push(card);
    bayScreens.set(bay.id, screen);
  }

  // ── 交接班打印机：第一夜通关后吐出纸条 ──
  const printer = el('div', 'printer');
  printer.hidden = true;
  const slipNote = el('p', 'printer-note');
  const slip = el('button', 'printer-slip');
  slip.type = 'button';
  slip.dataset.testid = 'printer-slip';
  slip.setAttribute('aria-haspopup', 'dialog');
  printer.append(slipNote, slip);
  bays.append(printer);

  // ── 守则夹 ──
  const folder = el('aside', 'folder');
  folder.dataset.open = 'false';
  folder.dataset.testid = 'rulebook';
  const handle = el('button', 'folder-handle');
  handle.type = 'button';
  handle.setAttribute('aria-expanded', 'false');
  const body = el('div', 'folder-body');
  body.id = 's0-rulebook-body';
  handle.setAttribute('aria-controls', body.id);
  const paper = el('div', 'paper');
  paper.setAttribute('aria-live', 'polite');
  const corner = el('button', 'paper-corner');
  corner.type = 'button';
  const nav = el('div', 'folder-nav');
  const prev = el('button', 'folder-btn');
  prev.type = 'button';
  prev.dataset.dir = 'prev';
  const counter = el('span', 'folder-count');
  const next = el('button', 'folder-btn');
  next.type = 'button';
  next.dataset.dir = 'next';
  nav.append(prev, counter, next);
  body.append(paper, corner, nav);
  folder.append(handle, body);
  const scrim = el('div', 'folder-scrim');

  desk.append(bays, scrim, folder);

  // ── 进场简报（WO-24A：手动翻页三页，翻完才开表） ──
  const briefing = mountBriefing({ night: 1, t: (key, params) => t(key, params), onDone: () => endBoot() });

  // ── 坏结局盖章层 ──
  const ending = el('div', 'ending');
  ending.setAttribute('role', 'alert');
  ending.dataset.testid = 'ending';
  const endingStamp = el('p', 'ending-stamp');
  const endingCaption = el('p', 'ending-caption');
  const endingRewind = el('p', 'ending-rewind');
  const endingFiled = el('p', 'ending-filed');
  ending.append(endingStamp, endingCaption, endingFiled, endingRewind);

  // ── 异常死亡档案柜（盖章墙） ──
  const wall = el('div', 'wall');
  wall.hidden = true;
  wall.dataset.testid = 'wall';
  wall.setAttribute('role', 'dialog');
  wall.setAttribute('aria-modal', 'true');
  wall.id = 's0-wall';
  archive.setAttribute('aria-controls', wall.id);
  const wallPanel = el('div', 'wall-panel');
  const wallHead = el('header', 'wall-head');
  const wallTitle = el('h2', 'wall-title');
  wallTitle.id = 's0-wall-title';
  wall.setAttribute('aria-labelledby', wallTitle.id);
  const wallSub = el('p', 'wall-sub');
  const wallClock = el('p', 'wall-clock');
  const wallClose = el('button', 'wall-close');
  wallClose.type = 'button';
  wallHead.append(wallTitle, wallSub, wallClock, wallClose);
  const wallGrid = el('ol', 'wall-grid');
  const wallCards = ENDING_IDS.map((id) => {
    const card = el('li', 'wall-card');
    card.dataset.ending = id;
    card.append(el('span', 'wall-no', `#${id}`), el('p', 'wall-stamp'), el('p', 'wall-caption'));
    wallGrid.append(card);
    return card;
  });
  wallPanel.append(wallHead, wallGrid);
  wall.append(wallPanel);

  // ── 《异常复盘档案 #01》 ──
  const debrief = el('div', 'debrief');
  debrief.hidden = true;
  debrief.dataset.testid = 'debrief';
  debrief.setAttribute('role', 'dialog');
  debrief.setAttribute('aria-modal', 'true');

  root.append(bar, skinNote, desk, ending, wall, debrief, briefing.node);
  host.replaceChildren(root);

  // ── 谜题工位 ──
  const bayCtx = {
    t: (key: TextKey, params?: Record<string, string | number>) => t(key, params),
    dispatch: (action: ShiftAction | CircuitAction) => dispatch(action),
    sweep: (rows: number, failAt: number, rowMs: number) => {
      for (const { cue, at } of sweepSchedule(rows, failAt, rowMs)) sound(cue, at);
    },
  };
  const views: BayView[] = [
    mountValveBay(bayScreens.get('valve')!, bayCtx),
    mountLogBay(bayScreens.get('log')!, bayCtx),
    mountCircuitBay(bayScreens.get('circuit')!, bayCtx),
  ];

  // ── 渲染 ──
  function paintBook(direction: 0 | 1 | -1): void {
    const page = NIGHT1_RULEBOOK[book.page]!;
    // 主门件烧毁（防爆门验收通过）后，019 的胶带草稿才撕得开。
    slips = unlockSlips(slips, state.solved.blastDoor);
    const rendered = renderPage(page, { locale: state.locale, skin: state.skin, bench, slips });
    const signature = `${book.page}|${JSON.stringify(rendered)}`;
    if (signature !== paperSignature || direction !== 0) {
      const focused = document.activeElement instanceof HTMLElement && paper.contains(document.activeElement)
        ? document.activeElement.dataset.focus
        : undefined;
      paperSignature = signature;
      paper.dataset.pageId = rendered.id;
      paper.replaceChildren(...rendered.blocks.map(renderBlock));
      if (focused) {
        const again = paper.querySelector<HTMLElement>(`[data-focus="${focused}"]`);
        if (again && !(again as HTMLButtonElement).disabled) again.focus();
        else paper.querySelector<HTMLElement>('[data-act]:not(:disabled)')?.focus();
      }
    }
    const count = t('rulebook.pageOf', { page: book.page + 1, total: book.total });
    counter.textContent = count;
    handle.textContent = `${t('rulebook.handle')} · ${count}`;
    prev.textContent = `‹ ${t('rulebook.prev')}`;
    next.textContent = `${t('rulebook.next')} ›`;
    prev.disabled = !canTurn(book, -1);
    next.disabled = !canTurn(book, 1);
    corner.disabled = !canTurn(book, 1);
    corner.setAttribute('aria-label', t('rulebook.next'));
    if (direction !== 0 && !reducedMotion()) {
      paper.classList.remove('flip-next', 'flip-prev');
      void paper.offsetWidth; // 重新触发动画
      paper.classList.add(direction === 1 ? 'flip-next' : 'flip-prev');
    }
  }

  function paint(): void {
    root.dataset.skin = state.skin;
    root.dataset.locale = state.locale;
    root.lang = state.locale;
    plateName.textContent = t('console.plate');
    plateShift.textContent = t('console.shift');
    archiveText.textContent = archiveBadge(state);
    archive.setAttribute('aria-label', t('console.lamps', { count: state.collected.length, total: ENDING_IDS.length }));
    [...lamps.children].forEach((lamp, i) => lamp.classList.toggle('lit', i < state.collected.length));
    oxLabel.textContent = t('ui.oxygen');
    oxClock.textContent = formatClock(state.oxygen.remainingMs);
    oxFill.style.width = `${Math.round(oxygenRatio(state.oxygen) * 100)}%`;
    const running = root.dataset.booted === 'true';
    const low = running && oxygenRatio(state.oxygen) < LOW_OXYGEN_RATIO;
    oxygen.dataset.low = String(low);
    oxState.textContent = t(
      isNightCleared(state)
        ? 'console.oxygen.safe'
        : !running
          ? 'console.oxygen.idle'
          : low
            ? 'console.oxygen.low'
            : 'console.oxygen.running',
    );
    oxygen.dataset.safe = String(isNightCleared(state));
    for (const [h, key] of bayTitles) h.textContent = t(key);
    for (const card of bayCards) card.dataset.state = bayState(card.dataset.bay!);
    for (const view of views) view.paint(shift);
    paintEnding();
    paintSpeaker();
    paintSkinSwitch();
    paintTools();
    paintExit();
    paintPrinter();
    if (!wall.hidden) paintWall();
    deck.setHum(humLevel(state, running));
    briefing.paint();
    paintBook(0);
  }

  function bayState(id: string): 'offline' | 'live' | 'solved' {
    if (id === 'valve') return state.solved.valve ? 'solved' : 'live';
    if (id === 'log') return state.solved.assistant ? 'solved' : state.solved.valve ? 'live' : 'offline';
    return state.solved.escape ? 'solved' : state.solved.assistant ? 'live' : 'offline';
  }

  // ── 声音 ──
  const deck = createSoundDeck();
  if (options.muted) deck.setMuted(true);
  function sound(cue: CueId, delayMs = 0): void {
    root.dataset.cue = cue;
    deck.play(cue, delayMs);
  }
  function paintSpeaker(): void {
    root.dataset.audio = deck.status;
    speaker.hidden = deck.status === 'none';
    speaker.textContent = t(deck.muted ? 'sound.off' : 'sound.on');
    speaker.setAttribute('aria-pressed', String(!deck.muted));
  }
  function unlockAudio(): void {
    const before = deck.status;
    const radio = bgm?.status;
    deck.unlock();
    bgm?.unlock();
    if (deck.status !== before) paintSpeaker();
    if (bgm && bgm.status !== radio) paintTools();
  }
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('keydown', unlockAudio, true);
  speaker.addEventListener('click', () => {
    deck.unlock();
    deck.setMuted(!deck.muted);
    paintSpeaker();
    persist();
  });

  // ── 存档 ──
  function persist(): void {
    options.onSave?.(state, { muted: deck.muted, music: bgm?.enabled ?? true });
  }

  // ── 离岗 ──
  let exitConfirm = false;
  let exitTimer = 0;
  /** 本层是否还有会丢掉的现场：开过工、没交班。 */
  function hasLiveScene(): boolean {
    if (isNightCleared(state)) return false;
    return (
      state.deathCount > 0 ||
      Object.values(state.solved).some(Boolean) ||
      shift.valve.flips > 0 ||
      shift.valve.cleared.length > 0 ||
      shift.circuit.wires.length > 0
    );
  }
  function paintExit(): void {
    exit.textContent = t(exitConfirm ? 'console.exit.confirm' : 'console.exit');
    exit.dataset.confirm = String(exitConfirm);
    exit.setAttribute('aria-disabled', String(skinLocked()));
  }
  exit.addEventListener('click', () => {
    if (!options.onExit || skinLocked()) return;
    if (hasLiveScene() && !exitConfirm) {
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

  // ── 氛围拨杆 ──
  /** 盖章演出中、档案层打开时不响应（和档案柜把手同一规则），免得半截演出换了措辞。 */
  function skinLocked(): boolean {
    return state.activeEnding !== null || root.dataset.layer !== undefined;
  }
  function paintSkinSwitch(): void {
    const museum = state.skin === 'museum';
    skinSwitch.setAttribute('aria-checked', String(museum));
    skinSwitch.dataset.skin = state.skin;
    skinSwitch.setAttribute('aria-label', t('ui.skin.switch', { name: t(`ui.skin.${state.skin}`) }));
    skinSwitch.setAttribute('aria-disabled', String(skinLocked()));
    skinLabel.textContent = t('ui.skin.label');
    for (const opt of skinOpts) {
      const id = opt.dataset.skin as (typeof SKINS)[number];
      opt.textContent = t(`ui.skin.${id}`);
      opt.dataset.on = String(id === state.skin);
    }
  }
  let retuneTimer = 0;
  let noteTimer = 0;
  skinSwitch.addEventListener('click', () => {
    if (skinLocked()) return;
    const skin = nextSkin(state.skin);
    commit({ ...shift, game: setSkin(state, skin) });
    sound('toggle');
    // 地址栏同步：刷新后仍是这种夜晚；不跳转、不留历史
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('skin', skin);
      window.history.replaceState(window.history.state, '', url);
    } catch {
      /* 某些嵌入环境不允许改地址，忽略 */
    }
    if (!reducedMotion()) {
      window.clearTimeout(retuneTimer);
      root.classList.remove('retune');
      void root.offsetWidth; // 重新触发动画
      root.classList.add('retune');
      retuneTimer = window.setTimeout(() => root.classList.remove('retune'), RETUNE_MS);
    }
    skinNote.textContent = t('ui.skin.switched', { name: t(`ui.skin.${skin}`) });
    skinNote.hidden = false;
    window.clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => (skinNote.hidden = true), SKIN_NOTE_MS);
  });

  // ── 语言拨钮与收音机（WO-10C）──
  /** 和氛围拨杆同一规则：盖章演出中、档案层打开时不响应。 */
  function paintTools(): void {
    lang.paint(state.locale, t, skinLocked());
    if (bgm) {
      bgm.setSkin(state.skin);
      bgm.setMood(night1Mood(state, root.dataset.booted === 'true'));
      music.paint(bgm, t);
      root.dataset.music = bgm.status;
      root.dataset.bgm = bgm.mood;
    }
  }
  lang.node.addEventListener('click', () => {
    if (skinLocked()) return;
    const locale = nextLocale(state.locale);
    commit({ ...shift, game: setLocale(state, locale) });
    sound('toggle');
    syncSearchParam('lang', locale);
    applyDocumentLocale(locale, t('ui.title'));
    if (!reducedMotion()) {
      window.clearTimeout(retuneTimer);
      root.classList.remove('retune');
      void root.offsetWidth; // 重新触发动画
      root.classList.add('retune');
      retuneTimer = window.setTimeout(() => root.classList.remove('retune'), RETUNE_MS);
    }
    skinNote.textContent = t('ui.lang.switched', { name: t(`ui.lang.${locale}`) });
    skinNote.hidden = false;
    window.clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => (skinNote.hidden = true), SKIN_NOTE_MS);
  });
  music.node.addEventListener('click', () => {
    if (!bgm) return;
    bgm.unlock();
    bgm.setEnabled(!bgm.enabled);
    paintTools();
    persist();
  });

  // ── 档案柜与复盘档案（对话层） ──
  let opener: HTMLElement | null = null;
  function openLayer(layer: HTMLElement, from: HTMLElement, focus: HTMLElement): void {
    opener = from;
    layer.hidden = false;
    root.dataset.layer = layer === wall ? 'wall' : 'debrief';
    paintSkinSwitch();
    paintTools();
    paintExit();
    focus.focus({ preventScroll: true });
  }
  function closeLayers(): boolean {
    if (wall.hidden && debrief.hidden) return false;
    if (!wall.hidden) sound('drawer');
    wall.hidden = true;
    debrief.hidden = true;
    delete root.dataset.layer;
    paintSkinSwitch();
    paintTools();
    paintExit();
    opener?.focus({ preventScroll: true });
    opener = null;
    return true;
  }

  function paintWall(): void {
    wallTitle.textContent = t('wall.title');
    wallSub.textContent = t('wall.sub');
    wallClock.textContent = t('wall.oxygen', { clock: formatClock(state.oxygen.remainingMs) });
    wallClose.textContent = t('wall.close');
    stampWall(state).forEach((slot, i) => {
      const card = wallCards[i]!;
      card.dataset.filed = String(slot.filed);
      const [, stamp, caption] = card.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      stamp.textContent = slot.filed ? t(slot.title) : t('wall.empty');
      caption.textContent = slot.filed ? t(slot.caption) : '';
      caption.hidden = !slot.filed;
    });
  }
  archive.addEventListener('click', () => {
    if (root.dataset.booted !== 'true' || state.activeEnding) return;
    sound('drawer');
    paintWall();
    openLayer(wall, archive, wallClose);
  });
  wallClose.addEventListener('click', () => closeLayers());
  wall.addEventListener('click', (e) => {
    if (e.target === wall) closeLayers();
  });

  let printed = false;
  let printerTimer = 0;
  function paintPrinter(): void {
    printer.hidden = !(printed && isNightCleared(state));
    slipNote.textContent = t('printer.slip');
    slip.textContent = t('printer.take');
  }

  function buildDebrief(): HTMLButtonElement {
    return renderDebriefSheet(debrief, renderDebrief(shift), () => closeLayers(), 's0-debrief-title');
  }
  slip.addEventListener('click', () => {
    if (!isNightCleared(state)) return;
    sound('printer');
    const focus = buildDebrief();
    openLayer(debrief, slip, focus);
  });

  let filing: 'new' | 'again' | null = null;
  let shownEnding: EndingId | null = null;
  let rewindTimer = 0;
  function paintEnding(): void {
    const active = state.activeEnding?.id ?? null;
    if (active === shownEnding) return;
    if (active) {
      window.clearTimeout(rewindTimer);
      root.dataset.ending = active;
      ending.dataset.phase = 'stamp';
      endingStamp.textContent = t(endingTitleKey(active));
      const cap = captionKey(active);
      endingCaption.textContent = cap ? t(cap) : '';
      endingRewind.textContent = t('ending.rewind');
      endingFiled.dataset.filed = filing ?? 'again';
      endingFiled.textContent =
        filing === 'new'
          ? t('ending.filed.new', { count: state.collected.length, total: ENDING_IDS.length })
          : t('ending.filed.again');
    } else {
      // 盖章演出结束 → 0.5 秒倒带
      ending.dataset.phase = 'rewind';
      rewindTimer = window.setTimeout(() => {
        delete root.dataset.ending;
        delete ending.dataset.phase;
      }, REWIND_DURATION_MS);
    }
    shownEnding = active;
  }

  function commit(next: ShiftState): void {
    if (next === shift) return;
    const cues = deriveCues(shift, next);
    const filed = endingFiling(shift.game, next.game);
    if (filed) filing = filed;
    for (const cue of cues) sound(cue);
    if (cues.includes('clear')) {
      window.clearTimeout(printerTimer);
      printerTimer = window.setTimeout(() => {
        printed = true;
        sound('printer');
        paintPrinter();
        printer.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      }, PRINTER_DELAY_MS);
    }
    const before = shift.game;
    shift = next;
    state = shift.game;
    paint();
    if (
      before.collected !== state.collected ||
      before.skin !== state.skin ||
      before.locale !== state.locale ||
      isNightCleared(before) !== isNightCleared(state)
    ) {
      persist();
    }
  }

  function dispatch(action: ShiftAction | CircuitAction): void {
    if (root.dataset.booted !== 'true') return;
    const now = performance.now();
    switch (action.type) {
      case 'flip':
        return commit(shiftFlip(shift, action.index, now));
      case 'pull':
        return commit(shiftPull(shift, now));
      case 'present':
        return commit(shiftPresent(shift, action.lineId, now));
      case 'trust':
        return commit(shiftTrust(shift, now));
      case 'wire':
        return commit(shiftWire(shift, action.a, action.b));
      case 'probe':
        return commit(shiftProbe(shift, action.input));
      case 'selfcheck':
        return commit(shiftSelfCheck(shift, now));
    }
  }

  let lastTick = 0;
  function tick(): void {
    const now = performance.now();
    const step = Math.min(MAX_STEP_MS, Math.max(0, now - lastTick));
    lastTick = now;
    if (document.hidden) return; // 切到别的页面时暂停供氧
    commit(shiftAutoRewind(shiftTick(shift, step, now), now));
  }

  // ── 交互 ──
  function turn(direction: 1 | -1): void {
    const nextBook = turnPage(book, direction);
    if (nextBook === book) return;
    book = nextBook;
    sound('page');
    paintBook(direction);
  }

  function setOpen(open: boolean): void {
    folder.dataset.open = String(open);
    handle.setAttribute('aria-expanded', String(open));
    scrim.classList.toggle('show', open);
  }

  handle.addEventListener('click', () => setOpen(folder.dataset.open !== 'true'));
  scrim.addEventListener('click', () => setOpen(false));
  paper.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null;
    if (!target || !paper.contains(target) || (target as HTMLButtonElement).disabled) return;
    const act = target.dataset.act!;
    if (act === 'slip-peel') {
      const peeled = peelSlip(slips);
      if (peeled === slips) return;
      slips = peeled;
      sound('page');
    } else if (act === 'bench-swap') {
      bench = cycleBenchGate(bench);
      sound('clip');
    } else if (act.startsWith('bench-')) {
      const next = toggleBench(bench, act.slice('bench-'.length) as BenchSwitch);
      if (next === bench) return;
      bench = next;
      sound('toggle');
    } else return;
    paintBook(0);
  });
  prev.addEventListener('click', () => turn(-1));
  next.addEventListener('click', () => turn(1));
  corner.addEventListener('click', () => turn(1));

  let startX = 0;
  let startY = 0;
  let tracking = false;
  paper.addEventListener('pointerdown', (e) => {
    tracking = true;
    startX = e.clientX;
    startY = e.clientY;
  });
  paper.addEventListener('pointerup', (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1);
  });
  paper.addEventListener('pointercancel', () => (tracking = false));

  function endBoot(): void {
    if (root.dataset.booted === 'true') return;
    root.dataset.booted = 'true';
    lastTick = performance.now();
    window.setInterval(tick, TICK_MS);
    paint();
  }

  document.addEventListener('keydown', (e) => {
    if (root.dataset.booted !== 'true') {
      briefing.key(e);
      return;
    }
    if (e.key === 'Escape') {
      if (!closeLayers()) setOpen(false);
      return;
    }
    if (root.dataset.layer) return; // 档案层打开时，方向键不翻守则
    // 方向键只在守则夹里（或没有任何控件获得焦点时）翻页，不和工位上的按键抢
    const focus = document.activeElement;
    const free = !focus || focus === document.body || folder.contains(focus);
    if (!free) return;
    if (e.key === 'ArrowRight') turn(1);
    else if (e.key === 'ArrowLeft') turn(-1);
  });

  paint();

  return {
    root,
    update(nextState: GameState): void {
      commit({ ...shift, game: nextState });
    },
  };
}

/**
 * 《异常复盘档案》的纸页（黑底琥珀字）：第一夜、第二夜共用同一种画法（WO-12 抽出）。
 * 把纸页画进 `host`，返回顶部「收起档案」按钮（打开时焦点落在它上面）。
 */
export function renderDebriefSheet(host: HTMLElement, doc: DebriefDoc, onClose: () => void, titleId: string): HTMLButtonElement {
  let i = 0;
  const line = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) => {
    const node = el(tag, cls, text);
    node.style.setProperty('--i', String(i++));
    return node;
  };
  const closeTop = el('button', 'debrief-close', doc.close);
  closeTop.type = 'button';
  const closeEnd = el('button', 'debrief-close', doc.close);
  closeEnd.type = 'button';
  for (const b of [closeTop, closeEnd]) b.addEventListener('click', () => onClose());

  // 标签后的空隙：中文用全角空格，英文用普通空格（WO-12：英文档案里不该混进全角字符）
  const gap = /[\u3400-\u9fff]/.test(doc.sceneLabel) ? '\u3000' : ' ';
  const sheet = el('article', 'debrief-sheet');
  const title = line('h2', 'debrief-title', doc.title);
  title.id = titleId;
  host.setAttribute('aria-labelledby', title.id);
  sheet.append(closeTop, title, line('p', 'debrief-sub', doc.sub), line('p', 'debrief-stats', doc.stats));
  for (const sec of doc.sections) {
    const part = el('section', 'debrief-part');
    part.dataset.part = sec.id;
    part.append(line('h3', 'debrief-h', sec.heading));
    const scene = line('p', 'debrief-scene');
    scene.append(el('b', undefined, `${doc.sceneLabel}${gap}`), sec.scene);
    part.append(scene);
    if (sec.bits) {
      const row = line('p', 'debrief-bits');
      row.setAttribute('aria-label', sec.bits.text);
      sec.bits.weights.forEach((w, k) => {
        const cell = el('span', 'debrief-bit');
        cell.dataset.on = String(sec.bits!.on[k]);
        cell.append(el('i', undefined, sec.bits!.on[k] ? '1' : '0'), el('small', undefined, String(w)));
        row.append(cell);
      });
      part.append(row);
    }
    if (sec.trail) {
      const row = line('p', 'debrief-bits debrief-trail');
      row.dataset.testid = 'debrief-trail';
      row.setAttribute('aria-label', sec.trail.join(' → '));
      sec.trail.forEach((n, k) => {
        if (k > 0) row.append(el('span', 'debrief-arrow', '→'));
        row.append(el('span', 'debrief-step', String(n)));
      });
      part.append(row);
    }
    // 第三夜（WO-19）：本局三份译文一份一行；你修过的那一段孔格（修之前），单数行、列描红
    if (sec.lines) {
      const list = line('ol', 'debrief-lines');
      list.dataset.testid = 'debrief-lines';
      for (const text of sec.lines) list.append(el('li', 'debrief-line', text));
      part.append(list);
    }
    // 第四夜（WO-25）：交接本上那五个方框字，下面写对出来的数
    if (sec.glyphs) {
      const gl = sec.glyphs;
      const row = line('p', 'debrief-glyphs');
      row.dataset.testid = 'debrief-glyphs';
      row.setAttribute('role', 'img');
      row.setAttribute('aria-label', gl.label);
      gl.glyphs.forEach((g, k) => {
        const cell = el('span', 'debrief-glyph');
        cell.append(glyphNode(g, 'n4-glyph debrief-glyph-mark'), el('small', undefined, String(gl.digits[k] ?? '')));
        row.append(cell);
      });
      part.append(row);
    }
    if (sec.grid) {
      const g = sec.grid;
      const box = line('div', 'debrief-grid');
      box.dataset.testid = 'debrief-grid';
      box.setAttribute('role', 'img');
      box.setAttribute('aria-label', g.label);
      g.holes.forEach((row, r) =>
        row.forEach((on, c) => {
          const cell = el('span', 'debrief-cell');
          cell.dataset.on = String(on);
          if (r === g.row) cell.dataset.oddRow = 'true';
          if (c === g.col) cell.dataset.oddCol = 'true';
          if (r === g.row && c === g.col) cell.dataset.cross = 'true';
          box.append(cell);
        }),
      );
      part.append(box);
    }
    sec.notes.forEach((n, k) => {
      const note = line('p', 'debrief-note');
      if (k === 0) note.append(el('b', undefined, `${doc.noteLabel}${gap}`));
      note.append(n);
      part.append(note);
    });
    sheet.append(part);
  }
  const lessons = el('section', 'debrief-part');
  lessons.dataset.part = 'lessons';
  lessons.append(line('h3', 'debrief-h', doc.lessonsHeading));
  if (doc.lessons.length === 0) lessons.append(line('p', 'debrief-note', doc.noLessons));
  for (const l of doc.lessons) {
    const p = line('p', 'debrief-lesson');
    p.dataset.ending = l.id;
    p.append(el('b', undefined, l.title), ` ${l.text}`);
    lessons.append(p);
  }
  sheet.append(lessons);
  const tail = el('section', 'debrief-tail');
  tail.append(line('h3', 'debrief-h', doc.tailHeading), ...doc.tail.map((x) => line('p', 'debrief-tail-line', x)));
  tail.append(line('p', 'debrief-next', doc.next));
  sheet.append(tail, closeEnd);
  host.replaceChildren(sheet);
  host.scrollTop = 0;
  return closeTop;
}
