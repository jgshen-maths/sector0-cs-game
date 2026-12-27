/**
 * WO-24A · 全层手动翻页剧情简报 + 过场 Demo 外壳（UI 层）。
 *
 * - 简报：四层进场都是同一张「交接卡」，三页固定结构（发生了什么 → 不修会怎样 → 今晚怎么算过关），
 *   玩家点「下一句」或按 Enter / 空格翻页，右上角常驻「跳过简报」。**不设定时器**：不点就一直停在这一页，
 *   本层的表在 `onDone` 之前一律不走（各层自己负责：`onDone` 才开表）。
 * - Demo 外壳：在真面板上挖洞高亮几个真控件（遮罩 + 描边框），气泡里一句大白话 + 一张固定示意图，
 *   「下一步」或点高亮框推进；最后一拍给「再看一遍」/「开始」两个按钮，右上角常驻「跳过」。
 *   外壳不碰任何现场，只读目标元素的位置；各层在 Demo 开着时自己冻结现场。
 *
 * 纯函数（不碰 DOM）在前，供 `tests/briefing.test.ts`；挂载在后。
 */
import type { TextKey } from '../engine/gameState';

// ─────────────────────────── 纯函数：简报 ───────────────────────────

/** 进场简报属于哪一夜（B2 第一夜 … B5 第四夜）。 */
export type BriefNight = 1 | 2 | 3 | 4;
export const BRIEF_NIGHTS: readonly BriefNight[] = [1, 2, 3, 4];
/** 每一层固定三页。 */
export const BRIEF_PAGES = 3;

export interface BriefKeys {
  readonly title: TextKey;
  /** 每一页的小标题（三层共用：发生了什么 / 不修会怎样 / 今晚怎么算过关）。 */
  readonly heads: readonly TextKey[];
  /** 每一页正文（每页一两句大白话）。 */
  readonly pages: readonly TextKey[];
  /** 最后一页的按钮：「进入本层」，B4 是「开始演练」（后面接 Demo）。 */
  readonly go: TextKey;
}

export function briefKeys(night: BriefNight): BriefKeys {
  const pages = Array.from({ length: BRIEF_PAGES }, (_, i) => `brief.n${night}.${i + 1}` as TextKey);
  const heads = Array.from({ length: BRIEF_PAGES }, (_, i) => `brief.head.${i + 1}` as TextKey);
  return { title: `brief.n${night}.title` as TextKey, heads, pages, go: night === 3 ? 'brief.drill' : 'brief.enter' };
}

export interface BriefState {
  /** 当前页（0 起）。 */
  readonly page: number;
  readonly total: number;
  /** 翻过最后一页或按了跳过。 */
  readonly done: boolean;
  readonly skipped: boolean;
}

export function createBrief(total: number = BRIEF_PAGES): BriefState {
  return { page: 0, total: Math.max(1, total), done: false, skipped: false };
}

/** 下一句：最后一页再按一次就是进入本层。 */
export function briefNext(b: BriefState): BriefState {
  if (b.done) return b;
  if (b.page + 1 >= b.total) return { ...b, done: true };
  return { ...b, page: b.page + 1 };
}

export function briefSkip(b: BriefState): BriefState {
  return b.done ? b : { ...b, done: true, skipped: true };
}

/** 是不是最后一页（按钮从「下一句」换成「进入本层」）。 */
export function briefLast(b: BriefState): boolean {
  return b.page + 1 >= b.total;
}

/** 键盘：Enter / 空格翻页；别的键不动（不像旧开机字幕那样按任意键就跳过）。 */
export function briefKeyAction(key: string): 'next' | null {
  return key === 'Enter' || key === ' ' || key === 'Spacebar' ? 'next' : null;
}

// ─────────────────────────── 纯函数：Demo ───────────────────────────

export interface DemoState {
  /** 第几拍（0 起）。 */
  readonly beat: number;
  readonly total: number;
  /** playing = 在演；end = 最后一拍演完、等玩家选「再看一遍 / 开始」；done = 关了。 */
  readonly status: 'playing' | 'end' | 'done';
  readonly skipped: boolean;
  /** 一共看了几遍（重看一次加一）。 */
  readonly round: number;
}

export function createDemo(total: number): DemoState {
  return { beat: 0, total: Math.max(1, total), status: 'playing', skipped: false, round: 1 };
}

/** 下一步：最后一拍再按一次，停在「再看一遍 / 开始」。 */
export function demoNext(d: DemoState): DemoState {
  if (d.status !== 'playing') return d;
  if (d.beat + 1 >= d.total) return { ...d, status: 'end' };
  return { ...d, beat: d.beat + 1 };
}

export function demoAgain(d: DemoState): DemoState {
  if (d.status === 'done') return d;
  return { ...d, beat: 0, status: 'playing', round: d.round + 1 };
}

export function demoFinish(d: DemoState): DemoState {
  return d.status === 'done' ? d : { ...d, status: 'done' };
}

export function demoSkip(d: DemoState): DemoState {
  return d.status === 'done' ? d : { ...d, status: 'done', skipped: true };
}

export interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export function rectsOverlap(a: Box, b: Box, gap = 0): boolean {
  return a.left < b.left + b.width + gap && b.left < a.left + a.width + gap && a.top < b.top + b.height + gap && b.top < a.top + a.height + gap;
}

/** 两个框相交的面积（不相交为 0）。 */
export function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** 一组框的外接框；空组为 null。 */
export function unionBox(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const top = Math.min(...boxes.map((b) => b.top));
  const left = Math.min(...boxes.map((b) => b.left));
  const bottom = Math.max(...boxes.map((b) => b.top + b.height));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  return { top, left, width: right - left, height: bottom - top };
}

/** 气泡放上面还是下面：手机固定在底部；宽屏看目标在上半屏还是下半屏，放到另一边。 */
export function pickBubbleSide(target: Box | null, viewportHeight: number, narrow: boolean): 'top' | 'bottom' {
  if (narrow || !target) return 'bottom';
  return target.top + target.height / 2 > viewportHeight / 2 ? 'top' : 'bottom';
}

// ─────────────────────────── 挂载：简报 ───────────────────────────

type T = (key: TextKey, params?: Record<string, string | number>) => string;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, testid: string): HTMLButtonElement {
  const b = el('button', className);
  b.type = 'button';
  b.dataset.testid = testid;
  return b;
}

/** 焦点在这个层里的某个按钮上：Enter / 空格交给按钮自己，页面不再翻一次。 */
function focusedButtonIn(node: HTMLElement): boolean {
  const active = document.activeElement;
  return active instanceof HTMLButtonElement && node.contains(active);
}

export interface BriefOptions {
  readonly night: BriefNight;
  readonly t: T;
  /** 翻完或跳过：各层在这里开表。 */
  onDone(state: BriefState): void;
}

export interface BriefView {
  readonly node: HTMLElement;
  /** 换语言 / 皮肤后重画。 */
  paint(): void;
  /** 未开工时页面的按键交给简报；返回是否吃掉了这一下。 */
  key(e: KeyboardEvent): boolean;
  isDone(): boolean;
}

export function mountBriefing(options: BriefOptions): BriefView {
  const { t } = options;
  const keys = briefKeys(options.night);
  let state = createBrief(keys.pages.length);

  const node = el('div', 'brief');
  node.dataset.testid = 'briefing';
  node.dataset.night = String(options.night);
  node.setAttribute('role', 'dialog');
  node.setAttribute('aria-modal', 'true');
  const skip = button('brief-skip', 'briefing-skip');
  const card = el('article', 'brief-card');
  const title = el('p', 'brief-title');
  title.id = `s0-brief-${options.night}-title`;
  node.setAttribute('aria-labelledby', title.id);
  const dots = el('ol', 'brief-dots');
  dots.setAttribute('aria-hidden', 'true');
  const dotEls = keys.pages.map(() => {
    const d = el('li');
    dots.append(d);
    return d;
  });
  const head = el('h2', 'brief-head');
  head.dataset.testid = 'briefing-head';
  const text = el('p', 'brief-text');
  text.dataset.testid = 'briefing-text';
  text.setAttribute('aria-live', 'polite');
  const foot = el('div', 'brief-foot');
  const count = el('span', 'brief-count');
  const hint = el('span', 'brief-keys');
  const next = button('brief-next', 'briefing-next');
  foot.append(count, hint, next);
  card.append(title, dots, head, text, foot);
  node.append(skip, card);

  function paint(): void {
    node.dataset.page = String(state.page + 1);
    node.dataset.done = String(state.done);
    skip.textContent = t('brief.skip');
    title.textContent = t(keys.title);
    dotEls.forEach((d, i) => d.classList.toggle('on', i <= state.page));
    head.textContent = t(keys.heads[state.page]!);
    text.textContent = t(keys.pages[state.page]!);
    count.textContent = t('brief.page', { page: state.page + 1, total: state.total });
    hint.textContent = t('brief.keys');
    next.textContent = t(briefLast(state) ? keys.go : 'brief.next');
    next.dataset.last = String(briefLast(state));
  }

  function finish(): void {
    node.classList.add('gone');
    window.setTimeout(() => node.remove(), 400);
    options.onDone(state);
  }

  function advance(nextState: BriefState): void {
    if (state.done || nextState === state) return;
    state = nextState;
    paint();
    if (state.done) finish();
  }

  next.addEventListener('click', () => advance(briefNext(state)));
  skip.addEventListener('click', () => advance(briefSkip(state)));

  paint();
  // 挂上之后把焦点给「下一句」：Enter / 空格由按钮自己响应
  queueMicrotask(() => {
    if (!state.done && node.isConnected) next.focus({ preventScroll: true });
  });

  return {
    node,
    paint,
    key(e: KeyboardEvent): boolean {
      if (state.done) return false;
      if (focusedButtonIn(node)) return true;
      if (briefKeyAction(e.key) === 'next') {
        e.preventDefault();
        advance(briefNext(state));
      }
      return true;
    },
    isDone: () => state.done,
  };
}

// ─────────────────────────── 挂载：Demo 外壳 ───────────────────────────

export interface DemoTarget {
  readonly el: HTMLElement | null;
  /** focus = 普通高亮；danger = 红框特写（如电键：死也不能碰）。 */
  readonly tone: 'focus' | 'danger';
}

export interface DemoBeat {
  /** 一句大白话。 */
  readonly line: TextKey;
  /** 补充一句（规矩、禁区）。 */
  readonly note: TextKey;
  targets(): readonly DemoTarget[];
  /** 气泡里的固定示意图（与今晚的现场无关）。 */
  mini?(): HTMLElement;
}

export interface DemoKeys {
  readonly title: TextKey;
  readonly tag: TextKey;
  /** 「第 {n}/{total} 拍」。 */
  readonly beat: TextKey;
  readonly next: TextKey;
  readonly again: TextKey;
  readonly start: TextKey;
  readonly skip: TextKey;
}

export interface DemoOptions {
  readonly beats: readonly DemoBeat[];
  readonly keys: DemoKeys;
  readonly t: T;
  /** 关上 Demo：跳过或「开始」。 */
  onClose(state: DemoState): void;
  /** 每一拍换上来时（给页面写 data 属性、出声）。 */
  onBeat?(state: DemoState): void;
}

export interface DemoView {
  readonly node: HTMLElement;
  /** 从第 1 拍开演（重看也走这里）。 */
  open(): void;
  isOpen(): boolean;
  paint(): void;
  key(e: KeyboardEvent): boolean;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const FOCUS_PAD = 6;
let demoSerial = 0;

function narrowViewport(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px)').matches;
}

export function mountDemo(options: DemoOptions): DemoView {
  const { t, keys, beats } = options;
  let state: DemoState = { ...createDemo(beats.length), status: 'done' };
  const maskId = `s0-demo-mask-${++demoSerial}`;

  const node = el('div', 'demo');
  node.dataset.testid = 'demo';
  node.hidden = true;
  node.setAttribute('role', 'dialog');
  node.setAttribute('aria-modal', 'true');

  // 遮罩：一整块暗色，在高亮框处挖洞（SVG mask）
  const shade = document.createElementNS(SVG_NS, 'svg');
  shade.classList.add('demo-shade');
  shade.setAttribute('aria-hidden', 'true');
  const defs = document.createElementNS(SVG_NS, 'defs');
  const mask = document.createElementNS(SVG_NS, 'mask');
  mask.id = maskId;
  const maskBase = document.createElementNS(SVG_NS, 'rect');
  maskBase.setAttribute('width', '100%');
  maskBase.setAttribute('height', '100%');
  maskBase.setAttribute('fill', 'white');
  mask.append(maskBase);
  defs.append(mask);
  const veil = document.createElementNS(SVG_NS, 'rect');
  veil.setAttribute('width', '100%');
  veil.setAttribute('height', '100%');
  veil.setAttribute('class', 'demo-veil');
  veil.setAttribute('mask', `url(#${maskId})`);
  shade.append(defs, veil);

  const frames = el('div', 'demo-frames');
  frames.setAttribute('aria-hidden', 'true');
  const skip = button('demo-skip', 'demo-skip');
  const bubble = el('section', 'demo-bubble');
  bubble.dataset.testid = 'demo-bubble';
  const headRow = el('p', 'demo-head');
  const title = el('span', 'demo-title');
  title.id = `${maskId}-title`;
  node.setAttribute('aria-labelledby', title.id);
  const tag = el('span', 'demo-tag');
  const beatNo = el('span', 'demo-beat');
  beatNo.dataset.testid = 'demo-beat';
  headRow.append(title, tag, beatNo);
  const line = el('p', 'demo-line');
  line.dataset.testid = 'demo-line';
  line.setAttribute('aria-live', 'polite');
  const note = el('p', 'demo-note');
  const mini = el('div', 'demo-mini');
  mini.dataset.testid = 'demo-mini';
  const btns = el('div', 'demo-btns');
  btns.dataset.testid = 'demo-btns';
  const next = button('demo-btn demo-next', 'demo-next');
  const again = button('demo-btn', 'demo-again');
  const start = button('demo-btn demo-start', 'demo-start');
  btns.append(next, again, start);
  bubble.append(headRow, line, note, mini, btns);
  node.append(shade, frames, skip, bubble);

  let boxes: Box[] = [];
  let miniBeat = -1;
  /** 一共开过几次（开局自动一次，守则夹首页重看再加）。 */
  let opened = 0;

  function currentTargets(): DemoTarget[] {
    if (state.status === 'done') return [];
    return beats[state.beat]!.targets().filter((x): x is DemoTarget & { el: HTMLElement } => !!x.el && x.el.isConnected);
  }

  function measure(): { box: Box; tone: DemoTarget['tone'] }[] {
    return currentTargets()
      .map((x) => {
        const r = x.el!.getBoundingClientRect();
        return {
          box: { top: r.top - FOCUS_PAD, left: r.left - FOCUS_PAD, width: r.width + FOCUS_PAD * 2, height: r.height + FOCUS_PAD * 2 },
          tone: x.tone,
        };
      })
      .filter((x) => x.box.width > FOCUS_PAD * 2 && x.box.height > FOCUS_PAD * 2);
  }

  function bubbleBox(): Box {
    const r = bubble.getBoundingClientRect();
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  }

  /** 画高亮框与遮罩洞；气泡挑一边，和框相交就换边。 */
  function layout(): void {
    if (state.status === 'done') return;
    const found = measure();
    boxes = found.map((f) => f.box);
    const narrow = narrowViewport();
    const preferred = pickBubbleSide(boxes[0] ?? null, window.innerHeight, narrow);
    // 两边都量一下：和所有高亮框相交面积小的那一边（先试首选边，不相交就不再换）
    let side = preferred;
    let best = Infinity;
    for (const candidate of [preferred, preferred === 'top' ? 'bottom' : 'top'] as const) {
      bubble.dataset.side = candidate;
      const b = bubbleBox();
      // 第一个目标是这一拍的主角、红框是禁区：压住它们的代价按 1000 倍算，宁可盖住次要目标
      const area = found.reduce((sum, x, i) => sum + overlapArea(b, x.box) * (i === 0 || x.tone === 'danger' ? 1000 : 1), 0);
      if (area < best) {
        best = area;
        side = candidate;
      }
      if (area === 0) break;
    }
    bubble.dataset.side = side;
    node.dataset.side = side;
    // 被气泡盖住的次要目标不画框（看不见，框反倒压在气泡的按钮上）；第一个目标与红框总是画
    const shown = bubbleBox();
    const drawn = found.filter((f, i) => i === 0 || f.tone === 'danger' || overlapArea(shown, f.box) === 0);
    boxes = drawn.map((f) => f.box);
    while (mask.childNodes.length > 1) mask.lastChild!.remove();
    frames.replaceChildren(
      ...drawn.map((f, i) => {
        const hole = document.createElementNS(SVG_NS, 'rect');
        hole.setAttribute('x', String(f.box.left));
        hole.setAttribute('y', String(f.box.top));
        hole.setAttribute('width', String(f.box.width));
        hole.setAttribute('height', String(f.box.height));
        hole.setAttribute('rx', '6');
        hole.setAttribute('fill', 'black');
        mask.append(hole);
        const frame = el('i', 'demo-focus');
        frame.dataset.testid = 'demo-focus';
        frame.dataset.tone = f.tone;
        frame.dataset.index = String(i);
        frame.style.top = `${f.box.top}px`;
        frame.style.left = `${f.box.left}px`;
        frame.style.width = `${f.box.width}px`;
        frame.style.height = `${f.box.height}px`;
        return frame;
      }),
    );
  }

  /** 每拍开始：把第一个目标滚到气泡的另一侧，再画框。 */
  function bringIntoView(): void {
    const first = currentTargets()[0]?.el;
    if (!first) return;
    const narrow = narrowViewport();
    const r = first.getBoundingClientRect();
    if (narrow) {
      // 手机：气泡固定在底部，目标滚到屏幕上沿往下一点
      const room = window.innerHeight - bubble.getBoundingClientRect().height - 24;
      const want = Math.max(12, Math.min(64, room - r.height));
      window.scrollBy({ top: r.top - want, behavior: 'instant' as ScrollBehavior });
      return;
    }
    if (r.top < 0 || r.bottom > window.innerHeight) first.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
  }

  function paintBeat(): void {
    const beat = beats[state.beat]!;
    node.dataset.beat = String(state.beat + 1);
    node.dataset.status = state.status;
    title.textContent = t(keys.title);
    tag.textContent = t(keys.tag);
    beatNo.textContent = t(keys.beat, { n: state.beat + 1, total: state.total });
    line.textContent = t(beat.line);
    note.textContent = t(beat.note);
    if (miniBeat !== state.beat || !beat.mini) {
      miniBeat = state.beat;
      mini.replaceChildren(...(beat.mini ? [beat.mini()] : []));
    }
    mini.hidden = !beat.mini;
    const end = state.status === 'end';
    next.hidden = end;
    again.hidden = !end;
    start.hidden = !end;
    next.textContent = t(keys.next);
    again.textContent = t(keys.again);
    start.textContent = t(keys.start);
    skip.textContent = t(keys.skip);
  }

  function show(): void {
    if (node.hidden || state.status === 'done') return; // 开演前那一帧里就被关掉（Esc / 跳过）：别再把字写回隐藏层
    paintBeat();
    bringIntoView();
    layout();
    options.onBeat?.(state);
    const focus = state.status === 'end' ? start : next;
    focus.focus({ preventScroll: true });
  }

  function close(nextState: DemoState): void {
    state = nextState;
    node.hidden = true;
    node.dataset.status = 'done';
    frames.replaceChildren();
    while (mask.childNodes.length > 1) mask.lastChild!.remove();
    window.removeEventListener('resize', onReflow);
    window.removeEventListener('scroll', onReflow, true);
    // 收起后清空：隐藏层的字仍算在 textContent 里，切语言后会留下旧语言的字（WO-19 教训）
    for (const n of [title, tag, beatNo, line, note, next, again, start, skip]) n.textContent = '';
    mini.replaceChildren();
    miniBeat = -1;
    options.onClose(state);
  }

  function step(nextState: DemoState): void {
    if (nextState === state) return;
    state = nextState;
    show();
  }

  let reflowQueued = false;
  function onReflow(): void {
    if (reflowQueued) return;
    reflowQueued = true;
    requestAnimationFrame(() => {
      reflowQueued = false;
      layout();
    });
  }

  next.addEventListener('click', () => step(demoNext(state)));
  again.addEventListener('click', () => step(demoAgain(state)));
  start.addEventListener('click', () => close(demoFinish(state)));
  skip.addEventListener('click', () => close(demoSkip(state)));
  // 点高亮框（按提示点亮对应控件）也算「下一步」；点别处不动
  node.addEventListener('click', (e) => {
    if (state.status !== 'playing') return;
    if (bubble.contains(e.target as Node) || e.target === skip) return;
    const x = e.clientX;
    const y = e.clientY;
    if (boxes.some((b) => x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height)) step(demoNext(state));
  });

  return {
    node,
    open(): void {
      opened += 1;
      state = { ...createDemo(beats.length), round: opened };
      node.dataset.round = String(opened);
      miniBeat = -1;
      node.hidden = false;
      window.addEventListener('resize', onReflow);
      window.addEventListener('scroll', onReflow, true);
      // 先让气泡排好版（知道自己多高），再滚目标、画框
      requestAnimationFrame(show);
      paintBeat();
    },
    isOpen: () => !node.hidden,
    paint(): void {
      if (node.hidden) return;
      paintBeat();
      layout();
    },
    key(e: KeyboardEvent): boolean {
      if (node.hidden) return false;
      if (e.key === 'Escape') {
        e.preventDefault();
        close(demoSkip(state));
        return true;
      }
      if (focusedButtonIn(node)) return true;
      if (briefKeyAction(e.key) === 'next') {
        e.preventDefault();
        if (state.status === 'end') close(demoFinish(state));
        else step(demoNext(state));
      }
      return true;
    },
  };
}
