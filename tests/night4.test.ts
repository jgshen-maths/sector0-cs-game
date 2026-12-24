import { describe, expect, it } from 'vitest';
import { NIGHT_ENDINGS } from '../src/engine/hub';
import {
  ASK_LIMIT,
  CHANNELS,
  DIAL_SIZE,
  SIGNATURE,
  askedNumbers,
  boxGroup,
  expectedAnswer,
  readGroup,
  type ChannelId,
} from '../src/engine/radio';
import { ALL_HANDLES, FINALES, HANDLES, ruleLine, type Finale, type Handles } from '../src/engine/wrapUp';
import {
  LINKED_LINES,
  NIGHT4_ENDING_IDS,
  NIGHT4_FAULT_ENDING,
  createNight4,
  isNight4Cleared,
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
  type Night4State,
} from '../src/engine/night4';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);

// ───────── 只凭玩家看得见的东西 ─────────

/** 交接本上的五个方框字 → 转内圈，前三个字对上 0 1 9 时的格数。 */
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

function wrongOne(s: Night4State, turn: number): { channel: ChannelId; round: number } | null {
  for (let i = 0; i < s.radio.rounds.length; i++) {
    const r = s.radio.rounds[i]!;
    for (const ch of CHANNELS) {
      const d = r.answers[ch].digit;
      if (d !== null && d !== expectedAnswer(r.n, turn)) return { channel: ch, round: i };
    }
  }
  return null;
}

/** 对讲机那一半：老办法对格数 → 问 → 拆穿 → 回 019 的数。 */
function link(start: Night4State): Night4State {
  const turn = crackTurn(boxGroup(start.radio.turn)); // 交接本上印着的就是这五个字
  let s = start;
  let guard = 0;
  while (!wrongOne(s, turn)) {
    s = night4Ask(s, fresh(s, guard * 3));
    if (++guard > ASK_LIMIT) throw new Error('问满了还拆不穿');
  }
  const hit = wrongOne(s, turn)!;
  s = night4Accuse(s, hit.channel, hit.round);
  return night4Reply(s, expectedAnswer(s.radio.challenge!, turn));
}

function listenAll(s: Night4State): Night4State {
  let next = s;
  for (let i = 0; i < LINKED_LINES; i++) next = night4Listen(next);
  return next;
}

/** 玩家推演：只看印出来的八行（每一句的意思照守则原文），试 28 种划两行，找出能同时成立的那组与它的拉法。 */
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

function finaleOf(h: Handles): Finale {
  return h.seal ? 'seal' : 'stairs';
}

describe('WO-22 · 整夜结局编号', () => {
  it('NIGHT4_ENDING_IDS 与大厅预留的 night-4 六个逐项相同', () => {
    expect([...NIGHT4_ENDING_IDS]).toEqual([...NIGHT_ENDINGS['night-4']]);
  });

  it('七种故障映射到六个结局，六个都用上', () => {
    expect(NIGHT4_FAULT_ENDING).toEqual({
      answeredEarly: 'BE-19',
      wrongCountersign: 'BE-19',
      askedTwice: 'BE-20',
      falseAccusation: 'BE-21',
      rulesFight: 'BE-22',
      boothShut: 'BE-23',
      ruleMissed: 'BE-24',
    });
    expect(new Set(Object.values(NIGHT4_FAULT_ENDING)).size).toBe(6);
  });
});

describe('WO-22 · 收台面板上电', () => {
  it('开场在对讲机那一步，面板不上电：把手、红笔、执行、听都只给提示', () => {
    const s = createNight4(1);
    expect(night4Phase(s)).toBe('radio');
    expect(isPanelPowered(s)).toBe(false);
    for (const next of [night4Toggle(s, 'booth'), night4Strike(s, 0), night4Execute(s)]) {
      expect(next.notice).toBe('panelOff');
      expect(next.wrap).toBe(s.wrap);
      expect(next.status).toBe('working');
    }
    expect(night4Listen(s).notice).toBe('nothingToHear');
  });

  it('接通之后先听 019 的四句：没听完面板不上电，第五次按「听」只给提示', () => {
    let s = link(createNight4(2));
    expect(s.radio.status).toBe('linked');
    expect(night4Phase(s)).toBe('briefing');
    for (let i = 0; i < LINKED_LINES; i++) {
      expect(isPanelPowered(s)).toBe(false);
      expect(night4Toggle(s, 'booth').notice).toBe('panelOff');
      s = night4Listen(s);
      expect(s.heard).toBe(i + 1);
    }
    expect(isPanelPowered(s)).toBe(true);
    expect(night4Phase(s)).toBe('wrapUp');
    expect(night4Listen(s).notice).toBe('nothingToHear');
    expect(night4Toggle(s, 'booth').wrap.handles.booth).toBe(true);
  });

  it('接通以后再拨对讲机只给提示，不出事', () => {
    const s = listenAll(link(createNight4(3)));
    for (const next of [night4Ask(s, 5), night4Reply(s, 1), night4Accuse(s, 'ch1', 0)]) {
      expect(next.status).toBe('working');
      expect(next.notice).toBe('notListening');
    }
    expect(night4TurnRing(s, 1).radio.ring).toBe((s.radio.ring + 1) % DIAL_SIZE);
  });
});

describe('WO-22 · 整夜通关（只凭看得见的东西）', () => {
  it('500 个种子：老办法接通 → 听完四句 → 推出被改的两行 → 两种拉法都能交班', () => {
    for (const seed of SEEDS) {
      const ready = listenAll(link(createNight4(seed)));
      expect(ready.status, `seed ${seed}`).toBe('working');
      expect(ready.radio.stats.faults).toEqual([]);
      const { strike, ways } = deduce(ready.wrap.lines);
      expect(ways.map(finaleOf).sort()).toEqual(['seal', 'stairs']);
      const struck = night4Strike(night4Strike(ready, strike[0]), strike[1]);
      expect(struck.wrap.struck).toEqual(strike);
      for (const way of ways) {
        const done = night4Execute(pull(struck, way));
        expect(isNight4Cleared(done), `seed ${seed}`).toBe(true);
        expect(night4Phase(done)).toBe('cleared');
        expect(night4Finale(done)).toBe(finaleOf(way));
        expect(night4Ending(done)).toBeNull();
        expect(night4Execute(done).notice).toBe('notWorking');
        expect(night4Ask(done, 0).notice).toBe('notWorking');
        expect(night4Listen(done).notice).toBe('notWorking');
      }
    }
  });

  it('两种拉法就是终章写的封线与上楼', () => {
    const ready = listenAll(link(createNight4(77)));
    expect(night4Finale(night4Execute(pull(ready, FINALES.seal)))).toBe('seal');
    expect(night4Finale(night4Execute(pull(ready, FINALES.stairs)))).toBe('stairs');
  });
});

describe('WO-22 · 六个结局都可达，倒带落点', () => {
  it('对讲机三个结局：盖章、倒带交给对讲机那一半，收台那一半原样', () => {
    // #BE-20：同一个数问两遍
    let s = createNight4(5);
    s = night4Ask(s, 4);
    const twice = night4Ask(s, 4);
    expect(night4Ending(twice)).toBe('BE-20');
    expect(night4Phase(twice)).toBe('radio');
    const back = rewindNight4(twice);
    expect(back.status).toBe('working');
    expect(back.radio.rounds).toEqual([]);
    expect(back.radio.rewinds).toBe(1);
    expect(back.wrap).toBe(twice.wrap);

    // #BE-19：拆穿之前回了回声的数
    const early = night4Reply(night4Ask(createNight4(6), 2), 3);
    expect(night4Ending(early)).toBe('BE-19');

    // #BE-21：指着 019 那一路
    let r = night4Ask(createNight4(8), 2);
    r = night4Ask(r, 7);
    const real = r.radio.real;
    const accused = night4Accuse(r, real, 1);
    expect(night4Ending(accused)).toBe('BE-21');
    expect(rewindNight4(accused).radio.status).toBe('listening');
  });

  it('收台三个结局：盖章、倒带只清故障，把手与红笔原样，对讲机那一半不动', () => {
    const ready = night4Strike(listenAll(link(createNight4(9))), 0);
    const cases: [Handles, string][] = [
      [{ seal: true, booth: false, stairs: false, radio: false }, 'BE-23'],
      [{ seal: true, booth: true, stairs: true, radio: true }, 'BE-22'],
      [{ seal: false, booth: true, stairs: false, radio: false }, 'BE-22'],
      [{ seal: true, booth: true, stairs: false, radio: true }, 'BE-24'],
      [{ seal: false, booth: true, stairs: true, radio: false }, 'BE-24'],
    ];
    for (const [h, want] of cases) {
      const pulled = pull(ready, h);
      const bad = night4Execute(pulled);
      expect(night4Ending(bad)).toBe(want);
      expect(night4Toggle(bad, 'seal').notice).toBe('notWorking');
      const back = rewindNight4(bad);
      expect(back.status).toBe('working');
      expect(back.fault).toBeNull();
      expect(back.wrap.handles).toEqual(h);
      expect(back.wrap.struck).toEqual([0]);
      expect(back.radio).toBe(bad.radio);
      expect(back.heard).toBe(LINKED_LINES);
      expect(isPanelPowered(back)).toBe(true);
    }
  });

  it('出事后、倒带前，任何动作都只给 notWorking；倒带对没出事的现场无效', () => {
    const bad = night4Ask(night4Ask(createNight4(10), 1), 1);
    expect(bad.status).toBe('fault');
    for (const next of [night4Ask(bad, 3), night4Reply(bad, 3), night4Listen(bad), night4Execute(bad), night4TurnRing(bad, 1)]) {
      expect(next.notice).toBe('notWorking');
      expect(next.radio).toBe(bad.radio);
    }
    const ok = createNight4(10);
    expect(rewindNight4(ok)).toBe(ok);
  });

  it('捣乱脚本：对讲机出事三次、收台出事三次，倒带后仍能交班', () => {
    for (const seed of SEEDS.slice(0, 100)) {
      let s = createNight4(seed);
      s = rewindNight4(night4Ask(night4Ask(s, 0), 0));
      s = rewindNight4(night4Reply(night4Ask(s, 1), 0));
      s = night4Ask(s, 3);
      s = rewindNight4(night4Accuse(s, s.radio.real, 0));
      s = listenAll(link(s));
      s = rewindNight4(night4Execute(s));
      s = rewindNight4(night4Execute(pull(s, { seal: true, booth: true, stairs: true, radio: false })));
      s = rewindNight4(night4Execute(pull(s, { seal: true, booth: true, stairs: false, radio: true })));
      expect(s.wrap.stats.faults).toEqual(['boothShut', 'rulesFight', 'ruleMissed']);
      const done = night4Execute(pull(s, FINALES.stairs));
      expect(isNight4Cleared(done), `seed ${seed}`).toBe(true);
      expect(night4Finale(done)).toBe('stairs');
    }
  });
});
