/**
 * WO-26 · 全流程中英双语终校：四套字典（中文 / 英文 × 深夜值班 / 科技馆）× 全部 1003 个键一张网。
 * 之前的禁词表散在各夜的测试里，每夜只扫本夜的键、本夜的禁词；这里把四夜的禁词并成一张表扫全部游玩正文，
 * 串台也连「科技馆没覆盖、沿用深夜值班字」的键一起扫。另有排版、拼写、复盘档案节号、拨号盘单位、
 * 021 不定性别、同一样东西各处同名，以及本单改过的字逐条锁住。
 */
import { describe, expect, it } from 'vitest';

import { DICTIONARY, TEXT_KEYS, isPlayTextKey, resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';

type Ctx = { locale: Locale; skin: Skin };
const SETS: Ctx[] = [
  { locale: 'zh-CN', skin: 'night-shift' },
  { locale: 'zh-CN', skin: 'museum' },
  { locale: 'en', skin: 'night-shift' },
  { locale: 'en', skin: 'museum' },
];
const label = (c: Ctx) => `${c.locale}/${c.skin}`;
const text = (key: TextKey, c: Ctx) => resolveText(key, c);
/** 占位符本身（如 `{output}`）不是正文。 */
const bare = (t: string) => t.replace(/\{\w+\}/g, '');
const PLAY_KEYS = TEXT_KEYS.filter(isPlayTextKey);

/** 四夜禁词并集（中文）：第一夜编码 / 门，第二夜查找，第三夜分组 / 校验 / 调度，第四夜加密 / 认证 / 形式逻辑，以及编程通用词。 */
const BANNED_ZH =
  /二进制|逻辑|真值表|布尔|比特|位运算|算法|二分|对数|节点|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|信道|重传|字节|加密|解密|密钥|密匙|密文|明文|密码|认证|口令|哈希|重放|挑战|命题|凯撒|移位|与门|或门|非门|与非|编码|程序|代码|变量|函数|数组|万能件|反相件|串联件|并联件/;
/** 四夜禁词并集（英文）。门名 AND / OR / NOT / NAND 照用固定标准名称。 */
const BANNED_EN =
  /binary|truth table|logic|boolean|\bbits?\b|\bcpu\b|algorithm|logarithm|\bnodes?\b|\binputs?\b|\boutputs?\b|\bcode\b|parity|checksum|deadlock|\bhash|protocol|schedul|\bbytes?\b|packet|encrypt|decrypt|cipher|password|authenticat|replay|nonce|proposition|caesar|secret key|sequence number|priority|\bprocess|retransmi|\bXOR\b|universal part|inverter part|series part|parallel part|\bprogram|variable|function|\barray/i;

/**
 * 豁免（每条写出处）：
 * - `ending.BE-04`「#BE-04 逻辑倒反」：SPEC §2 / §3 定下的第一夜结局名。
 * - `hall.title.night-2` / `n2.shift`「1024 号幽灵节点」：SPEC §4 定下的第二夜标题。
 * - 第一夜深夜值班的「调度指令」（`valve.prompt` / `circuit.order.*`）：第一夜调度台的叫法（STATE「科技馆专用叫法」
 *   一节把「调度」列为深夜值班专用词），不是第三夜的调度术语；科技馆照旧写「任务卡」。
 */
const EXEMPT_ZH: Partial<Record<TextKey, RegExp>> = {
  'ending.BE-04': /逻辑倒反/g,
  'hall.title.night-2': /幽灵节点/g,
  'n2.shift': /幽灵节点/g,
  'valve.prompt': /调度/g,
  'circuit.order.blastDoor': /调度/g,
  'circuit.order.escape': /调度/g,
};

/** 深夜值班的专用叫法（科技馆里不该出现）。 */
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|死法|机柜|同事|伪声|调度|门禁对讲|焦味|守则|值班|夜班|隔音间|电报室|拆穿|交班|收台/;
const NIGHT_ONLY_EN =
  /oxygen|duty officer|blast door|isolation door|death|\bdie\b|cabinet|coworker|false voice|dispatch|intercom|burnt smell|rule binder|\b(by|of|open|in) the rules\b|machine room|booth|handover|hand over|\bexpos(e|ed)\b|line breaker/i;
/** 科技馆的专用叫法（深夜值班里不该出现）。 */
const MUSEUM_ONLY_ZH = /科技馆|守馆员|守馆|手册|探险|展柜|小圆|博物馆|录音小屋|展厅|广播站|伙伴|啦/;
const MUSEUM_ONLY_EN = /museum|keeper|handbook|adventure|\boops\b|display case|roundy|recording hut|gallery|radio station|home time/i;
/** 两皮肤同名、允许出现的字：拨杆上两档的名字、第一夜章节名、「失误」（深夜值班第二夜满分章「零失误」）。 */
function scrub(t: string): string {
  return t
    .replace('深夜值班', '')
    .replace('科技馆断电夜', '')
    .replace('Night Shift', '')
    .replace('Science Museum Blackout', '')
    .replace('Blackout at the Isolation Door', '')
    .replace('《断电与隔离门》', '');
}
const SKIN_NAMES: TextKey[] = ['ui.skin.night-shift', 'ui.skin.museum'];

describe('全夜禁词并集 · 四套字典全部游玩正文', () => {
  for (const c of SETS) {
    it(`${label(c)}：0 术语（门名豁免，复盘档案除外）`, () => {
      const hits: string[] = [];
      for (const key of PLAY_KEYS) {
        let t = bare(text(key, c));
        if (c.locale === 'zh-CN') {
          const ex = EXEMPT_ZH[key];
          if (ex) t = t.replace(ex, '');
          if (BANNED_ZH.test(t)) hits.push(`${key}: ${t}`);
        } else if (BANNED_EN.test(t)) {
          hits.push(`${key}: ${t}`);
        }
      }
      expect(hits).toEqual([]);
    });
  }

  it('豁免表只放过点名的那几个字，同一个键里别的禁词照样拦', () => {
    expect(text('ending.BE-04', SETS[0]!)).toContain('逻辑倒反');
    expect(text('valve.prompt', SETS[0]!)).toContain('调度');
    // 科技馆不用「调度指令」
    expect(text('valve.prompt', SETS[1]!)).not.toMatch(/调度/);
    expect(text('circuit.order.blastDoor', SETS[1]!)).not.toMatch(/调度/);
  });

  it('复盘档案照样讲术语（两种语言）', () => {
    expect(text('debrief.04.oldway.note.1', SETS[0]!)).toMatch(/凯撒/);
    expect(text('debrief.04.oldway.note.1', SETS[2]!)).toMatch(/Caesar/);
  });
});

describe('两种皮肤不串台 · 连沿用深夜值班字的键一起扫', () => {
  it('科技馆（中文）不出现深夜值班的叫法', () => {
    const hits = PLAY_KEYS.filter((k) => !SKIN_NAMES.includes(k))
      .map((k) => [k, scrub(text(k, SETS[1]!))] as const)
      .filter(([, t]) => NIGHT_ONLY_ZH.test(t))
      .map(([k, t]) => `${k}: ${t}`);
    expect(hits).toEqual([]);
  });

  it('科技馆（英文）不出现深夜值班的叫法', () => {
    const hits = PLAY_KEYS.filter((k) => !SKIN_NAMES.includes(k))
      .map((k) => [k, scrub(text(k, SETS[3]!))] as const)
      .filter(([, t]) => NIGHT_ONLY_EN.test(t))
      .map(([k, t]) => `${k}: ${t}`);
    expect(hits).toEqual([]);
  });

  it('深夜值班（两种语言）不出现科技馆的叫法', () => {
    const hits: string[] = [];
    for (const key of PLAY_KEYS.filter((k) => !SKIN_NAMES.includes(k))) {
      const zh = scrub(text(key, SETS[0]!)).replace('零失误', '');
      const en = scrub(text(key, SETS[2]!));
      if (MUSEUM_ONLY_ZH.test(zh)) hits.push(`zh ${key}: ${zh}`);
      if (MUSEUM_ONLY_EN.test(en)) hits.push(`en ${key}: ${en}`);
    }
    expect(hits).toEqual([]);
  });

  it('科技馆覆盖是成对的：中文科技馆改了字的键，英文科技馆也给了自己的字，反之亦然', () => {
    const zhMuseum = DICTIONARY['zh-CN'].museum ?? {};
    const enMuseum = DICTIONARY.en.museum ?? {};
    expect(Object.keys(enMuseum).sort()).toEqual(Object.keys(zhMuseum).sort());
    for (const key of WO26_MUSEUM_KEYS) {
      expect(key in zhMuseum, key).toBe(true);
      expect(key in enMuseum, key).toBe(true);
    }
  });
});

describe('排版与拼写', () => {
  const enTexts = () => TEXT_KEYS.flatMap((k) => [SETS[2]!, SETS[3]!].map((c) => [`${label(c)} ${k}`, text(k, c)] as const));
  const zhTexts = () => TEXT_KEYS.flatMap((k) => [SETS[0]!, SETS[1]!].map((c) => [`${label(c)} ${k}`, text(k, c)] as const));

  it('英文：直引号、单字符省略号、无双空格、标点前无空格、无 ^ 幂号', () => {
    const bad = enTexts().filter(([, t]) => /[“”‘’]|\.\.\.|  | [,.;:!?](?!\d)|\^/.test(t));
    expect(bad.map(([k, t]) => `${k}: ${t}`)).toEqual([]);
  });

  it('英文统一用英式拼写（与 lift、burnt 一致）', () => {
    const bad = enTexts().filter(([, t]) => /\bcenter|\bcolor|\bgray\b|\bmeters?\b|\bfavorite|\bneighbor/i.test(t));
    expect(bad.map(([k, t]) => `${k}: ${t}`)).toEqual([]);
  });

  it('中文：全角标点，不夹半角省略号、半角双引号，汉字两侧不贴半角逗号 / 问号 / 感叹号 / 分号', () => {
    const bad = zhTexts().filter(([, t]) => /\.\.\.|"|[\u4e00-\u9fff][,?!;]|[,?!;][\u4e00-\u9fff]/.test(t));
    expect(bad.map(([k, t]) => `${k}: ${t}`)).toEqual([]);
  });
});

describe('复盘档案四份的节号', () => {
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  for (const n of ['01', '02', '03', '04']) {
    it(`#${n}：中文「一 · 」起、英文罗马数字起，按出场顺序中英同号`, () => {
      const heads = TEXT_KEYS.filter((k) => k.startsWith(`debrief.${n}.`) && k.endsWith('.h') && !k.endsWith('.tail.h'));
      expect(heads.length).toBeGreaterThanOrEqual(6);
      heads.forEach((key, i) => {
        for (const c of SETS) {
          const t = text(key, c);
          const mark = c.locale === 'zh-CN' ? CN[i] : ROMAN[i];
          expect(t.startsWith(`${mark} · `), `${label(c)} ${key}: ${t}`).toBe(true);
        }
      });
    });
  }
});

describe('第四夜的用词前后一致', () => {
  const N4 = TEXT_KEYS.filter((k) => /^(n4\.|rb4\.|brief\.n4)/.test(k));

  it('拨号盘一格英文叫 step（守则第九条、按钮、终章写纸条都一样），不叫 place', () => {
    for (const c of [SETS[2]!, SETS[3]!]) {
      const bad = N4.filter((k) => /\bplaces?\b/i.test(text(k, c)));
      expect(bad, label(c)).toEqual([]);
    }
    expect(text('rb4.c09', SETS[2]!)).toMatch(/steps/);
    expect(text('n4.fin.note.hint', SETS[2]!)).toMatch(/\{n\}|steps/);
  });

  it('科技馆的格数一直叫「暗号格数」/ secret count，老办法一直叫「老规矩」/ the old trick', () => {
    expect(text('rb4.c08', SETS[1]!)).toContain('暗号格数');
    expect(text('n4.fin.note.count', SETS[1]!)).toContain('暗号格数');
    expect(text('n4.fin.note.count', SETS[3]!)).toContain('secret count');
    for (const k of N4) {
      expect(text(k, SETS[1]!), k).not.toContain('老办法');
      expect(text(k, SETS[3]!), k).not.toMatch(/the old way/i);
    }
  });

  it('021 还没出场，两种语言都不替 021 定性别', () => {
    const PRONOUN = /他|她|\b(he|him|his|she|her|hers)\b/i;
    const hits: string[] = [];
    for (const key of TEXT_KEYS) {
      for (const c of SETS) {
        const t = text(key, c);
        if (t.includes('021') && PRONOUN.test(t)) hits.push(`${label(c)} ${key}: ${t}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe('同一样东西在各处叫同一个名字', () => {
  const SHIFT: Record<number, TextKey> = { 1: 'console.shift', 2: 'n2.shift', 3: 'n3.shift', 4: 'n4.shift' };
  const PRINTER: Record<number, TextKey> = { 1: 'printer.take', 2: 'n2.printer.take', 3: 'n3.printer.take', 4: 'n4.printer.take' };
  const HANDLE: Record<number, TextKey> = { 1: 'rulebook.handle', 2: 'rb2.handle', 3: 'rb3.handle', 4: 'rb4.handle' };

  for (const c of SETS) {
    it(`${label(c)}：大厅里的夜名 = 台面抬头 = 复盘档案副标题 = 上一夜档案末尾的预告`, () => {
      for (const n of [1, 2, 3, 4]) {
        const title = text(`hall.title.night-${n}` as TextKey, c);
        expect(text(SHIFT[n]!, c), `night ${n} shift`).toContain(title);
        expect(text(`debrief.0${n}.sub` as TextKey, c), `night ${n} sub`).toContain(title);
        if (n > 1) expect(text(`debrief.0${n - 1}.next` as TextKey, c), `night ${n - 1} next`).toContain(title);
      }
    });

    it(`${label(c)}：打印纸按钮说的就是打开的那份档案`, () => {
      for (const n of [1, 2, 3, 4]) {
        expect(text(PRINTER[n]!, c)).toContain(text(`debrief.0${n}.title` as TextKey, c));
      }
    });
  }

  it('守则夹的把手四夜同一种叫法', () => {
    for (const n of [1, 2, 3, 4]) {
      expect(text(HANDLE[n]!, SETS[0]!)).toMatch(/^守则夹/);
      expect(text(HANDLE[n]!, SETS[2]!)).toMatch(/^Rule binder/);
      expect(text(HANDLE[n]!, SETS[1]!)).toMatch(/手册/);
      expect(text(HANDLE[n]!, SETS[3]!)).toMatch(/[Hh]andbook/);
    }
  });
});

/** WO-26 新增的科技馆覆盖键。 */
const WO26_MUSEUM_KEYS: TextKey[] = ['n4.notice.nothingToHear', 'n4.fin.note.count', 'debrief.04.ways.scene', 'hall.title.night-3'];

describe('WO-26 改过的字逐条锁住', () => {
  const cases: Array<[TextKey, Ctx, string]> = [
    ['n3.word.t3.w4', SETS[3]!, 'Ask him the secret word'],
    ['n3.word.t3.w5', SETS[3]!, 'The secret word we agreed on'],
    ['brief.n4.3', SETS[1]!, '用拨号盘核对暗号、揭穿冒牌回音，听完真 019 的话，再照手册收工。做完就是最后一次值守。'],
    [
      'brief.n4.3',
      SETS[3]!,
      'Check the secret word on the dial, catch out the fake echo, hear the real 019 out, then finish up by the handbook. That is your very last night on watch.',
    ],
    ['n4.notice.nothingToHear', SETS[1]!, '对讲机里没有新的话。'],
    ['n4.notice.nothingToHear', SETS[3]!, 'Nothing new on the radio.'],
    ['n4.notice.nothingToHear', SETS[0]!, '频道里没有新的话。'],
    ['n4.say.opening', SETS[3]!, 'This is 019. Play our secret game with me.'],
    ['n4.fin.stairs.pen', SETS[0]!, '019 把红笔递给你：「下一班是 021。用老办法给接班的人留一张纸条。」'],
    ['n4.fin.stairs.pen', SETS[1]!, '019 把红笔递给你：「下一位守馆员是 021，用老规矩给接班的小伙伴留张纸条吧。」'],
    ['n4.fin.stairs.pen', SETS[2]!, '019 hands you the red pen: "Next shift is 021. Leave them a note, the old way."'],
    ['n4.fin.stairs.pen', SETS[3]!, '019 hands you the red pen: "The next keeper is 021. Use the old trick to leave them a little note."'],
    ['n4.fin.note.count', SETS[0]!, '你的格数（0 不算）：{n}'],
    ['n4.fin.note.back', SETS[2]!, 'One step fewer'],
    ['n4.fin.note.forward', SETS[2]!, 'One step more'],
    ['debrief.04.voice.h', SETS[2]!, 'I · The same voice'],
    ['debrief.04.lessons.h', SETS[2]!, 'X · Filed this shift'],
    ['debrief.04.lessons.h', SETS[3]!, 'X · On the record wall'],
    ['debrief.04.ways.scene', SETS[1]!, '手册剩下的几行有两种拉法都对：「{seal}」和「{stairs}」。你选了「{ending}」。'],
    ['n4.rule.stairsNoRadio', SETS[3]!, 'Take the stairs, and turn the radio switch off.'],
    ['n4.rule.noSealNoRadio', SETS[3]!, 'Leave the power switch alone, and turn the radio switch off too.'],
    ['n2.clamp.centered', SETS[2]!, 'dead centre'],
    ['hall.title.night-3', SETS[1]!, '第三夜《被弄花的电报》'],
    ['hall.title.night-3', SETS[2]!, 'Night 3: The Tainted Telegrams'],
    ['hall.title.night-3', SETS[3]!, 'Night 3: The Smudged Telegrams'],
    ['n4.printer.take', SETS[1]!, '取出《异常复盘档案 #04》'],
    ['rb4.handle', SETS[2]!, 'Rule binder #04'],
    ['rb4.handle', SETS[1]!, '值守手册 #04'],
    ['rb4.handle', SETS[3]!, 'Keeper handbook #04'],
  ];
  for (const [key, c, want] of cases) {
    it(`${label(c)} ${key}`, () => {
      expect(text(key, c)).toBe(want);
    });
  }

  it('2¹²⁸ 与 #02 的 2¹⁰ 同一种写法', () => {
    expect(text('debrief.04.oldway.note.2', SETS[2]!)).toContain('2¹²⁸');
    expect(text('debrief.04.oldway.note.2', SETS[0]!)).toContain('2¹²⁸');
    expect(text('debrief.02.search.note.1', SETS[2]!)).toContain('2¹⁰');
  });
});
