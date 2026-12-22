/**
 * 第三夜反馈层（WO-19，纯逻辑，不触碰 DOM、不触碰 Web Audio）：
 *
 * - 声音：比较 `Night3State` 的前后两帧推出机器与纸带该响的声音（墙上面板的闸刀 / 满格 / 预警滴答仍是
 *   `ui/night3.ts` 的 `night3PanelCues`）。**只看张数、槽位、补发次数、修孔与份数，从不看纸带本身**：
 *   真段、假段、重复、附言掉进托盘一模一样，补发来的真假两张也一模一样（声音不泄题）。B4 没有声床。
 * - 档案柜 · B4：6 格，没收过的只露编号。
 * - 交班四拍的时刻（规格 §7）：最后一组停住 → 最后一张附言 → 对讲机绿灯 → 打印机吐纸。
 * - 《异常复盘档案 #03》：用本局真实数据（三份译文、撕没撕重复、补的是哪一段、假段的账、修过的那一段孔格、
 *   跳闸与互等次数、照没照附言做）拼出档案。只有 `debrief.` 开头的文本键允许出现计算机术语。
 *   复盘只在交班之后打开，这里可以读纸带的来历与原孔格；界面 `ui/night3.ts` 仍不得读（源码纪律测试守着）。
 */
import type { CueId, DebriefDoc, DebriefGrid, DebriefSection, DebriefSectionId } from './feedback';
import { resolveText, type Locale, type Skin, type TextKey } from './gameState';
import { GRIDLOCK_MS, NIGHT3_ENDING_IDS, night3Ending, type Night3EndingId, type Night3State } from './night3';
import {
  TELEGRAM_COUNT,
  TELEGRAM_PLAN,
  forgedReveal,
  pollutedCell,
  sameHoles,
  type ForgedReveal,
  type Holes,
  type TelegraphState,
  type WordId,
} from './telegraph';

// ─────────────────────────── 声音 ───────────────────────────

export function night3EndingCue(id: Night3EndingId): CueId {
  return `ending.${id}` as CueId;
}

function filledSlots(t: TelegraphState): number {
  return t.board.reduce((n, id) => (id ? n + 1 : n), 0);
}

/** 修过的孔一览（只看「修了哪一张的哪一个孔」，不看它修得对不对）。 */
function patchSig(t: TelegraphState): string {
  const out: string[] = [];
  for (const id of Object.keys(t.strips).sort()) {
    const p = t.strips[id]!.patch;
    if (p) out.push(`${id}:${p[0]},${p[1]}`);
  }
  return out.join('|');
}

/**
 * 前后两帧之间机器与纸带真正发生的事 → 该响的声音（按播放先后）。
 * 引擎没接受的操作（只给提示的拒绝）不会响。
 */
export function deriveNight3Cues(prev: Night3State, next: Night3State): CueId[] {
  if (prev === next) return [];
  if (next.status === 'fault' && prev.status !== 'fault') {
    const id = night3Ending(next);
    return id ? ['stamp', night3EndingCue(id)] : ['stamp'];
  }
  if (prev.status === 'fault' && next.status !== 'fault') return ['rewind'];
  if (next.status === 'fault') return [];

  const a = prev.tape;
  const b = next.tape;
  if (a === b) return [];
  const out: CueId[] = [];
  if (b.printouts.length > a.printouts.length) {
    out.push('n3.decode');
    if (next.status === 'cleared' && prev.status !== 'cleared') out.push('clear');
    return out;
  }
  if (b.stage !== a.stage) return out;
  if (b.incoming.length < a.incoming.length && b.tray.length > a.tray.length) out.push('n3.strip');
  if (b.resends > a.resends) out.push('n3.bell');
  if (b.discarded.length > a.discarded.length) out.push('n3.tear');
  if (patchSig(b) !== patchSig(a)) out.push('n3.punch');
  if (b.board !== a.board) {
    const before = filledSlots(a);
    const after = filledSlots(b);
    out.push(after < before ? 'n3.lift' : 'n3.clip');
  }
  return out;
}

// ─────────────────────────── 交班四拍（规格 §7） ───────────────────────────

/** 交班之后各拍的时刻（毫秒，从第三份译出那一刻算）。 */
export const N3_SHOW = {
  /** 托盘里掉下最后一张附言。 */
  lastNote: 1000,
  /** 墙角那台对讲机亮一下绿灯、「沙——」。 */
  radio: 2400,
  /** 绿灯灭。 */
  radioOff: 3300,
  /** 交接班打印机吐纸。 */
  printer: 3600,
} as const;

/** 交班之后到了哪一拍（0 还没交班 / 刚交班，1 附言落下，2 对讲机亮，3 对讲机灭，4 打印机吐纸）。 */
export function showBeat(msSinceClear: number): 0 | 1 | 2 | 3 | 4 {
  if (msSinceClear >= N3_SHOW.printer) return 4;
  if (msSinceClear >= N3_SHOW.radioOff) return 3;
  if (msSinceClear >= N3_SHOW.radio) return 2;
  if (msSinceClear >= N3_SHOW.lastNote) return 1;
  return 0;
}

// ─────────────────────────── 档案柜 · B4 ───────────────────────────

export interface Night3WallSlot {
  readonly id: Night3EndingId;
  readonly filed: boolean;
  readonly title: TextKey;
  readonly caption: TextKey;
}

/** 6 格，按编号排；没收过的格子只露编号，不剧透死法。 */
export function night3Wall(collected: readonly Night3EndingId[]): Night3WallSlot[] {
  return NIGHT3_ENDING_IDS.map((id) => ({
    id,
    filed: collected.includes(id),
    title: `ending.${id}` as TextKey,
    caption: `ending.${id}.caption` as TextKey,
  }));
}

/** 墙上预警条走了百分之几（档案柜层头上复述那根条，不说谁在等谁）。 */
export function gridlockPercent(ms: number): number {
  return Math.round(Math.max(0, Math.min(1, ms / GRIDLOCK_MS)) * 100);
}

// ─────────────────────────── 《异常复盘档案 #03》 ───────────────────────────

/** 你亲手修过的那一段（修之前的孔格）。 */
export interface PatchedStrip {
  readonly telegram: number;
  readonly seq: number;
  /** 送来时（修之前）的孔格。 */
  readonly before: Holes;
  readonly row: number;
  readonly col: number;
}

/** 本局真实数据：复盘档案逐节取用。 */
export interface Debrief03Facts {
  readonly printouts: readonly (readonly WordId[])[];
  readonly segments: readonly number[];
  /** 有重复的那一份（从 1 起），没有则为 0。 */
  readonly dupTelegram: number;
  /** 那一份里你撕掉了几张段纸带（重复的那一张或它的孪生）。 */
  readonly dupTorn: number;
  /** 第三份缺的是第几段（补发来的那一段）；没补发过为 0。 */
  readonly resentSeq: number;
  readonly resends: number;
  readonly reveal: ForgedReveal | null;
  readonly patched: PatchedStrip | null;
  readonly patches: number;
  readonly trips: number;
  readonly gridlocks: number;
}

function flipped(holes: Holes, r: number, c: number): Holes {
  return holes.map((row, ri) => (ri === r ? row.map((h, ci) => (ci === c ? !h : h)) : row));
}

export function debrief03Facts(s: Night3State): Debrief03Facts {
  const t = s.tape;
  const strips = Object.values(t.strips);
  const dupIndex = TELEGRAM_PLAN.findIndex((p) => p.duplicate);
  const dupTelegram = dupIndex >= 0 ? dupIndex + 1 : 0;
  const dupTorn = strips.filter(
    (x) => x.telegram === dupTelegram && (x.origin === 'line' || x.origin === 'duplicate') && t.discarded.includes(x.id),
  ).length;
  const resent = strips
    .filter((x) => x.origin === 'resent')
    .sort((x, y) => y.telegram - x.telegram || x.seq - y.seq)[0];
  // 修过、而且修对了的段（孔格回到发报人打下的样子）；第二份优先，因为它是第一次碰上污染
  const patched = strips
    .filter((x) => x.patch && x.origin !== 'note' && x.telegram <= t.printouts.length && sameHoles(x.holes, x.sent))
    .sort((x, y) => x.telegram - y.telegram || x.seq - y.seq)[0];
  let grid: PatchedStrip | null = null;
  if (patched?.patch) {
    const [r, c] = patched.patch;
    grid = { telegram: patched.telegram, seq: patched.seq, before: flipped(patched.holes, r, c), row: r, col: c };
  }
  return {
    printouts: t.printouts,
    segments: TELEGRAM_PLAN.map((p) => p.segments),
    dupTelegram,
    dupTorn,
    resentSeq: resent?.seq ?? 0,
    resends: t.resends,
    reveal: forgedReveal(t),
    patched: grid,
    patches: t.patchCount,
    trips: s.trips,
    gridlocks: s.gridlocks,
  };
}

/** 照着附言做而出的事（电键回电、把附言或假段拼进去送译）。 */
export const NOTE_ENDINGS: readonly Night3EndingId[] = ['BE-18', 'BE-15'];

export const DEBRIEF03_SECTIONS = ['packets', 'order', 'resend', 'checksum', 'parity', 'lanes', 'notes'] as const satisfies readonly DebriefSectionId[];

type Debrief03Section = (typeof DEBRIEF03_SECTIONS)[number];

const NOTES: Readonly<Record<Debrief03Section, readonly TextKey[]>> = {
  packets: ['debrief.03.packets.note.1'],
  order: ['debrief.03.order.note.1'],
  resend: ['debrief.03.resend.note.1'],
  checksum: ['debrief.03.checksum.note.1', 'debrief.03.checksum.note.2'],
  parity: ['debrief.03.parity.note.1'],
  lanes: ['debrief.03.lanes.note.1', 'debrief.03.lanes.note.2'],
  notes: ['debrief.03.notes.note.1', 'debrief.03.notes.note.2'],
};

/** 档案用到的全部文本键（供单测检查四种语境都能完整渲染）。 */
export const DEBRIEF03_KEYS: readonly TextKey[] = [
  'debrief.03.title',
  'debrief.03.sub',
  'debrief.03.stats',
  'debrief.03.line',
  'debrief.01.scene',
  'debrief.01.note',
  'debrief.03.packets.h',
  'debrief.03.packets.scene',
  'debrief.03.order.h',
  'debrief.03.order.scene.torn',
  'debrief.03.order.scene.kept',
  'debrief.03.resend.h',
  'debrief.03.resend.scene',
  'debrief.03.checksum.h',
  'debrief.03.checksum.scene',
  'debrief.03.checksum.scene.none',
  'debrief.03.parity.h',
  'debrief.03.parity.scene',
  'debrief.03.parity.scene.none',
  'debrief.03.parity.grid',
  'debrief.03.lanes.h',
  'debrief.03.lanes.scene.clean',
  'debrief.03.lanes.scene.some',
  'debrief.03.notes.h',
  'debrief.03.notes.scene.none',
  'debrief.03.notes.scene.some',
  ...Object.values(NOTES).flat(),
  'debrief.03.lessons.h',
  'debrief.03.lessons.none',
  ...NIGHT3_ENDING_IDS.map((id) => `debrief.03.lesson.${id}` as TextKey),
  'debrief.03.tail.h',
  'debrief.03.tail.1',
  'debrief.03.tail.2',
  'debrief.03.tail.3',
  'debrief.03.next',
  'debrief.01.close',
];

export interface Debrief03Context {
  readonly locale: Locale;
  readonly skin: Skin;
  /** 本局出过的事（按先后，可重复）。 */
  readonly fell: readonly Night3EndingId[];
  /** 档案柜 · B4 在册的结局（存档 + 本局）。 */
  readonly collected: readonly Night3EndingId[];
}

/** 用本局真实数据拼出《异常复盘档案 #03》（交班后调用）。 */
export function renderDebrief03(s: Night3State, ctx: Debrief03Context): DebriefDoc {
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, ctx, params);
  const f = debrief03Facts(s);
  const sep = ' / ';
  const lines = f.printouts.map((words, i) =>
    t('debrief.03.line', {
      n: i + 1,
      segments: f.segments[i] ?? words.length,
      words: words.map((w) => t(`n3.word.${w}` as TextKey)).join(sep),
    }),
  );
  const followed = ctx.fell.filter((id) => NOTE_ENDINGS.includes(id)).length;
  const [a = 0, b = 0, c = 0] = f.segments;
  const r = f.reveal;
  const p = f.patched;

  const scene: Record<Debrief03Section, string> = {
    packets: t('debrief.03.packets.scene', { a, b, c }),
    order: t(f.dupTorn > 0 ? 'debrief.03.order.scene.torn' : 'debrief.03.order.scene.kept'),
    resend: t('debrief.03.resend.scene', { seq: f.resentSeq, n: f.resends }),
    checksum: r
      ? t('debrief.03.checksum.scene', { seq: r.seq, trueTail: r.trueTail, forgedTail: r.forgedTail, sum: r.withForged, full: r.fullCount })
      : t('debrief.03.checksum.scene.none'),
    parity: p
      ? t('debrief.03.parity.scene', { t: p.telegram, seq: p.seq, row: p.row + 1, col: p.col + 1 })
      : t('debrief.03.parity.scene.none'),
    lanes:
      f.trips === 0 && f.gridlocks === 0
        ? t('debrief.03.lanes.scene.clean')
        : t('debrief.03.lanes.scene.some', { trips: f.trips, gridlocks: f.gridlocks }),
    notes: followed === 0 ? t('debrief.03.notes.scene.none') : t('debrief.03.notes.scene.some', { n: followed }),
  };

  const grid: DebriefGrid | undefined = p
    ? { holes: p.before, row: p.row, col: p.col, label: t('debrief.03.parity.grid', { row: p.row + 1, col: p.col + 1 }) }
    : undefined;

  const sections: DebriefSection[] = DEBRIEF03_SECTIONS.map((id) => ({
    id,
    heading: t(`debrief.03.${id}.h` as TextKey),
    scene: scene[id],
    notes: NOTES[id].map((k) => t(k)),
    ...(id === 'packets' ? { lines } : {}),
    ...(id === 'parity' && grid ? { grid } : {}),
  }));

  const filed = NIGHT3_ENDING_IDS.filter((id) => ctx.collected.includes(id));
  return {
    title: t('debrief.03.title'),
    sub: t('debrief.03.sub'),
    stats: t('debrief.03.stats', {
      received: Math.min(f.printouts.length, TELEGRAM_COUNT),
      resends: f.resends,
      patches: f.patches,
      deaths: ctx.fell.length,
      count: filed.length,
      total: NIGHT3_ENDING_IDS.length,
    }),
    sceneLabel: t('debrief.01.scene'),
    noteLabel: t('debrief.01.note'),
    sections,
    lessonsHeading: t('debrief.03.lessons.h'),
    lessons: filed.map((id) => ({ id, title: t(`ending.${id}` as TextKey), text: t(`debrief.03.lesson.${id}` as TextKey) })),
    noLessons: t('debrief.03.lessons.none'),
    tailHeading: t('debrief.03.tail.h'),
    tail: [t('debrief.03.tail.1'), t('debrief.03.tail.2'), t('debrief.03.tail.3')],
    next: t('debrief.03.next'),
    close: t('debrief.01.close'),
  };
}

/** 孔格小图验算：修之前的孔格恰好一单数行一单数列，交叉点就是修过的那个孔（单测用）。 */
export function patchedCellMatches(p: PatchedStrip): boolean {
  const cell = pollutedCell(p.before);
  return !!cell && cell[0] === p.row && cell[1] === p.col;
}
