import { describe, expect, it } from 'vitest';

import {
  ALL_OFF,
  DEFAULT_FLIP_BUDGET,
  MAX_TARGET,
  MIN_TARGET,
  SWITCH_COUNT,
  bankToGauge,
  createValve,
  flipSwitch,
  gaugeToBank,
  generateTarget,
  pullValve,
  retryValve,
  setSwitches,
  type ValveState,
} from '../src/engine/binaryValve';
import {
  DUTY_RULES,
  SCENARIO_LINE_COUNT,
  findContradictions,
  generateScenario,
  presentEvidence,
  renderLine,
  trustAssistant,
  validateScenario,
  violatedRules,
  type LogLine,
} from '../src/engine/contradiction';
import {
  LEVEL_BLAST_DOOR,
  LEVEL_ESCAPE_UNIVERSAL,
  analyzeCircuit,
  applyGate,
  checkUniversalEquivalent,
  classifyBehavior,
  enumerateConditions,
  evaluateCircuit,
  isSafeCondition,
  runSafetyCheck,
  type CircuitBoard,
  type CircuitLevel,
  type GateInstance,
  type Wire,
} from '../src/engine/circuit';
import {
  BAD_ENDING_DURATION_MS,
  DICTIONARY,
  ENDING_IDS,
  NIGHT1_PUZZLES,
  TEXT_KEYS,
  advanceTime,
  archiveBadge,
  createGame,
  createRng,
  endingTitleKey,
  isNightCleared,
  isPlayTextKey,
  markSolved,
  resolveText,
  rewind,
  setSkin,
  shouldAutoRewind,
  triggerEnding,
  type Locale,
  type Skin,
} from '../src/engine/gameState';

// ─────────────────────────── 共用工具 ───────────────────────────

/** 游玩正文禁止出现的计算机术语（复盘档案除外）。 */
const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;

function containsCsTerm(text: string): boolean {
  return BANNED_CASE_INSENSITIVE.test(text) || BANNED_CASE_SENSITIVE.test(text);
}

const CONTEXTS: Array<{ locale: Locale; skin: Skin }> = [
  { locale: 'zh-CN', skin: 'night-shift' },
  { locale: 'zh-CN', skin: 'museum' },
  { locale: 'en', skin: 'night-shift' },
  { locale: 'en', skin: 'museum' },
];

function board(inputs: string[], outputs: string[], gates: GateInstance[], wires: Array<[string, string]>): CircuitBoard {
  return { inputs, outputs, gates, wires: wires.map(([a, b]) => ({ a, b })) };
}

const door = (gates: GateInstance[], wires: Array<[string, string]>) =>
  board(['LIFE', 'PRESSURE', 'ALARM'], ['DOOR'], gates, wires);
const hatch = (gates: GateInstance[], wires: Array<[string, string]>) => board(['LIFE', 'ALARM'], ['HATCH'], gates, wires);

// ═════════════════════════ 谜题一 · 通风阀 ═════════════════════════

describe('谜题一 · 通风阀（5 位拨动开关）', () => {
  it('32 种开关组合与档位 0–31 一一对应', () => {
    const seen = new Set<string>();
    for (let v = 0; v <= 31; v++) {
      const bank = gaugeToBank(v);
      expect(bank).toHaveLength(SWITCH_COUNT);
      expect(bankToGauge(bank)).toBe(v);
      seen.add(bank.map((b) => (b ? 1 : 0)).join(''));
    }
    expect(seen.size).toBe(32);
    expect(() => gaugeToBank(32)).toThrow();
    expect(() => gaugeToBank(-1)).toThrow();
    expect(() => gaugeToBank(2.5)).toThrow();
  });

  it('穷举：每个目标档位下 32 种组合，恰好 1 种让这一段到位、其余 31 种全部触发 #BE-01', () => {
    for (let target = MIN_TARGET; target <= MAX_TARGET; target++) {
      let restored = 0;
      for (let v = 0; v <= 31; v++) {
        const start: ValveState = { ...createValve('exhaustive'), target };
        const result = pullValve(setSwitches(start, gaugeToBank(v)));
        if (v === target) {
          // WO-10B 三段加压：拉对一段即这一段到位（还没满三段，阀门仍在调整中）
          expect(result.status).toBe('adjusting');
          expect(result.cleared).toEqual([target]);
          expect(result.ending).toBeNull();
          restored++;
        } else {
          expect(result.status).toBe('failed');
          expect(result.ending).toBe('BE-01');
        }
      }
      expect(restored).toBe(1);
    }
  });

  it('种子可复现，目标档位落在 1–31，且大量种子覆盖全部 31 个档位（防背板）', () => {
    const hit = new Set<number>();
    for (let s = 0; s < 600; s++) {
      const t = generateTarget(s);
      expect(t).toBe(generateTarget(s));
      expect(t).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(t).toBeLessThanOrEqual(MAX_TARGET);
      hit.add(t);
    }
    expect(hit.size).toBe(31);
    expect(generateTarget('夜班-A')).toBe(generateTarget('夜班-A'));
    // 数字种子与同形字符串种子互不相同的命名空间
    const differ = Array.from({ length: 50 }, (_, s) => generateTarget(s) !== generateTarget(String(s)));
    expect(differ.some(Boolean)).toBe(true);
  });

  it('错码回退后换新一轮目标，轮次序列可复现', () => {
    let v = createValve(42);
    const targets = [v.target];
    for (let i = 0; i < 10; i++) {
      v = retryValve(pullValve(setSwitches(v, gaugeToBank(v.target === 31 ? 30 : v.target + 1))));
      expect(v.round).toBe(i + 1);
      expect(v.switches).toEqual(ALL_OFF);
      expect(v.flips).toBe(0);
      expect(v.status).toBe('adjusting');
      targets.push(v.target);
    }
    expect(new Set(targets).size).toBeGreaterThan(1);
    expect(targets).toEqual(Array.from({ length: 11 }, (_, r) => generateTarget(42, r)));
  });

  it('任意目标最多 5 次拨动即可到达，远低于拨动上限', () => {
    for (let t = MIN_TARGET; t <= MAX_TARGET; t++) {
      const v = setSwitches({ ...createValve(1), target: t }, gaugeToBank(t));
      expect(v.flips).toBeLessThanOrEqual(SWITCH_COUNT);
      expect(pullValve(v).cleared).toEqual([t]);
    }
  });

  it('暴力试错：拨动超过上限立即 #BE-05，之后操作无效', () => {
    let v = createValve(7);
    for (let i = 0; i < DEFAULT_FLIP_BUDGET; i++) {
      v = flipSwitch(v, i % SWITCH_COUNT);
      expect(v.status).toBe('adjusting');
    }
    v = flipSwitch(v, 0);
    expect(v.status).toBe('failed');
    expect(v.ending).toBe('BE-05');
    expect(flipSwitch(v, 1)).toBe(v);
    expect(pullValve(v)).toBe(v);
    expect(() => flipSwitch(createValve(7), 5)).toThrow();
    expect(() => createValve(7, { flipBudget: 3 })).toThrow();
  });
});

// ═════════════════════════ 谜题二 · 伪声助手 ═════════════════════════

describe('谜题二 · 拆穿伪声助手（监控日志举证）', () => {
  const line = (zone: LogLine['zone'], reading: LogLine['reading']): LogLine => ({ id: 'T', clock: '02:00:00', zone, reading });

  it('守则条款规则化判定：只有隔离门外的异常读数构成矛盾', () => {
    expect(violatedRules(line('door', { kind: 'temp', celsius: -12 }))).toEqual(['R-03']);
    expect(violatedRules(line('door', { kind: 'temp', celsius: 41 }))).toEqual(['R-03']);
    expect(violatedRules(line('door', { kind: 'temp', celsius: 36.5 }))).toEqual([]);
    expect(violatedRules(line('door', { kind: 'temp', celsius: 30 }))).toEqual([]);
    expect(violatedRules(line('door', { kind: 'temp', celsius: 40 }))).toEqual([]);
    expect(violatedRules(line('vent', { kind: 'temp', celsius: -12 }))).toEqual([]);
    expect(violatedRules(line('door', { kind: 'infrared', online: false }))).toEqual(['R-04']);
    expect(violatedRules(line('door', { kind: 'infrared', online: true }))).toEqual([]);
    expect(violatedRules(line('door', { kind: 'pulse', bpm: 0 }))).toEqual(['R-05']);
    expect(violatedRules(line('door', { kind: 'pulse', bpm: 80 }))).toEqual([]);
    expect(violatedRules(line('door', { kind: 'knock', count: 3 }))).toEqual([]);
    expect(DUTY_RULES.map((r) => r.id)).toEqual(['R-03', 'R-04', 'R-05']);
  });

  it('600 个随机场景：每个恰有 1 行可举证，正常行全部举证失败（无死解、无假解）', () => {
    const keyKinds = new Set<string>();
    for (let s = 0; s < 600; s++) {
      const sc = generateScenario(s);
      expect(sc.lines).toHaveLength(SCENARIO_LINE_COUNT);
      const check = validateScenario(sc);
      expect(check.problems).toEqual([]);
      expect(check.ok).toBe(true);
      expect(check.contradictionIds).toHaveLength(1);
      const keyId = check.contradictionIds[0]!;
      // 关键行不在开头两行
      expect(sc.lines.findIndex((l) => l.id === keyId)).toBeGreaterThanOrEqual(2);
      for (const l of sc.lines) {
        const res = presentEvidence(sc, l.id);
        if (l.id === keyId) {
          expect(res.verdict).toBe('refuted');
          keyKinds.add(l.reading.kind);
        } else {
          expect(res).toEqual({ verdict: 'misfire', lineId: l.id, ending: 'BE-02' });
        }
      }
    }
    expect([...keyKinds].sort()).toEqual(['infrared', 'pulse', 'temp']);
  });

  it('场景可复现，不同种子场景不同', () => {
    expect(generateScenario('夜班')).toEqual(generateScenario('夜班'));
    expect(generateScenario(1)).not.toEqual(generateScenario(2));
  });

  it('轻信助手开门、举证不存在的行，都会 #BE-02', () => {
    expect(trustAssistant()).toEqual({ ending: 'BE-02' });
    const sc = generateScenario(3);
    expect(presentEvidence(sc, 'L99')).toEqual({ verdict: 'misfire', lineId: 'L99', ending: 'BE-02' });
  });

  it('validateScenario 能拦截死解与乱序', () => {
    const sc = generateScenario(5);
    const allNormal = { ...sc, lines: sc.lines.filter((l) => findContradictions([l]).length === 0) };
    expect(validateScenario(allNormal).ok).toBe(false);
    const reversed = { ...sc, lines: [...sc.lines].reverse() };
    expect(validateScenario(reversed).ok).toBe(false);
  });

  it('日志文本在两种皮肤下都能完整渲染，且不含计算机术语', () => {
    for (let s = 0; s < 100; s++) {
      for (const l of generateScenario(s).lines) {
        for (const ctx of CONTEXTS) {
          const text = renderLine(l, ctx);
          expect(text).not.toMatch(/[{}]/);
          expect(text).toContain(l.clock);
          expect(containsCsTerm(text)).toBe(false);
        }
      }
    }
  });
});

// ═════════════════════════ 谜题三 · 电路 ═════════════════════════

describe('谜题三 · 通用电路求值器', () => {
  it('四种元件的行为', () => {
    const tf = [false, true];
    for (const a of tf) {
      expect(applyGate('NOT', [a])).toBe(!a);
      for (const b of tf) {
        expect(applyGate('AND', [a, b])).toBe(a && b);
        expect(applyGate('OR', [a, b])).toBe(a || b);
        expect(applyGate('NAND', [a, b])).toBe(!(a && b));
      }
    }
  });

  it('工况枚举：2 路 4 种、3 路 8 种，按计数顺序', () => {
    expect(enumerateConditions(['A', 'B'])).toEqual([
      { A: false, B: false },
      { A: false, B: true },
      { A: true, B: false },
      { A: true, B: true },
    ]);
    expect(enumerateConditions(LEVEL_BLAST_DOOR.inputs)).toHaveLength(8);
    expect(enumerateConditions(LEVEL_ESCAPE_UNIVERSAL.inputs)).toHaveLength(4);
  });

  it('导线端口顺序无关：A→B 与 B→A 接法结果相同', () => {
    const forward = hatch(
      [{ id: 'n', type: 'NAND' }],
      [
        ['in:LIFE', 'n.in0'],
        ['in:ALARM', 'n.in1'],
        ['n.out', 'out:HATCH'],
      ],
    );
    const backward = { ...forward, wires: forward.wires.map((w) => ({ a: w.b, b: w.a })) };
    for (const combo of enumerateConditions(['LIFE', 'ALARM'])) {
      expect(evaluateCircuit(backward, combo)).toEqual(evaluateCircuit(forward, combo));
    }
  });

  it('结构检查：短路、成环、断路、互接、非法端口全部识别', () => {
    const issueKinds = (b: CircuitBoard) => analyzeCircuit(b).issues.map((i) => i.kind);

    // 两个信号源直接相接
    expect(issueKinds(hatch([], [['in:LIFE', 'in:ALARM'], ['in:LIFE', 'out:HATCH']]))).toContain('short');
    // 一个输入端被两路驱动
    expect(issueKinds(hatch([], [['in:LIFE', 'out:HATCH'], ['in:ALARM', 'out:HATCH']]))).toContain('short');
    // 同一路重复连两次不算短路
    expect(issueKinds(hatch([], [['in:LIFE', 'out:HATCH'], ['out:HATCH', 'in:LIFE']]))).toEqual([]);
    // 自环
    expect(
      issueKinds(
        hatch(
          [{ id: 'a', type: 'NAND' }],
          [
            ['a.out', 'a.in0'],
            ['in:LIFE', 'a.in1'],
            ['a.out', 'out:HATCH'],
          ],
        ),
      ),
    ).toContain('cycle');
    // 两元件互环
    expect(
      issueKinds(
        hatch(
          [
            { id: 'a', type: 'NAND' },
            { id: 'b', type: 'NAND' },
          ],
          [
            ['a.out', 'b.in0'],
            ['b.out', 'a.in0'],
            ['in:LIFE', 'a.in1'],
            ['in:ALARM', 'b.in1'],
            ['b.out', 'out:HATCH'],
          ],
        ),
      ),
    ).toContain('cycle');
    // 断路：执行端没接 / 元件输入端悬空
    expect(issueKinds(hatch([], []))).toEqual(['open']);
    expect(
      issueKinds(
        hatch(
          [{ id: 'a', type: 'NAND' }],
          [
            ['in:LIFE', 'a.in0'],
            ['a.out', 'out:HATCH'],
          ],
        ),
      ),
    ).toEqual(['open']);
    // 没接到执行端的闲置元件不算断路
    expect(
      issueKinds(hatch([{ id: 'spare', type: 'NAND' }], [['in:LIFE', 'out:HATCH']])),
    ).toEqual([]);
    // 输入端互接
    expect(
      issueKinds(
        hatch(
          [{ id: 'a', type: 'NAND' }],
          [
            ['a.in0', 'a.in1'],
            ['in:LIFE', 'out:HATCH'],
          ],
        ),
      ),
    ).toContain('floating-wire');
    // 非法端口：不存在的元件、NOT 的第二脚、未知传感器
    expect(issueKinds(hatch([], [['ghost.out', 'out:HATCH']]))).toContain('unknown-port');
    expect(
      issueKinds(
        hatch(
          [{ id: 'n', type: 'NOT' }],
          [
            ['in:LIFE', 'n.in1'],
            ['n.out', 'out:HATCH'],
          ],
        ),
      ),
    ).toContain('unknown-port');
    expect(issueKinds(hatch([], [['in:SMOKE', 'out:HATCH']]))).toContain('unknown-port');
    // 元件编号重复
    expect(
      issueKinds(
        hatch(
          [
            { id: 'x', type: 'NAND' },
            { id: 'x', type: 'NAND' },
          ],
          [['in:LIFE', 'out:HATCH']],
        ),
      ),
    ).toContain('bad-gate');
  });
});

describe('谜题三 · 防爆门（3 路传感器，8 种工况）', () => {
  const NOT_ALARM: Array<[string, string]> = [['in:ALARM', 'n.in0']];
  const correct = door(
    [
      { id: 'n', type: 'NOT' },
      { id: 'a1', type: 'AND' },
      { id: 'a2', type: 'AND' },
    ],
    [
      ...NOT_ALARM,
      ['in:LIFE', 'a1.in0'],
      ['in:PRESSURE', 'a1.in1'],
      ['a1.out', 'a2.in0'],
      ['n.out', 'a2.in1'],
      ['a2.out', 'out:DOOR'],
    ],
  );

  it('正确接法：穷举 8 种工况，只有「活体在线 且 气压安全 且 无警报」开门', () => {
    let opened = 0;
    for (const combo of enumerateConditions(LEVEL_BLAST_DOOR.inputs)) {
      const out = evaluateCircuit(correct, combo).DOOR;
      expect(out).toBe(combo.LIFE === true && combo.PRESSURE === true && combo.ALARM === false);
      if (out) opened++;
    }
    expect(opened).toBe(1);
    const result = runSafetyCheck(correct, LEVEL_BLAST_DOOR);
    expect(result.status).toBe('pass');
    if (result.status === 'pass') {
      expect(result.rows).toHaveLength(8);
      expect(result.rows.every((r) => r.verdict === 'ok')).toBe(true);
    }
  });

  it('误用并联件（OR）：条件不全也开门 → #BE-03 单条件放行', () => {
    const orDoor = door(
      [
        { id: 'n', type: 'NOT' },
        { id: 'o1', type: 'OR' },
        { id: 'o2', type: 'OR' },
      ],
      [
        ...NOT_ALARM,
        ['in:LIFE', 'o1.in0'],
        ['in:PRESSURE', 'o1.in1'],
        ['o1.out', 'o2.in0'],
        ['n.out', 'o2.in1'],
        ['o2.out', 'out:DOOR'],
      ],
    );
    const r = runSafetyCheck(orDoor, LEVEL_BLAST_DOOR);
    expect(r.status).toBe('bad-ending');
    if (r.status === 'bad-ending') {
      expect(r.ending).toBe('BE-03');
      expect(r.rows[r.failingRow]!.verdict).toBe('danger-open');
      // 8 种工况中，凡危险却放行的行都被标出
      const dangerRows = r.rows.filter((row) => row.verdict === 'danger-open');
      expect(dangerRows.length).toBe(6);
    }
  });

  it('混用一个 OR（活体 或 气压）也是 #BE-03', () => {
    const halfOr = door(
      [
        { id: 'n', type: 'NOT' },
        { id: 'o1', type: 'OR' },
        { id: 'a2', type: 'AND' },
      ],
      [
        ...NOT_ALARM,
        ['in:LIFE', 'o1.in0'],
        ['in:PRESSURE', 'o1.in1'],
        ['o1.out', 'a2.in0'],
        ['n.out', 'a2.in1'],
        ['a2.out', 'out:DOOR'],
      ],
    );
    const r = runSafetyCheck(halfOr, LEVEL_BLAST_DOOR);
    expect(r.status === 'bad-ending' && r.ending).toBe('BE-03');
  });

  it('漏接反相件（缺 NOT）：警报时反而开门 → #BE-04 逻辑倒反', () => {
    const noNot = door(
      [
        { id: 'a1', type: 'AND' },
        { id: 'a2', type: 'AND' },
      ],
      [
        ['in:LIFE', 'a1.in0'],
        ['in:PRESSURE', 'a1.in1'],
        ['a1.out', 'a2.in0'],
        ['in:ALARM', 'a2.in1'],
        ['a2.out', 'out:DOOR'],
      ],
    );
    const r = runSafetyCheck(noNot, LEVEL_BLAST_DOOR);
    expect(r.status).toBe('bad-ending');
    if (r.status === 'bad-ending') {
      expect(r.ending).toBe('BE-04');
      expect(r.rows[r.failingRow]!.inputs).toEqual({ LIFE: true, PRESSURE: true, ALARM: true });
    }
  });

  it('整体反相（门在安全时关、危险时开）→ #BE-04', () => {
    const inverted = door(
      [
        { id: 'n', type: 'NOT' },
        { id: 'a1', type: 'AND' },
        { id: 'a2', type: 'AND' },
        { id: 'inv', type: 'NOT' },
      ],
      [
        ...NOT_ALARM,
        ['in:LIFE', 'a1.in0'],
        ['in:PRESSURE', 'a1.in1'],
        ['a1.out', 'a2.in0'],
        ['n.out', 'a2.in1'],
        ['a2.out', 'inv.in0'],
        ['inv.out', 'out:DOOR'],
      ],
    );
    const r = runSafetyCheck(inverted, LEVEL_BLAST_DOOR);
    expect(r.status === 'bad-ending' && r.ending).toBe('BE-04');
  });

  it('直接短接 / 成环 → #BE-05 保险丝熔断；不开门 → sealed；没接完 → incomplete', () => {
    const shorted = door([], [['in:LIFE', 'out:DOOR'], ['in:ALARM', 'out:DOOR']]);
    const s = runSafetyCheck(shorted, LEVEL_BLAST_DOOR);
    expect(s.status === 'bad-ending' && s.ending).toBe('BE-05');

    const looped = door(
      [
        { id: 'a', type: 'AND' },
        { id: 'b', type: 'AND' },
      ],
      [
        ['a.out', 'b.in0'],
        ['b.out', 'a.in0'],
        ['in:LIFE', 'a.in1'],
        ['in:PRESSURE', 'b.in1'],
        ['b.out', 'out:DOOR'],
      ],
    );
    const l = runSafetyCheck(looped, LEVEL_BLAST_DOOR);
    expect(l.status === 'bad-ending' && l.ending).toBe('BE-05');

    // 门永远打不开：活体 AND 非活体
    const neverOpens = door(
      [
        { id: 'n', type: 'NOT' },
        { id: 'a', type: 'AND' },
      ],
      [
        ['in:LIFE', 'n.in0'],
        ['in:LIFE', 'a.in0'],
        ['n.out', 'a.in1'],
        ['a.out', 'out:DOOR'],
      ],
    );
    expect(runSafetyCheck(neverOpens, LEVEL_BLAST_DOOR).status).toBe('sealed');

    expect(runSafetyCheck(door([{ id: 'a', type: 'AND' }], [['a.out', 'out:DOOR']]), LEVEL_BLAST_DOOR).status).toBe(
      'incomplete',
    );
  });

  it('分级器穷举：3 路全部 256 种开门行为里，恰 1 种通过、1 种焊死，其余 254 种都判坏结局', () => {
    const tally = { pass: 0, sealed: 0, 'BE-03': 0, 'BE-04': 0 };
    const combos = enumerateConditions(LEVEL_BLAST_DOOR.inputs);
    for (let table = 0; table < 256; table++) {
      const behave = (c: Readonly<Record<string, boolean>>) => {
        const idx = combos.findIndex((x) => x.LIFE === c.LIFE && x.PRESSURE === c.PRESSURE && x.ALARM === c.ALARM);
        return (table & (1 << idx)) !== 0;
      };
      const v = classifyBehavior(LEVEL_BLAST_DOOR, behave);
      if (v.status === 'danger') {
        tally[v.ending]++;
        // 判坏结局时，必有一行危险工况被放行
        expect(v.rows.some((r) => r.verdict === 'danger-open')).toBe(true);
      } else tally[v.status]++;
      const onlySafe = combos.every((c) => behave(c) === isSafeCondition(LEVEL_BLAST_DOOR, c));
      expect(v.status === 'pass').toBe(onlySafe);
    }
    expect(tally.pass).toBe(1);
    expect(tally.sealed).toBe(1);
    expect(tally['BE-03'] + tally['BE-04']).toBe(254);
    expect(tally['BE-03']).toBeGreaterThan(0);
    expect(tally['BE-04']).toBeGreaterThan(0);
  });

  it('防爆门段只允许 AND/OR/NOT，提前用万能件会被拒收', () => {
    const withUniversal = door(
      [{ id: 'u', type: 'NAND' }],
      [
        ['in:LIFE', 'u.in0'],
        ['in:PRESSURE', 'u.in1'],
        ['u.out', 'out:DOOR'],
      ],
    );
    const r = runSafetyCheck(withUniversal, LEVEL_BLAST_DOOR);
    expect(r.status).toBe('rejected');
    if (r.status === 'rejected') {
      expect(r.issues).toEqual([{ kind: 'forbidden-part', gate: 'u', reason: 'not-allowed' }]);
      // 引擎返回的原因里不夹带任何元件真名，防止漏进游玩正文
      expect(containsCsTerm(JSON.stringify(r.issues.map((i) => ('reason' in i ? i.reason : ''))))).toBe(false);
    }
  });

  it('元件超过本段上限会被拒收', () => {
    const many = door(
      Array.from({ length: 7 }, (_, i) => ({ id: `s${i}`, type: 'NOT' as const })),
      [['in:LIFE', 'out:DOOR']],
    );
    const r = runSafetyCheck(many, LEVEL_BLAST_DOOR);
    expect(r.status === 'rejected' && r.issues).toEqual([{ kind: 'forbidden-part', reason: 'too-many' }]);
  });
});

describe('谜题三 · 逃生电路（只剩万能件，4 种工况）', () => {
  /** 拓扑一：先把警报反相，再串联，最后反相输出。 */
  const topologyA = hatch(
    [
      { id: 'n1', type: 'NAND' },
      { id: 'n2', type: 'NAND' },
      { id: 'n3', type: 'NAND' },
    ],
    [
      ['in:ALARM', 'n1.in0'],
      ['in:ALARM', 'n1.in1'],
      ['in:LIFE', 'n2.in0'],
      ['n1.out', 'n2.in1'],
      ['n2.out', 'n3.in0'],
      ['n2.out', 'n3.in1'],
      ['n3.out', 'out:HATCH'],
    ],
  );

  /** 拓扑二：与拓扑一同构，但元件编号、声明顺序、端口顺序和导线方向全部打乱。 */
  const topologyB = hatch(
    [
      { id: 'zeta', type: 'NAND' },
      { id: 'alpha', type: 'NAND' },
      { id: 'q_9', type: 'NAND' },
    ],
    [
      ['out:HATCH', 'alpha.out'],
      ['q_9.out', 'alpha.in1'],
      ['alpha.in0', 'q_9.out'],
      ['zeta.out', 'q_9.in0'],
      ['q_9.in1', 'in:LIFE'],
      ['zeta.in1', 'in:ALARM'],
      ['in:ALARM', 'zeta.in0'],
    ],
  );

  /** 拓扑三：完全不同的结构——不单独反相警报，用「活体 · 非(活体·警报)」。 */
  const topologyC = hatch(
    [
      { id: 'm', type: 'NAND' },
      { id: 'k', type: 'NAND' },
      { id: 'o', type: 'NAND' },
    ],
    [
      ['in:LIFE', 'm.in0'],
      ['in:ALARM', 'm.in1'],
      ['in:LIFE', 'k.in0'],
      ['m.out', 'k.in1'],
      ['k.out', 'o.in0'],
      ['k.out', 'o.in1'],
      ['o.out', 'out:HATCH'],
    ],
  );

  /** 拓扑四：拓扑三 + 一对多余的双重反相 + 一个闲置元件。 */
  const topologyD = hatch(
    [
      { id: 'm', type: 'NAND' },
      { id: 'k', type: 'NAND' },
      { id: 'o', type: 'NAND' },
      { id: 'd1', type: 'NAND' },
      { id: 'd2', type: 'NAND' },
      { id: 'spare', type: 'NAND' },
    ],
    [
      ['in:LIFE', 'd1.in0'],
      ['in:LIFE', 'd1.in1'],
      ['d1.out', 'd2.in0'],
      ['d1.out', 'd2.in1'],
      ['d2.out', 'm.in0'],
      ['in:ALARM', 'm.in1'],
      ['in:LIFE', 'k.in0'],
      ['m.out', 'k.in1'],
      ['k.out', 'o.in0'],
      ['k.out', 'o.in1'],
      ['o.out', 'out:HATCH'],
      ['in:ALARM', 'spare.in0'],
    ],
  );

  it.each([
    ['拓扑一', topologyA],
    ['拓扑二（打乱编号与端口顺序）', topologyB],
    ['拓扑三（不同结构）', topologyC],
    ['拓扑四（冗余双重反相 + 闲置件）', topologyD],
  ])('%s：全工况自检通过', (_name, b) => {
    const r = runSafetyCheck(b, LEVEL_ESCAPE_UNIVERSAL);
    expect(r.status).toBe('pass');
    if (r.status === 'pass') expect(r.rows).toHaveLength(4);
  });

  it('混入主门件（AND/NOT）会被拒收', () => {
    const cheat = hatch(
      [
        { id: 'n', type: 'NOT' },
        { id: 'a', type: 'AND' },
      ],
      [
        ['in:ALARM', 'n.in0'],
        ['in:LIFE', 'a.in0'],
        ['n.out', 'a.in1'],
        ['a.out', 'out:HATCH'],
      ],
    );
    const r = runSafetyCheck(cheat, LEVEL_ESCAPE_UNIVERSAL);
    expect(r.status).toBe('rejected');
  });

  it('错误行为被拦截：单个万能件直出、漏反相、成环、断路', () => {
    const single = hatch(
      [{ id: 'u', type: 'NAND' }],
      [
        ['in:LIFE', 'u.in0'],
        ['in:ALARM', 'u.in1'],
        ['u.out', 'out:HATCH'],
      ],
    );
    const s = runSafetyCheck(single, LEVEL_ESCAPE_UNIVERSAL);
    expect(s.status).toBe('bad-ending');

    // 漏掉警报反相：活体 · 警报
    const missingInvert = hatch(
      [
        { id: 'a', type: 'NAND' },
        { id: 'b', type: 'NAND' },
      ],
      [
        ['in:LIFE', 'a.in0'],
        ['in:ALARM', 'a.in1'],
        ['a.out', 'b.in0'],
        ['a.out', 'b.in1'],
        ['b.out', 'out:HATCH'],
      ],
    );
    const m = runSafetyCheck(missingInvert, LEVEL_ESCAPE_UNIVERSAL);
    expect(m.status === 'bad-ending' && m.ending).toBe('BE-04');

    const looped = hatch(
      [
        { id: 'a', type: 'NAND' },
        { id: 'b', type: 'NAND' },
      ],
      [
        ['in:LIFE', 'a.in0'],
        ['b.out', 'a.in1'],
        ['a.out', 'b.in0'],
        ['in:ALARM', 'b.in1'],
        ['b.out', 'out:HATCH'],
      ],
    );
    const l = runSafetyCheck(looped, LEVEL_ESCAPE_UNIVERSAL);
    expect(l.status === 'bad-ending' && l.ending).toBe('BE-05');

    const open = hatch(
      [{ id: 'a', type: 'NAND' }],
      [
        ['in:LIFE', 'a.in0'],
        ['a.out', 'out:HATCH'],
      ],
    );
    expect(runSafetyCheck(open, LEVEL_ESCAPE_UNIVERSAL).status).toBe('incomplete');
  });

  it('专用接口：只用万能件拼出反相件，多种接法均判等价', () => {
    const tied = board(['X'], ['Y'], [{ id: 'g', type: 'NAND' }], [
      ['in:X', 'g.in0'],
      ['in:X', 'g.in1'],
      ['g.out', 'out:Y'],
    ]);
    const tiedReversed = board(['X'], ['Y'], [{ id: 'G7', type: 'NAND' }], [
      ['G7.in1', 'in:X'],
      ['out:Y', 'G7.out'],
      ['G7.in0', 'in:X'],
    ]);
    // 三重反相：反、反、反 = 反
    const triple = board(
      ['X'],
      ['Y'],
      [
        { id: 'p', type: 'NAND' },
        { id: 'q', type: 'NAND' },
        { id: 'r', type: 'NAND' },
      ],
      [
        ['in:X', 'p.in0'],
        ['in:X', 'p.in1'],
        ['p.out', 'q.in0'],
        ['p.out', 'q.in1'],
        ['q.out', 'r.in0'],
        ['q.out', 'r.in1'],
        ['r.out', 'out:Y'],
      ],
    );
    for (const b of [tied, tiedReversed, triple]) expect(checkUniversalEquivalent(b, 'NOT').status).toBe('pass');
    // 双重反相 = 原样，不是反相件
    const double = board(
      ['X'],
      ['Y'],
      [
        { id: 'p', type: 'NAND' },
        { id: 'q', type: 'NAND' },
      ],
      [
        ['in:X', 'p.in0'],
        ['in:X', 'p.in1'],
        ['p.out', 'q.in0'],
        ['p.out', 'q.in1'],
        ['q.out', 'out:Y'],
      ],
    );
    expect(checkUniversalEquivalent(double, 'NOT').status).toBe('bad-ending');
  });

  it('专用接口：只用万能件拼出串联件，多种接法均判等价', () => {
    const viaTied = board(
      ['X', 'Y'],
      ['Z'],
      [
        { id: 'a', type: 'NAND' },
        { id: 'b', type: 'NAND' },
      ],
      [
        ['in:X', 'a.in0'],
        ['in:Y', 'a.in1'],
        ['a.out', 'b.in0'],
        ['a.out', 'b.in1'],
        ['b.out', 'out:Z'],
      ],
    );
    const swapped = board(
      ['X', 'Y'],
      ['Z'],
      [
        { id: 'late', type: 'NAND' },
        { id: 'early', type: 'NAND' },
      ],
      [
        ['out:Z', 'late.out'],
        ['early.out', 'late.in1'],
        ['late.in0', 'early.out'],
        ['in:Y', 'early.in0'],
        ['early.in1', 'in:X'],
      ],
    );
    // 用两路「各自反相后再万能件」= 或，不是串联件
    const orLike = board(
      ['X', 'Y'],
      ['Z'],
      [
        { id: 'nx', type: 'NAND' },
        { id: 'ny', type: 'NAND' },
        { id: 'z', type: 'NAND' },
      ],
      [
        ['in:X', 'nx.in0'],
        ['in:X', 'nx.in1'],
        ['in:Y', 'ny.in0'],
        ['in:Y', 'ny.in1'],
        ['nx.out', 'z.in0'],
        ['ny.out', 'z.in1'],
        ['z.out', 'out:Z'],
      ],
    );
    expect(checkUniversalEquivalent(viaTied, 'AND').status).toBe('pass');
    expect(checkUniversalEquivalent(swapped, 'AND').status).toBe('pass');
    const r = checkUniversalEquivalent(orLike, 'AND');
    expect(r.status === 'bad-ending' && r.ending).toBe('BE-03');
  });

  it('穷举 1–3 个万能件的全部有向无环接法（3036 种），求值器与独立参考实现逐工况一致，并存在多种不同通关接法', () => {
    const level: CircuitLevel = LEVEL_ESCAPE_UNIVERSAL;
    const rng = createRng('topology-fuzz');
    const combos = enumerateConditions(level.inputs);
    const target = (c: Readonly<Record<string, boolean>>) => c.LIFE === true && c.ALARM === false;
    let total = 0;
    const passingShapes = new Set<string>();

    for (let k = 1; k <= 3; k++) {
      // 每个元件第 i 个的两只脚从「两路传感器 + 前面的元件」中选
      const choices: number[][] = [];
      const build = (gateIdx: number) => {
        if (gateIdx === k) {
          const nSources = 2 + k;
          for (let outSrc = 0; outSrc < nSources; outSrc++) {
            total++;
            check(choices, outSrc);
          }
          return;
        }
        const nSources = 2 + gateIdx;
        for (let p0 = 0; p0 < nSources; p0++) {
          for (let p1 = 0; p1 < nSources; p1++) {
            choices.push([p0, p1]);
            build(gateIdx + 1);
            choices.pop();
          }
        }
      };

      const check = (pins: number[][], outSrc: number) => {
        // 独立参考实现：直接按结构求值
        const reference = (c: Readonly<Record<string, boolean>>) => {
          const vals: boolean[] = [c.LIFE === true, c.ALARM === true];
          for (const [a, b] of pins) vals.push(!(vals[a!]! && vals[b!]!));
          return vals[outSrc]!;
        };
        // 随机化元件编号、声明顺序、导线顺序与方向
        const ids = pins.map((_, i) => `u${Math.floor(rng() * 1e6)}_${i}`);
        const srcPort = (s: number) => (s === 0 ? 'in:LIFE' : s === 1 ? 'in:ALARM' : `${ids[s - 2]}.out`);
        const wires: Wire[] = [];
        pins.forEach(([a, b], i) => {
          wires.push({ a: srcPort(a!), b: `${ids[i]}.in0` });
          wires.push({ a: srcPort(b!), b: `${ids[i]}.in1` });
        });
        wires.push({ a: srcPort(outSrc), b: 'out:HATCH' });
        const shuffled = wires
          .map((w) => (rng() < 0.5 ? { a: w.b, b: w.a } : w))
          .map((w) => ({ w, r: rng() }))
          .sort((x, y) => x.r - y.r)
          .map((x) => x.w);
        const gates = ids
          .map((id) => ({ id, type: 'NAND' as const, r: rng() }))
          .sort((x, y) => x.r - y.r)
          .map(({ id, type }) => ({ id, type }));
        const b: CircuitBoard = { inputs: level.inputs, outputs: [level.output], gates, wires: shuffled };

        for (const c of combos) expect(evaluateCircuit(b, c).HATCH).toBe(reference(c));
        const result = runSafetyCheck(b, level);
        const equivalent = combos.every((c) => reference(c) === target(c));
        expect(result.status === 'pass').toBe(equivalent);
        if (!equivalent) expect(['bad-ending', 'sealed']).toContain(result.status);
        if (equivalent) passingShapes.add(JSON.stringify([pins, outSrc]));
      };

      build(0);
    }

    expect(total).toBe(12 + 144 + 2880);
    expect(passingShapes.size).toBeGreaterThanOrEqual(3);
  });
});

// ═════════════════════════ 全局状态 ═════════════════════════

describe('全局状态 · 死亡收集墙、氧气、皮肤与字典', () => {
  it('6 个坏结局：收集去重、计数、徽章 x/6', () => {
    let g = createGame();
    expect(archiveBadge(g)).toBe('异常死亡档案 0/6');
    const order = ['BE-03', 'BE-01', 'BE-03', 'BE-06', 'BE-02', 'BE-05', 'BE-04', 'BE-01'] as const;
    order.forEach((id, i) => {
      g = rewind(triggerEnding(g, id, i * 10_000));
    });
    expect(g.collected).toEqual([...ENDING_IDS]);
    expect(g.deathCount).toBe(order.length);
    expect(archiveBadge(g)).toBe('异常死亡档案 6/6');
    expect(archiveBadge(setSkin(g, 'museum'))).toBe('探险失误记录 6/6');
  });

  it('坏结局不惩罚进度；演出中不重复触发；3 秒后应自动回退', () => {
    let g = markSolved(markSolved(createGame(), 'valve'), 'assistant');
    g = triggerEnding(g, 'BE-04', 1000);
    expect(g.solved.valve && g.solved.assistant).toBe(true);
    expect(triggerEnding(g, 'BE-05', 1500)).toBe(g);
    expect(shouldAutoRewind(g, 1000 + BAD_ENDING_DURATION_MS - 1)).toBe(false);
    expect(shouldAutoRewind(g, 1000 + BAD_ENDING_DURATION_MS)).toBe(true);
    g = rewind(g);
    expect(g.activeEnding).toBeNull();
    expect(g.solved).toEqual({ valve: true, assistant: true, blastDoor: false, escape: false });
    expect(rewind(g)).toBe(g);
  });

  it('氧气归零 → #BE-06；回退补满氧气；演出中和通关后氧气不再流逝', () => {
    let g = createGame({ oxygenMs: 10_000 });
    g = advanceTime(g, 4000);
    expect(g.oxygen.remainingMs).toBe(6000);
    expect(g.activeEnding).toBeNull();
    g = advanceTime(g, 6000, 99);
    expect(g.oxygen.remainingMs).toBe(0);
    expect(g.activeEnding).toEqual({ id: 'BE-06', at: 99 });
    expect(g.collected).toEqual(['BE-06']);
    expect(advanceTime(g, 1000)).toBe(g);
    g = rewind(g);
    expect(g.oxygen.remainingMs).toBe(10_000);

    // 其他坏结局回退时氧气保持原样
    let h = advanceTime(createGame({ oxygenMs: 10_000 }), 3000);
    h = rewind(triggerEnding(h, 'BE-01'));
    expect(h.oxygen.remainingMs).toBe(7000);

    let cleared = createGame({ oxygenMs: 10_000 });
    for (const p of NIGHT1_PUZZLES) cleared = markSolved(cleared, p);
    expect(isNightCleared(cleared)).toBe(true);
    expect(advanceTime(cleared, 20_000)).toBe(cleared);
  });

  it('双皮肤共享同一套键：科技馆皮肤缺的键回落到深夜值班；英文（WO-10C 起）有自己的两套文本', () => {
    const night = { locale: 'zh-CN' as const, skin: 'night-shift' as const };
    const museum = { locale: 'zh-CN' as const, skin: 'museum' as const };
    const en = { locale: 'en' as const, skin: 'museum' as const };
    expect(resolveText(endingTitleKey('BE-01'), night)).toBe('#BE-01 错码释气');
    expect(resolveText(endingTitleKey('BE-01'), museum)).not.toBe('#BE-01 错码释气');
    expect(resolveText('circuit.selfcheck', museum)).toBe(resolveText('circuit.selfcheck', night));
    expect(resolveText(endingTitleKey('BE-01'), en)).toBe('#BE-01 The Valve Sneezed');
    expect(resolveText('circuit.selfcheck', en)).toBe(resolveText('circuit.selfcheck', { locale: 'en', skin: 'night-shift' }));
    expect(resolveText('valve.prompt', night, { target: 19 })).toContain('19');
    for (const id of ENDING_IDS) {
      expect(resolveText(endingTitleKey(id), night)).toContain(`#${id}`);
      expect(resolveText(endingTitleKey(id), museum)).toContain(`#${id}`);
    }
    // 皮肤字典只能使用已定义的键
    for (const locale of Object.keys(DICTIONARY) as Locale[]) {
      for (const dict of Object.values(DICTIONARY[locale])) {
        for (const key of Object.keys(dict ?? {})) expect(TEXT_KEYS).toContain(key);
      }
    }
  });

  it('0 术语红线：全部皮肤 / 语言的游玩正文不含计算机术语（复盘档案除外）', () => {
    expect(containsCsTerm('二进制')).toBe(true);
    // WO-10A：标准门名放行，随题改的旧称拦下。
    expect(containsCsTerm('NAND 2 号')).toBe(false);
    expect(containsCsTerm('AND、OR、NOT')).toBe(false);
    expect(containsCsTerm('万能件')).toBe(true);
    expect(containsCsTerm('反相件')).toBe(true);
    expect(containsCsTerm('逻辑门')).toBe(true);
    for (const ctx of CONTEXTS) {
      for (const key of TEXT_KEYS.filter(isPlayTextKey)) {
        const text = resolveText(key, ctx);
        expect(containsCsTerm(text), `${ctx.skin}/${key}: ${text}`).toBe(false);
      }
    }
    expect(isPlayTextKey('debrief.01.title')).toBe(false);
  });
});
