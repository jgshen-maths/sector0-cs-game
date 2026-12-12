/**
 * 谜题一 · 通风阀恢复（纯逻辑）。
 *
 * 5 个物理拨动开关，刻度自左向右 16/8/4/2/1，亮起刻度之和为「气压档位」。
 * 拉下阀门时档位不符 → #BE-01；拨动次数超出继电器上限（暴力试错）→ #BE-05。
 * 每一轮的目标档位由 (种子, 轮次) 决定，错码重开即换新目标，防背板。
 */
import { createRng, randomInt, type EndingId, type Seed } from './gameState';

export const SWITCH_COUNT = 5;
export const SWITCH_WEIGHTS = [16, 8, 4, 2, 1] as const;
export const MIN_TARGET = 1;
export const MAX_TARGET = 31;
/** 从全灭拨到任意目标最多 5 次，留足余量但卡住无脑乱拨。 */
export const DEFAULT_FLIP_BUDGET = 20;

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

export type ValveStatus = 'adjusting' | 'restored' | 'failed';

export interface ValveState {
  readonly seed: Seed;
  readonly round: number;
  readonly target: number;
  readonly switches: SwitchBank;
  readonly flips: number;
  readonly flipBudget: number;
  readonly status: ValveStatus;
  readonly ending: EndingId | null;
}

export interface ValveOptions {
  round?: number;
  flipBudget?: number;
}

export function createValve(seed: Seed, options: ValveOptions = {}): ValveState {
  const round = options.round ?? 0;
  const flipBudget = options.flipBudget ?? DEFAULT_FLIP_BUDGET;
  if (!Number.isInteger(flipBudget) || flipBudget < SWITCH_COUNT) {
    throw new RangeError(`拨动上限至少为 ${SWITCH_COUNT}`);
  }
  return {
    seed,
    round,
    target: generateTarget(seed, round),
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

/** 拉下阀门：档位相符即恢复，否则释气。 */
export function pullValve(state: ValveState): ValveState {
  if (state.status !== 'adjusting') return state;
  if (bankToGauge(state.switches) === state.target) {
    return { ...state, status: 'restored', ending: null };
  }
  return { ...state, status: 'failed', ending: 'BE-01' };
}

/** 回退后的新一轮：开关归零、拨动次数清零、换一个目标档位。 */
export function retryValve(state: ValveState): ValveState {
  return createValve(state.seed, { round: state.round + 1, flipBudget: state.flipBudget });
}
