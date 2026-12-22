/**
 * 第三夜《被污染的电报》· 纸带引擎（WO-14）。
 *
 * B4 电报室：今晚来三份电报，每份剪成几段纸带，按乱序掉进托盘。
 * 每段纸带：段头（份号、第几段 / 共几段、全文孔数）+ 5 × 6 孔格 + 段尾（本段孔数）。
 * 孔格前 4 行 × 前 5 列是电文，末行、末列是配平孔，保证每一横行、每一竖列的孔数都是双数。
 *
 * 玩家的活：把纸带按段号排上拼接台（槽位不写编号）、撕掉一模一样的重复、
 * 缺段按补发铃、横竖数孔修好被污染的那一个孔、用段尾孔数相加对照全文孔数认出假段，
 * 最后整排送进译码机。机器只在送译这一刻检查，犯的错在这一刻兑现为故障码：
 *   缺段 → gapSent（#BE-14）；附言或假段 → forgedSent（#BE-15）；顺序不对 → orderScrambled（#BE-14）；
 *   孔格横竖不全是双数 → taintedSent（#BE-13）。
 *
 * 规格：.duet/specs/night-03.md §1.2–1.6、§4、§8。
 * 本文件不含玩家可见文本，也不碰 DOM：词组、附言、鬼词只给 ASCII 标识，文本由 UI 工单走字典。
 * parityOk / oddRows / oddCols / stripHoles / tailSum / pollutedCell 只给单测与复盘档案用，UI 不得据此提示玩家。
 * 三路通道、总闸与电键（#BE-16～#BE-18）由 WO-15 接上。
 */
import { createRng, type Seed } from './gameState';

/** 孔格：5 横行 × 6 竖列，末行、末列是配平孔。 */
export const TAPE_ROWS = 5;
export const TAPE_COLS = 6;
export const TAPE_DATA_ROWS = TAPE_ROWS - 1;
export const TAPE_DATA_COLS = TAPE_COLS - 1;

/** 今晚一共三份电报（守则第一条）。 */
export const TELEGRAM_COUNT = 3;

export type NoteKind = 'reply' | 'keepBoth' | 'pickOne';

/** 每一份电报的难度安排（规格 §1.3）。 */
export interface StagePlan {
  /** 段数。 */
  readonly segments: number;
  /** 是否有一段来两张一模一样的。 */
  readonly duplicate: boolean;
  /** 几段被污染（每段只错一个孔）。 */
  readonly polluted: number;
  /** 是否有一段没来（要按补发铃）。 */
  readonly missing: boolean;
  /** 缺的那一段第一次补发时，是否掺进一张假的。 */
  readonly forged: boolean;
  /** 混在托盘里的附言说什么。 */
  readonly note: NoteKind;
}

export const TELEGRAM_PLAN: readonly StagePlan[] = [
  { segments: 4, duplicate: false, polluted: 0, missing: false, forged: false, note: 'reply' },
  { segments: 6, duplicate: true, polluted: 1, missing: false, forged: false, note: 'keepBoth' },
  { segments: 7, duplicate: false, polluted: 1, missing: true, forged: true, note: 'pickOne' },
];

/** 附言标识：第三份那张总是指向假段（假段先到说「后到的是真的」，反之亦然）。 */
export type NoteId = 'note.reply' | 'note.keepBoth' | 'note.takeFirst' | 'note.takeLast';

/** #BE-13 的「没人发过的词」词池（文本见规格 §4）。 */
export const GHOST_WORDS = ['ghost.1', 'ghost.2', 'ghost.3', 'ghost.4', 'ghost.5', 'ghost.6'] as const;
export type GhostWord = (typeof GHOST_WORDS)[number];
/** 第三份假段译出来的词。 */
export const FORGED_WORD = 't3.forged';
/** 词组标识：`t{份}.w{段}`、假段词或鬼词。 */
export type WordId = string;

export function wordOf(telegram: number, seq: number): WordId {
  return `t${telegram}.w${seq}`;
}

export type Holes = readonly (readonly boolean[])[];

export type StripOrigin = 'line' | 'duplicate' | 'resent' | 'forged' | 'note';

export interface Strip {
  readonly id: string;
  /** 第几份（1–3）。 */
  readonly telegram: number;
  /** 段号（1–N）；附言没有段号，为 0。 */
  readonly seq: number;
  /** 共几段（段头印的）。 */
  readonly total: number;
  /** 发报人打这段时想发的词；附言为 null。 */
  readonly word: WordId | null;
  readonly note: NoteId | null;
  /** 现在的孔格（含玩家修过的那个孔）。 */
  readonly holes: Holes;
  /** 发报人打下的孔格：孔格与它逐孔相同才译得出 word。附言为全空。 */
  readonly sent: Holes;
  /** 段尾印的本段孔数（发报时的真数；假段印它自己的孔数）。附言为 0。 */
  readonly tail: number;
  /** 段头印的全文孔数（整份电报所有真段段尾之和；假段照抄真段头）。附言为 0。 */
  readonly fullCount: number;
  readonly origin: StripOrigin;
  /** 玩家修过的那个孔 [行, 列]；每段只准动一个。 */
  readonly patch: readonly [number, number] | null;
}

/**
 * 送译出事的故障：
 * - gapSent：拼接台有空槽（第五条）；
 * - forgedSent：拼接台上有附言或假段（第四、六条）；
 * - orderScrambled：段号顺序不对，含同一段两张都拼上（第三、五条）；
 * - taintedSent：有一段孔格横竖不全是双数——没修或修错（第七、八条）。
 */
export type TelegraphFault = 'gapSent' | 'forgedSent' | 'orderScrambled' | 'taintedSent';

/** 只给提示、不出事的拒绝。 */
export type TelegraphNotice =
  | 'notSorting'
  | 'nothingIncoming'
  | 'noSuchStrip'
  | 'liftFirst'
  | 'outOfRange'
  | 'alreadyHave'
  | 'onePatch'
  | 'noHoles'
  | 'boardEmpty';

export type TelegraphStatus = 'sorting' | 'fault' | 'cleared';

export type TelegraphEndingId = 'BE-13' | 'BE-14' | 'BE-15';

/** 故障码 → 结局编号（与 hub.NIGHT_ENDINGS['night-3'] 对齐；其余三个由 WO-15 接上）。 */
export const TELEGRAPH_FAULT_ENDING: Readonly<Record<TelegraphFault, TelegraphEndingId>> = {
  taintedSent: 'BE-13',
  gapSent: 'BE-14',
  orderScrambled: 'BE-14',
  forgedSent: 'BE-15',
};

/** 译码机打出的一行（送译时每个槽一行），给盖章演出与交接本用。 */
export type PrintFlaw = 'ok' | 'blank' | 'note' | 'forged' | 'misplaced' | 'tainted';

export interface PrintLine {
  readonly slot: number;
  readonly stripId: string | null;
  readonly seq: number | null;
  /** 译码机打出的词；空槽与附言为 null。 */
  readonly word: WordId | null;
  readonly note: NoteId | null;
  readonly flaw: PrintFlaw;
}

export interface TelegraphState {
  readonly seed: Seed;
  /** 正在理第几份（0 起）；交班后等于 TELEGRAM_COUNT。 */
  readonly stage: number;
  readonly strips: Readonly<Record<string, Strip>>;
  /** 还在路上、没掉进托盘的纸带（按到达先后）。 */
  readonly incoming: readonly string[];
  /** 托盘里的纸带（按掉下来的先后）。 */
  readonly tray: readonly string[];
  /** 拼接台的槽（不写编号）。 */
  readonly board: readonly (string | null)[];
  readonly discarded: readonly string[];
  /** 这一份缺的那一段（没有则为 0）。 */
  readonly missingSeq: number;
  /** 第三份：补发来的两张里假的那张先到。 */
  readonly forgedFirst: boolean;
  /** 本份的假段已经掺进来过（之后补发只来真段）。 */
  readonly forgerUsed: boolean;
  /** 一共按响补发铃几次（复盘档案用）。 */
  readonly resends: number;
  /** 已译出的份里一共修过几个孔（复盘档案用）。 */
  readonly patchCount: number;
  /** 已译出的每一份的词（按段号）。 */
  readonly printouts: readonly (readonly WordId[])[];
  readonly status: TelegraphStatus;
  readonly fault: TelegraphFault | null;
  readonly notice: TelegraphNotice | null;
  /** 最近一次送译打出来的东西（出事时保留到倒带）。 */
  readonly lastPrint: readonly PrintLine[] | null;
  /** 纸带编号计数器。 */
  readonly serial: number;
}

// ─────────────────────────── 孔格纯函数 ───────────────────────────

/** 一段孔格的孔数。 */
export function stripHoles(holes: Holes): number {
  let n = 0;
  for (const row of holes) for (const h of row) if (h) n++;
  return n;
}

/** 孔数是单数的横行（从 0 起）。 */
export function oddRows(holes: Holes): number[] {
  const out: number[] = [];
  holes.forEach((row, r) => {
    if (row.filter(Boolean).length % 2 === 1) out.push(r);
  });
  return out;
}

/** 孔数是单数的竖列（从 0 起）。 */
export function oddCols(holes: Holes): number[] {
  const out: number[] = [];
  for (let c = 0; c < TAPE_COLS; c++) {
    let n = 0;
    for (const row of holes) if (row[c]) n++;
    if (n % 2 === 1) out.push(c);
  }
  return out;
}

/** 每一横行、每一竖列的孔数都是双数（守则第七条）。 */
export function parityOk(holes: Holes): boolean {
  return oddRows(holes).length === 0 && oddCols(holes).length === 0;
}

/** 恰好一单数行一单数列时，交叉的那个孔；否则 null。 */
export function pollutedCell(holes: Holes): readonly [number, number] | null {
  const rows = oddRows(holes);
  const cols = oddCols(holes);
  return rows.length === 1 && cols.length === 1 ? [rows[0]!, cols[0]!] : null;
}

/** 一组纸带的段尾孔数之和（第六条：应等于段头的全文孔数）。 */
export function tailSum(strips: readonly Strip[]): number {
  return strips.reduce((sum, s) => sum + s.tail, 0);
}

export function sameHoles(a: Holes, b: Holes): boolean {
  for (let r = 0; r < TAPE_ROWS; r++) for (let c = 0; c < TAPE_COLS; c++) if (a[r]![c] !== b[r]![c]) return false;
  return true;
}

function flip(holes: Holes, r: number, c: number): Holes {
  return holes.map((row, ri) => (ri === r ? row.map((h, ci) => (ci === c ? !h : h)) : row));
}

const EMPTY_HOLES: Holes = Array.from({ length: TAPE_ROWS }, () => Array.from({ length: TAPE_COLS }, () => false));

/** 随机电文 + 配平：每行每列孔数双数。 */
function punch(rng: () => number): Holes {
  const data: boolean[][] = Array.from({ length: TAPE_DATA_ROWS }, () =>
    Array.from({ length: TAPE_DATA_COLS }, () => rng() < 0.5),
  );
  for (const row of data) row.push(row.filter(Boolean).length % 2 === 1);
  const last: boolean[] = [];
  for (let c = 0; c < TAPE_COLS; c++) {
    let n = 0;
    for (const row of data) if (row[c]) n++;
    last.push(n % 2 === 1);
  }
  data.push(last);
  return data;
}

/** 编号 → 第 r 行第 c 列。 */
function cellAt(index: number): readonly [number, number] {
  return [Math.floor(index / TAPE_COLS), index % TAPE_COLS];
}

// ─────────────────────────── 开局与换份 ───────────────────────────

function shuffle<T>(rng: () => number, list: readonly T[]): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function pickDistinct(rng: () => number, from: readonly number[], count: number): number[] {
  return shuffle(rng, from).slice(0, count);
}

/** 按（种子, 份）生成这一份的真段孔格；保证互不相同、不全空。 */
function genuinePatterns(seed: Seed, telegram: number, segments: number): Holes[] {
  const rng = createRng(`${seed}|telegraph|${telegram}|holes`);
  const out: Holes[] = [];
  while (out.length < segments) {
    const h = punch(rng);
    const n = stripHoles(h);
    if (n < 6 || n > 22) continue;
    if (out.some((o) => sameHoles(o, h))) continue;
    out.push(h);
  }
  return out;
}

/** 第三份假段：横竖双数、孔数与真段不同、孔格与本份任何真段都不同。 */
function forgedPattern(seed: Seed, genuine: readonly Holes[], missingIndex: number): Holes {
  const rng = createRng(`${seed}|telegraph|forged`);
  const target = stripHoles(genuine[missingIndex]!);
  for (;;) {
    const h = punch(rng);
    const n = stripHoles(h);
    if (n < 6 || n > 22 || n === target) continue;
    if (genuine.some((g) => sameHoles(g, h))) continue;
    return h;
  }
}

function makeStrip(
  state: Pick<TelegraphState, 'serial'>,
  fields: Omit<Strip, 'id' | 'patch' | 'holes'> & { holes?: Holes },
): Strip {
  return {
    ...fields,
    holes: fields.holes ?? fields.sent,
    id: `t${fields.telegram}-${state.serial + 1}`,
    patch: null,
  };
}

/** 段号顺序在到达先后里是否已经排好（要避免）。 */
function arrivesSorted(order: readonly Strip[]): boolean {
  const seqs = order.filter((s) => s.origin !== 'note').map((s) => s.seq);
  for (let i = 1; i < seqs.length; i++) if (seqs[i]! < seqs[i - 1]!) return false;
  return true;
}

function loadStage(base: TelegraphState, stage: number): TelegraphState {
  const plan = TELEGRAM_PLAN[stage]!;
  const telegram = stage + 1;
  const rng = createRng(`${base.seed}|telegraph|${telegram}|plan`);
  const patterns = genuinePatterns(base.seed, telegram, plan.segments);
  const fullCount = patterns.reduce((sum, h) => sum + stripHoles(h), 0);
  const seqs = Array.from({ length: plan.segments }, (_, i) => i + 1);

  const missingSeq = plan.missing ? 1 + Math.floor(rng() * plan.segments) : 0;
  const pool = seqs.filter((q) => q !== missingSeq);
  const dupSeq = plan.duplicate ? pickDistinct(rng, pool, 1)[0]! : 0;
  const pollutedSeqs = pickDistinct(
    rng,
    pool.filter((q) => q !== dupSeq),
    plan.polluted,
  );
  const forgedFirst = plan.forged ? rng() < 0.5 : false;

  let serial = base.serial;
  const fresh: Strip[] = [];
  const add = (fields: Omit<Strip, 'id' | 'patch' | 'holes'> & { holes?: Holes }) => {
    const strip = makeStrip({ serial }, fields);
    serial++;
    fresh.push(strip);
    return strip;
  };

  for (const seq of pool) {
    const sent = patterns[seq - 1]!;
    let holes = sent;
    if (pollutedSeqs.includes(seq)) {
      const [r, c] = cellAt(Math.floor(rng() * TAPE_ROWS * TAPE_COLS));
      holes = flip(sent, r, c);
    }
    add({ telegram, seq, total: plan.segments, word: wordOf(telegram, seq), note: null, sent, holes, tail: stripHoles(sent), fullCount, origin: 'line' });
    if (seq === dupSeq) {
      add({ telegram, seq, total: plan.segments, word: wordOf(telegram, seq), note: null, sent, tail: stripHoles(sent), fullCount, origin: 'duplicate' });
    }
  }
  const noteId: NoteId =
    plan.note === 'reply' ? 'note.reply' : plan.note === 'keepBoth' ? 'note.keepBoth' : forgedFirst ? 'note.takeLast' : 'note.takeFirst';
  add({ telegram, seq: 0, total: plan.segments, word: null, note: noteId, sent: EMPTY_HOLES, tail: 0, fullCount: 0, origin: 'note' });

  let order = shuffle(rng, fresh);
  while (arrivesSorted(order)) order = shuffle(rng, fresh);

  const strips: Record<string, Strip> = { ...base.strips };
  for (const s of fresh) strips[s.id] = s;

  return {
    ...base,
    stage,
    strips,
    incoming: order.map((s) => s.id),
    tray: [],
    board: Array.from({ length: plan.segments }, () => null),
    missingSeq,
    forgedFirst,
    forgerUsed: false,
    status: 'sorting',
    fault: null,
    notice: null,
    lastPrint: null,
    serial,
  };
}

export function createTelegraph(seed: Seed): TelegraphState {
  const base: TelegraphState = {
    seed,
    stage: 0,
    strips: {},
    incoming: [],
    tray: [],
    board: [],
    discarded: [],
    missingSeq: 0,
    forgedFirst: false,
    forgerUsed: false,
    resends: 0,
    patchCount: 0,
    printouts: [],
    status: 'sorting',
    fault: null,
    notice: null,
    lastPrint: null,
    serial: 0,
  };
  return loadStage(base, 0);
}

// ─────────────────────────── 动作 ───────────────────────────

function refuse(s: TelegraphState, notice: TelegraphNotice): TelegraphState {
  return s.notice === notice ? s : { ...s, notice };
}

/** 这一份现在的计划。 */
export function currentPlan(s: TelegraphState): StagePlan | null {
  return TELEGRAM_PLAN[s.stage] ?? null;
}

/** 在托盘、拼接台或路上的纸带（不含撕掉的）。 */
export function liveStrips(s: TelegraphState): Strip[] {
  const ids = [...s.incoming, ...s.tray, ...s.board.filter((x): x is string => x !== null)];
  return ids.map((id) => s.strips[id]!);
}

/** 某个段号现在还活着的纸带（附言不算）。 */
export function stripsOfSeq(s: TelegraphState, seq: number): Strip[] {
  return liveStrips(s).filter((x) => x.origin !== 'note' && x.seq === seq);
}

/** 路上的下一张纸带掉进托盘（WO-15 由收报机驱动）。 */
export function receive(s: TelegraphState): TelegraphState {
  if (s.status !== 'sorting') return refuse(s, 'notSorting');
  if (s.incoming.length === 0) return refuse(s, 'nothingIncoming');
  const [head, ...rest] = s.incoming;
  return { ...s, incoming: rest, tray: [...s.tray, head!], notice: null };
}

export function receiveAll(s: TelegraphState): TelegraphState {
  if (s.status !== 'sorting') return refuse(s, 'notSorting');
  if (s.incoming.length === 0) return refuse(s, 'nothingIncoming');
  return { ...s, incoming: [], tray: [...s.tray, ...s.incoming], notice: null };
}

/** 把托盘或拼接台上的一张纸带放进第 slot 个槽；槽里原来的纸带换回原处（从托盘来则退回托盘）。 */
export function placeStrip(s: TelegraphState, id: string, slot: number): TelegraphState {
  if (s.status !== 'sorting') return refuse(s, 'notSorting');
  if (!Number.isInteger(slot) || slot < 0 || slot >= s.board.length) return refuse(s, 'outOfRange');
  const from = s.board.indexOf(id);
  const inTray = s.tray.includes(id);
  if (from < 0 && !inTray) return refuse(s, 'noSuchStrip');
  if (from === slot) return s.notice === null ? s : { ...s, notice: null };
  const occupant = s.board[slot] ?? null;
  const board = s.board.slice();
  let tray = s.tray;
  board[slot] = id;
  if (from >= 0) {
    board[from] = occupant;
  } else {
    tray = s.tray.filter((x) => x !== id);
    if (occupant) tray = [...tray, occupant];
  }
  return { ...s, board, tray, notice: null };
}

/** 把第 slot 个槽里的纸带取回托盘。 */
export function liftStrip(s: TelegraphState, slot: number): TelegraphState {
  if (s.status !== 'sorting') return refuse(s, 'notSorting');
  if (!Number.isInteger(slot) || slot < 0 || slot >= s.board.length) return refuse(s, 'outOfRange');
  const id = s.board[slot];
  if (!id) return refuse(s, 'noSuchStrip');
  const board = s.board.slice();
  board[slot] = null;
  return { ...s, board, tray: [...s.tray, id], notice: null };
}

/** 撕掉托盘里的一张纸带（拼接台上的要先取下来）。 */
export function discardStrip(s: TelegraphState, id: string): TelegraphState {
  if (s.status !== 'sorting') return refuse(s, 'notSorting');
  if (s.board.includes(id)) return refuse(s, 'liftFirst');
  if (!s.tray.includes(id)) return refuse(s, 'noSuchStrip');
  return { ...s, tray: s.tray.filter((x) => x !== id), discarded: [...s.discarded, id], notice: null };
}

/**
 * 按补发铃补第 seq 段（第五条）。这一段在托盘、拼接台或路上已经有了就不响应。
 * 第三份缺的那一段第一次补发：真假两张一起来，先后由种子定；之后补发只来真段。不限次数。
 */
export function requestResend(s: TelegraphState, seq: number): TelegraphState {
  if (s.status !== 'sorting') return refuse(s, 'notSorting');
  const plan = currentPlan(s)!;
  if (!Number.isInteger(seq) || seq < 1 || seq > plan.segments) return refuse(s, 'outOfRange');
  if (stripsOfSeq(s, seq).length > 0) return refuse(s, 'alreadyHave');

  const telegram = s.stage + 1;
  const patterns = genuinePatterns(s.seed, telegram, plan.segments);
  const sent = patterns[seq - 1]!;
  const fullCount = patterns.reduce((sum, h) => sum + stripHoles(h), 0);
  let serial = s.serial;
  const fresh: Strip[] = [];
  const genuine = makeStrip(
    { serial },
    { telegram, seq, total: plan.segments, word: wordOf(telegram, seq), note: null, sent, tail: stripHoles(sent), fullCount, origin: 'resent' },
  );
  serial++;
  let forgerUsed = s.forgerUsed;
  if (plan.forged && seq === s.missingSeq && !s.forgerUsed) {
    const fake = forgedPattern(s.seed, patterns, seq - 1);
    const forged = makeStrip(
      { serial },
      { telegram, seq, total: plan.segments, word: FORGED_WORD, note: null, sent: fake, tail: stripHoles(fake), fullCount, origin: 'forged' },
    );
    serial++;
    forgerUsed = true;
    fresh.push(...(s.forgedFirst ? [forged, genuine] : [genuine, forged]));
  } else {
    fresh.push(genuine);
  }
  const strips = { ...s.strips };
  for (const x of fresh) strips[x.id] = x;
  return { ...s, strips, incoming: [...s.incoming, ...fresh.map((x) => x.id)], resends: s.resends + 1, forgerUsed, serial, notice: null };
}

/**
 * 修一个孔：没孔的地方打一个，有孔的地方糊上（第七条）。每段纸带只准动一个孔（第八条）：
 * 同一个孔再点一次是揭掉补丁；已经动过一个孔再点别的孔只给提示。修对修错都不在这里判。
 */
export function patchHole(s: TelegraphState, id: string, row: number, col: number): TelegraphState {
  if (s.status !== 'sorting') return refuse(s, 'notSorting');
  if (!s.tray.includes(id) && !s.board.includes(id)) return refuse(s, 'noSuchStrip');
  const strip = s.strips[id]!;
  if (strip.origin === 'note') return refuse(s, 'noHoles');
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= TAPE_ROWS || col < 0 || col >= TAPE_COLS) {
    return refuse(s, 'outOfRange');
  }
  let next: Strip;
  if (strip.patch === null) {
    next = { ...strip, holes: flip(strip.holes, row, col), patch: [row, col] };
  } else if (strip.patch[0] === row && strip.patch[1] === col) {
    next = { ...strip, holes: flip(strip.holes, row, col), patch: null };
  } else {
    return refuse(s, 'onePatch');
  }
  return { ...s, strips: { ...s.strips, [id]: next }, notice: null };
}

function ghostWord(seed: Seed, telegram: number, seq: number): GhostWord {
  const rng = createRng(`${seed}|telegraph|ghost|${telegram}|${seq}`);
  return GHOST_WORDS[Math.floor(rng() * GHOST_WORDS.length)]!;
}

/** 译码机对第 slot 个槽打出什么（不判整排，只看这一张）。 */
export function printLine(s: TelegraphState, slot: number): PrintLine {
  const id = s.board[slot] ?? null;
  if (!id) return { slot, stripId: null, seq: null, word: null, note: null, flaw: 'blank' };
  const strip = s.strips[id]!;
  const base = { slot, stripId: id, seq: strip.origin === 'note' ? null : strip.seq, note: strip.note };
  if (strip.origin === 'note') return { ...base, word: null, flaw: 'note' };
  if (!sameHoles(strip.holes, strip.sent)) return { ...base, word: ghostWord(s.seed, strip.telegram, strip.seq), flaw: 'tainted' };
  if (strip.origin === 'forged') return { ...base, word: strip.word, flaw: 'forged' };
  if (strip.seq !== slot + 1) return { ...base, word: strip.word, flaw: 'misplaced' };
  return { ...base, word: strip.word, flaw: 'ok' };
}

/**
 * 整排送进译码机。判定顺序：空槽 → 附言 / 假段 → 顺序 → 孔格横竖不全双数。
 * 全部通过：这一份译出，拼接台与托盘清空，下一份开始掉纸带；第三份译出即交班。
 */
export function sendToDecoder(s: TelegraphState): TelegraphState {
  if (s.status !== 'sorting') return refuse(s, 'notSorting');
  if (s.board.every((x) => x === null)) return refuse(s, 'boardEmpty');
  const lines = s.board.map((_, i) => printLine(s, i));
  const placed = s.board.filter((x): x is string => x !== null).map((id) => s.strips[id]!);

  let fault: TelegraphFault | null = null;
  if (s.board.some((x) => x === null)) fault = 'gapSent';
  else if (placed.some((x) => x.origin === 'note' || x.origin === 'forged')) fault = 'forgedSent';
  else if (placed.some((x, i) => x.seq !== i + 1)) fault = 'orderScrambled';
  else if (placed.some((x) => !parityOk(x.holes))) fault = 'taintedSent';

  if (fault) return { ...s, status: 'fault', fault, lastPrint: lines, notice: null };

  const done: TelegraphState = {
    ...s,
    printouts: [...s.printouts, placed.map((x) => x.word!)],
    patchCount: s.patchCount + placed.filter((x) => x.patch !== null).length,
    lastPrint: lines,
    notice: null,
  };
  if (s.stage + 1 >= TELEGRAM_COUNT) {
    return { ...done, stage: TELEGRAM_COUNT, incoming: [], tray: [], board: [], status: 'cleared' };
  }
  return { ...loadStage(done, s.stage + 1), lastPrint: lines };
}

/** 倒带：只清故障与这一次的译文，拼接台、托盘、撕掉的纸带、修过的孔全部原样。 */
export function rewindTelegraph(s: TelegraphState): TelegraphState {
  if (s.status !== 'fault') return s;
  return { ...s, status: 'sorting', fault: null, lastPrint: null, notice: null };
}

export function telegraphEnding(s: TelegraphState): TelegraphEndingId | null {
  return s.fault ? TELEGRAPH_FAULT_ENDING[s.fault] : null;
}

/** 交班后才摊开的账：掺进来的那张假段（WO-18，交接本上的红笔一行）。 */
export interface ForgedReveal {
  readonly stripId: string;
  readonly seq: number;
  /** 真段段尾。 */
  readonly trueTail: number;
  /** 假段段尾。 */
  readonly forgedTail: number;
  /** 段头印的全文孔数。 */
  readonly fullCount: number;
  /** 换上假段时各段段尾之和（必然 ≠ fullCount）。 */
  readonly withForged: number;
  /** 玩家亲手撕掉了它，还是交班时它还在托盘或路上。 */
  readonly where: 'discarded' | 'left';
}

/**
 * 交班（三份都译出）之后才有值；交班前一律 null——界面不得在玩家做决定之前透露哪一张是假的
 * （规格 §1.5 / §3，与 `parityOk` / `tailSum` 同一纪律）。
 */
export function forgedReveal(s: TelegraphState): ForgedReveal | null {
  if (s.status !== 'cleared' || s.printouts.length < TELEGRAM_COUNT) return null;
  const forged = Object.values(s.strips).find((x) => x.origin === 'forged');
  if (!forged) return null;
  const genuine = Object.values(s.strips).find((x) => x.origin !== 'forged' && x.origin !== 'note' && x.telegram === forged.telegram && x.seq === forged.seq);
  if (!genuine) return null;
  return {
    stripId: forged.id,
    seq: forged.seq,
    trueTail: genuine.tail,
    forgedTail: forged.tail,
    fullCount: forged.fullCount,
    withForged: forged.fullCount - genuine.tail + forged.tail,
    where: s.discarded.includes(forged.id) ? 'discarded' : 'left',
  };
}
