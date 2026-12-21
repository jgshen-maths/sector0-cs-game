/**
 * 第二夜反馈层（WO-12，纯逻辑，不触碰 DOM、不触碰 Web Audio）：
 *
 * - 声音：比较 `Night2State` 的前后两帧推出该响的声音。**只看读数的「偏热 / 正常」**，
 *   串线回声说的也是偏热，所以回声与真偏热听起来完全一样（本文件不判断回声真假）。
 * - 风扇声床：冷却余量越少风扇越急；盖章那 3 秒掐断；交班后停转。
 * - 敲柜门：开始敲的那一刻敲一轮，之后冷却每走 20 秒再敲一轮，直到该夜结束。
 * - 档案柜 · B3：6 格，没收过的只露编号。
 * - 《异常复盘档案 #02》：用本局真实数据（每封一段后还亮着的台数、夹偏了几钳、驳回过几条回声）拼出档案。
 *   只有 `debrief.` 开头的文本键允许出现计算机术语。
 */
import type { CueId, DebriefDoc, DebriefSection, DebriefSectionId } from './feedback';
import { formatClock, resolveText, type Locale, type Skin, type TextKey } from './gameState';
import {
  NIGHT2_CABINETS,
  NIGHT2_ENDING_IDS,
  isPerfectShift,
  night2Ending,
  type Night2EndingId,
  type Night2State,
  type SealEntry,
} from './night2';

/** 冷却余量低于这个比例时告急（与控制台冷却表转红同一条线）。 */
export const N2_LOW_COOLING_RATIO = 0.2;
/** 告急期间每隔这么久再响一次警报。 */
export const N2_ALARM_EVERY_MS = 30_000;
/** 敲门开始后，冷却每走这么久再敲一轮。 */
export const N2_KNOCK_EVERY_MS = 20_000;

type Frame = Pick<
  Night2State,
  'status' | 'fault' | 'probes' | 'pending' | 'sealedLog' | 'struck' | 'knocked' | 'coolingMs' | 'coolingTotalMs'
>;

function ratio(s: Pick<Night2State, 'coolingMs' | 'coolingTotalMs'>): number {
  return s.coolingTotalMs > 0 ? s.coolingMs / s.coolingTotalMs : 0;
}

export function night2EndingCue(id: Night2EndingId): CueId {
  return `ending.${id}` as CueId;
}

/** 敲门用哪一种声音：深夜值班敲铁皮柜门，科技馆敲木头展柜。 */
export function knockCue(skin: Skin): CueId {
  return skin === 'museum' ? 'n2.tap' : 'n2.knock';
}

/**
 * 前后两帧之间真正发生的事 → 该响的声音（按播放先后）。
 * 只看状态，不看按钮：引擎没接受的操作（只给提示的拒绝）不会响。
 * 敲门声按皮肤取 `knockCue(skin)`。
 */
export function deriveNight2Cues(prev: Frame, next: Frame, skin: Skin = 'night-shift'): CueId[] {
  if (prev === next) return [];
  if (next.status === 'fault' && prev.status !== 'fault') {
    const id = night2Ending(next);
    return id ? ['stamp', night2EndingCue(id)] : ['stamp'];
  }
  if (prev.status === 'fault' && next.status !== 'fault') return ['rewind'];
  if (next.status === 'fault') return [];

  const out: CueId[] = [];
  const probed = next.probes > prev.probes;
  const sealed = next.sealedLog.length > prev.sealedLog.length;
  if (probed && sealed) {
    out.push('n2.cart'); // 巡检车一步：摸一台、封一段
  } else {
    if (probed && next.pending && next.pending !== prev.pending) {
      out.push('n2.clamp', next.pending.verdict === 'hot' ? 'n2.hot' : 'n2.normal');
    }
    if (sealed) out.push('n2.seal');
  }
  if (next.struck.length > prev.struck.length) out.push('objection', 'n2.strike');
  if (next.status === 'cleared' && prev.status !== 'cleared') out.push('n2.unplug', 'clear');
  if (next.status !== 'searching') return out;

  const sameTank = prev.coolingTotalMs === next.coolingTotalMs;
  if (next.knocked && (!prev.knocked || (sameTank && knockRound(next) < knockRound(prev)))) out.push(knockCue(skin));
  if (sameTank && ratio(next) < N2_LOW_COOLING_RATIO) {
    if (ratio(prev) >= N2_LOW_COOLING_RATIO || alarmRound(next) < alarmRound(prev)) out.push('alarm');
  }
  return out;
}

function knockRound(s: Pick<Night2State, 'coolingMs'>): number {
  return Math.ceil(s.coolingMs / N2_KNOCK_EVERY_MS);
}

function alarmRound(s: Pick<Night2State, 'coolingMs'>): number {
  return Math.ceil(s.coolingMs / N2_ALARM_EVERY_MS);
}

/**
 * 机柜风扇声床强弱（0 为停转，1 左右为正常）：开机前没有；
 * 盖章那 3 秒掐断（突然的安静）；交班后停转；冷却余量越少转得越急。
 */
export function fanLevel(s: Pick<Night2State, 'status' | 'coolingMs' | 'coolingTotalMs'>, booted: boolean, stamping: boolean): number {
  if (!booted || stamping || s.status !== 'searching') return 0;
  const r = ratio(s);
  if (r < N2_LOW_COOLING_RATIO) return 1.35;
  return Math.round((0.6 + 0.65 * (1 - r)) * 1000) / 1000;
}

// ─────────────────────────── 档案柜 · B3 ───────────────────────────

export interface Night2WallSlot {
  readonly id: Night2EndingId;
  readonly filed: boolean;
  readonly title: TextKey;
  readonly caption: TextKey;
}

/** 6 格，按编号排；没收过的格子只露编号，不剧透死法。 */
export function night2Wall(collected: readonly Night2EndingId[]): Night2WallSlot[] {
  return NIGHT2_ENDING_IDS.map((id) => ({
    id,
    filed: collected.includes(id),
    title: `ending.${id}` as TextKey,
    caption: `ending.${id}.caption` as TextKey,
  }));
}

// ─────────────────────────── 《异常复盘档案 #02》 ───────────────────────────

/** 每封存一段之后还亮着的台数：从开局的台数起，到最后一台止。 */
export function litTrail(sealedLog: readonly SealEntry[], size: number = NIGHT2_CABINETS): number[] {
  const out = [size];
  let left = size;
  for (const e of sealedLog) {
    left -= e.to - e.from + 1;
    out.push(left);
  }
  return out;
}

/**
 * 夹偏了几钳：读数总指向台数多的一边，所以封掉的总是小的那一边；
 * 封掉的比剩下的一半还少，就是那一钳没夹在正中。只用封存记录推，不读引擎内部。
 */
export function dodges(sealedLog: readonly SealEntry[], size: number = NIGHT2_CABINETS): number {
  let left = size;
  let n = 0;
  for (const e of sealedLog) {
    const cut = e.to - e.from + 1;
    if (cut < Math.floor(left / 2)) n++;
    left -= cut;
  }
  return n;
}

export const DEBRIEF02_SECTIONS = ['search', 'dodge', 'invariant', 'echo', 'edge'] as const satisfies readonly DebriefSectionId[];

const NOTES: Readonly<Record<(typeof DEBRIEF02_SECTIONS)[number], readonly TextKey[]>> = {
  search: ['debrief.02.search.note.1'],
  dodge: ['debrief.02.dodge.note.1'],
  invariant: ['debrief.02.invariant.note.1'],
  echo: ['debrief.02.echo.note.1'],
  edge: ['debrief.02.edge.note.1', 'debrief.02.edge.note.2'],
};

/** 档案用到的全部文本键（供单测检查四种语境都能完整渲染）。 */
export const DEBRIEF02_KEYS: readonly TextKey[] = [
  'debrief.02.title',
  'debrief.02.sub',
  'debrief.02.stats',
  'debrief.02.perfect',
  'debrief.01.scene',
  'debrief.01.note',
  'debrief.02.search.h',
  'debrief.02.search.scene',
  'debrief.02.search.note.1',
  'debrief.02.dodge.h',
  'debrief.02.dodge.scene.none',
  'debrief.02.dodge.scene.some',
  'debrief.02.dodge.note.1',
  'debrief.02.invariant.h',
  'debrief.02.invariant.scene',
  'debrief.02.invariant.note.1',
  'debrief.02.echo.h',
  'debrief.02.echo.scene.none',
  'debrief.02.echo.scene.some',
  'debrief.02.echo.note.1',
  'debrief.02.edge.h',
  'debrief.02.edge.scene',
  'debrief.02.edge.note.1',
  'debrief.02.edge.note.2',
  'debrief.02.lessons.h',
  'debrief.02.lessons.none',
  ...NIGHT2_ENDING_IDS.map((id) => `debrief.02.lesson.${id}` as TextKey),
  'debrief.02.tail.h',
  'debrief.02.tail.1',
  'debrief.02.tail.2',
  'debrief.02.tail.3',
  'debrief.02.next',
  'debrief.01.close',
];

export interface Debrief02Context {
  readonly locale: Locale;
  readonly skin: Skin;
  /** 本局出事次数。 */
  readonly deaths: number;
  /** 档案柜 · B3 在册的结局（存档 + 本局）。 */
  readonly collected: readonly Night2EndingId[];
}

/** 用本局真实数据拼出《异常复盘档案 #02》（交班后调用）。 */
export function renderDebrief02(s: Night2State, ctx: Debrief02Context): DebriefDoc {
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, ctx, params);
  const trail = litTrail(s.sealedLog, s.size);
  const dodged = dodges(s.sealedLog, s.size);
  const firstEcho = s.struck[0]?.reading ?? null;

  const scene: Record<(typeof DEBRIEF02_SECTIONS)[number], string> = {
    search: t('debrief.02.search.scene', { probes: s.probes, size: s.size }),
    dodge: dodged === 0 ? t('debrief.02.dodge.scene.none') : t('debrief.02.dodge.scene.some', { n: dodged }),
    invariant: t('debrief.02.invariant.scene', { seals: s.sealedLog.length, ghost: s.lo }),
    echo: firstEcho
      ? t('debrief.02.echo.scene.some', { n: s.struck.length, from: firstEcho.from, to: firstEcho.to })
      : t('debrief.02.echo.scene.none'),
    edge: t('debrief.02.edge.scene'),
  };

  const sections: DebriefSection[] = DEBRIEF02_SECTIONS.map((id) => ({
    id,
    heading: t(`debrief.02.${id}.h` as TextKey),
    scene: scene[id],
    notes: NOTES[id].map((k) => t(k)),
    ...(id === 'search' ? { trail } : {}),
  }));

  const filed = NIGHT2_ENDING_IDS.filter((id) => ctx.collected.includes(id));
  return {
    title: t('debrief.02.title'),
    sub: t('debrief.02.sub'),
    // WO-14：满分交班（10 钳零失误）在统计行盖一枚印章
    stats:
      t('debrief.02.stats', {
        clock: formatClock(s.coolingTotalMs - s.coolingMs),
        probes: s.probes,
        deaths: ctx.deaths,
        count: filed.length,
        total: NIGHT2_ENDING_IDS.length,
      }) + (isPerfectShift(s) ? ` · ${t('debrief.02.perfect')}` : ''),
    sceneLabel: t('debrief.01.scene'),
    noteLabel: t('debrief.01.note'),
    sections,
    lessonsHeading: t('debrief.02.lessons.h'),
    lessons: filed.map((id) => ({ id, title: t(`ending.${id}` as TextKey), text: t(`debrief.02.lesson.${id}` as TextKey) })),
    noLessons: t('debrief.02.lessons.none'),
    tailHeading: t('debrief.02.tail.h'),
    tail: [t('debrief.02.tail.1'), t('debrief.02.tail.2'), t('debrief.02.tail.3')],
    next: t('debrief.02.next'),
    close: t('debrief.01.close'),
  };
}
