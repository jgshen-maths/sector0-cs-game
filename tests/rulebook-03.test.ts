/**
 * WO-18 · 第三夜《机房通讯守则 #03》、铅笔对账、交接本与交班后假段现形（纯逻辑部分）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { DICTIONARY, resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';
import {
  MACHINE_NEEDS,
  POWER_CAPACITY,
  createNight3,
  night3Discard,
  night3Patch,
  night3Place,
  night3Send,
  pullLever,
  ringBell,
  tickNight3,
  type MachineId,
  type Night3Notice,
  type Night3State,
} from '../src/engine/night3';
import {
  HOLEGRID_CROSS,
  HOLEGRID_SAMPLE,
  NIGHT3_RULEBOOK,
  createRulebook,
  pageText,
  renderPage,
  rulebookKeys,
  type RenderedBlock,
} from '../src/engine/rulebook';
import { TAPE_COLS, TAPE_ROWS, TELEGRAM_COUNT, forgedReveal, oddCols, oddRows } from '../src/engine/telegraph';
import {
  CODEBOOK_GROUP,
  bellSeqs,
  bookPageNumber,
  faceSig,
  noticeKey,
  noticePage3,
  pencilAfter,
  pencilLine,
  pencilToggle,
  stripFace,
  type StripFace,
} from '../src/ui/night3';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);
const BANNED_ZH = /二进制|逻辑门|真值表|布尔|比特|算法|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|信道|重传|字节/;
const BANNED_EN =
  /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|packet|checksum|parity|sequence number|deadlock|schedul|priority|process|protocol|byte|retransmi/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;

const LOCALES: Locale[] = ['zh-CN', 'en'];
const SKINS: Skin[] = ['night-shift', 'museum'];
const CONTEXTS = LOCALES.flatMap((locale) => SKINS.map((skin) => ({ locale, skin })));
type Live = { received: number; resends: number; cleared: boolean };

const allText = (ctx: { locale: Locale; skin: Skin }, register?: Live) =>
  NIGHT3_RULEBOOK.flatMap((p) => pageText(renderPage(p, { ...ctx, register })));

function registerOf(blocks: readonly RenderedBlock[]) {
  const b = blocks.find((x) => x.kind === 'register');
  if (!b || b.kind !== 'register') throw new Error('登记表不见了');
  return b;
}

// ─────────────────────────── 守则 #03 ───────────────────────────

describe('守则 #03 · 页面与数值', () => {
  it('6 页，顺序照规格：封面 / 总则 / 收报与理纸带 / 验孔 / 通道与总闸 / 收报登记表', () => {
    expect(NIGHT3_RULEBOOK.map((p) => p.id)).toEqual(['cover', 'general', 'sorting', 'holes', 'lanes', 'register']);
    expect(createRulebook(NIGHT3_RULEBOOK.length).total).toBe(6);
  });

  it('十二条一条不少；「三份」与总闸格数和引擎常量一致', () => {
    const zh = allText({ locale: 'zh-CN', skin: 'night-shift' }).join('\n');
    for (const n of ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二']) expect(zh).toContain(`第${n}条：`);
    expect(TELEGRAM_COUNT).toBe(3);
    expect(zh).toContain('一共来三份电报');
    expect(zh).toContain(`总闸只有 ${POWER_CAPACITY} 格电`);
    expect(zh).toContain(`不得超过 ${POWER_CAPACITY} 格`);
    const en = allText({ locale: 'en', skin: 'night-shift' }).join('\n');
    for (let n = 1; n <= 12; n++) expect(en).toContain(`Rule ${n}:`);
    expect(en).toContain('three telegrams will come');
    expect(en).toContain(`only ${POWER_CAPACITY} squares of power`);
    const museum = allText({ locale: 'zh-CN', skin: 'museum' }).join('\n');
    expect(museum).toContain(`电闸只有 ${POWER_CAPACITY} 格电`);
  });

  it('019 的红笔批注、登记表 019 一行的备注与页边都在（深夜值班，逐字照规格 §2）', () => {
    const zh = allText({ locale: 'zh-CN', skin: 'night-shift' }).join('\n');
    for (const line of [
      '019 已签收',
      '这一本我读完了。读完了还是犯了错。你别犯。',
      '它会求你回一个字。一个字也不行。',
      '先看段头，再看孔。顺序错了，字都对也没用。',
      '附言是它写的。它的字比我工整。',
      '同一段来了两张不一样的，加一加就知道哪张是真的。',
      '数横的，数竖的，交叉那个就是它。',
      '孔数对上之前，别送进译码机。它会替你把错字念出来。',
      '我见过两台机器各攥着一半等对方。它们等到天亮也不会松手。',
      '备注：第三份没收完。我回了一个字。',
      '第三份最后那一组，码本里查不到。那是写给你的，不是写给它的。带下去。',
    ])
      expect(zh).toContain(line);
    const museum = allText({ locale: 'zh-CN', skin: 'museum' }).join('\n');
    expect(museum).toContain('019 已领取');
    expect(museum).toContain('它会求你按一下发报按钮。一下也别按。');
    expect(museum).toContain('备注：第三份没收完。我按了发报按钮。');
  });

  it('登记表：017 / 018 / 019 三行照规格；本班一行随现场，交班后签退「已交班」；没给现场时空着', () => {
    const ctx = { locale: 'zh-CN' as Locale, skin: 'night-shift' as Skin };
    const page = NIGHT3_RULEBOOK.find((p) => p.id === 'register')!;
    const empty = registerOf(renderPage(page, ctx).blocks);
    expect(empty.rows.map((r) => [r.id, r.received, r.resends, r.signOut])).toEqual([
      ['017', '3 份', '1', '04:05'],
      ['018', '3 份', '2', '03:38'],
      ['019', '2 份', '1', '——'],
      ['020', '', '', ''],
    ]);
    expect(empty.rows[2]!.torn).toBe(true);
    expect(empty.rows[2]!.remark).toBe('备注：第三份没收完。我回了一个字。');
    expect(empty.rows[3]!.isPlayer).toBe(true);
    const working = registerOf(renderPage(page, { ...ctx, register: { received: 1, resends: 2, cleared: false } }).blocks);
    expect(working.rows[3]).toMatchObject({ received: '1 份', resends: '2', signOut: '' });
    const done = registerOf(renderPage(page, { ...ctx, register: { received: 3, resends: 2, cleared: true } }).blocks);
    expect(done.rows[3]).toMatchObject({ received: '3 份', signOut: '已交班' });
    const en = registerOf(renderPage(page, { locale: 'en', skin: 'night-shift', register: { received: 3, resends: 1, cleared: true } }).blocks);
    expect(en.rows[3]).toMatchObject({ received: '3', resends: '1', signOut: 'Handed over' });
  });

  it('019 手绘的孔格：恰好一横行、一竖列是单数，交叉点就是标红的那个孔', () => {
    expect(HOLEGRID_SAMPLE.length).toBe(TAPE_ROWS);
    for (const row of HOLEGRID_SAMPLE) expect(row.length).toBe(TAPE_COLS);
    expect(oddRows(HOLEGRID_SAMPLE)).toEqual([HOLEGRID_CROSS[0]]);
    expect(oddCols(HOLEGRID_SAMPLE)).toEqual([HOLEGRID_CROSS[1]]);
    const page = NIGHT3_RULEBOOK.find((p) => p.id === 'holes')!;
    const grid = renderPage(page, { locale: 'zh-CN', skin: 'night-shift' }).blocks.find((b) => b.kind === 'holegrid');
    expect(grid).toMatchObject({ kind: 'holegrid', row: HOLEGRID_CROSS[0], col: HOLEGRID_CROSS[1] });
  });
});

describe('守则 #03 · 四套字典', () => {
  it('全部键都在；英文与科技馆覆盖成对；渲染后无占位符残留', () => {
    const keys = rulebookKeys(NIGHT3_RULEBOOK);
    for (const k of keys) expect(DICTIONARY.en['night-shift']![k], `英文缺 ${k}`).toBeTruthy();
    const zhMuseum = DICTIONARY['zh-CN'].museum!;
    const enMuseum = DICTIONARY.en.museum!;
    for (const k of keys) if (zhMuseum[k] !== undefined) expect(enMuseum[k], `英文科技馆缺 ${k}`).toBeTruthy();
    for (const ctx of CONTEXTS) {
      const text = allText(ctx, { received: 2, resends: 1, cleared: true }).join('\n');
      expect(text, `${ctx.locale}/${ctx.skin}`).not.toMatch(/\{\w+\}/);
    }
  });

  it('四套 0 术语；英文无汉字；科技馆不串深夜值班的叫法', () => {
    for (const ctx of CONTEXTS) {
      const text = allText(ctx, { received: 3, resends: 2, cleared: true }).join('\n');
      const tag = `${ctx.locale}/${ctx.skin}`;
      if (ctx.locale === 'en') {
        expect(text.match(CJK)?.[0] ?? null, tag).toBeNull();
        expect(text.match(BANNED_EN)?.[0] ?? null, tag).toBeNull();
        if (ctx.skin === 'museum') expect(text.match(NIGHT_ONLY_EN)?.[0] ?? null, tag).toBeNull();
      } else {
        expect(text.match(BANNED_ZH)?.[0] ?? null, tag).toBeNull();
        if (ctx.skin === 'museum') expect(text.match(NIGHT_ONLY_ZH)?.[0] ?? null, tag).toBeNull();
      }
    }
  });

  it('本单新加的界面键（铅笔、交接本、现形、翻开守则）四套同样干净，占位符中英一致', () => {
    const keys = [
      'n3.notice.book',
      'n3.hand.pencil',
      'n3.pencil.title',
      'n3.pencil.take',
      'n3.pencil.drop',
      'n3.pencil.erase',
      'n3.pencil.empty',
      'n3.pencil.sum',
      'n3.pencil.plate',
      'n3.pencil.note',
      'n3.pencil.tick',
      'n3.log.codebook',
      'n3.reveal',
      'n3.reveal.discarded',
      'n3.reveal.left',
    ] as TextKey[];
    const holes = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of keys) {
      const zh = resolveText(k, { locale: 'zh-CN', skin: 'night-shift' });
      for (const ctx of CONTEXTS) {
        const raw = resolveText(k, ctx);
        expect(holes(raw), `${k} ${ctx.locale}/${ctx.skin}`).toEqual(holes(zh));
        const text = raw.replace(/\{\w+\}/g, '');
        if (ctx.locale === 'en') {
          expect(text.match(CJK)?.[0] ?? null, k).toBeNull();
          expect(text.match(BANNED_EN)?.[0] ?? null, k).toBeNull();
          if (ctx.skin === 'museum') expect(text.match(NIGHT_ONLY_EN)?.[0] ?? null, k).toBeNull();
        } else {
          expect(text.match(BANNED_ZH)?.[0] ?? null, k).toBeNull();
          if (ctx.skin === 'museum') expect(text.match(NIGHT_ONLY_ZH)?.[0] ?? null, k).toBeNull();
        }
      }
    }
  });
});

describe('提示旁的「翻开守则」', () => {
  const NOTICES: Night3Notice[] = [
    'laneTaken',
    'bellOff',
    'patcherOff',
    'decoderOff',
    'notWorking',
    'notSorting',
    'nothingIncoming',
    'noSuchStrip',
    'liftFirst',
    'outOfRange',
    'alreadyHave',
    'onePatch',
    'noHoles',
    'boardEmpty',
  ];
  const CLAUSE: Partial<Record<Night3Notice, string>> = {
    alreadyHave: '第五条',
    onePatch: '第八条',
    noHoles: '第四条',
    laneTaken: '第九条',
    bellOff: '第九条',
    patcherOff: '第九条',
    decoderOff: '第九条',
  };

  it('每种提示都有字；指向的页真实存在，而且那一页写着相关的条款', () => {
    for (const n of NOTICES) {
      expect(resolveText(noticeKey(n), { locale: 'zh-CN', skin: 'night-shift' })).toBeTruthy();
      const page = noticePage3(n);
      if (!CLAUSE[n]) {
        expect(page, n).toBeNull();
        continue;
      }
      expect(page, n).not.toBeNull();
      expect(bookPageNumber(page!), n).toBeGreaterThan(0);
      const rendered = renderPage(NIGHT3_RULEBOOK.find((p) => p.id === page)!, { locale: 'zh-CN', skin: 'night-shift' });
      const text = pageText(rendered).join('\n');
      expect(text, n).toContain(CLAUSE[n]!);
    }
  });

  it('登记表是第 6 页（交接本第三份末组旁的按钮翻到这里）', () => {
    expect(bookPageNumber('register')).toBe(6);
    expect(bookPageNumber('nope')).toBe(0);
  });
});

// ─────────────────────────── 只凭纸带的「面」和铅笔值班的玩家 ───────────────────────────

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

function receiveAll(s: Night3State): Night3State {
  if (s.tape.incoming.length === 0) return s;
  s = pullUp(s, 'receiver');
  for (let i = 0; i < 400 && s.tape.incoming.length > 0; i++) s = tickNight3(s, 400);
  return s;
}

function countOdd(f: StripFace): { rows: number[]; cols: number[] } {
  const rows: number[] = [];
  const cols: number[] = [];
  for (let r = 0; r < TAPE_ROWS; r++) if (f.holes[r]!.filter(Boolean).length % 2) rows.push(r);
  for (let c = 0; c < TAPE_COLS; c++) if (f.holes.filter((row) => row[c]).length % 2) cols.push(c);
  return { rows, cols };
}

/**
 * 理一份。真假两张时用铅笔：先记下没争议的各段，再分别加上两张候选，看哪一行等于段头的全文孔数
 * （`pencilLine` 只把印着的段尾加起来，比对是玩家自己做的）。`keepForged` 时把假段留在托盘里不撕。
 */
function workOne(s: Night3State, keepForged: boolean): { s: Night3State; pencilChecks: number } {
  const telegram = s.tape.stage + 1;
  s = receiveAll(s);
  for (let guard = 0; guard < 6; guard++) {
    const have = new Set(
      s.tape.tray.map((id) => stripFace(s.tape.strips[id]!)).filter((f) => f.kind === 'segment' && f.telegram === telegram).map((f) => f.seq),
    );
    const missing = bellSeqs(s).filter((q) => !have.has(q));
    if (missing.length === 0) break;
    s = pullUp(s, 'bell');
    s = ringBell(s, missing[0]!);
    s = receiveAll(s);
  }
  const mine = s.tape.tray.map((id) => stripFace(s.tape.strips[id]!)).filter((f) => f.kind === 'segment' && f.telegram === telegram);
  const full = mine[0]!.fullCount;
  const bySeq = new Map<number, StripFace[]>();
  for (const f of mine) bySeq.set(f.seq, [...(bySeq.get(f.seq) ?? []), f]);
  const groups = [...bySeq.entries()].map(([seq, fs]) => {
    const distinct: StripFace[] = [];
    for (const f of fs) if (!distinct.some((d) => faceSig(d) === faceSig(f))) distinct.push(f);
    return { seq, all: fs, distinct };
  });
  let pencilChecks = 0;
  const pick = new Map<number, StripFace>();
  const sure = groups.filter((g) => g.distinct.length === 1).map((g) => g.distinct[0]!);
  for (const g of groups) {
    if (g.distinct.length === 1) {
      pick.set(g.seq, g.distinct[0]!);
      continue;
    }
    // 铅笔：记下没争议的各段 + 一张候选
    const real = g.distinct.filter((cand) => {
      let tally: string[] = [];
      for (const f of [...sure, cand]) tally = pencilToggle(tally, s, f.id).tally;
      pencilChecks++;
      return pencilLine(tally, s).sum === full;
    });
    expect(real.length, `第 ${telegram} 份第 ${g.seq} 段：铅笔只认出一张`).toBe(1);
    pick.set(g.seq, real[0]!);
  }
  for (const g of groups) {
    for (const f of g.all) {
      if (f.id === pick.get(g.seq)!.id) continue;
      const isCandidate = g.distinct.length > 1 && g.distinct.some((d) => d.id === f.id);
      if (keepForged && isCandidate) continue;
      s = night3Discard(s, f.id);
    }
  }
  for (const f of pick.values()) {
    const odd = countOdd(f);
    if (odd.rows.length === 0) continue;
    s = pullUp(s, 'patcher');
    s = night3Patch(s, f.id, odd.rows[0]!, odd.cols[0]!);
  }
  s = dropAll(s, 'patcher');
  for (const [seq, f] of pick) s = night3Place(s, f.id, seq - 1);
  s = pullUp(s, 'decoder');
  return { s: night3Send(s), pencilChecks };
}

describe('铅笔对账：只加印着的段尾，不比对、不说对错', () => {
  it('记下、划掉、附言不记、离开台面的纸带自动划掉', () => {
    let s = receiveAll(createNight3('pencil'));
    const segs = s.tape.tray.map((id) => stripFace(s.tape.strips[id]!)).filter((f) => f.kind === 'segment');
    const note = s.tape.tray.map((id) => stripFace(s.tape.strips[id]!)).find((f) => f.kind === 'note')!;
    let tally: string[] = [];
    tally = pencilToggle(tally, s, segs[0]!.id).tally;
    tally = pencilToggle(tally, s, segs[1]!.id).tally;
    expect(pencilLine(tally, s)).toEqual({ terms: [segs[0]!.tail, segs[1]!.tail], sum: segs[0]!.tail + segs[1]!.tail });
    const n = pencilToggle(tally, s, note.id);
    expect(n.refused).toBe('note');
    expect(n.tally).toEqual(tally);
    tally = pencilToggle(tally, s, segs[0]!.id).tally;
    expect(tally).toEqual([segs[1]!.id]);
    expect(pencilToggle(tally, s, 'no-such').tally).toEqual(tally);
    s = night3Discard(s, segs[1]!.id);
    expect(pencilAfter(tally, s)).toEqual([]);
    expect(pencilToggle([], s, segs[1]!.id).tally).toEqual([]); // 撕掉的记不了
  });

  it('500 个种子：铅笔记六张没争议的加一张候选，只有真段那一行等于全文孔数；整夜交班', () => {
    for (const seed of SEEDS) {
      let s = createNight3(seed);
      let checks = 0;
      for (let k = 0; k < TELEGRAM_COUNT; k++) {
        const out = workOne(s, seed % 2 === 0);
        s = out.s;
        checks += out.pencilChecks;
        expect(s.status, `seed ${seed} 第 ${k + 1} 份`).not.toBe('fault');
      }
      expect(s.status, `seed ${seed}`).toBe('cleared');
      expect(checks, `seed ${seed}`).toBe(2); // 只有第三份补发来真假两张
    }
  });
});

describe('交班后假段现形（forgedReveal）', () => {
  it('500 个种子：交班前任何时候都是 null；交班后账对得上、换上假段必然对不上全文孔数', () => {
    for (const seed of SEEDS) {
      let s = createNight3(seed);
      expect(forgedReveal(s.tape)).toBeNull();
      const keep = seed % 2 === 0;
      for (let k = 0; k < TELEGRAM_COUNT; k++) {
        s = receiveAll(s);
        expect(forgedReveal(s.tape), `seed ${seed} 第 ${k + 1} 份`).toBeNull();
        s = workOne(s, keep).s;
      }
      const r = forgedReveal(s.tape);
      expect(r, `seed ${seed}`).not.toBeNull();
      expect(r!.withForged).not.toBe(r!.fullCount);
      expect(r!.fullCount - r!.trueTail + r!.forgedTail).toBe(r!.withForged);
      expect(r!.where).toBe(keep ? 'left' : 'discarded');
      expect(r!.seq).toBeGreaterThanOrEqual(1);
    }
  });

  it('送假段出事（#BE-15）后、倒带前也还是 null', () => {
    let s = createNight3('forged-fault');
    for (let k = 0; k < TELEGRAM_COUNT - 1; k++) s = workOne(s, false).s;
    s = receiveAll(s);
    const plan = s.tape.board.length;
    for (let guard = 0; guard < 6; guard++) {
      const have = new Set(s.tape.tray.map((id) => s.tape.strips[id]!.seq));
      const missing = Array.from({ length: plan }, (_, i) => i + 1).filter((q) => !have.has(q));
      if (missing.length === 0) break;
      s = pullUp(s, 'bell');
      s = ringBell(s, missing[0]!);
      s = receiveAll(s);
    }
    expect(forgedReveal(s.tape)).toBeNull();
  });

  it('第三份最后那一组就是交接本单独起行的那一组', () => {
    expect(CODEBOOK_GROUP).toBe('t3.w7');
    expect(resolveText('n3.word.t3.w7', { locale: 'zh-CN', skin: 'night-shift' })).toContain('□');
  });
});

describe('源码纪律（本单新增部分）', () => {
  it('界面只在交接本里用 forgedReveal，铅笔只读纸带的面', () => {
    const code = readFileSync('src/ui/night3.ts', 'utf8');
    expect(code.match(/forgedReveal\(/g)?.length).toBe(1);
    expect(/tailSum|\.origin\b|\.sent\b/.test(code)).toBe(false);
  });
});
