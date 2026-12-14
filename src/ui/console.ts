/**
 * 值班控制台外壳（UI 层）：只调用引擎接口取文本与状态，不复制任何规则判断。
 *
 * - 顶部状态条：机房铭牌、异常死亡档案徽章（6 盏指示灯）、应急供氧表
 * - 三个谜题工位：B2 通风阀、隔离门监控（WO-03 接通）、防爆门配电板（WO-04 接通）
 * - 计时循环：开机后由引擎推进供氧；坏结局 3 秒盖章演出 → 0.5 秒倒带回到出事前
 * - 牛皮纸守则夹：桌面端常驻右侧，手机端为底部抽屉；按钮 / 折角 / 键盘 / 滑动翻页
 * - CRT 开机字幕：自动淡出，点击或按键立刻跳过
 */
import {
  ENDING_IDS,
  REWIND_DURATION_MS,
  archiveBadge,
  endingTitleKey,
  formatClock,
  isNightCleared,
  isTextKey,
  oxygenRatio,
  resolveText,
  type EndingId,
  type GameState,
  type TextKey,
} from '../engine/gameState';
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
import { mountCircuitBay, type CircuitAction } from './circuit';
import { mountLogBay, mountValveBay, type BayView, type ShiftAction } from './puzzles';
import {
  NIGHT1_RULEBOOK,
  canTurn,
  createRulebook,
  renderPage,
  turnPage,
  type RenderedBlock,
  type RulebookState,
} from '../engine/rulebook';

const BOOT_MS = 1600;
const BOOT_MS_REDUCED = 700;
const SWIPE_PX = 48;
/** 计时循环步长；单步最多扣 1 秒，防止后台节流后一次扣掉一大截。 */
const TICK_MS = 250;
const MAX_STEP_MS = 1000;
/** 供氧低于此比例时转为告警。 */
const LOW_OXYGEN = 0.2;
const BAYS: ReadonlyArray<{ id: string; title: TextKey }> = [
  { id: 'valve', title: 'console.bay.valve' },
  { id: 'log', title: 'console.bay.log' },
  { id: 'circuit', title: 'console.bay.circuit' },
];

export interface ConsoleHandle {
  update(state: GameState): void;
  readonly root: HTMLElement;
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

function renderBlock(block: RenderedBlock): HTMLElement {
  switch (block.kind) {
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

export function mountConsole(host: HTMLElement, initial: GameState): ConsoleHandle {
  let shift: ShiftState = createShift(initial);
  let state = shift.game;
  let book: RulebookState = createRulebook(NIGHT1_RULEBOOK.length);
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, state, params);

  const root = el('div', 's0');
  root.dataset.skin = state.skin;
  root.append(el('div', 'crt-layer crt-scan'), el('div', 'crt-layer crt-vignette'));

  // ── 顶部状态条 ──
  const bar = el('header', 'bar');
  const plate = el('div', 'plate');
  const plateName = el('strong', 'plate-name');
  const plateShift = el('span', 'plate-shift');
  plate.append(plateName, plateShift);

  const archive = el('div', 'archive');
  archive.setAttribute('role', 'status');
  archive.dataset.testid = 'archive-badge';
  const archiveText = el('span', 'archive-text');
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
  bar.append(plate, archive, oxygen);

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

  // ── 开机字幕 ──
  const boot = el('div', 'boot');
  boot.setAttribute('aria-hidden', 'true');
  const bootLines = (['console.boot.1', 'console.boot.2', 'console.boot.3'] as const).map((k, i) => {
    const line = el('p', 'boot-line');
    line.style.setProperty('--i', String(i));
    line.dataset.key = k;
    return line;
  });
  const bootSkip = el('p', 'boot-skip');
  boot.append(...bootLines, bootSkip);

  // ── 坏结局盖章层 ──
  const ending = el('div', 'ending');
  ending.setAttribute('role', 'alert');
  ending.dataset.testid = 'ending';
  const endingStamp = el('p', 'ending-stamp');
  const endingCaption = el('p', 'ending-caption');
  const endingRewind = el('p', 'ending-rewind');
  ending.append(endingStamp, endingCaption, endingRewind);

  root.append(bar, desk, ending, boot);
  host.replaceChildren(root);

  // ── 谜题工位 ──
  const bayCtx = {
    t: (key: TextKey, params?: Record<string, string | number>) => t(key, params),
    dispatch: (action: ShiftAction | CircuitAction) => dispatch(action),
  };
  const views: BayView[] = [
    mountValveBay(bayScreens.get('valve')!, bayCtx),
    mountLogBay(bayScreens.get('log')!, bayCtx),
    mountCircuitBay(bayScreens.get('circuit')!, bayCtx),
  ];

  // ── 渲染 ──
  function paintBook(direction: 0 | 1 | -1): void {
    const page = NIGHT1_RULEBOOK[book.page]!;
    const rendered = renderPage(page, state);
    paper.dataset.pageId = rendered.id;
    paper.replaceChildren(...rendered.blocks.map(renderBlock));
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
    plateName.textContent = t('console.plate');
    plateShift.textContent = t('console.shift');
    archiveText.textContent = archiveBadge(state);
    archive.setAttribute('aria-label', t('console.lamps', { count: state.collected.length, total: ENDING_IDS.length }));
    [...lamps.children].forEach((lamp, i) => lamp.classList.toggle('lit', i < state.collected.length));
    oxLabel.textContent = t('ui.oxygen');
    oxClock.textContent = formatClock(state.oxygen.remainingMs);
    oxFill.style.width = `${Math.round(oxygenRatio(state.oxygen) * 100)}%`;
    const running = root.dataset.booted === 'true';
    const low = running && oxygenRatio(state.oxygen) < LOW_OXYGEN;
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
    bootLines.forEach((line) => (line.textContent = t(line.dataset.key as TextKey)));
    bootSkip.textContent = t('console.boot.skip');
    paintBook(0);
  }

  function bayState(id: string): 'offline' | 'live' | 'solved' {
    if (id === 'valve') return state.solved.valve ? 'solved' : 'live';
    if (id === 'log') return state.solved.assistant ? 'solved' : state.solved.valve ? 'live' : 'offline';
    return state.solved.escape ? 'solved' : state.solved.assistant ? 'live' : 'offline';
  }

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
    shift = next;
    state = shift.game;
    paint();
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
    paintBook(direction);
  }

  function setOpen(open: boolean): void {
    folder.dataset.open = String(open);
    handle.setAttribute('aria-expanded', String(open));
    scrim.classList.toggle('show', open);
  }

  handle.addEventListener('click', () => setOpen(folder.dataset.open !== 'true'));
  scrim.addEventListener('click', () => setOpen(false));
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
    boot.classList.add('gone');
    window.setTimeout(() => boot.remove(), 400);
    lastTick = performance.now();
    window.setInterval(tick, TICK_MS);
    paint();
  }
  boot.addEventListener('click', endBoot);
  window.setTimeout(endBoot, reducedMotion() ? BOOT_MS_REDUCED : BOOT_MS);

  document.addEventListener('keydown', (e) => {
    if (root.dataset.booted !== 'true') {
      endBoot();
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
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
