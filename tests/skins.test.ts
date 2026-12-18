/**
 * WO-06 · 双氛围皮肤：解析与轮换、两种皮肤 100% 共享引擎（第一夜整夜回归）、科技馆字典不串台。
 */
import { describe, expect, it } from 'vitest';

import { gaugeToBank, type SwitchBank } from '../src/engine/binaryValve';
import { isContradiction } from '../src/engine/contradiction';
import { renderDebrief } from '../src/engine/feedback';
import {
  SKINS,
  TEXT_KEYS,
  createGame,
  isNightCleared,
  isPlayTextKey,
  nextSkin,
  parseSkin,
  resolveText,
  setSkin,
  type Skin,
} from '../src/engine/gameState';
import {
  createShift,
  shiftAutoRewind,
  shiftFlip,
  shiftPresent,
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

/** 深夜值班专用的叫法，不该出现在科技馆皮肤里。 */
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
/** 允许出现的例外：拨杆上的皮肤名「深夜值班」、章节名《断电与隔离门》。 */
const scrub = (t: string) => t.replace('深夜值班', '').replace('《断电与隔离门》', '');

const PARAMS = {
  count: 2,
  total: 6,
  clock: '04:12',
  output: '大门',
  target: 25,
  weights: '16 + 8 + 1',
  bits: '11001',
  line: '00:12 展厅大门外 · 红外活体 离线',
  deaths: 1,
  minutes: 15,
  limit: 20,
  fix: '1024',
  page: 1,
  part: 'NAND',
  n: 1,
  leg: '左脚',
  port: '左脚',
  a: '左脚',
  b: '右脚',
  zone: '通风井',
  value: 3,
  state: '在线',
  weight: 16,
  rule: '第四条',
  name: '科技馆断电夜',
};

// ─────────────────────────── 操作脚本 ───────────────────────────

type Step = (s: ShiftState, now: number) => ShiftState;

const DOOR_OK: Array<[string, string]> = [
  ['in:LIFE', 's1.in0'],
  ['in:PRESSURE', 's1.in1'],
  ['in:ALARM', 'v1.in0'],
  ['s1.out', 's2.in0'],
  ['v1.out', 's2.in1'],
  ['s2.out', 'out:DOOR'],
];
const DOOR_OR: Array<[string, string]> = [
  ['in:LIFE', 'p1.in0'],
  ['in:PRESSURE', 'p1.in1'],
  ['in:ALARM', 'v1.in0'],
  ['p1.out', 's2.in0'],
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

const dial =
  (bank: (s: ShiftState) => SwitchBank): Step =>
  (s) => {
    let next = s;
    bank(s).forEach((on, i) => {
      if (next.valve.switches[i] !== on) next = shiftFlip(next, i);
    });
    return next;
  };
const wireAll =
  (wires: Array<[string, string]>): Step =>
  (s) =>
    wires.reduce((acc, [a, b]) => shiftWire(acc, a, b), s);
const unwire = wireAll; // 同一对接头再接一次即拆线
/** 等演出结束并倒带（坏结局 3 秒 + 回退 0.5 秒）。 */
const waitRewind: Step = (s, now) => shiftAutoRewind(shiftTick(s, 0, now + 4000), now + 4000);

/**
 * 第一夜整夜脚本：故意撞 BE-01、BE-02、BE-03 各一次，再一路通关。
 * 每一步都只看引擎状态，不看文本，所以两种皮肤必须走出完全一样的结果。
 */
const NIGHT_ONE: Step[] = [
  dial((s) => gaugeToBank((s.valve.target % 31) + 1)),
  (s, now) => shiftPull(s, now), // BE-01
  waitRewind,
  // WO-10B 三段加压：前两段拨对拉下，第三段拨好（步数不变，下面的步号与旧版一致）
  (s, now) => {
    let next = s;
    for (let i = 0; i < 2; i++) next = shiftPull(dial((x) => gaugeToBank(x.valve.target))(next, now), now);
    return dial((x) => gaugeToBank(x.valve.target))(next, now);
  },
  (s, now) => shiftPull(s, now),
  (s, now) => shiftTick(s, 1500, now),
  (s, now) => shiftTrust(s, now), // BE-02
  waitRewind,
  (s, now) => shiftPresent(s, s.assistant.scenario.lines.find(isContradiction)!.id, now),
  wireAll(DOOR_OR),
  (s, now) => shiftSelfCheck(s, now), // BE-03
  waitRewind,
  unwire(DOOR_OR),
  wireAll(DOOR_OK),
  (s, now) => shiftSelfCheck(s, now),
  wireAll(ESCAPE_OK),
  (s, now) => shiftSelfCheck(s, now),
];

function play(seed: string, skin: Skin, switchAt: ReadonlySet<number> = new Set()): ShiftState[] {
  let s = createShift(createGame({ seed, skin }));
  const frames: ShiftState[] = [];
  NIGHT_ONE.forEach((step, i) => {
    if (switchAt.has(i)) s = { ...s, game: setSkin(s.game, nextSkin(s.game.skin)) };
    s = step(s, 10_000 * (i + 1));
    frames.push(s);
  });
  return frames;
}

/** 去掉皮肤字段后的引擎快照，用来逐步比较。 */
function core(s: ShiftState): unknown {
  const { skin: _skin, ...game } = s.game;
  return { ...s, game };
}

// ─────────────────────────── 用例 ───────────────────────────

describe('氛围拨杆：解析与轮换', () => {
  it('两档顺序固定：深夜值班在左、科技馆在右；拨一下轮换，拨两下回原位', () => {
    expect(SKINS).toEqual(['night-shift', 'museum']);
    for (const skin of SKINS) {
      expect(nextSkin(skin)).not.toBe(skin);
      expect(nextSkin(nextSkin(skin))).toBe(skin);
    }
  });

  it('地址栏 ?skin= 只认两个名字（大小写、空格宽容），其余一律回落默认', () => {
    expect(parseSkin('museum')).toBe('museum');
    expect(parseSkin(' Museum ')).toBe('museum');
    expect(parseSkin('night-shift')).toBe('night-shift');
    for (const bad of [null, undefined, '', 'day', 'museum2', '__proto__', 'toString']) {
      expect(parseSkin(bad as string | null | undefined), String(bad)).toBeNull();
    }
    expect(createGame({ skin: parseSkin('nope') ?? undefined }).skin).toBe('night-shift');
  });

  it('切换只改皮肤，其余状态逐字段不变；切到同一皮肤不产生新对象', () => {
    const g = createGame({ seed: 'wo06' });
    const m = setSkin(g, 'museum');
    expect(m.skin).toBe('museum');
    const { skin: _a, ...restG } = g;
    const { skin: _b, ...restM } = m;
    expect(restM).toEqual(restG);
    expect(setSkin(m, 'museum')).toBe(m);
  });
});

describe('第一夜整夜回归：两种皮肤 100% 共享引擎', () => {
  const SEEDS = ['wo06-a', 'wo06-b', 'wo06-c', 'night-1', '42', 'classroom'];

  it('同一脚本在两种皮肤下逐步走出完全一样的状态，并都能通关', () => {
    for (const seed of SEEDS) {
      const night = play(seed, 'night-shift');
      const museum = play(seed, 'museum');
      night.forEach((frame, i) => expect(core(museum[i]!), `${seed} 第 ${i} 步`).toEqual(core(frame)));
      const last = night[night.length - 1]!;
      expect(isNightCleared(last.game), seed).toBe(true);
      expect(last.game.collected, seed).toEqual(['BE-01', 'BE-02', 'BE-03']);
      expect(last.game.deathCount, seed).toBe(3);
    }
  });

  it('中途来回拨氛围拨杆（每一步都拨、只在演出中拨、只拨一次）结果不变', () => {
    const everyStep = new Set(NIGHT_ONE.map((_, i) => i));
    const duringEndings = new Set([2, 7, 11]);
    for (const seed of SEEDS) {
      const base = play(seed, 'night-shift');
      for (const plan of [everyStep, duringEndings, new Set([5])]) {
        const switched = play(seed, 'night-shift', plan);
        switched.forEach((frame, i) => expect(core(frame), `${seed} 第 ${i} 步`).toEqual(core(base[i]!)));
      }
    }
  });

  it('两种皮肤的复盘档案结构一致（同样的段落、同样的开关位、同样的归档），只是措辞不同', () => {
    for (const seed of SEEDS) {
      const a = renderDebrief(play(seed, 'night-shift').at(-1)!);
      const b = renderDebrief(play(seed, 'museum').at(-1)!);
      expect(b.sections.map((x) => x.id)).toEqual(a.sections.map((x) => x.id));
      expect(b.sections.map((x) => x.bits)).toEqual(a.sections.map((x) => x.bits));
      expect(b.lessons.map((x) => x.id)).toEqual(a.lessons.map((x) => x.id));
      expect(b.sub).not.toBe(a.sub);
    }
  });
});

describe('科技馆字典不串台', () => {
  const museum = { locale: 'zh-CN' as const, skin: 'museum' as const };
  const night = { locale: 'zh-CN' as const, skin: 'night-shift' as const };

  it('科技馆皮肤的全部文本（含复盘档案的现场叙述）不出现深夜值班专用叫法', () => {
    for (const key of TEXT_KEYS) {
      const text = scrub(resolveText(key, museum, PARAMS));
      expect(NIGHT_ONLY.test(text), `${key}: ${text}`).toBe(false);
    }
  });

  it('本单补齐的键在科技馆皮肤下有自己的措辞', () => {
    for (const key of [
      'ui.oxygen',
      'ui.skin.switched',
      'assistant.glitch',
      'debrief.01.valve.scene',
      'debrief.01.assistant.h',
      'debrief.01.assistant.scene',
      'debrief.01.door.h',
      'debrief.01.door.scene',
    ] as const) {
      expect(resolveText(key, museum, PARAMS), key).not.toBe(resolveText(key, night, PARAMS));
    }
    expect(resolveText('ui.oxygen', museum)).toContain('应急灯');
    expect(resolveText('assistant.glitch', museum)).toContain('讲');
  });

  it('拨杆文案：两种皮肤都 0 术语、无漏填参数，且都点名切到了哪种夜晚', () => {
    for (const ctx of [night, museum]) {
      for (const key of ['ui.skin.label', 'ui.skin.switch', 'ui.skin.switched', 'ui.skin.night-shift', 'ui.skin.museum'] as const) {
        expect(isPlayTextKey(key)).toBe(true);
        const text = resolveText(key, ctx, { name: resolveText('ui.skin.museum', ctx) });
        expect(text, `${ctx.skin}/${key}`).not.toMatch(/\{\w+\}/);
        expect(hasTerm(text), `${ctx.skin}/${key}: ${text}`).toBe(false);
      }
      expect(resolveText('ui.skin.switched', ctx, { name: '科技馆断电夜' })).toContain('科技馆断电夜');
    }
  });
});
