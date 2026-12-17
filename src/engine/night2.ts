/**
 * 第二夜《1024 号幽灵节点》· 纯逻辑引擎（WO-08）。
 *
 * B3 机柜间：1024 个机位排成 32 × 32 灯阵。还亮着的机位总是一段连续编号 [lo, hi]。
 * 分段钳夹在第 k 台（lo ≤ k < hi），区段温度表只回报钳子左边那一段 [lo, k]：偏热或正常。
 * 读数回来后必须先封存「正常」的那一段，才能再下钳；只剩 1 台时才能拔电源。
 *
 * 「它会躲」：引擎不预先固定热源位置，只维护和全部读数都不矛盾的候选段。
 * 每次下钳，读数指向台数更多的那一边；两边一样多时由 (种子, lo, hi, k) 决定。
 * 于是夹正中 10 钳必收到 1 台，任何一钳夹偏都会在第 11 钳烧穿。
 *
 * 本文件不含玩家可见文本，也不碰 DOM。串线回声、冷却超时、巡检车、敲柜门与
 * 6 个结局的完整判定由 WO-09 接上；这里的故障码经 NIGHT2_FAULT_ENDING 映射到结局编号。
 */
import { createRng, type Seed } from './gameState';

/** 机位总数（铭牌全写「1024」，所以只能按读数找）。 */
export const NIGHT2_CABINETS = 1024;
/** 灯阵边长：32 × 32。 */
export const NIGHT2_GRID = 32;
/** 分段钳每晚只能下 10 次（守则第三条）；第 11 次探针烧穿。 */
export const NIGHT2_PROBE_BUDGET = 10;
/** 冷却余量（守则第二条）。超时判定在 WO-09。 */
export const NIGHT2_COOLING_MS = 12 * 60 * 1000;

/** 读数仪表的装饰区间（闭区间）。两档互不重叠，看数字也能读出结论，但数字与热源离多远无关。 */
export const NIGHT2_HOT_CELSIUS = [38.0, 44.9] as const;
export const NIGHT2_NORMAL_CELSIUS = [21.0, 26.9] as const;
export const NIGHT2_HOT_LOAD = [86, 99] as const;
export const NIGHT2_NORMAL_LOAD = [8, 34] as const;

export type ClampSide = 'left' | 'right';
export type Verdict = 'hot' | 'normal';

/** 一次下钳的读数：只说钳子左边那一段 [from, to]（to = k，含钳口那一台）。 */
export interface Reading {
  /** 第几钳（从 1 起）。 */
  readonly index: number;
  readonly k: number;
  readonly from: number;
  readonly to: number;
  readonly verdict: Verdict;
  /** 区段温度，保留一位小数。 */
  readonly celsius: number;
  /** 区段负载百分比（整数）。 */
  readonly load: number;
}

/** 封存记录的一行：被拉闸断电的那一段，以及依据的是第几钳的读数。 */
export interface SealEntry {
  readonly from: number;
  readonly to: number;
  readonly probe: number;
}

/** 违反守则的故障：第 11 钳（第三条）/ 封了偏热的一段（第六条）/ 没收到 1 台就拔电源（第八条）。 */
export type Night2Fault = 'probeBurnt' | 'sealedHot' | 'pluggedEarly';

/** 只给提示、不出事、不扣钳的拒绝。 */
export type Night2Notice = 'sealFirst' | 'nothingToSeal' | 'onlyOne' | 'outOfRange';

export type Night2Status = 'searching' | 'fault' | 'cleared';

/** 每一钳下去之前的现场快照（倒带用）。 */
export interface Night2Snapshot {
  readonly lo: number;
  readonly hi: number;
  readonly probes: number;
  readonly sealed: number;
}

export interface Night2State {
  readonly seed: Seed;
  readonly size: number;
  readonly budget: number;
  readonly lo: number;
  readonly hi: number;
  /** 已下钳次数（含烧穿那一钳）。 */
  readonly probes: number;
  /** 已回来但还没封存的读数。 */
  readonly pending: Reading | null;
  readonly readings: readonly Reading[];
  readonly sealedLog: readonly SealEntry[];
  readonly history: readonly Night2Snapshot[];
  readonly status: Night2Status;
  readonly fault: Night2Fault | null;
  readonly notice: Night2Notice | null;
  /** 最近一次烧穿时，夹偏的是第几钳（倒带后仍保留，供 UI 标出）；没有则为 null。 */
  readonly wastedProbe: number | null;
}

/** 故障码 → 第二夜结局编号（与 hub.NIGHT_ENDINGS['night-2'] 对齐）。 */
export const NIGHT2_FAULT_ENDING: Readonly<Record<Night2Fault, string>> = {
  probeBurnt: 'BE-07',
  sealedHot: 'BE-08',
  pluggedEarly: 'BE-11',
};

export interface Night2Options {
  /** 机位数，默认 1024（测试可缩小）。 */
  size?: number;
  /** 下钳上限，默认 10。 */
  budget?: number;
}

/** 收到 1 台至少要几钳：⌈log₂ n⌉。 */
export function probesNeeded(n: number): number {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`台数必须是正整数：${n}`);
  let need = 0;
  let span = 1;
  while (span < n) {
    span *= 2;
    need++;
  }
  return need;
}

export function createNight2(seed: Seed, options: Night2Options = {}): Night2State {
  const size = options.size ?? NIGHT2_CABINETS;
  const budget = options.budget ?? NIGHT2_PROBE_BUDGET;
  if (!Number.isInteger(size) || size < 1) throw new RangeError(`机位数必须是正整数：${size}`);
  if (!Number.isInteger(budget) || budget < probesNeeded(size)) {
    throw new RangeError(`下钳上限 ${budget} 不够收完 ${size} 台（至少 ${probesNeeded(size)}）`);
  }
  return {
    seed,
    size,
    budget,
    lo: 1,
    hi: size,
    probes: 0,
    pending: null,
    readings: [],
    sealedLog: [],
    history: [],
    status: 'searching',
    fault: null,
    notice: null,
    wastedProbe: null,
  };
}

export function litCount(s: Pick<Night2State, 'lo' | 'hi'>): number {
  return s.hi - s.lo + 1;
}

/** 钳子夹在第 k 台时，两侧各有几台（明牌）。 */
export function clampCounts(s: Pick<Night2State, 'lo' | 'hi'>, k: number): { left: number; right: number } {
  return { left: k - s.lo + 1, right: s.hi - k };
}

/** 钳位是否合法：lo ≤ k < hi。 */
export function isValidClamp(s: Pick<Night2State, 'lo' | 'hi'>, k: number): boolean {
  return Number.isInteger(k) && k >= s.lo && k < s.hi;
}

/** 是否夹在正中：左右台数相差不超过 1（奇数段两个中点都算）。 */
export function isBalanced(s: Pick<Night2State, 'lo' | 'hi'>, k: number): boolean {
  if (!isValidClamp(s, k)) return false;
  const { left, right } = clampCounts(s, k);
  return Math.abs(left - right) <= 1;
}

/** 正中的钳位（左边取下半，即 ⌊n/2⌋ 台）。只剩 1 台时没有钳位。 */
export function midpointClamp(s: Pick<Night2State, 'lo' | 'hi'>): number | null {
  const n = litCount(s);
  if (n < 2) return null;
  return s.lo + Math.floor(n / 2) - 1;
}

/** 剩下的钳数还够不够收到 1 台（对手式最坏情况）。 */
export function isWinnable(s: Pick<Night2State, 'lo' | 'hi' | 'probes' | 'budget'>): boolean {
  return probesNeeded(litCount(s)) <= s.budget - s.probes;
}

/** 平手时热源往哪边躲：只由 (种子, lo, hi, k) 决定，倒带后同一钳必得同一读数。 */
export function tieSide(seed: Seed, lo: number, hi: number, k: number): ClampSide {
  // 不能直接取 FNV 散列的最低位：那一位只是各字符最低位的异或，几乎不随种子变化。
  // 先过一遍 mulberry32 把高位搅下来。
  return createRng(`night2|tie|${typeof seed}:${seed}|${lo}|${hi}|${k}`)() < 0.5 ? 'left' : 'right';
}

function inRange(rng: () => number, [min, max]: readonly [number, number], step: number): number {
  const slots = Math.round((max - min) / step);
  const pick = Math.floor(rng() * (slots + 1));
  return Math.round((min + pick * step) * 10) / 10;
}

/** 读数仪表上的温度与负载：只由 (种子, 第几钳, 结论) 决定，与热源离多远无关。 */
export function readingFigures(seed: Seed, index: number, verdict: Verdict): { celsius: number; load: number } {
  const rng = createRng(`night2|gauge|${typeof seed}:${seed}|${index}`);
  const celsius = inRange(rng, verdict === 'hot' ? NIGHT2_HOT_CELSIUS : NIGHT2_NORMAL_CELSIUS, 0.1);
  const load = inRange(rng, verdict === 'hot' ? NIGHT2_HOT_LOAD : NIGHT2_NORMAL_LOAD, 1);
  return { celsius, load };
}

function withNotice(s: Night2State, notice: Night2Notice): Night2State {
  return s.notice === notice ? s : { ...s, notice };
}

/**
 * 下钳：夹在第 k 台，温度表回报 [lo, k] 是否偏热。
 * 读数没封存前不能再下钳；只剩 1 台不能下钳；第 budget + 1 钳烧穿。
 */
export function probe(s: Night2State, k: number): Night2State {
  if (s.status !== 'searching') return s;
  if (s.pending) return withNotice(s, 'sealFirst');
  if (litCount(s) < 2) return withNotice(s, 'onlyOne');
  if (!isValidClamp(s, k)) return withNotice(s, 'outOfRange');

  const snapshot: Night2Snapshot = { lo: s.lo, hi: s.hi, probes: s.probes, sealed: s.sealedLog.length };
  const history = [...s.history, snapshot];
  const probes = s.probes + 1;
  if (probes > s.budget) {
    return { ...s, probes, history, status: 'fault', fault: 'probeBurnt', notice: null };
  }

  const { left, right } = clampCounts(s, k);
  const ghostSide: ClampSide = left > right ? 'left' : right > left ? 'right' : tieSide(s.seed, s.lo, s.hi, k);
  const verdict: Verdict = ghostSide === 'left' ? 'hot' : 'normal';
  const reading: Reading = { index: probes, k, from: s.lo, to: k, verdict, ...readingFigures(s.seed, probes, verdict) };
  return { ...s, probes, history, pending: reading, readings: [...s.readings, reading], notice: null };
}

/**
 * 拉闸封存钳子某一侧。封「正常」的那一段：亮着的段收窄。
 * 封「偏热」的那一段：违反守则第六条 → 故障 sealedHot，现场不变。
 */
export function seal(s: Night2State, side: ClampSide): Night2State {
  if (s.status !== 'searching') return s;
  const r = s.pending;
  if (!r) return withNotice(s, 'nothingToSeal');
  const leftIsHot = r.verdict === 'hot';
  const sealingHot = side === 'left' ? leftIsHot : !leftIsHot;
  if (sealingHot) return { ...s, status: 'fault', fault: 'sealedHot', notice: null };

  const entry: SealEntry = side === 'left' ? { from: s.lo, to: r.k, probe: r.index } : { from: r.k + 1, to: s.hi, probe: r.index };
  const lo = side === 'left' ? r.k + 1 : s.lo;
  const hi = side === 'left' ? s.hi : r.k;
  return { ...s, lo, hi, pending: null, sealedLog: [...s.sealedLog, entry], notice: null };
}

/** 拔电源：只剩 1 台时通关；否则违反守则第八条 → 故障 pluggedEarly，现场不变。 */
export function pullPlug(s: Night2State): Night2State {
  if (s.status !== 'searching') return s;
  if (litCount(s) === 1) return { ...s, status: 'cleared', notice: null };
  return { ...s, status: 'fault', fault: 'pluggedEarly', notice: null };
}

/** 收到 1 台时，那一台的编号；还没收到就是 null。 */
export function ghostCabinet(s: Night2State): number | null {
  return litCount(s) === 1 ? s.lo : null;
}

/**
 * 倒带（回到出事之前）。
 * - sealedHot / pluggedEarly：这两步没有改动现场，只清掉故障。
 * - probeBurnt：倒回最后一个「剩下的钳数还够」的现场，也就是第一次夹偏的那一钳之前；
 *   那一钳之后的读数与封存记录一并撤回，wastedProbe 记下夹偏的是第几钳。
 * 「够不够」一旦变成不够就再也回不来（读数总指向台数多的一边），所以这个落点唯一。
 */
export function rewindNight2(s: Night2State): Night2State {
  if (s.status !== 'fault') return s;
  if (s.fault !== 'probeBurnt') return { ...s, status: 'searching', fault: null, notice: null };

  let at = -1;
  for (let i = s.history.length - 1; i >= 0; i--) {
    const snap = s.history[i]!;
    if (isWinnable({ lo: snap.lo, hi: snap.hi, probes: snap.probes, budget: s.budget })) {
      at = i;
      break;
    }
  }
  // createNight2 保证开局可收完，history[0] 一定是可收完的现场。
  const snap = s.history[at]!;
  return {
    ...s,
    lo: snap.lo,
    hi: snap.hi,
    probes: snap.probes,
    pending: null,
    readings: s.readings.slice(0, snap.probes),
    sealedLog: s.sealedLog.slice(0, snap.sealed),
    history: s.history.slice(0, at),
    status: 'searching',
    fault: null,
    notice: null,
    wastedProbe: snap.probes + 1,
  };
}

/** 机位编号 → 灯阵里的行列（都从 1 起，自左向右、自上而下）。 */
export function cellOf(cabinet: number, grid: number = NIGHT2_GRID): { row: number; col: number } {
  if (!Number.isInteger(cabinet) || cabinet < 1 || cabinet > grid * grid) {
    throw new RangeError(`没有第 ${cabinet} 号机位`);
  }
  return { row: Math.floor((cabinet - 1) / grid) + 1, col: ((cabinet - 1) % grid) + 1 };
}
