import { describe, expect, it } from 'vitest';
import { NIGHT_ENDINGS } from '../src/engine/hub';
import {
  ASK_LIMIT,
  BOX_PLAIN,
  CHANNELS,
  DIAL_SIZE,
  GLYPHS,
  RADIO_ENDING_IDS,
  RADIO_FAULT_ENDING,
  RULEBOOK_EXAMPLE,
  SIGNATURE,
  TURN_CHOICES,
  accuse,
  ask,
  askedNumbers,
  asksLeft,
  boxGroup,
  createRadio,
  echoChannel,
  encodeDigit,
  expectedAnswer,
  isCopy,
  isRadioLinked,
  otherChannel,
  radioEnding,
  readGlyph,
  readGroup,
  reply,
  rewindRadio,
  turnRing,
  waveShape,
  type ChannelId,
  type RadioState,
} from '../src/engine/radio';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);
const ASCII = /^[\x20-\x7e]+$/;

// ───────── 只凭玩家看得见的东西：交接本上的五个方框字、守则示意、录音条上的数与波形、019 问你的数 ─────────

/** 玩家转内圈，直到前三个字对上 019 的工号：此时拨的格数就是 019 的格数。 */
function crackTurn(glyphs: readonly number[]): number {
  for (let ring = 0; ring < DIAL_SIZE; ring++) {
    const read = readGroup(glyphs.slice(0, SIGNATURE.length), ring);
    if (read.every((d, i) => d === SIGNATURE[i])) return ring;
  }
  throw new Error('对不上');
}

/** 挑一个今晚没问过的数。 */
function freshNumber(s: RadioState, start = 0): number {
  const asked = new Set(askedNumbers(s));
  for (let i = 0; i < DIAL_SIZE; i++) {
    const n = (start + i) % DIAL_SIZE;
    if (!asked.has(n)) return n;
  }
  throw new Error('没有没问过的数');
}

/** 第 round 问里报错了数的那一路（玩家用自己对出来的格数算）。 */
function wrongOne(s: RadioState, turn: number): { channel: ChannelId; round: number } | null {
  for (let i = 0; i < s.rounds.length; i++) {
    const r = s.rounds[i]!;
    for (const ch of CHANNELS) {
      const d = r.answers[ch].digit;
      if (d !== null && d !== expectedAnswer(r.n, turn)) return { channel: ch, round: i };
    }
  }
  return null;
}

/** 老办法一路：对出格数 → 问 → 拆穿 → 回 019 的数。 */
function solveByTurn(start: RadioState): RadioState {
  const turn = crackTurn(boxGroup(start.turn)); // 交接本上印着的就是这五个字
  let s = start;
  let guard = 0;
  while (!wrongOne(s, turn)) {
    s = ask(s, freshNumber(s, guard * 3));
    expect(s.status).toBe('listening');
    if (++guard > ASK_LIMIT) throw new Error('问满了还拆不穿');
  }
  const hit = wrongOne(s, turn)!;
  s = accuse(s, hit.channel, hit.round);
  expect(s.exposed).toBe(hit.channel);
  expect(s.challenge).not.toBeNull();
  s = reply(s, expectedAnswer(s.challenge!, turn));
  return s;
}

/** 录音条一路：不知道格数，只比对波形，找出和更早一句一模一样的回答。 */
function exposeByWave(start: RadioState): RadioState {
  let s = start;
  for (let i = 0; i < ASK_LIMIT; i++) {
    s = ask(s, freshNumber(s, i * 7));
    for (let r = 0; r < s.rounds.length; r++) {
      for (const ch of CHANNELS) {
        const a = s.rounds[r]!.answers[ch];
        if (a.clip === null) continue;
        const at = s.log.findIndex((u) => u.id === a.utterance);
        if (s.log.slice(0, at).some((u) => u.clip === a.clip)) return accuse(s, ch, r);
      }
    }
  }
  return s;
}

describe('WO-21 · 规格对齐', () => {
  it('三个结局编号都在第四夜预留的 6 个里，且与规格一致', () => {
    expect(RADIO_ENDING_IDS).toEqual(['BE-19', 'BE-20', 'BE-21']);
    for (const id of Object.values(RADIO_FAULT_ENDING)) expect(NIGHT_ENDINGS['night-4']).toContain(id);
    expect(RADIO_FAULT_ENDING).toEqual({
      answeredEarly: 'BE-19',
      wrongCountersign: 'BE-19',
      askedTwice: 'BE-20',
      falseAccusation: 'BE-21',
    });
    expect(NIGHT_ENDINGS['night-4'].slice(0, 3)).toEqual([...RADIO_ENDING_IDS]);
  });

  it('引擎只给 ASCII 标识，不含玩家文本', () => {
    for (const g of GLYPHS) expect(g).toMatch(ASCII);
    const s = solveByTurn(createRadio(7));
    for (const u of s.log) {
      expect(u.id).toMatch(ASCII);
      expect(u.kind).toMatch(ASCII);
      if (u.clip) expect(u.clip).toMatch(ASCII);
    }
    expect(DIAL_SIZE).toBe(10);
    expect(ASK_LIMIT).toBe(5);
  });
});

describe('WO-21 · 老办法', () => {
  it('穷举格数 1–9 × 内圈 0–9：只有拨对格数时前三个字读成 0 1 9，整组读成 0 1 9 2 0', () => {
    for (let turn = 1; turn < DIAL_SIZE; turn++) {
      const glyphs = boxGroup(turn);
      expect(glyphs).toHaveLength(5);
      expect(glyphs[0]).toBe(glyphs[4]); // 第一个和最后一个都是 0
      for (let ring = 0; ring < DIAL_SIZE; ring++) {
        const read = readGroup(glyphs, ring);
        const signs = read.slice(0, 3).every((d, i) => d === SIGNATURE[i]);
        expect(signs).toBe(ring === turn);
        if (ring === turn) expect(read).toEqual([...BOX_PLAIN]);
      }
      for (let d = 0; d < DIAL_SIZE; d++) expect(readGlyph(encodeDigit(d, turn), turn)).toBe(d);
    }
  });

  it('守则第 4 页示意：018 的 3 格读出 0 1 8 1 9', () => {
    expect([...RULEBOOK_EXAMPLE.glyphs]).toEqual(RULEBOOK_EXAMPLE.plain.map((d) => encodeDigit(d, RULEBOOK_EXAMPLE.turn)));
    expect(readGroup(RULEBOOK_EXAMPLE.glyphs, 3)).toEqual([0, 1, 8, 1, 9]);
  });

  it('500 个种子：019 的格数在 1–9、不取 3，每种都出现过；拨号盘只是工具', () => {
    const seen = new Set<number>();
    for (const seed of SEEDS) {
      const s = createRadio(seed);
      expect(TURN_CHOICES).toContain(s.turn);
      expect(s.turn).not.toBe(3);
      expect(s.turn).not.toBe(0);
      seen.add(s.turn);
    }
    expect([...seen].sort()).toEqual([...TURN_CHOICES]);
    const s = createRadio(1);
    expect(turnRing(s, 13).ring).toBe(3);
    expect(turnRing(turnRing(s, -1), 0).ring).toBe(9);
    expect(turnRing(s, 0.5).notice).toBe('outOfRange');
    // 转内圈不改对讲机里的任何东西
    const turned = turnRing(s, s.turn);
    expect(turned.log).toBe(s.log);
    expect(turned.rounds).toBe(s.rounds);
  });
});

describe('WO-21 · 那句话与回声', () => {
  it('500 个种子把 5 个数问完：019 每问都对，回声每问都错，复读上一个数', () => {
    for (const seed of SEEDS) {
      let s = createRadio(seed);
      const echo = echoChannel(s);
      for (let i = 0; i < ASK_LIMIT; i++) {
        s = ask(s, freshNumber(s, seed + i * 3));
        expect(s.status).toBe('listening');
      }
      expect(asksLeft(s)).toBe(0);
      s.rounds.forEach((r, i) => {
        const real = s.rounds[i]!.answers[s.real];
        const fake = r.answers[echo];
        const correct = expectedAnswer(r.n, s.turn);
        if (real.digit !== null) expect(real.digit).toBe(correct);
        const fakeUtt = s.log.find((u) => u.id === fake.utterance)!;
        if (fake.digit !== null) expect(fake.digit).not.toBe(correct);
        // 回声说的数：第一问从 0 / 1 / 9 里挑，之后是 019 上一问回的数（玩家听不清时也照样复读）
        const said = i === 0 ? null : expectedAnswer(s.rounds[i - 1]!.n, s.turn);
        if (fake.digit !== null) {
          if (i === 0) expect(SIGNATURE).toContain(fake.digit);
          else expect(fake.digit).toBe(said);
        }
        expect(fakeUtt.speaker).toBe('echo');
      });
      // 019 的每一句都是新的一口气；回声的每一句数都是录音
      for (const u of s.log) {
        if (u.kind !== 'answer') continue;
        if (u.speaker === 'real') expect(isCopy(s, u.id)).toBe(false);
      }
      const realClips = s.log.filter((u) => u.speaker === 'real' && u.clip).map((u) => u.clip);
      expect(new Set(realClips).size).toBe(realClips.length);
    }
  });

  it('开场两路同一条波形；第一问恰好吃掉一路；第一问后回声催你再问、并先问你一个数', () => {
    for (const seed of SEEDS) {
      let s = createRadio(seed);
      const openings = s.log.filter((u) => u.kind === 'opening');
      expect(openings).toHaveLength(2);
      expect(new Set(openings.map((u) => u.channel)).size).toBe(2);
      expect(openings[0]!.clip).toBe(openings[1]!.clip);
      expect(waveShape(seed, openings[0]!.clip!)).toEqual(waveShape(seed, openings[1]!.clip!));
      s = ask(s, seed % 10);
      const first = s.rounds[0]!;
      const silent = CHANNELS.filter((ch) => first.answers[ch].digit === null);
      expect(silent).toHaveLength(1);
      expect(silent[0]).toBe(s.garbled);
      expect(first.answers[silent[0]!].clip).toBeNull();
      const pleas = s.log.filter((u) => u.round === 0 && (u.kind === 'askAgain' || u.kind === 'answerMe'));
      expect(pleas.map((u) => u.kind)).toEqual(['askAgain', 'answerMe']);
      for (const u of pleas) expect(u.channel).toBe(echoChannel(s));
      expect(s.pending).toBe(pleas[1]!.digit);
      // 之后每一问只换一个新数问你，不再催你再问
      s = ask(s, freshNumber(s));
      expect(s.log.filter((u) => u.kind === 'askAgain')).toHaveLength(1);
      const asks = s.log.filter((u) => u.kind === 'answerMe');
      expect(asks).toHaveLength(2);
      expect(asks[1]!.digit).not.toBe(asks[0]!.digit);
      expect(s.pending).toBe(asks[1]!.digit);
    }
  });

  it('500 个种子：两路分配、静电吃哪一路都随种子；同一种子结果确定', () => {
    const real = new Set<ChannelId>();
    const garbled = new Set<ChannelId>();
    for (const seed of SEEDS) {
      const s = createRadio(seed);
      real.add(s.real);
      garbled.add(s.garbled);
      expect(createRadio(seed)).toEqual(s);
      expect(ask(createRadio(seed), 4)).toEqual(ask(s, 4));
    }
    expect(real.size).toBe(2);
    expect(garbled.size).toBe(2);
  });

  it('波形：同一个 clip 一模一样，不同 clip 不一样', () => {
    expect(waveShape(3, 'v1')).toEqual(waveShape(3, 'v1'));
    expect(waveShape(3, 'v1')).not.toEqual(waveShape(3, 'v2'));
    expect(waveShape(3, 'v1')).toHaveLength(24);
    for (const a of waveShape(3, 'v9')) expect(a).toBeGreaterThan(0);
  });
});

describe('WO-21 · 动作规则', () => {
  it('只给提示、不出事：越界、问满、拆穿后再问、没人问你时回数', () => {
    const s = createRadio(11);
    expect(ask(s, 10).notice).toBe('outOfRange');
    expect(ask(s, -1).notice).toBe('outOfRange');
    expect(ask(s, 2.5).notice).toBe('outOfRange');
    expect(reply(s, 3).notice).toBe('nothingToAnswer');
    expect(reply(s, 3).status).toBe('listening');
    expect(accuse(s, 'ch1', 0).notice).toBe('noSuchRound');
    let full = s;
    for (let i = 0; i < ASK_LIMIT; i++) full = ask(full, i);
    const more = ask(full, 9);
    expect(more.notice).toBe('noAsksLeft');
    expect(more.status).toBe('listening');
    expect(more.rounds).toHaveLength(ASK_LIMIT);
    // 问满了仍然拆得穿：回声的每一句听得清的数都是凭据
    const echo = echoChannel(full);
    const round = full.rounds.findIndex((r) => r.answers[echo].digit !== null);
    const exposed = accuse(full, echo, round);
    expect(exposed.exposed).toBe(echo);
    expect(ask(exposed, 9).notice).toBe('alreadyExposed');
    expect(accuse(exposed, echo, round).notice).toBe('alreadyExposed');
    // 出事之后什么都不响应，直到倒带
    // 问满之后对讲机不再发话，再报问过的数也只给提示
    expect(ask(full, 0).notice).toBe('noAsksLeft');
    const broken = ask(ask(s, 0), 0);
    expect(broken.fault).toBe('askedTwice');
    expect(ask(broken, 9).notice).toBe('notListening');
    expect(reply(broken, 9).notice).toBe('notListening');
    expect(accuse(broken, echo, round).notice).toBe('notListening');
  });

  it('#BE-20：问了今晚问过的数——回声刚催过你再问一遍', () => {
    for (const seed of SEEDS.slice(0, 100)) {
      let s = ask(createRadio(seed), 6);
      expect(s.log.some((u) => u.kind === 'askAgain')).toBe(true);
      s = ask(s, 6);
      expect(s.fault).toBe('askedTwice');
      expect(radioEnding(s)).toBe('BE-20');
    }
  });

  it('#BE-19：拆穿之前，回声问着你数时按了「回」——回什么数都一样', () => {
    for (const seed of SEEDS.slice(0, 100)) {
      const s = ask(createRadio(seed), 2);
      const p = s.pending!;
      for (const d of [p, expectedAnswer(p, s.turn), (p + 5) % 10]) {
        const out = reply(s, d);
        expect(out.fault).toBe('answeredEarly');
        expect(radioEnding(out)).toBe('BE-19');
      }
    }
  });

  it('#BE-21：指着 019 那一路，或指着听不清的那一句', () => {
    for (const seed of SEEDS.slice(0, 200)) {
      let s = createRadio(seed);
      s = ask(s, 1);
      s = ask(s, 8);
      for (let r = 0; r < s.rounds.length; r++) {
        const toReal = accuse(s, s.real, r);
        expect(toReal.fault).toBe('falseAccusation');
        expect(radioEnding(toReal)).toBe('BE-21');
      }
      const garbledRound = s.rounds[0]!.answers[echoChannel(s)].digit === null;
      if (garbledRound) expect(accuse(s, echoChannel(s), 0).fault).toBe('falseAccusation');
    }
  });

  it('拆穿成立：指着回声任一句听得清的数；019 出的数一定是今晚没问过的', () => {
    for (const seed of SEEDS) {
      let s = createRadio(seed);
      for (let i = 0; i < 3; i++) s = ask(s, freshNumber(s, seed + i));
      const echo = echoChannel(s);
      for (let r = 0; r < s.rounds.length; r++) {
        if (s.rounds[r]!.answers[echo].digit === null) continue;
        const out = accuse(s, echo, r);
        expect(out.exposed).toBe(echo);
        expect(out.status).toBe('listening');
        expect(out.stats.exposures).toBe(1);
        expect(askedNumbers(out)).not.toContain(out.challenge);
        expect(out.pending).toBe(out.challenge);
        const last = out.log[out.log.length - 1]!;
        expect(last.kind).toBe('challenge');
        expect(last.channel).toBe(s.real);
        // 019 问你的数，答案不在录音条上 019 回过的数里（抄不来）
        const heard = s.rounds.map((x) => expectedAnswer(x.n, s.turn));
        expect(heard).not.toContain(expectedAnswer(out.challenge!, s.turn));
      }
    }
  });

  it('互认：回对 → 接通；回错 → #BE-19', () => {
    for (const seed of SEEDS.slice(0, 200)) {
      let s = ask(createRadio(seed), 5);
      s = ask(s, freshNumber(s));
      const echo = echoChannel(s);
      const r = s.rounds.findIndex((x) => x.answers[echo].digit !== null);
      s = accuse(s, echo, r);
      const right = expectedAnswer(s.challenge!, s.turn);
      const ok = reply(s, right);
      expect(isRadioLinked(ok)).toBe(true);
      expect(ok.log[ok.log.length - 1]!.kind).toBe('linked');
      expect(ok.pending).toBeNull();
      expect(ask(ok, 0).notice).toBe('notListening');
      const bad = reply(s, (right + 1) % 10);
      expect(bad.fault).toBe('wrongCountersign');
      expect(radioEnding(bad)).toBe('BE-19');
      // 拿 019 问的数原样回去（没往前数）也是错的
      expect(reply(s, s.challenge!).fault).toBe('wrongCountersign');
    }
  });
});

describe('WO-21 · 倒带', () => {
  it('三种故障后这段对话重来：问过的数清空、两路重新分配；格数与拨号盘不变；统计不清', () => {
    const realAfter = new Set<ChannelId>();
    for (const seed of SEEDS.slice(0, 200)) {
      let s = turnRing(createRadio(seed), 4);
      s = ask(s, 3);
      const faults = [ask(s, 3), reply(s, 0), accuse(s, s.real, 0)];
      for (const f of faults) {
        expect(f.status).toBe('fault');
        const back = rewindRadio(f);
        expect(back.status).toBe('listening');
        expect(back.fault).toBeNull();
        expect(back.rounds).toEqual([]);
        expect(askedNumbers(back)).toEqual([]);
        expect(back.exposed).toBeNull();
        expect(back.pending).toBeNull();
        expect(back.turn).toBe(s.turn);
        expect(back.ring).toBe(4);
        expect(back.rewinds).toBe(1);
        expect(back.stats.faults).toEqual(f.stats.faults);
        expect(back.stats.asks).toBe(f.stats.asks);
        expect(back.log.map((u) => u.kind)).toEqual(['opening', 'opening']);
        realAfter.add(back.real);
      }
    }
    expect(realAfter.size).toBe(2);
  });

  it('多次倒带后哪一路是 019 两种都出现：猜一路、出事、倒带换不来答案', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      let s = createRadio(seed);
      const seen = new Set<ChannelId>([s.real]);
      for (let i = 0; i < 12; i++) {
        s = rewindRadio(accuse(ask(s, 0), s.real, 0));
        seen.add(s.real);
      }
      expect(seen.size).toBe(2);
    }
  });

  it('拆穿之后回错 019 的数：拆穿保留，019 换一个没问过的数重新问', () => {
    for (const seed of SEEDS.slice(0, 200)) {
      let s = ask(createRadio(seed), 0);
      s = ask(s, 9);
      const echo = echoChannel(s);
      s = accuse(s, echo, s.rounds.findIndex((x) => x.answers[echo].digit !== null));
      const m = s.challenge!;
      const back = rewindRadio(reply(s, (expectedAnswer(m, s.turn) + 3) % 10));
      expect(back.status).toBe('listening');
      expect(back.exposed).toBe(echo);
      expect(back.real).toBe(s.real);
      expect(back.rounds).toEqual(s.rounds);
      expect(back.challenge).not.toBe(m);
      expect(askedNumbers(back)).not.toContain(back.challenge);
      expect(back.pending).toBe(back.challenge);
      expect(isRadioLinked(reply(back, expectedAnswer(back.challenge!, back.turn)))).toBe(true);
    }
  });

  it('没出事时倒带不动', () => {
    const s = ask(createRadio(5), 2);
    expect(rewindRadio(s)).toBe(s);
  });
});

describe('WO-21 · 无死解', () => {
  it('500 个种子：只凭交接本、守则示意与录音条上的数，老办法一路都能接通', () => {
    for (const seed of SEEDS) {
      const s = solveByTurn(createRadio(seed));
      expect(isRadioLinked(s)).toBe(true);
      expect(s.stats.faults).toEqual([]);
      expect(s.rounds.length).toBeLessThanOrEqual(2);
    }
  });

  it('500 个种子：不知道格数、只比对录音条上的波形，两问之内就能拆穿回声', () => {
    for (const seed of SEEDS) {
      const s = exposeByWave(createRadio(seed));
      expect(s.exposed).toBe(echoChannel(s));
      expect(s.status).toBe('listening');
      expect(s.rounds.length).toBeLessThanOrEqual(2);
      // 但接通还得靠格数
      expect(isRadioLinked(reply(s, expectedAnswer(s.challenge!, s.turn)))).toBe(true);
    }
  });

  it('捣乱脚本（先重问、先抢答、先指错、先回错）倒带后，老办法一路仍能接通', () => {
    for (const seed of SEEDS.slice(0, 200)) {
      let s = createRadio(seed);
      s = rewindRadio(ask(ask(s, 1), 1));
      s = rewindRadio(reply(ask(s, 2), 2));
      s = rewindRadio(accuse(ask(s, 3), s.real, 0));
      s = ask(s, 4);
      s = ask(s, 7);
      const echo = echoChannel(s);
      s = accuse(s, echo, s.rounds.findIndex((x) => x.answers[echo].digit !== null));
      s = rewindRadio(reply(s, s.challenge!)); // 没往前数
      expect(s.status).toBe('listening');
      const turn = crackTurn(boxGroup(s.turn));
      const done = reply(s, expectedAnswer(s.challenge!, turn));
      expect(isRadioLinked(done)).toBe(true);
      expect(done.stats.faults).toEqual(['askedTwice', 'answeredEarly', 'falseAccusation', 'wrongCountersign']);
      expect(done.rewinds).toBe(4);
    }
  });

  it('回声那一路与 019 那一路永远不同、互为另一路', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const s = createRadio(seed);
      expect(otherChannel(echoChannel(s))).toBe(s.real);
    }
  });
});
