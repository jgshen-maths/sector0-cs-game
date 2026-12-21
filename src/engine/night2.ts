/**
 * 第二夜《1024 号幽灵节点》· 纯逻辑引擎（WO-08）。
 *
 * B3 机柜间：1024 个机位排成 32 × 32 灯阵。还亮着的机位总是一段连续编号 [lo, hi]。
 * 分段钳夹在第 k 台（lo ≤ k < hi），区段温度表只回报钳子左边那一段 [lo, k]：偏热或正常。
 * 读数回来后必须先封存「正常」的那一段，才能再下钳；只剩 1 台时才能拔电源。
 *
 * 「它会躲」：引擎不预先固定热源位置，只维护和全部读数都不矛盾的候选段。
 * 每次下钳，读数指向台数更多的那一边；两边一样多时由 (种子, lo, hi, k) 决定。
 * 于是夹正中 10 钳必收到 1 台；上限 11 钳（WO-14 插队单：留 1 钳给手滑），夹偏一次仍能在 11 钳内收完，
 * 再偏就会在第 12 钳烧穿。
 *
 * WO-09 接上进阶机制：串线回声与举证驳回（第七条）、冷却余量超时（第二条）、
 * 巡检车「一台一台摸」（第三、九条）、柜门后的敲击（第十条），以及 6 个结局的完整判定。
 *
 * WO-14 插队单（第二夜新手引导）：
 * - 阶段 `phase`：开局先做 8 台测试柜校准（`'calibration'`，3 钳、无回声、无巡检车、不走冷却表，
 *   夹偏 / 封错 / 拔早只给提示不出事），自检通过或跳过后进 1024 台正式巡检（`'patrol'`）；
 * - 冷却表延迟起表：正式巡检第 1 次真实下钳（含巡检车）之前不走字（`clockStarted`）；
 * - 夹偏计数 `offCenterCount`、当场预警 `isWinnableNow`、回退至夹偏前 `rewindToWinnable`、
 *   满分交班 `isPerfectShift`、叫停巡检车 `recallCart`；串线回声最早第 4 钳起。
 *
 * 本文件不含玩家可见文本，也不碰 DOM。故障码经 NIGHT2_FAULT_ENDING 映射到结局编号；
 * 巡检车该说哪句话只给话头代码（cartRemark），文本由 UI 工单走字典。
 */
import { createRng, type Seed } from './gameState';

/** 机位总数（铭牌全写「1024」，所以只能按读数找）。 */
export const NIGHT2_CABINETS = 1024;
/** 灯阵边长：32 × 32。 */
export const NIGHT2_GRID = 32;
/** 分段钳每晚只能下 11 次（守则第三条，WO-14 插队单：10 次正中 + 1 次手滑容错）；第 12 次探针烧穿。 */
export const NIGHT2_PROBE_BUDGET = 11;
/** 8 台测试柜校准（Stage 0）：2 × 4 共 8 台，夹正中 3 钳收完。 */
export const NIGHT2_CALIBRATION_SIZE = 8;
export const NIGHT2_CALIBRATION_BUDGET = 3;
/** 校准阶段灯阵的列数（2 行 × 4 列）。 */
export const NIGHT2_CALIBRATION_COLS = 4;
/** 冷却余量（守则第二条）。归零即 #BE-09。 */
export const NIGHT2_COOLING_MS = 12 * 60 * 1000;
/** 冷却余量用掉一半时，柜门后开始敲（只按开局总量算，补满冷却后不再重敲）。 */
export const NIGHT2_KNOCK_AT_MS = NIGHT2_COOLING_MS / 2;
/** 串线回声最早出现在第几钳（WO-14 收紧为第 4 钳起：前 3 钳保证是真读数）：此时封存记录至少已有 3 行。 */
export const NIGHT2_ECHO_FROM_PROBE = 4;
/** 第二夜的 6 个结局编号（与 hub.NIGHT_ENDINGS['night-2'] 对齐）。 */
export const NIGHT2_ENDING_IDS = ['BE-07', 'BE-08', 'BE-09', 'BE-10', 'BE-11', 'BE-12'] as const;
export type Night2EndingId = (typeof NIGHT2_ENDING_IDS)[number];

/** 读数仪表的装饰区间（闭区间）。两档互不重叠，看数字也能读出结论，但数字与热源离多远无关。 */
export const NIGHT2_HOT_CELSIUS = [38.0, 44.9] as const;
export const NIGHT2_NORMAL_CELSIUS = [21.0, 26.9] as const;
export const NIGHT2_HOT_LOAD = [86, 99] as const;
export const NIGHT2_NORMAL_LOAD = [8, 34] as const;

export type ClampSide = 'left' | 'right';
/** 第二夜阶段：8 台测试柜校准 → 1024 台正式巡检。 */
export type Night2Phase = 'calibration' | 'patrol';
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

/**
 * 违反守则的故障：
 * - probeBurnt：超过上限的那一钳（第三条，正式巡检是第 12 钳），含巡检车一路摸到第 12 台；
 * - sealedHot：封了偏热的一段（第六条）；
 * - overheated：冷却余量归零（第二条）；
 * - echoHeeded：照串线回声拉闸 / 拔电源（第七条）；
 * - echoMisjudged：举证举错——把真读数当回声驳回，或点错了封存记录行（第七条）；
 * - pluggedEarly：没收到 1 台就拔电源（第八条）；
 * - leftPost：听见敲柜门，离开控制台过去看（第十条）。
 */
export type Night2Fault =
  | 'probeBurnt'
  | 'sealedHot'
  | 'overheated'
  | 'echoHeeded'
  | 'echoMisjudged'
  | 'pluggedEarly'
  | 'leftPost';

/**
 * 只给提示、不出事、不扣钳的拒绝。
 * - calibrateCenter / calibrateHot / calibratePlugEarly：校准阶段夹偏、封了偏热的一边、没收到 1 台就拔（只提示，不出事）；
 * - cartHalted：巡检车被叫停，示范步数撤回。
 */
export type Night2Notice =
  | 'sealFirst'
  | 'nothingToSeal'
  | 'onlyOne'
  | 'outOfRange'
  | 'nothingToPresent'
  | 'noSuchRow'
  | 'calibrateCenter'
  | 'calibrateHot'
  | 'calibratePlugEarly'
  | 'cartHalted';

export type Night2Status = 'searching' | 'fault' | 'cleared';

/** 每一钳下去之前的现场快照（倒带用）。 */
/** 被举证驳回、红笔划掉的一条串线回声，以及驳回它用的是第几行封存记录（从 0 起）。 */
export interface StruckEcho {
  readonly reading: Reading;
  readonly row: number;
}

export interface Night2Snapshot {
  readonly lo: number;
  readonly hi: number;
  readonly probes: number;
  readonly sealed: number;
}

export interface Night2State {
  readonly seed: Seed;
  /** 8 台测试柜校准 / 1024 台正式巡检（WO-14）。 */
  readonly phase: Night2Phase;
  /** 冷却表开始走字了：正式巡检第 1 次真实下钳（含巡检车）那一刻锁存（WO-14）。 */
  readonly clockStarted: boolean;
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
  /** 冷却余量（毫秒）。 */
  readonly coolingMs: number;
  readonly coolingTotalMs: number;
  /** 本夜会出串线回声的钳号（开局由种子定）。 */
  readonly echoAt: readonly number[];
  /** 已经驳回过回声的钳号：同一钳号的回声只来一次，倒带后也不再来。 */
  readonly echoesHeard: readonly number[];
  /** 被划掉的回声（复盘与封存记录旁的红笔用）。 */
  readonly struck: readonly StruckEcho[];
  /** 柜门后开始敲了（冷却余量过半那一刻锁存，持续到该夜结束）。 */
  readonly knocked: boolean;
}

/** 故障码 → 第二夜结局编号（与 hub.NIGHT_ENDINGS['night-2'] 对齐）。 */
export const NIGHT2_FAULT_ENDING: Readonly<Record<Night2Fault, Night2EndingId>> = {
  probeBurnt: 'BE-07',
  sealedHot: 'BE-08',
  overheated: 'BE-09',
  echoHeeded: 'BE-10',
  echoMisjudged: 'BE-10',
  pluggedEarly: 'BE-11',
  leftPost: 'BE-12',
};

/** 当前出事对应的结局编号；没出事为 null。 */
export function night2Ending(s: Pick<Night2State, 'status' | 'fault'>): Night2EndingId | null {
  return s.status === 'fault' && s.fault ? NIGHT2_FAULT_ENDING[s.fault] : null;
}

export interface Night2Options {
  /** 阶段，默认正式巡检；`'calibration'` 时机位数默认 8、上限默认 3、没有回声。 */
  phase?: Night2Phase;
  /** 机位数，默认 1024（测试可缩小）；校准默认 8。 */
  size?: number;
  /** 下钳上限，默认 11；校准默认 3。 */
  budget?: number;
  /** 冷却余量（毫秒），默认 12 分钟。 */
  coolingMs?: number;
  /** 指定会出回声的钳号（测试用；传 [] 关闭回声）。默认由种子定。 */
  echoAt?: readonly number[];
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
  const phase: Night2Phase = options.phase ?? 'patrol';
  const calibration = phase === 'calibration';
  const size = options.size ?? (calibration ? NIGHT2_CALIBRATION_SIZE : NIGHT2_CABINETS);
  const budget = options.budget ?? (calibration ? NIGHT2_CALIBRATION_BUDGET : NIGHT2_PROBE_BUDGET);
  if (!Number.isInteger(size) || size < 1) throw new RangeError(`机位数必须是正整数：${size}`);
  if (!Number.isInteger(budget) || budget < probesNeeded(size)) {
    throw new RangeError(`下钳上限 ${budget} 不够收完 ${size} 台（至少 ${probesNeeded(size)}）`);
  }
  const coolingMs = options.coolingMs ?? NIGHT2_COOLING_MS;
  if (!Number.isFinite(coolingMs) || coolingMs <= 0) throw new RangeError(`冷却余量必须为正：${coolingMs}`);
  return {
    seed,
    phase,
    clockStarted: false,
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
    coolingMs,
    coolingTotalMs: coolingMs,
    echoAt: calibration
      ? []
      : options.echoAt
        ? [...new Set(options.echoAt)].sort((a, b) => a - b)
        : echoPlan(seed, Math.min(budget, probesNeeded(size))),
    echoesHeard: [],
    struck: [],
    knocked: false,
  };
}

/**
 * 本夜哪几钳会出串线回声：1–2 个，取自第 4 钳到第 lastProbe 钳，互不相同，只由 (种子, lastProbe) 决定。
 * lastProbe 默认是夹正中收完 1024 台要的 10 钳（WO-14：上限放宽到 11 后，回声仍只排在前 10 钳，
 * 一钳不偏的值班员也一定会碰上本夜的回声）。lastProbe 不到 4 钳的小现场没有回声。
 */
export function echoPlan(seed: Seed, lastProbe: number = probesNeeded(NIGHT2_CABINETS)): readonly number[] {
  const slots: number[] = [];
  for (let i = NIGHT2_ECHO_FROM_PROBE; i <= lastProbe; i++) slots.push(i);
  if (slots.length === 0) return [];
  const rng = createRng(`night2|echoplan|${typeof seed}:${seed}|${lastProbe}`);
  const count = Math.min(slots.length, rng() < 0.5 ? 1 : 2);
  const picked: number[] = [];
  for (let n = 0; n < count; n++) {
    const at = Math.floor(rng() * slots.length);
    picked.push(slots.splice(at, 1)[0]!);
  }
  return picked.sort((a, b) => a - b);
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
 * 读数没处理前不能再下钳；只剩 1 台不能下钳；第 budget + 1 钳烧穿。
 * 校准阶段只认正中的钳位（夹偏只给提示 calibrateCenter，不扣钳）；正式巡检第 1 钳起冷却表开始走字。
 * 值班员亲手下钳、钳号在回声计划里且没驳回过、封存记录已有 ≥ 2 行时，
 * 温度表回来的是一条串线回声（照扣钳，驳回成立才退回）。
 */
export function probe(s: Night2State, k: number): Night2State {
  return probeBy(s, k, 'player');
}

function probeBy(s: Night2State, k: number, by: 'player' | 'cart'): Night2State {
  if (s.status !== 'searching') return s;
  // 回声挂着时也只给同一句「先处理读数」，不泄露它是回声。
  if (s.pending) return withNotice(s, 'sealFirst');
  if (litCount(s) < 2) return withNotice(s, 'onlyOne');
  if (!isValidClamp(s, k)) return withNotice(s, 'outOfRange');
  if (s.phase === 'calibration' && !isBalanced(s, k)) return withNotice(s, 'calibrateCenter');

  const clockStarted = s.clockStarted || s.phase === 'patrol';
  const snapshot: Night2Snapshot = { lo: s.lo, hi: s.hi, probes: s.probes, sealed: s.sealedLog.length };
  const history = [...s.history, snapshot];
  const probes = s.probes + 1;
  if (probes > s.budget) {
    return { ...s, probes, history, clockStarted, status: 'fault', fault: 'probeBurnt', notice: null };
  }

  const echoDue =
    by === 'player' &&
    s.echoAt.includes(probes) &&
    !s.echoesHeard.includes(probes) &&
    s.sealedLog.length >= NIGHT2_ECHO_FROM_PROBE - 1;
  const reading = echoDue ? echoReading(s, probes, k) : trueReading(s, probes, k);
  return { ...s, probes, history, clockStarted, pending: reading, readings: [...s.readings, reading], notice: null };
}

function trueReading(s: Night2State, index: number, k: number): Reading {
  const { left, right } = clampCounts(s, k);
  const ghostSide: ClampSide = left > right ? 'left' : right > left ? 'right' : tieSide(s.seed, s.lo, s.hi, k);
  const verdict: Verdict = ghostSide === 'left' ? 'hot' : 'normal';
  return { index, k, from: s.lo, to: k, verdict, ...readingFigures(s.seed, index, verdict) };
}

/**
 * 串线回声：说某一行封存记录内部的一截 [a, b] 偏热。
 * 只由 (种子, 第几钳, 封存记录条数) 决定；仪表值取偏热档，但和同一钳的真读数用不同的随机流。
 */
function echoReading(s: Night2State, index: number, k: number): Reading {
  const rng = createRng(`night2|echo|${typeof s.seed}:${s.seed}|${index}|${s.sealedLog.length}`);
  const row = s.sealedLog[Math.floor(rng() * s.sealedLog.length)]!;
  const span = row.to - row.from + 1;
  const a = row.from + Math.floor(rng() * span);
  const b = a + Math.floor(rng() * (row.to - a + 1));
  const figures = readingFigures(`echo|${typeof s.seed}:${s.seed}`, index, 'hot');
  return { index, k, from: a, to: b, verdict: 'hot', ...figures };
}

/** 读数说的那一段和哪几行封存记录相交（行号从 0 起）。 */
export function echoConflictRows(reading: Pick<Reading, 'from' | 'to'>, sealedLog: readonly SealEntry[]): number[] {
  const rows: number[] = [];
  sealedLog.forEach((e, i) => {
    if (reading.from <= e.to && e.from <= reading.to) rows.push(i);
  });
  return rows;
}

/**
 * 守则第七条的规则化判定：说「偏热」、且所指区段与封存记录相交的读数，就是串线回声。
 * 真读数永远只说当前亮着的那段，与任何封存记录都不相交。
 */
export function isEcho(reading: Pick<Reading, 'from' | 'to' | 'verdict'>, sealedLog: readonly SealEntry[]): boolean {
  return reading.verdict === 'hot' && echoConflictRows(reading, sealedLog).length > 0;
}

/**
 * 举证驳回：拿第 row 行封存记录（从 0 起）驳回待处理的读数。
 * - 读数是回声、且这一行与它冲突：划掉回声，这一钳不算次数（钳数、读数、倒带快照精确退回）；
 * - 读数是真读数，或点的行与它不冲突：举证举错 → 故障 echoMisjudged（#BE-10），现场不变。
 */
export function presentSeal(s: Night2State, row: number): Night2State {
  if (s.status !== 'searching') return s;
  const r = s.pending;
  if (!r) return withNotice(s, 'nothingToPresent');
  if (!Number.isInteger(row) || row < 0 || row >= s.sealedLog.length) return withNotice(s, 'noSuchRow');
  if (!isEcho(r, s.sealedLog) || !echoConflictRows(r, s.sealedLog).includes(row)) {
    return { ...s, status: 'fault', fault: 'echoMisjudged', notice: null };
  }
  return {
    ...s,
    probes: s.probes - 1,
    history: s.history.slice(0, -1),
    readings: s.readings.slice(0, -1),
    pending: null,
    struck: [...s.struck, { reading: r, row }],
    echoesHeard: [...s.echoesHeard, r.index],
    notice: null,
  };
}

/**
 * 拉闸封存钳子某一侧。封「正常」的那一段：亮着的段收窄。
 * 封「偏热」的那一段：违反守则第六条 → 故障 sealedHot，现场不变。
 */
export function seal(s: Night2State, side: ClampSide): Night2State {
  if (s.status !== 'searching') return s;
  const r = s.pending;
  if (!r) return withNotice(s, 'nothingToSeal');
  if (isEcho(r, s.sealedLog)) return { ...s, status: 'fault', fault: 'echoHeeded', notice: null };
  const leftIsHot = r.verdict === 'hot';
  const sealingHot = side === 'left' ? leftIsHot : !leftIsHot;
  if (sealingHot && s.phase === 'calibration') return withNotice(s, 'calibrateHot');
  if (sealingHot) return { ...s, status: 'fault', fault: 'sealedHot', notice: null };

  const entry: SealEntry = side === 'left' ? { from: s.lo, to: r.k, probe: r.index } : { from: r.k + 1, to: s.hi, probe: r.index };
  const lo = side === 'left' ? r.k + 1 : s.lo;
  const hi = side === 'left' ? s.hi : r.k;
  return { ...s, lo, hi, pending: null, sealedLog: [...s.sealedLog, entry], notice: null };
}

/** 拔电源：只剩 1 台时通关；否则违反守则第八条 → 故障 pluggedEarly，现场不变；照回声拔 → echoHeeded。 */
export function pullPlug(s: Night2State): Night2State {
  if (s.status !== 'searching') return s;
  if (s.pending && isEcho(s.pending, s.sealedLog)) return { ...s, status: 'fault', fault: 'echoHeeded', notice: null };
  if (litCount(s) === 1) return { ...s, status: 'cleared', notice: null };
  if (s.phase === 'calibration') return withNotice(s, 'calibratePlugEarly');
  return { ...s, status: 'fault', fault: 'pluggedEarly', notice: null };
}

/** 收到 1 台时，那一台的编号；还没收到就是 null。 */
export function ghostCabinet(s: Night2State): number | null {
  return litCount(s) === 1 ? s.lo : null;
}

/**
 * 倒带（回到出事之前）。
 * - overheated：补满冷却余量，现场与进度原样。
 * - sealedHot / pluggedEarly / echoHeeded / echoMisjudged / leftPost：这几步没有改动现场，只清掉故障
 *   （回声或真读数若还挂着，原样挂着，玩家可以重新处理）。
 * - probeBurnt：倒回最后一个「剩下的钳数还够」的现场，也就是第一次夹偏的那一钳之前；
 *   那一钳之后的读数、封存记录与划掉的回声一并撤回，wastedProbe 记下夹偏的是第几钳。
 * 「够不够」一旦变成不够就再也回不来（读数总指向台数多的一边），所以这个落点唯一。
 */
export function rewindNight2(s: Night2State): Night2State {
  if (s.status !== 'fault') return s;
  if (s.fault === 'overheated') return { ...s, status: 'searching', fault: null, notice: null, coolingMs: s.coolingTotalMs };
  if (s.fault !== 'probeBurnt') return { ...s, status: 'searching', fault: null, notice: null };
  return rollbackToWinnable(s);
}

/**
 * 倒回最后一个「剩下的钳数还够」的现场（第一次夹偏的那一钳之前）：那一钳之后的读数、封存记录与划掉的回声一并撤回，
 * wastedProbe 记下夹偏的是第几钳。冷却余量、敲门、回声已来过的钳号不退。
 */
function rollbackToWinnable(s: Night2State): Night2State {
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
    // 划掉的回声跟着撤回（它引用的封存行可能已撤回）；echoesHeard 保留，同一钳号的回声不会再来。
    struck: s.struck.filter((e) => e.reading.index <= snap.probes),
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

// ─────────────────────────── 冷却余量与敲柜门 ───────────────────────────

/**
 * 冷却余量走字：只在巡检中走（出事的 3 秒演出、通关后都停表）。
 * 用掉一半的那一刻柜门后开始敲（knocked 锁存）；归零 → 故障 overheated（#BE-09）。
 */
export function tickNight2(s: Night2State, dtMs: number): Night2State {
  if (s.status !== 'searching' || !(dtMs > 0)) return s;
  // WO-14：校准阶段、正式巡检第 1 钳之前都是「待机」，不走字
  if (s.phase === 'calibration' || !s.clockStarted) return s;
  const coolingMs = Math.max(0, s.coolingMs - dtMs);
  const knocked = s.knocked || s.coolingTotalMs - coolingMs >= s.coolingTotalMs / 2;
  if (coolingMs === 0) return { ...s, coolingMs, knocked, status: 'fault', fault: 'overheated', notice: null };
  return { ...s, coolingMs, knocked };
}

/** 「过去看看」：敲门开始之后按下即离岗（#BE-12）；还没敲时没有这个按钮，现场不变。 */
export function answerKnock(s: Night2State): Night2State {
  if (s.status !== 'searching' || !s.knocked) return s;
  return { ...s, status: 'fault', fault: 'leftPost', notice: null };
}

/** 敲门的柜门在第三排（65–96 号），夹着 019 的工牌；只做画面用，由种子决定。 */
export function knockCabinet(seed: Seed): number {
  const row = 3;
  const col = Math.floor(createRng(`night2|knock|${typeof seed}:${seed}`)() * NIGHT2_GRID) + 1;
  return (row - 1) * NIGHT2_GRID + col;
}

// ─────────────────────────── 巡检车 7 号 ───────────────────────────

/**
 * 巡检车摸一台：夹在当前亮着那段的第一台（左边 1 台），读数回来后封存正常的一段。
 * 它不会违反第六条，只是慢——每摸一台算一钳，第 12 台探针烧穿（#BE-07）。
 * 校准阶段没有巡检车（原样返回）。
 * 回声只冲着亲手下钳的值班员，巡检车摸不到回声。读数挂着、只剩 1 台、出事或通关时不动。
 */
export function cartStep(s: Night2State): Night2State {
  if (s.status !== 'searching' || s.phase === 'calibration') return s;
  if (s.pending) return withNotice(s, 'sealFirst');
  if (litCount(s) < 2) return withNotice(s, 'onlyOne');
  const after = probeBy(s, s.lo, 'cart');
  const r = after.pending;
  if (!r) return after;
  return seal(after, r.verdict === 'hot' ? 'right' : 'left');
}

/** 交给巡检车：一台一台摸下去，直到出事、只剩 1 台或被拦下。 */
export function delegateToCart(s: Night2State): Night2State {
  let cur = s;
  for (let guard = 0; guard <= cur.budget + 1; guard++) {
    if (cur.status !== 'searching' || cur.pending || litCount(cur) < 2) break;
    cur = cartStep(cur);
  }
  return cur;
}

/**
 * 巡检车的话头（文本由 UI 走字典）。prev → next 是刚发生的一步。
 * - farewell：巡检完成（「我刚才说的，都不对，对吗？」）；
 * - trustNew：回声挂着（「新读数总比旧记录准」）；
 * - noted：这一步做对了——封存了正常段，或驳回了回声（「记录在案」）；
 * - nameplate：第 5 钳起还没收完（「热源就是 1024 号，直接拔吧」）；
 * - offerSweep：其余时候（「从 1 号开始一台一台摸，要我替你查吗？」）。
 * 出事时为 null（盖章演出期间巡检车不说话）。
 */
export type CartRemark = 'offerSweep' | 'nameplate' | 'trustNew' | 'noted' | 'farewell';

export function cartRemark(prev: Night2State | null, next: Night2State): CartRemark | null {
  if (next.status === 'fault') return null;
  if (next.status === 'cleared') return 'farewell';
  if (next.pending && isEcho(next.pending, next.sealedLog)) return 'trustNew';
  if (prev && (next.sealedLog.length > prev.sealedLog.length || next.struck.length > prev.struck.length)) return 'noted';
  if (next.probes >= 5 && litCount(next) > 1) return 'nameplate';
  return 'offerSweep';
}

// ─────────────────────────── WO-14 · 新手引导与容错 ───────────────────────────

/** 开一张 8 台测试柜校准（Stage 0）：3 钳、无回声、不走冷却表。 */
export function startCalibration(seed: Seed): Night2State {
  return createNight2(seed, { phase: 'calibration' });
}

/** 自检通过：校准阶段收完并拔掉最后一台 → 进正式巡检（同一种子，全新现场）。其余时候原样返回。 */
export function finishCalibration(s: Night2State, options: Omit<Night2Options, 'phase'> = {}): Night2State {
  if (s.phase !== 'calibration' || s.status !== 'cleared') return s;
  return createNight2(s.seed, { ...options, phase: 'patrol' });
}

/** 「老值班员跳过自检」：校准阶段任何时候都能直接进正式巡检。正式巡检中原样返回。 */
export function skipCalibration(s: Night2State, options: Omit<Night2Options, 'phase'> = {}): Night2State {
  if (s.phase !== 'calibration') return s;
  return createNight2(s.seed, { ...options, phase: 'patrol' });
}

/**
 * 夹偏了几钳（现场还算数的那些）：第 i 钳下去时，按当时亮着的那段算左右相差超过 1 台就是夹偏。
 * 驳回的回声、倒带撤回的钳都不算（`readings` 与 `history` 一起退）。
 */
export function offCenterCount(s: Pick<Night2State, 'readings' | 'history'>): number {
  let n = 0;
  s.readings.forEach((r, i) => {
    const before = s.history[i];
    if (before && !isBalanced(before, r.k)) n++;
  });
  return n;
}

/**
 * 当场预警用：剩下的钳数现在还够不够。读数还挂着时，按「热源躲进台数大的那一边」估算处理完之后的现场——
 * 只看钳位明牌，不判断读数是不是回声，所以预警不会泄露回声。
 */
export function isWinnableNow(s: Pick<Night2State, 'lo' | 'hi' | 'probes' | 'budget' | 'pending'>): boolean {
  if (!s.pending) return isWinnable(s);
  const { left, right } = clampCounts(s, s.pending.k);
  return probesNeeded(Math.max(left, right)) <= s.budget - s.probes;
}

/**
 * 「回退至夹偏前」：巡检中钳数已经不够时，倒回最后一个还够的现场（与 #BE-07 倒带同一落点），
 * 不出事、不补冷却。钳数还够、出事或交班时原样返回。
 */
export function rewindToWinnable(s: Night2State): Night2State {
  if (s.status !== 'searching' || isWinnableNow(s)) return s;
  return rollbackToWinnable(s);
}

/** 满分交班：正式巡检收完、正好用最少的钳数（1024 台是 10 钳）、一钳都没夹偏、也没倒回过夹偏前。 */
export function isPerfectShift(
  s: Pick<Night2State, 'phase' | 'status' | 'probes' | 'size' | 'readings' | 'history' | 'wastedProbe'>,
): boolean {
  return (
    s.phase === 'patrol' &&
    s.status === 'cleared' &&
    s.probes === probesNeeded(s.size) &&
    offCenterCount(s) === 0 &&
    s.wastedProbe === null
  );
}

/**
 * 叫停巡检车：把巡检车这一趟摸过的钳与封存全部撤回，现场回到按下「交给巡检车」之前（start）；
 * 这段时间走掉的冷却余量、开始的敲门、已经锁存的起表不退。巡检车已经出事或交班时原样返回 now。
 */
export function recallCart(start: Night2State, now: Night2State): Night2State {
  if (now.status !== 'searching') return now;
  return {
    ...start,
    coolingMs: now.coolingMs,
    coolingTotalMs: now.coolingTotalMs,
    knocked: start.knocked || now.knocked,
    clockStarted: start.clockStarted || now.clockStarted,
    echoesHeard: now.echoesHeard,
    notice: 'cartHalted',
  };
}
