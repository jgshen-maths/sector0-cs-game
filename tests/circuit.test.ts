import { describe, expect, it } from 'vitest';

import {
  GATE_ARITY,
  applyGate,
  enumerateConditions,
  evaluateCircuit,
  probeCircuit,
  runSafetyCheck,
  wireKey,
  type CircuitBoard,
  type GateInstance,
  type GateType,
} from '../src/engine/circuit';
import { createRng } from '../src/engine/gameState';
import { CIRCUIT_STAGES, boardPorts } from '../src/engine/shift';

const DOOR = CIRCUIT_STAGES.blastDoor;
const ESCAPE = CIRCUIT_STAGES.escape;

function doorBoard(wires: Array<[string, string]>): CircuitBoard {
  return {
    inputs: DOOR.level.inputs,
    outputs: [DOOR.level.output],
    gates: DOOR.gates,
    wires: wires.map(([a, b]) => ({ a, b })),
  };
}

function escapeBoard(wires: Array<[string, string]>, gates: readonly GateInstance[] = ESCAPE.gates): CircuitBoard {
  return {
    inputs: ESCAPE.level.inputs,
    outputs: [ESCAPE.level.output],
    gates,
    wires: wires.map(([a, b]) => ({ a, b })),
  };
}

/**
 * 测试里独立实现的求值器：每只脚、每个执行端按「接到哪个信号源」求值，
 * 有环返回 'loop'。只用于「接线 = 每个输入端恰好一路信号源」的板子。
 */
function referenceEval(
  gates: ReadonlyArray<{ id: string; type: GateType }>,
  feed: ReadonlyMap<string, string>,
  output: string,
  combo: Readonly<Record<string, boolean>>,
): boolean | 'loop' {
  const types = new Map(gates.map((g) => [g.id, g.type]));
  const val = (src: string, stack: string[]): boolean | 'loop' => {
    if (src.startsWith('in:')) return combo[src.slice(3)] === true;
    const gate = src.slice(0, -4);
    if (stack.includes(gate)) return 'loop';
    const pins: boolean[] = [];
    for (let i = 0; i < GATE_ARITY[types.get(gate)!]; i++) {
      const v = val(feed.get(`${gate}.in${i}`)!, [...stack, gate]);
      if (v === 'loop') return 'loop';
      pins.push(v);
    }
    return applyGate(types.get(gate)!, pins);
  };
  return val(feed.get(`out:${output}`)!, []);
}

/** 整块板上有没有首尾成环的元件（不管它接没接到门上，成环通电就烧）。 */
function hasLoop(gates: ReadonlyArray<{ id: string; type: GateType }>, feed: ReadonlyMap<string, string>): boolean {
  const types = new Map(gates.map((g) => [g.id, g.type]));
  const reaches = (from: string, target: string, seen: Set<string>): boolean => {
    for (let i = 0; i < GATE_ARITY[types.get(from)!]; i++) {
      const src = feed.get(`${from}.in${i}`);
      if (!src || src.startsWith('in:')) continue;
      const g = src.slice(0, -4);
      if (g === target) return true;
      if (!seen.has(g)) {
        seen.add(g);
        if (reaches(g, target, seen)) return true;
      }
    }
    return false;
  };
  return gates.some((g) => reaches(g.id, g.id, new Set()));
}

describe('配电板 · 固定元件表', () => {
  it('两段的元件清单：防爆门 2 串联 + 1 并联 + 2 反相；逃生段只有 4 只万能件', () => {
    expect(DOOR.gates.map((g) => g.type).sort()).toEqual(['AND', 'AND', 'NOT', 'NOT', 'OR']);
    expect(ESCAPE.gates.map((g) => g.type)).toEqual(['NAND', 'NAND', 'NAND', 'NAND']);
    expect(DOOR.gates.length).toBeLessThanOrEqual(DOOR.level.maxGates!);
    expect(ESCAPE.gates.length).toBeLessThanOrEqual(ESCAPE.level.maxGates!);
  });

  it('接头清单：传感器、每只脚、出电口、门；反相件只有一只脚', () => {
    const ports = boardPorts('blastDoor');
    expect(ports).toContain('in:LIFE');
    expect(ports).toContain('out:DOOR');
    expect(ports).toContain('v1.in0');
    expect(ports).not.toContain('v1.in1');
    expect(ports).toContain('s2.in1');
    expect(new Set(ports).size).toBe(ports.length);
    expect(boardPorts('escape')).toHaveLength(2 + 4 * 3 + 1);
  });
});

describe('配电板 · 防爆门（多种接法都能通关，错法各归其位）', () => {
  const STANDARD: Array<[string, string]> = [
    ['in:LIFE', 's1.in0'],
    ['in:PRESSURE', 's1.in1'],
    ['in:ALARM', 'v1.in0'],
    ['s1.out', 's2.in0'],
    ['v1.out', 's2.in1'],
    ['s2.out', 'out:DOOR'],
  ];

  it('标准接法、换嵌套顺序、导线两端反着点、「并联 + 两只反相」都通过全工况验收', () => {
    const reversed = STANDARD.map(([a, b]) => [b, a] as [string, string]);
    const nested: Array<[string, string]> = [
      ['in:ALARM', 'v2.in0'],
      ['in:PRESSURE', 's1.in0'],
      ['v2.out', 's1.in1'],
      ['in:LIFE', 's2.in1'],
      ['s1.out', 's2.in0'],
      ['s2.out', 'out:DOOR'],
    ];
    // 门 = 反相（警报 并联 反相（活体 串联 气压））
    const viaParallel: Array<[string, string]> = [
      ['in:LIFE', 's1.in0'],
      ['in:PRESSURE', 's1.in1'],
      ['s1.out', 'v1.in0'],
      ['v1.out', 'p1.in0'],
      ['in:ALARM', 'p1.in1'],
      ['p1.out', 'v2.in0'],
      ['v2.out', 'out:DOOR'],
    ];
    for (const wires of [STANDARD, reversed, nested, viaParallel]) {
      expect(runSafetyCheck(doorBoard(wires), DOOR.level).status).toBe('pass');
    }
  });

  it('漏接反相件（警报时开门）→ #BE-04；用并联件代替串联件 → #BE-03', () => {
    const noInvert = STANDARD.filter(([a]) => a !== 'in:ALARM' && a !== 'v1.out').concat([['in:ALARM', 's2.in1']]);
    const r1 = runSafetyCheck(doorBoard(noInvert), DOOR.level);
    expect(r1.status === 'bad-ending' && r1.ending).toBe('BE-04');
    const parallel: Array<[string, string]> = [
      ['in:LIFE', 'p1.in0'],
      ['in:PRESSURE', 'p1.in1'],
      ['in:ALARM', 'v1.in0'],
      ['p1.out', 's2.in0'],
      ['v1.out', 's2.in1'],
      ['s2.out', 'out:DOOR'],
    ];
    const r2 = runSafetyCheck(doorBoard(parallel), DOOR.level);
    expect(r2.status === 'bad-ending' && r2.ending).toBe('BE-03');
    if (r2.status === 'bad-ending') {
      expect(r2.rows[r2.failingRow]!.verdict).toBe('danger-open');
      expect(r2.rows).toHaveLength(8);
    }
  });

  it('两个出电口直连、一只脚吃两路电、首尾成环 → #BE-05；只接一半 → 未完工；门焊死 → sealed', () => {
    const shorts: Array<Array<[string, string]>> = [
      [...STANDARD, ['in:LIFE', 's1.out']],
      [...STANDARD, ['in:LIFE', 'v1.in0']],
      [
        ['s1.out', 's2.in0'],
        ['s2.out', 's1.in0'],
        ['in:LIFE', 's1.in1'],
        ['in:PRESSURE', 's2.in1'],
        ['s2.out', 'out:DOOR'],
      ],
    ];
    for (const wires of shorts) {
      const r = runSafetyCheck(doorBoard(wires), DOOR.level);
      expect(r.status === 'bad-ending' && r.ending, JSON.stringify(wires)).toBe('BE-05');
    }
    expect(runSafetyCheck(doorBoard(STANDARD.slice(0, 3)), DOOR.level).status).toBe('incomplete');
    const sealed: Array<[string, string]> = [
      ['in:ALARM', 's1.in0'],
      ['in:ALARM', 'v1.in0'],
      ['v1.out', 's1.in1'],
      ['s1.out', 'out:DOOR'],
    ];
    expect(runSafetyCheck(doorBoard(sealed), DOOR.level).status).toBe('sealed');
  });

  it('随机抽 3000 种接法：判定与独立求值器一致，从不抛错', () => {
    const rng = createRng('wo04-door-fuzz');
    const sources = ['in:LIFE', 'in:PRESSURE', 'in:ALARM', ...DOOR.gates.map((g) => `${g.id}.out`)];
    const sinks = boardPorts('blastDoor').filter((p) => !p.startsWith('in:') && !p.endsWith('.out'));
    for (let n = 0; n < 3000; n++) {
      const feed = new Map<string, string>();
      for (const sink of sinks) feed.set(sink, sources[Math.floor(rng() * sources.length)]!);
      const board = doorBoard([...feed].map(([sink, src]) => [src, sink]));
      const result = runSafetyCheck(board, DOOR.level);
      const outs = enumerateConditions(DOOR.level.inputs).map((c) => referenceEval(DOOR.gates, feed, 'DOOR', c));
      if (hasLoop(DOOR.gates, feed)) {
        expect(result.status === 'bad-ending' && result.ending).toBe('BE-05');
        continue;
      }
      const combos = enumerateConditions(DOOR.level.inputs);
      const safe = combos.map((c) => c.LIFE === true && c.PRESSURE === true && c.ALARM === false);
      const dangerOpen = outs.some((o, i) => o === true && !safe[i]);
      const safeBlocked = outs.some((o, i) => o === false && safe[i]);
      if (dangerOpen) expect(result.status).toBe('bad-ending');
      else if (safeBlocked) expect(result.status).toBe('sealed');
      else expect(result.status).toBe('pass');
    }
  });
});

describe('配电板 · 逃生舱口（只用万能件，判定看行为不看连线）', () => {
  it('穷举：3 只万能件的每只脚与舱口任选一路，78125 种接法中判通关的恰是「活体在线 且 无警报」，且至少有一种（无死解、无假解）', () => {
    const gates = ESCAPE.gates.slice(0, 3);
    const sources = ['in:LIFE', 'in:ALARM', 'u1.out', 'u2.out', 'u3.out'];
    const sinks = ['u1.in0', 'u1.in1', 'u2.in0', 'u2.in1', 'u3.in0', 'u3.in1', 'out:HATCH'];
    const combos = enumerateConditions(ESCAPE.level.inputs);
    const target = combos.map((c) => c.LIFE === true && c.ALARM === false);
    let passes = 0;
    let loops = 0;
    const total = sources.length ** sinks.length;
    for (let code = 0; code < total; code++) {
      const feed = new Map<string, string>();
      let rest = code;
      for (const sink of sinks) {
        feed.set(sink, sources[rest % sources.length]!);
        rest = Math.floor(rest / sources.length);
      }
      const board = escapeBoard(
        [...feed].map(([sink, src]) => [src, sink]),
        gates,
      );
      const result = runSafetyCheck(board, ESCAPE.level);
      const outs = combos.map((c) => referenceEval(gates, feed, 'HATCH', c));
      if (hasLoop(gates, feed)) {
        loops++;
        expect(result.status === 'bad-ending' && result.ending).toBe('BE-05');
        continue;
      }
      const equal = outs.every((o, i) => o === target[i]);
      expect(result.status === 'pass', `code ${code}`).toBe(equal);
      if (equal) passes++;
    }
    expect(passes).toBeGreaterThan(0);
    expect(loops).toBeGreaterThan(0);
  });

  it('019 的提示：两只脚并在一起当反相用，三只万能件接通；四只的另一种接法也通过', () => {
    const three: Array<[string, string]> = [
      ['in:ALARM', 'u1.in0'],
      ['in:ALARM', 'u1.in1'],
      ['in:LIFE', 'u2.in0'],
      ['u1.out', 'u2.in1'],
      ['u2.out', 'u3.in0'],
      ['u2.out', 'u3.in1'],
      ['u3.out', 'out:HATCH'],
    ];
    expect(runSafetyCheck(escapeBoard(three), ESCAPE.level).status).toBe('pass');
    const four: Array<[string, string]> = [
      ['in:ALARM', 'u1.in0'],
      ['in:ALARM', 'u1.in1'],
      ['in:LIFE', 'u2.in0'],
      ['u1.out', 'u2.in1'],
      ['in:LIFE', 'u4.in0'],
      ['u1.out', 'u4.in1'],
      ['u2.out', 'u3.in0'],
      ['u4.out', 'u3.in1'],
      ['u3.out', 'out:HATCH'],
    ];
    expect(runSafetyCheck(escapeBoard(four), ESCAPE.level).status).toBe('pass');
    // 少了最后一只「两脚并在一起」→ 反着来
    const inverted = three.filter(([, b]) => !b.startsWith('u3') && b !== 'out:HATCH').concat([['u2.out', 'out:HATCH']]);
    const r = runSafetyCheck(escapeBoard(inverted), ESCAPE.level);
    expect(r.status === 'bad-ending' && r.ending).toBe('BE-04');
  });
});

describe('手动试电（容错求值）', () => {
  it('完整电路：与 evaluateCircuit 逐工况一致，出电口也给出读数', () => {
    const board = doorBoard([
      ['in:LIFE', 's1.in0'],
      ['in:PRESSURE', 's1.in1'],
      ['in:ALARM', 'v1.in0'],
      ['s1.out', 's2.in0'],
      ['v1.out', 's2.in1'],
      ['s2.out', 'out:DOOR'],
    ]);
    for (const combo of enumerateConditions(DOOR.level.inputs)) {
      const p = probeCircuit(board, combo);
      expect(p.outputs['out:DOOR']).toBe(evaluateCircuit(board, combo).DOOR);
      expect(p.sources['v1.out']).toBe(!combo.ALARM);
      expect(p.sources['in:LIFE']).toBe(combo.LIFE);
    }
  });

  it('没接完：悬空的元件与门为 null；空板也不抛错', () => {
    const half = probeCircuit(doorBoard([['in:LIFE', 's1.in0']]), { LIFE: true, PRESSURE: true, ALARM: false });
    expect(half.sources['s1.out']).toBeNull();
    expect(half.outputs['out:DOOR']).toBeNull();
    expect(half.sources['in:LIFE']).toBe(true);
    const empty = probeCircuit(doorBoard([]), {});
    expect(empty.outputs['out:DOOR']).toBeNull();
    expect(empty.sources['in:ALARM']).toBe(false);
  });

  it('短接与成环处为 null，不抛错；反相件单脚接通即有读数', () => {
    const shorted = probeCircuit(doorBoard([['in:LIFE', 'in:ALARM']]), { LIFE: true });
    expect(shorted.sources['in:LIFE']).toBeNull();
    expect(shorted.sources['in:ALARM']).toBeNull();
    expect(shorted.sources['in:PRESSURE']).toBe(false);
    const loop = probeCircuit(
      doorBoard([
        ['v1.out', 'v2.in0'],
        ['v2.out', 'v1.in0'],
        ['v1.out', 'out:DOOR'],
      ]),
      {},
    );
    expect(loop.sources['v1.out']).toBeNull();
    expect(loop.sources['v2.out']).toBeNull();
    expect(loop.outputs['out:DOOR']).toBeNull();
    const one = probeCircuit(doorBoard([['in:ALARM', 'v1.in0']]), { ALARM: false });
    expect(one.sources['v1.out']).toBe(true);
  });

  it('导线键与两端顺序无关', () => {
    expect(wireKey('in:LIFE', 's1.in0')).toBe(wireKey('s1.in0', 'in:LIFE'));
    expect(wireKey('a', 'b')).not.toBe(wireKey('a', 'c'));
  });
});
