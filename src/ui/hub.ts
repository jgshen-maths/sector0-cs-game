/**
 * B1 主控大厅（UI 层，WO-07）：一块值班电梯面板 + 档案柜总表 + 019 的便签。
 * 只调用引擎接口（楼层状态、档案合计、文本），不复制任何规则判断。
 *
 * - 楼层按钮 B2–B5：亮着的可以下去；已交班的盖红章、可以重玩；暗着的照样能按，状态条写出原因
 * - 按下亮着的按钮：电梯门合拢 → 调用 `onEnter`（由入口改地址进入那一夜）
 * - 「撕掉交接记录」要按两次（3 秒内）才生效，防止误触
 * - 顶部工具条（WO-10C）：语言拨钮（交给入口重画大厅）、收音机（BGM）开关
 */
import { formatClock, nextLocale, resolveText, type GameState, type Locale, type NightId, type Skin, type TextKey } from '../engine/gameState';
import type { BgmPlayer } from './bgm';
import { createLangSwitch, createMusicButton } from './toolbar';
import { glyphNode } from './glyphs';
import {
  ENDINGS_PER_NIGHT,
  NIGHTS,
  canEnter,
  floorStatus,
  hallTally,
  type FloorStatus,
  type SaveData,
} from '../engine/hub';

/** 电梯门合拢动画时长；之后才换到那一层。 */
const DOORS_MS = 650;
/** 两次确认的有效时间。 */
const CONFIRM_MS = 3000;

export interface HallOptions {
  readonly skin: Skin;
  /** 大厅用的语言（WO-10C）；不传为中文。 */
  readonly locale?: Locale;
  /** 一页一台收音机，由入口创建；大厅重画时沿用同一台。 */
  readonly bgm?: BgmPlayer;
  /** 拨了语言拨钮：入口记偏好、改地址并重画大厅。 */
  onLocale?(locale: Locale): void;
  /** 开关了收音机：入口记偏好。 */
  onMusic?(enabled: boolean): void;
  /** 存档能否留到下次；false 时贴一张纸条说明。 */
  readonly durable: boolean;
  onEnter(night: NightId): void;
  /** 撕掉全部交接记录，返回新的（空）存档。 */
  onReset(): SaveData;
}

export interface HallHandle {
  readonly root: HTMLElement;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const STATUS_KEY: Record<FloorStatus, TextKey> = {
  open: 'hall.status.open',
  cleared: 'hall.status.cleared',
  locked: 'hall.status.locked',
  building: 'hall.status.building',
};

export function mountHall(host: HTMLElement, initial: SaveData, opts: HallOptions): HallHandle {
  let save = initial;
  const ctx: Pick<GameState, 'locale' | 'skin'> = { locale: opts.locale ?? 'zh-CN', skin: opts.skin };
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, ctx, params);
  const floorName = (id: NightId) => t(`hall.floor.${id}` as TextKey);
  /** 楼层号：「B2 · 配电与隔离门」里点号前面那一截。 */
  const floorBadge = (id: NightId) => floorName(id).split(' · ')[0]!;

  const root = el('div', 's0 hall');
  root.dataset.skin = opts.skin;
  root.dataset.testid = 'hall';
  root.dataset.locale = ctx.locale;
  root.lang = ctx.locale;
  root.append(el('div', 'crt-layer crt-scan'), el('div', 'crt-layer crt-vignette'));

  // ── 顶部铭牌 ──
  const bar = el('header', 'bar hall-bar');
  const plate = el('div', 'plate');
  plate.append(el('strong', 'plate-name', t('hall.plate')), el('span', 'plate-shift', t('hall.sub')));
  const tools = el('div', 'bar-tools');
  const lang = createLangSwitch();
  const music = createMusicButton();
  tools.append(lang.node, music.node);
  bar.append(plate, tools);
  const bgm = opts.bgm;
  music.node.hidden = !bgm;
  function paintTools(): void {
    lang.paint(ctx.locale, t, going);
    if (bgm) {
      music.paint(bgm, t);
      root.dataset.music = bgm.status;
    }
  }
  lang.node.addEventListener('click', () => {
    if (going || !opts.onLocale) return;
    opts.onLocale(nextLocale(ctx.locale));
  });
  music.node.addEventListener('click', () => {
    if (!bgm) return;
    bgm.unlock();
    bgm.setEnabled(!bgm.enabled);
    opts.onMusic?.(bgm.enabled);
    paintTools();
  });

  // ── 值班电梯面板 ──
  const desk = el('main', 'hall-desk');
  // WO-24A：电梯面板上方两行置顶背景卡（主线直白版）
  const story = el('section', 'hall-story');
  story.dataset.testid = 'hall-story';
  const storyTitle = el('h2', 'hall-story-title', t('hall.story.title'));
  storyTitle.id = 's0-hall-story-title';
  story.setAttribute('aria-labelledby', storyTitle.id);
  story.append(storyTitle, el('p', 'hall-story-line', t('hall.story.1')), el('p', 'hall-story-line', t('hall.story.2')));
  desk.append(story);
  const lift = el('section', 'lift');
  lift.dataset.testid = 'lift';
  const liftTitle = el('h2', 'lift-title', t('hall.panel'));
  liftTitle.id = 's0-lift-title';
  lift.setAttribute('aria-labelledby', liftTitle.id);
  const liftHint = el('p', 'lift-hint', t('hall.hint'));
  const floors = el('ol', 'lift-floors');
  const buttons = NIGHTS.map((night) => {
    const li = el('li', 'lift-row');
    const btn = el('button', 'floor');
    btn.type = 'button';
    btn.dataset.night = night.id;
    btn.dataset.testid = `floor-${night.number}`;
    const badge = el('span', 'floor-no', floorBadge(night.id));
    badge.setAttribute('aria-hidden', 'true');
    const body = el('span', 'floor-body');
    body.append(
      el('strong', 'floor-name', floorName(night.id)),
      el('span', 'floor-title', t(`hall.title.${night.id}` as TextKey)),
      el('span', 'floor-state'),
    );
    const stamp = el('span', 'floor-stamp', t('hall.stamp'));
    stamp.setAttribute('aria-hidden', 'true');
    btn.append(badge, body, stamp);
    li.append(btn);
    floors.append(li);
    return btn;
  });
  const finaleLine = el('p', 'hall-finale');
  finaleLine.dataset.testid = 'hall-finale';
  const liftStatus = el('p', 'lift-status');
  liftStatus.dataset.testid = 'lift-status';
  liftStatus.setAttribute('role', 'status');
  lift.append(liftTitle, liftHint, floors, finaleLine, liftStatus);

  // ── 档案柜总表 + 便签 + 撕档 ──
  const side = el('aside', 'hall-side');
  const tally = el('section', 'tally');
  tally.dataset.testid = 'hall-tally';
  const tallyText = el('p', 'tally-text');
  const tallyRows = el('ul', 'tally-rows');
  const rows = NIGHTS.map((night) => {
    const row = el('li', 'tally-row');
    row.dataset.night = night.id;
    const label = el('span', 'tally-label');
    const lamps = el('span', 'tally-lamps');
    lamps.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < ENDINGS_PER_NIGHT; i++) lamps.append(el('i'));
    row.append(label, lamps);
    tallyRows.append(row);
    return { row, label, lamps };
  });
  tally.append(tallyText, tallyRows);

  // 电梯厅墙上的便签：019 的「一层一层下。别跳层。」；走过「上楼」并贴好纸条后，换成你留给 021 的那一张（WO-25）
  const note = el('figure', 'hall-note');
  note.dataset.testid = 'hall-note';
  const noteText = el('blockquote', 'ink-note');
  const noteBy = el('figcaption', 'hall-note-by');
  const noteMarks = el('p', 'hall-note-marks');
  noteMarks.dataset.testid = 'hall-note-marks';
  noteMarks.setAttribute('role', 'img');
  note.append(noteText, noteMarks, noteBy);

  const reset = el('button', 'hall-reset');
  reset.type = 'button';
  reset.dataset.testid = 'hall-reset';
  const noStore = el('p', 'hall-nostore', t('hall.nostore'));
  noStore.hidden = opts.durable;
  side.append(tally, note, reset, noStore);

  desk.append(lift, side);

  // ── 电梯门 ──
  const doors = el('div', 'lift-doors');
  doors.setAttribute('aria-hidden', 'true');
  doors.append(el('i', 'lift-door lift-door-l'), el('i', 'lift-door lift-door-r'));

  root.append(bar, desk, doors);
  host.replaceChildren(root);

  // ── 渲染 ──
  function paint(): void {
    buttons.forEach((btn, i) => {
      const night = NIGHTS[i]!;
      const status = floorStatus(save, night.id);
      const rec = save.nights[night.id];
      btn.dataset.status = status;
      const stateText = t(STATUS_KEY[status], { clock: formatClock(rec.bestMs ?? 0) });
      (btn.querySelector('.floor-state') as HTMLElement).textContent = stateText;
      btn.setAttribute(
        'aria-label',
        t('hall.floor.label', { floor: floorName(night.id), title: t(`hall.title.${night.id}` as TextKey), status: stateText }),
      );
      // 不用 aria-disabled：锁着的楼层照样能按，按下要说明原因（状态写在 aria-label 里）
      btn.dataset.enter = String(canEnter(save, night.id));
    });
    const sum = hallTally(save);
    tallyText.textContent = t('hall.tally', { count: sum.count, total: sum.total });
    rows.forEach(({ row, label, lamps }, i) => {
      const id = NIGHTS[i]!.id;
      const count = sum.perNight[id];
      row.dataset.count = String(count);
      label.textContent = t('hall.tally.floor', { floor: floorBadge(id), count, total: ENDINGS_PER_NIGHT });
      [...lamps.children].forEach((lamp, k) => lamp.classList.toggle('lit', k < count));
    });
    paintNote();
    paintReset();
    paintTools();
  }

  function paintNote(): void {
    const mine = save.epilogue.note;
    note.dataset.by = mine ? '020' : '019';
    noteText.textContent = mine ? t('hall.note021') : t('hall.note');
    noteBy.textContent = mine ? t('hall.note021.by') : t('hall.note.by');
    noteMarks.hidden = !mine;
    noteMarks.replaceChildren(...(mine ? mine.glyphs.map((g) => glyphNode(g, 'n4-glyph hall-note-mark')) : []));
    if (mine) noteMarks.setAttribute('aria-label', t('hall.note021'));
    const finales = save.epilogue.finales;
    finaleLine.hidden = finales.length === 0;
    finaleLine.textContent = finales.length
      ? t('hall.finale', { finales: finales.map((f) => t(`n4.finale.${f}` as TextKey)).join(t('hall.finale.join')) })
      : '';
  }

  let confirmReset = false;
  let resetTimer = 0;
  function paintReset(): void {
    reset.textContent = t(confirmReset ? 'hall.reset.confirm' : 'hall.reset');
    reset.dataset.confirm = String(confirmReset);
  }

  // ── 交互 ──
  let going = false;
  let bumpTimer = 0;
  buttons.forEach((btn, i) => {
    const night = NIGHTS[i]!;
    btn.addEventListener('click', () => {
      if (going) return;
      const status = floorStatus(save, night.id);
      if (!canEnter(save, night.id)) {
        liftStatus.textContent = t(status === 'locked' ? 'hall.why.locked' : 'hall.why.building', {
          floor: floorBadge(night.id),
        });
        liftStatus.dataset.tone = 'refused';
        btn.classList.remove('bump');
        void btn.offsetWidth; // 重新触发回弹
        btn.classList.add('bump');
        window.clearTimeout(bumpTimer);
        bumpTimer = window.setTimeout(() => btn.classList.remove('bump'), 320);
        return;
      }
      going = true;
      paintTools();
      liftStatus.textContent = t('hall.going');
      liftStatus.dataset.tone = 'going';
      btn.dataset.pressed = 'true';
      root.dataset.going = night.id;
      window.setTimeout(() => opts.onEnter(night.id), reducedMotion() ? 0 : DOORS_MS);
    });
  });

  reset.addEventListener('click', () => {
    if (going) return;
    if (!confirmReset) {
      confirmReset = true;
      paintReset();
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        confirmReset = false;
        paintReset();
      }, CONFIRM_MS);
      return;
    }
    window.clearTimeout(resetTimer);
    confirmReset = false;
    save = opts.onReset();
    liftStatus.textContent = t('hall.reset.done');
    liftStatus.dataset.tone = 'reset';
    paint();
  });

  bgm?.setSkin(opts.skin);
  bgm?.setMood('hall');
  // 浏览器只允许在手势之后出声：第一次点击 / 按键时打开收音机。大厅被重画后旧监听自己摘掉。
  const unlock = (): void => {
    if (!root.isConnected) {
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
      return;
    }
    if (!bgm) return;
    const before = bgm.status;
    bgm.unlock();
    if (bgm.status !== before) paintTools();
  };
  document.addEventListener('pointerdown', unlock, true);
  document.addEventListener('keydown', unlock, true);
  paint();
  return { root };
}
