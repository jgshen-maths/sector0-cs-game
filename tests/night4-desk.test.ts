/**
 * WO-23 · 第四夜 B5 对讲台（`src/ui/night4.ts`）的纯函数与纪律。
 *
 * - 方框字十个字形互不相同；拨号盘盘面与守则第九条（引擎 encodeDigit / readGlyph）逐格一致；
 * - 交接本的五个字只在一个拨法下前三个字对上 0 1 9；
 * - 录音条只带玩家看得见的东西（频道、种类、第几问、说出口的数、波形来源），同一行永远频道一在左；
 *   能点住当凭据的只有「某一问里的回答」；
 * - 只凭这些（交接本、盘面、录音条、频道上的话）500 个种子都能接通 019、听完四句、给收台面板上电；
 * - 源码纪律：界面不读 speaker、不调判对错 / 判复读 / 判回声的函数；
 * - 第四夜字典四套（中英 × 两皮肤）键齐、占位符一致、0 术语、科技馆不串台。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKINS, TEXT_KEYS, isTextKey, resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';
import { CHANNELS, DIAL_SIZE, GLYPHS, boxGroup, encodeDigit, readGlyph, type ChannelId } from '../src/engine/radio';
import {
  NIGHT4_ENDING_IDS,
  createNight4,
  isPanelPowered,
  night4Accuse,
  night4Ask,
  night4Ending,
  night4Execute,
  night4Finale,
  night4Listen,
  night4Phase,
  night4Reply,
  night4Strike,
  night4Toggle,
  night4TurnRing,
  rewindNight4,
  type Night4Notice,
  type Night4State,
} from '../src/engine/night4';
import { NIGHT4_RULEBOOK, pageText, renderPage, type RenderedBlock } from '../src/engine/rulebook';
import { HANDLES, HANDLES_START, type HandleId, type Handles } from '../src/engine/wrapUp';
import {
  GLYPH_STROKES,
  STATIC_WAVE,
  channelFace,
  dialFace,
  endingKeys4,
  fileNight4Ending,
  glyphId,
  hasLiveNight4,
  heldAfter,
  night4Mood,
  noticeKey4,
  sayText,
  stripRows,
  wavePoints,
  bookPageNumber4,
  finaleKey,
  handleFace,
  noticePage4,
  registerLive,
  rulesLive,
  type LocalNotice,
} from '../src/ui/night4';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);
const BANNED_ZH =
  /二进制|逻辑|真值表|布尔|比特|算法|加密|解密|密钥|密匙|密文|明文|密码|认证|口令|哈希|重放|挑战|命题|凯撒|移位|校验|协议/;
const BANNED_EN =
  /binary|truth table|logic|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|encrypt|decrypt|cipher|password|authenticat|\bhash|replay|nonce|proposition|caesar|secret key|protocol/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/;

const N4_KEYS = TEXT_KEYS.filter((k) => k.startsWith('n4.') || /^ending\.BE-(19|2[0-4])/.test(k));
const say = (key: TextKey, locale: Locale, skin: Skin) => resolveText(key, { locale, skin });
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// ─────────────────────────── 只凭看得见的东西值班的玩家 ───────────────────────────

/** 转内圈，直到外圈 0、1、9 对着交接本的前三个字（守则第 4 页 019 红笔：「先写我」）。 */
function findTurn(book: readonly number[]): number[] {
  const hits: number[] = [];
  for (let r = 0; r < DIAL_SIZE; r++) {
    const face = dialFace(r);
    if (face[0] === book[0] && face[1] === book[1] && face[9] === book[2]) hits.push(r);
  }
  return hits;
}

/** 一个守规矩的玩家：对出格数、问、读录音条、点住报错的那一格拆穿、回 019、听完四句。 */
function playVisible(seed: number): { s: Night4State; asks: number } {
  let s = createNight4(seed);
  const book = boxGroup(s.radio.turn); // 交接本上印着的五个字
  const [r] = findTurn(book);
  for (let i = 0; i < r!; i++) s = night4TurnRing(s, 1);
  expect(s.radio.ring).toBe(r);
  const order = [5, 2, 7, 4, 8, 3, 6, 1, 0, 9];
  let asks = 0;
  for (const n of order) {
    if (s.radio.exposed) break;
    s = night4Ask(s, n);
    asks += 1;
    expect(s.status, `seed ${seed} 问 ${n}`).toBe('working');
    const row = stripRows(s.radio).find((x) => x.kind === 'round' && x.ask === n)!;
    const wrong = row.cells.find((c) => c.pickable && c.digit !== null && c.digit !== (n + r!) % DIAL_SIZE);
    if (wrong) s = night4Accuse(s, wrong.channel, wrong.round!);
  }
  expect(s.radio.exposed, `seed ${seed} 拆穿`).not.toBeNull();
  // 019 问你的那一句：没被拆穿的那一路最近说的一句
  const other = CHANNELS.find((c) => c !== s.radio.exposed)!;
  const challenge = channelFace(s.radio, other).last!;
  expect(challenge.kind).toBe('challenge');
  s = night4Reply(s, (challenge.digit! + r!) % DIAL_SIZE);
  expect(night4Phase(s), `seed ${seed} 接通`).toBe('briefing');
  for (let i = 0; i < 4; i++) s = night4Listen(s);
  return { s, asks };
}

describe('方框字与拨号盘', () => {
  it('十个方框字字形互不相同，且只用固定笔画（四套皮肤 / 语言同形，不进字典）', () => {
    const strokes = GLYPHS.map((g) => GLYPH_STROKES[g]);
    expect(new Set(strokes).size).toBe(10);
    for (const d of strokes) expect(d).toMatch(/^[MLHVhvz0-9. -]+$/);
    expect(TEXT_KEYS.some((k) => k.includes('glyph'))).toBe(false);
    expect(glyphId(13)).toBe('g3');
    expect(glyphId(-1)).toBe('g9');
  });

  it('盘面与守则第九条逐格一致：拨 r 格时外圈 d 对着的字，读回来就是 d（10 × 10 穷举）', () => {
    for (let r = 0; r < DIAL_SIZE; r++) {
      const face = dialFace(r);
      expect(new Set(face).size).toBe(10);
      for (let d = 0; d < DIAL_SIZE; d++) {
        expect(face[d]).toBe(encodeDigit(d, r));
        expect(readGlyph(face[d]!, r)).toBe(d);
      }
    }
    expect(dialFace(-3)).toEqual(dialFace(7));
  });

  it('交接本的五个字：只有拨到 019 的格数时，前三个字对着 0 1 9，后两个对着 2 0', () => {
    for (const seed of SEEDS) {
      const { turn } = createNight4(seed).radio;
      const book = boxGroup(turn);
      expect(findTurn(book), `seed ${seed}`).toEqual([turn]);
      const face = dialFace(turn);
      expect(face[2]).toBe(book[3]);
      expect(face[0]).toBe(book[4]);
    }
  });
});

describe('录音条与频道', () => {
  it('500 个种子：录音条一格对一句、不带 speaker、同一行频道一在左；能点的只有某一问的回答', () => {
    let swapped = 0;
    for (const seed of SEEDS) {
      let s = createNight4(seed);
      if (s.radio.real === 'ch2') swapped += 1;
      s = night4Ask(s, 4);
      s = night4Ask(s, 6);
      const rows = stripRows(s.radio);
      const cells = rows.flatMap((r) => r.cells);
      expect(cells.map((c) => c.id).sort()).toEqual(s.radio.log.map((u) => u.id).sort());
      for (const c of cells) {
        expect('speaker' in c).toBe(false);
        expect(c.pickable).toBe((c.kind === 'answer' || c.kind === 'static') && c.round !== null);
      }
      expect(rows[0]!.kind).toBe('opening');
      for (const row of rows) {
        if (row.cells.length === 2) expect(row.cells.map((c) => c.channel)).toEqual(['ch1', 'ch2']);
      }
      const rounds = rows.filter((r) => r.kind === 'round');
      expect(rounds.map((r) => r.ask)).toEqual([4, 6]);
      // 催促句在纸上，却不是凭据
      const pleas = cells.filter((c) => c.kind === 'askAgain' || c.kind === 'answerMe');
      expect(pleas.length).toBeGreaterThanOrEqual(3);
      expect(pleas.every((c) => !c.pickable)).toBe(true);
      // 开场两路同一条波形（照实画）
      const [a, b] = rows[0]!.cells;
      expect(wavePoints(seed, a!)).toEqual(wavePoints(seed, b!));
    }
    expect(swapped).toBeGreaterThan(100); // 019 在频道二的局足够多，排序确实起作用
  });

  it('拆穿之前两路的灯一样闪，看灯认不出谁是 019；拆穿后那一路只剩沙沙声，接通后另一路常亮', () => {
    for (const seed of SEEDS.slice(0, 120)) {
      let s = createNight4(seed);
      expect(CHANNELS.map((c) => channelFace(s.radio, c).lamp)).toEqual(['talk', 'talk']);
      s = night4Ask(s, 3);
      expect(CHANNELS.map((c) => channelFace(s.radio, c).lamp)).toEqual(['talk', 'talk']);
      // 两路最近一句都是「问你一个数」之类的话，或者回答——总之不是空的
      for (const c of CHANNELS) expect(channelFace(s.radio, c).last).not.toBeNull();
    }
    const { s } = playVisible(7);
    const exposed = s.radio.exposed!;
    expect(channelFace(s.radio, exposed)).toEqual({ lamp: 'hiss', last: null });
    const other = CHANNELS.find((c) => c !== exposed)!;
    expect(channelFace(s.radio, other).lamp).toBe('steady');
    expect(channelFace(s.radio, other).last!.kind).toBe('linked');
    // 接通那一句的波形比别的长（规格 §6）
    expect(wavePoints(7, channelFace(s.radio, other).last!).length).toBeGreaterThan(24);
  });

  it('听不清的一格画同一片静电；台词键齐全、带上说出口的数', () => {
    const s = night4Ask(createNight4(11), 2);
    const stat = stripRows(s.radio)
      .flatMap((r) => r.cells)
      .find((c) => c.kind === 'static')!;
    expect(wavePoints(11, stat)).toBe(STATIC_WAVE);
    for (const kind of ['opening', 'answer', 'static', 'askAgain', 'answerMe', 'challenge', 'linked'] as const) {
      const t = sayText({ kind, digit: kind === 'answer' || kind === 'answerMe' || kind === 'challenge' ? 6 : null });
      expect(isTextKey(t.key), kind).toBe(true);
      const text = resolveText(t.key, { locale: 'zh-CN', skin: 'night-shift' }, t.params);
      if (t.params.digit !== undefined) expect(text).toContain('6');
      expect(text).not.toMatch(/\{\w+\}/);
    }
  });

  it('点住的一格：录音条清空（对话重来）或拆穿之后就松手', () => {
    let s = night4Ask(createNight4(21), 5);
    const held = { round: 0, channel: 'ch1' as ChannelId };
    expect(heldAfter(s.radio, held)).toEqual(held);
    expect(heldAfter(s.radio, { round: 3, channel: 'ch1' })).toBeNull();
    s = night4Ask(s, 5); // 同一个数问两遍 → #BE-20
    expect(s.status).toBe('fault');
    s = rewindNight4(s);
    expect(s.radio.rounds).toHaveLength(0);
    expect(heldAfter(s.radio, held)).toBeNull();
    const { s: done } = playVisible(21);
    expect(heldAfter(done.radio, held)).toBeNull();
  });
});

describe('只凭看得见的东西整夜', () => {
  it('500 个种子：对出格数、拆穿回声、回 019 的数、听完四句，收台面板上电；问的数不超过 5 个', () => {
    for (const seed of SEEDS) {
      const { s, asks } = playVisible(seed);
      expect(isPanelPowered(s), `seed ${seed}`).toBe(true);
      expect(night4Phase(s)).toBe('wrapUp');
      expect(asks).toBeLessThanOrEqual(5);
      expect(s.radio.stats.faults).toEqual([]);
    }
  });

  it('三种出事都走得到盖章，倒带后格数与拨号盘不丢', () => {
    // #BE-20：同一个数问两遍
    let s = night4TurnRing(createNight4(3), 4);
    s = night4Ask(night4Ask(s, 1), 1);
    expect(s.fault).toBe('askedTwice');
    s = rewindNight4(s);
    expect(s.radio.ring).toBe(4);
    // #BE-19：拆穿之前就回了回声问的数
    s = night4Reply(night4Ask(s, 2), 0);
    expect(s.fault).toBe('answeredEarly');
    s = rewindNight4(s);
    // #BE-21：点住听不清的那一格
    s = night4Ask(s, 8);
    const stat = stripRows(s.radio)
      .flatMap((r) => r.cells)
      .find((c) => c.kind === 'static')!;
    s = night4Accuse(s, stat.channel, stat.round!);
    expect(s.fault).toBe('falseAccusation');
    expect(rewindNight4(s).radio.ring).toBe(4);
  });
});

describe('入柜、现场与收音机', () => {
  it('结局入柜：新的按编号排好，已有的「已在柜中」', () => {
    let filed = fileNight4Ending([], 'BE-21');
    expect(filed).toEqual({ collected: ['BE-21'], filing: 'new' });
    filed = fileNight4Ending(filed.collected, 'BE-19');
    expect(filed.collected).toEqual(['BE-19', 'BE-21']);
    expect(fileNight4Ending(filed.collected, 'BE-19').filing).toBe('again');
    for (const id of NIGHT4_ENDING_IDS) {
      const keys = endingKeys4(id);
      expect(isTextKey(keys.title) && isTextKey(keys.caption), id).toBe(true);
    }
  });

  it('有现场才要按两次离岗：拨过内圈、问过数、出过事', () => {
    const s = createNight4(1);
    expect(hasLiveNight4(s, 0)).toBe(false);
    expect(hasLiveNight4(night4TurnRing(s, 1), 0)).toBe(true);
    expect(hasLiveNight4(night4Ask(s, 1), 0)).toBe(true);
    expect(hasLiveNight4(s, 1)).toBe(true);
  });

  it('收音机：盖章时没声；有人问着你数时紧一点；没开机时平静', () => {
    const s = createNight4(2);
    expect(night4Mood(s, true, false)).toBe('calm');
    expect(night4Mood(s, false, false)).toBe('calm');
    const asked = night4Ask(s, 4);
    expect(asked.radio.pending).not.toBeNull();
    expect(night4Mood(asked, true, false)).toBe('tense');
    expect(night4Mood(asked, true, true)).toBe('hush');
  });

  it('每一种提示都有字（含界面自己的两句）', () => {
    const all: Array<Night4Notice | LocalNotice> = [
      'panelOff',
      'nothingToHear',
      'notWorking',
      'notListening',
      'outOfRange',
      'noAsksLeft',
      'noSuchRound',
      'alreadyExposed',
      'nothingToAnswer',
      'strikeLimit',
      'pickFirst',
      'pickLine',
    ];
    for (const n of all) expect(isTextKey(noticeKey4(n)), n).toBe(true);
  });
});

describe('源码纪律', () => {
  const src = readFileSync('src/ui/night4.ts', 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('界面不读谁说的，也不调判对错 / 判复读 / 判回声 / 读纸条的函数', () => {
    for (const banned of ['expectedAnswer', 'echoChannel', 'isCopy', 'readGroup', 'readGlyph', '.speaker', '.real', 'realSaid', '.turn', 'forgedLines', 'consistentStrikes', 'classifyHandles', 'trueLines', 'models', 'satisfies', 'wrapUpLayout', '.layout', '.door', '.holds', 'FINALES', 'redPenFact']) {
      if (banned === '.turn') {
        // 交接本只用 boxGroup(turn) 印出五个字，别处不许读格数
        expect(code.match(/\.turn\b/g)?.length ?? 0, banned).toBe(1);
        expect(code).toMatch(/boxGroup\(s\.radio\.turn\)/);
        continue;
      }
      expect(code.includes(banned), banned).toBe(false);
    }
  });

  it('不直接调对讲机引擎的动作（都走整夜状态机），拨号盘拨对时没有任何灯和声音', () => {
    for (const fn of ['ask(', 'accuse(', 'reply(', 'turnRing(', 'rewindRadio(']) {
      const plain = new RegExp(`(?<![A-Za-z0-9])${fn.replace('(', '\\(')}`);
      expect(plain.test(code), fn).toBe(false);
    }
    // WO-25：扬声器只有一个出口 sound()，声音只从 deriveNight4Cues（看得见的变化）、终章节拍表、
    // 沙沙声定时与几个纯机械动作（护盖、抽屉、打印纸、写字、贴纸条、纸条格数）来
    expect(code.match(/deck\.play\(/g)?.length ?? 0).toBe(1);
    const literal = [...code.matchAll(/sound\('([\w.-]+)'\)/g)].map((m) => m[1]).sort();
    expect([...new Set(literal)]).toEqual(['drawer', 'n4.cover', 'n4.paper', 'n4.ratchet', 'n4.write', 'printer']);
  });
});

describe('第四夜字典', () => {
  it('四套键齐全（中英 × 两皮肤），英文无汉字，占位符一致', () => {
    expect(N4_KEYS.length).toBeGreaterThan(80);
    for (const skin of SKINS) {
      for (const key of N4_KEYS) {
        const zh = say(key, 'zh-CN', skin);
        const en = say(key, 'en', skin);
        expect(zh.length, key).toBeGreaterThan(0);
        expect(en === key, `${skin}/${key} 英文缺键`).toBe(false);
        expect(CJK.test(en), `${skin}/${key}: ${en}`).toBe(false);
        expect(placeholders(en), `${skin}/${key}`).toEqual(placeholders(zh));
      }
    }
  });

  it('0 术语（含第四夜加禁的词），科技馆不串深夜值班的叫法', () => {
    for (const skin of SKINS) {
      for (const key of N4_KEYS) {
        expect(say(key, 'zh-CN', skin), key).not.toMatch(BANNED_ZH);
        expect(say(key, 'en', skin), key).not.toMatch(BANNED_EN);
      }
    }
    for (const key of N4_KEYS) {
      expect(say(key, 'zh-CN', 'museum'), key).not.toMatch(NIGHT_ONLY_ZH);
      expect(say(key, 'en', 'museum'), key).not.toMatch(NIGHT_ONLY_EN);
    }
  });

  it('结局名与盖章短句照规格 §4；019 的四句照规格 §6', () => {
    expect(say('ending.BE-19', 'zh-CN', 'night-shift')).toBe('#BE-19 乱回暗号');
    expect(say('ending.BE-21', 'zh-CN', 'museum')).toBe('#BE-21 冤枉了伙伴');
    expect(say('ending.BE-20', 'en', 'night-shift')).toBe('#BE-20 Asked Twice');
    expect(say('ending.BE-21', 'en', 'museum')).toBe('#BE-21 Blamed the Wrong Friend');
    expect(say('ending.BE-21.caption', 'zh-CN', 'night-shift')).toBe('你掐断了一路。另一路还在说：别怕，我在。');
    expect(resolveText('ending.BE-21.caption', { locale: 'zh-CN', skin: 'museum' }, { channel: '一号台' })).toBe(
      '你把一号台关掉了。另一个台笑嘻嘻地说：现在只剩我啦。',
    );
    expect(say('n4.line.1', 'zh-CN', 'night-shift')).toBe('是我。你对出来了。');
    expect(say('n4.line.1', 'zh-CN', 'museum')).toBe('是我！你对出暗号啦。');
    expect(say('n4.say.opening', 'zh-CN', 'night-shift')).toBe('我是 019。问我那句话。');
  });
});

// ─────────────────────────── WO-24 · 守则第 5 页与收台把手 ───────────────────────────

/**
 * 另写一份八行的意思（只认页上印着的中文字，不调引擎的 holds）：玩家读字、自己推。
 * 15 句全部列出——每局印哪八行随种子。
 */
const READ_LINE: Readonly<Record<string, (h: Handles) => boolean>> = {
  '隔音门要打开。': (h) => h.booth,
  '封线闸和应急梯门，不能都拉开。': (h) => !(h.seal && h.stairs),
  '封线闸和应急梯门，至少拉开一个。': (h) => h.seal || h.stairs,
  '封线闸拉上时，对讲机电源要关掉。': (h) => !h.seal || !h.radio,
  '封线闸不拉时，对讲机电源要开着。': (h) => h.seal || h.radio,
  '走应急梯时，对讲机电源要开着。': (h) => !h.stairs || h.radio,
  '对讲机电源开着时，应急梯门要打开。': (h) => !h.radio || h.stairs,
  '隔音门不许打开。': (h) => !h.booth,
  '隔音门要一直锁着。': (h) => !h.booth,
  '封线闸和应急梯门，都要拉开。': (h) => h.seal && h.stairs,
  '封线闸和应急梯门，都不许动。': (h) => !h.seal && !h.stairs,
  '封线闸拉上，对讲机电源也要开着。': (h) => h.seal && h.radio,
  '走应急梯，对讲机电源要关掉。': (h) => h.stairs && !h.radio,
  '封线闸不拉，对讲机电源也要关掉。': (h) => !h.seal && !h.radio,
  '应急梯门关着，对讲机电源要开着。': (h) => !h.stairs && h.radio,
};
const EVERY_POSITION: Handles[] = Array.from({ length: 16 }, (_, m) => ({
  seal: (m & 1) !== 0,
  booth: (m & 2) !== 0,
  stairs: (m & 4) !== 0,
  radio: (m & 8) !== 0,
}));
/** 019 的红笔「我在隔音门后面。」：手写的，不在八行里，玩家照它读。 */
const RED_PEN = (h: Handles) => h.booth;

/** 守则第 5 页上印着的八行（文字）。 */
function printedLines(s: Night4State): string[] {
  const wrap = renderPage(NIGHT4_RULEBOOK.find((p) => p.id === 'wrap')!, {
    locale: 'zh-CN',
    skin: 'night-shift',
    wrap: rulesLive(s),
  }).blocks.find((b) => b.kind === 'rules') as Extract<RenderedBlock, { kind: 'rules' }>;
  return wrap.lines.map((l) => l.text);
}

/** 玩家的推演：划掉哪两行后，剩下六行加红笔能同时成立；返回那一组与它的拉法。 */
function reasonOut(lines: readonly string[]): { pair: [number, number]; ways: Handles[] }[] {
  const out: { pair: [number, number]; ways: Handles[] }[] = [];
  for (let a = 0; a < lines.length; a++) {
    for (let b = a + 1; b < lines.length; b++) {
      const rest = lines.filter((_, i) => i !== a && i !== b);
      const ways = EVERY_POSITION.filter((h) => RED_PEN(h) && rest.every((t) => READ_LINE[t]!(h)));
      if (ways.length > 0) out.push({ pair: [a, b], ways });
    }
  }
  return out;
}

function pullTo(s: Night4State, target: Handles): Night4State {
  for (const h of HANDLES) if (s.wrap.handles[h] !== target[h]) s = night4Toggle(s, h);
  return s;
}

describe('WO-24 · 守则第 5 页与收台把手（只凭看得见的东西）', () => {
  it('500 个种子：读第 5 页的字推出唯一一组划法，红笔划掉、照它的两种拉法都交得了班', () => {
    const finales = new Set<string>();
    for (const seed of SEEDS) {
      const { s: ready } = playVisible(seed);
      expect(isPanelPowered(ready)).toBe(true);
      const lines = printedLines(ready);
      expect(lines).toHaveLength(8);
      for (const t of lines) expect(READ_LINE[t], `seed ${seed}: ${t}`).toBeDefined();
      const found = reasonOut(lines);
      expect(found, `seed ${seed}`).toHaveLength(1);
      const { pair, ways } = found[0]!;
      expect(ways, `seed ${seed}`).toHaveLength(2);
      for (const way of ways) {
        let s = night4Strike(night4Strike(ready, pair[0]), pair[1]);
        expect(s.wrap.struck).toEqual(pair);
        s = night4Execute(pullTo(s, way));
        expect(s.status, `seed ${seed}`).toBe('cleared');
        finales.add(night4Finale(s)!);
        expect(registerLive(s, 14 * 60_000)).toEqual({ asks: ready.radio.rounds.length, linked: true, signOut: '23:14' });
        expect(rulesLive(s).live).toBe(false);
      }
    }
    expect([...finales].sort()).toEqual(['seal', 'stairs']);
  });

  it('划线只是红笔：不划也能交班，划错两行也照把手判', () => {
    const { s: ready } = playVisible(21);
    const ways = reasonOut(printedLines(ready))[0]!.ways;
    expect(night4Execute(pullTo(ready, ways[0]!)).status).toBe('cleared');
    const wrongPair = night4Strike(night4Strike(ready, 0), 1);
    expect(night4Execute(pullTo(wrongPair, ways[1]!)).status).toBe('cleared');
  });

  it('三个收台结局都走得到；倒带后把手与红笔原样，排版不变', () => {
    const { s: ready } = playVisible(5);
    const struck = night4Strike(ready, 2);
    const cases: Array<[Handles, string]> = [
      [HANDLES_START, 'BE-23'], // 隔音门没开
      [{ seal: false, booth: true, stairs: false, radio: true }, 'BE-22'], // 都不拉
      [{ seal: true, booth: true, stairs: false, radio: true }, 'BE-24'], // 封线却开着对讲机
    ];
    for (const [pos, id] of cases) {
      const s = night4Execute(pullTo(struck, pos));
      expect(night4Ending(s)).toBe(id);
      const back = rewindNight4(s);
      expect(back.status).toBe('working');
      expect(back.wrap.handles).toEqual(pos);
      expect(back.wrap.struck).toEqual([2]);
      expect(printedLines(back)).toEqual(printedLines(ready));
    }
  });

  it('面板没上电时：守则第 5 页的八行不能划，把手和执行只给提示', () => {
    const s = createNight4(9);
    expect(rulesLive(s).live).toBe(false);
    expect(rulesLive(s).lines).toEqual(s.wrap.lines);
    expect(night4Toggle(s, 'booth').notice).toBe('panelOff');
    expect(night4Strike(s, 0).notice).toBe('panelOff');
    expect(night4Execute(s).notice).toBe('panelOff');
    expect(night4Execute(s).status).toBe('working');
  });

  it('把手铭牌：位置字四套都有字，只随把手位置变；两种拉法的名字有字', () => {
    for (const h of HANDLES as readonly HandleId[]) {
      for (const on of [true, false]) {
        const face = handleFace({ ...HANDLES_START, [h]: on }, h);
        expect(face.on).toBe(on);
        for (const skin of SKINS) for (const locale of ['zh-CN', 'en'] as const) expect(isTextKey(face.key) && say(face.key, locale, skin).length > 0).toBe(true);
      }
    }
    expect(say(finaleKey('seal'), 'zh-CN', 'night-shift')).toBe('封线');
    expect(say(finaleKey('stairs'), 'zh-CN', 'night-shift')).toBe('上楼');
    expect(say(finaleKey('seal'), 'zh-CN', 'museum')).toBe('断电');
    expect(resolveText('n4.handoff.stamp', { locale: 'en', skin: 'night-shift' }, { finale: say(finaleKey('stairs'), 'en', 'night-shift') })).toBe(
      'Handed over · Go Upstairs',
    );
  });

  it('提示的「翻开守则」翻到的页真实存在，而且那一页写着相关的条款', () => {
    const pages: Array<[Night4Notice | LocalNotice, string, string]> = [
      ['noAsksLeft', 'asks', '第五条'],
      ['nothingToAnswer', 'asks', '第七条'],
      ['pickLine', 'asks', '第六条'],
      ['strikeLimit', 'wrap', '第十条'],
      ['panelOff', 'wrap', '第十条'],
    ];
    for (const [n, id, clause] of pages) {
      expect(noticePage4(n), n).toBe(id);
      const text = pageText(renderPage(NIGHT4_RULEBOOK.find((p) => p.id === id)!, { locale: 'zh-CN', skin: 'night-shift' })).join('');
      expect(text, n).toContain(clause);
    }
    for (const n of ['pickFirst', 'notListening', 'outOfRange', 'noSuchRound', 'alreadyExposed', 'nothingToHear', 'notWorking'] as const) {
      expect(noticePage4(n), n).toBeNull();
    }
    expect(bookPageNumber4('wrap')).toBe(5);
    expect(bookPageNumber4('asks')).toBe(3);
    expect(bookPageNumber4('nope')).toBe(0);
    for (const skin of SKINS) expect(resolveText('n4.notice.book', { locale: 'en', skin }, { page: 5 })).toMatch(/page 5$/);
  });

  it('离岗要按两次：扳过把手、动过红笔都算现场；交班后不算', () => {
    const { s: ready } = playVisible(30);
    expect(hasLiveNight4(night4Toggle(ready, 'booth'), 0)).toBe(true);
    expect(hasLiveNight4(night4Strike(ready, 3), 0)).toBe(true);
    const ways = reasonOut(printedLines(ready))[0]!.ways;
    expect(hasLiveNight4(night4Execute(pullTo(ready, ways[0]!)), 0)).toBe(false);
  });
});

describe('WO-24 · 源码纪律（守则夹与字形）', () => {
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('守则第 5 页的画法与页面数据不读真假：rulebook.ts / console.ts / glyphs.ts 不调判真假的函数', () => {
    for (const file of ['src/engine/rulebook.ts', 'src/ui/console.ts', 'src/ui/glyphs.ts']) {
      const code = strip(readFileSync(file, 'utf8'));
      for (const banned of ['forgedLines', 'consistentStrikes', 'classifyHandles', 'trueLines', 'models(', 'wrapUpLayout', '.holds', 'FINALES', 'expectedAnswer', 'echoChannel', 'isCopy']) {
        expect(code.includes(banned), `${file}: ${banned}`).toBe(false);
      }
    }
  });
});
