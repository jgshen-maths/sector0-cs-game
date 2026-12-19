import { describe, expect, it } from 'vitest';

import { DEFAULT_FLIP_BUDGET, MAX_TARGET, gaugeToBank, type SwitchBank } from '../src/engine/binaryValve';
import { isContradiction, renderLine, validateScenario } from '../src/engine/contradiction';
import {
  BAD_ENDING_DURATION_MS,
  DEFAULT_OXYGEN_MS,
  createGame,
  isNightCleared,
  resolveText,
  type Skin,
  type TextKey,
} from '../src/engine/gameState';
import {
  MAX_WIRES,
  assistantSeed,
  canEngageAssistant,
  canWire,
  circuitFaults,
  circuitProbe,
  isBoardPowered,
  previewSelfCheck,
  shiftProbe,
  shiftSelfCheck,
  shiftWire,
  canFlip,
  canPull,
  createShift,
  isMonitorPowered,
  shiftAutoRewind,
  shiftFlip,
  shiftPresent,
  shiftPull,
  shiftRewind,
  shiftTick,
  shiftTrust,
  valveReadback,
  type ShiftState,
} from '../src/engine/shift';

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const hasTerm = (t: string) => BANNED_CASE_INSENSITIVE.test(t) || BANNED_CASE_SENSITIVE.test(t);

/** 按开关组合逐个拨（从当前状态出发）。 */
function dial(s: ShiftState, bank: SwitchBank): ShiftState {
  let next = s;
  bank.forEach((on, i) => {
    if (next.valve.switches[i] !== on) next = shiftFlip(next, i);
  });
  return next;
}

function shiftWithTarget(seed: string | number): ShiftState {
  return createShift(createGame({ seed }));
}

/** 通风阀已恢复的一局（WO-10B：三段加压逐段拉对）。 */
function restored(seed: string | number = 7): ShiftState {
  let s = shiftWithTarget(seed);
  while (!s.game.solved.valve) s = shiftPull(dial(s, gaugeToBank(s.valve.target)));
  return s;
}

function keyLine(s: ShiftState): string {
  const hit = s.assistant.scenario.lines.find(isContradiction);
  if (!hit) throw new Error('场景没有可举证行');
  return hit.id;
}

describe('值班流程 · 通风阀', () => {
  it('每个目标档位：拨出正确组合这一段必定到位，其余 30 种组合拉下必定错码释气', () => {
    // 找到覆盖 1–31 全部目标的种子
    const byTarget = new Map<number, ShiftState>();
    for (let seed = 0; byTarget.size < MAX_TARGET && seed < 5000; seed++) {
      const s = shiftWithTarget(seed);
      if (!byTarget.has(s.valve.target)) byTarget.set(s.valve.target, s);
    }
    expect(byTarget.size).toBe(MAX_TARGET);
    for (const [target, s] of byTarget) {
      for (let v = 1; v <= MAX_TARGET; v++) {
        const pulled = shiftPull(dial(s, gaugeToBank(v)), 100);
        if (v === target) {
          // 第一段到位：不出事，但还没恢复，监控仍未上电；开关弹回 0、换下一段档位
          expect(pulled.game.activeEnding).toBeNull();
          expect(pulled.game.solved.valve).toBe(false);
          expect(pulled.valve.cleared).toEqual([target]);
          expect(pulled.valve.target).not.toBe(target);
          expect(valveReadback(pulled)).toBeNull();
          expect(isMonitorPowered(pulled)).toBe(false);
        } else {
          expect(pulled.game.activeEnding?.id).toBe('BE-01');
          expect(pulled.culprit).toBe('valve');
          expect(pulled.game.solved.valve).toBe(false);
        }
      }
    }
  });

  it('一个刻度都没亮时拉杆锁住，拉了也是空操作', () => {
    const s = shiftWithTarget(3);
    expect(canPull(s)).toBe(false);
    expect(shiftPull(s)).toBe(s);
    expect(canPull(shiftFlip(s, 4))).toBe(true);
  });

  it(`第 ${DEFAULT_FLIP_BUDGET + 1} 次拨动保险丝熔断；之前一直可拨`, () => {
    let s = shiftWithTarget(11);
    for (let i = 0; i < DEFAULT_FLIP_BUDGET; i++) {
      expect(canFlip(s)).toBe(true);
      s = shiftFlip(s, i % 5);
      expect(s.game.activeEnding).toBeNull();
    }
    s = shiftFlip(s, 0, 50);
    expect(s.game.activeEnding).toEqual({ id: 'BE-05', at: 50 });
    expect(s.culprit).toBe('valve');
  });

  it('错码回退：开关归零、拨动清零、换一个新目标；死亡档案记一笔', () => {
    const s = shiftWithTarget(21);
    const wrong = ((s.valve.target % MAX_TARGET) + 1) as number; // 一定不等于目标
    const failed = shiftPull(dial(s, gaugeToBank(wrong)), 0);
    expect(failed.game.activeEnding?.id).toBe('BE-01');
    const back = shiftRewind(failed);
    expect(back.game.activeEnding).toBeNull();
    expect(back.game.collected).toEqual(['BE-01']);
    expect(back.game.deathCount).toBe(1);
    expect(back.valve.round).toBe(1);
    expect(back.valve.flips).toBe(0);
    expect(back.valve.switches.every((on) => !on)).toBe(true);
    // 多轮下目标会换（防背板）
    const targets = new Set<number>();
    let cur = s;
    for (let i = 0; i < 6; i++) {
      targets.add(cur.valve.target);
      cur = shiftRewind(shiftPull(dial(cur, gaugeToBank(((cur.valve.target % MAX_TARGET) + 1) as number))));
    }
    expect(targets.size).toBeGreaterThan(1);
  });

  it('阀门恢复后开关锁死，再拨再拉都是空操作', () => {
    const s = restored();
    expect(canFlip(s)).toBe(false);
    expect(shiftFlip(s, 0)).toBe(s);
    expect(shiftPull(s)).toBe(s);
  });
});

describe('值班流程 · 伪声助手', () => {
  it('通风恢复之前，监控回路没电：举证和开门都是空操作', () => {
    const s = shiftWithTarget(5);
    expect(isMonitorPowered(s)).toBe(false);
    expect(canEngageAssistant(s)).toBe(false);
    expect(shiftTrust(s)).toBe(s);
    expect(shiftPresent(s, keyLine(s))).toBe(s);
  });

  it('300 个种子：每份日志恰有一行可驳回，举证它必成立，举证其余任一行必是轻信伪声', () => {
    for (let seed = 0; seed < 300; seed++) {
      const s = restored(seed);
      const lines = s.assistant.scenario.lines;
      expect(validateScenario(s.assistant.scenario).ok).toBe(true);
      expect(lines.filter(isContradiction)).toHaveLength(1);
      for (const line of lines) {
        const after = shiftPresent(s, line.id, 1);
        if (isContradiction(line)) {
          expect(after.assistant.status).toBe('refuted');
          expect(after.assistant.refutedLine).toBe(line.id);
          expect(after.assistant.rules.length).toBeGreaterThan(0);
          expect(after.game.solved.assistant).toBe(true);
          expect(after.game.activeEnding).toBeNull();
        } else {
          expect(after.game.activeEnding?.id).toBe('BE-02');
          expect(after.culprit).toBe('assistant');
        }
      }
    }
  });

  it('按「开门」就是轻信伪声', () => {
    const s = shiftTrust(restored(), 9);
    expect(s.game.activeEnding).toEqual({ id: 'BE-02', at: 9 });
  });

  it('误举证回退：换一份新日志，通风阀进度原样保留', () => {
    const s = restored(42);
    const normal = s.assistant.scenario.lines.find((l) => !isContradiction(l))!;
    const back = shiftRewind(shiftPresent(s, normal.id));
    expect(back.game.solved.valve).toBe(true);
    expect(back.valve).toBe(s.valve);
    expect(back.assistant.round).toBe(1);
    expect(back.assistant.status).toBe('listening');
    expect(back.assistant.scenario.seed).toBe(assistantSeed(s.game.seed, 1));
    expect(back.assistant.scenario.lines).not.toEqual(s.assistant.scenario.lines);
  });

  it('驳回成立后不能再开门、再举证', () => {
    const s = restored(8);
    const done = shiftPresent(s, keyLine(s));
    expect(canEngageAssistant(done)).toBe(false);
    expect(shiftTrust(done)).toBe(done);
  });
});

describe('值班流程 · 氧气、演出锁与回退', () => {
  it('氧气耗尽是 #BE-06，不归咎任何工位；回退补满氧气、工位进度不动', () => {
    const s = dial(shiftWithTarget(2), gaugeToBank(5));
    const dead = shiftTick(s, DEFAULT_OXYGEN_MS, 77);
    expect(dead.game.activeEnding).toEqual({ id: 'BE-06', at: 77 });
    expect(dead.culprit).toBeNull();
    const back = shiftRewind(dead);
    expect(back.game.oxygen.remainingMs).toBe(DEFAULT_OXYGEN_MS);
    expect(back.valve).toBe(s.valve);
  });

  it('坏结局演出期间，拨、拉、举证、开门、计时都不改变局面', () => {
    const s = restored(13);
    const dead = shiftTrust(s, 0);
    expect(shiftFlip(dead, 1)).toBe(dead);
    expect(shiftPull(dead)).toBe(dead);
    expect(shiftPresent(dead, keyLine(dead))).toBe(dead);
    expect(shiftTrust(dead)).toBe(dead);
    expect(shiftTick(dead, 5000, 10)).toBe(dead);
  });

  it(`演出满 ${BAD_ENDING_DURATION_MS / 1000} 秒才自动回退`, () => {
    const dead = shiftTrust(restored(4), 1000);
    expect(shiftAutoRewind(dead, 1000 + BAD_ENDING_DURATION_MS - 1)).toBe(dead);
    expect(shiftAutoRewind(dead, 1000 + BAD_ENDING_DURATION_MS).game.activeEnding).toBeNull();
  });

  it('同一个结局死两次，档案只记一份，死亡次数照记', () => {
    let s = restored(6);
    s = shiftRewind(shiftTrust(s));
    s = shiftRewind(shiftTrust(s));
    expect(s.game.collected).toEqual(['BE-02']);
    expect(s.game.deathCount).toBe(2);
  });

  it('没有结局在演时，回退是空操作', () => {
    const s = shiftWithTarget(1);
    expect(shiftRewind(s)).toBe(s);
  });
});

describe('值班流程 · 本单新增文案', () => {
  const KEYS: TextKey[] = [
    'valve.prompt',
    'valve.gauge',
    'valve.relay',
    'valve.pull',
    'valve.switch',
    'valve.hint',
    'valve.stages',
    'valve.stage',
    'assistant.speaker',
    'assistant.cut',
    'assistant.refuted',
    'log.title',
    'log.pick',
    'log.solved',
    'console.oxygen.running',
    'console.oxygen.low',
    'ending.rewind',
    'ending.BE-01.caption',
    'ending.BE-02.caption',
    'ending.BE-05.caption',
    'ending.BE-06.caption',
  ];
  const SKINS: Skin[] = ['night-shift', 'museum'];

  it('两种皮肤下都完整渲染：参数填满、不留占位、0 术语', () => {
    const params = { target: 19, value: 19, count: 3, limit: 20, rule: '第四条', step: 2, goal: 3, index: 1, state: '1', done: 1 };
    for (const skin of SKINS) {
      for (const key of KEYS) {
        const text = resolveText(key, { locale: 'zh-CN', skin }, params);
        expect(text, `${skin}/${key}`).not.toMatch(/\{\w+\}/);
        expect(text.trim().length, `${skin}/${key}`).toBeGreaterThan(0);
        expect(hasTerm(text), `${skin}/${key}: ${text}`).toBe(false);
      }
    }
  });

  it('科技馆皮肤为需要换语气的键都写了自己的措辞', () => {
    const differs = (key: TextKey) =>
      resolveText(key, { locale: 'zh-CN', skin: 'museum' }) !== resolveText(key, { locale: 'zh-CN', skin: 'night-shift' });
    for (const key of KEYS.filter((k) => k.startsWith('ending.BE') || k.startsWith('assistant.') || k === 'valve.gauge')) {
      expect(differs(key), key).toBe(true);
    }
  });

  it('日志文本两种皮肤 0 术语（抽 50 局）', () => {
    for (let seed = 0; seed < 50; seed++) {
      const s = restored(seed);
      for (const skin of SKINS) {
        for (const line of s.assistant.scenario.lines) {
          expect(hasTerm(renderLine(line, { locale: 'zh-CN', skin }))).toBe(false);
        }
      }
    }
  });
});

// ─────────────────────────── 谜题三 · 配电板 ───────────────────────────

/** 伪声助手已被驳回、配电板上电的一局。 */
function powered(seed: string | number = 7): ShiftState {
  const s = restored(seed);
  return shiftPresent(s, keyLine(s));
}

function wireAll(s: ShiftState, wires: Array<[string, string]>): ShiftState {
  return wires.reduce((acc, [a, b]) => shiftWire(acc, a, b), s);
}

const DOOR_OK: Array<[string, string]> = [
  ['in:LIFE', 's1.in0'],
  ['in:PRESSURE', 's1.in1'],
  ['in:ALARM', 'v1.in0'],
  ['s1.out', 's2.in0'],
  ['v1.out', 's2.in1'],
  ['s2.out', 'out:DOOR'],
];
const DOOR_NO_INVERT: Array<[string, string]> = [
  ['in:LIFE', 's1.in0'],
  ['in:PRESSURE', 's1.in1'],
  ['s1.out', 's2.in0'],
  ['in:ALARM', 's2.in1'],
  ['s2.out', 'out:DOOR'],
];
const ESCAPE_OK: Array<[string, string]> = [
  ['in:ALARM', 'u1.in0'],
  ['in:ALARM', 'u1.in1'],
  ['in:LIFE', 'u2.in0'],
  ['u1.out', 'u2.in1'],
  ['u2.out', 'u3.in0'],
  ['u2.out', 'u3.in1'],
  ['u3.out', 'out:HATCH'],
];

describe('值班流程 · 防爆门配电板与逃生舱口', () => {
  it('伪声助手驳回之前配电板不上电，接线、试电、拉杆都是空操作', () => {
    for (const s of [shiftWithTarget(3), restored(3)]) {
      expect(isBoardPowered(s)).toBe(false);
      expect(canWire(s)).toBe(false);
      expect(shiftWire(s, 'in:LIFE', 's1.in0')).toBe(s);
      expect(shiftProbe(s, 'LIFE')).toBe(s);
      expect(shiftSelfCheck(s, 10)).toBe(s);
    }
    const p = powered(3);
    expect(isBoardPowered(p)).toBe(true);
    expect(p.circuit.stage).toBe('blastDoor');
    expect(p.circuit.wires).toEqual([]);
  });

  it('接线：同一对接头再接一次即拆（与先后顺序无关）；同一接头、陌生接头、超出线数都不动', () => {
    const p = powered();
    const one = shiftWire(p, 'in:LIFE', 's1.in0');
    expect(one.circuit.wires).toHaveLength(1);
    expect(shiftWire(one, 's1.in0', 'in:LIFE').circuit.wires).toHaveLength(0);
    expect(shiftWire(p, 's1.in0', 's1.in0')).toBe(p);
    expect(shiftWire(p, 'in:LIFE', 'u1.in0')).toBe(p); // 逃生段的件此时不在板上
    expect(shiftWire(p, 'in:LIFE', 'v1.in1')).toBe(p); // 反相件只有一只脚
    const ports = ['in:LIFE', 'in:PRESSURE', 'in:ALARM', 's1.in0', 's1.in1', 's2.in0', 's2.in1', 'p1.in0', 'p1.in1', 'v1.in0', 'v2.in0', 's1.out', 's2.out'];
    let full = p;
    outer: for (const a of ports) {
      for (const b of ports) {
        if (a < b) full = shiftWire(full, a, b);
        if (full.circuit.wires.length >= MAX_WIRES) break outer;
      }
    }
    expect(full.circuit.wires).toHaveLength(MAX_WIRES);
    expect(shiftWire(full, 'p1.out', 'out:DOOR')).toBe(full);
  });

  it('试电：拨动传感器，门灯随之变化；不盖章、不记验收', () => {
    let s = wireAll(powered(), DOOR_OK);
    expect(circuitProbe(s).outputs['out:DOOR']).toBe(false);
    s = shiftProbe(shiftProbe(s, 'LIFE'), 'PRESSURE');
    expect(circuitProbe(s).outputs['out:DOOR']).toBe(true);
    s = shiftProbe(s, 'ALARM');
    expect(circuitProbe(s).outputs['out:DOOR']).toBe(false);
    expect(s.game.activeEnding).toBeNull();
    expect(s.circuit.lastCheck).toBeNull();
    expect(shiftProbe(s, 'HATCH')).toBe(s);
  });

  it('隐患预警：短接的线与成环的线在拉杆前就能看到', () => {
    const s = wireAll(powered(), [...DOOR_OK, ['in:LIFE', 'in:ALARM']]);
    expect(circuitFaults(s).short).toContain('in:ALARM~in:LIFE');
    const twoFeeds = wireAll(powered(), [['in:LIFE', 's1.in0'], ['in:ALARM', 's1.in0']]);
    expect(circuitFaults(twoFeeds).short).toHaveLength(2);
    const loop = wireAll(powered(), [['v1.out', 'v2.in0'], ['v2.out', 'v1.in0']]);
    expect(circuitFaults(loop).loop).toHaveLength(2);
    expect(circuitFaults(wireAll(powered(), DOOR_OK))).toEqual({ short: [], loop: [] });
  });

  it('逃生舱口：照守则练习台「并脚」——先把两只脚连在一起再接一路信号——拉杆即收工（插队修复）', () => {
    const s1 = shiftSelfCheck(wireAll(powered(), DOOR_OK), 10);
    expect(s1.circuit.stage).toBe('escape');
    const tied: Array<[string, string]> = [
      ['u1.in0', 'u1.in1'],
      ['in:ALARM', 'u1.in0'],
      ['in:LIFE', 'u2.in0'],
      ['u1.out', 'u2.in1'],
      ['u3.in0', 'u3.in1'],
      ['u2.out', 'u3.in0'],
      ['u3.out', 'out:HATCH'],
    ];
    const wired = wireAll(s1, tied);
    expect(wired.circuit.wires).toHaveLength(7);
    expect(circuitFaults(wired)).toEqual({ short: [], loop: [] });
    // 试电：活体在线、无警报 → 舱口来电；并脚线跟着发光
    const lit = shiftProbe(wired, 'LIFE');
    expect(circuitProbe(lit).outputs['out:HATCH']).toBe(true);
    expect(circuitProbe(lit).pins['u1.in1']).toBe(false);
    expect(circuitProbe(shiftProbe(wired, 'ALARM')).pins['u1.in1']).toBe(true);
    const s2 = shiftSelfCheck(wired, 20);
    expect(s2.circuit.lastCheck?.result.status).toBe('pass');
    expect(s2.game.solved.escape).toBe(true);
    expect(s2.game.activeEnding).toBeNull();
  });

  it('隐患预警认并脚：并在一起的脚吃两路电，两路电之间的线冒火花；经并脚成环的那一路线标成环', () => {
    const s1 = shiftSelfCheck(wireAll(powered(), DOOR_OK), 10);
    const twoFeeds = wireAll(s1, [
      ['u1.in0', 'u1.in1'],
      ['in:ALARM', 'u1.in0'],
      ['in:LIFE', 'u1.in1'],
      ['in:LIFE', 'u2.in0'],
    ]);
    // 只有两路电之间那一路冒火花；活体接到 u2 的那根线不在这一路上
    expect([...circuitFaults(twoFeeds).short].sort()).toEqual(['in:ALARM~u1.in0', 'in:LIFE~u1.in1', 'u1.in0~u1.in1']);
    const loop = wireAll(s1, [
      ['in:LIFE', 'u2.in0'],
      ['u4.in0', 'u4.in1'],
      ['u4.out', 'u4.in1'],
      ['u4.out', 'u2.in1'],
    ]);
    expect(circuitFaults(loop).short).toEqual([]);
    expect([...circuitFaults(loop).loop].sort()).toEqual(['u4.in0~u4.in1', 'u4.in1~u4.out']);
    expect(previewSelfCheck(loop).status).toBe('bad-ending');
  });

  it('防爆门验收通过 → 记完成、主门件烧毁换逃生段新板；逃生舱口通过 → 第一夜收工、供氧停走', () => {
    const door = wireAll(powered(), DOOR_OK);
    expect(previewSelfCheck(door).status).toBe('pass');
    const s1 = shiftSelfCheck(door, 10);
    expect(s1.game.solved.blastDoor).toBe(true);
    expect(s1.game.activeEnding).toBeNull();
    expect(s1.circuit.stage).toBe('escape');
    expect(s1.circuit.wires).toEqual([]);
    expect(s1.circuit.lastCheck?.stage).toBe('blastDoor');
    expect(Object.keys(s1.circuit.probe)).toEqual(['LIFE', 'ALARM']);
    expect(shiftWire(s1, 'in:LIFE', 's1.in0')).toBe(s1); // 烧黑的件接不上

    const s2 = shiftSelfCheck(wireAll(s1, ESCAPE_OK), 20);
    expect(s2.game.solved.escape).toBe(true);
    expect(isNightCleared(s2.game)).toBe(true);
    expect(canWire(s2)).toBe(false);
    const later = shiftTick(s2, 60_000, 30);
    expect(later.game.oxygen.remainingMs).toBe(s2.game.oxygen.remainingMs);
  });

  it('漏接反相件 → #BE-04，回退后导线、阶段、验收表原样保留；改对后通过', () => {
    const wrong = wireAll(powered(), DOOR_NO_INVERT);
    const preview = previewSelfCheck(wrong);
    const s = shiftSelfCheck(wrong, 100);
    expect(s.game.activeEnding?.id).toBe('BE-04');
    expect(s.culprit).toBe('circuit');
    expect(s.circuit.lastCheck?.result).toEqual(preview);
    expect(shiftWire(s, 'in:LIFE', 'p1.in0')).toBe(s); // 演出中动不了
    const back = shiftAutoRewind(s, 100 + BAD_ENDING_DURATION_MS);
    expect(back.game.activeEnding).toBeNull();
    expect(back.circuit.wires).toEqual(wrong.circuit.wires);
    expect(back.circuit.stage).toBe('blastDoor');
    expect(back.circuit.lastCheck?.result.status).toBe('bad-ending');
    expect(back.game.solved.valve && back.game.solved.assistant).toBe(true);
    expect(back.game.collected).toEqual(['BE-04']);
    const fixed = wireAll(back, [['in:ALARM', 's2.in1'], ['in:ALARM', 'v1.in0'], ['v1.out', 's2.in1']]);
    expect(shiftSelfCheck(fixed, 200).game.solved.blastDoor).toBe(true);
  });

  it('并联件代替串联件 → #BE-03；短接 → #BE-05；没接完 / 门焊死不盖章', () => {
    const parallel = wireAll(powered(), [
      ['in:LIFE', 'p1.in0'],
      ['in:PRESSURE', 'p1.in1'],
      ['in:ALARM', 'v1.in0'],
      ['p1.out', 's2.in0'],
      ['v1.out', 's2.in1'],
      ['s2.out', 'out:DOOR'],
    ]);
    expect(shiftSelfCheck(parallel, 1).game.activeEnding?.id).toBe('BE-03');
    const short = shiftSelfCheck(wireAll(powered(), [...DOOR_OK, ['s1.out', 'v1.out']]), 1);
    expect(short.game.activeEnding?.id).toBe('BE-05');
    expect(short.culprit).toBe('circuit');
    const half = shiftSelfCheck(wireAll(powered(), DOOR_OK.slice(0, 2)), 1);
    expect(half.game.activeEnding).toBeNull();
    expect(half.circuit.lastCheck?.result.status).toBe('incomplete');
    const sealed = shiftSelfCheck(
      wireAll(powered(), [['in:ALARM', 's1.in0'], ['in:ALARM', 'v1.in0'], ['v1.out', 's1.in1'], ['s1.out', 'out:DOOR']]),
      1,
    );
    expect(sealed.game.activeEnding).toBeNull();
    expect(sealed.circuit.lastCheck?.result.status).toBe('sealed');
  });

  it('逃生段出事回退后仍在逃生段，防爆门的完成不被扣掉', () => {
    const esc = shiftSelfCheck(wireAll(powered(), DOOR_OK), 1);
    const bad = shiftSelfCheck(wireAll(esc, [['in:LIFE', 'u1.in0'], ['in:ALARM', 'u1.in1'], ['u1.out', 'out:HATCH']]), 5);
    expect(['BE-03', 'BE-04']).toContain(bad.game.activeEnding?.id);
    const back = shiftRewind(bad);
    expect(back.circuit.stage).toBe('escape');
    expect(back.game.solved.blastDoor).toBe(true);
    expect(back.circuit.wires).toHaveLength(3);
  });

  const CIRCUIT_KEYS: TextKey[] = [
    'circuit.plate.AND',
    'circuit.plate.OR',
    'circuit.plate.NOT',
    'circuit.plate.NAND',
    'circuit.order.blastDoor',
    'circuit.order.escape',
    'circuit.burnt',
    'circuit.done',
    'circuit.hint',
    'circuit.armed',
    'circuit.port.in0',
    'circuit.port.in1',
    'circuit.port.out',
    'circuit.port.part',
    'circuit.probe',
    'circuit.probe.title',
    'circuit.warn.short',
    'circuit.warn.loop',
    'circuit.check.running',
    'circuit.check.pass',
    'circuit.check.incomplete',
    'circuit.check.sealed',
    'circuit.check.lastFail',
    'circuit.state.on',
    'circuit.state.off',
    'circuit.door.open',
    'circuit.door.shut',
    'circuit.wire',
    'circuit.selfcheck',
    'circuit.row.ok',
    'circuit.row.danger',
    'circuit.row.blocked',
    'circuit.input.LIFE',
    'circuit.input.PRESSURE',
    'circuit.input.ALARM',
    'circuit.output.DOOR',
    'circuit.output.HATCH',
    'ending.BE-03.caption',
    'ending.BE-04.caption',
    'console.oxygen.safe',
  ];

  it('配电板文本两种皮肤完整渲染、0 术语；结局短句与指令在科技馆皮肤有自己的措辞', () => {
    const params = { port: '红外活体', part: 'AND', n: 1, leg: '左脚', count: 8, output: '防爆门', a: '甲', b: '乙' };
    for (const skin of ['night-shift', 'museum'] as Skin[]) {
      for (const key of CIRCUIT_KEYS) {
        const text = resolveText(key, { locale: 'zh-CN', skin }, params);
        expect(text, `${skin}/${key}`).not.toMatch(/\{\w+\}/);
        expect(text.trim().length, `${skin}/${key}`).toBeGreaterThan(0);
        expect(hasTerm(text), `${skin}/${key}: ${text}`).toBe(false);
      }
    }
    for (const key of ['ending.BE-03.caption', 'ending.BE-04.caption', 'circuit.order.blastDoor', 'circuit.order.escape', 'circuit.burnt', 'circuit.done'] as TextKey[]) {
      expect(resolveText(key, { locale: 'zh-CN', skin: 'museum' })).not.toBe(resolveText(key, { locale: 'zh-CN', skin: 'night-shift' }));
    }
  });
});
