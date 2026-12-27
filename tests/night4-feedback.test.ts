/**
 * WO-25 · 第四夜反馈层：声音不泄题（500 个种子）、#BE-22 两种演出、档案柜 · B5、终章节拍与给 021 的纸条、
 * 《异常复盘档案 #04》四语境完整渲染且数据来自本局、存档 epilogue 容错、源码纪律。
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CUE_IDS, CUE_RECIPES, MAX_CUE_MS, MAX_LAYER_GAIN, cueLength } from '../src/engine/feedback';
import { TEXT_KEYS, resolveText, type Locale, type Skin } from '../src/engine/gameState';
import { emptySave, parseSave, recordFinale, recordNote, serializeSave } from '../src/engine/hub';
import {
  LINKED_LINES,
  NIGHT4_ENDING_IDS,
  createNight4,
  night4Accuse,
  night4Ask,
  night4Execute,
  night4Listen,
  night4Reply,
  night4Strike,
  night4Toggle,
  night4TurnRing,
  rewindNight4,
  type Night4State,
} from '../src/engine/night4';
import {
  DEBRIEF04_KEYS,
  DEBRIEF04_SECTIONS,
  FINALE_BEATS,
  FINALE_END,
  FINALE_OPEN_MS,
  NOTE_021,
  NOTE_BEAT,
  debrief04Facts,
  deriveNight4Cues,
  endingScene,
  finaleBeat,
  finaleCaption,
  floorsDark,
  hissCue,
  linesDark,
  night4Wall,
  noteGlyphs,
  renderDebrief04,
  stepCount,
} from '../src/engine/night4Feedback';
import {
  ASK_LIMIT,
  CHANNELS,
  DIAL_SIZE,
  SIGNATURE,
  askedNumbers,
  boxGroup,
  encodeDigit,
  expectedAnswer,
  readGroup,
  type ChannelId,
} from '../src/engine/radio';
import { ALL_HANDLES, HANDLES, forgedLines, ruleLine, type Finale, type Handles } from '../src/engine/wrapUp';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);
const CONTEXTS: { locale: Locale; skin: Skin }[] = [
  { locale: 'zh-CN', skin: 'night-shift' },
  { locale: 'zh-CN', skin: 'museum' },
  { locale: 'en', skin: 'night-shift' },
  { locale: 'en', skin: 'museum' },
];
const CJK = /[\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/;
const BANNED_ZH =
  /二进制|逻辑|真值表|布尔|比特|算法|加密|解密|密钥|密匙|密文|明文|密码|认证|口令|哈希|重放|挑战|命题|凯撒|移位|校验|协议/;
const BANNED_EN =
  /binary|truth table|logic|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|encrypt|decrypt|cipher|password|authenticat|\bhash|replay|nonce|proposition|caesar|secret key|protocol/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;

// ───────── 只凭玩家看得见的东西值班（同 tests/night4.test.ts） ─────────

function crackTurn(glyphs: readonly number[]): number {
  for (let ring = 0; ring < DIAL_SIZE; ring++) {
    if (readGroup(glyphs.slice(0, 3), ring).every((d, i) => d === SIGNATURE[i])) return ring;
  }
  throw new Error('对不上');
}

function fresh(s: Night4State, start: number): number {
  const asked = new Set(askedNumbers(s.radio));
  for (let i = 0; i < DIAL_SIZE; i++) {
    const n = (start + i) % DIAL_SIZE;
    if (!asked.has(n)) return n;
  }
  throw new Error('没有没问过的数');
}

function wrongOne(s: Night4State, count: number): { channel: ChannelId; round: number } | null {
  for (let i = 0; i < s.radio.rounds.length; i++) {
    const r = s.radio.rounds[i]!;
    for (const ch of CHANNELS) {
      const d = r.answers[ch].digit;
      if (d !== null && d !== expectedAnswer(r.n, count)) return { channel: ch, round: i };
    }
  }
  return null;
}

/** 对讲机那一半：转内圈对上格数 → 问 → 拆穿 → 回 019 的数（每一步都过 deriveNight4Cues）。 */
function link(start: Night4State, step: (prev: Night4State, next: Night4State) => void = () => {}): Night4State {
  const count = crackTurn(boxGroup(start.radio.turn));
  let s = start;
  const go = (next: Night4State) => {
    step(s, next);
    s = next;
  };
  for (let i = 0; i < count; i++) go(night4TurnRing(s, 1));
  let guard = 0;
  while (!wrongOne(s, count)) {
    go(night4Ask(s, fresh(s, guard * 3)));
    if (++guard > ASK_LIMIT) throw new Error('问满了还拆不穿');
  }
  const hit = wrongOne(s, count)!;
  go(night4Accuse(s, hit.channel, hit.round));
  go(night4Reply(s, expectedAnswer(s.radio.challenge!, count)));
  for (let i = 0; i < LINKED_LINES; i++) go(night4Listen(s));
  return s;
}

function deduce(lines: readonly string[]): { strike: [number, number]; ways: Handles[] } {
  const found: { strike: [number, number]; ways: Handles[] }[] = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const rest = lines.filter((_, k) => k !== i && k !== j);
      const ways = ALL_HANDLES.filter((h) => h.booth && rest.every((id) => ruleLine(id).holds(h)));
      if (ways.length) found.push({ strike: [i, j], ways });
    }
  }
  if (found.length !== 1) throw new Error(`推出 ${found.length} 组`);
  return found[0]!;
}

function pull(s: Night4State, h: Handles): Night4State {
  let next = s;
  for (const k of HANDLES) if (next.wrap.handles[k] !== h[k]) next = night4Toggle(next, k);
  return next;
}

/** 整夜交班：接通、红笔划掉推出的两行、照 finale 拉好、执行。 */
function clear(seed: number, finale: Finale): Night4State {
  let s = link(createNight4(seed));
  const { strike, ways } = deduce(s.wrap.lines);
  s = night4Strike(night4Strike(s, strike[0]), strike[1]);
  const way = ways.find((h) => (h.seal ? 'seal' : 'stairs') === finale)!;
  return night4Execute(pull(s, way));
}

// ─────────────────────────── 声音不泄题 ───────────────────────────

describe('WO-25 · 声音只跟着看得见的变化走', () => {
  it('配方：第四夜每个声音 ≤ 3 秒、单层增益 ≤ 0.6；六个结局各有一层', () => {
    const n4 = CUE_IDS.filter((c) => c.startsWith('n4.') || /^ending\.BE-(19|2[0-4])$/.test(c));
    expect(n4.length).toBe(23);
    for (const id of n4) {
      expect(cueLength(id), id).toBeLessThanOrEqual(MAX_CUE_MS);
      for (const layer of CUE_RECIPES[id]) expect(layer.gain, id).toBeLessThanOrEqual(MAX_LAYER_GAIN);
    }
    for (const id of NIGHT4_ENDING_IDS) expect(CUE_IDS).toContain(`ending.${id}`);
  });

  it('500 个种子整夜：拨内圈只有棘轮声、问只有对讲声、拆穿 / 接通 / 听各一声，交班一声铃', () => {
    for (const seed of SEEDS) {
      const heard: string[][] = [];
      const s = link(createNight4(seed), (a, b) => heard.push(deriveNight4Cues(a, b)));
      const flat = heard.flat();
      expect(new Set(flat), String(seed)).toEqual(new Set(['n4.ratchet', 'n4.talk', 'n4.expose', 'n4.link', 'n4.listen']));
      expect(flat.filter((c) => c === 'n4.expose')).toHaveLength(1);
      expect(flat.filter((c) => c === 'n4.link')).toHaveLength(1);
      expect(flat.filter((c) => c === 'n4.listen')).toHaveLength(LINKED_LINES);
      for (const cues of heard) expect(cues.length).toBeLessThanOrEqual(2);
      const done = clear(seed, 'seal');
      expect(done.status).toBe('cleared');
      expect(s.status).toBe('working');
    }
  });

  it('拨号盘拨到哪一格都是同一声：拨对格数那一下和别的格一样', () => {
    for (const seed of SEEDS.slice(0, 100)) {
      let s = createNight4(seed);
      for (let i = 0; i < DIAL_SIZE * 2; i++) {
        const next = night4TurnRing(s, i < DIAL_SIZE ? 1 : -1);
        expect(deriveNight4Cues(s, next)).toEqual(['n4.ratchet']);
        s = next;
      }
    }
  });

  it('500 个种子：红笔划哪一行（被改的或真的）、擦掉，都是同一声笔响', () => {
    for (const seed of SEEDS) {
      const ready = link(createNight4(seed));
      const forged = forgedLines(ready.wrap);
      for (let i = 0; i < ready.wrap.lines.length; i++) {
        const struck = night4Strike(ready, i);
        expect(deriveNight4Cues(ready, struck), `${seed}/${i} ${forged.includes(i)}`).toEqual(['n4.pen']);
        expect(deriveNight4Cues(struck, night4Strike(struck, i))).toEqual(['n4.pen']);
      }
    }
  });

  it('16 种把手位置：扳哪一只、往哪一头，都是同一声把手响（拉对了不另响）', () => {
    const ready = link(createNight4(7));
    for (const h of ALL_HANDLES) {
      let s = pull(ready, h);
      for (const k of HANDLES) {
        const next = night4Toggle(s, k);
        expect(deriveNight4Cues(s, next)).toEqual(['n4.handle']);
        s = next;
      }
    }
  });

  it('只给提示的拒绝不响；出事盖章、倒带各一声；交班只有铃声', () => {
    const s = createNight4(3);
    expect(deriveNight4Cues(s, night4Toggle(s, 'booth'))).toEqual([]); // 面板没上电
    expect(deriveNight4Cues(s, night4Execute(s))).toEqual([]);
    const asked = night4Ask(s, 4);
    const twice = night4Ask(asked, 4);
    expect(deriveNight4Cues(asked, twice)).toEqual(['stamp', 'ending.BE-20']);
    expect(deriveNight4Cues(twice, rewindNight4(twice))).toEqual(['rewind']);
    const ready = link(createNight4(3));
    const { strike, ways } = deduce(ready.wrap.lines);
    const before = pull(night4Strike(night4Strike(ready, strike[0]), strike[1]), ways.find((h) => !h.seal)!);
    const done = night4Execute(before);
    expect(done.status).toBe('cleared');
    expect(deriveNight4Cues(before, done)).toEqual(['clear']);
  });

  it('被拆穿那一路：每第三阵沙沙声里夹一声很轻的「好」', () => {
    expect([0, 1, 2, 3, 4, 5].map(hissCue)).toEqual(['n4.hiss', 'n4.hiss', 'n4.whisper', 'n4.hiss', 'n4.hiss', 'n4.whisper']);
  });
});

// ─────────────────────────── #BE-22 两种演出 ───────────────────────────

describe('WO-25 · 盖章层小场景', () => {
  it('#BE-22 都拉 / 都不拉两种演出都可达，盖章短句同一句；都不拉换一层抖纸声', () => {
    const ready = link(createNight4(11));
    const both = night4Execute(pull(ready, { seal: true, booth: true, stairs: true, radio: true }));
    const neither = night4Execute(pull(ready, { seal: false, booth: true, stairs: false, radio: true }));
    expect(endingScene(both)).toMatchObject({ id: 'BE-22', variant: 'both' });
    expect(endingScene(neither)).toMatchObject({ id: 'BE-22', variant: 'neither' });
    expect(endingScene(neither)!.handles).toEqual({ seal: false, booth: true, stairs: false, radio: true });
    expect(deriveNight4Cues(ready, both)).toEqual(['stamp', 'ending.BE-22']);
    expect(deriveNight4Cues(ready, neither)).toEqual(['stamp', 'n4.rulesShiver']);
    for (const c of CONTEXTS) {
      const a = resolveText('n4.scene.BE-22.both', c);
      const b = resolveText('n4.scene.BE-22.neither', c);
      expect(a).not.toBe(b);
    }
  });

  it('其余五个结局的小场景不分两种；没出事时没有场景', () => {
    const ready = link(createNight4(12));
    expect(endingScene(ready)).toBeNull();
    const shut = night4Execute(ready);
    expect(endingScene(shut)).toMatchObject({ id: 'BE-23', variant: null });
    const missed = night4Execute(pull(ready, { seal: true, booth: true, stairs: false, radio: true }));
    expect(endingScene(missed)).toMatchObject({ id: 'BE-24', variant: null });
    const asked = night4Ask(createNight4(12), 2);
    expect(endingScene(night4Ask(asked, 2))).toMatchObject({ id: 'BE-20', variant: null });
  });
});

// ─────────────────────────── 档案柜 · B5 ───────────────────────────

describe('WO-25 · 档案柜 · B5', () => {
  it('6 格按编号排，没收过的只露编号', () => {
    const wall = night4Wall(['BE-23', 'BE-19']);
    expect(wall.map((w) => w.id)).toEqual([...NIGHT4_ENDING_IDS]);
    expect(wall.filter((w) => w.filed).map((w) => w.id)).toEqual(['BE-19', 'BE-23']);
    for (const w of wall) expect(TEXT_KEYS).toContain(w.caption);
  });
});

// ─────────────────────────── 终章 ───────────────────────────

describe('WO-25 · 终章（规格 §7）', () => {
  it('两种拉法各 10 拍：金章落定后才升起，时刻递增；「上楼」停在 019 递红笔那一拍等纸条', () => {
    for (const f of ['seal', 'stairs'] as const) {
      const beats = FINALE_BEATS[f];
      expect(beats).toHaveLength(FINALE_END);
      expect(beats[0]!.at).toBe(FINALE_OPEN_MS);
      for (let i = 1; i < beats.length; i++) expect(beats[i]!.at).toBeGreaterThan(beats[i - 1]!.at);
      expect(finaleBeat(f, FINALE_OPEN_MS - 1)).toBe(0);
      expect(finaleBeat(f, FINALE_OPEN_MS)).toBe(1);
      for (const b of beats) if (b.cue) expect(cueLength(b.cue)).toBeLessThanOrEqual(MAX_CUE_MS);
    }
    expect(finaleBeat('seal', 60_000)).toBe(FINALE_END);
    expect(finaleBeat('stairs', 600_000)).toBe(NOTE_BEAT);
    expect(finaleCaption('seal', FINALE_END)).toBe('n4.fin.seal.end');
    expect(finaleCaption('stairs', FINALE_END)).toBe('n4.fin.stairs.end');
    expect(finaleCaption('stairs', NOTE_BEAT)).toBe('n4.fin.stairs.pen');
    // 封线：四条线一条一条暗下去；上楼：楼层灯一层一层灭
    expect([2, 3, 4, 5, 6, 10].map(linesDark)).toEqual([0, 1, 2, 3, 4, 4]);
    expect([3, 4, 5, 6, 7, 10].map(floorsDark)).toEqual([0, 1, 2, 3, 4, 4]);
  });

  it('封线有收音机报时、回声最后一声「好」；上楼有脚步与撕便签；两条都有隔音门「咔」', () => {
    const cues = (f: Finale) => FINALE_BEATS[f].map((b) => b.cue);
    expect(cues('seal')).toContain('n4.pips');
    expect(cues('seal')).toContain('n4.whisper');
    expect(cues('stairs')).toContain('n4.steps');
    expect(cues('stairs')).toContain('n4.paper');
    expect(cues('seal')).not.toContain('n4.steps');
    for (const f of ['seal', 'stairs'] as const) expect(cues(f)[1]).toBe('n4.door');
  });

  it('给 021 的纸条：格数只在 1～9 之间转，写出来的字就是老办法（守则第九条）', () => {
    expect(NOTE_021).toEqual([0, 2, 0, 2, 1]);
    for (let c = 1; c <= 9; c++) {
      expect(noteGlyphs(c)).toEqual(NOTE_021.map((d) => encodeDigit(d, c)));
      expect(readGroup(noteGlyphs(c), c)).toEqual([...NOTE_021]); // 021 照同一个格数读得回来
      expect(stepCount(c, 1)).toBe(c === 9 ? 1 : c + 1);
      expect(stepCount(c, -1)).toBe(c === 1 ? 9 : c - 1);
    }
    for (const bad of [0, -3, 10, 2.5, Number.NaN]) {
      const n = stepCount(bad, 0);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(9);
    }
    // 0 格写不出来：格数是 0 时字和数一样，回声一看就会
    let c = 1;
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) seen.add((c = stepCount(c, i % 3 === 0 ? -1 : 1)));
    expect(seen.has(0)).toBe(false);
  });

  it('终章与纸条的字四套齐全、0 术语、科技馆不串台、英文不漏汉字', () => {
    const keys = TEXT_KEYS.filter((k) => /^n4\.(fin|scene|wall|printer)\./.test(k) || /^hall\.(finale|note021)/.test(k));
    expect(keys.length).toBeGreaterThan(40);
    for (const key of keys) {
      for (const c of CONTEXTS) {
        const text = resolveText(key, c);
        expect(text.length, key).toBeGreaterThan(0);
        if (c.locale === 'en') {
          expect(CJK.test(text), `${c.skin}/${key}: ${text}`).toBe(false);
          expect(text, key).not.toMatch(BANNED_EN);
          if (c.skin === 'museum') expect(text, key).not.toMatch(NIGHT_ONLY_EN);
        } else {
          expect(text, key).not.toMatch(BANNED_ZH);
          if (c.skin === 'museum') expect(text, key).not.toMatch(NIGHT_ONLY_ZH);
        }
      }
    }
    expect(resolveText('n4.fin.seal.six', { locale: 'zh-CN', skin: 'night-shift' })).toContain('「六点整。」');
    expect(resolveText('n4.fin.stairs.pen', { locale: 'zh-CN', skin: 'night-shift' })).toBe(
      '019 把红笔递给你：「下一班是 021。用老办法给接班的人留一张纸条。」',
    );
    expect(resolveText('n4.fin.seal.end', { locale: 'zh-CN', skin: 'museum' })).toBe('地下博物馆从此不用夜里值守啦。');
  });
});

// ─────────────────────────── 复盘档案 #04 ───────────────────────────

describe('WO-25 · 《异常复盘档案 #04》', () => {
  it('键齐全；十节（九节 + 本班归档）照规格 §5 的顺序', () => {
    for (const key of DEBRIEF04_KEYS) expect(TEXT_KEYS, key).toContain(key);
    expect([...DEBRIEF04_SECTIONS]).toEqual(['voice', 'oldway', 'countersign', 'fresh', 'recording', 'mutual', 'paper', 'forged', 'ways']);
  });

  it('100 个种子 × 两种拉法：数据来自本局（格数、五个字、每一问两路、互认、被改的两行、选的拉法）', () => {
    for (const seed of SEEDS.slice(0, 100)) {
      for (const f of ['seal', 'stairs'] as const) {
        const s = clear(seed, f);
        const facts = debrief04Facts(s);
        expect(facts.count).toBe(s.radio.turn);
        expect(facts.glyphs).toEqual(boxGroup(s.radio.turn));
        expect(facts.finale).toBe(f);
        expect(facts.struckRight).toBe(true);
        expect(facts.countersign).toBe(expectedAnswer(s.radio.challenge!, s.radio.turn));
        for (const a of facts.asks) if (a.real !== null) expect(a.real).toBe(expectedAnswer(a.n, s.radio.turn));
        const doc = renderDebrief04(s, { locale: 'zh-CN', skin: 'night-shift', fell: [], collected: [], noteCount: f === 'stairs' ? 4 : null });
        expect(doc.sections.map((x) => x.id)).toEqual([...DEBRIEF04_SECTIONS]);
        const oldway = doc.sections.find((x) => x.id === 'oldway')!;
        expect(oldway.glyphs?.glyphs).toEqual(boxGroup(s.radio.turn));
        expect(oldway.glyphs?.digits).toEqual([0, 1, 9, 2, 0]);
        expect(oldway.scene).toContain(String(s.radio.turn));
        expect(doc.sections.find((x) => x.id === 'countersign')!.lines).toHaveLength(s.radio.rounds.length);
        const forged = doc.sections.find((x) => x.id === 'forged')!.lines!;
        expect(forged).toEqual(forgedLines(s.wrap).map((i) => resolveText(`n4.rule.${s.wrap.lines[i]}` as never, { locale: 'zh-CN', skin: 'night-shift' })));
        expect(doc.next).toBe(f === 'seal' ? '全文完 · 0 号机房封线 · 017、018、019、020 全部签退' : '全文完 · 交给 021 · 待接班');
        expect(doc.stats).toContain(f === 'seal' ? '「封线」' : '「上楼」');
      }
    }
  });

  it('四语境完整渲染：无漏参数、英文无汉字；档案柜在册的结局逐条给教训', () => {
    const s = clear(21, 'stairs');
    for (const c of CONTEXTS) {
      const doc = renderDebrief04(s, { ...c, fell: ['BE-20', 'BE-22', 'BE-20'], collected: ['BE-20', 'BE-22'], noteCount: 6 });
      const all = [
        doc.title,
        doc.sub,
        doc.stats,
        ...doc.sections.flatMap((x) => [x.heading, x.scene, ...x.notes, ...(x.lines ?? []), x.glyphs?.label ?? '']),
        ...doc.lessons.flatMap((l) => [l.title, l.text]),
        doc.lessonsHeading,
        doc.noLessons,
        doc.tailHeading,
        ...doc.tail,
        doc.next,
        doc.close,
      ];
      for (const text of all) {
        expect(text, `${c.locale}/${c.skin}`).not.toMatch(/\{\w+\}/);
        if (c.locale === 'en') expect(CJK.test(text), `${c.skin}: ${text}`).toBe(false);
      }
      expect(doc.lessons.map((l) => l.id)).toEqual(['BE-20', 'BE-22']);
      expect(doc.tail.join(' ')).toContain('6');
      expect(doc.sections.find((x) => x.id === 'fresh')!.scene).not.toBe(
        renderDebrief04(s, { ...c, fell: [], collected: [] }).sections.find((x) => x.id === 'fresh')!.scene,
      );
    }
  });
});

// ─────────────────────────── 存档 epilogue ───────────────────────────

describe('WO-25 · 存档：走过的拉法与给 021 的纸条', () => {
  it('新档为空；只增不减、按封线 → 上楼排；无变化返回原对象', () => {
    const e = emptySave();
    expect(e.epilogue).toEqual({ finales: [], note: null });
    const a = recordFinale(e, 'stairs');
    expect(a.epilogue.finales).toEqual(['stairs']);
    const b = recordFinale(a, 'seal');
    expect(b.epilogue.finales).toEqual(['seal', 'stairs']);
    expect(recordFinale(b, 'seal')).toBe(b);
  });

  it('纸条：格数 1～9、五个字形；坏纸条不收；来回存取', () => {
    const note = { count: 4, glyphs: noteGlyphs(4) };
    const s = recordNote(recordFinale(emptySave(), 'stairs'), note);
    expect(s.epilogue.note).toEqual(note);
    expect(recordNote(s, note)).toBe(s);
    expect(recordNote(s, { count: 0, glyphs: noteGlyphs(0) })).toBe(s);
    expect(recordNote(s, { count: 3, glyphs: [1, 2] })).toBe(s);
    expect(parseSave(serializeSave(s)).epilogue).toEqual(s.epilogue);
  });

  it('老档（没有 epilogue）、坏值：按空读出，不当坏档', () => {
    const old = JSON.parse(serializeSave(emptySave()));
    delete old.epilogue;
    old.muted = true;
    const read = parseSave(JSON.stringify(old));
    expect(read.muted).toBe(true);
    expect(read.epilogue).toEqual({ finales: [], note: null });
    const bad = { ...old, epilogue: { finales: ['seal', 'oops', 'seal', 3], note: { count: 12, glyphs: 'x' } } };
    expect(parseSave(JSON.stringify(bad)).epilogue).toEqual({ finales: ['seal'], note: null });
  });
});

// ─────────────────────────── 源码纪律 ───────────────────────────

describe('WO-25 · 源码纪律', () => {
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('声音推导只读看得见的东西：night4Feedback.ts 的 deriveNight4Cues 不读谁是回声、哪两行被改', () => {
    const code = strip(readFileSync('src/engine/night4Feedback.ts', 'utf8'));
    const body = code.slice(code.indexOf('export function deriveNight4Cues'), code.indexOf('export const HISS_EVERY_MS'));
    for (const banned of ['speaker', '.real', '.turn', 'forgedLines', 'trueLines', 'classifyHandles', '.door', '.layout', 'isCopy', 'echoChannel', 'expectedAnswer']) {
      expect(body.includes(banned), banned).toBe(false);
    }
    const scene = code.slice(code.indexOf('export function endingScene'), code.indexOf('export function night4Wall'));
    for (const banned of ['forgedLines', 'trueLines', 'classifyHandles', '.door', '.layout', '.lines']) {
      expect(scene.includes(banned), banned).toBe(false);
    }
  });

  it('界面只在交班后打开复盘档案；大厅只读存档里的纸条', () => {
    const ui = strip(readFileSync('src/ui/night4.ts', 'utf8'));
    expect(ui).toMatch(/if \(s\.status !== 'cleared' \|\| !debrief\.hidden\) return;\s*sound\('printer'\);\s*const doc = renderDebrief04/);
    const hall = strip(readFileSync('src/ui/hub.ts', 'utf8'));
    expect(hall).toMatch(/save\.epilogue\.note/);
  });
});
