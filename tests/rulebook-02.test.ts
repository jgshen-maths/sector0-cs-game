/**
 * WO-11 · 第二夜《夜班巡检守则 #02》与监控对质（纯逻辑部分）。
 */
import { describe, expect, it } from 'vitest';

import { DICTIONARY, TEXT_KEYS, resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';
import { NIGHT2_COOLING_MS, NIGHT2_PROBE_BUDGET, createNight2, probe, seal, type Night2Notice } from '../src/engine/night2';
import {
  NIGHT2_COOLING_MINUTES,
  NIGHT2_RULEBOOK,
  createRulebook,
  pageText,
  renderPage,
  rulebookKeys,
  type RenderedBlock,
} from '../src/engine/rulebook';
import { cellCode, cellState, heldRow, noticeKey, noticePage, presentReady } from '../src/ui/night2';

const BANNED_ZH = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|二分|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
const BANNED_EN = /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|logarithm|\bnode\b|\binput\b|\boutput\b|\bcode\b/i;
const RENAMED = /universal part|inverter part|series part|parallel part|万能件|反相件|串联件|并联件/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;

const LOCALES: Locale[] = ['zh-CN', 'en'];
const SKINS: Skin[] = ['night-shift', 'museum'];
const CONTEXTS = LOCALES.flatMap((locale) => SKINS.map((skin) => ({ locale, skin })));

const allText = (ctx: { locale: Locale; skin: Skin }, patrol?: { probes: number; seals: number; cleared: boolean }) =>
  NIGHT2_RULEBOOK.flatMap((p) => pageText(renderPage(p, { ...ctx, patrol })));

function patrolOf(blocks: readonly RenderedBlock[]) {
  const b = blocks.find((x) => x.kind === 'patrol');
  if (!b || b.kind !== 'patrol') throw new Error('登记表不见了');
  return b;
}

describe('守则 #02 · 页面与数值', () => {
  it('6 页，顺序照规格：封面 / 总则 / 下钳与封存 / 读数核验 / 巡检车与离岗 / 巡检登记表', () => {
    expect(NIGHT2_RULEBOOK.map((p) => p.id)).toEqual(['cover', 'general', 'seal', 'verify', 'cart', 'patrol']);
    expect(createRulebook(NIGHT2_RULEBOOK.length).total).toBe(6);
  });

  it('十二条一条不少，第二、三条的数字取引擎常量', () => {
    const zh = allText({ locale: 'zh-CN', skin: 'night-shift' }).join('\n');
    for (const n of ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二']) expect(zh).toContain(`第${n}条：`);
    expect(NIGHT2_COOLING_MINUTES).toBe(Math.round(NIGHT2_COOLING_MS / 60000));
    expect(zh).toContain(`约 ${NIGHT2_COOLING_MINUTES} 分钟`);
    expect(zh).toContain(`只能下 ${NIGHT2_PROBE_BUDGET} 次。第 ${NIGHT2_PROBE_BUDGET + 1} 次`);
    const en = allText({ locale: 'en', skin: 'night-shift' }).join('\n');
    for (let n = 1; n <= 12; n++) expect(en).toContain(`Rule ${n}:`);
    expect(en).toContain(`about ${NIGHT2_COOLING_MINUTES} minutes`);
    expect(en).toContain(`${NIGHT2_PROBE_BUDGET} times a night`);
    expect(en).toContain(`On clamp ${NIGHT2_PROBE_BUDGET + 1}`);
  });

  it('019 的五条红笔批注、登记表「它在敲门」与页边批注都在（深夜值班）', () => {
    const zh = allText({ locale: 'zh-CN', skin: 'night-shift' }).join('\n');
    for (const line of [
      '这一本我没读完就下去了。你读完。',
      '1024 台，每次正中夹只要 10 次；第 11 次是留给手滑的唯一容错。',
      '它会躲。你夹哪边，它就往大的那边跑。',
      '封过的柜子不会再热。热了，就是有东西在学温度表说话。',
      '它敲柜门的节奏和我一样。那不是我。',
      '它在敲门',
      '拔掉它以后，柜门会自己弹开。别把里面的东西扔了。',
      '019 已签收',
    ])
      expect(zh).toContain(line);
    expect(allText({ locale: 'zh-CN', skin: 'museum' }).join('\n')).toContain('019 已领取');
  });

  it('第七条只有一份原文：守则里的第七条与驳回章逐字相同（四种语境）', () => {
    for (const ctx of CONTEXTS) {
      expect(resolveText('rb2.c07', ctx), `${ctx.locale}/${ctx.skin}`).toBe(resolveText('n2.overrule', ctx));
    }
  });
});

describe('守则 #02 · 字典', () => {
  const keys = [...rulebookKeys(NIGHT2_RULEBOOK), 'rb2.handle', 'n2.notice.book', 'n2.present.held'] as TextKey[];

  it('用到的键都在字典里；中文科技馆覆盖了每一个守则键，英文两套逐键对应', () => {
    for (const k of keys) expect(TEXT_KEYS).toContain(k);
    const zhMuseum = DICTIONARY['zh-CN'].museum ?? {};
    const enMuseum = DICTIONARY.en.museum ?? {};
    const enNight = DICTIONARY.en['night-shift'] ?? {};
    for (const k of keys) {
      expect(enNight[k], `en/${k}`).toBeTruthy();
      if (k in zhMuseum) expect(enMuseum[k], `en museum/${k}`).toBeTruthy();
    }
    // 守则正文（除了两皮肤通用的「总则」）科技馆都换过说法
    for (const k of keys.filter((x) => x !== 'rb2.h.general' && x !== 'rb2.sketch.title')) {
      expect(zhMuseum[k], `zh museum/${k}`).toBeTruthy();
    }
  });

  it.each(CONTEXTS)('$locale / $skin：0 术语、占位符都填上、不串台', (ctx) => {
    const lines = [
      ...allText(ctx, { probes: 3, seals: 2, cleared: false }),
      resolveText('rb2.handle', ctx),
      resolveText('n2.notice.book', ctx, { page: 3 }),
      resolveText('n2.present.held', ctx, { from: 1, to: 512 }),
    ];
    for (const line of lines) {
      expect(line, line).not.toMatch(/\{\w+\}/);
      expect(RENAMED.test(line), line).toBe(false);
      if (ctx.locale === 'zh-CN') expect(BANNED_ZH.test(line), line).toBe(false);
      else {
        expect(BANNED_EN.test(line), line).toBe(false);
        expect(CJK.test(line), line).toBe(false);
      }
      if (ctx.skin === 'museum') {
        if (ctx.locale === 'zh-CN') expect(line.match(NIGHT_ONLY_ZH)?.[0] ?? null, line).toBeNull();
        else expect(line.match(NIGHT_ONLY_EN)?.[0] ?? null, line).toBeNull();
      }
    }
  });
});

describe('守则 #02 · 巡检登记表的本班一行', () => {
  const ctx = { locale: 'zh-CN' as const, skin: 'night-shift' as const };
  const page = NIGHT2_RULEBOOK.find((p) => p.id === 'patrol')!;

  it('017 / 018 / 019 是印好的；019 签退栏被划破', () => {
    const t = patrolOf(renderPage(page, ctx).blocks);
    expect(t.rows.map((r) => [r.id, r.probes, r.seals])).toEqual([
      ['017', '10', '9'],
      ['018', '10', '9'],
      ['019', '9', '9'],
      ['020', '', ''],
    ]);
    expect(t.rows[2]!.torn).toBe(true);
    expect(t.rows[2]!.signOut).toBe('——');
    expect(t.rows[3]!.isPlayer).toBe(true);
    expect(t.columns).toEqual(['工号', '下钳', '封存', '签退']);
  });

  it('本班一行随现场：下钳、封存跟着走，交班后签退栏写「已交班」', () => {
    const mid = patrolOf(renderPage(page, { ...ctx, patrol: { probes: 4, seals: 3, cleared: false } }).blocks).rows[3]!;
    expect([mid.probes, mid.seals, mid.signOut]).toEqual(['4', '3', '']);
    const done = patrolOf(renderPage(page, { ...ctx, patrol: { probes: 10, seals: 10, cleared: true } }).blocks).rows[3]!;
    expect([done.probes, done.seals, done.signOut]).toEqual(['10', '10', '已交班']);
    const en = patrolOf(renderPage(page, { locale: 'en', skin: 'night-shift', patrol: { probes: 1, seals: 0, cleared: true } }).blocks);
    expect(en.rows[3]!.signOut).toBe('Handed over');
    expect(en.playerMark).toContain('this shift');
  });
});

describe('守则 #02 · 019 的手绘示意与引擎一致', () => {
  it('左边偏热 → 拉右闸不出事、拉左闸就是封了偏热段；左边正常 → 拉左闸收窄、拉右闸出事', () => {
    const zh = { locale: 'zh-CN' as const, skin: 'night-shift' as const };
    expect(resolveText('rb2.sketch.hot', zh)).toMatch(/偏热.*拉右闸/);
    expect(resolveText('rb2.sketch.normal', zh)).toMatch(/正常.*拉左闸/);
    const en = { locale: 'en' as const, skin: 'night-shift' as const };
    expect(resolveText('rb2.sketch.hot', en)).toMatch(/hot.*right breaker/);
    expect(resolveText('rb2.sketch.normal', en)).toMatch(/normal.*left breaker/);

    let hot = 0;
    let normal = 0;
    for (let i = 0; i < 60; i++) {
      const s = createNight2(`wo11-sketch-${i}`, { echoAt: [] });
      const k = 300 + i * 7;
      const read = probe(s, k);
      const r = read.pending!;
      expect(r.from).toBe(1);
      expect(r.to).toBe(k);
      if (r.verdict === 'hot') {
        hot++;
        const right = seal(read, 'right');
        expect(right.status).toBe('searching');
        expect([right.lo, right.hi]).toEqual([1, k]);
        expect(seal(read, 'left').fault).toBe('sealedHot');
      } else {
        normal++;
        const left = seal(read, 'left');
        expect(left.status).toBe('searching');
        expect([left.lo, left.hi]).toEqual([k + 1, 1024]);
        expect(seal(read, 'right').fault).toBe('sealedHot');
      }
    }
    expect(hot).toBeGreaterThan(0);
    expect(normal).toBeGreaterThan(0);
  });
});

describe('监控对质 · 纯函数', () => {
  it('提示旁的「翻开守则」指向真实存在的一页，且那一页写着提示里提到的条款', () => {
    const notices: Night2Notice[] = ['sealFirst', 'nothingToSeal', 'onlyOne', 'outOfRange', 'nothingToPresent', 'noSuchRow'];
    for (const n of notices) {
      const id = noticePage(n);
      const say = resolveText(noticeKey(n), { locale: 'zh-CN', skin: 'night-shift' });
      const cited = say.match(/第[一二三四五六七八九十]+条/)?.[0] ?? null;
      if (id === null) {
        expect(cited, n).toBeNull();
        continue;
      }
      const page = NIGHT2_RULEBOOK.find((p) => p.id === id);
      expect(page, n).toBeDefined();
      const text = pageText(renderPage(page!, { locale: 'zh-CN', skin: 'night-shift' })).join('\n');
      if (cited) expect(text, n).toContain(`${cited}：`);
    }
    expect(noticePage('sealFirst')).toBe('seal');
    expect(noticePage('onlyOne')).toBe('verify');
    expect(noticePage('outOfRange')).toBeNull();
  });

  it('红笔圈只照手里那一行画：选哪行圈哪行，和读数真假无关', () => {
    const s = { lo: 513, hi: 1024, pending: null, knocked: false };
    const held = { from: 1, to: 256 };
    expect(cellState(s, 100, 600, null, held).held).toBe(true);
    expect(cellState(s, 300, 600, null, held).held).toBe(false);
    expect(cellState(s, 100, 600, null).held).toBe(false);
    expect(cellCode(cellState(s, 100, 600, null, held))).toBe('sealed e');
    // 读数框（f）与红圈（e）可以叠在同一格上
    const echo = { ...s, pending: { index: 3, k: 700, from: 120, to: 130, verdict: 'hot' as const, celsius: 40, load: 90 } };
    expect(cellCode(cellState(echo, 125, null, null, held))).toBe('sealed f e');
  });

  it('举证钮亮不亮只看「有读数」与「手里有记录」', () => {
    const log = [{ from: 1, to: 512, probe: 1 }];
    const pending = { index: 2, k: 700, from: 513, to: 700, verdict: 'hot' as const, celsius: 40, load: 90 };
    expect(presentReady({ pending: null, sealedLog: log }, 0)).toBe(false);
    expect(presentReady({ pending, sealedLog: log }, null)).toBe(false);
    expect(presentReady({ pending, sealedLog: log }, 5)).toBe(false);
    expect(presentReady({ pending, sealedLog: log }, 0)).toBe(true);
    expect(heldRow({ sealedLog: log }, 0)).toEqual(log[0]);
    expect(heldRow({ sealedLog: log }, 3)).toBeNull();
  });
});
