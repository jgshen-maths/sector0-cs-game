/**
 * 第四夜反馈层（WO-25，纯逻辑，不触碰 DOM、不触碰 Web Audio）：
 *
 * - 声音：比较 `Night4State` 的前后两帧推出该响的声音。**只看玩家看得见的变化**：内圈拨了几格、问过几轮、
 *   哪一路只剩沙沙声、接通没有、听到第几句、把手位置、红笔划了哪几行。拨到哪一格都是同一个棘轮声，
 *   划哪一行都是同一个笔声，扳哪只把手、往哪头扳都是同一个把手声（声音不泄题，规格 §1.8 末条）。
 * - 盖章层的小场景：`#BE-22` 按 `wrap.detail` 分「都拉」/「都不拉」两种演出（盖章短句不改，规格 §4）。
 * - 被拆穿那一路的沙沙声：每隔一阵响一次，每第三阵夹一声很轻的「好」。
 * - 档案柜 · B5：6 格，没收过的只露编号。
 * - 终章（规格 §7）：两种拉法各自的节拍表；「上楼」给 021 的纸条（格数 1～9，0 不算）。
 * - 《异常复盘档案 #04》：用本局真实数据（格数、每一问两路的回答、互认、被改的两行、走的哪一种拉法）拼出档案。
 *   只有 `debrief.` 开头的文本键允许出现计算机术语。复盘只在交班之后打开，这里可以读谁是回声、哪两行被改；
 *   界面 `ui/night4.ts` 仍不得读（源码纪律测试守着）。
 */
import type { CueId, DebriefDoc, DebriefGlyphs, DebriefSection, DebriefSectionId } from './feedback';
import { resolveText, type Locale, type Skin, type TextKey } from './gameState';
import { NIGHT4_ENDING_IDS, night4Ending, type Night4EndingId, type Night4State } from './night4';
import { BOX_PLAIN, DIAL_SIZE, boxGroup, encodeDigit, expectedAnswer, isCopy, type ChannelId } from './radio';
import { HANDLES, forgedLines, type Finale, type Handles, type WrapUpDetail } from './wrapUp';

// ─────────────────────────── 声音 ───────────────────────────

export function night4EndingCue(id: Night4EndingId): CueId {
  return `ending.${id}` as CueId;
}

function sameHandles(a: Handles, b: Handles): boolean {
  return HANDLES.every((h) => a[h] === b[h]);
}

function sameList(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * 前后两帧之间真正发生的事 → 该响的声音（按播放先后）。
 * 引擎没接受的操作（只给提示的拒绝）不会响。
 */
export function deriveNight4Cues(prev: Night4State, next: Night4State): CueId[] {
  if (prev === next) return [];
  if (next.status === 'fault' && prev.status !== 'fault') {
    const id = night4Ending(next);
    if (!id) return ['stamp'];
    const out: CueId[] = ['stamp', night4EndingCue(id)];
    if (id === 'BE-22' && next.wrap.detail === 'neither') out[1] = 'n4.rulesShiver';
    return out;
  }
  if (prev.status === 'fault' && next.status !== 'fault') return ['rewind'];
  if (next.status === 'fault') return [];
  if (next.status === 'cleared' && prev.status !== 'cleared') return ['clear'];

  const out: CueId[] = [];
  const a = prev.radio;
  const b = next.radio;
  if (b.ring !== a.ring) out.push('n4.ratchet');
  if (b.rounds.length > a.rounds.length) out.push('n4.talk');
  if (b.exposed !== null && a.exposed === null) out.push('n4.expose');
  if (b.status === 'linked' && a.status !== 'linked') out.push('n4.link');
  if (next.heard > prev.heard) out.push('n4.listen');
  if (!sameHandles(prev.wrap.handles, next.wrap.handles)) out.push('n4.handle');
  if (!sameList(prev.wrap.struck, next.wrap.struck)) out.push('n4.pen');
  return out;
}

/** 被拆穿那一路：每隔这么久沙沙一阵。 */
export const HISS_EVERY_MS = 6000;

/** 第 n 阵（从 0 起）沙沙声：每第三阵里夹一声很轻的「好」。 */
export function hissCue(n: number): CueId {
  return n % 3 === 2 ? 'n4.whisper' : 'n4.hiss';
}

// ─────────────────────────── 盖章层的小场景 ───────────────────────────

export type SceneVariant = 'both' | 'neither' | null;

export interface EndingScene {
  readonly id: Night4EndingId;
  /** 只有 #BE-22 有两种演出：都拉 / 都不拉。 */
  readonly variant: SceneVariant;
  /** 出事那一刻四只把手的位置（小场景照实画）。 */
  readonly handles: Handles;
}

/** 出事那一刻的小场景（不在出事时为 null）。只读出事的原因细分与把手位置，不读哪两行被改。 */
export function endingScene(s: Night4State): EndingScene | null {
  const id = night4Ending(s);
  if (!id) return null;
  const detail: WrapUpDetail | null = s.wrap.detail;
  const variant: SceneVariant = id === 'BE-22' && (detail === 'both' || detail === 'neither') ? detail : null;
  return { id, variant, handles: s.wrap.handles };
}

// ─────────────────────────── 档案柜 · B5 ───────────────────────────

export interface Night4WallSlot {
  readonly id: Night4EndingId;
  readonly filed: boolean;
  readonly title: TextKey;
  readonly caption: TextKey;
}

/** 6 格，按编号排；没收过的格子只露编号，不剧透死法。 */
export function night4Wall(collected: readonly Night4EndingId[]): Night4WallSlot[] {
  return NIGHT4_ENDING_IDS.map((id) => ({
    id,
    filed: collected.includes(id),
    title: `ending.${id}` as TextKey,
    caption: `ending.${id}.caption` as TextKey,
  }));
}

// ─────────────────────────── 终章（规格 §7） ───────────────────────────

/** 交班之后多久升起终章层（金章先落定）。 */
export const FINALE_OPEN_MS = 1600;

export interface FinaleBeat {
  /** 从交班那一刻算起（毫秒）。 */
  readonly at: number;
  readonly cue: CueId | null;
  readonly caption: TextKey;
}

const BELL: FinaleBeat = { at: FINALE_OPEN_MS, cue: null, caption: 'n4.handoff.line' };
const DOOR: FinaleBeat = { at: 2800, cue: 'n4.door', caption: 'n4.fin.door' };

/**
 * 两种拉法的节拍表（第 i 拍 = 下标 i + 1）。「封线」全部按时走到最后一拍；
 * 「上楼」走到 019 递红笔那一拍停住，等玩家写完给 021 的纸条，才到最后一拍（`FINALE_END`）。
 */
export const FINALE_BEATS: Readonly<Record<Finale, readonly FinaleBeat[]>> = {
  seal: [
    BELL,
    DOOR,
    { at: 4200, cue: 'n4.lineOff', caption: 'n4.fin.seal.dark' },
    { at: 4900, cue: 'n4.lineOff', caption: 'n4.fin.seal.dark' },
    { at: 5600, cue: 'n4.lineOff', caption: 'n4.fin.seal.dark' },
    { at: 6300, cue: 'n4.lineOff', caption: 'n4.fin.seal.dark' },
    { at: 7600, cue: 'n4.whisper', caption: 'n4.fin.seal.last' },
    { at: 9200, cue: null, caption: 'n4.fin.seal.quiet' },
    { at: 10600, cue: 'n4.pips', caption: 'n4.fin.seal.six' },
    { at: 12400, cue: 'printer', caption: 'n4.fin.seal.end' },
  ],
  stairs: [
    BELL,
    DOOR,
    { at: 4200, cue: 'n4.talk', caption: 'n4.fin.stairs.echo' },
    { at: 5400, cue: 'n4.steps', caption: 'n4.fin.stairs.up' },
    { at: 6100, cue: null, caption: 'n4.fin.stairs.up' },
    { at: 6800, cue: 'n4.steps', caption: 'n4.fin.stairs.up' },
    { at: 7500, cue: null, caption: 'n4.fin.stairs.up' },
    { at: 8700, cue: 'n4.paper', caption: 'n4.fin.stairs.note' },
    { at: 10100, cue: null, caption: 'n4.fin.stairs.pen' },
    { at: Number.POSITIVE_INFINITY, cue: 'printer', caption: 'n4.fin.stairs.end' },
  ],
};

/** 两种拉法最后一拍的拍号（两种都是 10）。 */
export const FINALE_END = 10;
/** 「上楼」停下来等纸条的那一拍。 */
export const NOTE_BEAT = 9;

/** 交班后过了 ms 毫秒，按时走到了第几拍（0 = 终章还没升起）。「上楼」最多按时走到 `NOTE_BEAT`。 */
export function finaleBeat(finale: Finale, ms: number): number {
  return FINALE_BEATS[finale].filter((b) => b.at <= ms).length;
}

/** 第 beat 拍的字幕。 */
export function finaleCaption(finale: Finale, beat: number): TextKey {
  const list = FINALE_BEATS[finale];
  return list[Math.max(0, Math.min(list.length, beat) - 1)]!.caption;
}

/** 「封线」四条线一条一条暗下去：第 beat 拍时暗了几条（B2 通风阀 → B3 灯阵 → B4 电报机 → B5 对讲机）。 */
export function linesDark(beat: number): number {
  return Math.max(0, Math.min(4, beat - 2));
}

/** 「上楼」身后楼层灯一层一层灭：第 beat 拍时灭了几层（B5 → B4 → B3 → B2）。 */
export function floorsDark(beat: number): number {
  return Math.max(0, Math.min(4, beat - 3));
}

/** 给 021 的纸条：019 写给 20 号是 0 1 9 2 0，你写给 21 号是 0 2 0 2 1（规格 §7）。 */
export const NOTE_021: readonly number[] = [0, 2, 0, 2, 1];

/** 纸条的格数只在 1～9 之间转（0 不算：格数是 0，写出来的字和数一样）。 */
export function stepCount(count: number, delta: number): number {
  const span = DIAL_SIZE - 1;
  const from = Number.isInteger(count) && count >= 1 && count <= span ? count : 1;
  return ((((from - 1 + delta) % span) + span) % span) + 1;
}

/** 用你的格数把 0 2 0 2 1 写成五个方框字（守则第九条的老办法）。 */
export function noteGlyphs(count: number): number[] {
  return NOTE_021.map((d) => encodeDigit(d, count));
}

// ─────────────────────────── 《异常复盘档案 #04》 ───────────────────────────

/** 一问：你报的数，019 回的，回声回的（听不清为 null）。 */
export interface AskFact {
  readonly n: number;
  readonly real: number | null;
  readonly echo: number | null;
}

/** 本局真实数据：复盘档案逐节取用。 */
export interface Debrief04Facts {
  /** 019 的格数。 */
  readonly count: number;
  readonly glyphs: readonly number[];
  /** 接通那一段对话里的每一问。 */
  readonly asks: readonly AskFact[];
  /** 整晚问过几个数（倒带不清）。 */
  readonly asked: number;
  readonly exposures: number;
  /** 拆穿之后 019 问你的数，与你该回的数。 */
  readonly challenge: number | null;
  readonly countersign: number | null;
  /** 回声第一次复读：第几问（从 1 起）、报的数；没找到为 null。 */
  readonly copy: { readonly round: number; readonly digit: number } | null;
  /** 被改的两行（文本键）与你划掉的是不是正好这两行。 */
  readonly forged: readonly TextKey[];
  readonly struckRight: boolean;
  readonly finale: Finale | null;
}

export function debrief04Facts(s: Night4State): Debrief04Facts {
  const r = s.radio;
  const echo: ChannelId = r.real === 'ch1' ? 'ch2' : 'ch1';
  const asks = r.rounds.map((round) => ({ n: round.n, real: round.answers[r.real].digit, echo: round.answers[echo].digit }));
  let copy: Debrief04Facts['copy'] = null;
  for (const u of r.log) {
    if (u.speaker !== 'echo' || u.kind !== 'answer' || u.round === null || u.digit === null) continue;
    if (isCopy(r, u.id)) {
      copy = { round: u.round + 1, digit: u.digit };
      break;
    }
  }
  const forgedIdx = forgedLines(s.wrap);
  const forged = forgedIdx.map((i) => `n4.rule.${s.wrap.lines[i]}` as TextKey);
  const struckRight = sameList([...s.wrap.struck].sort((x, y) => x - y), [...forgedIdx].sort((x, y) => x - y));
  return {
    count: r.turn,
    glyphs: boxGroup(r.turn),
    asks,
    asked: r.stats.asks,
    exposures: r.stats.exposures,
    challenge: r.challenge,
    countersign: r.challenge === null ? null : expectedAnswer(r.challenge, r.turn),
    copy,
    forged,
    struckRight,
    finale: s.status === 'cleared' ? s.wrap.finale : null,
  };
}

export const DEBRIEF04_SECTIONS = [
  'voice',
  'oldway',
  'countersign',
  'fresh',
  'recording',
  'mutual',
  'paper',
  'forged',
  'ways',
] as const satisfies readonly DebriefSectionId[];

type Debrief04Section = (typeof DEBRIEF04_SECTIONS)[number];

const NOTES: Readonly<Record<Debrief04Section, readonly TextKey[]>> = {
  voice: ['debrief.04.voice.note.1'],
  oldway: ['debrief.04.oldway.note.1', 'debrief.04.oldway.note.2'],
  countersign: ['debrief.04.countersign.note.1'],
  fresh: ['debrief.04.fresh.note.1'],
  recording: ['debrief.04.recording.note.1'],
  mutual: ['debrief.04.mutual.note.1'],
  paper: ['debrief.04.paper.note.1'],
  forged: ['debrief.04.forged.note.1'],
  ways: ['debrief.04.ways.note.1', 'debrief.04.ways.note.2'],
};

/** 档案用到的全部文本键（供单测检查四种语境都能完整渲染）。 */
export const DEBRIEF04_KEYS: readonly TextKey[] = [
  'debrief.04.title',
  'debrief.04.sub',
  'debrief.04.stats',
  'debrief.01.scene',
  'debrief.01.note',
  'debrief.04.voice.h',
  'debrief.04.voice.scene',
  'debrief.04.oldway.h',
  'debrief.04.oldway.scene',
  'debrief.04.oldway.marks',
  'debrief.04.countersign.h',
  'debrief.04.countersign.scene',
  'debrief.04.countersign.line',
  'debrief.04.countersign.static',
  'debrief.04.fresh.h',
  'debrief.04.fresh.scene.clean',
  'debrief.04.fresh.scene.twice',
  'debrief.04.recording.h',
  'debrief.04.recording.scene',
  'debrief.04.recording.scene.none',
  'debrief.04.mutual.h',
  'debrief.04.mutual.scene',
  'debrief.04.paper.h',
  'debrief.04.paper.scene',
  'debrief.04.forged.h',
  'debrief.04.forged.scene.right',
  'debrief.04.forged.scene.other',
  'debrief.04.ways.h',
  'debrief.04.ways.scene',
  ...Object.values(NOTES).flat(),
  'debrief.04.lessons.h',
  'debrief.04.lessons.none',
  ...NIGHT4_ENDING_IDS.map((id) => `debrief.04.lesson.${id}` as TextKey),
  'debrief.04.tail.h',
  'debrief.04.tail.seal.1',
  'debrief.04.tail.seal.2',
  'debrief.04.tail.stairs.1',
  'debrief.04.tail.stairs.2',
  'debrief.04.next.seal',
  'debrief.04.next.stairs',
  'n4.finale.seal',
  'n4.finale.stairs',
  'debrief.01.close',
];

export interface Debrief04Context {
  readonly locale: Locale;
  readonly skin: Skin;
  /** 本局出过的事（按先后，可重复）。 */
  readonly fell: readonly Night4EndingId[];
  /** 档案柜 · B5 在册的结局（存档 + 本局）。 */
  readonly collected: readonly Night4EndingId[];
  /** 「上楼」时你写给 021 的纸条的格数（没写为 null）。 */
  readonly noteCount?: number | null;
}

/** 用本局真实数据拼出《异常复盘档案 #04》（交班后调用）。 */
export function renderDebrief04(s: Night4State, ctx: Debrief04Context): DebriefDoc {
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, ctx, params);
  const f = debrief04Facts(s);
  const finale: Finale = f.finale ?? 'seal';
  const ending = t(`n4.finale.${finale}` as TextKey);
  const twice = ctx.fell.includes('BE-20');

  const lines = f.asks.map((a, i) =>
    t('debrief.04.countersign.line', {
      n: i + 1,
      ask: a.n,
      real: a.real === null ? t('debrief.04.countersign.static') : a.real,
      echo: a.echo === null ? t('debrief.04.countersign.static') : a.echo,
    }),
  );
  const forgedLinesText = f.forged.map((k) => t(k));
  const glyphs: DebriefGlyphs = {
    glyphs: f.glyphs,
    digits: BOX_PLAIN,
    label: t('debrief.04.oldway.marks', { count: f.count, digits: BOX_PLAIN.join(' ') }),
  };

  const scene: Record<Debrief04Section, string> = {
    voice: t('debrief.04.voice.scene'),
    oldway: t('debrief.04.oldway.scene', { count: f.count }),
    countersign: t('debrief.04.countersign.scene', { n: f.asks.length }),
    fresh: t(twice ? 'debrief.04.fresh.scene.twice' : 'debrief.04.fresh.scene.clean', {
      asked: f.asks.map((a) => a.n).join(t('debrief.04.join')),
    }),
    recording: f.copy
      ? t('debrief.04.recording.scene', { n: f.copy.round, digit: f.copy.digit })
      : t('debrief.04.recording.scene.none'),
    mutual: t('debrief.04.mutual.scene', { m: f.challenge ?? '—', answer: f.countersign ?? '—' }),
    paper: t('debrief.04.paper.scene', { count: f.count }),
    forged: t(f.struckRight ? 'debrief.04.forged.scene.right' : 'debrief.04.forged.scene.other'),
    ways: t('debrief.04.ways.scene', { seal: t('n4.finale.seal'), stairs: t('n4.finale.stairs'), ending }),
  };

  const sections: DebriefSection[] = DEBRIEF04_SECTIONS.map((id) => ({
    id,
    heading: t(`debrief.04.${id}.h` as TextKey),
    scene: scene[id],
    notes: NOTES[id].map((k) => t(k)),
    ...(id === 'oldway' ? { glyphs } : {}),
    ...(id === 'countersign' ? { lines } : {}),
    ...(id === 'forged' ? { lines: forgedLinesText } : {}),
  }));

  const filed = NIGHT4_ENDING_IDS.filter((id) => ctx.collected.includes(id));
  const tail =
    finale === 'seal'
      ? [t('debrief.04.tail.seal.1'), t('debrief.04.tail.seal.2')]
      : [t('debrief.04.tail.stairs.1'), t('debrief.04.tail.stairs.2', { count: ctx.noteCount ?? '—' })];
  return {
    title: t('debrief.04.title'),
    sub: t('debrief.04.sub'),
    stats: t('debrief.04.stats', {
      asks: f.asked,
      exposed: f.exposures,
      rewinds: ctx.fell.length,
      ending,
      count: filed.length,
      total: NIGHT4_ENDING_IDS.length,
    }),
    sceneLabel: t('debrief.01.scene'),
    noteLabel: t('debrief.01.note'),
    sections,
    lessonsHeading: t('debrief.04.lessons.h'),
    lessons: filed.map((id) => ({ id, title: t(`ending.${id}` as TextKey), text: t(`debrief.04.lesson.${id}` as TextKey) })),
    noLessons: t('debrief.04.lessons.none'),
    tailHeading: t('debrief.04.tail.h'),
    tail,
    next: t(finale === 'seal' ? 'debrief.04.next.seal' : 'debrief.04.next.stairs'),
    close: t('debrief.01.close'),
  };
}
