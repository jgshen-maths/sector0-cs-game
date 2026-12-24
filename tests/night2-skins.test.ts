/**
 * WO-13 · 第二夜双氛围：两种皮肤 100% 共享第二夜引擎（整夜脚本），控制台内氛围拨杆的锁定规则，
 * 第二夜文本在两种皮肤下占位符逐键一致（切换不丢数字）、科技馆不串台，复盘档案 #02 结构一致，
 * 以及第二夜自己的切换纸条（中英两皮肤）。
 */
import { describe, expect, it } from 'vitest';

import { DICTIONARY, SKINS, TEXT_KEYS, resolveText, type Locale, type TextKey } from '../src/engine/gameState';
import { NIGHTS, canEnter, emptySave, floorStatus, parseRoute, recordNight } from '../src/engine/hub';
import { createNight2, isEcho, litCount, presentSeal, probe, pullPlug, seal, type Night2State } from '../src/engine/night2';
import { deriveNight2Cues, knockCue, renderDebrief02 } from '../src/engine/night2Feedback';
import { night2SkinLocked } from '../src/ui/night2';

const LOCALES: Locale[] = ['zh-CN', 'en'];
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const BANNED = /二进制|逻辑门|真值表|布尔|比特|算法|二分|binary|truth table|logic gate|boolean|\bbits?\b|algorithm|logarithm|\bnode\b|\binput\b|\boutput\b|\bcode\b/i;
const placeholders = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
/** 第二夜玩家可见的键（复盘档案 `debrief.02.*` 另测）。 */
const N2_KEYS = TEXT_KEYS.filter((k) => k.startsWith('n2.') || k.startsWith('rb2.') || /^ending\.BE-(0[7-9]|1[0-2])/.test(k));

const mid = (s: Night2State) => s.lo + Math.floor(litCount(s) / 2) - 1;

/** 整夜脚本：一路收到 1 台，拔电源交班。返回每一步之后的现场。 */
function night(seed: string): Night2State[] {
  const frames: Night2State[] = [createNight2(seed)];
  let s = frames[0]!;
  for (let guard = 0; guard < 30 && litCount(s) > 1 && s.status === 'searching'; guard++) {
    // 屏幕上能做的：从正中间夹；读数说的那一段落进封存记录就举证驳回，否则封正常的那一段
    const p = probe(s, mid(s));
    frames.push(p);
    const r = p.pending!;
    const row = p.sealedLog.findIndex((e) => r.from <= e.to && e.from <= r.to);
    s = isEcho(r, p.sealedLog) ? presentSeal(p, row) : seal(p, r.verdict === 'hot' ? 'right' : 'left');
    frames.push(s);
  }
  s = pullPlug(s);
  frames.push(s);
  return frames;
}

describe('氛围拨杆：什么时候不响应', () => {
  it('盖章演出中、档案柜或复盘档案打开时锁住；其余时候都能拨（读数挂着、巡检车在走也能拨）', () => {
    expect(night2SkinLocked({ ending: false, layer: null })).toBe(false);
    expect(night2SkinLocked({ ending: true, layer: null })).toBe(true);
    expect(night2SkinLocked({ ending: false, layer: 'wall' })).toBe(true);
    expect(night2SkinLocked({ ending: false, layer: 'debrief' })).toBe(true);
    expect(night2SkinLocked({ ending: true, layer: 'debrief' })).toBe(true);
  });
});

describe('第二夜整夜回归：两种皮肤 100% 共享引擎', () => {
  it('第二夜现场里没有皮肤：同一脚本走出同一串现场，并都能交班（20 个种子）', () => {
    for (let i = 0; i < 20; i++) {
      const frames = night(`wo13-skins-${i}`);
      const end = frames.at(-1)!;
      expect(end.status, `wo13-skins-${i}`).toBe('cleared');
      expect(end.probes).toBeLessThanOrEqual(end.budget);
      expect(Object.keys(end)).not.toContain('skin');
      // 再跑一遍逐帧相同：引擎只看种子与操作，和开局皮肤、中途拨不拨氛围都无关
      expect(night(`wo13-skins-${i}`)).toEqual(frames);
    }
  });

  it('音效两种皮肤一致，只有敲柜门换声（铁皮 / 木头）', () => {
    const frames = night('wo13-cues');
    for (let i = 1; i < frames.length; i++) {
      const a = deriveNight2Cues(frames[i - 1]!, frames[i]!, 'night-shift');
      const b = deriveNight2Cues(frames[i - 1]!, frames[i]!, 'museum').map((c) => (c === knockCue('museum') ? knockCue('night-shift') : c));
      expect(b, `第 ${i} 帧`).toEqual(a);
    }
  });

  it('复盘档案 #02：两种皮肤同样的六节、同样的台数串牌与统计，只是措辞不同（中英各一遍）', () => {
    const end = night('wo13-debrief').at(-1)!;
    for (const locale of LOCALES) {
      const [a, b] = SKINS.map((skin) => renderDebrief02(end, { locale, skin, deaths: 1, collected: ['BE-11'] }));
      expect(b!.sections.map((x) => x.id)).toEqual(a!.sections.map((x) => x.id));
      expect(b!.sections.map((x) => x.trail ?? null)).toEqual(a!.sections.map((x) => x.trail ?? null));
      expect(b!.lessons.length).toBe(a!.lessons.length);
      expect(b!.tail.length).toBe(a!.tail.length);
      const nums = (t: string) => t.replace(/\bB\d\b/g, '').match(/\d+/g); // 楼层号「B3」只在深夜值班的措辞里
      expect(nums(b!.stats)).toEqual(nums(a!.stats));
      expect(b!.title).not.toBe('');
    }
  });
});

describe('第二夜文本：中途拨氛围不丢数字、不串台', () => {
  it('每个第二夜键在两种皮肤下占位符逐键相同（中英两种语言）', () => {
    for (const locale of LOCALES) {
      for (const key of N2_KEYS) {
        const a = resolveText(key, { locale, skin: 'night-shift' });
        const b = resolveText(key, { locale, skin: 'museum' });
        expect(placeholders(b), `${locale} ${key}`).toEqual(placeholders(a));
      }
    }
  });

  it('科技馆第二夜全部键不出现深夜值班专用叫法，两种皮肤都 0 术语', () => {
    for (const key of N2_KEYS) {
      for (const locale of LOCALES) {
        for (const skin of SKINS) {
          const text = resolveText(key, { locale, skin });
          expect(BANNED.test(text), `${locale}/${skin} ${key}: ${text}`).toBe(false);
        }
      }
      const zh = resolveText(key, { locale: 'zh-CN', skin: 'museum' }).replace('深夜值班', '');
      expect(NIGHT_ONLY_ZH.test(zh), `${key}: ${zh}`).toBe(false);
      const en = resolveText(key, { locale: 'en', skin: 'museum' }).replace('Night Shift', '');
      expect(NIGHT_ONLY_EN.test(en), `${key}: ${en}`).toBe(false);
    }
  });

  it('第二夜的切换纸条：四套各有措辞、点名切到了哪种夜晚、点名这一夜的现场', () => {
    const key: TextKey = 'n2.skin.switched';
    for (const locale of LOCALES) {
      for (const skin of SKINS) {
        expect(DICTIONARY[locale][skin]?.[key], `${locale}/${skin}`).toBeTruthy();
        const name = resolveText(`ui.skin.${skin}` as TextKey, { locale, skin });
        const text = resolveText(key, { locale, skin }, { name });
        expect(text).toContain(name);
        expect(text).not.toMatch(/\{\w+\}/);
        // 第一夜的纸条说「修好的都还在」；第二夜不修东西，说的是灯、读数与记录
        expect(text).not.toBe(resolveText('ui.skin.switched', { locale, skin }, { name }));
        expect(text).toMatch(locale === 'en' ? /light/i : /灯/);
        expect(text).toMatch(locale === 'en' ? /log/i : /记录/);
      }
    }
  });
});

describe('第二夜封版：B3 从大厅开放', () => {
  it('前三夜施工完成（WO-20 第三夜封版），只有第四夜是施工预览（WO-23）', () => {
    expect(NIGHTS.filter((n) => n.built).map((n) => n.id)).toEqual(['night-1', 'night-2', 'night-3']);
    expect(NIGHTS.filter((n) => n.preview).map((n) => n.id)).toEqual(['night-4']);
    expect(parseRoute('?night=2')).toEqual({ view: 'night', night: 'night-2' });
  });

  it('一层一层下：新档 B3 锁着；交过 B2 → B3 可接班；交过 B3 → 已交班、B4 可接班（WO-20）', () => {
    const fresh = emptySave();
    expect(floorStatus(fresh, 'night-2')).toBe('locked');
    expect(canEnter(fresh, 'night-2')).toBe(false);
    const b2 = recordNight(fresh, 'night-1', { collected: [], cleared: true, usedMs: 1000 });
    expect(floorStatus(b2, 'night-2')).toBe('open');
    expect(canEnter(b2, 'night-2')).toBe(true);
    const b3 = recordNight(b2, 'night-2', { collected: ['BE-11'], cleared: true, usedMs: 2000 });
    expect(floorStatus(b3, 'night-2')).toBe('cleared');
    expect(floorStatus(b3, 'night-3')).toBe('open');
    expect(canEnter(b3, 'night-3')).toBe(true);
  });
});

