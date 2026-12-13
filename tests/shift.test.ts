import { describe, expect, it } from 'vitest';

import { DEFAULT_FLIP_BUDGET, MAX_TARGET, gaugeToBank, type SwitchBank } from '../src/engine/binaryValve';
import { isContradiction, renderLine, validateScenario } from '../src/engine/contradiction';
import {
  BAD_ENDING_DURATION_MS,
  DEFAULT_OXYGEN_MS,
  createGame,
  resolveText,
  type Skin,
  type TextKey,
} from '../src/engine/gameState';
import {
  assistantSeed,
  canEngageAssistant,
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
const BANNED_CASE_SENSITIVE = /\b(NAND|AND|OR|NOT|XOR)\b/;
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

/** 通风阀已恢复的一局。 */
function restored(seed: string | number = 7): ShiftState {
  const s = shiftWithTarget(seed);
  return shiftPull(dial(s, gaugeToBank(s.valve.target)));
}

function keyLine(s: ShiftState): string {
  const hit = s.assistant.scenario.lines.find(isContradiction);
  if (!hit) throw new Error('场景没有可举证行');
  return hit.id;
}

describe('值班流程 · 通风阀', () => {
  it('每个目标档位：拨出正确组合必定恢复，其余 31 种组合拉下必定错码释气', () => {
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
          expect(pulled.game.solved.valve).toBe(true);
          expect(pulled.game.activeEnding).toBeNull();
          expect(valveReadback(pulled)).toBe(target);
          expect(isMonitorPowered(pulled)).toBe(true);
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
    const params = { target: 19, value: 19, count: 3, limit: 20, weight: 16, rule: '第四条' };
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
