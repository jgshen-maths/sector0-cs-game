/**
 * WO-16 · 第三夜电报拼接台（`src/ui/night3.ts`）的纯函数与纪律。
 *
 * - 纸带的「面」只有玩家看得见的东西：重复的两张一模一样，真假两张只差段尾；
 * - 只凭这些面（不读来历 / 原孔格 / 原词）加上墙上的拉杆，500 个种子整夜都能交班；
 * - 源码纪律：界面不调用判孔、判真假、判互等的函数，不直接调纸带引擎的动作；
 * - 第三夜字典四套（中英 × 两皮肤）0 术语、科技馆不串台、占位符一致。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKINS, isTextKey, resolveText, type Locale, type Skin, type TextKey, TEXT_KEYS } from '../src/engine/gameState';
import {
  MACHINES,
  MACHINE_NEEDS,
  NIGHT3_ENDING_IDS,
  createNight3,
  isFull,
  night3Discard,
  night3Patch,
  night3Place,
  night3Send,
  pullLever,
  ringBell,
  tickNight3,
  type MachineId,
  type Night3State,
} from '../src/engine/night3';
import { GHOST_WORDS, FORGED_WORD, TAPE_COLS, TAPE_ROWS, TELEGRAM_PLAN, wordOf } from '../src/engine/telegraph';
import {
  bellSeqs,
  endingKeys3,
  faceSig,
  fileNight3Ending,
  hasLiveNight3,
  holeLook,
  holesCode,
  keyCoverStep,
  machineLamp,
  night3Mood,
  noticeKey,
  pickedAfter,
  printKey,
  stripFace,
  type StripFace,
} from '../src/ui/night3';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);
const BANNED_ZH = /二进制|逻辑门|真值表|布尔|比特|算法|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|信道|重传|字节/;
const BANNED_EN =
  /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|packet|checksum|parity|sequence number|deadlock|schedul|priority|process|protocol|byte|retransmi/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/;

const N3_KEYS = TEXT_KEYS.filter((k) => k.startsWith('n3.') || /^ending\.BE-1[3-8]/.test(k));
const say = (key: TextKey, locale: Locale, skin: Skin) => resolveText(key, { locale, skin });
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// ─────────────────────────── 只凭纸带的「面」值班的玩家 ───────────────────────────

/** 数横的、数竖的：返回单数的行、单数的列（玩家自己数，不用引擎的判孔函数）。 */
function countOdd(f: StripFace): { rows: number[]; cols: number[]; total: number } {
  const rows: number[] = [];
  const cols: number[] = [];
  let total = 0;
  for (let r = 0; r < TAPE_ROWS; r++) {
    let n = 0;
    for (let c = 0; c < TAPE_COLS; c++) if (f.holes[r]![c]) n++;
    total += n;
    if (n % 2 === 1) rows.push(r);
  }
  for (let c = 0; c < TAPE_COLS; c++) {
    let n = 0;
    for (let r = 0; r < TAPE_ROWS; r++) if (f.holes[r]![c]) n++;
    if (n % 2 === 1) cols.push(c);
  }
  return { rows, cols, total };
}

function pullUp(s: Night3State, m: MachineId): Night3State {
  MACHINE_NEEDS[m].forEach((_, i) => {
    if (!s.levers[m][i]) s = pullLever(s, m, i);
  });
  return s;
}

function dropAll(s: Night3State, m: MachineId): Night3State {
  MACHINE_NEEDS[m].forEach((_, i) => {
    if (s.levers[m][i]) s = pullLever(s, m, i);
  });
  return s;
}

/** 拉齐收报机，等纸带收完（收报机收完会自己放下）。 */
function receiveAll(s: Night3State): Night3State {
  if (s.tape.incoming.length === 0) return s;
  s = pullUp(s, 'receiver');
  for (let i = 0; i < 400 && s.tape.incoming.length > 0; i++) s = tickNight3(s, 400);
  return s;
}

function faces(s: Night3State, ids: readonly string[]): StripFace[] {
  return ids.map((id) => stripFace(s.tape.strips[id]!));
}

/** 理一份：撕重复、补缺段、认真段、修孔、按段号夹上、送译。只读 stripFace 能看见的东西。 */
function workOneTelegram(s: Night3State): Night3State {
  const telegram = s.tape.stage + 1;
  s = receiveAll(s);
  const n = s.tape.board.length;
  for (let guard = 0; guard < 6; guard++) {
    const mine = faces(s, s.tape.tray).filter((f) => f.kind === 'segment' && f.telegram === telegram);
    const have = new Set(mine.map((f) => f.seq));
    const missing = bellSeqs(s).filter((q) => !have.has(q));
    if (missing.length === 0) break;
    s = pullUp(s, 'bell');
    s = ringBell(s, missing[0]!);
    s = receiveAll(s);
  }
  const mine = faces(s, s.tape.tray).filter((f) => f.kind === 'segment' && f.telegram === telegram);
  const full = mine[0]!.fullCount;
  const bySeq = new Map<number, StripFace[]>();
  for (const f of mine) bySeq.set(f.seq, [...(bySeq.get(f.seq) ?? []), f]);
  // 每段先去掉一模一样的重复
  const groups = [...bySeq.entries()].map(([seq, fs]) => {
    const distinct: StripFace[] = [];
    for (const f of fs) if (!distinct.some((d) => faceSig(d) === faceSig(f))) distinct.push(f);
    return { seq, all: fs, distinct };
  });
  // 段尾相加对全文孔数：真假两张只差段尾
  const fixed = groups.filter((g) => g.distinct.length === 1).reduce((a, g) => a + g.distinct[0]!.tail, 0);
  const pick = new Map<number, StripFace>();
  for (const g of groups) {
    if (g.distinct.length === 1) pick.set(g.seq, g.distinct[0]!);
    else pick.set(g.seq, g.distinct.find((f) => fixed + f.tail === full)!);
  }
  for (const g of groups) for (const f of g.all) if (f.id !== pick.get(g.seq)!.id) s = night3Discard(s, f.id);
  // 横竖数孔，修交叉那一个
  for (const f of pick.values()) {
    const odd = countOdd(f);
    if (odd.rows.length === 0 && odd.cols.length === 0) continue;
    expect(odd.rows.length, `第 ${telegram} 份第 ${f.seq} 段`).toBe(1);
    expect(odd.cols.length).toBe(1);
    expect(Math.abs(odd.total - f.tail)).toBe(1); // 第一层线索：段尾对不上
    s = pullUp(s, 'patcher');
    s = night3Patch(s, f.id, odd.rows[0]!, odd.cols[0]!);
  }
  s = dropAll(s, 'patcher');
  for (const [seq, f] of pick) s = night3Place(s, f.id, seq - 1);
  expect(s.tape.board.filter(Boolean).length).toBe(n);
  s = pullUp(s, 'decoder');
  return night3Send(s);
}

describe('WO-16 · 纸带的「面」只有段头、孔格、段尾与附言字样', () => {
  it('stripFace 不带来历、原孔格、原词', () => {
    const s = receiveAll(createNight3('face'));
    for (const id of s.tape.tray) {
      const f = stripFace(s.tape.strips[id]!);
      expect(Object.keys(f).sort()).toEqual(['fullCount', 'holes', 'id', 'kind', 'note', 'patch', 'seq', 'tail', 'telegram', 'total']);
    }
  });

  it('500 个种子：重复的两张面完全相同；同一段面不同的只有真假两张，且段尾不同', () => {
    for (const seed of SEEDS) {
      let s = createNight3(seed);
      for (let k = 0; k < 3; k++) {
        s = receiveAll(s);
        const tel = s.tape.stage + 1;
        const live = s.tape.tray.map((id) => s.tape.strips[id]!).filter((x) => x.telegram === tel && x.seq > 0);
        for (const a of live) {
          for (const b of live) {
            if (a.id === b.id || a.seq !== b.seq) continue;
            const same = faceSig(stripFace(a)) === faceSig(stripFace(b));
            if (a.origin === 'duplicate' || b.origin === 'duplicate') expect(same, `seed ${seed}`).toBe(true);
            if (a.origin === 'forged' || b.origin === 'forged') {
              expect(same).toBe(false);
              expect(a.tail).not.toBe(b.tail);
            }
          }
        }
        if (k === 2) {
          // 第三份缺段：补发来真假两张
          s = pullUp(s, 'bell');
          s = ringBell(s, s.tape.missingSeq);
          s = receiveAll(s);
          const pair = s.tape.tray.map((id) => s.tape.strips[id]!).filter((x) => x.telegram === 3 && x.seq === s.tape.missingSeq);
          expect(pair.length).toBe(2);
          const [a, b] = pair.map(stripFace) as [StripFace, StripFace];
          expect(a.fullCount).toBe(b.fullCount);
          expect(a.tail).not.toBe(b.tail);
          for (const f of [a, b]) expect(countOdd(f).rows).toEqual([]); // 只靠数孔分不出真假
          break;
        }
        s = workOneTelegram(s);
      }
    }
  });

  it('holeLook 只认孔格与玩家修过的那个孔', () => {
    const holes = [
      [true, false, false, false, false, true],
      [false, false, false, false, false, false],
      [false, false, false, false, false, false],
      [false, false, false, false, false, false],
      [true, false, false, false, false, true],
    ];
    expect(holeLook({ holes, patch: null }, 0, 0)).toBe('hole');
    expect(holeLook({ holes, patch: null }, 1, 1)).toBe('blank');
    expect(holeLook({ holes, patch: [0, 0] }, 0, 0)).toBe('punched');
    expect(holeLook({ holes, patch: [1, 1] }, 1, 1)).toBe('patched');
    expect(holesCode(holes)).toHaveLength(TAPE_ROWS * TAPE_COLS);
    expect(holesCode(holes).slice(0, 6)).toBe('100001');
  });
});

describe('WO-16 · 只凭看得见的东西，整夜可交班', () => {
  it('500 个种子：撕重复、补缺段、认真段、修孔、按段号夹上、送译，三份全部译出', () => {
    for (const seed of SEEDS) {
      let s = createNight3(seed);
      for (let k = 0; k < TELEGRAM_PLAN.length; k++) {
        s = workOneTelegram(s);
        expect(s.status, `seed ${seed} 第 ${k + 1} 份 ${s.fault ?? ''}`).not.toBe('fault');
      }
      expect(s.status, `seed ${seed}`).toBe('cleared');
      expect(s.trips + s.gridlocks).toBe(0);
    }
  });
});

describe('WO-16 · 台面纯函数', () => {
  it('手上那张被撕、被夹走就空手；出事时手上的照拿着', () => {
    let s = receiveAll(createNight3('hand'));
    const id = s.tape.tray[0]!;
    expect(pickedAfter(s, { from: 'tray', id })).toEqual({ from: 'tray', id });
    s = night3Place(s, id, 0);
    expect(pickedAfter(s, { from: 'tray', id })).toBeNull();
    expect(pickedAfter(s, { from: 'board', id })).toEqual({ from: 'board', id });
    expect(pickedAfter(s, null)).toBeNull();
  });

  it('机器指示灯：没通电 / 没拿齐 / 开工；收报机拿齐但电报机不响 = 待命', () => {
    let s = createNight3('lamp');
    expect(machineLamp(s.levers, 'receiver', true)).toBe('off');
    s = pullLever(s, 'decoder', 0);
    expect(machineLamp(s.levers, 'decoder', true)).toBe('partial');
    s = pullUp(s, 'receiver');
    expect(machineLamp(s.levers, 'receiver', true)).toBe('full');
    expect(machineLamp(s.levers, 'receiver', false)).toBe('standby');
    s = pullUp(createNight3('lamp'), 'patcher');
    expect(machineLamp(s.levers, 'patcher', false)).toBe('full');
  });

  it('电键护盖：第一下掀开，第二下才按下；做了别的事护盖合上', () => {
    expect(keyCoverStep(false, 'key')).toEqual({ open: true, pressed: false });
    expect(keyCoverStep(true, 'key')).toEqual({ open: false, pressed: true });
    expect(keyCoverStep(true, 'other')).toEqual({ open: false, pressed: false });
  });

  it('有现场才要按两次离岗；结局入柜按编号顺序、不重复', () => {
    const s0 = createNight3('live');
    expect(hasLiveNight3(s0, 0)).toBe(false);
    expect(hasLiveNight3(s0, 1)).toBe(true);
    expect(hasLiveNight3(pullLever(s0, 'patcher', 0), 0)).toBe(true);
    // WO-20：交过班就没有要丢的现场（出过事也一样），离岗按一次
    expect(hasLiveNight3({ ...s0, status: 'cleared' }, 2)).toBe(false);
    let filed = fileNight3Ending([], 'BE-18');
    expect(filed).toEqual({ collected: ['BE-18'], filing: 'new' });
    filed = fileNight3Ending(filed.collected, 'BE-13');
    expect(filed.collected).toEqual(['BE-13', 'BE-18']);
    expect(fileNight3Ending(filed.collected, 'BE-13').filing).toBe('again');
  });

  it('收音机情绪：盖章静音、交班落下、电报机响时紧一点', () => {
    const s = createNight3('mood');
    expect(night3Mood(s, false, false)).toBe('calm');
    expect(night3Mood(s, true, false)).toBe('tense'); // 开局路上就有纸带
    expect(night3Mood(s, true, true)).toBe('hush');
    expect(night3Mood({ ...s, status: 'cleared' }, true, false)).toBe('cleared');
  });

  it('补发铃键数 = 这一份的段数；提示、结局、打印行、每个词都有字典键', () => {
    const s = createNight3('keys');
    expect(bellSeqs(s)).toEqual([1, 2, 3, 4]);
    const notices = ['laneTaken', 'bellOff', 'patcherOff', 'decoderOff', 'notWorking', 'notSorting', 'nothingIncoming', 'noSuchStrip', 'liftFirst', 'outOfRange', 'alreadyHave', 'onePatch', 'noHoles', 'boardEmpty'] as const;
    for (const n of notices) expect(isTextKey(noticeKey(n)), n).toBe(true);
    for (const id of NIGHT3_ENDING_IDS) {
      const k = endingKeys3(id);
      expect(isTextKey(k.title) && isTextKey(k.caption), id).toBe(true);
    }
    const words = [FORGED_WORD, ...GHOST_WORDS];
    TELEGRAM_PLAN.forEach((p, i) => {
      for (let q = 1; q <= p.segments; q++) words.push(wordOf(i + 1, q));
    });
    for (const w of words) expect(isTextKey(printKey({ word: w, flaw: 'ok' })), w).toBe(true);
    expect(printKey({ word: null, flaw: 'blank' })).toBe('n3.print.blank');
    expect(printKey({ word: null, flaw: 'note' })).toBe('n3.print.note');
    for (const note of ['note.reply', 'note.keepBoth', 'note.takeFirst', 'note.takeLast']) expect(isTextKey(`n3.${note}`), note).toBe(true);
    for (const m of MACHINES) expect(isTextKey(`n3.machine.${m}`)).toBe(true);
    for (const lane of ['power', 'cooling', 'comms']) expect(isTextKey(`n3.lane.${lane}`)).toBe(true);
    for (const lamp of ['off', 'partial', 'full', 'standby']) expect(isTextKey(`n3.lamp.${lamp}`)).toBe(true);
    for (const look of ['hole', 'blank', 'punched', 'patched']) expect(isTextKey(`n3.hole.${look}`)).toBe(true);
  });

  it('isFull 与面板一致（拉杆排只是引擎状态的样子）', () => {
    let s = createNight3('panel');
    s = pullUp(s, 'decoder');
    expect(isFull(s.levers, 'decoder')).toBe(true);
    expect(machineLamp(s.levers, 'decoder', true)).toBe('full');
  });
});

describe('WO-16 · 源码纪律：界面不替玩家判断', () => {
  const src = readFileSync('src/ui/night3.ts', 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('不调用判孔、判真假、判互等的函数', () => {
    for (const name of ['parityOk', 'oddRows', 'oddCols', 'pollutedCell', 'tailSum', 'stripHoles', 'sameHoles', 'waitsOn', 'gridlocked', 'isEcho', 'lacking', 'laneHolder']) {
      expect(new RegExp(`\\b${name}\\b`).test(code), name).toBe(false);
    }
  });

  it('不读纸带的来历、原孔格、原词', () => {
    expect(/\.origin\b/.test(code)).toBe(false);
    expect(/\.sent\b/.test(code)).toBe(false);
    expect(/strip\.word\b|\]\.word\b/.test(code)).toBe(false);
    expect(/missingSeq|forgedFirst|forgerUsed/.test(code)).toBe(false);
  });

  it('不直接调纸带引擎的动作（它们不查通道）', () => {
    for (const name of ['receive', 'receiveAll', 'placeStrip', 'liftStrip', 'discardStrip', 'requestResend', 'patchHole', 'sendToDecoder', 'rewindTelegraph']) {
      expect(new RegExp(`\\b${name}\\(`).test(code), name).toBe(false);
    }
  });
});

describe('WO-16 · 第三夜字典（中英 × 两皮肤）', () => {
  it('键齐全，占位符中英、两皮肤逐键一致', () => {
    expect(N3_KEYS.length).toBeGreaterThan(100);
    for (const key of N3_KEYS) {
      const base = placeholders(say(key, 'zh-CN', 'night-shift'));
      for (const locale of ['zh-CN', 'en'] as const) {
        for (const skin of SKINS) expect(placeholders(say(key, locale, skin)), `${locale}/${skin}/${key}`).toEqual(base);
      }
    }
  });

  it('游玩正文 0 术语', () => {
    for (const key of N3_KEYS) {
      for (const skin of SKINS) {
        expect(say(key, 'zh-CN', skin), key).not.toMatch(BANNED_ZH);
        expect(say(key, 'en', skin), key).not.toMatch(BANNED_EN);
      }
    }
  });

  it('科技馆不串深夜值班的叫法；英文没有汉字', () => {
    for (const key of N3_KEYS) {
      expect(say(key, 'zh-CN', 'museum'), key).not.toMatch(NIGHT_ONLY_ZH);
      expect(say(key, 'en', 'museum'), key).not.toMatch(NIGHT_ONLY_EN);
      for (const skin of SKINS) expect(CJK.test(say(key, 'en', skin)), `${skin}/${key}`).toBe(false);
    }
  });

  it('结局名与规格 §4 一致（深夜值班 / 科技馆中文）', () => {
    expect(say('ending.BE-13' as TextKey, 'zh-CN', 'night-shift')).toBe('#BE-13 错孔照译');
    expect(say('ending.BE-16' as TextKey, 'zh-CN', 'museum')).toBe('#BE-16 机器互相等');
    expect(say('ending.BE-15.caption' as TextKey, 'zh-CN', 'night-shift')).toContain('我已经到你门口了');
    expect(say('n3.word.t3.forged' as TextKey, 'zh-CN', 'night-shift')).toBe('我已经到你门口了');
  });
});
