import { describe, expect, it } from 'vitest';

import { gaugeToBank, type SwitchBank } from '../src/engine/binaryValve';
import { isContradiction } from '../src/engine/contradiction';
import {
  ALARM_EVERY_MS,
  CUE_IDS,
  CUE_RECIPES,
  DEBRIEF_KEYS,
  LOW_OXYGEN_RATIO,
  MAX_CUE_MS,
  MAX_LAYER_GAIN,
  cueLength,
  deriveCues,
  endingFiling,
  humLevel,
  renderDebrief,
  stampWall,
  sweepSchedule,
} from '../src/engine/feedback';
import {
  BAD_ENDING_DURATION_MS,
  DEFAULT_OXYGEN_MS,
  ENDING_IDS,
  TEXT_KEYS,
  createGame,
  isPlayTextKey,
  resolveText,
  triggerEnding,
  type Skin,
} from '../src/engine/gameState';
import {
  createShift,
  shiftAutoRewind,
  shiftFlip,
  shiftPresent,
  shiftProbe,
  shiftPull,
  shiftSelfCheck,
  shiftTick,
  shiftTrust,
  shiftWire,
  type ShiftState,
} from '../src/engine/shift';

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const hasTerm = (t: string) => BANNED_CASE_INSENSITIVE.test(t) || BANNED_CASE_SENSITIVE.test(t);
const SKINS: Skin[] = ['night-shift', 'museum'];

function dial(s: ShiftState, bank: SwitchBank): ShiftState {
  let next = s;
  bank.forEach((on, i) => {
    if (next.valve.switches[i] !== on) next = shiftFlip(next, i);
  });
  return next;
}

function fresh(seed: string | number = 7, skin: Skin = 'night-shift'): ShiftState {
  return createShift(createGame({ seed, skin }));
}

function restored(seed: string | number = 7, skin: Skin = 'night-shift'): ShiftState {
  let s = fresh(seed, skin);
  while (!s.game.solved.valve) s = shiftPull(dial(s, gaugeToBank(s.valve.target)));
  return s;
}

function powered(seed: string | number = 7, skin: Skin = 'night-shift'): ShiftState {
  const s = restored(seed, skin);
  const hit = s.assistant.scenario.lines.find(isContradiction)!;
  return shiftPresent(s, hit.id);
}

const wireAll = (s: ShiftState, wires: Array<[string, string]>) => wires.reduce((acc, [a, b]) => shiftWire(acc, a, b), s);

const DOOR_OK: Array<[string, string]> = [
  ['in:LIFE', 's1.in0'],
  ['in:PRESSURE', 's1.in1'],
  ['in:ALARM', 'v1.in0'],
  ['s1.out', 's2.in0'],
  ['v1.out', 's2.in1'],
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

function cleared(seed: string | number = 7, skin: Skin = 'night-shift'): ShiftState {
  const door = shiftSelfCheck(wireAll(powered(seed, skin), DOOR_OK), 10);
  return shiftSelfCheck(wireAll(door, ESCAPE_OK), 20);
}

describe('声音配方', () => {
  it('每个声音都有配方；不超过 3 秒演出、单层增益有上限、频率在可听范围', () => {
    expect(Object.keys(CUE_RECIPES).sort()).toEqual([...CUE_IDS].sort());
    for (const id of CUE_IDS) {
      const layers = CUE_RECIPES[id];
      expect(layers.length, id).toBeGreaterThan(0);
      expect(cueLength(id), id).toBeLessThanOrEqual(MAX_CUE_MS);
      for (const l of layers) {
        expect(l.gain, id).toBeGreaterThan(0);
        expect(l.gain, id).toBeLessThanOrEqual(MAX_LAYER_GAIN);
        expect(l.at, id).toBeGreaterThanOrEqual(0);
        expect(l.dur, id).toBeGreaterThan(l.attack);
        for (const f of [l.freq, l.toFreq ?? l.freq]) {
          expect(f, id).toBeGreaterThanOrEqual(20);
          expect(f, id).toBeLessThanOrEqual(12_000);
        }
      }
    }
  });

  it('每个坏结局都有自己的一层，且盖章那一下在第一时间响', () => {
    for (const id of ENDING_IDS) expect(CUE_RECIPES[`ending.${id}`].length).toBeGreaterThan(0);
    expect(Math.min(...CUE_RECIPES.stamp.map((l) => l.at))).toBe(0);
  });

  it('敲门声排在拉阀成功之后（隔离门那边稍后才有动静）', () => {
    expect(Math.min(...CUE_RECIPES.knock.map((l) => l.at))).toBeGreaterThanOrEqual(1000);
  });
});

describe('状态 → 声音', () => {
  it('拨一次开关咔哒一声；前两段到位一声吸合，第三段：通风 + 敲门', () => {
    const s = fresh();
    expect(deriveCues(s, shiftFlip(s, 0))).toEqual(['toggle']);
    // WO-10B 三段加压：前两段到位是一声继电器吸合 + 进气，第三段才是通风 + 敲门
    let cur = s;
    for (let step = 1; step <= 3; step++) {
      const ready = dial(cur, gaugeToBank(cur.valve.target));
      const next = shiftPull(ready);
      expect(deriveCues(ready, next)).toEqual(step < 3 ? ['valveStage'] : ['valveOpen', 'knock']);
      cur = next;
    }
    // 开关弹回 0 不算拨动，不响咔哒
    expect(cur.game.solved.valve).toBe(true);
  });

  it('同一帧（没有变化）不响；氧气正常流逝不响', () => {
    const s = fresh();
    expect(deriveCues(s, s)).toEqual([]);
    expect(deriveCues(s, shiftTick(s, 1000, 1000))).toEqual([]);
  });

  it('举证驳回成立：拍桌 + 助手卡带乱码', () => {
    const s = restored();
    const hit = s.assistant.scenario.lines.find(isContradiction)!;
    expect(deriveCues(s, shiftPresent(s, hit.id))).toEqual(['objection', 'glitch']);
  });

  it('每个坏结局：盖章 + 该结局专属的一层，且不夹带操作声；倒带响一次', () => {
    const s = fresh();
    const wrong = gaugeToBank((s.valve.target % 31) + 1);
    const bad = shiftPull(dial(s, wrong), 100);
    expect(deriveCues(dial(s, wrong), bad)).toEqual(['stamp', 'ending.BE-01']);
    // 演出中继续操作：引擎空操作，不响
    expect(deriveCues(bad, shiftFlip(bad, 0))).toEqual([]);
    const back = shiftAutoRewind(bad, 100 + BAD_ENDING_DURATION_MS);
    expect(deriveCues(bad, back)).toEqual(['rewind']);

    const r = restored();
    expect(deriveCues(r, shiftTrust(r, 5))).toEqual(['stamp', 'ending.BE-02']);
    const oxy = shiftTick(fresh(), DEFAULT_OXYGEN_MS, 9);
    expect(deriveCues(fresh(), oxy)).toEqual(['stamp', 'ending.BE-06']);
  });

  it('配电板：接线咔、拆线、短接冒火花、试电、主门件烧毁、通关交班铃', () => {
    const p = powered();
    const one = shiftWire(p, 'in:LIFE', 's1.in0');
    expect(deriveCues(p, one)).toEqual(['clip']);
    expect(deriveCues(one, shiftWire(one, 'in:LIFE', 's1.in0'))).toEqual(['unclip']);
    const short = shiftWire(one, 'in:LIFE', 'v1.out');
    expect(deriveCues(one, short)).toEqual(['clip', 'spark']);
    expect(deriveCues(p, shiftProbe(p, 'LIFE'))).toEqual(['probe']);

    const door = wireAll(p, DOOR_OK);
    const escape = shiftSelfCheck(door, 10);
    expect(deriveCues(door, escape)).toEqual(['burnout']);
    const ready = wireAll(escape, ESCAPE_OK);
    expect(deriveCues(ready, shiftSelfCheck(ready, 20))).toEqual(['clear']);
  });

  it('供氧告警：跌破告警线响一次，之后每 30 秒再响；回满不响；通关后不响', () => {
    const s = fresh();
    const lowMs = DEFAULT_OXYGEN_MS * LOW_OXYGEN_RATIO;
    const justAbove = shiftTick(s, DEFAULT_OXYGEN_MS - lowMs - 100, 1);
    expect(deriveCues(s, justAbove)).toEqual([]);
    const crossed = shiftTick(justAbove, 200, 2);
    expect(deriveCues(justAbove, crossed)).toEqual(['alarm']);
    const quiet = shiftTick(crossed, 1000, 3);
    expect(deriveCues(crossed, quiet)).toEqual([]);
    let t = quiet;
    let alarms = 0;
    for (let i = 0; i < ALARM_EVERY_MS / 1000; i++) {
      const n = shiftTick(t, 1000, 4 + i);
      alarms += deriveCues(t, n).filter((c) => c === 'alarm').length;
      t = n;
    }
    expect(alarms).toBe(1);

    const done = cleared();
    expect(deriveCues(done, shiftTick(done, 60_000, 99))).toEqual([]);
  });
});

describe('自检扫描节奏与底噪', () => {
  it('通过：每行一声滴答，最后一声通过音；时刻与行间隔一致', () => {
    expect(sweepSchedule(8, -1, 160)).toEqual([
      ...Array.from({ length: 8 }, (_, i) => ({ cue: 'sweepTick', at: i * 160 })),
      { cue: 'sweepPass', at: 8 * 160 },
    ]);
  });

  it('出事：扫到出事行换成刺耳一声并停住，后面的行不响', () => {
    const plan = sweepSchedule(8, 3, 160);
    expect(plan).toEqual([
      { cue: 'sweepTick', at: 0 },
      { cue: 'sweepTick', at: 160 },
      { cue: 'sweepTick', at: 320 },
      { cue: 'sweepFail', at: 480 },
    ]);
    expect(sweepSchedule(0, -1, 160)).toEqual([]);
  });

  it('底噪：开机前无；盖章时掐断；告警时更压抑；通关后降下来', () => {
    const g = createGame();
    expect(humLevel(g, false)).toBe(0);
    expect(humLevel(g, true)).toBe(1);
    expect(humLevel(triggerEnding(g, 'BE-01', 0), true)).toBe(0);
    const low = shiftTick(fresh(), DEFAULT_OXYGEN_MS * 0.9, 1).game;
    expect(humLevel(low, true)).toBeGreaterThan(1);
    expect(humLevel(cleared().game, true)).toBeLessThan(1);
    expect(humLevel(cleared().game, true)).toBeGreaterThan(0);
  });
});

describe('盖章墙', () => {
  it('6 格按编号排列，只有收过的格子算归档', () => {
    let g = createGame();
    expect(stampWall(g).map((x) => x.filed)).toEqual([false, false, false, false, false, false]);
    g = triggerEnding(g, 'BE-04', 0);
    const wall = stampWall(g);
    expect(wall.map((x) => x.id)).toEqual([...ENDING_IDS]);
    expect(wall.filter((x) => x.filed).map((x) => x.id)).toEqual(['BE-04']);
    expect(wall[3]).toMatchObject({ title: 'ending.BE-04', caption: 'ending.BE-04.caption' });
  });

  it('盖章时分辨新档案入柜 / 柜里已有；不在盖章时为空', () => {
    const g = createGame();
    const first = triggerEnding(g, 'BE-02', 0);
    expect(endingFiling(g, first)).toBe('new');
    const back = { ...first, activeEnding: null };
    expect(endingFiling(back, triggerEnding(back, 'BE-02', 1))).toBe('again');
    expect(endingFiling(back, triggerEnding(back, 'BE-05', 1))).toBe('new');
    expect(endingFiling(g, g)).toBeNull();
    expect(endingFiling(first, first)).toBeNull();
  });

  it('盖章墙与「入柜」文案两种皮肤 0 术语、参数填满', () => {
    const keys = TEXT_KEYS.filter((k) => /^(wall|sound|printer|ending\.filed)\./.test(k) || k === 'circuit.check.previous');
    expect(keys.length).toBeGreaterThanOrEqual(13);
    for (const skin of SKINS) {
      for (const key of keys) {
        expect(isPlayTextKey(key)).toBe(true);
        const text = resolveText(key, { locale: 'zh-CN', skin }, { count: 2, total: 6, clock: '04:12', output: '防爆门' });
        expect(text, `${skin} ${key}`).not.toMatch(/\{\w+\}/);
        expect(text.trim().length).toBeGreaterThan(0);
        expect(hasTerm(text), `${skin} ${key}: ${text}`).toBe(false);
      }
    }
  });
});

describe('《异常复盘档案 #01》', () => {
  it('用本局真实档位写出二进制串和亮起的刻度', () => {
    for (const seed of [1, 7, 'wo05', 'abc', 42]) {
      const s = cleared(seed);
      const doc = renderDebrief(s);
      const valve = doc.sections.find((x) => x.id === 'valve')!;
      const target = s.valve.target;
      const expected = target.toString(2).padStart(5, '0');
      expect(valve.bits?.text).toBe(expected);
      expect(valve.bits?.weights).toEqual([16, 8, 4, 2, 1]);
      expect(valve.bits!.on.reduce((sum, on, i) => sum + (on ? valve.bits!.weights[i]! : 0), 0)).toBe(target);
      expect(valve.scene).toContain(String(target));
      // 三段档位依次写进现场
      expect(s.valve.cleared).toHaveLength(3);
      expect(valve.scene).toContain(s.valve.cleared.join(' → '));
      expect(valve.notes[0]).toContain(expected);
    }
  });

  it('伪声助手一节引用玩家亲手圈出的那一行', () => {
    const s = cleared(9);
    const doc = renderDebrief(s);
    const line = s.assistant.scenario.lines.find((l) => l.id === s.assistant.refutedLine)!;
    expect(line).toBeTruthy();
    const scene = doc.sections.find((x) => x.id === 'assistant')!.scene;
    expect(scene).toContain(line.clock);
  });

  it('五节顺序固定；本班归档按收集顺序列出，零事故时给空柜说明', () => {
    const clean = renderDebrief(cleared());
    expect(clean.sections.map((x) => x.id)).toEqual(['valve', 'assistant', 'door', 'escape', 'loop']);
    expect(clean.lessons).toEqual([]);
    expect(clean.noLessons.length).toBeGreaterThan(0);

    const s = cleared();
    const scarred = { ...s, game: { ...s.game, collected: ['BE-01', 'BE-04'] as const, deathCount: 3 } } as unknown as ShiftState;
    const doc = renderDebrief(scarred);
    expect(doc.lessons.map((l) => l.id)).toEqual(['BE-01', 'BE-04']);
    expect(doc.lessons[0]!.title).toBe('#BE-01 错码释气');
    expect(doc.stats).toContain('出事 3 次');
    expect(doc.stats).toContain('2/6');
  });

  it('档案正文揭示术语（只在复盘档案里）；附页悬念指向 1024 号与 019', () => {
    const doc = renderDebrief(cleared());
    const body = doc.sections.flatMap((x) => [x.scene, ...x.notes]).join('\n');
    for (const term of ['二进制', '比特', '与门', '或门', '非门', '真值表', '与非门', 'NAND', 'Nand to Tetris']) {
      expect(body, term).toContain(term);
    }
    expect(doc.sections.find((x) => x.id === 'escape')!.notes[0]).toContain('2 × 2 = 4');
    const tail = doc.tail.join('\n');
    expect(tail).toContain('1024');
    expect(tail).toContain('1023');
    expect(tail).toContain('019');
    expect(doc.next).toContain('1024 号幽灵节点');
    // 现场与附页是玩家世界里的话，不该夹术语
    for (const x of doc.sections) expect(hasTerm(x.scene), x.scene).toBe(false);
    expect(hasTerm(tail)).toBe(false);
  });

  it('两种皮肤都完整渲染：无残留占位、无空文本；档案键都归复盘档案', () => {
    for (const skin of SKINS) {
      const doc = renderDebrief(cleared('wo05', skin));
      const all = [
        doc.title,
        doc.sub,
        doc.stats,
        doc.sceneLabel,
        doc.noteLabel,
        ...doc.sections.flatMap((x) => [x.heading, x.scene, ...x.notes]),
        doc.lessonsHeading,
        doc.noLessons,
        doc.tailHeading,
        ...doc.tail,
        doc.next,
        doc.close,
      ];
      for (const text of all) {
        expect(text.trim().length, skin).toBeGreaterThan(0);
        expect(text, skin).not.toMatch(/\{\w+\}/);
      }
    }
    for (const key of DEBRIEF_KEYS) {
      expect(TEXT_KEYS).toContain(key);
      expect(isPlayTextKey(key)).toBe(false);
    }
    expect(renderDebrief(cleared('x', 'museum')).tail[0]).toContain('展柜');
  });
});
