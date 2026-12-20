import { describe, expect, it } from 'vitest';
import { NIGHT_ENDINGS } from '../src/engine/hub';
import {
  EXCLUSIVE_CHANNELS,
  GRIDLOCK_MS,
  MACHINES,
  MACHINE_NEEDS,
  NIGHT3_ENDING_IDS,
  NIGHT3_FAULT_ENDING,
  POWER_CAPACITY,
  RECEIVE_MS,
  breakerFull,
  createNight3,
  gridlocked,
  isFull,
  isNight3Cleared,
  isPartial,
  night3Discard,
  night3Ending,
  night3Lift,
  night3Patch,
  night3Place,
  night3Send,
  powerHeld,
  pressKey,
  pullLever,
  rewindNight3,
  ringBell,
  ringing,
  tickNight3,
  waitsOn,
  type Levers,
  type MachineId,
  type Night3State,
} from '../src/engine/night3';
import { createRng } from '../src/engine/gameState';
import { TELEGRAM_COUNT, currentPlan, parityOk, pollutedCell, sameHoles, tailSum, wordOf, type Strip } from '../src/engine/telegraph';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);

// ─────────────────────────── 助手：只凭玩家看得见的东西操作 ───────────────────────────

/** 把某台机器那一排杆子从上到下拉齐（只拉还没拉上的）。 */
function grant(s: Night3State, m: MachineId): Night3State {
  for (let i = 0; i < MACHINE_NEEDS[m].length; i++) if (!s.levers[m][i]) s = pullLever(s, m, i);
  return s;
}

function release(s: Night3State, m: MachineId): Night3State {
  for (let i = 0; i < MACHINE_NEEDS[m].length; i++) if (s.levers[m][i]) s = pullLever(s, m, i);
  return s;
}

/** 给收报机通道，等它把路上的纸带全收进托盘（收完它自己放下）。 */
function receiveAllByMachine(s: Night3State): Night3State {
  if (s.tape.incoming.length === 0) return s;
  s = grant(s, 'receiver');
  expect(isFull(s.levers, 'receiver')).toBe(true);
  let guard = 0;
  while (s.tape.incoming.length > 0) {
    s = tickNight3(s, 250);
    expect(gridlocked(s.levers)).toBe(false);
    if (++guard > 400) throw new Error('收报机没收完');
  }
  expect(s.levers.receiver.some(Boolean)).toBe(false);
  return s;
}

function trayStrips(s: Night3State): Strip[] {
  return s.tape.tray.map((id) => s.tape.strips[id]!);
}

/** 整份电报：只读段号、段尾孔数、全文孔数、孔格；守第九、十条（一台一台给齐，用完放下）。 */
function solveStage(start: Night3State): Night3State {
  let s = receiveAllByMachine(start);
  const n = currentPlan(s.tape)!.segments;
  for (let i = 0; i < n; i++) if (s.tape.board[i]) s = night3Lift(s, i);
  for (let seq = 1; seq <= n; seq++) {
    if (!trayStrips(s).some((x) => x.seq === seq)) {
      s = grant(s, 'bell');
      const before = s.tape.resends;
      s = ringBell(s, seq);
      expect(s.tape.resends).toBe(before + 1);
      expect(s.levers.bell.some(Boolean)).toBe(false);
      expect(ringing(s)).toBe(true);
      s = receiveAllByMachine(s);
    }
  }
  const fullCount = trayStrips(s).find((x) => x.seq > 0)!.fullCount;
  const bySeq = new Map<number, Strip[]>();
  for (const x of trayStrips(s)) if (x.seq > 0) bySeq.set(x.seq, [...(bySeq.get(x.seq) ?? []), x]);
  const pick = new Map<number, Strip>();
  const ambiguous: [number, Strip[]][] = [];
  for (const [seq, list] of bySeq) {
    const unique: Strip[] = [];
    for (const x of list) if (!unique.some((u) => sameHoles(u.holes, x.holes) && u.tail === x.tail)) unique.push(x);
    if (unique.length === 1) pick.set(seq, unique[0]!);
    else ambiguous.push([seq, unique]);
  }
  for (const [seq, list] of ambiguous) {
    const others = tailSum([...pick.values()]);
    const fits = list.filter((x) => others + x.tail === fullCount);
    expect(fits).toHaveLength(1);
    pick.set(seq, fits[0]!);
  }
  for (const x of trayStrips(s)) if (pick.get(x.seq)?.id !== x.id) s = night3Discard(s, x.id);
  const dirty = [...pick.values()].filter((x) => !parityOk(s.tape.strips[x.id]!.holes));
  if (dirty.length) {
    s = grant(s, 'patcher');
    for (const x of dirty) {
      const cell = pollutedCell(s.tape.strips[x.id]!.holes)!;
      s = night3Patch(s, x.id, cell[0], cell[1]);
    }
    s = release(s, 'patcher');
  }
  for (const [seq, x] of pick) s = night3Place(s, x.id, seq - 1);
  s = grant(s, 'decoder');
  expect(powerHeld(s.levers)).toBeLessThanOrEqual(POWER_CAPACITY);
  s = night3Send(s);
  expect(s.levers.decoder.some(Boolean)).toBe(false);
  return s;
}

function solveNight(seed: number): Night3State {
  let s = createNight3(seed);
  for (let i = 0; i < TELEGRAM_COUNT; i++) {
    expect(s.status).toBe('working');
    s = solveStage(s);
  }
  return s;
}

/** 所有合法的拉杆组合：独占线一路一台、电力格不超总闸。 */
function allLeverStates(): Levers[] {
  const slots = MACHINES.flatMap((m) => MACHINE_NEEDS[m].map((_, i) => [m, i] as const));
  const out: Levers[] = [];
  for (let mask = 0; mask < 1 << slots.length; mask++) {
    const levers = Object.fromEntries(MACHINES.map((m) => [m, MACHINE_NEEDS[m].map(() => false)])) as Record<
      MachineId,
      boolean[]
    >;
    slots.forEach(([m, i], k) => {
      if (mask & (1 << k)) levers[m][i] = true;
    });
    const lanesOk = EXCLUSIVE_CHANNELS.every(
      (ch) => MACHINES.filter((m) => MACHINE_NEEDS[m].some((c, i) => c === ch && levers[m][i])).length <= 1,
    );
    if (lanesOk && powerHeld(levers) <= POWER_CAPACITY) out.push(levers);
  }
  return out;
}

// ─────────────────────────── 规格对齐 ───────────────────────────

describe('第三夜通道引擎 · 规格对齐', () => {
  it('6 个结局与大厅预留的第三夜编号逐项相同；故障码只映射到这 6 个', () => {
    expect([...NIGHT3_ENDING_IDS]).toEqual([...NIGHT_ENDINGS['night-3']]);
    expect([...new Set(Object.values(NIGHT3_FAULT_ENDING))].sort()).toEqual([...NIGHT3_ENDING_IDS]);
    expect(NIGHT3_FAULT_ENDING.gridlock).toBe('BE-16');
    expect(NIGHT3_FAULT_ENDING.breakerTrip).toBe('BE-17');
    expect(NIGHT3_FAULT_ENDING.keyPressed).toBe('BE-18');
    expect(NIGHT3_FAULT_ENDING.taintedSent).toBe('BE-13');
    expect(NIGHT3_FAULT_ENDING.gapSent).toBe('BE-14');
    expect(NIGHT3_FAULT_ENDING.forgedSent).toBe('BE-15');
  });

  it('四台机器要的通道与规格一致，合计 5 格电 > 总闸 3 格；冷却只有译码机要', () => {
    expect(POWER_CAPACITY).toBe(3);
    expect(GRIDLOCK_MS).toBe(8000);
    expect(MACHINE_NEEDS).toEqual({
      receiver: ['comms', 'power'],
      bell: ['comms', 'power'],
      patcher: ['power'],
      decoder: ['power', 'power', 'cooling'],
    });
    const power = MACHINES.reduce((n, m) => n + MACHINE_NEEDS[m].filter((c) => c === 'power').length, 0);
    expect(power).toBe(5);
    expect(power).toBeGreaterThan(POWER_CAPACITY);
    expect(MACHINES.filter((m) => MACHINE_NEEDS[m].includes('cooling'))).toEqual(['decoder']);
  });

  it('同一种子结果完全相同；开局所有杆子放下、电报机在响', () => {
    const a = createNight3(42);
    expect(createNight3(42)).toEqual(a);
    expect(MACHINES.every((m) => a.levers[m].every((x) => !x))).toBe(true);
    expect(ringing(a)).toBe(true);
    expect(a.status).toBe('working');
  });
});

// ─────────────────────────── 拉杆与总闸 ───────────────────────────

describe('第三夜通道引擎 · 拉杆与总闸', () => {
  it('通讯线接在收报机上时，补发铃的通讯杆拉不上，只给提示', () => {
    let s = pullLever(createNight3(1), 'receiver', 0);
    const out = pullLever(s, 'bell', 0);
    expect(out.notice).toBe('laneTaken');
    expect(out.levers).toEqual(s.levers);
    expect(out.status).toBe('working');
    s = pullLever(s, 'receiver', 0); // 放下
    expect(pullLever(s, 'bell', 0).levers.bell[0]).toBe(true);
  });

  it('电力格拉满 3 格时总闸满格预警、不出事；第 4 格拉上即跳闸（#BE-17）', () => {
    let s = createNight3(2);
    s = pullLever(s, 'decoder', 0);
    s = pullLever(s, 'decoder', 1);
    expect(breakerFull(s.levers)).toBe(false);
    s = pullLever(s, 'receiver', 1);
    expect(breakerFull(s.levers)).toBe(true);
    expect(s.status).toBe('working');
    s = pullLever(s, 'patcher', 0);
    expect(s.status).toBe('fault');
    expect(night3Ending(s)).toBe('BE-17');
    expect(s.trips).toBe(1);
  });

  it('跳闸倒带：总闸复位、电力杆全部放下，通讯 / 冷却杆原样，倒带后不会处在互等里', () => {
    let s = createNight3(3);
    s = grant(s, 'decoder');
    s = grant(s, 'receiver');
    expect(s.status).toBe('working');
    s = grant(s, 'patcher');
    expect(s.status).toBe('fault');
    s = rewindNight3(s);
    expect(s.status).toBe('working');
    expect(powerHeld(s.levers)).toBe(0);
    expect(s.levers.decoder).toEqual([false, false, true]);
    expect(s.levers.receiver).toEqual([true, false]);
    expect(s.levers.patcher).toEqual([false]);
    expect(gridlocked(s.levers)).toBe(false);
  });

  it('穷举所有合法拉杆组合：把电力杆全放下后永远不是互等', () => {
    for (const levers of allLeverStates()) {
      const noPower = Object.fromEntries(
        MACHINES.map((m) => [m, levers[m].map((x, i) => (MACHINE_NEEDS[m][i] === 'power' ? false : x))]),
      ) as unknown as Levers;
      expect(gridlocked(noPower)).toBe(false);
    }
  });

  it('越界的杆子只给提示', () => {
    const s = createNight3(4);
    expect(pullLever(s, 'patcher', 1).notice).toBe('outOfRange');
    expect(pullLever(s, 'decoder', -1).notice).toBe('outOfRange');
  });
});

// ─────────────────────────── 四台机器 ───────────────────────────

describe('第三夜通道引擎 · 四台机器', () => {
  it('收报机：拿齐才收，每 1.2 秒一张；只拿一半不收；收完最后一张自己放下', () => {
    let s = createNight3(5);
    const total = s.tape.incoming.length;
    s = pullLever(s, 'receiver', 1); // 只给电
    s = tickNight3(s, 5000);
    expect(s.tape.tray).toHaveLength(0);
    s = pullLever(s, 'receiver', 0);
    s = tickNight3(s, RECEIVE_MS - 1);
    expect(s.tape.tray).toHaveLength(0);
    s = tickNight3(s, 1);
    expect(s.tape.tray).toHaveLength(1);
    s = tickNight3(s, RECEIVE_MS * (total + 3));
    expect(s.tape.tray).toHaveLength(total);
    expect(s.tape.incoming).toHaveLength(0);
    expect(s.levers.receiver).toEqual([false, false]);
    expect(ringing(s)).toBe(false);
  });

  it('收报机中途放下一根杆子：这一张的进度作废，重拿齐后从头计时', () => {
    let s = grant(createNight3(6), 'receiver');
    s = tickNight3(s, 1000);
    s = pullLever(s, 'receiver', 0);
    s = pullLever(s, 'receiver', 0);
    s = tickNight3(s, 300);
    expect(s.tape.tray).toHaveLength(0);
  });

  it('补发铃：没拿齐按不响；这一段已经有了不响应且不放下；补发成功响一次就放下，补来的要靠收报机收', () => {
    let s = createNight3(7);
    const seq = s.tape.strips[s.tape.incoming[0]!]!.seq || s.tape.strips[s.tape.incoming[1]!]!.seq;
    expect(ringBell(s, seq).notice).toBe('bellOff');
    s = grant(s, 'bell');
    const refused = ringBell(s, seq);
    expect(refused.notice).toBe('alreadyHave');
    expect(isFull(refused.levers, 'bell')).toBe(true);
    s = release(s, 'bell');
    s = receiveAllByMachine(s);
    const victim = trayStrips(s).find((x) => x.seq > 0)!;
    s = night3Discard(s, victim.id);
    s = grant(s, 'bell');
    s = ringBell(s, victim.seq);
    expect(s.tape.resends).toBe(1);
    expect(s.levers.bell).toEqual([false, false]);
    expect(s.tape.incoming).toHaveLength(1);
    expect(ringing(s)).toBe(true);
    s = receiveAllByMachine(s);
    expect(trayStrips(s).some((x) => x.seq === victim.seq)).toBe(true);
  });

  it('修孔台：没拿齐修不了；拿齐后可连修，不自己放下', () => {
    let s = receiveAllByMachine(createNight3(8));
    const x = trayStrips(s).find((y) => y.seq > 0)!;
    expect(night3Patch(s, x.id, 0, 0).notice).toBe('patcherOff');
    s = grant(s, 'patcher');
    s = night3Patch(s, x.id, 0, 0);
    expect(s.tape.strips[x.id]!.patch).toEqual([0, 0]);
    s = night3Patch(s, x.id, 0, 0);
    expect(s.tape.strips[x.id]!.patch).toBeNull();
    expect(isFull(s.levers, 'patcher')).toBe(true);
  });

  it('译码机：没拿齐送不了；拼接台空着被拒不放下；送译出事也算干过，自己放下', () => {
    let s = receiveAllByMachine(createNight3(9));
    expect(night3Send(s).notice).toBe('decoderOff');
    s = grant(s, 'decoder');
    const empty = night3Send(s);
    expect(empty.notice).toBe('boardEmpty');
    expect(isFull(empty.levers, 'decoder')).toBe(true);
    s = night3Place(s, s.tape.tray[0]!, 0);
    s = night3Send(s);
    expect(s.status).toBe('fault');
    expect(night3Ending(s)).toBe('BE-14');
    expect(s.levers.decoder).toEqual([false, false, false]);
    const back = rewindNight3(s);
    expect(back.status).toBe('working');
    expect(back.tape.board).toEqual(s.tape.board);
    expect(back.tape.tray).toEqual(s.tape.tray);
  });

  it('电键：任何时候按下都是 #BE-18；倒带只清故障，拉杆与纸带原样', () => {
    let s = grant(createNight3(10), 'patcher');
    s = pressKey(s);
    expect(night3Ending(s)).toBe('BE-18');
    expect(pullLever(s, 'bell', 0).notice).toBe('notWorking');
    expect(tickNight3(s, 5000)).toBe(s);
    const back = rewindNight3(s);
    expect(back.status).toBe('working');
    expect(back.levers).toEqual(s.levers);
    expect(back.tape).toEqual(s.tape);
  });
});

// ─────────────────────────── 互等 ───────────────────────────

/** 规格里最常见的一种：译码机先吃 2 格电，收报机拿了电还没拿通讯，补发铃抢先拿了通讯。 */
function classicGridlock(seed = 11): Night3State {
  let s = createNight3(seed);
  s = pullLever(s, 'decoder', 0);
  s = pullLever(s, 'decoder', 1);
  s = pullLever(s, 'receiver', 1);
  s = pullLever(s, 'bell', 0);
  return s;
}

describe('第三夜通道引擎 · 互等', () => {
  it('两台机器各攥着对方要的一半：收报机等通讯（补发铃攥着），补发铃等电（总闸满、收报机攥着电）', () => {
    const s = classicGridlock();
    expect(s.status).toBe('working');
    expect(waitsOn(s.levers, 'receiver', 'bell')).toBe(true);
    expect(waitsOn(s.levers, 'bell', 'receiver')).toBe(true);
    expect(gridlocked(s.levers)).toBe(true);
  });

  it('预警条走满 8 秒才出事（#BE-16）；圈里一台放下杆子，预警条立刻归零', () => {
    let s = classicGridlock();
    s = tickNight3(s, 1000);
    s = tickNight3(s, GRIDLOCK_MS - 1001);
    expect(s.status).toBe('working');
    expect(s.gridlockMs).toBe(GRIDLOCK_MS - 1);
    const saved = pullLever(s, 'bell', 0);
    expect(saved.gridlockMs).toBe(0);
    expect(gridlocked(saved.levers)).toBe(false);
    s = tickNight3(s, 1);
    expect(s.status).toBe('fault');
    expect(night3Ending(s)).toBe('BE-16');
    expect(s.gridlocks).toBe(1);
  });

  it('互等倒带：所有机器放下通道、预警条归零；纸带现场原样', () => {
    let s = classicGridlock();
    s = tickNight3(s, GRIDLOCK_MS);
    const back = rewindNight3(s);
    expect(back.status).toBe('working');
    expect(MACHINES.every((m) => back.levers[m].every((x) => !x))).toBe(true);
    expect(back.gridlockMs).toBe(0);
    expect(back.tape).toEqual(s.tape);
  });

  it('放下圈外那台机器的杆子（让出一格电）也能解开', () => {
    let s = createNight3(12);
    s = grant(s, 'decoder'); // 拿齐，待命
    s = pullLever(s, 'receiver', 1);
    s = pullLever(s, 'bell', 0);
    expect(gridlocked(s.levers)).toBe(true);
    s = pullLever(s, 'decoder', 1);
    expect(gridlocked(s.levers)).toBe(false);
  });

  it('只被已拿齐的机器挡住不算互等（它们在干活或待命，会被玩家放下）', () => {
    let s = createNight3(13);
    s = grant(s, 'patcher');
    s = grant(s, 'decoder');
    s = pullLever(s, 'bell', 0);
    expect(isPartial(s.levers, 'bell')).toBe(true);
    expect(gridlocked(s.levers)).toBe(false);
    s = tickNight3(s, GRIDLOCK_MS * 2);
    expect(s.status).toBe('working');
  });

  it('穷举所有合法拉杆组合：互等至少要两台没拿齐的机器；圈里每台都真的缺东西', () => {
    let seen = 0;
    for (const levers of allLeverStates()) {
      const partial = MACHINES.filter((m) => isPartial(levers, m));
      if (partial.length <= 1) expect(gridlocked(levers)).toBe(false);
      if (gridlocked(levers)) {
        seen++;
        expect(partial.length).toBeGreaterThanOrEqual(2);
        for (const a of MACHINES) for (const b of MACHINES) if (waitsOn(levers, a, b)) expect(isPartial(levers, a) && isPartial(levers, b)).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('守第九条（拉得齐才拉、拉齐前不碰别的机器）的随机脚本：500 个种子全程不互等、不跳闸', () => {
    for (const seed of SEEDS) {
      const rng = createRng(`night3-compliant-${seed}`);
      let s = createNight3(seed);
      for (let step = 0; step < 120; step++) {
        const m = MACHINES[Math.floor(rng() * MACHINES.length)]!;
        if (isFull(s.levers, m) && rng() < 0.5) {
          s = release(s, m);
        } else if (!s.levers[m].some(Boolean)) {
          const powerNeed = MACHINE_NEEDS[m].filter((c) => c === 'power').length;
          const lanesFree = MACHINE_NEEDS[m]
            .filter((c) => c !== 'power')
            .every((c) => MACHINES.every((o) => o === m || !MACHINE_NEEDS[o].some((oc, i) => oc === c && s.levers[o][i])));
          if (lanesFree && powerHeld(s.levers) + powerNeed <= POWER_CAPACITY) {
            for (let i = 0; i < MACHINE_NEEDS[m].length; i++) {
              s = pullLever(s, m, i);
              s = tickNight3(s, Math.floor(rng() * 900));
              expect(gridlocked(s.levers)).toBe(false);
            }
          }
        }
        s = tickNight3(s, Math.floor(rng() * 900));
        expect(gridlocked(s.levers)).toBe(false);
        expect(s.status).toBe('working');
      }
    }
  });
});

// ─────────────────────────── 整夜 ───────────────────────────

describe('第三夜通道引擎 · 整夜无死解', () => {
  it('500 个种子：守着守则、只凭看得见的信息，用四台机器把三份电报译完交班', () => {
    for (const seed of SEEDS) {
      const s = solveNight(seed);
      expect(isNight3Cleared(s)).toBe(true);
      expect(night3Ending(s)).toBeNull();
      expect(s.tape.printouts[2]).toEqual([1, 2, 3, 4, 5, 6, 7].map((q) => wordOf(3, q)));
      expect(s.trips).toBe(0);
      expect(s.gridlocks).toBe(0);
      // 交班后面板不再响应
      expect(pullLever(s, 'bell', 0).notice).toBe('notWorking');
    }
  });

  it('捣乱脚本（150 个种子）：每份先跳一次闸、互等一次、按一次电键、送错一次，倒带后照样交班', () => {
    for (const seed of SEEDS.slice(0, 150)) {
      let s = createNight3(seed);
      for (let stage = 0; stage < TELEGRAM_COUNT; stage++) {
        s = grant(s, 'decoder');
        s = grant(s, 'patcher');
        s = pullLever(s, 'receiver', 1);
        expect(night3Ending(s)).toBe('BE-17');
        s = rewindNight3(s);
        s = release(s, 'decoder');
        s = release(s, 'patcher');
        s = release(s, 'receiver');

        s = classicGridlockFrom(s);
        s = tickNight3(s, GRIDLOCK_MS);
        expect(night3Ending(s)).toBe('BE-16');
        s = rewindNight3(s);

        s = pressKey(s);
        expect(night3Ending(s)).toBe('BE-18');
        s = rewindNight3(s);

        s = receiveAllByMachine(s);
        s = night3Place(s, s.tape.tray[0]!, 0);
        s = grant(s, 'decoder');
        s = night3Send(s);
        expect(s.status).toBe('fault');
        s = rewindNight3(s);

        s = solveStage(s);
      }
      expect(isNight3Cleared(s)).toBe(true);
      expect(s.trips).toBe(3);
      expect(s.gridlocks).toBe(3);
    }
  });
});

function classicGridlockFrom(start: Night3State): Night3State {
  let s = start;
  s = pullLever(s, 'decoder', 0);
  s = pullLever(s, 'decoder', 1);
  s = pullLever(s, 'receiver', 1);
  s = pullLever(s, 'bell', 0);
  expect(gridlocked(s.levers)).toBe(true);
  return s;
}
