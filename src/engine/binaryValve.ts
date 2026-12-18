/**
 * 谜题一 · 通风阀恢复（纯逻辑）。
 *
 * 5 个物理拨动开关，面板上只显示 0 / 1（WO-10B 起不再印刻度）。
 * 每一格的值只写在守则第七条：最右一格记 1，往左每格翻倍（16/8/4/2/1），
 * 拨成 1 的格子加起来就是「气压档位」。
 * 三段加压（WO-10B）：连续 VALVE_STREAK 段都拉对才算恢复；每段拉对后开关弹回 0、
 * 继电器计数归零、报下一段档位。任何一段档位不符 → #BE-01，倒带后三段从头、换一组新档位。
 * 某一段拨动次数超出继电器上限（暴力试错）→ #BE-05。
 * 每一轮的目标档位由 (种子, 轮次) 决定，同一组内互不重复，防背板。
 */
import { createRng, randomInt, type EndingId, type Seed } from './gameState';

export const SWITCH_COUNT = 5;
export const SWITCH_WEIGHTS = [16, 8, 4, 2, 1] as const;
export const MIN_TARGET = 1;
export const MAX_TARGET = 31;
/** 每一段从全 0 拨到任意目标最多 5 次，留足余量但卡住无脑乱拨（按段计，拉对一段即归零）。 */
export const DEFAULT_FLIP_BUDGET = 20;
/** 连续拉对几段才算通风恢复。 */
export const VALVE_STREAK = 3;

export type SwitchBank = readonly [boolean, boolean, boolean, boolean, boolean];

export const ALL_OFF: SwitchBank = [false, false, false, false, false];

export function bankToGauge(bank: SwitchBank): number {
  return bank.reduce((sum, on, i) => sum + (on ? (SWITCH_WEIGHTS[i] ?? 0) : 0), 0);
}

export function gaugeToBank(value: number): SwitchBank {
  if (!Number.isInteger(value) || value < 0 || value > MAX_TARGET) {
    throw new RangeError(`档位必须是 0–${MAX_TARGET} 的整数：${value}`);
  }
  return SWITCH_WEIGHTS.map((w) => (value & w) !== 0) as unknown as SwitchBank;
}

/** 某一轮的目标档位（1–31，可复现）。 */
export function generateTarget(seed: Seed, round = 0): number {
  const rng = createRng(`valve|${typeof seed}:${seed}|${round}`);
  return randomInt(rng, MIN_TARGET, MAX_TARGET);
}

/** 某一轮的目标档位，避开 `avoid` 里已经出过的档位（同一组三段互不重复，可复现）。 */
export function nextTarget(seed: Seed, round: number, avoid: readonly number[] = []): number {
  const first = generateTarget(seed, round);
  if (!avoid.includes(first)) return first;
  const rng = createRng(`valve|${typeof seed}:${seed}|${round}|reroll`);
  for (let i = 0; i < 64; i++) {
    const t = randomInt(rng, MIN_TARGET, MAX_TARGET);
    if (!avoid.includes(t)) return t;
  }
  // 理论上走不到：31 个档位里最多避开 2 个。兜底按顺序找第一个没出过的。
  for (let t = MIN_TARGET; t <= MAX_TARGET; t++) if (!avoid.includes(t)) return t;
  return first;
}

export type ValveStatus = 'adjusting' | 'restored' | 'failed';

export interface ValveState {
  readonly seed: Seed;
  readonly round: number;
  readonly target: number;
  /** 本组已经拉对的档位（按段的先后）；长度即已到位的段数。 */
  readonly cleared: readonly number[];
  /** 连续拉对几段才算恢复。 */
  readonly streakGoal: number;
  readonly switches: SwitchBank;
  readonly flips: number;
  readonly flipBudget: number;
  readonly status: ValveStatus;
  readonly ending: EndingId | null;
}

export interface ValveOptions {
  round?: number;
  flipBudget?: number;
  streakGoal?: number;
}

export function createValve(seed: Seed, options: ValveOptions = {}): ValveState {
  const round = options.round ?? 0;
  const flipBudget = options.flipBudget ?? DEFAULT_FLIP_BUDGET;
  const streakGoal = options.streakGoal ?? VALVE_STREAK;
  if (!Number.isInteger(flipBudget) || flipBudget < SWITCH_COUNT) {
    throw new RangeError(`拨动上限至少为 ${SWITCH_COUNT}`);
  }
  if (!Number.isInteger(streakGoal) || streakGoal < 1 || streakGoal > MAX_TARGET) {
    throw new RangeError(`加压段数必须是 1–${MAX_TARGET} 的整数：${streakGoal}`);
  }
  return {
    seed,
    round,
    target: nextTarget(seed, round),
    cleared: [],
    streakGoal,
    switches: ALL_OFF,
    flips: 0,
    flipBudget,
    status: 'adjusting',
    ending: null,
  };
}

/** 拨动第 index 个开关（0 为最左）。超出拨动上限立即熔断。 */
export function flipSwitch(state: ValveState, index: number): ValveState {
  if (state.status !== 'adjusting') return state;
  if (!Number.isInteger(index) || index < 0 || index >= SWITCH_COUNT) {
    throw new RangeError(`没有第 ${index} 号开关`);
  }
  const switches = state.switches.map((on, i) => (i === index ? !on : on)) as unknown as SwitchBank;
  const flips = state.flips + 1;
  if (flips > state.flipBudget) {
    return { ...state, switches, flips, status: 'failed', ending: 'BE-05' };
  }
  return { ...state, switches, flips };
}

/** 直接把开关拨成某个组合（每个改变的开关计一次拨动）。 */
export function setSwitches(state: ValveState, bank: SwitchBank): ValveState {
  let next = state;
  for (let i = 0; i < SWITCH_COUNT; i++) {
    if (next.switches[i] !== bank[i]) next = flipSwitch(next, i);
  }
  return next;
}

/**
 * 拉下阀门确认这一段：
 * - 档位相符、还没满段数 → 这一段到位：开关弹回 0、继电器计数归零、报下一段的新档位；
 * - 档位相符、满段数 → 通风恢复（开关保持在最后一段的位置）；
 * - 档位不符 → 释气 #BE-01。
 */
export function pullValve(state: ValveState): ValveState {
  if (state.status !== 'adjusting') return state;
  if (bankToGauge(state.switches) !== state.target) {
    return { ...state, status: 'failed', ending: 'BE-01' };
  }
  const cleared = [...state.cleared, state.target];
  if (cleared.length >= state.streakGoal) {
    return { ...state, cleared, status: 'restored', ending: null };
  }
  const round = state.round + 1;
  return {
    ...state,
    round,
    target: nextTarget(state.seed, round, cleared),
    cleared,
    switches: ALL_OFF,
    flips: 0,
  };
}

/** 回退后的新一组：阀门泄压、三段从头、开关归零、拨动次数清零、换新档位。 */
export function retryValve(state: ValveState): ValveState {
  return createValve(state.seed, {
    round: state.round + 1,
    flipBudget: state.flipBudget,
    streakGoal: state.streakGoal,
  });
}
