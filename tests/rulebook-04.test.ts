/**
 * WO-24 · 第四夜《对讲室守则 #04》（纯逻辑部分）：
 * 6 页与 12 条照规格 §2；019 红笔逐字；第 4 页 018 的纸条就是 RULEBOOK_EXAMPLE；
 * 第 5 页八行照现场 `wrap.lines` 的先后印、同一种块、不带真假，上电前不能划；
 * 对讲登记表本班一行随现场；四套字典键齐、0 术语、科技馆不串台。
 */
import { describe, expect, it } from 'vitest';

import { DICTIONARY, resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';
import { ASK_LIMIT, RULEBOOK_EXAMPLE, boxGroup, createRadio, readGroup } from '../src/engine/radio';
import {
  NIGHT4_RULEBOOK,
  RULE_LINE_KEYS,
  dutyClock,
  pageText,
  renderPage,
  ruleLineKey,
  rulebookKeys,
  type RenderedBlock,
  type RulebookContext,
} from '../src/engine/rulebook';
import { RULE_LINES, createWrapUp, strikeLine } from '../src/engine/wrapUp';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);
const BANNED_ZH =
  /二进制|逻辑|真值表|布尔|比特|算法|加密|解密|密钥|密匙|密文|明文|密码|认证|口令|哈希|重放|挑战|命题|凯撒|移位|校验|协议|可满足|一致性/;
const BANNED_EN =
  /binary|truth table|logic|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|encrypt|decrypt|cipher|password|authenticat|\bhash|replay|nonce|proposition|caesar|secret key|protocol|satisf|consisten/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;

const LOCALES: Locale[] = ['zh-CN', 'en'];
const SKINS: Skin[] = ['night-shift', 'museum'];
const CONTEXTS = LOCALES.flatMap((locale) => SKINS.map((skin) => ({ locale, skin })));
const ZH: RulebookContext = { locale: 'zh-CN', skin: 'night-shift' };

const page = (id: string) => NIGHT4_RULEBOOK.find((p) => p.id === id)!;
const blocksOf = (id: string, ctx: RulebookContext = ZH) => renderPage(page(id), ctx).blocks;
const textOf = (id: string, ctx: RulebookContext = ZH) => pageText(renderPage(page(id), ctx)).join('\n');
const say = (key: TextKey, locale: Locale, skin: Skin) => resolveText(key, { locale, skin });
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function find<K extends RenderedBlock['kind']>(blocks: readonly RenderedBlock[], kind: K): Extract<RenderedBlock, { kind: K }> {
  const b = blocks.find((x) => x.kind === kind);
  expect(b, kind).toBeDefined();
  return b as Extract<RenderedBlock, { kind: K }>;
}

describe('守则 #04 · 六页与十二条', () => {
  it('6 页，顺序照规格：封面 / 总则 / 问与回 / 老办法 / 收台 / 对讲登记表', () => {
    expect(NIGHT4_RULEBOOK.map((p) => p.id)).toEqual(['cover', 'general', 'asks', 'oldway', 'wrap', 'register']);
  });

  it('十二条一条不少，按页排好；第五条的数就是引擎的 ASK_LIMIT', () => {
    const all = NIGHT4_RULEBOOK.map((p) => textOf(p.id)).join('\n');
    const nums = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
    for (const n of nums) expect(all, n).toContain(`第${n}条：`);
    expect(textOf('general')).toMatch(/第一条[\s\S]*第二条[\s\S]*第三条/);
    expect(textOf('asks')).toMatch(/第四条[\s\S]*第五条[\s\S]*第六条[\s\S]*第七条[\s\S]*第八条/);
    expect(textOf('oldway')).toContain('第九条');
    expect(textOf('wrap')).toMatch(/第十条[\s\S]*第十一条[\s\S]*第十二条/);
    expect(textOf('asks')).toContain(`第五条：一晚最多问 ${ASK_LIMIT} 个数。`);
    expect(textOf('asks', { locale: 'en', skin: 'night-shift' })).toContain(`at most ${ASK_LIMIT} numbers`);
  });

  it('019 的红笔逐字照规格 §2（深夜值班）；封面签收栏空着', () => {
    const notes = NIGHT4_RULEBOOK.flatMap((p) => blocksOf(p.id))
      .filter((b): b is { kind: 'note'; text: string } => b.kind === 'note')
      .map((b) => b.text);
    for (const line of [
      '这一本是打印机今晚吐出来的。印的字它能动，我的红笔它动不了。',
      '它连我换气都学会了。',
      '格数我不写出来，也不念出来。念出来，它就学会了。',
      '它记性比你好。你问过的，它都录着。',
      '两路都会说另一路是假的。只有数不会撒谎。',
      '它会先问你。别抢答。',
      '我也得认出你是你。它也在学你说话。',
      '我的纸条也一样：先写我，再写给谁。五个格子，你的工号我省了前面那个 0。',
      '第三份最后那一组，是我写给你的。',
      '它改了其中两行。字和印的一模一样，我认不出来。你得自己推：真的那几行，一行都不会和别的打架。',
      '我在隔音门后面。',
      '收台有两种拉法，我都想过。选哪一种，你说了算。',
    ]) {
      expect(notes, line).toContain(line);
    }
    const stamp = blocksOf('cover').find((b): b is { kind: 'stamp'; text: string } => b.kind === 'stamp');
    expect(stamp!.text).toBe('签收栏：（空）');
  });
});

describe('第 4 页 · 018 留给 019 的纸条', () => {
  it('五个方框字就是 RULEBOOK_EXAMPLE：拨 3 格读出 0 1 8 1 9；红笔写的格数与五个数取常量', () => {
    const ex = find(blocksOf('oldway'), 'example');
    expect(ex.glyphs).toEqual(RULEBOOK_EXAMPLE.glyphs);
    expect(readGroup(ex.glyphs, RULEBOOK_EXAMPLE.turn)).toEqual([...RULEBOOK_EXAMPLE.plain]);
    expect(ex.lead).toBe('018 交班时留给我的纸条：');
    expect(ex.tail).toBe('他的格数是 3。内圈拨 3 格，就是 0 1 8 1 9——018，写给 19 号，就是我。');
  });

  it('示意不是今晚的格数：500 个种子 019 的格数都不是 3，交接本的五个字与示意不同', () => {
    for (const seed of SEEDS) {
      const { turn } = createRadio(seed);
      expect(turn, `seed ${seed}`).not.toBe(RULEBOOK_EXAMPLE.turn);
      expect(boxGroup(turn)).not.toEqual(RULEBOOK_EXAMPLE.glyphs);
    }
  });
});

describe('第 5 页 · 今晚的八行', () => {
  it('500 个种子：八行照 wrap.lines 先后印成同一种块，文字两两不同，每行都是条款表原文；不带真假', () => {
    for (const seed of SEEDS) {
      const w = createWrapUp(seed);
      const rules = find(blocksOf('wrap', { ...ZH, wrap: { lines: w.lines, struck: [], live: true } }), 'rules');
      expect(rules.lines.map((l) => l.text)).toEqual(w.lines.map((id) => say(ruleLineKey(id), 'zh-CN', 'night-shift')));
      expect(new Set(rules.lines.map((l) => l.text)).size).toBe(8);
      for (const l of rules.lines) expect(Object.keys(l).sort()).toEqual(['index', 'struck', 'text']);
      expect(rules.live).toBe(true);
      expect(rules.hint).toBe('红笔：点一行划掉，再点一次擦掉。最多两笔。');
    }
  });

  it('红笔划线原样反映 struck；没上电时八行只是印着的字、没有红笔用法', () => {
    let w = createWrapUp(42);
    w = strikeLine(strikeLine(w, 6), 1);
    const live = find(blocksOf('wrap', { ...ZH, wrap: { lines: w.lines, struck: w.struck, live: true } }), 'rules');
    expect(live.lines.filter((l) => l.struck).map((l) => l.index)).toEqual([1, 6]);
    const off = find(blocksOf('wrap', { ...ZH, wrap: { lines: w.lines, struck: [], live: false } }), 'rules');
    expect(off.live).toBe(false);
    expect(off.hint).toBeNull();
    expect(off.lines).toHaveLength(8);
    // 没有现场时这一块空着（单测 / 别的夜用不到）
    expect(find(blocksOf('wrap'), 'rules').lines).toEqual([]);
  });

  it('15 句条款四套都有字、互不相同；「门」那句两种写法都在字典里', () => {
    expect(RULE_LINE_KEYS).toHaveLength(RULE_LINES.length);
    expect(RULE_LINES).toHaveLength(15);
    for (const { locale, skin } of CONTEXTS) {
      const texts = RULE_LINE_KEYS.map((k) => say(k, locale, skin));
      for (const [i, t] of texts.entries()) expect(t, `${locale}/${skin}/${RULE_LINE_KEYS[i]}`).not.toBe(RULE_LINE_KEYS[i]);
      expect(new Set(texts).size, `${locale}/${skin}`).toBe(15);
    }
    expect(say('n4.rule.boothShut', 'zh-CN', 'night-shift')).toBe('隔音门不许打开。');
    expect(say('n4.rule.boothLocked', 'zh-CN', 'night-shift')).toBe('隔音门要一直锁着。');
    expect(say('n4.rule.boothOpen', 'zh-CN', 'museum')).toBe('录音小屋的门要打开。');
    expect(say('n4.rule.notBothSealStairs', 'en', 'night-shift')).toBe('Never pull the line breaker and open the stair door together.');
    expect(say('n4.rule.notBothSealStairs', 'en', 'museum')).toBe('Never flip the power switch and open the stair door together.');
  });
});

describe('第 6 页 · 对讲登记表', () => {
  it('017 / 018 / 019 三行照规格；019 三栏「——」与备注；本班一行没给现场时空着', () => {
    const reg = find(blocksOf('register'), 'radioRegister');
    expect(reg.columns).toEqual(['工号', '问过几个数', '认出', '签退']);
    expect(reg.rows.map((r) => [r.id, r.asks, r.known, r.signOut])).toEqual([
      ['017', '2', '✓', '04:20'],
      ['018', '3', '✓', '03:51'],
      ['019', '——', '——', '——'],
      ['020', '', '', ''],
    ]);
    expect(reg.rows[2]!.remark).toBe('备注：我在隔音间里写这一页。');
    expect(reg.rows[3]!.isPlayer).toBe(true);
  });

  it('本班一行随现场：问过几个数、认出打勾、交班后签退写交班时刻', () => {
    const live = (asks: number, linked: boolean, signOut: string | null) =>
      find(blocksOf('register', { ...ZH, radioRegister: { asks, linked, signOut } }), 'radioRegister').rows[3]!;
    expect([live(2, false, null).asks, live(2, false, null).known, live(2, false, null).signOut]).toEqual(['2', '', '']);
    expect(live(3, true, null).known).toBe('✓');
    expect(live(3, true, '23:14').signOut).toBe('23:14');
  });

  it('交班时刻：23:00 上岗往后数在岗整分钟，满 24 小时回卷', () => {
    expect(dutyClock(0)).toBe('23:00');
    expect(dutyClock(59_999)).toBe('23:00');
    expect(dutyClock(14 * 60_000 + 5)).toBe('23:14');
    expect(dutyClock(75 * 60_000)).toBe('00:15');
    expect(dutyClock(-5)).toBe('23:00');
  });
});

describe('守则 #04 · 四套字典', () => {
  const live = (locale: Locale, skin: Skin): RulebookContext => {
    const w = createWrapUp(3);
    return { locale, skin, wrap: { lines: w.lines, struck: [0], live: true }, radioRegister: { asks: 3, linked: true, signOut: '23:20' } };
  };

  it('全部键都在；英文与科技馆覆盖成对；渲染后无占位符残留', () => {
    const keys = rulebookKeys(NIGHT4_RULEBOOK);
    expect(keys.length).toBeGreaterThan(50);
    for (const k of RULE_LINE_KEYS) expect(keys).toContain(k);
    for (const key of keys) {
      expect(DICTIONARY['zh-CN']['night-shift']![key], key).toBeDefined();
      expect(DICTIONARY.en['night-shift']![key], key).toBeDefined();
      expect(DICTIONARY['zh-CN'].museum![key] === undefined, `${key} 科技馆中英成对`).toBe(DICTIONARY.en.museum![key] === undefined);
    }
    for (const { locale, skin } of CONTEXTS) {
      for (const p of NIGHT4_RULEBOOK) {
        const text = pageText(renderPage(p, live(locale, skin))).join('\n');
        expect(text, `${locale}/${skin}/${p.id}`).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it('每个键的占位符中英一致', () => {
    for (const skin of SKINS) {
      for (const key of rulebookKeys(NIGHT4_RULEBOOK)) {
        expect(placeholders(say(key, 'en', skin)), `${skin}/${key}`).toEqual(placeholders(say(key, 'zh-CN', skin)));
      }
    }
  });

  it('四套 0 术语（含第四夜加禁的词）；英文无汉字；科技馆不串深夜值班的叫法', () => {
    for (const { locale, skin } of CONTEXTS) {
      for (const p of NIGHT4_RULEBOOK) {
        const text = pageText(renderPage(p, live(locale, skin))).join('\n');
        if (locale === 'en') {
          expect(text.match(CJK)?.[0] ?? null, `${skin}/${p.id}`).toBeNull();
          expect(text.match(BANNED_EN)?.[0] ?? null, `${skin}/${p.id}`).toBeNull();
          if (skin === 'museum') expect(text.match(NIGHT_ONLY_EN)?.[0] ?? null, p.id).toBeNull();
        } else {
          expect(text.match(BANNED_ZH)?.[0] ?? null, `${skin}/${p.id}`).toBeNull();
          if (skin === 'museum') expect(text.match(NIGHT_ONLY_ZH)?.[0] ?? null, p.id).toBeNull();
        }
      }
    }
  });

  it('科技馆封面与标题：《广播站值守手册 #04》、领取栏空着；英文固定叫法照规格 §2.2', () => {
    expect(textOf('cover', { locale: 'zh-CN', skin: 'museum' })).toContain('广播站值守手册 #04');
    expect(textOf('cover', { locale: 'zh-CN', skin: 'museum' })).toContain('领取栏');
    expect(textOf('cover', { locale: 'en', skin: 'night-shift' })).toContain('Radio Room Rules #04');
    expect(textOf('cover', { locale: 'en', skin: 'museum' })).toContain('Radio Station Handbook #04');
    expect(textOf('register', { locale: 'zh-CN', skin: 'museum' })).toContain('备注：我在录音小屋里写这一页。');
  });
});
