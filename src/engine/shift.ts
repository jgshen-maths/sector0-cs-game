/**
 * 第一夜值班流程（纯逻辑，不触碰 DOM）。
 *
 * 把谜题一（通风阀）、谜题二（伪声助手）、氧气倒计时与坏结局回退串成一个状态机：
 * - 通风阀恢复之后，监控回路才上电，助手才开始说话；
 * - 任一坏结局演出期间，所有操作都是空操作；
 * - 回退只重置出事的那个工位，已完成的进度原样保留。
 */
import {
  bankToGauge,
  createValve,
  flipSwitch,
  pullValve,
  retryValve,
  type ValveOptions,
  type ValveState,
} from './binaryValve';
import { generateScenario, presentEvidence, trustAssistant, type DutyRule, type Scenario } from './contradiction';
import {
  advanceTime,
  markSolved,
  rewind,
  shouldAutoRewind,
  triggerEnding,
  type EndingId,
  type GameState,
  type Seed,
} from './gameState';

export type ShiftBay = 'valve' | 'assistant';

export interface AssistantState {
  readonly round: number;
  readonly scenario: Scenario;
  readonly status: 'listening' | 'refuted';
  readonly refutedLine: string | null;
  readonly rules: readonly DutyRule['id'][];
}

export interface ShiftState {
  readonly game: GameState;
  readonly valve: ValveState;
  readonly assistant: AssistantState;
  /** 当前演出中的坏结局是哪个工位引起的（氧尽为 null），回退时只重置它。 */
  readonly culprit: ShiftBay | null;
}

/** 每一轮助手场景的种子：同一局内可复现，误举证后换一份。 */
export function assistantSeed(seed: Seed, round: number): string {
  return `${typeof seed}:${seed}|assistant-round-${round}`;
}

function newAssistant(seed: Seed, round: number): AssistantState {
  return {
    round,
    scenario: generateScenario(assistantSeed(seed, round)),
    status: 'listening',
    refutedLine: null,
    rules: [],
  };
}

export function createShift(game: GameState, valveOptions: ValveOptions = {}): ShiftState {
  return {
    game,
    valve: createValve(game.seed, valveOptions),
    assistant: newAssistant(game.seed, 0),
    culprit: null,
  };
}

function idle(s: ShiftState): boolean {
  return s.game.activeEnding === null;
}

function fail(s: ShiftState, ending: EndingId, culprit: ShiftBay | null, now: number): ShiftState {
  return { ...s, game: triggerEnding(s.game, ending, now), culprit };
}

// ─────────────── 谜题一 · 通风阀 ───────────────

export function canFlip(s: ShiftState): boolean {
  return idle(s) && s.valve.status === 'adjusting';
}

export function shiftFlip(s: ShiftState, index: number, now = 0): ShiftState {
  if (!canFlip(s)) return s;
  const valve = flipSwitch(s.valve, index);
  const next = { ...s, valve };
  return valve.ending ? fail(next, valve.ending, 'valve', now) : next;
}

/** 一个刻度都没亮时拉杆锁住：目标档位至少为 1，全灭必错，这只会是手滑。 */
export function canPull(s: ShiftState): boolean {
  return canFlip(s) && bankToGauge(s.valve.switches) > 0;
}

export function shiftPull(s: ShiftState, now = 0): ShiftState {
  if (!canPull(s)) return s;
  const valve = pullValve(s.valve);
  if (valve.status === 'restored') return { ...s, valve, game: markSolved(s.game, 'valve') };
  return fail({ ...s, valve }, valve.ending ?? 'BE-01', 'valve', now);
}

/** 阀门恢复后回报的实际档位。 */
export function valveReadback(s: ShiftState): number | null {
  return s.valve.status === 'restored' ? bankToGauge(s.valve.switches) : null;
}

// ─────────────── 谜题二 · 伪声助手 ───────────────

/** 通风恢复 → 监控回路上电。 */
export function isMonitorPowered(s: ShiftState): boolean {
  return s.game.solved.valve;
}

export function canEngageAssistant(s: ShiftState): boolean {
  return idle(s) && isMonitorPowered(s) && s.assistant.status === 'listening';
}

export function shiftPresent(s: ShiftState, lineId: string, now = 0): ShiftState {
  if (!canEngageAssistant(s)) return s;
  const result = presentEvidence(s.assistant.scenario, lineId);
  if (result.verdict === 'refuted') {
    return {
      ...s,
      game: markSolved(s.game, 'assistant'),
      assistant: { ...s.assistant, status: 'refuted', refutedLine: lineId, rules: result.rules },
    };
  }
  return fail(s, result.ending, 'assistant', now);
}

export function shiftTrust(s: ShiftState, now = 0): ShiftState {
  if (!canEngageAssistant(s)) return s;
  return fail(s, trustAssistant().ending, 'assistant', now);
}

// ─────────────── 时间与回退 ───────────────

/** 氧气流逝；归零触发 #BE-06（不归咎任何工位）。 */
export function shiftTick(s: ShiftState, elapsedMs: number, now = 0): ShiftState {
  const game = advanceTime(s.game, elapsedMs, now);
  if (game === s.game) return s;
  return { ...s, game, culprit: game.activeEnding && !s.game.activeEnding ? null : s.culprit };
}

/** 回退：清掉演出，只重置出事的工位（阀门换新目标、日志换一份），其余进度保留。 */
export function shiftRewind(s: ShiftState): ShiftState {
  if (!s.game.activeEnding) return s;
  const game = rewind(s.game);
  if (s.culprit === 'valve') return { ...s, game, valve: retryValve(s.valve), culprit: null };
  if (s.culprit === 'assistant') {
    return { ...s, game, assistant: newAssistant(s.game.seed, s.assistant.round + 1), culprit: null };
  }
  return { ...s, game, culprit: null };
}

export function shiftAutoRewind(s: ShiftState, now: number): ShiftState {
  return shouldAutoRewind(s.game, now) ? shiftRewind(s) : s;
}
