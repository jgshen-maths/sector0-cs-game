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
import {
  LEVEL_BLAST_DOOR,
  LEVEL_ESCAPE_UNIVERSAL,
  analyzeCircuit,
  isSourcePort,
  probeCircuit,
  runSafetyCheck,
  wireKey,
  type CircuitBoard,
  type CircuitLevel,
  type CircuitNet,
  type GateInstance,
  type ProbeResult,
  type SelfCheckResult,
  type Wire,
} from './circuit';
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

export type ShiftBay = 'valve' | 'assistant' | 'circuit';

export interface AssistantState {
  readonly round: number;
  readonly scenario: Scenario;
  readonly status: 'listening' | 'refuted';
  readonly refutedLine: string | null;
  readonly rules: readonly DutyRule['id'][];
}

/** 配电板的两段：防爆门 → （主门件烧毁）→ 逃生舱口。 */
export type CircuitStage = 'blastDoor' | 'escape';

export interface CircuitStageDef {
  readonly id: CircuitStage;
  readonly level: CircuitLevel;
  /** 固定插在板上的元件（含干扰件），玩家只连线。 */
  readonly gates: readonly GateInstance[];
}

/**
 * 两段固定元件表。防爆门：标准接法只要 2 只 AND + 1 只 NOT，
 * 「OR + 2 只 NOT」的接法也成立；逃生舱口只剩 NAND。
 */
export const CIRCUIT_STAGES: Readonly<Record<CircuitStage, CircuitStageDef>> = {
  blastDoor: {
    id: 'blastDoor',
    level: LEVEL_BLAST_DOOR,
    gates: [
      { id: 's1', type: 'AND' },
      { id: 's2', type: 'AND' },
      { id: 'p1', type: 'OR' },
      { id: 'v1', type: 'NOT' },
      { id: 'v2', type: 'NOT' },
    ],
  },
  escape: {
    id: 'escape',
    level: LEVEL_ESCAPE_UNIVERSAL,
    gates: [
      { id: 'u1', type: 'NAND' },
      { id: 'u2', type: 'NAND' },
      { id: 'u3', type: 'NAND' },
      { id: 'u4', type: 'NAND' },
    ],
  },
};

/** 一块板上最多的导线数（防止连点刷线）。 */
export const MAX_WIRES = 24;

export interface CircuitBayState {
  readonly stage: CircuitStage;
  readonly wires: readonly Wire[];
  /** 手动试电拨钮：传感器名 → 是否当作来电。不算验收。 */
  readonly probe: Readonly<Record<string, boolean>>;
  /** 最近一次自检的结果（含出事的那次），回退后仍保留，供玩家对照改线。 */
  readonly lastCheck: CircuitCheckRecord | null;
}

export interface CircuitCheckRecord {
  /** 这次自检验的是哪一段（防爆门验收通过后，逃生段开工时仍显示它）。 */
  readonly stage: CircuitStage;
  readonly result: SelfCheckResult;
}

/** 正在冒火花（短接）或首尾成环的导线，按 wireKey 列出，供 UI 在拉杆前预警。 */
export interface CircuitFaults {
  readonly short: readonly string[];
  readonly loop: readonly string[];
}

export interface ShiftState {
  readonly game: GameState;
  readonly valve: ValveState;
  readonly assistant: AssistantState;
  readonly circuit: CircuitBayState;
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
    circuit: newCircuit('blastDoor'),
    culprit: null,
  };
}

function newCircuit(stage: CircuitStage): CircuitBayState {
  const probe = Object.fromEntries(CIRCUIT_STAGES[stage].level.inputs.map((n) => [n, false]));
  return { stage, wires: [], probe, lastCheck: null };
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
  // 这一段到位，还没满段数：开关已弹回 0，报下一段（WO-10B 三段加压）
  if (valve.status === 'adjusting') return { ...s, valve };
  return fail({ ...s, valve }, valve.ending ?? 'BE-01', 'valve', now);
}

/** 三段加压的进度：已到位几段、一共几段、上一段到位时的档位（还没有则为 null）。 */
export interface ValveProgress {
  readonly done: number;
  readonly goal: number;
  readonly last: number | null;
}

export function valveProgress(s: ShiftState): ValveProgress {
  const { cleared, streakGoal } = s.valve;
  return { done: cleared.length, goal: streakGoal, last: cleared.length ? cleared[cleared.length - 1]! : null };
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

// ─────────────── 谜题三 · 防爆门与逃生电路 ───────────────

/** 伪声助手被驳回后，配电板上电。 */
export function isBoardPowered(s: ShiftState): boolean {
  return s.game.solved.assistant;
}

export function canWire(s: ShiftState): boolean {
  return idle(s) && isBoardPowered(s) && !s.game.solved.escape;
}

export function circuitStage(s: ShiftState): CircuitStageDef {
  return CIRCUIT_STAGES[s.circuit.stage];
}

/** 当前这一段的电路板（固定元件 + 玩家接的导线）。 */
export function circuitBoard(s: ShiftState): CircuitBoard {
  const def = circuitStage(s);
  return { inputs: def.level.inputs, outputs: [def.level.output], gates: def.gates, wires: s.circuit.wires };
}

/** 本段板上全部合法接头：传感器、门、每只元件的脚与出电口。 */
export function boardPorts(stage: CircuitStage): string[] {
  const def = CIRCUIT_STAGES[stage];
  const ports = def.level.inputs.map((n) => `in:${n}`);
  for (const g of def.gates) {
    ports.push(`${g.id}.in0`);
    if (g.type !== 'NOT') ports.push(`${g.id}.in1`);
    ports.push(`${g.id}.out`);
  }
  ports.push(`out:${def.level.output}`);
  return ports;
}

/** 接线：两个接头之间没有线就接上，已有线就拆掉。非法接头、同一个接头、线太多时不动。 */
export function shiftWire(s: ShiftState, a: string, b: string): ShiftState {
  if (!canWire(s) || a === b) return s;
  const ports = boardPorts(s.circuit.stage);
  if (!ports.includes(a) || !ports.includes(b)) return s;
  const key = wireKey(a, b);
  const has = s.circuit.wires.some((w) => wireKey(w.a, w.b) === key);
  if (!has && s.circuit.wires.length >= MAX_WIRES) return s;
  const wires = has ? s.circuit.wires.filter((w) => wireKey(w.a, w.b) !== key) : [...s.circuit.wires, { a, b }];
  return { ...s, circuit: { ...s.circuit, wires } };
}

/** 手动试电：拨动某个传感器的试电钮。 */
export function shiftProbe(s: ShiftState, input: string): ShiftState {
  if (!canWire(s) || !(input in s.circuit.probe)) return s;
  return { ...s, circuit: { ...s.circuit, probe: { ...s.circuit.probe, [input]: !s.circuit.probe[input] } } };
}

/** 按试电钮的状态容错求值（导线发光、门灯）。 */
export function circuitProbe(s: ShiftState): ProbeResult {
  return probeCircuit(circuitBoard(s), s.circuit.probe);
}

/**
 * 在一张网内的导线上，从 from 出发走到每个目标接头，返回沿途经过的导线（wireKey）。
 * 网里有多条路时取最短的一条。
 */
function netPathWires(net: CircuitNet, wires: readonly Wire[], from: string, targets: readonly string[]): string[] {
  const inNet = new Set(net.ports);
  const adj = new Map<string, Array<[string, string]>>();
  for (const w of wires) {
    if (w.a === w.b || !inNet.has(w.a) || !inNet.has(w.b)) continue;
    const key = wireKey(w.a, w.b);
    adj.set(w.a, [...(adj.get(w.a) ?? []), [w.b, key]]);
    adj.set(w.b, [...(adj.get(w.b) ?? []), [w.a, key]]);
  }
  const via = new Map<string, [string, string]>([[from, [from, '']]]);
  const queue = [from];
  while (queue.length > 0) {
    const at = queue.shift()!;
    for (const [to, key] of adj.get(at) ?? []) {
      if (via.has(to)) continue;
      via.set(to, [at, key]);
      queue.push(to);
    }
  }
  const out = new Set<string>();
  for (const t of targets) {
    for (let cur = t; cur !== from && via.has(cur); ) {
      const [prev, key] = via.get(cur)!;
      out.add(key);
      cur = prev;
    }
  }
  return [...out];
}

/**
 * 拉杆之前就能看见的隐患：短接的导线、成环的导线。导线按所在网络判定：
 * - 短接：同一张网里两路信号源之间那一路上的线冒火花（含中间的脚接脚并脚线）；
 * - 成环：环上元件的出电口 → 环上元件的脚这一路上的线。
 */
export function circuitFaults(s: ShiftState): CircuitFaults {
  const analysis = analyzeCircuit(circuitBoard(s));
  const loopGates = new Set<string>();
  for (const issue of analysis.issues) if (issue.kind === 'cycle') for (const g of issue.gates) loopGates.add(g);
  const gateOf = (port: string) => (port.includes('.') ? port.slice(0, port.lastIndexOf('.')) : null);
  const wires = s.circuit.wires;
  const shortWires = new Set<string>();
  const loopWires = new Set<string>();
  for (const w of wires) if (isSourcePort(w.a) && isSourcePort(w.b)) shortWires.add(wireKey(w.a, w.b));
  for (const net of analysis.nets) {
    if (net.sources.length > 1) {
      for (const k of netPathWires(net, wires, net.sources[0]!, net.sources.slice(1))) shortWires.add(k);
      continue;
    }
    const src = net.sources[0];
    if (!src || !src.endsWith('.out') || !loopGates.has(gateOf(src)!)) continue;
    const targets = net.sinks.filter((p) => !p.startsWith('out:') && loopGates.has(gateOf(p)!));
    for (const k of netPathWires(net, wires, src, targets)) loopWires.add(k);
  }
  const short: string[] = [];
  const loop: string[] = [];
  for (const w of wires) {
    const key = wireKey(w.a, w.b);
    if (shortWires.has(key)) short.push(key);
    else if (loopWires.has(key)) loop.push(key);
  }
  return { short, loop };
}

/** 自检预览：与拉杆提交用同一个判定，供 UI 先播逐行扫描。 */
export function previewSelfCheck(s: ShiftState): SelfCheckResult {
  return runSafetyCheck(circuitBoard(s), circuitStage(s).level);
}

/**
 * 拉下红色自检拉杆：
 * - 通过：防爆门段 → 记完成、主门件烧毁、换逃生段新板；逃生段 → 记完成（第一夜收工）。
 * - 危险工况放行 / 短接成环：盖章，出事工位为配电板，导线与验收表保留。
 * - 门焊死 / 没接完：不盖章，只记下结论。
 */
export function shiftSelfCheck(s: ShiftState, now = 0): ShiftState {
  if (!canWire(s)) return s;
  const result = previewSelfCheck(s);
  if (result.status === 'pass') {
    if (s.circuit.stage === 'blastDoor') {
      const lastCheck = { stage: 'blastDoor' as const, result };
      return { ...s, game: markSolved(s.game, 'blastDoor'), circuit: { ...newCircuit('escape'), lastCheck } };
    }
    return { ...s, game: markSolved(s.game, 'escape'), circuit: { ...s.circuit, lastCheck: { stage: 'escape', result } } };
  }
  const next = { ...s, circuit: { ...s.circuit, lastCheck: { stage: s.circuit.stage, result } } };
  return result.status === 'bad-ending' ? fail(next, result.ending, 'circuit', now) : next;
}

// ─────────────── 时间与回退 ───────────────

/** 氧气流逝；归零触发 #BE-06（不归咎任何工位）。 */
export function shiftTick(s: ShiftState, elapsedMs: number, now = 0): ShiftState {
  const game = advanceTime(s.game, elapsedMs, now);
  if (game === s.game) return s;
  return { ...s, game, culprit: game.activeEnding && !s.game.activeEnding ? null : s.culprit };
}

/**
 * 回退：清掉演出，只重置出事的工位（阀门换新目标、日志换一份），其余进度保留。
 * 配电板出事时导线与验收表原样保留：回到拉杆之前，而不是开工之前。
 */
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
