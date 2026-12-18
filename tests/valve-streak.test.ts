/**
 * WO-10B · 二进制阀门重做：开关只显示 0 / 1、守则第七条讲清每一格值多少、三段加压连续拉对才算恢复。
 */
import { describe, expect, it } from 'vitest';
import {
  ALL_OFF,
  DEFAULT_FLIP_BUDGET,
  MAX_TARGET,
  MIN_TARGET,
  SWITCH_COUNT,
  VALVE_STREAK,
  bankToGauge,
  createValve,
  flipSwitch,
  gaugeToBank,
  nextTarget,
  pullValve,
  retryValve,
  setSwitches,
  type SwitchBank,
  type ValveState,
} from '../src/engine/binaryValve';
import { createGame, resolveText, type Skin, type TextKey } from '../src/engine/gameState';
import { NIGHT1_RULEBOOK, pageText, renderPage } from '../src/engine/rulebook';
import {
  createShift,
  shiftFlip,
  shiftPull,
  shiftRewind,
  valveProgress,
  valveReadback,
  type ShiftState,
} from '../src/engine/shift';

const SKINS: Skin[] = ['night-shift', 'museum'];
const BANNED = /二进制|逻辑门|真值表|布尔|比特|位运算|位权|算法|binary|boolean|\bbits?\b/i;

function dial(s: ShiftState, bank: SwitchBank): ShiftState {
  let next = s;
  bank.forEach((on, i) => {
    if (next.valve.switches[i] !== on) next = shiftFlip(next, i);
  });
  return next;
}

const pullRight = (v: ValveState) => pullValve(setSwitches(v, gaugeToBank(v.target)));
const wrongOf = (t: number) => (t % MAX_TARGET) + 1;

describe('三段加压（引擎）', () => {
  it('连续拉对三段才恢复；中间每段到位：开关弹回 0、计数归零、换一个没出过的档位', () => {
    for (let seed = 0; seed < 300; seed++) {
      let v = createValve(seed);
      expect(v.streakGoal).toBe(VALVE_STREAK);
      const seen: number[] = [];
      for (let step = 1; step <= VALVE_STREAK; step++) {
        expect(v.status).toBe('adjusting');
        expect(v.cleared).toEqual(seen);
        const target = v.target;
        expect(seen).not.toContain(target);
        v = pullRight(v);
        seen.push(target);
        expect(v.cleared).toEqual(seen);
        expect(v.ending).toBeNull();
        if (step < VALVE_STREAK) {
          expect(v.status).toBe('adjusting');
          expect(v.switches).toEqual(ALL_OFF);
          expect(v.flips).toBe(0);
        }
      }
      expect(v.status).toBe('restored');
      expect(bankToGauge(v.switches)).toBe(seen[seen.length - 1]);
      expect(new Set(seen).size).toBe(VALVE_STREAK);
    }
  });

  it('任何一段拉错都是 #BE-01；倒带后三段从头、换一组新档位、开关与计数归零', () => {
    for (let wrongAt = 0; wrongAt < VALVE_STREAK; wrongAt++) {
      let v = createValve(`wrong-${wrongAt}`);
      for (let i = 0; i < wrongAt; i++) v = pullRight(v);
      const before = v.target;
      const bad = pullValve(setSwitches(v, gaugeToBank(wrongOf(v.target))));
      expect(bad.status).toBe('failed');
      expect(bad.ending).toBe('BE-01');
      const back = retryValve(bad);
      expect(back.cleared).toEqual([]);
      expect(back.status).toBe('adjusting');
      expect(back.switches).toEqual(ALL_OFF);
      expect(back.flips).toBe(0);
      expect(back.round).toBe(bad.round + 1);
      expect(typeof before).toBe('number');
    }
  });

  it('继电器按段计数：每段最多拨到上限都不熔断，第上限 + 1 次才熔断', () => {
    let v = createValve('budget');
    for (let step = 0; step < VALVE_STREAK - 1; step++) {
      // 这一段先乱拨到只剩 5 次，再拨对：前面段的拨动不连坐
      for (let i = 0; i < DEFAULT_FLIP_BUDGET - SWITCH_COUNT; i++) v = flipSwitch(v, 0);
      v = setSwitches(v, gaugeToBank(v.target));
      expect(v.status).toBe('adjusting');
      v = pullValve(v);
      expect(v.flips).toBe(0);
    }
    for (let i = 0; i < DEFAULT_FLIP_BUDGET; i++) v = flipSwitch(v, i % SWITCH_COUNT);
    expect(v.status).toBe('adjusting');
    expect(flipSwitch(v, 0).ending).toBe('BE-05');
  });

  it('无死解：任意种子、任意轮次，每段从全 0 最多 5 次拨动即可到位', () => {
    for (let seed = 0; seed < 200; seed++) {
      let v = createValve(seed, { round: seed % 7 });
      while (v.status === 'adjusting') {
        const ready = setSwitches(v, gaugeToBank(v.target));
        expect(ready.flips).toBeLessThanOrEqual(SWITCH_COUNT);
        v = pullValve(ready);
      }
      expect(v.status).toBe('restored');
    }
  });

  it('nextTarget：可复现、落在 1–31、避开同组出过的档位', () => {
    for (let seed = 0; seed < 200; seed++) {
      const avoid = [generate(seed, 0), generate(seed, 1)];
      const t = nextTarget(seed, 5, avoid);
      expect(t).toBe(nextTarget(seed, 5, avoid));
      expect(t).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(t).toBeLessThanOrEqual(MAX_TARGET);
      expect(avoid).not.toContain(t);
    }
    // 极端：只剩一个档位没出过
    const all = Array.from({ length: MAX_TARGET - 1 }, (_, i) => i + 1);
    expect(nextTarget('x', 0, all)).toBe(MAX_TARGET);
    expect(() => createValve(1, { streakGoal: 0 })).toThrow();
  });
});

function generate(seed: number, round: number): number {
  return nextTarget(seed, round);
}

describe('三段加压（值班流程）', () => {
  it('前两段只推进进度、不上电；第三段恢复并回报档位；中途出事倒带后进度清零', () => {
    let s = createShift(createGame({ seed: 'wo10b' }));
    expect(valveProgress(s)).toEqual({ done: 0, goal: VALVE_STREAK, last: null });
    const first = s.valve.target;
    s = shiftPull(dial(s, gaugeToBank(first)));
    expect(valveProgress(s)).toEqual({ done: 1, goal: VALVE_STREAK, last: first });
    expect(s.game.solved.valve).toBe(false);
    expect(s.game.activeEnding).toBeNull();
    // 第二段拉错 → #BE-01，倒带后从第一段重来
    const bad = shiftPull(dial(s, gaugeToBank(wrongOf(s.valve.target))), 10);
    expect(bad.game.activeEnding?.id).toBe('BE-01');
    const back = shiftRewind(bad);
    expect(valveProgress(back)).toEqual({ done: 0, goal: VALVE_STREAK, last: null });
    expect(back.valve.switches.every((on) => !on)).toBe(true);
    // 重来三段都对
    let cur = back;
    const targets: number[] = [];
    while (!cur.game.solved.valve) {
      targets.push(cur.valve.target);
      cur = shiftPull(dial(cur, gaugeToBank(cur.valve.target)));
      expect(cur.game.activeEnding).toBeNull();
    }
    expect(targets).toHaveLength(VALVE_STREAK);
    expect(valveReadback(cur)).toBe(targets[targets.length - 1]);
    expect(cur.valve.cleared).toEqual(targets);
  });
});

describe('面板与守则文案', () => {
  const PANEL_KEYS: TextKey[] = ['valve.prompt', 'valve.hint', 'valve.stages', 'valve.stage', 'valve.gauge', 'valve.relay', 'valve.switch'];
  const params = { target: 19, value: 19, count: 3, limit: 20, step: 2, goal: 3, index: 1, state: '1', done: 1 };

  it('面板上不再出现任何加法刻度（16 / 8 / 4 / 2），也没有讲解词', () => {
    for (const skin of SKINS) {
      for (const key of PANEL_KEYS) {
        const text = resolveText(key, { locale: 'zh-CN', skin }, params);
        // 参数 19 / 20 / 3 / 2 / 1 之外不许出现 16、8、4 这类刻度数字
        expect(text, `${skin}/${key}`).not.toMatch(/(^|[^0-9])(16|8|4)([^0-9]|$)/);
        expect(text, `${skin}/${key}`).not.toMatch(/刻度/);
        expect(BANNED.test(text), `${skin}/${key}: ${text}`).toBe(false);
      }
    }
  });

  it('守则第七条讲清最右一格记 1、往左翻倍，并写明三段从头；两道 019 例子算得对', () => {
    const page = NIGHT1_RULEBOOK.findIndex((p) => p.id === 'valve');
    expect(page).toBeGreaterThanOrEqual(0);
    for (const skin of SKINS) {
      const text = pageText(renderPage(NIGHT1_RULEBOOK[page]!, { locale: 'zh-CN', skin })).join('\n');
      expect(text).toContain('最右边一格');
      expect(text).toMatch(/2、4、8、16/);
      expect(text).toContain(`${VALVE_STREAK} 段`.replace('段', skin === 'museum' ? '次' : '段'));
      expect(text).not.toMatch(/\{\w+\}/);
      expect(BANNED.test(text), text).toBe(false);
      // 例子一：读一排开关 0 0 1 1 0 = 6；例子二：19 = 1 0 0 1 1
      const rows = [...text.matchAll(/([01])[ \u00a0]([01])[ \u00a0]([01])[ \u00a0]([01])[ \u00a0]([01])/g)].map((m) => m.slice(1).map((d) => d === '1'));
      expect(rows.length).toBeGreaterThanOrEqual(2);
      expect(bankToGauge(rows[0] as unknown as SwitchBank)).toBe(6);
      expect(text.replace(/\u00a0/g, ' ')).toContain('= 6');
      expect(bankToGauge(rows[1] as unknown as SwitchBank)).toBe(19);
      expect(text.replace(/\u00a0/g, ' ')).toContain('19 就是 1 0 0 1 1');
    }
  });
});
