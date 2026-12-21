/**
 * WO-12 · 第二夜反馈层：音效推导（回声与真偏热同声）、风扇声床、敲柜门节拍、档案柜 · B3、
 * 《异常复盘档案 #02》（本局台数串牌、夹偏几钳、驳回几条回声；四种语境完整渲染）。
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CUE_IDS, CUE_RECIPES, cueLength, MAX_CUE_MS, MAX_LAYER_GAIN } from '../src/engine/feedback';
import { resolveText, type Locale, type Skin } from '../src/engine/gameState';
import {
  NIGHT2_ENDING_IDS,
  answerKnock,
  createNight2,
  isEcho,
  litCount,
  presentSeal,
  probe,
  pullPlug,
  rewindNight2,
  seal,
  tickNight2,
  cartStep,
  type Night2State,
} from '../src/engine/night2';
import {
  DEBRIEF02_KEYS,
  DEBRIEF02_SECTIONS,
  N2_KNOCK_EVERY_MS,
  deriveNight2Cues,
  dodges,
  fanLevel,
  knockCue,
  litTrail,
  night2Wall,
  renderDebrief02,
} from '../src/engine/night2Feedback';

const CONTEXTS: Array<{ locale: Locale; skin: Skin }> = [
  { locale: 'zh-CN', skin: 'night-shift' },
  { locale: 'zh-CN', skin: 'museum' },
  { locale: 'en', skin: 'night-shift' },
  { locale: 'en', skin: 'museum' },
];
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const BANNED = /二进制|逻辑门|真值表|布尔|比特|算法|二分|binary|truth table|logic gate|boolean|\bbits?\b|algorithm|logarithm|\bnode\b|\binput\b|\boutput\b|\bcode\b/i;

const mid = (s: Night2State) => s.lo + Math.floor(litCount(s) / 2) - 1;

/** 玩家的做法：从正中间夹；读数说的那一段落进封存记录就举证驳回，否则封正常的那一段。 */
function step(s: Night2State, k = mid(s)): Night2State {
  const p = probe(s, k);
  const r = p.pending!;
  if (isEcho(r, p.sealedLog)) {
    const row = p.sealedLog.findIndex((e) => r.from <= e.to && e.from <= r.to);
    return presentSeal(p, row);
  }
  return seal(p, r.verdict === 'hot' ? 'right' : 'left');
}

function playToOne(seed: string, firstK?: number): Night2State {
  let s = createNight2(seed);
  if (firstK !== undefined) s = step(s, firstK);
  for (let guard = 0; guard < 30 && litCount(s) > 1 && s.status === 'searching'; guard++) s = step(s);
  return s;
}

describe('第二夜声音配方', () => {
  it('新配方在全局表里，6 个结局各有专属一层，都不超过 3 秒、单层增益有上限', () => {
    for (const id of NIGHT2_ENDING_IDS) expect(CUE_IDS).toContain(`ending.${id}`);
    for (const id of CUE_IDS.filter((c) => c.startsWith('n2.') || /ending\.BE-(0[7-9]|1[0-2])/.test(c))) {
      expect(CUE_RECIPES[id].length, id).toBeGreaterThan(0);
      expect(cueLength(id), id).toBeLessThanOrEqual(MAX_CUE_MS);
      for (const l of CUE_RECIPES[id]) expect(l.gain, id).toBeLessThanOrEqual(MAX_LAYER_GAIN);
    }
  });

  it('敲柜门不吵：每一层不超过 0.3；科技馆敲的是木头展柜', () => {
    for (const id of ['n2.knock', 'n2.tap'] as const) for (const l of CUE_RECIPES[id]) expect(l.gain).toBeLessThanOrEqual(0.3);
    expect(knockCue('night-shift')).toBe('n2.knock');
    expect(knockCue('museum')).toBe('n2.tap');
  });
});

describe('第二夜 · 状态 → 声音', () => {
  it('下钳：钳口一声 + 只按「偏热 / 正常」出声；拉闸一声；无效操作不响', () => {
    const s = createNight2('wo12-cues');
    const p = probe(s, mid(s));
    const cues = deriveNight2Cues(s, p);
    expect(cues[0]).toBe('n2.clamp');
    expect(cues[1]).toBe(p.pending!.verdict === 'hot' ? 'n2.hot' : 'n2.normal');
    const sealed = seal(p, p.pending!.verdict === 'hot' ? 'right' : 'left');
    expect(deriveNight2Cues(p, sealed)).toEqual(['n2.seal']);
    // 读数挂着再下钳：只给提示，不响
    expect(deriveNight2Cues(p, probe(p, mid(p)))).toEqual([]);
  });

  it('串线回声听起来与真偏热读数完全一样（60 个种子），驳回成立才有拍桌与红笔', () => {
    let echoes = 0;
    for (let i = 0; i < 60; i++) {
      let s = createNight2(`wo12-echo-${i}`);
      for (let guard = 0; guard < 14 && litCount(s) > 1; guard++) {
        const p = probe(s, mid(s));
        const r = p.pending!;
        const cues = deriveNight2Cues(s, p);
        if (r.verdict === 'hot') expect(cues).toEqual(['n2.clamp', 'n2.hot']);
        if (isEcho(r, p.sealedLog)) {
          echoes++;
          expect(cues).toEqual(['n2.clamp', 'n2.hot']);
          const row = p.sealedLog.findIndex((e) => r.from <= e.to && e.from <= r.to);
          const back = presentSeal(p, row);
          expect(deriveNight2Cues(p, back)).toEqual(['objection', 'n2.strike']);
          s = back;
        } else {
          s = seal(p, r.verdict === 'hot' ? 'right' : 'left');
        }
      }
    }
    expect(echoes).toBeGreaterThan(30);
  });

  it('推导声音的代码不判断回声真假', () => {
    const src = readFileSync('src/engine/night2Feedback.ts', 'utf8');
    expect(src).not.toMatch(/\bisEcho\b|echoConflictRows/);
  });

  it('出事：盖章 + 该结局专属一层；倒带：回卷一声', () => {
    const s = createNight2('wo12-fault');
    const bad = pullPlug(s);
    expect(deriveNight2Cues(s, bad)).toEqual(['stamp', 'ending.BE-11']);
    expect(deriveNight2Cues(bad, rewindNight2(bad))).toEqual(['rewind']);
    const p = probe(s, mid(s));
    const hot = seal(p, p.pending!.verdict === 'hot' ? 'left' : 'right');
    expect(deriveNight2Cues(p, hot)).toEqual(['stamp', 'ending.BE-08']);
  });

  it('巡检车摸一台是一声伺服，不是下钳加拉闸两声', () => {
    const s = createNight2('wo12-cart');
    const next = cartStep(s);
    expect(deriveNight2Cues(s, next)).toEqual(['n2.cart']);
  });

  it('交班：拔掉最后一台，风扇下滑停住 + 交班铃', () => {
    const one = playToOne('wo12-clear');
    expect(litCount(one)).toBe(1);
    expect(deriveNight2Cues(one, pullPlug(one))).toEqual(['n2.unplug', 'clear']);
  });

  it('敲柜门：开始敲时一轮，之后冷却每走 20 秒一轮；科技馆换木头声', () => {
    let s: Night2State = { ...createNight2('wo12-knock'), clockStarted: true }; // WO-14：起表后才走字
    let knocks = 0;
    let firstAt = -1;
    for (let t = 0; t < s.coolingTotalMs * 0.75; t += 250) {
      const next = tickNight2(s, 250);
      const cues = deriveNight2Cues(s, next);
      if (cues.includes('n2.knock')) {
        knocks++;
        if (firstAt < 0) firstAt = next.coolingTotalMs - next.coolingMs;
      }
      s = next;
    }
    expect(firstAt).toBe(s.coolingTotalMs / 2);
    // 敲门开始后走了 1/4 的冷却：3 分钟 / 20 秒 = 9 轮，加开始那一轮
    expect(knocks).toBe(Math.floor((s.coolingTotalMs / 4) / N2_KNOCK_EVERY_MS) + 1);
    const before = { ...s, knocked: false };
    expect(deriveNight2Cues(before, s, 'museum')).toContain('n2.tap');
    expect(answerKnock(s).status).toBe('fault');
  });

  it('冷却告急：跌破两成响一次警报', () => {
    let s: Night2State = { ...createNight2('wo12-alarm'), clockStarted: true };
    let alarms = 0;
    while (s.status === 'searching' && s.coolingMs > s.coolingTotalMs * 0.15) {
      const next = tickNight2(s, 1000);
      if (deriveNight2Cues(s, next).includes('alarm')) alarms++;
      s = next;
    }
    expect(alarms).toBeGreaterThanOrEqual(1);
  });
});

describe('风扇声床', () => {
  it('开机前、盖章中、交班后都没有；冷却余量越少转得越急', () => {
    const s = createNight2('wo12-fan');
    expect(fanLevel(s, false, false)).toBe(0);
    expect(fanLevel(s, true, true)).toBe(0);
    expect(fanLevel({ ...s, status: 'cleared' }, true, false)).toBe(0);
    let prev = 0;
    for (let used = 0; used <= s.coolingTotalMs * 0.95; used += 30_000) {
      const level = fanLevel({ ...s, coolingMs: s.coolingTotalMs - used }, true, false);
      expect(level).toBeGreaterThanOrEqual(prev);
      prev = level;
    }
    expect(prev).toBeGreaterThan(fanLevel(s, true, false));
  });
});

describe('档案柜 · B3', () => {
  it('6 格按编号排；没收过的只露编号', () => {
    const wall = night2Wall(['BE-10', 'BE-07']);
    expect(wall.map((w) => w.id)).toEqual([...NIGHT2_ENDING_IDS]);
    expect(wall.filter((w) => w.filed).map((w) => w.id)).toEqual(['BE-07', 'BE-10']);
    expect(wall[0]!.title).toBe('ending.BE-07');
    expect(wall[0]!.caption).toBe('ending.BE-07.caption');
  });
});

describe('《异常复盘档案 #02》', () => {
  it('每次都夹正中：台数串牌从 1024 砍到 1，没有夹偏', () => {
    const one = playToOne('wo12-trail');
    const trail = litTrail(one.sealedLog);
    expect(trail[0]).toBe(1024);
    expect(trail.at(-1)).toBe(1);
    expect(trail).toEqual([1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1]);
    expect(dodges(one.sealedLog)).toBe(0);
  });

  it('第一钳夹偏：它往大的那边跑，档案记一钳夹偏', () => {
    let off = 0;
    for (let i = 0; i < 20; i++) {
      const s = step(createNight2(`wo12-off-${i}`), 100);
      off += dodges(s.sealedLog);
      expect(litTrail(s.sealedLog)[1]).toBe(1024 - 100);
    }
    expect(off).toBe(20);
  });

  it.each(CONTEXTS)('$locale / $skin：六节齐全、无漏填的占位、课程只列在册的结局', (ctx) => {
    const cleared = pullPlug(playToOne('wo12-doc'));
    expect(cleared.status).toBe('cleared');
    const doc = renderDebrief02(cleared, { ...ctx, deaths: 2, collected: ['BE-11', 'BE-08'] });
    expect(doc.sections.map((x) => x.id)).toEqual([...DEBRIEF02_SECTIONS]);
    expect(doc.sections[0]!.trail).toEqual(litTrail(cleared.sealedLog));
    expect(doc.lessons.map((l) => l.id)).toEqual(['BE-08', 'BE-11']);
    expect(doc.tail).toHaveLength(3);
    const all = [doc.title, doc.sub, doc.stats, ...doc.sections.flatMap((x) => [x.heading, x.scene, ...x.notes]), ...doc.lessons.map((l) => l.text), ...doc.tail, doc.next, doc.close];
    for (const line of all) {
      expect(line, line).not.toMatch(/\{\w+\}/);
      expect(line.trim().length).toBeGreaterThan(0);
    }
    expect(doc.stats).toContain(String(cleared.probes));
    // 现场句与附页不串深夜值班的叫法（科技馆）
    if (ctx.skin === 'museum') {
      const scenes = [doc.sub, doc.stats, ...doc.sections.map((x) => x.scene), ...doc.tail, doc.next, doc.noLessons];
      for (const line of scenes) {
        const re = ctx.locale === 'en' ? NIGHT_ONLY_EN : NIGHT_ONLY_ZH;
        expect(line.replace('Blackout at the Isolation Door', '').match(re)?.[0] ?? null, line).toBeNull();
      }
    }
  });

  it('术语只在档案注里：现场句不讲课', () => {
    const cleared = pullPlug(playToOne('wo12-scene'));
    for (const ctx of CONTEXTS) {
      const doc = renderDebrief02(cleared, { ...ctx, deaths: 0, collected: [] });
      for (const sec of doc.sections) expect(sec.scene, sec.scene).not.toMatch(BANNED);
      expect(doc.sections[0]!.notes.join(' ')).toMatch(/二分查找|binary search/);
    }
  });

  it('驳回过回声与没驳回过，第四节写法不同；一次都没出事时课程栏写空', () => {
    const cleared = pullPlug(playToOne('wo12-echo-doc'));
    const ctx = { locale: 'zh-CN' as const, skin: 'night-shift' as const, deaths: 0, collected: [] };
    const doc = renderDebrief02(cleared, ctx);
    const echo = doc.sections.find((x) => x.id === 'echo')!;
    expect(echo.scene).toBe(
      cleared.struck.length > 0
        ? resolveText('debrief.02.echo.scene.some', ctx, { n: cleared.struck.length, from: cleared.struck[0]!.reading.from, to: cleared.struck[0]!.reading.to })
        : resolveText('debrief.02.echo.scene.none', ctx),
    );
    const none = renderDebrief02({ ...cleared, struck: [] }, ctx);
    expect(none.sections.find((x) => x.id === 'echo')!.scene).toBe(resolveText('debrief.02.echo.scene.none', ctx));
    expect(doc.lessons).toEqual([]);
    expect(doc.noLessons).toBe(resolveText('debrief.02.lessons.none', ctx));
  });

  it('档案用到的键四种语境都有', () => {
    for (const ctx of CONTEXTS) for (const k of DEBRIEF02_KEYS) expect(resolveText(k, ctx).length, k).toBeGreaterThan(0);
  });
});
