/**
 * 反馈层（纯逻辑，不触碰 DOM、不触碰 Web Audio）：
 *
 * - 声音提示：比较引擎状态的前后两帧，得出「真正发生了什么」该响什么声音；
 *   每个声音是一份可单测的合成配方（几层音 / 噪声 + 滤波 + 包络 + 延迟），UI 只负责翻译成 Web Audio 节点。
 * - 自检扫描的滴答排程、底噪强弱。
 * - 盖章墙：6 格档案柜；一次盖章是否「新档案入柜」。
 * - 《异常复盘档案 #01》：用本局真实数据（档位、举证的那一行、出事次数）拼出通关档案。
 *   只有 `debrief.` 开头的文本键允许出现计算机术语。
 */
import { SWITCH_WEIGHTS, gaugeToBank } from './binaryValve';
import { renderLine } from './contradiction';
import {
  ENDING_IDS,
  endingTitleKey,
  formatClock,
  isNightCleared,
  oxygenRatio,
  resolveText,
  type EndingId,
  type GameState,
  type TextKey,
} from './gameState';
import { circuitFaults, type ShiftState } from './shift';

// ─────────────────────────── 声音配方 ───────────────────────────

export const CUE_IDS = [
  'toggle',
  'valveStage',
  'valveOpen',
  'knock',
  'objection',
  'glitch',
  'clip',
  'unclip',
  'probe',
  'spark',
  'burnout',
  'clear',
  'printer',
  'stamp',
  'ending.BE-01',
  'ending.BE-02',
  'ending.BE-03',
  'ending.BE-04',
  'ending.BE-05',
  'ending.BE-06',
  'rewind',
  'alarm',
  'page',
  'drawer',
  'sweepTick',
  'sweepFail',
  'sweepPass',
] as const;
export type CueId = (typeof CUE_IDS)[number];

export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';
export type FilterKind = 'lowpass' | 'highpass' | 'bandpass';

/** 一层振荡器：频率可从 freq 滑到 toFreq；可选低通让锯齿 / 方波变闷。 */
export interface ToneLayer {
  readonly kind: 'tone';
  readonly wave: Wave;
  readonly freq: number;
  readonly toFreq?: number;
  readonly cutoff?: number;
  /** 相对于触发时刻的延迟（毫秒）。 */
  readonly at: number;
  readonly attack: number;
  /** 从起音到消失的总时长（毫秒）。 */
  readonly dur: number;
  readonly gain: number;
}

/** 一层白噪声：经过滤波器，滤波频率可从 freq 滑到 toFreq。 */
export interface NoiseLayer {
  readonly kind: 'noise';
  readonly filter: FilterKind;
  readonly freq: number;
  readonly toFreq?: number;
  readonly q?: number;
  readonly at: number;
  readonly attack: number;
  readonly dur: number;
  readonly gain: number;
}

export type SoundLayer = ToneLayer | NoiseLayer;

/** 单个声音的最长时长：不超过坏结局 3 秒演出。 */
export const MAX_CUE_MS = 3000;
/** 单层峰值增益上限：课堂大屏与夜里外放都不至于吓人。 */
export const MAX_LAYER_GAIN = 0.6;

const tone = (wave: Wave, freq: number, at: number, dur: number, gain: number, more: Partial<ToneLayer> = {}): ToneLayer => ({
  kind: 'tone',
  wave,
  freq,
  at,
  dur,
  gain,
  attack: 4,
  ...more,
});
const noise = (filter: FilterKind, freq: number, at: number, dur: number, gain: number, more: Partial<NoiseLayer> = {}): NoiseLayer => ({
  kind: 'noise',
  filter,
  freq,
  at,
  dur,
  gain,
  attack: 2,
  ...more,
});

/** 闷响：一下低频「咚」加一点闷住的碰撞噪声。 */
const thump = (at: number, gain = 0.5): SoundLayer[] => [
  tone('sine', 78, at, 200, gain, { toFreq: 42 }),
  noise('lowpass', 320, at, 120, gain * 0.55),
];
const tick = (at: number, gain = 0.3): SoundLayer[] => [
  noise('highpass', 2800, at, 22, gain),
  tone('sine', 1250, at, 26, gain * 0.18),
];
const crackle = (ats: readonly number[], gain = 0.3): SoundLayer[] =>
  ats.map((at, i) => noise('highpass', 1400 + (i % 3) * 700, at, 40 + (i % 2) * 30, gain));

export const CUE_RECIPES: Readonly<Record<CueId, readonly SoundLayer[]>> = {
  toggle: [
    noise('bandpass', 3400, 0, 30, 0.4, { q: 4 }),
    tone('sine', 2100, 0, 16, 0.07),
    tone('sine', 170, 0, 45, 0.14, { toFreq: 120 }),
  ],
  // 三段加压的中间一段到位：继电器一声吸合，五只开关「咔」地弹回 0，管道里短促地进一口气
  valveStage: [
    ...tick(0, 0.35),
    noise('bandpass', 3000, 70, 40, 0.3, { q: 3 }),
    noise('bandpass', 700, 110, 420, 0.12, { toFreq: 420, q: 0.9, attack: 60 }),
  ],
  valveOpen: [
    ...tick(0, 0.35),
    ...tick(90, 0.3),
    noise('bandpass', 900, 120, 1300, 0.13, { toFreq: 380, q: 0.8, attack: 220 }),
  ],
  // 拉阀成功后，隔离门那边传来三下闷响敲门
  knock: [...thump(1400), ...thump(1660), ...thump(1920)],
  objection: [tone('sine', 140, 0, 220, 0.5, { toFreq: 58 }), noise('lowpass', 1500, 0, 90, 0.42)],
  glitch: [620, 310, 930, 155, 620, 1240, 310].map((f, i) => tone('square', f, 160 + i * 70, 55, 0.07)),
  clip: [noise('highpass', 3200, 0, 24, 0.35), tone('square', 1900, 0, 18, 0.05)],
  unclip: [noise('highpass', 2100, 0, 40, 0.25), tone('sine', 620, 0, 70, 0.08, { toFreq: 300 })],
  probe: [noise('highpass', 4200, 0, 20, 0.25), tone('sine', 900, 0, 30, 0.05)],
  spark: crackle([0, 60, 140, 230, 360, 470], 0.32),
  burnout: [
    tone('sine', 82, 0, 620, 0.6, { toFreq: 30 }),
    noise('lowpass', 2200, 0, 900, 0.42, { toFreq: 260 }),
    ...crackle([420, 520, 650, 820, 1010], 0.2),
  ],
  // 交班铃：两只继电器落定，再一声不刺耳的双音铃
  clear: [
    ...tick(0, 0.3),
    ...tick(120, 0.25),
    tone('sine', 523, 320, 1000, 0.12, { attack: 12 }),
    tone('sine', 784, 540, 1200, 0.1, { attack: 12 }),
  ],
  // 针式打印机：一串高低交替的针头声 + 走纸沙沙
  printer: [
    ...Array.from({ length: 14 }, (_, i) => tone('square', i % 2 ? 1180 : 1560, i * 46, 26, 0.045)),
    noise('bandpass', 2600, 0, 700, 0.06, { q: 1.5 }),
  ],
  // 盖章：一记闷重的「咚」压在纸上
  stamp: [
    tone('sine', 112, 0, 380, 0.6, { toFreq: 38 }),
    noise('lowpass', 720, 0, 170, 0.45),
    tone('square', 55, 0, 90, 0.08, { cutoff: 220 }),
  ],
  'ending.BE-01': [noise('highpass', 2600, 260, 2100, 0.17, { attack: 120, toFreq: 1700 })],
  'ending.BE-02': [...thump(300, 0.45), ...thump(560, 0.45), tone('triangle', 240, 950, 1400, 0.11, { toFreq: 148, attack: 160 })],
  'ending.BE-03': [
    tone('sawtooth', 60, 300, 1700, 0.18, { toFreq: 86, cutoff: 320, attack: 200 }),
    noise('lowpass', 900, 2050, 260, 0.35),
  ],
  'ending.BE-04': [
    tone('sawtooth', 88, 300, 1700, 0.18, { toFreq: 54, cutoff: 320, attack: 200 }),
    tone('triangle', 420, 400, 1500, 0.06, { toFreq: 210, attack: 300 }),
  ],
  'ending.BE-05': [...crackle([0, 70, 150, 260, 400, 520], 0.3), ...thump(620, 0.45)],
  'ending.BE-06': [tone('sine', 180, 200, 2300, 0.3, { toFreq: 28, attack: 80 }), noise('lowpass', 400, 200, 1800, 0.06, { toFreq: 80 })],
  // 倒带：磁带高速回卷的「嗖」
  rewind: [noise('bandpass', 2400, 0, 460, 0.25, { toFreq: 320, q: 2 }), tone('sine', 900, 0, 460, 0.06, { toFreq: 120 })],
  alarm: [tone('square', 880, 0, 120, 0.07, { cutoff: 2400 }), tone('square', 880, 220, 120, 0.07, { cutoff: 2400 })],
  page: [noise('bandpass', 1800, 0, 190, 0.18, { toFreq: 900, q: 1.2, attack: 30 })],
  drawer: [noise('lowpass', 900, 0, 280, 0.24, { toFreq: 500, attack: 40 }), ...thump(240, 0.25)],
  sweepTick: tick(0, 0.28),
  sweepFail: [tone('square', 220, 0, 280, 0.12, { cutoff: 1800 }), tone('sawtooth', 233, 0, 280, 0.08, { cutoff: 1800 })],
  sweepPass: [tone('sine', 660, 0, 200, 0.1), tone('sine', 990, 120, 260, 0.08)],
};

/** 一个声音从触发到完全消失的时长（毫秒）。 */
export function cueLength(id: CueId): number {
  return Math.max(0, ...CUE_RECIPES[id].map((l) => l.at + l.dur));
}

export function endingCue(id: EndingId): CueId {
  return `ending.${id}` as CueId;
}

// ─────────────────────────── 状态 → 声音 ───────────────────────────

/** 供氧低于此比例转为告警（控制台的「供氧不足」也用它）。 */
export const LOW_OXYGEN_RATIO = 0.2;
/** 告警期间每隔这么久再响一次。 */
export const ALARM_EVERY_MS = 30_000;

function alarmBucket(g: GameState): number {
  return Math.ceil(g.oxygen.remainingMs / ALARM_EVERY_MS);
}

function probeChanged(a: ShiftState, b: ShiftState): boolean {
  const keys = new Set([...Object.keys(a.circuit.probe), ...Object.keys(b.circuit.probe)]);
  for (const k of keys) if (a.circuit.probe[k] !== b.circuit.probe[k]) return true;
  return false;
}

/**
 * 前后两帧之间真正发生的事 → 该响的声音（按播放先后）。
 * 只看状态，不看按钮：引擎没接受的操作（演出中、未上电）不会响。
 */
export function deriveCues(prev: ShiftState, next: ShiftState): CueId[] {
  if (prev === next) return [];
  const pg = prev.game;
  const ng = next.game;
  const out: CueId[] = [];

  if (ng.activeEnding && !pg.activeEnding) return ['stamp', endingCue(ng.activeEnding.id)];
  if (!ng.activeEnding && pg.activeEnding) out.push('rewind');
  if (ng.activeEnding) return out;

  if (next.valve.round === prev.valve.round && next.valve.flips > prev.valve.flips) out.push('toggle');
  if (ng.solved.valve && !pg.solved.valve) out.push('valveOpen', 'knock');
  else if (next.valve.cleared.length > prev.valve.cleared.length) out.push('valveStage');
  if (ng.solved.assistant && !pg.solved.assistant) out.push('objection', 'glitch');

  if (next.circuit.stage !== prev.circuit.stage) {
    out.push('burnout');
  } else if (next.circuit.wires !== prev.circuit.wires) {
    const dw = next.circuit.wires.length - prev.circuit.wires.length;
    if (dw > 0) out.push('clip');
    else if (dw < 0) out.push('unclip');
    if (circuitFaults(next).short.length > circuitFaults(prev).short.length) out.push('spark');
  }
  if (next.circuit.stage === prev.circuit.stage && probeChanged(prev, next)) out.push('probe');
  if (ng.solved.escape && !pg.solved.escape) out.push('clear');

  const sameTank = pg.oxygen.totalMs === ng.oxygen.totalMs;
  if (sameTank && !isNightCleared(ng) && oxygenRatio(ng.oxygen) < LOW_OXYGEN_RATIO) {
    if (oxygenRatio(pg.oxygen) >= LOW_OXYGEN_RATIO || alarmBucket(ng) < alarmBucket(pg)) out.push('alarm');
  }
  return out;
}

export interface ScheduledCue {
  readonly cue: CueId;
  /** 相对于拉杆时刻（毫秒）。 */
  readonly at: number;
}

/**
 * 自检逐行扫描的继电器滴答：与 UI 的逐行亮灯同一节奏。
 * failAt ≥ 0：扫到这一行换成刺耳的一声并停住；否则最后一行之后一声通过音。
 */
export function sweepSchedule(rows: number, failAt: number, rowMs: number): ScheduledCue[] {
  if (rows <= 0) return [];
  const stopAt = failAt >= 0 ? Math.min(failAt, rows - 1) : rows - 1;
  const out: ScheduledCue[] = [];
  for (let i = 0; i <= stopAt; i++) out.push({ cue: i === failAt ? 'sweepFail' : 'sweepTick', at: i * rowMs });
  if (failAt < 0) out.push({ cue: 'sweepPass', at: stopAt * rowMs + rowMs });
  return out;
}

/**
 * 50Hz 底噪强弱（0 为静音，1 为正常）：开机前没有；
 * 盖章那 3 秒掐断（突然的安静）；供氧告警时更压抑；通关后降下来。
 */
export function humLevel(g: GameState, booted: boolean): number {
  if (!booted || g.activeEnding) return 0;
  if (isNightCleared(g)) return 0.35;
  return oxygenRatio(g.oxygen) < LOW_OXYGEN_RATIO ? 1.25 : 1;
}

// ─────────────────────────── 盖章墙 ───────────────────────────

export interface WallSlot {
  readonly id: EndingId;
  readonly filed: boolean;
  readonly title: TextKey;
  readonly caption: TextKey;
}

/** 异常死亡档案柜：6 格，按编号排；没收过的格子只露编号，不剧透死法。 */
export function stampWall(g: GameState): WallSlot[] {
  return ENDING_IDS.map((id) => ({
    id,
    filed: g.collected.includes(id),
    title: endingTitleKey(id),
    caption: `ending.${id}.caption` as TextKey,
  }));
}

/** 刚刚盖下的章是新收进档案柜的，还是柜里已有的；不在盖章时为 null。 */
export function endingFiling(before: GameState, after: GameState): 'new' | 'again' | null {
  const id = after.activeEnding?.id;
  if (!id || before.activeEnding) return null;
  return before.collected.includes(id) ? 'again' : 'new';
}

// ─────────────────────────── 《异常复盘档案 #01》 ───────────────────────────

export type DebriefSectionId = 'valve' | 'assistant' | 'door' | 'escape' | 'loop';

export interface DebriefBits {
  readonly weights: readonly number[];
  readonly on: readonly boolean[];
  /** 形如 10110。 */
  readonly text: string;
}

export interface DebriefSection {
  readonly id: DebriefSectionId;
  readonly heading: string;
  readonly scene: string;
  readonly notes: readonly string[];
  readonly bits?: DebriefBits;
}

export interface DebriefLesson {
  readonly id: EndingId;
  readonly title: string;
  readonly text: string;
}

export interface DebriefDoc {
  readonly title: string;
  readonly sub: string;
  readonly stats: string;
  readonly sceneLabel: string;
  readonly noteLabel: string;
  readonly sections: readonly DebriefSection[];
  readonly lessonsHeading: string;
  readonly lessons: readonly DebriefLesson[];
  readonly noLessons: string;
  readonly tailHeading: string;
  readonly tail: readonly string[];
  readonly next: string;
  readonly close: string;
}

/** 档案用到的全部文本键（供单测检查两种皮肤都能完整渲染）。 */
export const DEBRIEF_KEYS: readonly TextKey[] = [
  'debrief.01.title',
  'debrief.01.sub',
  'debrief.01.stats',
  'debrief.01.scene',
  'debrief.01.note',
  'debrief.01.valve.h',
  'debrief.01.valve.scene',
  'debrief.01.valve.note.1',
  'debrief.01.valve.note.2',
  'debrief.01.assistant.h',
  'debrief.01.assistant.scene',
  'debrief.01.assistant.note.1',
  'debrief.01.door.h',
  'debrief.01.door.scene',
  'debrief.01.door.note.1',
  'debrief.01.door.note.2',
  'debrief.01.escape.h',
  'debrief.01.escape.scene',
  'debrief.01.escape.note.1',
  'debrief.01.escape.note.2',
  'debrief.01.loop.h',
  'debrief.01.loop.scene',
  'debrief.01.loop.note.1',
  'debrief.01.lessons.h',
  'debrief.01.lessons.none',
  'debrief.01.lesson.BE-01',
  'debrief.01.lesson.BE-02',
  'debrief.01.lesson.BE-03',
  'debrief.01.lesson.BE-04',
  'debrief.01.lesson.BE-05',
  'debrief.01.lesson.BE-06',
  'debrief.01.tail.h',
  'debrief.01.tail.1',
  'debrief.01.tail.2',
  'debrief.01.tail.3',
  'debrief.01.next',
  'debrief.01.close',
];

const SECTION_NOTES: Readonly<Record<DebriefSectionId, readonly TextKey[]>> = {
  valve: ['debrief.01.valve.note.1', 'debrief.01.valve.note.2'],
  assistant: ['debrief.01.assistant.note.1'],
  door: ['debrief.01.door.note.1', 'debrief.01.door.note.2'],
  escape: ['debrief.01.escape.note.1', 'debrief.01.escape.note.2'],
  loop: ['debrief.01.loop.note.1'],
};

/** 用本局真实数据拼出《异常复盘档案 #01》。 */
export function renderDebrief(s: ShiftState): DebriefDoc {
  const g = s.game;
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, g, params);

  const target = s.valve.target;
  const on = [...gaugeToBank(target)];
  const bits: DebriefBits = { weights: [...SWITCH_WEIGHTS], on, text: on.map((b) => (b ? '1' : '0')).join('') };
  const weights = SWITCH_WEIGHTS.filter((_, i) => on[i]).join(' + ');

  const refuted = s.assistant.scenario.lines.find((l) => l.id === s.assistant.refutedLine);
  const line = refuted ? renderLine(refuted, g) : '—';

  const section = (id: DebriefSectionId, scene: string): DebriefSection => ({
    id,
    heading: t(`debrief.01.${id}.h` as TextKey),
    scene,
    notes: SECTION_NOTES[id].map((k) => t(k, { bits: bits.text })),
    ...(id === 'valve' ? { bits } : {}),
  });

  return {
    title: t('debrief.01.title'),
    sub: t('debrief.01.sub'),
    stats: t('debrief.01.stats', {
      clock: formatClock(g.oxygen.totalMs - g.oxygen.remainingMs),
      deaths: g.deathCount,
      count: g.collected.length,
      total: ENDING_IDS.length,
    }),
    sceneLabel: t('debrief.01.scene'),
    noteLabel: t('debrief.01.note'),
    sections: [
      section('valve', t('debrief.01.valve.scene', { target, weights, targets: s.valve.cleared.join(' → ') || String(target) })),
      section('assistant', t('debrief.01.assistant.scene', { line })),
      section('door', t('debrief.01.door.scene')),
      section('escape', t('debrief.01.escape.scene')),
      section('loop', t('debrief.01.loop.scene')),
    ],
    lessonsHeading: t('debrief.01.lessons.h'),
    lessons: g.collected.map((id) => ({
      id,
      title: t(endingTitleKey(id)),
      text: t(`debrief.01.lesson.${id}` as TextKey),
    })),
    noLessons: t('debrief.01.lessons.none'),
    tailHeading: t('debrief.01.tail.h'),
    tail: [t('debrief.01.tail.1'), t('debrief.01.tail.2'), t('debrief.01.tail.3')],
    next: t('debrief.01.next'),
    close: t('debrief.01.close'),
  };
}
