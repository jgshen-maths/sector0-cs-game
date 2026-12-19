/**
 * 插队修复：逃生舱口「并脚」接法被误判为接头悬空。
 *
 * 一根导线把两只脚直接接在一起（脚接脚），再从其中一只脚接一路信号，
 * 电学上两只脚收到的是同一路电，是正确的 NOT。判定必须把导线相连的接头
 * 当作同一张网络：网络里恰好一个信号源就给网络内所有脚供电，
 * 没有信号源才算悬空，两个信号源仍算短接。
 */
import { describe, expect, it } from 'vitest';

import {
  GATE_ARITY,
  analyzeCircuit,
  applyGate,
  enumerateConditions,
  probeCircuit,
  runSafetyCheck,
  type CircuitBoard,
  type GateInstance,
  type GateType,
} from '../src/engine/circuit';
import { createRng } from '../src/engine/gameState';
import { CIRCUIT_STAGES, boardPorts } from '../src/engine/shift';

const DOOR = CIRCUIT_STAGES.blastDoor;
const ESCAPE = CIRCUIT_STAGES.escape;

type W = Array<[string, string]>;

function board(stage: typeof DOOR | typeof ESCAPE, wires: W, gates: readonly GateInstance[] = stage.gates): CircuitBoard {
  return { inputs: stage.level.inputs, outputs: [stage.level.output], gates, wires: wires.map(([a, b]) => ({ a, b })) };
}
const escape = (wires: W) => board(ESCAPE, wires);
const door = (wires: W) => board(DOOR, wires);

/** 019 的标准解法：u1 两只脚各接一根线到警报（扇出）。 */
const FANOUT: W = [
  ['in:ALARM', 'u1.in0'],
  ['in:ALARM', 'u1.in1'],
  ['in:LIFE', 'u2.in0'],
  ['u1.out', 'u2.in1'],
  ['u2.out', 'u3.in0'],
  ['u2.out', 'u3.in1'],
  ['u3.out', 'out:HATCH'],
];

/** 照守则练习台的「并脚」：先把两只脚连在一起，再接一路信号。 */
const TIED: W = [
  ['u1.in0', 'u1.in1'],
  ['in:ALARM', 'u1.in0'],
  ['in:LIFE', 'u2.in0'],
  ['u1.out', 'u2.in1'],
  ['u3.in0', 'u3.in1'],
  ['u2.out', 'u3.in0'],
  ['u3.out', 'out:HATCH'],
];

describe('逃生舱口 · 并脚接法（脚接脚）与扇出接法等价', () => {
  it('标准扇出接法通过；照练习台并脚的接法也通过', () => {
    expect(runSafetyCheck(escape(FANOUT), ESCAPE.level).status).toBe('pass');
    const r = runSafetyCheck(escape(TIED), ESCAPE.level);
    expect(r.status).toBe('pass');
    if (r.status === 'pass') expect(r.rows).toHaveLength(4);
  });

  it('常见的等价接法都通过：信号接在另一只脚、导线反着点、只并一只、链式接、u4 代替 u3、四只件的另一种拓扑', () => {
    const variants: Record<string, W> = {
      信号接在第二只脚: [
        ['u1.in1', 'u1.in0'],
        ['in:ALARM', 'u1.in1'],
        ['in:LIFE', 'u2.in0'],
        ['u1.out', 'u2.in1'],
        ['u3.in1', 'u3.in0'],
        ['u2.out', 'u3.in1'],
        ['u3.out', 'out:HATCH'],
      ],
      导线两端反着点: TIED.map(([a, b]) => [b, a] as [string, string]),
      只有第一只并脚: [
        ['u1.in0', 'u1.in1'],
        ['u1.in0', 'in:ALARM'],
        ['in:LIFE', 'u2.in0'],
        ['u1.out', 'u2.in1'],
        ['u2.out', 'u3.in0'],
        ['u2.out', 'u3.in1'],
        ['u3.out', 'out:HATCH'],
      ],
      只有第二只并脚: [
        ['in:ALARM', 'u1.in0'],
        ['in:ALARM', 'u1.in1'],
        ['in:LIFE', 'u2.in0'],
        ['u1.out', 'u2.in1'],
        ['u3.in0', 'u3.in1'],
        ['u3.in1', 'u2.out'],
        ['u3.out', 'out:HATCH'],
      ],
      // 一路信号顺着脚一只接一只地传下去
      链式接到下一只件的脚: [
        ['in:ALARM', 'u1.in0'],
        ['u1.in0', 'u1.in1'],
        ['in:LIFE', 'u2.in0'],
        ['u1.out', 'u2.in1'],
        ['u2.out', 'u3.in0'],
        ['u3.in0', 'u3.in1'],
        ['u3.out', 'out:HATCH'],
      ],
      用u4当最后一只: [
        ['u1.in0', 'u1.in1'],
        ['in:ALARM', 'u1.in0'],
        ['in:LIFE', 'u2.in0'],
        ['u1.out', 'u2.in1'],
        ['u4.in0', 'u4.in1'],
        ['u2.out', 'u4.in0'],
        ['u4.out', 'out:HATCH'],
      ],
      // u1 并脚反警报，u4 接活体与 u1，u2 并脚再翻回来接舱口
      四只件里挑三只的另一种排法: [
        ['u1.in0', 'u1.in1'],
        ['u1.in1', 'in:ALARM'],
        ['in:LIFE', 'u4.in1'],
        ['u1.out', 'u4.in0'],
        ['u2.in1', 'u2.in0'],
        ['u4.out', 'u2.in1'],
        ['out:HATCH', 'u2.out'],
      ],
      // 出电口到舱口之间隔一只脚转接：u3.out → u4.in0 → HATCH，仍是同一路电
      经一只闲脚转接到舱口: [
        ...TIED.slice(0, 6),
        ['u3.out', 'u4.in0'],
        ['u4.in0', 'out:HATCH'],
      ],
    };
    for (const [name, wires] of Object.entries(variants)) {
      expect(runSafetyCheck(escape(wires), ESCAPE.level).status, name).toBe('pass');
    }
  });

  it('真正没接上的仍判未完工：只并脚不接信号、舱口没线；只用一只件反着接仍按反着判', () => {
    const noFeed: W = TIED.filter(([a]) => a !== 'in:ALARM');
    const r = runSafetyCheck(escape(noFeed), ESCAPE.level);
    expect(r.status).toBe('incomplete');
    if (r.status === 'incomplete') expect(r.issues.map((i) => i.kind)).toContain('floating-wire');
    expect(runSafetyCheck(escape(TIED.slice(0, 6)), ESCAPE.level).status).toBe('incomplete');
    // 舱口只接到一只脚上、那只脚又没有来电
    const hatchOnPin: W = [...TIED.slice(0, 6), ['u4.in0', 'out:HATCH']];
    expect(runSafetyCheck(escape(hatchOnPin), ESCAPE.level).status).toBe('incomplete');
    // 少了最后一只并脚件：反着放行 → BE-04
    const inverted: W = [...TIED.slice(0, 4), ['u2.out', 'out:HATCH']];
    const bad = runSafetyCheck(escape(inverted), ESCAPE.level);
    expect(bad.status === 'bad-ending' && bad.ending).toBe('BE-04');
  });

  it('并在一起的两只脚各接一路不同的电 → 短接烧保险丝 #BE-05；经并脚首尾成环 → #BE-05', () => {
    const twoFeeds: W = [...TIED, ['in:LIFE', 'u1.in1']];
    const r = runSafetyCheck(escape(twoFeeds), ESCAPE.level);
    expect(r.status === 'bad-ending' && r.ending).toBe('BE-05');
    // 同一路电从两头接进同一张网：不算短接
    const sameTwice: W = [...TIED, ['in:ALARM', 'u1.in1']];
    expect(runSafetyCheck(escape(sameTwice), ESCAPE.level).status).toBe('pass');
    // 备用的 u4 出电口经过并脚又回到自己的脚上
    const loop: W = [...TIED, ['u4.in0', 'u4.in1'], ['u4.out', 'u4.in1']];
    const l = runSafetyCheck(escape(loop), ESCAPE.level);
    expect(l.status === 'bad-ending' && l.ending).toBe('BE-05');
  });

  it('闲置件上孤零零的一根脚接脚线仍记为悬空（不影响已有行为）', () => {
    const kinds = analyzeCircuit(escape([...FANOUT, ['u4.in0', 'u4.in1']])).issues.map((i) => i.kind);
    expect(kinds).toEqual(['floating-wire']);
  });
});

describe('防爆门 · 原有接法不受影响', () => {
  it('标准接法照旧通过；经脚接脚把一只脚并进另一路电 → 短接 #BE-05', () => {
    const tiedDoor: W = [
      ['in:LIFE', 's1.in0'],
      ['in:PRESSURE', 's1.in1'],
      ['in:ALARM', 'v1.in0'],
      ['s1.out', 's2.in0'],
      ['v1.out', 's2.in1'],
      ['s2.out', 'out:DOOR'],
    ];
    expect(runSafetyCheck(door(tiedDoor), DOOR.level).status).toBe('pass');
    // 从 s1.in0（活体）转一根线到 s2.in0（已由 s1 出电口供电）→ 同一张网两路电 → 短接
    const twoOnPin: W = [...tiedDoor, ['s1.in0', 's2.in0']];
    const r = runSafetyCheck(door(twoOnPin), DOOR.level);
    expect(r.status === 'bad-ending' && r.ending).toBe('BE-05');
  });
});

describe('试电（容错求值）同样认并脚', () => {
  it('并脚接法的出电口、门灯与每只脚的读数与扇出接法逐工况一致', () => {
    for (const combo of enumerateConditions(ESCAPE.level.inputs)) {
      const a = probeCircuit(escape(FANOUT), combo);
      const b = probeCircuit(escape(TIED), combo);
      expect(b.outputs).toEqual(a.outputs);
      expect(b.sources).toEqual(a.sources);
      expect(b.outputs['out:HATCH']).toBe(combo.LIFE === true && combo.ALARM === false);
      // 并在一起的那只脚（u1.in1 没有直接接信号源）也有读数
      expect(b.pins['u1.in1']).toBe(combo.ALARM);
      expect(b.pins['u3.in1']).toBe(b.sources['u2.out']);
    }
  });

  it('只并脚不接信号：两只脚与它的出电口都没有读数；短接的网整张为 null', () => {
    const p = probeCircuit(escape([['u1.in0', 'u1.in1']]), { LIFE: true, ALARM: true });
    expect(p.pins['u1.in0']).toBeNull();
    expect(p.pins['u1.in1']).toBeNull();
    expect(p.sources['u1.out']).toBeNull();
    const s = probeCircuit(escape([['u1.in0', 'u1.in1'], ['in:ALARM', 'u1.in0'], ['in:LIFE', 'u1.in1']]), {
      LIFE: true,
      ALARM: true,
    });
    expect(s.pins['u1.in0']).toBeNull();
    expect(s.sources['in:LIFE']).toBeNull();
    expect(s.sources['u1.out']).toBeNull();
  });
});

// ───────── 随机等价性：同一套「每只脚接哪路电」，用扇出或并脚链去接，判定完全一样 ─────────

function fedBoard(stage: typeof DOOR | typeof ESCAPE, feed: ReadonlyMap<string, string>): CircuitBoard {
  return board(
    stage,
    [...feed].map(([sink, src]) => [src, sink]),
  );
}

/**
 * 把同一张「接头 → 信号源」表改成并脚 / 链式接法：同一路电的各个接头随机连成一棵树，
 * 树上只有一处接到信号源，导线两端随机颠倒。
 */
function tiedBoard(stage: typeof DOOR | typeof ESCAPE, feed: ReadonlyMap<string, string>, rng: () => number): CircuitBoard {
  const groups = new Map<string, string[]>();
  for (const [sink, src] of feed) groups.set(src, [...(groups.get(src) ?? []), sink]);
  const wires: W = [];
  for (const [src, sinks] of groups) {
    const order = [...sinks].sort(() => rng() - 0.5);
    const placed: string[] = [src];
    for (const sink of order) {
      // 第一只脚必须接在信号源上之外，其余的随机挂到已接好的任意一个接头
      const anchor = placed[Math.floor(rng() * placed.length)]!;
      wires.push(rng() < 0.5 ? [anchor, sink] : [sink, anchor]);
      placed.push(sink);
    }
  }
  return board(stage, wires.sort(() => rng() - 0.5));
}

function sameVerdict(a: ReturnType<typeof runSafetyCheck>, b: ReturnType<typeof runSafetyCheck>): void {
  expect(b.status).toBe(a.status);
  if (a.status === 'bad-ending' && b.status === 'bad-ending') expect(b.ending).toBe(a.ending);
  if ('rows' in a && 'rows' in b) expect(b.rows).toEqual(a.rows);
}

describe('随机等价性：扇出与并脚链只是走线不同，判定与试电完全一致', () => {
  it('逃生舱口：随机 3000 种「每只脚接哪路电」，两种走线判定一致', () => {
    const rng = createRng('fix-tied-pins-escape');
    const sources = ['in:LIFE', 'in:ALARM', ...ESCAPE.gates.map((g) => `${g.id}.out`)];
    const sinks = boardPorts('escape').filter((p) => !p.startsWith('in:') && !p.endsWith('.out'));
    for (let n = 0; n < 3000; n++) {
      const feed = new Map<string, string>();
      for (const sink of sinks) if (rng() < 0.85) feed.set(sink, sources[Math.floor(rng() * sources.length)]!);
      const direct = runSafetyCheck(fedBoard(ESCAPE, feed), ESCAPE.level);
      const tied = runSafetyCheck(tiedBoard(ESCAPE, feed, rng), ESCAPE.level);
      sameVerdict(direct, tied);
      const combo = { LIFE: rng() < 0.5, ALARM: rng() < 0.5 };
      expect(probeCircuit(tiedBoard(ESCAPE, feed, rng), combo).outputs).toEqual(
        probeCircuit(fedBoard(ESCAPE, feed), combo).outputs,
      );
    }
    // 标准解法的每一种走线（并脚 / 链式 / 扇出随机混合，备用 u4 随便接不接）都通过
    const standard = new Map(FANOUT.map(([src, sink]) => [sink, src] as [string, string]));
    for (let n = 0; n < 500; n++) {
      const feed = new Map(standard);
      for (const pin of ['u4.in0', 'u4.in1']) if (rng() < 0.5) feed.set(pin, sources[Math.floor(rng() * 2)]!);
      expect(runSafetyCheck(tiedBoard(ESCAPE, feed, rng), ESCAPE.level).status).toBe('pass');
    }
  });

  it('防爆门：随机 3000 种接法，两种走线判定一致', () => {
    const rng = createRng('fix-tied-pins-door');
    const sources = ['in:LIFE', 'in:PRESSURE', 'in:ALARM', ...DOOR.gates.map((g) => `${g.id}.out`)];
    const sinks = boardPorts('blastDoor').filter((p) => !p.startsWith('in:') && !p.endsWith('.out'));
    for (let n = 0; n < 3000; n++) {
      const feed = new Map<string, string>();
      for (const sink of sinks) feed.set(sink, sources[Math.floor(rng() * sources.length)]!);
      sameVerdict(runSafetyCheck(fedBoard(DOOR, feed), DOOR.level), runSafetyCheck(tiedBoard(DOOR, feed, rng), DOOR.level));
    }
  });

  it('自检的逐行结果与独立求值一致（并脚接法）', () => {
    const types = new Map<string, GateType>(ESCAPE.gates.map((g) => [g.id, g.type]));
    const feed = new Map<string, string>([
      ['u1.in0', 'in:ALARM'],
      ['u1.in1', 'in:ALARM'],
      ['u2.in0', 'in:LIFE'],
      ['u2.in1', 'u1.out'],
      ['u3.in0', 'u2.out'],
      ['u3.in1', 'u2.out'],
      ['out:HATCH', 'u3.out'],
    ]);
    const val = (src: string, c: Record<string, boolean>): boolean =>
      src.startsWith('in:')
        ? c[src.slice(3)] === true
        : applyGate(
            types.get(src.slice(0, -4))!,
            Array.from({ length: GATE_ARITY[types.get(src.slice(0, -4))!] }, (_, i) => val(feed.get(`${src.slice(0, -4)}.in${i}`)!, c)),
          );
    const r = runSafetyCheck(tiedBoard(ESCAPE, feed, createRng('one')), ESCAPE.level);
    expect(r.status).toBe('pass');
    if (r.status === 'pass') for (const row of r.rows) expect(row.actual).toBe(val('u3.out', { ...row.inputs }));
  });
});
