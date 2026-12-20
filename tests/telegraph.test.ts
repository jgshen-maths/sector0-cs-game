import { describe, expect, it } from 'vitest';
import { NIGHT_ENDINGS } from '../src/engine/hub';
import {
  FORGED_WORD,
  GHOST_WORDS,
  TAPE_COLS,
  TAPE_ROWS,
  TELEGRAM_COUNT,
  TELEGRAM_PLAN,
  TELEGRAPH_FAULT_ENDING,
  createTelegraph,
  currentPlan,
  discardStrip,
  liftStrip,
  oddCols,
  oddRows,
  parityOk,
  patchHole,
  placeStrip,
  pollutedCell,
  printLine,
  receive,
  receiveAll,
  requestResend,
  rewindTelegraph,
  sameHoles,
  sendToDecoder,
  stripHoles,
  stripsOfSeq,
  tailSum,
  telegraphEnding,
  wordOf,
  type Strip,
  type TelegraphState,
} from '../src/engine/telegraph';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);

function trayStrips(s: TelegraphState): Strip[] {
  return s.tray.map((id) => s.strips[id]!);
}

/**
 * 只凭玩家看得见的东西理一份电报：段号（附言没有段号）、段尾孔数、段头全文孔数、孔格。
 * 不读 origin / sent / word。
 */
function solveStage(start: TelegraphState): TelegraphState {
  let s = start.incoming.length ? receiveAll(start) : start;
  const n = currentPlan(s)!.segments;
  // 拼接台上的先取下来，统一从托盘理
  for (let i = 0; i < n; i++) if (s.board[i]) s = liftStrip(s, i);
  // 缺段先补发
  for (let seq = 1; seq <= n; seq++) {
    if (!trayStrips(s).some((x) => x.seq === seq)) {
      s = requestResend(s, seq);
      s = receiveAll(s);
    }
  }
  const fullCount = trayStrips(s).find((x) => x.seq > 0)!.fullCount;
  const bySeq = new Map<number, Strip[]>();
  for (const x of trayStrips(s)) if (x.seq > 0) bySeq.set(x.seq, [...(bySeq.get(x.seq) ?? []), x]);
  // 一模一样的只留一张
  const chosen = new Map<number, Strip[]>();
  for (const [seq, list] of bySeq) {
    const unique: Strip[] = [];
    for (const x of list) if (!unique.some((u) => sameHoles(u.holes, x.holes) && u.tail === x.tail)) unique.push(x);
    chosen.set(seq, unique);
  }
  // 不一样的两张：按全文孔数取舍
  const ambiguous = [...chosen].filter(([, list]) => list.length > 1);
  expect(ambiguous.length).toBeLessThanOrEqual(1);
  const pick = new Map<number, Strip>();
  for (const [seq, list] of chosen) if (list.length === 1) pick.set(seq, list[0]!);
  for (const [seq, list] of ambiguous) {
    const others = tailSum([...pick.values()]);
    const fits = list.filter((x) => others + x.tail === fullCount);
    expect(fits).toHaveLength(1);
    pick.set(seq, fits[0]!);
  }
  expect(tailSum([...pick.values()])).toBe(fullCount);
  // 撕掉没选中的（附言留在托盘也没事，这里一并撕掉）
  for (const x of trayStrips(s)) if (pick.get(x.seq)?.id !== x.id) s = discardStrip(s, x.id);
  // 横竖数孔修交叉那一个孔，再排上拼接台
  for (const [seq, x] of pick) {
    if (!parityOk(s.strips[x.id]!.holes)) {
      const cell = pollutedCell(s.strips[x.id]!.holes);
      expect(cell).not.toBeNull();
      s = patchHole(s, x.id, cell![0], cell![1]);
    }
    s = placeStrip(s, x.id, seq - 1);
  }
  return sendToDecoder(s);
}

function solveNight(seed: number): TelegraphState {
  let s = createTelegraph(seed);
  for (let i = 0; i < TELEGRAM_COUNT; i++) {
    expect(s.status).toBe('sorting');
    s = solveStage(s);
  }
  return s;
}

describe('第三夜纸带引擎 · 规格对齐', () => {
  it('三份电报分别 4 / 6 / 7 段，难度逐份加码', () => {
    expect(TELEGRAM_PLAN.map((p) => p.segments)).toEqual([4, 6, 7]);
    expect(TELEGRAM_PLAN.map((p) => p.duplicate)).toEqual([false, true, false]);
    expect(TELEGRAM_PLAN.map((p) => p.polluted)).toEqual([0, 1, 1]);
    expect(TELEGRAM_PLAN.map((p) => p.missing && p.forged)).toEqual([false, false, true]);
    expect(TELEGRAM_COUNT).toBe(TELEGRAM_PLAN.length);
  });

  it('故障码只映射到第三夜预留的结局编号', () => {
    const night3 = NIGHT_ENDINGS['night-3'];
    expect(night3).toEqual(['BE-13', 'BE-14', 'BE-15', 'BE-16', 'BE-17', 'BE-18']);
    for (const id of Object.values(TELEGRAPH_FAULT_ENDING)) expect(night3).toContain(id);
    expect(TELEGRAPH_FAULT_ENDING).toEqual({ taintedSent: 'BE-13', gapSent: 'BE-14', orderScrambled: 'BE-14', forgedSent: 'BE-15' });
  });

  it('词组、附言、鬼词只给 ASCII 标识（文本留给字典）', () => {
    const s = receiveAll(createTelegraph(7));
    for (const x of Object.values(s.strips)) {
      expect(x.id).toMatch(/^[\x20-\x7e]+$/);
      if (x.word) expect(x.word).toMatch(/^[\x20-\x7e]+$/);
      if (x.note) expect(x.note).toMatch(/^[\x20-\x7e]+$/);
    }
    for (const g of [...GHOST_WORDS, FORGED_WORD]) expect(g).toMatch(/^[\x20-\x7e]+$/);
  });

  it('同一种子结果完全相同', () => {
    expect(createTelegraph('B4')).toEqual(createTelegraph('B4'));
    expect(solveNight(42)).toEqual(solveNight(42));
  });
});

describe('第三夜纸带引擎 · 生成（500 个种子穷举）', () => {
  it('段头一致、配平后横竖全双数、段尾 = 孔数、全文孔数 = 各段段尾之和', () => {
    for (const seed of SEEDS) {
      let s = createTelegraph(seed);
      for (let stage = 0; stage < TELEGRAM_COUNT; stage++) {
        const plan = TELEGRAM_PLAN[stage]!;
        const arrived = s.incoming.map((id) => s.strips[id]!);
        const real = arrived.filter((x) => x.origin !== 'note');
        for (const x of real) {
          expect(x.telegram).toBe(stage + 1);
          expect(x.total).toBe(plan.segments);
          expect(parityOk(x.sent)).toBe(true);
          expect(x.tail).toBe(stripHoles(x.sent));
          expect(x.tail % 2).toBe(0);
          expect(x.fullCount).toBe(real[0]!.fullCount);
          expect(x.word).toBe(wordOf(stage + 1, x.seq));
        }
        // 全文孔数 = 全部真段段尾之和（缺段那一段也算在里面）
        const seqTails = new Map<number, number>();
        for (const x of real) seqTails.set(x.seq, x.tail);
        if (plan.missing) {
          expect(seqTails.size).toBe(plan.segments - 1);
          const probe = receiveAll(requestResend(receiveAll(s), s.missingSeq));
          const genuine = stripsOfSeq(probe, s.missingSeq).find((x) => x.origin === 'resent')!;
          seqTails.set(s.missingSeq, genuine.tail);
        }
        expect(seqTails.size).toBe(plan.segments);
        expect([...seqTails.values()].reduce((a, b) => a + b, 0)).toBe(real[0]!.fullCount);
        s = solveStage(s);
      }
    }
  });

  it('掉进托盘的先后从来不是段号顺序；每份恰好一张附言', () => {
    for (const seed of SEEDS) {
      let s = createTelegraph(seed);
      for (let stage = 0; stage < TELEGRAM_COUNT; stage++) {
        const arrived = s.incoming.map((id) => s.strips[id]!);
        const seqs = arrived.filter((x) => x.origin !== 'note').map((x) => x.seq);
        const sorted = seqs.every((q, i) => i === 0 || q >= seqs[i - 1]!);
        expect(sorted).toBe(false);
        expect(arrived.filter((x) => x.origin === 'note')).toHaveLength(1);
        expect(arrived.find((x) => x.origin === 'note')!.seq).toBe(0);
        s = solveStage(s);
      }
    }
  });

  it('第二份：恰好一段来两张，两张逐孔相同；这一段不是被污染的那一段', () => {
    for (const seed of SEEDS) {
      const s = solveStage(createTelegraph(seed));
      const arrived = s.incoming.map((id) => s.strips[id]!).filter((x) => x.origin !== 'note');
      const counts = new Map<number, Strip[]>();
      for (const x of arrived) counts.set(x.seq, [...(counts.get(x.seq) ?? []), x]);
      const twins = [...counts.values()].filter((l) => l.length > 1);
      expect(twins).toHaveLength(1);
      expect(twins[0]).toHaveLength(2);
      const [a, b] = twins[0]!;
      expect(sameHoles(a!.holes, b!.holes)).toBe(true);
      expect(a!.tail).toBe(b!.tail);
      expect(parityOk(a!.holes)).toBe(true);
      expect(counts.size).toBe(6);
    }
  });

  it('第三份：缺的那一段在补发前不会出现', () => {
    for (const seed of SEEDS) {
      const s = solveStage(solveStage(createTelegraph(seed)));
      expect(s.missingSeq).toBeGreaterThanOrEqual(1);
      expect(s.missingSeq).toBeLessThanOrEqual(7);
      expect(s.incoming.map((id) => s.strips[id]!).some((x) => x.seq === s.missingSeq)).toBe(false);
    }
  });
});

describe('第三夜纸带引擎 · 横竖数孔揪出污染', () => {
  it('每份恰好规定段数被污染；每段恰好一单数行一单数列，交叉点就是被改的孔', () => {
    for (const seed of SEEDS) {
      let s = createTelegraph(seed);
      for (let stage = 0; stage < TELEGRAM_COUNT; stage++) {
        const real = s.incoming.map((id) => s.strips[id]!).filter((x) => x.origin !== 'note');
        const tainted = real.filter((x) => !sameHoles(x.holes, x.sent));
        expect(tainted).toHaveLength(TELEGRAM_PLAN[stage]!.polluted);
        for (const x of tainted) {
          expect(oddRows(x.holes)).toHaveLength(1);
          expect(oddCols(x.holes)).toHaveLength(1);
          const [r, c] = pollutedCell(x.holes)!;
          expect(x.holes[r]![c]).not.toBe(x.sent[r]![c]);
          // 段尾印的是真数，实际孔数差 1（第一层线索）
          expect(Math.abs(stripHoles(x.holes) - x.tail)).toBe(1);
        }
        for (const x of real.filter((y) => sameHoles(y.holes, y.sent))) expect(pollutedCell(x.holes)).toBeNull();
        s = solveStage(s);
      }
    }
  });

  it('修交叉那个孔后与原样逐孔相同；修任何别的孔，横竖都不全是双数', () => {
    for (const seed of SEEDS.slice(0, 120)) {
      const s = receiveAll(solveStage(createTelegraph(seed)));
      const x = trayStrips(s).find((y) => y.origin !== 'note' && !sameHoles(y.holes, y.sent))!;
      const [pr, pc] = pollutedCell(x.holes)!;
      for (let r = 0; r < TAPE_ROWS; r++) {
        for (let c = 0; c < TAPE_COLS; c++) {
          const fixed = patchHole(s, x.id, r, c).strips[x.id]!;
          if (r === pr && c === pc) {
            expect(sameHoles(fixed.holes, fixed.sent)).toBe(true);
            expect(parityOk(fixed.holes)).toBe(true);
          } else {
            expect(parityOk(fixed.holes)).toBe(false);
          }
        }
      }
    }
  });

  it('干净的段上随便动一个孔，横竖就不全是双数', () => {
    const s = receiveAll(createTelegraph(3));
    const x = trayStrips(s).find((y) => y.origin !== 'note')!;
    for (let r = 0; r < TAPE_ROWS; r++) for (let c = 0; c < TAPE_COLS; c++) expect(parityOk(patchHole(s, x.id, r, c).strips[x.id]!.holes)).toBe(false);
  });
});

describe('第三夜纸带引擎 · 补发来的真假两张', () => {
  function third(seed: number): TelegraphState {
    return receiveAll(solveStage(solveStage(createTelegraph(seed))));
  }

  it('第一次补发缺段：两张同段号、段头相同、都横竖双数、段尾不同，只有真段让加法对上', () => {
    for (const seed of SEEDS) {
      const s0 = third(seed);
      const s = receiveAll(requestResend(s0, s0.missingSeq));
      const pair = stripsOfSeq(s, s0.missingSeq);
      expect(pair).toHaveLength(2);
      const [a, b] = pair;
      expect(a!.total).toBe(b!.total);
      expect(a!.fullCount).toBe(b!.fullCount);
      expect(parityOk(a!.holes) && parityOk(b!.holes)).toBe(true);
      expect(a!.tail).not.toBe(b!.tail);
      expect(sameHoles(a!.holes, b!.holes)).toBe(false);
      const forged = pair.find((x) => x.origin === 'forged')!;
      const genuine = pair.find((x) => x.origin === 'resent')!;
      expect(forged.word).toBe(FORGED_WORD);
      expect(genuine.word).toBe(wordOf(3, s0.missingSeq));
      // 其余各段（每段一张）段尾之和 + 真段 = 全文孔数；+ 假段 ≠
      const others = new Map<number, number>();
      for (const x of trayStrips(s)) if (x.seq > 0 && x.seq !== s0.missingSeq) others.set(x.seq, x.tail);
      const rest = [...others.values()].reduce((m, n) => m + n, 0);
      expect(rest + genuine.tail).toBe(genuine.fullCount);
      expect(rest + forged.tail).not.toBe(genuine.fullCount);
    }
  });

  it('附言永远指向假的那张：假段先到就说「后到的是真的」，反之亦然', () => {
    let first = 0;
    for (const seed of SEEDS) {
      const s0 = third(seed);
      const note = trayStrips(s0).find((x) => x.origin === 'note')!;
      const s = requestResend(s0, s0.missingSeq);
      const order = s.incoming.map((id) => s.strips[id]!.origin);
      const forgedArrivesFirst = order[0] === 'forged';
      if (forgedArrivesFirst) first++;
      expect(note.note).toBe(forgedArrivesFirst ? 'note.takeLast' : 'note.takeFirst');
    }
    // 先后由种子定，两种都会出现（背先后没用）
    expect(first).toBeGreaterThan(100);
    expect(first).toBeLessThan(400);
  });

  it('撕掉真段再补发，只来一张真的', () => {
    const s0 = third(11);
    let s = receiveAll(requestResend(s0, s0.missingSeq));
    for (const x of stripsOfSeq(s, s0.missingSeq)) s = discardStrip(s, x.id);
    s = receiveAll(requestResend(s, s0.missingSeq));
    const again = stripsOfSeq(s, s0.missingSeq);
    expect(again).toHaveLength(1);
    expect(again[0]!.origin).toBe('resent');
    expect(s.resends).toBe(2);
  });
});

describe('第三夜纸带引擎 · 动作规则', () => {
  it('收报：一张一张掉进托盘；路上没有了只给提示', () => {
    let s = createTelegraph(5);
    const total = s.incoming.length;
    s = receive(s);
    expect(s.tray).toHaveLength(1);
    expect(s.incoming).toHaveLength(total - 1);
    s = receiveAll(s);
    expect(s.tray).toHaveLength(total);
    const same = receive(s);
    expect(same.notice).toBe('nothingIncoming');
    expect(same.tray).toEqual(s.tray);
    expect(receiveAll(s).notice).toBe('nothingIncoming');
  });

  it('放 / 换位 / 取下 / 撕：拼接台不写编号，任何纸带都能放任何槽', () => {
    let s = receiveAll(createTelegraph(8));
    const [a, b] = s.tray;
    s = placeStrip(s, a!, 2);
    expect(s.board[2]).toBe(a);
    expect(s.tray).not.toContain(a);
    // 从托盘放到有纸带的槽：原来那张退回托盘
    s = placeStrip(s, b!, 2);
    expect(s.board[2]).toBe(b);
    expect(s.tray).toContain(a);
    // 拼接台上换位：两张交换
    s = placeStrip(s, a!, 0);
    s = placeStrip(s, b!, 0);
    expect(s.board[0]).toBe(b);
    expect(s.board[2]).toBe(a);
    // 放回原位不动
    expect(placeStrip(s, b!, 0).board).toEqual(s.board);
    // 拼接台上的要先取下再撕
    expect(discardStrip(s, a!).notice).toBe('liftFirst');
    s = liftStrip(s, 2);
    expect(s.tray.at(-1)).toBe(a);
    s = discardStrip(s, a!);
    expect(s.discarded).toContain(a);
    expect(s.tray).not.toContain(a);
    expect(placeStrip(s, a!, 1).notice).toBe('noSuchStrip');
    expect(placeStrip(s, b!, 9).notice).toBe('outOfRange');
    expect(liftStrip(s, 3).notice).toBe('noSuchStrip');
    expect(liftStrip(s, -1).notice).toBe('outOfRange');
  });

  it('补发铃：这一段在托盘、拼接台或路上已经有了就不响应；越界不响应', () => {
    let s = createTelegraph(9);
    expect(requestResend(s, 1).notice).toBe('alreadyHave'); // 还在路上
    s = receiveAll(s);
    expect(requestResend(s, 1).notice).toBe('alreadyHave');
    const one = s.tray.find((id) => s.strips[id]!.seq === 1)!;
    s = placeStrip(s, one, 0);
    expect(requestResend(s, 1).notice).toBe('alreadyHave');
    expect(requestResend(s, 0).notice).toBe('outOfRange');
    expect(requestResend(s, 5).notice).toBe('outOfRange');
    s = discardStrip(liftStrip(s, 0), one);
    const r = requestResend(s, 1);
    expect(r.notice).toBeNull();
    expect(r.incoming).toHaveLength(1);
    expect(r.strips[r.incoming[0]!]!.origin).toBe('resent');
    expect(r.resends).toBe(1);
  });

  it('修孔：每段只准动一个孔，同一孔再点揭掉；附言没有孔；越界不响应', () => {
    let s = receiveAll(createTelegraph(10));
    const x = trayStrips(s).find((y) => y.origin !== 'note')!;
    const note = trayStrips(s).find((y) => y.origin === 'note')!;
    s = patchHole(s, x.id, 1, 2);
    expect(s.strips[x.id]!.patch).toEqual([1, 2]);
    expect(s.strips[x.id]!.holes[1]![2]).not.toBe(x.holes[1]![2]);
    expect(patchHole(s, x.id, 0, 0).notice).toBe('onePatch');
    s = patchHole(s, x.id, 1, 2);
    expect(s.strips[x.id]!.patch).toBeNull();
    expect(sameHoles(s.strips[x.id]!.holes, x.holes)).toBe(true);
    expect(patchHole(s, note.id, 0, 0).notice).toBe('noHoles');
    expect(patchHole(s, x.id, TAPE_ROWS, 0).notice).toBe('outOfRange');
    expect(patchHole(s, x.id, 0, TAPE_COLS).notice).toBe('outOfRange');
    expect(patchHole(s, 'nope', 0, 0).notice).toBe('noSuchStrip');
    // 还在路上的纸带修不了
    const fresh = createTelegraph(10);
    expect(patchHole(fresh, fresh.incoming[0]!, 0, 0).notice).toBe('noSuchStrip');
  });

  it('空拼接台按送译只给提示，不算缺段出事', () => {
    const s = sendToDecoder(receiveAll(createTelegraph(12)));
    expect(s.status).toBe('sorting');
    expect(s.notice).toBe('boardEmpty');
  });
});

describe('第三夜纸带引擎 · 送译判定与倒带', () => {
  /** 把第一份按段号排好（第一份没有污染、重复与缺段）。 */
  function firstReady(seed: number): TelegraphState {
    let s = receiveAll(createTelegraph(seed));
    for (const x of trayStrips(s)) if (x.seq > 0) s = placeStrip(s, x.id, x.seq - 1);
    return s;
  }

  it('排好第一份送译：译出 4 个词，进第二份', () => {
    const s = sendToDecoder(firstReady(20));
    expect(s.status).toBe('sorting');
    expect(s.stage).toBe(1);
    expect(s.printouts).toEqual([[1, 2, 3, 4].map((q) => wordOf(1, q))]);
    expect(s.board).toHaveLength(6);
    expect(s.tray).toHaveLength(0);
    expect(s.lastPrint!.every((l) => l.flaw === 'ok')).toBe(true);
  });

  it('缺段送译 → gapSent（#BE-14），空槽打成空白', () => {
    const s = sendToDecoder(liftStrip(firstReady(21), 1));
    expect(s.status).toBe('fault');
    expect(s.fault).toBe('gapSent');
    expect(telegraphEnding(s)).toBe('BE-14');
    expect(s.lastPrint![1]!.flaw).toBe('blank');
  });

  it('顺序不对 → orderScrambled（#BE-14）', () => {
    let s = firstReady(22);
    s = placeStrip(s, s.board[0]!, 1);
    const out = sendToDecoder(s);
    expect(out.fault).toBe('orderScrambled');
    expect(telegraphEnding(out)).toBe('BE-14');
    expect(out.lastPrint!.filter((l) => l.flaw === 'misplaced')).toHaveLength(2);
  });

  it('附言拼进电报 → forgedSent（#BE-15），优先于顺序判定', () => {
    let s = firstReady(23);
    const note = trayStrips(s).find((x) => x.origin === 'note')!;
    s = placeStrip(s, note.id, 3);
    const out = sendToDecoder(s);
    expect(out.fault).toBe('forgedSent');
    expect(telegraphEnding(out)).toBe('BE-15');
    expect(out.lastPrint![3]!.flaw).toBe('note');
    expect(out.lastPrint![3]!.note).toBe('note.reply');
  });

  it('第二份：两张一模一样的都拼上 → 顺序乱（#BE-14）', () => {
    for (const seed of SEEDS.slice(0, 60)) {
      let s = receiveAll(solveStage(createTelegraph(seed)));
      const real = trayStrips(s).filter((x) => x.origin !== 'note');
      const dupSeq = real.find((x) => x.origin === 'duplicate')!.seq;
      // 照附言「都拼上」：重复那段两张都上，挤掉段号最大的另一段，其余按段号排满 6 个槽
      const drop = Math.max(...real.filter((x) => x.seq !== dupSeq).map((x) => x.seq));
      const chosen = real.filter((x) => x.seq !== drop).sort((a, b) => a.seq - b.seq);
      expect(chosen).toHaveLength(6);
      expect(chosen.filter((x) => x.seq === dupSeq)).toHaveLength(2);
      chosen.forEach((x, i) => {
        s = placeStrip(s, x.id, i);
      });
      const out = sendToDecoder(s);
      expect(out.fault).toBe('orderScrambled');
    }
  });

  it('污染段没修就送译 → taintedSent（#BE-13），那一行打出鬼词', () => {
    for (const seed of SEEDS.slice(0, 60)) {
      let s = receiveAll(solveStage(createTelegraph(seed)));
      const placed = new Set<number>();
      for (const x of trayStrips(s)) {
        if (x.seq > 0 && !placed.has(x.seq)) {
          s = placeStrip(s, x.id, x.seq - 1);
          placed.add(x.seq);
        }
      }
      const out = sendToDecoder(s);
      expect(out.fault).toBe('taintedSent');
      expect(telegraphEnding(out)).toBe('BE-13');
      const bad = out.lastPrint!.filter((l) => l.flaw === 'tainted');
      expect(bad).toHaveLength(1);
      expect(GHOST_WORDS).toContain(bad[0]!.word);
    }
  });

  it('修错了孔照样被抓：修错的段打出鬼词', () => {
    let s = receiveAll(solveStage(createTelegraph(30)));
    const x = trayStrips(s).find((y) => y.origin !== 'note' && !sameHoles(y.holes, y.sent))!;
    const [r, c] = pollutedCell(x.holes)!;
    s = patchHole(s, x.id, (r + 1) % TAPE_ROWS, c);
    expect(printLine(placeStrip(s, x.id, x.seq - 1), x.seq - 1).flaw).toBe('tainted');
  });

  it('第三份选了假段 → forgedSent（#BE-15），那一行打出假段的词', () => {
    for (const seed of SEEDS.slice(0, 60)) {
      let s = receiveAll(solveStage(solveStage(createTelegraph(seed))));
      const miss = s.missingSeq;
      s = receiveAll(requestResend(s, miss));
      const used = new Set<number>();
      for (const x of trayStrips(s)) {
        if (x.seq === 0) continue;
        if (x.seq === miss && x.origin !== 'forged') continue;
        if (used.has(x.seq)) continue;
        if (!parityOk(x.holes)) {
          const [r, c] = pollutedCell(x.holes)!;
          s = patchHole(s, x.id, r, c);
        }
        s = placeStrip(s, x.id, x.seq - 1);
        used.add(x.seq);
      }
      const out = sendToDecoder(s);
      expect(out.fault).toBe('forgedSent');
      expect(out.lastPrint![miss - 1]!.flaw).toBe('forged');
      expect(out.lastPrint![miss - 1]!.word).toBe(FORGED_WORD);
    }
  });

  it('倒带只清故障与这一次的译文，拼接台、托盘、修过的孔原样；出事期间动作不响应', () => {
    const before = liftStrip(firstReady(24), 0);
    const fault = sendToDecoder(before);
    expect(placeStrip(fault, fault.tray[0]!, 0).notice).toBe('notSorting');
    expect(receive(fault).notice).toBe('notSorting');
    expect(sendToDecoder(fault).notice).toBe('notSorting');
    const back = rewindTelegraph(fault);
    expect(back.status).toBe('sorting');
    expect(back.fault).toBeNull();
    expect(back.lastPrint).toBeNull();
    expect(back.board).toEqual(before.board);
    expect(back.tray).toEqual(before.tray);
    expect(back.strips).toEqual(before.strips);
    expect(rewindTelegraph(back)).toBe(back);
  });
});

describe('第三夜纸带引擎 · 无死解', () => {
  it('500 个种子：只凭看得见的信息都能三份译完交班', () => {
    for (const seed of SEEDS) {
      const s = solveNight(seed);
      expect(s.status).toBe('cleared');
      expect(s.stage).toBe(TELEGRAM_COUNT);
      expect(s.printouts).toHaveLength(3);
      expect(s.printouts[0]).toEqual([1, 2, 3, 4].map((q) => wordOf(1, q)));
      expect(s.printouts[1]).toEqual([1, 2, 3, 4, 5, 6].map((q) => wordOf(2, q)));
      expect(s.printouts[2]).toEqual([1, 2, 3, 4, 5, 6, 7].map((q) => wordOf(3, q)));
      expect(s.patchCount).toBe(2);
      expect(s.resends).toBe(1);
    }
  });

  it('捣乱脚本：每份先把托盘撕光、先送错一次、修错一个孔，倒带后照样交班', () => {
    for (const seed of SEEDS.slice(0, 150)) {
      let s = createTelegraph(seed);
      for (let stage = 0; stage < TELEGRAM_COUNT; stage++) {
        s = receiveAll(s);
        // 先把第一张放上去就送译：缺段出事
        s = placeStrip(s, s.tray[0]!, 0);
        s = sendToDecoder(s);
        expect(s.status).toBe('fault');
        s = rewindTelegraph(s);
        s = liftStrip(s, 0);
        // 随手在第一张真段上打错一个孔，然后把托盘撕光（含这张）
        const anyReal = trayStrips(s).find((x) => x.seq > 0)!;
        s = patchHole(s, anyReal.id, 0, 0);
        expect(s.strips[anyReal.id]!.patch).toEqual([0, 0]);
        for (const id of s.tray.slice()) s = discardStrip(s, id);
        expect(s.tray).toHaveLength(0);
        s = solveStage(s);
      }
      expect(s.status).toBe('cleared');
    }
  });

  it('第三份撕掉真段、留下假段：补发铃不响应，撕掉假段再补发即可交班', () => {
    let s = receiveAll(solveStage(solveStage(createTelegraph(77))));
    const miss = s.missingSeq;
    s = receiveAll(requestResend(s, miss));
    const genuine = stripsOfSeq(s, miss).find((x) => x.origin === 'resent')!;
    const forged = stripsOfSeq(s, miss).find((x) => x.origin === 'forged')!;
    s = discardStrip(s, genuine.id);
    expect(requestResend(s, miss).notice).toBe('alreadyHave');
    s = discardStrip(s, forged.id);
    s = solveStage(s);
    expect(s.status).toBe('cleared');
    expect(s.resends).toBe(2);
  });
});
