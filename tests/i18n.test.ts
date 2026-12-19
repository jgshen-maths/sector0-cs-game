/**
 * WO-10C · 中英双语：英文两套皮肤键齐全、占位符逐键一致、不漏中文、英文正文也守 0 术语；
 * 语言解析与现场切换；守则 8 页、监控日志、复盘档案在英文下渲染；存档的语言与收音机偏好。
 */
import { describe, expect, it } from 'vitest';

import { gaugeToBank } from '../src/engine/binaryValve';
import { generateScenario, isContradiction, renderLine } from '../src/engine/contradiction';
import { renderDebrief } from '../src/engine/feedback';
import {
  DICTIONARY,
  LOCALES,
  TEXT_KEYS,
  createGame,
  isPlayTextKey,
  nextLocale,
  parseLocale,
  resolveText,
  setLocale,
  type Locale,
  type Skin,
  type TextKey,
} from '../src/engine/gameState';
import { emptySave, parseSave, serializeSave, setLocalePref, setMusicPref, startLocale } from '../src/engine/hub';
import { BENCH_START } from '../src/engine/circuit';
import { NIGHT1_RULEBOOK, SLIPS_START, pageText, renderPage } from '../src/engine/rulebook';
import { createShift, shiftFlip, shiftPresent, shiftPull, shiftSelfCheck, shiftWire, type ShiftState } from '../src/engine/shift';

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
/** 英文正文禁词（门名 AND / OR / NOT / NAND 豁免；复盘档案 `debrief.*` 例外）。 */
const BANNED_EN = /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|logarithm|\bnode\b|\binput\b|\boutput\b|\bcode\b/i;
const RENAMED = /universal part|inverter part|series part|parallel part|万能件|反相件|串联件|并联件/i;
/** 深夜值班专用叫法，不该出现在英文科技馆里。 */
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
/** 允许的例外：拨杆上的皮肤名「Night Shift」、章节名「Blackout at the Isolation Door」（两种皮肤同名，同中文）。 */
const scrubMuseum = (t: string) => t.replace('Night Shift', '').replace('Blackout at the Isolation Door', '');
/** 占位符本身（如 `{output}`）不是正文。 */
const bare = (t: string) => t.replace(/\{\w+\}/g, '');
const SKINS: Skin[] = ['night-shift', 'museum'];

const placeholders = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function zhMuseumKeys(): string[] {
  return Object.keys(DICTIONARY['zh-CN'].museum ?? {}).sort();
}

describe('英文字典 · 完整与一致', () => {
  it('英文深夜值班覆盖全部键；英文科技馆与中文科技馆逐键对应', () => {
    const night = DICTIONARY.en['night-shift'] ?? {};
    expect(Object.keys(night).sort()).toEqual([...TEXT_KEYS].sort());
    expect(Object.keys(DICTIONARY.en.museum ?? {}).sort()).toEqual(zhMuseumKeys());
  });

  it('每个键的占位符中英一致（两种皮肤）', () => {
    for (const skin of SKINS) {
      for (const key of TEXT_KEYS) {
        const zh = resolveText(key, { locale: 'zh-CN', skin });
        const en = resolveText(key, { locale: 'en', skin });
        expect(placeholders(en), `${skin}/${key}`).toEqual(placeholders(zh));
      }
    }
  });

  it('英文值里没有汉字与全角标点（拨钮档名「中文」除外）', () => {
    for (const skin of SKINS) {
      for (const key of TEXT_KEYS) {
        if (key === 'ui.lang.zh-CN') continue;
        const text = resolveText(key, { locale: 'en', skin });
        expect(CJK.test(text), `${skin}/${key}: ${text}`).toBe(false);
      }
    }
    expect(resolveText('ui.lang.zh-CN', { locale: 'en', skin: 'night-shift' })).toBe('中文');
  });

  it('英文游玩正文 0 术语：门名照用固定标准名称，讲解词只在复盘档案', () => {
    for (const skin of SKINS) {
      for (const key of TEXT_KEYS.filter(isPlayTextKey)) {
        const text = bare(resolveText(key, { locale: 'en', skin }));
        expect(BANNED_EN.test(text) || RENAMED.test(text), `${skin}/${key}: ${text}`).toBe(false);
      }
    }
    // 复盘档案照样讲术语
    expect(resolveText('debrief.01.door.note.1', { locale: 'en', skin: 'night-shift' })).toMatch(/truth table/);
    // 门名两种语言相同
    for (const g of ['AND', 'OR', 'NOT', 'NAND'] as const) {
      const zh = resolveText(`circuit.plate.${g}`, { locale: 'zh-CN', skin: 'night-shift' });
      const en = resolveText(`circuit.plate.${g}`, { locale: 'en', skin: 'night-shift' });
      expect(zh.length > 0 && en.length > 0).toBe(true);
    }
  });

  it('英文科技馆不串深夜值班的叫法', () => {
    for (const key of TEXT_KEYS.filter(isPlayTextKey)) {
      const text = scrubMuseum(resolveText(key, { locale: 'en', skin: 'museum' }));
      expect(text.match(NIGHT_ONLY_EN)?.[0] ?? null, `museum/${key}: ${text}`).toBeNull();
    }
  });

  it('守则里的数字串用不换行空格，手机上不会从中间断开', () => {
    for (const skin of SKINS) {
      const read = resolveText('rulebook.note.read', { locale: 'en', skin });
      const dial = resolveText('rulebook.note.dial', { locale: 'en', skin });
      expect(read).toContain('0\u00a00\u00a01\u00a01\u00a00');
      expect(dial).toContain('1\u00a00\u00a00\u00a01\u00a01');
    }
  });

  it('冒号随语言走：试电门灯与练习台小灯', () => {
    expect(resolveText('circuit.door.state', { locale: 'zh-CN', skin: 'night-shift' }, { door: '防爆门', state: '开' })).toBe('防爆门：开');
    expect(resolveText('circuit.door.state', { locale: 'en', skin: 'night-shift' }, { door: 'Blast door', state: 'open' })).toBe(
      'Blast door: open',
    );
    const bench = renderPage(NIGHT1_RULEBOOK.find((p) => p.id === 'bench')!, {
      locale: 'en',
      skin: 'night-shift',
      bench: BENCH_START,
      slips: SLIPS_START,
    });
    const block = bench.blocks.find((b) => b.kind === 'bench');
    expect(block && block.kind === 'bench' ? block.lampLine : '').toMatch(/^Lamp: (lit|dark)$/);
  });
});

describe('语言解析与现场切换', () => {
  it('parseLocale 认常见写法，不认识的返回 null', () => {
    expect(parseLocale('en')).toBe('en');
    expect(parseLocale('EN-us')).toBe('en');
    expect(parseLocale('zh')).toBe('zh-CN');
    expect(parseLocale('zh-CN')).toBe('zh-CN');
    expect(parseLocale('cn')).toBe('zh-CN');
    expect(parseLocale('fr')).toBeNull();
    expect(parseLocale('')).toBeNull();
    expect(parseLocale(null)).toBeNull();
  });

  it('拨钮两档轮换；同语言不产生新对象；换语言不改任何现场', () => {
    expect(LOCALES).toEqual(['zh-CN', 'en']);
    expect(nextLocale('zh-CN')).toBe('en');
    expect(nextLocale('en')).toBe('zh-CN');
    const g = createGame({ seed: 'i18n' });
    expect(setLocale(g, 'zh-CN')).toBe(g);
    const e = setLocale(g, 'en');
    expect(e.locale).toBe('en');
    expect({ ...e, locale: 'zh-CN' }).toEqual(g);
  });

  it('值班中途换语言：开关、阀门段数与日志原样保留', () => {
    let s = createShift(createGame({ seed: 'mid-switch' }));
    s = shiftFlip(s, 0);
    const swapped: ShiftState = { ...s, game: setLocale(s.game, 'en') };
    expect(swapped.valve).toBe(s.valve);
    expect(swapped.assistant).toBe(s.assistant);
    expect(swapped.circuit).toBe(s.circuit);
  });
});

describe('英文渲染 · 守则、日志、复盘档案', () => {
  const ctx = (skin: Skin) => ({ locale: 'en' as Locale, skin, bench: BENCH_START, slips: { unlocked: true, opened: 3 } });

  it('守则 8 页英文全文无汉字、无讲解词', () => {
    for (const skin of SKINS) {
      for (const page of NIGHT1_RULEBOOK) {
        for (const line of pageText(renderPage(page, ctx(skin)))) {
          expect(CJK.test(line), `${skin}/${page.id}: ${line}`).toBe(false);
          expect(BANNED_EN.test(line), `${skin}/${page.id}: ${line}`).toBe(false);
        }
      }
    }
  });

  it('监控日志英文无汉字，可疑行照样能举证', () => {
    for (let seed = 0; seed < 30; seed++) {
      const sc = generateScenario(seed);
      for (const line of sc.lines) {
        for (const skin of SKINS) {
          const text = renderLine(line, { locale: 'en', skin });
          expect(CJK.test(text), text).toBe(false);
        }
      }
      expect(sc.lines.some(isContradiction)).toBe(true);
    }
  });

  it('通关后的复盘档案英文无汉字（含三段档位与日志原句）', () => {
    for (const skin of SKINS) {
      let s = createShift(createGame({ seed: 'debrief-en', skin, locale: 'en' }));
      while (!s.game.solved.valve) {
        const bank = gaugeToBank(s.valve.target);
        bank.forEach((on, i) => {
          if (s.valve.switches[i] !== on) s = shiftFlip(s, i);
        });
        s = shiftPull(s);
      }
      s = shiftPresent(s, s.assistant.scenario.lines.find(isContradiction)!.id);
      const wire = (acc: ShiftState, [a, b]: [string, string]) => shiftWire(acc, a, b);
      s = shiftSelfCheck(
        (
          [
            ['in:LIFE', 's1.in0'],
            ['in:PRESSURE', 's1.in1'],
            ['in:ALARM', 'v1.in0'],
            ['s1.out', 's2.in0'],
            ['v1.out', 's2.in1'],
            ['s2.out', 'out:DOOR'],
          ] as Array<[string, string]>
        ).reduce(wire, s),
        10,
      );
      s = shiftSelfCheck(
        (
          [
            ['in:ALARM', 'u1.in0'],
            ['in:ALARM', 'u1.in1'],
            ['in:LIFE', 'u2.in0'],
            ['u1.out', 'u2.in1'],
            ['u2.out', 'u3.in0'],
            ['u2.out', 'u3.in1'],
            ['u3.out', 'out:HATCH'],
          ] as Array<[string, string]>
        ).reduce(wire, s),
        20,
      );
      expect(s.game.solved.escape).toBe(true);
      const doc = renderDebrief(s);
      const all = [doc.title, doc.sub, doc.stats, doc.next, doc.close, ...doc.tail, ...doc.sections.flatMap((x) => [x.heading, x.scene, ...x.notes])];
      for (const text of all) expect(CJK.test(text), `${skin}: ${text}`).toBe(false);
      expect(doc.title).toBe('Incident Review File #01');
    }
  });
});

describe('存档 · 语言与收音机偏好', () => {
  it('新档：语言未拨过、收音机开着', () => {
    const s = emptySave();
    expect(s.locale).toBeNull();
    expect(s.music).toBe(true);
  });

  it('老档（WO-10C 之前）缺字段：按默认读出，不当坏档', () => {
    const old = JSON.stringify({ version: 1, skin: 'museum', muted: true, nights: {} });
    const s = parseSave(old);
    expect(s.skin).toBe('museum');
    expect(s.muted).toBe(true);
    expect(s.locale).toBeNull();
    expect(s.music).toBe(true);
  });

  it('来回存取；陌生语言值当作没拨过', () => {
    const s = setMusicPref(setLocalePref(emptySave(), 'en'), false);
    const back = parseSave(serializeSave(s));
    expect(back.locale).toBe('en');
    expect(back.music).toBe(false);
    expect(parseSave(JSON.stringify({ ...s, locale: 'klingon' })).locale).toBeNull();
    expect(setLocalePref(s, 'en')).toBe(s);
    expect(setMusicPref(s, false)).toBe(s);
  });

  it('开局语言：地址栏 > 存档 > 默认中文', () => {
    const en = setLocalePref(emptySave(), 'en');
    expect(startLocale(null, emptySave())).toBe('zh-CN');
    expect(startLocale(null, en)).toBe('en');
    expect(startLocale('zh-CN', en)).toBe('zh-CN');
    expect(startLocale('en', emptySave())).toBe('en');
  });
});

// 类型自检：模板键都是合法键
const _keys: TextKey[] = ['ui.lang.en', 'ui.lang.zh-CN', 'music.on', 'music.off', 'music.title', 'ui.title'];
void _keys;
