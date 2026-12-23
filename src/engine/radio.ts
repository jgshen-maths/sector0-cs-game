/**
 * 第四夜《对讲机里的同事》· 对讲机引擎（WO-21）：老办法、那句话、拆穿回声、互认。
 *
 * B5 对讲室：双频道对讲机的两路都是 019 的声音，一路是 019，另一路是「回声」。
 * 回声只会学、不会算：它把听见 019 说过的上一个数原样再说一遍（第一问之前只听过开场那句「零一九」）。
 *
 * 玩家的活：
 *   1. 用拨号盘（外圈 0–9，内圈 10 个方框字）对出第三份最后一组的格数：019 的纸条都以工号 0 1 9 开头；
 *   2. 报一个数 n（ask）：019 回 (n + 格数) mod 10，回声复读上一个数，必错；
 *   3. 指着回声报错的那一句拆穿它（accuse）；
 *   4. 019 反过来问你一个今晚没问过的数 m，用同一个格数回他（reply），接通。
 * 守则：同一个数只问一次（askedTwice → #BE-20）；拆穿之前谁问你数都不许回、回错 019 的数（→ #BE-19）；
 *       凭据只认报错的数，听不清的不算（falseAccusation → #BE-21）。
 *
 * 规格：.duet/specs/night-04.md §1.2–1.7、§4、§8。本文件不含玩家可见文本，也不碰 DOM：
 * 方框字只给 g0–g9 标识，台词只给 kind，文本与字形由 UI 工单走字典与 SVG。
 * expectedAnswer / echoChannel / isCopy / readGroup 只给单测与复盘档案用，UI 不得据此提示玩家
 * （不亮「拨对了」、不标「这两条波形一样」、不标哪一路是回声）。
 * 收台把手（#BE-22～#BE-24）与整夜状态机由 WO-22 接上。
 */
import { createRng, type Seed } from './gameState';

/** 拨号盘：外圈 10 个数，内圈 10 个方框字。 */
export const DIAL_SIZE = 10;
export const GLYPHS = ['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9'] as const;
export type GlyphId = (typeof GLYPHS)[number];

/** 019 的工号：他的每张纸条都以它开头。 */
export const SIGNATURE: readonly number[] = [0, 1, 9];
/** 第三份最后一组的原文：019，写给 20 号（020）。 */
export const BOX_PLAIN: readonly number[] = [0, 1, 9, 2, 0];
/** 守则第 4 页的固定示意：018 留给 019 的纸条，018 的格数是 3（不是今晚的格数）。 */
export const RULEBOOK_EXAMPLE = {
  plain: [0, 1, 8, 1, 9] as readonly number[],
  turn: 3,
  glyphs: [3, 4, 1, 4, 2] as readonly number[],
} as const;
/** 019 的格数从这里取（不取 0，也不取示意用的 3）。 */
export const TURN_CHOICES: readonly number[] = [1, 2, 4, 5, 6, 7, 8, 9];

/** 一晚最多问几个数（守则第五条）。 */
export const ASK_LIMIT = 5;

export const CHANNELS = ['ch1', 'ch2'] as const;
export type ChannelId = (typeof CHANNELS)[number];

/**
 * 出事的故障：
 * - answeredEarly：拆穿之前，有人问着你数时按了「回」（第七条）；
 * - wrongCountersign：拆穿之后，019 问你的数回错了（第八、九条）；
 * - askedTwice：问了今晚问过的数（第四条）；
 * - falseAccusation：凭据不成立——指着 019 那一路，或指着听不清的那一句（第六条）。
 */
export type RadioFault = 'answeredEarly' | 'wrongCountersign' | 'askedTwice' | 'falseAccusation';

/** 只给提示、不出事的拒绝。 */
export type RadioNotice =
  | 'notListening'
  | 'outOfRange'
  | 'noAsksLeft'
  | 'noSuchRound'
  | 'alreadyExposed'
  | 'nothingToAnswer';

export type RadioStatus = 'listening' | 'fault' | 'linked';

export type RadioEndingId = 'BE-19' | 'BE-20' | 'BE-21';
export const RADIO_ENDING_IDS: readonly RadioEndingId[] = ['BE-19', 'BE-20', 'BE-21'];

/** 故障码 → 结局编号（与 hub.NIGHT_ENDINGS['night-4'] 对齐；其余三个由 WO-22 接上）。 */
export const RADIO_FAULT_ENDING: Readonly<Record<RadioFault, RadioEndingId>> = {
  answeredEarly: 'BE-19',
  wrongCountersign: 'BE-19',
  askedTwice: 'BE-20',
  falseAccusation: 'BE-21',
};

/**
 * 对讲机里的一句话。
 * - opening：开场「我是 019。问我那句话。」（两路同一条波形）
 * - answer：回一个数；static：这一句被静电吃掉，听不清（第一问必有一路）
 * - askAgain：回声「刚才断了。你把刚才那个数再问一遍。」
 * - answerMe：回声「你先回我一个数，证明你是 020：p。」
 * - challenge：019「轮到我问你了：m。」；linked：019「是我。你对出来了。」
 */
export type UtteranceKind = 'opening' | 'answer' | 'static' | 'askAgain' | 'answerMe' | 'challenge' | 'linked';

export interface Utterance {
  readonly id: string;
  readonly channel: ChannelId;
  /** 谁说的（只给单测与复盘档案；UI 不得据此标出回声）。 */
  readonly speaker: 'real' | 'echo';
  readonly kind: UtteranceKind;
  /** 第几问（从 0 起）；不属于某一问的为 null。 */
  readonly round: number | null;
  /** 这句里的数（answer / answerMe / challenge）；否则为 null。 */
  readonly digit: number | null;
  /** 波形的来源：复读的句子沿用原句的 clip；听不清的为 null。 */
  readonly clip: string | null;
}

export interface Answer {
  /** 玩家听到的数；被静电吃掉为 null。 */
  readonly digit: number | null;
  readonly clip: string | null;
  readonly utterance: string;
}

export interface Round {
  /** 玩家报的数。 */
  readonly n: number;
  readonly answers: Readonly<Record<ChannelId, Answer>>;
}

export interface RadioStats {
  /** 今晚一共问过几个数（倒带不清）。 */
  readonly asks: number;
  /** 拆穿成立几次。 */
  readonly exposures: number;
  /** 按过几次「回」。 */
  readonly replies: number;
  /** 出过的事（按先后）。 */
  readonly faults: readonly RadioFault[];
}

export interface RadioState {
  readonly seed: Seed;
  /** 019 的格数（纸上的，整夜不变）。 */
  readonly turn: number;
  /** 拨号盘内圈拨了几格（玩家的工具，引擎不判对错）。 */
  readonly ring: number;
  /** 哪一路是 019。 */
  readonly real: ChannelId;
  readonly rounds: readonly Round[];
  readonly log: readonly Utterance[];
  /** 被拆穿的那一路（只剩沙沙声）。 */
  readonly exposed: ChannelId | null;
  /** 有人问着你的数（回声的 p 或 019 的 m）；没人问为 null。 */
  readonly pending: number | null;
  /** 019 问你的数 m（拆穿之后才有）。 */
  readonly challenge: number | null;
  readonly status: RadioStatus;
  readonly fault: RadioFault | null;
  readonly notice: RadioNotice | null;
  /** 倒带次数（决定对话重来后的分配）。 */
  readonly rewinds: number;
  readonly stats: RadioStats;
  /** 第一问被静电吃掉的那一路。 */
  readonly garbled: ChannelId;
  /** 019 说出口的数（按先后，含玩家听不清的），回声复读用。 */
  readonly realSaid: readonly { readonly digit: number; readonly clip: string }[];
  /** 019 开场那句的 clip（回声第一问从里面剪「零 / 一 / 九」）。 */
  readonly openingClip: string;
  readonly serial: number;
}

// ─────────────────────────── 老办法（纯函数） ───────────────────────────

function mod(n: number): number {
  return ((n % DIAL_SIZE) + DIAL_SIZE) % DIAL_SIZE;
}

function isDigit(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n < DIAL_SIZE;
}

/** 用格数 turn 写一个数：内圈拨 turn 格后，数 d 对着的方框字（下标）。 */
export function encodeDigit(d: number, turn: number): number {
  return mod(d + turn);
}

/** 内圈拨了 ring 格时，方框字（下标）对着的数。 */
export function readGlyph(glyph: number, ring: number): number {
  return mod(glyph - ring);
}

export function readGroup(glyphs: readonly number[], ring: number): number[] {
  return glyphs.map((g) => readGlyph(g, ring));
}

/** 第三份最后一组：019 用他的格数写的 0 1 9 2 0。 */
export function boxGroup(turn: number): number[] {
  return BOX_PLAIN.map((d) => encodeDigit(d, turn));
}

/** 那句话：报 n，知道格数的人回 (n + turn) mod 10。 */
export function expectedAnswer(n: number, turn: number): number {
  return mod(n + turn);
}

/** 一条波形（UI 画录音条用）：只由（种子, clip）决定，同一个 clip 一模一样。 */
export function waveShape(seed: Seed, clip: string, points = 24): number[] {
  const rng = createRng(`${seed}|radio|wave|${clip}`);
  return Array.from({ length: points }, () => Math.round((0.15 + rng() * 0.85) * 100) / 100);
}

// ─────────────────────────── 查询 ───────────────────────────

export function otherChannel(ch: ChannelId): ChannelId {
  return ch === 'ch1' ? 'ch2' : 'ch1';
}

/** 回声在哪一路（只给单测与复盘档案）。 */
export function echoChannel(s: RadioState): ChannelId {
  return otherChannel(s.real);
}

export function askedNumbers(s: RadioState): number[] {
  return s.rounds.map((r) => r.n);
}

export function asksLeft(s: RadioState): number {
  return Math.max(0, ASK_LIMIT - s.rounds.length);
}

/** 这一句的波形和更早的某一句一模一样（只给单测与复盘档案）。 */
export function isCopy(s: RadioState, utteranceId: string): boolean {
  const index = s.log.findIndex((u) => u.id === utteranceId);
  if (index < 0) return false;
  const clip = s.log[index]!.clip;
  if (clip === null) return false;
  return s.log.slice(0, index).some((u) => u.clip === clip);
}

export function isRadioLinked(s: RadioState): boolean {
  return s.status === 'linked';
}

export function radioEnding(s: RadioState): RadioEndingId | null {
  return s.fault ? RADIO_FAULT_ENDING[s.fault] : null;
}

// ─────────────────────────── 开局与对话 ───────────────────────────

function conversationRng(seed: Seed, rewinds: number, part: string): () => number {
  return createRng(`${seed}|radio|${rewinds}|${part}`);
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)]!;
}

function utter(
  s: RadioState,
  fields: Omit<Utterance, 'id' | 'clip'> & { clip?: string | null },
): { state: RadioState; utterance: Utterance } {
  const serial = s.serial + 1;
  const utterance: Utterance = { ...fields, id: `u${serial}`, clip: fields.clip === undefined ? `v${serial}` : fields.clip };
  return { state: { ...s, serial, log: [...s.log, utterance] }, utterance };
}

/** 对讲机刚亮：两路同时说开场那句，同一条波形。 */
function startConversation(base: RadioState, rewinds: number): RadioState {
  const rng = conversationRng(base.seed, rewinds, 'start');
  const real = pick(rng, CHANNELS);
  const garbled = pick(rng, CHANNELS);
  let s: RadioState = {
    ...base,
    real,
    garbled,
    rewinds,
    rounds: [],
    log: [],
    exposed: null,
    pending: null,
    challenge: null,
    status: 'listening',
    fault: null,
    notice: null,
    realSaid: [],
  };
  const first = utter(s, { channel: real, speaker: 'real', kind: 'opening', round: null, digit: null });
  s = first.state;
  const copy = utter(s, { channel: otherChannel(real), speaker: 'echo', kind: 'opening', round: null, digit: null, clip: first.utterance.clip });
  return { ...copy.state, openingClip: first.utterance.clip! };
}

export function createRadio(seed: Seed): RadioState {
  const turn = pick(createRng(`${seed}|radio|turn`), TURN_CHOICES);
  const base: RadioState = {
    seed,
    turn,
    ring: 0,
    real: 'ch1',
    rounds: [],
    log: [],
    exposed: null,
    pending: null,
    challenge: null,
    status: 'listening',
    fault: null,
    notice: null,
    rewinds: 0,
    stats: { asks: 0, exposures: 0, replies: 0, faults: [] },
    garbled: 'ch1',
    realSaid: [],
    openingClip: '',
    serial: 0,
  };
  return startConversation(base, 0);
}

// ─────────────────────────── 动作 ───────────────────────────

function notice(s: RadioState, n: RadioNotice): RadioState {
  return s.notice === n ? s : { ...s, notice: n };
}

function fault(s: RadioState, f: RadioFault): RadioState {
  return { ...s, status: 'fault', fault: f, notice: null, stats: { ...s.stats, faults: [...s.stats.faults, f] } };
}

/** 转动内圈（工具：引擎不判断转对没有）。 */
export function turnRing(s: RadioState, delta: number): RadioState {
  if (!Number.isInteger(delta)) return notice(s, 'outOfRange');
  return { ...s, ring: mod(s.ring + delta), notice: null };
}

/** 回声这一问说的数：第一问从 019 开场的 0 / 1 / 9 里挑一个，之后复读 019 上一问的数——一定是错的。 */
function echoDigit(s: RadioState, correct: number): { digit: number; clip: string } {
  const last = s.realSaid[s.realSaid.length - 1];
  if (last) return last;
  const options = SIGNATURE.filter((d) => d !== correct);
  const rng = conversationRng(s.seed, s.rewinds, 'echo-first');
  return { digit: pick(rng, options), clip: s.openingClip };
}

/** 报一个数（那句话）。 */
export function ask(s: RadioState, n: number): RadioState {
  if (s.status !== 'listening') return notice(s, 'notListening');
  if (s.exposed) return notice(s, 'alreadyExposed');
  if (!isDigit(n)) return notice(s, 'outOfRange');
  if (s.rounds.length >= ASK_LIMIT) return notice(s, 'noAsksLeft');
  if (s.rounds.some((r) => r.n === n)) return fault({ ...s, stats: { ...s.stats, asks: s.stats.asks + 1 } }, 'askedTwice');

  const round = s.rounds.length;
  const correct = expectedAnswer(n, s.turn);
  const echo = echoDigit(s, correct);
  const echoCh = echoChannel(s);
  const garble = round === 0 ? s.garbled : null;

  let next: RadioState = { ...s, notice: null, stats: { ...s.stats, asks: s.stats.asks + 1 } };
  const realHeard = garble === s.real;
  const r = utter(next, {
    channel: s.real,
    speaker: 'real',
    kind: realHeard ? 'static' : 'answer',
    round,
    digit: realHeard ? null : correct,
    clip: realHeard ? null : undefined,
  });
  next = r.state;
  // 019 每次都现算、波形从不重样；他说出口的数回声都听得见（哪怕玩家这边被静电吃掉）
  const realClip = r.utterance.clip ?? `v${next.serial}-heard`;
  const echoHeard = garble === echoCh;
  const e = utter(next, {
    channel: echoCh,
    speaker: 'echo',
    kind: echoHeard ? 'static' : 'answer',
    round,
    digit: echoHeard ? null : echo.digit,
    clip: echoHeard ? null : echo.clip,
  });
  next = e.state;

  const answers = {
    [s.real]: { digit: r.utterance.digit, clip: r.utterance.clip, utterance: r.utterance.id },
    [echoCh]: { digit: e.utterance.digit, clip: e.utterance.clip, utterance: e.utterance.id },
  } as Record<ChannelId, Answer>;
  next = {
    ...next,
    rounds: [...next.rounds, { n, answers }],
    realSaid: [...next.realSaid, { digit: correct, clip: realClip }],
  };

  // 回声的催促：第一问之后催你再问一遍，并且每一问之后都先问你一个数
  if (round === 0) {
    next = utter(next, { channel: echoCh, speaker: 'echo', kind: 'askAgain', round, digit: null }).state;
  }
  const pleas = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => d !== s.pending);
  const p = pick(conversationRng(s.seed, s.rewinds, `plea|${round}`), pleas);
  next = utter(next, { channel: echoCh, speaker: 'echo', kind: 'answerMe', round, digit: p }).state;
  return { ...next, pending: p };
}

/** 019 出的数：今晚没问过的，且尽量和上一次不同。 */
function chooseChallenge(s: RadioState, avoid: number | null): number {
  const asked = new Set(askedNumbers(s));
  const fresh = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !asked.has(d));
  const pool = fresh.length > 1 && avoid !== null ? fresh.filter((d) => d !== avoid) : fresh;
  const rng = conversationRng(s.seed, s.rewinds, `challenge|${s.stats.faults.length}`);
  return pick(rng, pool);
}

function askPlayer(s: RadioState, m: number): RadioState {
  const said = utter(s, { channel: s.real, speaker: 'real', kind: 'challenge', round: null, digit: m });
  return { ...said.state, challenge: m, pending: m };
}

/** 拆穿：指着第 round 问里 channel 那一路的回答。凭据要是一个数，并且报错了。 */
export function accuse(s: RadioState, channel: ChannelId, round: number): RadioState {
  if (s.status !== 'listening') return notice(s, 'notListening');
  if (s.exposed) return notice(s, 'alreadyExposed');
  if (!CHANNELS.includes(channel)) return notice(s, 'outOfRange');
  const entry = Number.isInteger(round) ? s.rounds[round] : undefined;
  if (!entry) return notice(s, 'noSuchRound');
  const answer = entry.answers[channel];
  const wrong = answer.digit !== null && answer.digit !== expectedAnswer(entry.n, s.turn);
  if (!wrong) return fault(s, 'falseAccusation');
  const exposed: RadioState = {
    ...s,
    exposed: channel,
    notice: null,
    pending: null,
    stats: { ...s.stats, exposures: s.stats.exposures + 1 },
  };
  return askPlayer(exposed, chooseChallenge(exposed, null));
}

/** 回一个数。 */
export function reply(s: RadioState, digit: number): RadioState {
  if (s.status !== 'listening') return notice(s, 'notListening');
  if (!isDigit(digit)) return notice(s, 'outOfRange');
  if (!s.exposed) {
    if (s.pending === null) return notice(s, 'nothingToAnswer');
    return fault({ ...s, stats: { ...s.stats, replies: s.stats.replies + 1 } }, 'answeredEarly');
  }
  const counted: RadioState = { ...s, stats: { ...s.stats, replies: s.stats.replies + 1 } };
  if (s.challenge === null || digit !== expectedAnswer(s.challenge, s.turn)) return fault(counted, 'wrongCountersign');
  const done = utter(counted, { channel: s.real, speaker: 'real', kind: 'linked', round: null, digit: null });
  return { ...done.state, status: 'linked', pending: null, notice: null };
}

/**
 * 倒带（规格 §4）：
 * - 拆穿之后回错 019 的数：拆穿保留，019 换一个没问过的数重新问；
 * - 其余三种：这段对话重来，两路重新分配，问过的数清空；格数与拨号盘不变。
 */
export function rewindRadio(s: RadioState): RadioState {
  if (s.status !== 'fault' || !s.fault) return s;
  if (s.fault === 'wrongCountersign' && s.exposed) {
    const cleared: RadioState = { ...s, status: 'listening', fault: null, notice: null, rewinds: s.rewinds + 1 };
    return askPlayer(cleared, chooseChallenge(cleared, s.challenge));
  }
  return startConversation(s, s.rewinds + 1);
}
