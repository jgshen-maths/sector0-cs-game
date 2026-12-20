/**
 * 第三夜《被污染的电报》· 通道与总闸引擎 + 整夜 6 结局状态机（WO-15）。
 *
 * B4 电报室墙上一块三路通道面板：电力（总闸 3 格）、冷却（1 路）、通讯（1 路）。
 * 四台机器各有一排拉杆，一根杆子对应一份通道；机器拿齐了要的通道才开工：
 *   收报机：通讯 + 电力 1 —— 电报机响着（路上有纸带）时，每 RECEIVE_MS 收一张进托盘，收完自己放下；
 *   补发铃：通讯 + 电力 1 —— 拿齐才按得响，响一次自己放下（补来的纸带还得靠收报机收）；
 *   修孔台：电力 1         —— 拿齐才修得了孔，不自己放下；
 *   译码机：电力 2 + 冷却  —— 拿齐才送得了译，送一次自己放下。
 *
 * 守则：第九条（一台机器要的一次给齐，给不齐就一路也别给）→ 没拿齐的机器之间等成一个圈 = 互等，
 * 预警条走满 GRIDLOCK_MS 即 #BE-16；第十条（电力格不得超过总闸容量）→ 第四格电力杆拉上即 #BE-17；
 * 第二条（电键不许碰）→ #BE-18。纸带上的错（#BE-13～#BE-15）由 telegraph.ts 在送译时判定。
 *
 * 规格：.duet/specs/night-03.md §1.7、§4、§8。本文件不含玩家可见文本，也不碰 DOM。
 * waitsOn / gridlocked 只给预警条与单测用：UI 只亮预警条，不得据此标出是哪台机器在等谁。
 */
import { type Seed } from './gameState';
import {
  createTelegraph,
  discardStrip,
  liftStrip,
  patchHole,
  placeStrip,
  receive,
  requestResend,
  rewindTelegraph,
  sendToDecoder,
  TELEGRAPH_FAULT_ENDING,
  type TelegraphFault,
  type TelegraphNotice,
  type TelegraphState,
} from './telegraph';

/** 第三夜 6 个结局（与 hub.NIGHT_ENDINGS['night-3'] 逐项相同）。 */
export const NIGHT3_ENDING_IDS = ['BE-13', 'BE-14', 'BE-15', 'BE-16', 'BE-17', 'BE-18'] as const;
export type Night3EndingId = (typeof NIGHT3_ENDING_IDS)[number];

export type Channel = 'power' | 'cooling' | 'comms';
export const CHANNELS: readonly Channel[] = ['power', 'cooling', 'comms'];
/** 一路只能接一台机器的通道（电力是一池，按格算）。 */
export const EXCLUSIVE_CHANNELS: readonly Channel[] = ['cooling', 'comms'];

export type MachineId = 'receiver' | 'bell' | 'patcher' | 'decoder';
/** 面板上从上到下的顺序；也是「谁先排队」之外的默认排列。 */
export const MACHINES: readonly MachineId[] = ['receiver', 'bell', 'patcher', 'decoder'];

/** 每台机器那一排拉杆，每根对应一份通道（规格 §1.7，WO-15 定稿）。 */
export const MACHINE_NEEDS: Readonly<Record<MachineId, readonly Channel[]>> = {
  receiver: ['comms', 'power'],
  bell: ['comms', 'power'],
  patcher: ['power'],
  decoder: ['power', 'power', 'cooling'],
};

/** 守则第十条：总闸只有 3 格电。 */
export const POWER_CAPACITY = 3;
/** 互等预警条走满要多久。 */
export const GRIDLOCK_MS = 8000;
/** 收报机收一张纸带要多久。 */
export const RECEIVE_MS = 1200;

export type Levers = Readonly<Record<MachineId, readonly boolean[]>>;

export type PanelFault = 'gridlock' | 'breakerTrip' | 'keyPressed';
export type Night3Fault = TelegraphFault | PanelFault;

export const NIGHT3_FAULT_ENDING: Readonly<Record<Night3Fault, Night3EndingId>> = {
  ...TELEGRAPH_FAULT_ENDING,
  gridlock: 'BE-16',
  breakerTrip: 'BE-17',
  keyPressed: 'BE-18',
};

/**
 * 面板上只给提示、不出事的拒绝：
 * - laneTaken：这一路独占线正接在别的机器上（一根线接不到两台机器）；
 * - bellOff / patcherOff / decoderOff：机器没拿齐通道就去按铃 / 修孔 / 送译（指向第九条）；
 * - notWorking：出事期间或交班后。
 */
export type PanelNotice = 'laneTaken' | 'bellOff' | 'patcherOff' | 'decoderOff' | 'notWorking';
export type Night3Notice = PanelNotice | TelegraphNotice;

export type Night3Status = 'working' | 'fault' | 'cleared';

export interface Night3State {
  readonly tape: TelegraphState;
  readonly levers: Levers;
  /** 收报机收当前这一张已经走了多久。 */
  readonly receiveMs: number;
  /** 互等预警条走了多久（没有互等时为 0）。 */
  readonly gridlockMs: number;
  /** 一共跳过几次闸、互等过几次（复盘档案用；倒带不清）。 */
  readonly trips: number;
  readonly gridlocks: number;
  readonly status: Night3Status;
  readonly fault: Night3Fault | null;
  readonly notice: Night3Notice | null;
}

function emptyLevers(): Levers {
  return {
    receiver: MACHINE_NEEDS.receiver.map(() => false),
    bell: MACHINE_NEEDS.bell.map(() => false),
    patcher: MACHINE_NEEDS.patcher.map(() => false),
    decoder: MACHINE_NEEDS.decoder.map(() => false),
  };
}

export function createNight3(seed: Seed): Night3State {
  return {
    tape: createTelegraph(seed),
    levers: emptyLevers(),
    receiveMs: 0,
    gridlockMs: 0,
    trips: 0,
    gridlocks: 0,
    status: 'working',
    fault: null,
    notice: null,
  };
}

// ─────────────────────────── 面板纯函数 ───────────────────────────

/** 某台机器拉上了几份某路通道。 */
export function held(levers: Levers, m: MachineId, ch: Channel): number {
  return MACHINE_NEEDS[m].reduce((n, c, i) => n + (c === ch && levers[m][i] ? 1 : 0), 0);
}

/** 某台机器还缺几份某路通道。 */
export function lacking(levers: Levers, m: MachineId, ch: Channel): number {
  return MACHINE_NEEDS[m].reduce((n, c, i) => n + (c === ch && !levers[m][i] ? 1 : 0), 0);
}

/** 同时拉上的电力格。 */
export function powerHeld(levers: Levers): number {
  return MACHINES.reduce((n, m) => n + held(levers, m, 'power'), 0);
}

export function powerFree(levers: Levers): number {
  return POWER_CAPACITY - powerHeld(levers);
}

/** 电力格已经拉满总闸（UI 在这一刻「咔」一声预警）；再拉一格就跳闸。 */
export function breakerFull(levers: Levers): boolean {
  return powerHeld(levers) >= POWER_CAPACITY;
}

/** 拿齐了，开工或待命。 */
export function isFull(levers: Levers, m: MachineId): boolean {
  return levers[m].every(Boolean);
}

/** 拿了一部分、还没拿齐：这台机器在等。 */
export function isPartial(levers: Levers, m: MachineId): boolean {
  return levers[m].some(Boolean) && !levers[m].every(Boolean);
}

/** 这一路独占线现在接在谁身上。 */
export function laneHolder(levers: Levers, ch: Channel): MachineId | null {
  return MACHINES.find((m) => held(levers, m, ch) > 0) ?? null;
}

/**
 * 甲在等乙：两台都没拿齐；甲还缺的某一路独占线正被乙攥着，
 * 或者甲还缺 k 格电、总闸剩下不到 k 格、而乙攥着电。
 * 已拿齐的机器在干活或待命，不算在等，也不算被等（它们不在圈里）。
 */
export function waitsOn(levers: Levers, a: MachineId, b: MachineId): boolean {
  if (a === b || !isPartial(levers, a) || !isPartial(levers, b)) return false;
  for (const ch of EXCLUSIVE_CHANNELS) {
    if (lacking(levers, a, ch) > 0 && held(levers, b, ch) > 0) return true;
  }
  const need = lacking(levers, a, 'power');
  return need > 0 && powerFree(levers) < need && held(levers, b, 'power') > 0;
}

/** 没拿齐的机器之间等成一个圈 = 互等（预警条开始走）。 */
export function gridlocked(levers: Levers): boolean {
  const nodes = MACHINES.filter((m) => isPartial(levers, m));
  const state = new Map<MachineId, 0 | 1 | 2>();
  const visit = (m: MachineId): boolean => {
    state.set(m, 1);
    for (const n of nodes) {
      if (!waitsOn(levers, m, n)) continue;
      const st = state.get(n) ?? 0;
      if (st === 1) return true;
      if (st === 0 && visit(n)) return true;
    }
    state.set(m, 2);
    return false;
  };
  return nodes.some((m) => (state.get(m) ?? 0) === 0 && visit(m));
}

/** 电报机在响：路上还有纸带没收进托盘（守则第十一条：这时通讯线先给收报机）。 */
export function ringing(s: Night3State): boolean {
  return s.status === 'working' && s.tape.incoming.length > 0;
}

// ─────────────────────────── 动作 ───────────────────────────

function refuse(s: Night3State, notice: Night3Notice): Night3State {
  return s.notice === notice ? s : { ...s, notice };
}

function setMachine(levers: Levers, m: MachineId, value: (i: number, cur: boolean) => boolean): Levers {
  return { ...levers, [m]: levers[m].map((cur, i) => value(i, cur)) };
}

function dropAll(levers: Levers, m: MachineId): Levers {
  return setMachine(levers, m, () => false);
}

/** 纸带那边的结果并回整夜状态（交班 / 出事 / 提示）。 */
function withTape(s: Night3State, tape: TelegraphState, levers: Levers = s.levers): Night3State {
  if (tape.status === 'fault') return { ...s, tape, levers, status: 'fault', fault: tape.fault, notice: null };
  if (tape.status === 'cleared') return { ...s, tape, levers, status: 'cleared', fault: null, notice: null, gridlockMs: 0, receiveMs: 0 };
  return { ...s, tape, levers, notice: tape.notice };
}

/**
 * 拉上 / 放下某台机器的第 lever 根杆子。
 * 放下随时可以。拉上：独占线接在别的机器上时拉不上（laneTaken）；电力格已满总闸时拉上即跳闸（#BE-17）。
 */
export function pullLever(s: Night3State, m: MachineId, lever: number): Night3State {
  if (s.status !== 'working') return refuse(s, 'notWorking');
  const row = s.levers[m];
  if (!row || !Number.isInteger(lever) || lever < 0 || lever >= row.length) return refuse(s, 'outOfRange');
  const ch = MACHINE_NEEDS[m][lever]!;
  const up = !row[lever];
  if (up && EXCLUSIVE_CHANNELS.includes(ch)) {
    const holder = laneHolder(s.levers, ch);
    if (holder && holder !== m) return refuse(s, 'laneTaken');
  }
  const levers = setMachine(s.levers, m, (i, cur) => (i === lever ? up : cur));
  if (up && ch === 'power' && powerHeld(s.levers) >= POWER_CAPACITY) {
    return { ...s, levers, status: 'fault', fault: 'breakerTrip', trips: s.trips + 1, notice: null };
  }
  const receiveMs = m === 'receiver' && !isFull(levers, 'receiver') ? 0 : s.receiveMs;
  const gridlockMs = gridlocked(levers) ? s.gridlockMs : 0;
  return { ...s, levers, receiveMs, gridlockMs, notice: null };
}

/** 按补发铃补第 seq 段：补发铃拿齐通道才按得响，响一次自己放下；补发被拒（已经有这一段）时不放下。 */
export function ringBell(s: Night3State, seq: number): Night3State {
  if (s.status !== 'working') return refuse(s, 'notWorking');
  if (!isFull(s.levers, 'bell')) return refuse(s, 'bellOff');
  const tape = requestResend(s.tape, seq);
  if (tape.resends === s.tape.resends) return withTape(s, tape);
  return withTape(s, tape, dropAll(s.levers, 'bell'));
}

/** 修一个孔：修孔台拿齐通道才修得了（规则见 telegraph.patchHole）。 */
export function night3Patch(s: Night3State, id: string, row: number, col: number): Night3State {
  if (s.status !== 'working') return refuse(s, 'notWorking');
  if (!isFull(s.levers, 'patcher')) return refuse(s, 'patcherOff');
  return withTape(s, patchHole(s.tape, id, row, col));
}

/** 整排送译：译码机拿齐通道才送得了，送一次自己放下（拼接台空着被拒时没干活，不放下）。 */
export function night3Send(s: Night3State): Night3State {
  if (s.status !== 'working') return refuse(s, 'notWorking');
  if (!isFull(s.levers, 'decoder')) return refuse(s, 'decoderOff');
  const tape = sendToDecoder(s.tape);
  if (tape.status === 'sorting' && tape.notice) return withTape(s, tape);
  return withTape(s, tape, dropAll(s.levers, 'decoder'));
}

/** 放 / 换位 / 取下 / 撕纸带：手上的活，不要通道。 */
export function night3Place(s: Night3State, id: string, slot: number): Night3State {
  if (s.status !== 'working') return refuse(s, 'notWorking');
  return withTape(s, placeStrip(s.tape, id, slot));
}

export function night3Lift(s: Night3State, slot: number): Night3State {
  if (s.status !== 'working') return refuse(s, 'notWorking');
  return withTape(s, liftStrip(s.tape, slot));
}

export function night3Discard(s: Night3State, id: string): Night3State {
  if (s.status !== 'working') return refuse(s, 'notWorking');
  return withTape(s, discardStrip(s.tape, id));
}

/** 按下电键（守则第二条：不许碰）→ #BE-18。没有安全的按法。 */
export function pressKey(s: Night3State): Night3State {
  if (s.status !== 'working') return refuse(s, 'notWorking');
  return { ...s, status: 'fault', fault: 'keyPressed', notice: null };
}

/**
 * 控制台计时循环调用（与前两夜一样单步最多 1 秒、页面隐藏时暂停，由 UI 保证）。
 * 收报机拿齐且电报机在响时收纸带，收完最后一张自己放下；有互等时预警条走，走满 #BE-16，圈一断立刻归零。
 */
export function tickNight3(s: Night3State, dtMs: number): Night3State {
  if (s.status !== 'working' || !(dtMs > 0)) return s;
  let tape = s.tape;
  let levers = s.levers;
  let receiveMs = 0;
  if (isFull(levers, 'receiver') && tape.incoming.length > 0) {
    receiveMs = s.receiveMs + dtMs;
    while (receiveMs >= RECEIVE_MS && tape.incoming.length > 0) {
      tape = receive(tape);
      receiveMs -= RECEIVE_MS;
    }
    if (tape.incoming.length === 0) {
      levers = dropAll(levers, 'receiver');
      receiveMs = 0;
    }
  }
  let next: Night3State = { ...s, tape, levers, receiveMs };
  if (gridlocked(levers)) {
    const gridlockMs = Math.min(GRIDLOCK_MS, s.gridlockMs + dtMs);
    next = { ...next, gridlockMs };
    if (gridlockMs >= GRIDLOCK_MS) {
      return { ...next, status: 'fault', fault: 'gridlock', gridlocks: s.gridlocks + 1, notice: null };
    }
  } else if (next.gridlockMs !== 0) {
    next = { ...next, gridlockMs: 0 };
  }
  return next;
}

/**
 * 倒带（规格 §4）：纸带上的错只清故障，现场原样；
 * #BE-16 所有机器放下通道、预警条归零；#BE-17 总闸复位、电力杆全部放下（通讯 / 冷却杆原样）；#BE-18 只清故障。
 */
export function rewindNight3(s: Night3State): Night3State {
  if (s.status !== 'fault' || !s.fault) return s;
  const base = { ...s, status: 'working' as const, fault: null, notice: null, gridlockMs: 0 };
  switch (s.fault) {
    case 'gridlock':
      return { ...base, levers: emptyLevers(), receiveMs: 0 };
    case 'breakerTrip': {
      let levers = s.levers;
      for (const m of MACHINES) levers = setMachine(levers, m, (i, cur) => (MACHINE_NEEDS[m][i] === 'power' ? false : cur));
      return { ...base, levers, receiveMs: 0 };
    }
    case 'keyPressed':
      return base;
    default:
      return { ...base, tape: rewindTelegraph(s.tape) };
  }
}

export function night3Ending(s: Night3State): Night3EndingId | null {
  return s.status === 'fault' && s.fault ? NIGHT3_FAULT_ENDING[s.fault] : null;
}

/** 这一夜交班了（三份都译出）。 */
export function isNight3Cleared(s: Night3State): boolean {
  return s.status === 'cleared';
}
