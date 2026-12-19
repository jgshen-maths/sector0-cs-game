/**
 * 可复用的牛皮纸守则夹（WO-11，先给第二夜《夜班巡检守则 #02》用；第三、四夜照用）。
 *
 * - 宽屏：桌面右侧一列常驻；≤900px：底部抽屉（把手 + 遮罩），样式沿用第一夜的 `.folder`
 * - 翻页：上一页 / 下一页、纸页右下折角、左右滑动；页码「第 x / y 页」
 * - `paint()` 按「页码 + 渲染结果」签名重绘，签名不变不动 DOM（登记表本班一行随现场变时才重画）
 * - `openAt(pageId)`：提示里的「翻开守则 · 第 N 页」直接翻到那一页并打开抽屉
 *
 * 守则内容与判断都在 `engine/rulebook.ts`，这里只画。
 */
import type { TextKey } from '../engine/gameState';
import {
  canTurn,
  createRulebook,
  goToPage,
  renderPage,
  turnPage,
  type RulebookContext,
  type RulebookPage,
  type RulebookState,
} from '../engine/rulebook';
import { renderRulebookBlock } from './console';

const SWIPE_PX = 48;

export interface FolderOptions {
  readonly pages: readonly RulebookPage[];
  readonly testid: string;
  /** 把手上的名字（如「守则夹 #02」）。 */
  readonly handleKey: TextKey;
  /** 每次重绘时取当前语言、皮肤与现场。 */
  context(): RulebookContext;
  t(key: TextKey, params?: Record<string, string | number>): string;
  /** 翻页时调用（音效留给 WO-12）。 */
  onTurn?(): void;
}

export interface FolderView {
  readonly node: HTMLElement;
  readonly scrim: HTMLElement;
  paint(direction?: 0 | 1 | -1): void;
  turn(direction: 1 | -1): void;
  /** 翻到某一页并打开（手机上拉起抽屉）；找不到这一页时只打开。 */
  openAt(pageId: string): void;
  setOpen(open: boolean): void;
  isOpen(): boolean;
  /** 当前页的 id。 */
  pageId(): string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function mountFolder(options: FolderOptions): FolderView {
  const { pages, t } = options;
  let book: RulebookState = createRulebook(pages.length);
  let signature = '';

  const folder = el('aside', 'folder');
  folder.dataset.open = 'false';
  folder.dataset.testid = options.testid;
  const handle = el('button', 'folder-handle');
  handle.type = 'button';
  handle.setAttribute('aria-expanded', 'false');
  const body = el('div', 'folder-body');
  body.id = `s0-${options.testid}-body`;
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

  function paint(direction: 0 | 1 | -1 = 0): void {
    const page = pages[book.page]!;
    const rendered = renderPage(page, options.context());
    const sig = `${book.page}|${JSON.stringify(rendered)}`;
    if (sig !== signature || direction !== 0) {
      signature = sig;
      paper.dataset.pageId = rendered.id;
      paper.replaceChildren(...rendered.blocks.map(renderRulebookBlock));
    }
    const count = t('rulebook.pageOf', { page: book.page + 1, total: book.total });
    counter.textContent = count;
    handle.textContent = `${t(options.handleKey)} · ${count}`;
    prev.textContent = `‹ ${t('rulebook.prev')}`;
    next.textContent = `${t('rulebook.next')} ›`;
    prev.disabled = !canTurn(book, -1);
    next.disabled = !canTurn(book, 1);
    corner.disabled = !canTurn(book, 1);
    corner.setAttribute('aria-label', t('rulebook.next'));
    if (direction !== 0 && !reducedMotion()) {
      paper.classList.remove('flip-next', 'flip-prev');
      void paper.offsetWidth; // 重新触发翻页动画
      paper.classList.add(direction === 1 ? 'flip-next' : 'flip-prev');
    }
  }

  function turn(direction: 1 | -1): void {
    const nextBook = turnPage(book, direction);
    if (nextBook === book) return;
    book = nextBook;
    options.onTurn?.();
    paint(direction);
  }

  function setOpen(open: boolean): void {
    folder.dataset.open = String(open);
    handle.setAttribute('aria-expanded', String(open));
    scrim.classList.toggle('show', open);
  }

  function openAt(pageId: string): void {
    const index = pages.findIndex((p) => p.id === pageId);
    if (index >= 0 && index !== book.page) {
      const direction = index > book.page ? 1 : -1;
      book = goToPage(book, index);
      options.onTurn?.();
      paint(direction);
    }
    setOpen(true);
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

  paint(0);
  return {
    node: folder,
    scrim,
    paint,
    turn,
    openAt,
    setOpen,
    isOpen: () => folder.dataset.open === 'true',
    pageId: () => pages[book.page]!.id,
  };
}
