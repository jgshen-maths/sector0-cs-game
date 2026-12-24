/**
 * 第四夜《对讲机里的同事》· 收台把手引擎（WO-22）：被改过的两行、一致性推演、双真结局判定。
 *
 * B5 对讲室墙上的收台面板：四只把手（封线闸 / 隔音门 / 应急梯门 / 对讲机电源）+「执行」。
 * 守则第 5 页印着八行：真的六行 + 回声改过的两行，字体一模一样；019 的红笔（手写，回声动不了）：
 * 「我在隔音门后面。」——隔音门要开着。
 *
 * 条款表 15 句（门那句两种写法；规格 §1.8 定稿）：
 *   anchor 甲：隔音门要打开。
 *   core   六句，两两成对：封线闸 / 应急梯门「不能都拉开」「至少拉开一个」；
 *          封线闸 / 对讲机电源「拉上就关」「不拉就开」；应急梯门 / 对讲机电源「走梯就开」「开着就走梯」。
 *   door   被改的「门」那句：隔音门不许打开（两种写法，同一个意思）。
 *   clash  被改的「打架」那句：六句「都要 / 都不」的说法。
 * 每局：真的六行 = 甲 + 核心六句里的五句；被改的两行 = 门那句 + 一句打架的。
 * 合格的排版在模块加载时用同一个求值器穷举得到（`WRAPUP_LAYOUTS`，18 种），保证：
 *   ① 八行 + 红笔无解；② 划掉任意一行仍无解；③ 28 种「划两行」只有被改的那组有解；
 *   ④ 那组恰好两种拉法：「封线」（封线闸拉上、隔音门开、应急梯门关、对讲机关）与「上楼」（反过来、对讲机开）。
 *
 * 「执行」只看把手位置，对照真的六行 + 红笔：全部成立 → 交班（finale = seal / stairs）；
 * 否则按把手的实际位置归类：隔音门没开 → #BE-23；封线闸与应急梯门同进同退 → #BE-22；对讲机电源与走法对不上 → #BE-24。
 * 红笔划线只是玩家的思考工具（最多两笔、可擦），不影响执行结果。
 *
 * 规格：.duet/specs/night-04.md §1.8、§4、§8.1。本文件不含玩家可见文本，也不碰 DOM：
 * 每一行只给 ASCII 标识，句子由 UI 工单走字典。forgedLines / consistentStrikes / models / classifyHandles
 * 只给单测与复盘档案用，UI 不得据此提示玩家（不标被改的行、不亮「拉对了」）。
 */
import { createRng, type Seed } from './gameState';

// ─────────────────────────── 把手 ───────────────────────────

/** 四只把手：封线闸（拉上）、隔音门（打开）、应急梯门（打开）、对讲机电源（开着）。 */
export const HANDLES = ['seal', 'booth', 'stairs', 'radio'] as const;
export type HandleId = (typeof HANDLES)[number];
export type Handles = Readonly<Record<HandleId, boolean>>;

/** 开场：对讲机开着（019 还在里面说话），其余三只没动。 */
export const HANDLES_START: Handles = { seal: false, booth: false, stairs: false, radio: true };

/** 019 的红笔「我在隔音门后面。」：隔音门要开着（手写，不可划掉）。 */
export function redPenFact(h: Handles): boolean {
  return h.booth;
}

/** 两种拉法（双真结局）。 */
export type Finale = 'seal' | 'stairs';
export const FINALES: Readonly<Record<Finale, Handles>> = {
  seal: { seal: true, booth: true, stairs: false, radio: false },
  stairs: { seal: false, booth: true, stairs: true, radio: true },
};

// ─────────────────────────── 条款表 ───────────────────────────

export type RuleLineKind = 'anchor' | 'core' | 'door' | 'clash';

export interface RuleLine {
  /** ASCII 标识；字典键由 UI 工单定（建议 `n4.line.<id>`）。 */
  readonly id: string;
  readonly kind: RuleLineKind;
  readonly holds: (h: Handles) => boolean;
}

function line(id: string, kind: RuleLineKind, holds: (h: Handles) => boolean): RuleLine {
  return { id, kind, holds };
}

/** 甲：隔音门要打开。 */
export const ANCHOR_LINE: RuleLine = line('boothOpen', 'anchor', (h) => h.booth);

/** 核心六句（真的那几行从这里取五句）。 */
export const CORE_LINES: readonly RuleLine[] = [
  // 封线闸和应急梯门，不能都拉开。
  line('notBothSealStairs', 'core', (h) => !(h.seal && h.stairs)),
  // 封线闸和应急梯门，至少拉开一个。
  line('eitherSealStairs', 'core', (h) => h.seal || h.stairs),
  // 封线闸拉上时，对讲机电源要关掉。
  line('sealRadioOff', 'core', (h) => !h.seal || !h.radio),
  // 封线闸不拉时，对讲机电源要开着。
  line('noSealRadioOn', 'core', (h) => h.seal || h.radio),
  // 走应急梯时，对讲机电源要开着。
  line('stairsRadioOn', 'core', (h) => !h.stairs || h.radio),
  // 对讲机电源开着时，应急梯门要打开。
  line('radioStairsOpen', 'core', (h) => !h.radio || h.stairs),
];

/** 被改的「门」那句（两种写法，同一个意思）。 */
export const DOOR_LINES: readonly RuleLine[] = [
  // 隔音门不许打开。
  line('boothShut', 'door', (h) => !h.booth),
  // 隔音门要一直锁着。
  line('boothLocked', 'door', (h) => !h.booth),
];

/** 被改的「打架」那句（六句候选，每种排版只有其中三句合格）。 */
export const CLASH_LINES: readonly RuleLine[] = [
  // 封线闸和应急梯门，都要拉开。
  line('bothSealStairs', 'clash', (h) => h.seal && h.stairs),
  // 封线闸和应急梯门，都不许动。
  line('neitherSealStairs', 'clash', (h) => !h.seal && !h.stairs),
  // 封线闸拉上，对讲机电源也要开着。
  line('sealWithRadio', 'clash', (h) => h.seal && h.radio),
  // 走应急梯，对讲机电源要关掉。
  line('stairsNoRadio', 'clash', (h) => h.stairs && !h.radio),
  // 封线闸不拉，对讲机电源也要关掉。
  line('noSealNoRadio', 'clash', (h) => !h.seal && !h.radio),
  // 应急梯门关着，对讲机电源要开着。
  line('radioNoStairs', 'clash', (h) => !h.stairs && h.radio),
];

/** 全部 15 句。 */
export const RULE_LINES: readonly RuleLine[] = [ANCHOR_LINE, ...CORE_LINES, ...DOOR_LINES, ...CLASH_LINES];
export type RuleLineId = string;

const LINE_BY_ID: ReadonlyMap<string, RuleLine> = new Map(RULE_LINES.map((l) => [l.id, l]));

export function ruleLine(id: RuleLineId): RuleLine {
  const found = LINE_BY_ID.get(id);
  if (!found) throw new Error(`unknown rule line ${id}`);
  return found;
}

// ─────────────────────────── 推演（纯函数） ───────────────────────────

/** 16 种拉法（按 seal, booth, stairs, radio 的二进制顺序）。 */
export const ALL_HANDLES: readonly Handles[] = Array.from({ length: 16 }, (_, m) => ({
  seal: (m & 8) !== 0,
  booth: (m & 4) !== 0,
  stairs: (m & 2) !== 0,
  radio: (m & 1) !== 0,
}));

export function sameHandles(a: Handles, b: Handles): boolean {
  return HANDLES.every((k) => a[k] === b[k]);
}

/** 这些行（加上 019 的红笔）在这种拉法下是不是全部成立。 */
export function satisfies(lines: readonly RuleLineId[], h: Handles): boolean {
  return redPenFact(h) && lines.every((id) => ruleLine(id).holds(h));
}

/** 这些行（加上红笔）全部成立的拉法。 */
export function models(lines: readonly RuleLineId[]): Handles[] {
  return ALL_HANDLES.filter((h) => satisfies(lines, h));
}

/** 在印的这几行里划掉哪两行（下标对，升序），剩下的能同时成立。 */
export function consistentStrikes(lines: readonly RuleLineId[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < lines.length; i += 1) {
    for (let j = i + 1; j < lines.length; j += 1) {
      const rest = lines.filter((_, k) => k !== i && k !== j);
      if (models(rest).length > 0) out.push([i, j]);
    }
  }
  return out;
}

/** 一句被改的行够不够「狠」：真的那几行哪怕少了任意一行，它也和剩下的（加红笔）合不上。 */
export function isRobustForgery(forged: RuleLineId, truth: readonly RuleLineId[]): boolean {
  return truth.every((_, i) => models([forged, ...truth.filter((__, k) => k !== i)]).length === 0);
}

// ─────────────────────────── 排版（加载时穷举） ───────────────────────────

export interface WrapUpLayout {
  /** 核心六句里没印出来的那一句。 */
  readonly dropped: RuleLineId;
  /** 被改的「打架」那句。 */
  readonly clash: RuleLineId;
  /** 真的六行（甲 + 核心五句）。 */
  readonly truth: readonly RuleLineId[];
}

function sameModelSet(found: readonly Handles[], want: readonly Handles[]): boolean {
  return found.length === want.length && want.every((w) => found.some((f) => sameHandles(f, w)));
}

const FINALE_LIST: readonly Handles[] = [FINALES.seal, FINALES.stairs];

function buildLayouts(): WrapUpLayout[] {
  const out: WrapUpLayout[] = [];
  for (const dropped of CORE_LINES) {
    const truth = [ANCHOR_LINE.id, ...CORE_LINES.filter((l) => l !== dropped).map((l) => l.id)];
    if (!sameModelSet(models(truth), FINALE_LIST)) continue;
    // 门那句：红笔之下永远不成立
    if (!DOOR_LINES.every((d) => isRobustForgery(d.id, truth))) continue;
    for (const clash of CLASH_LINES) {
      if (!isRobustForgery(clash.id, truth)) continue;
      out.push({ dropped: dropped.id, clash: clash.id, truth });
    }
  }
  return out;
}

/** 全部合格的排版（规格 §1.8：18 种）。 */
export const WRAPUP_LAYOUTS: readonly WrapUpLayout[] = buildLayouts();

// ─────────────────────────── 结局 ───────────────────────────

/**
 * 「执行」出事的故障（按把手位置归类）：
 * - boothShut：隔音门没开，019 被留在里面（→ #BE-23 照改过的做）；
 * - rulesFight：封线闸与应急梯门同进同退，都拉开或都不拉（→ #BE-22 守则打架）；
 * - ruleMissed：对讲机电源和走法对不上（→ #BE-24 漏了一条）。
 */
export type WrapUpFault = 'boothShut' | 'rulesFight' | 'ruleMissed';
export type WrapUpEndingId = 'BE-22' | 'BE-23' | 'BE-24';
export const WRAPUP_ENDING_IDS: readonly WrapUpEndingId[] = ['BE-22', 'BE-23', 'BE-24'];
export const WRAPUP_FAULT_ENDING: Readonly<Record<WrapUpFault, WrapUpEndingId>> = {
  boothShut: 'BE-23',
  rulesFight: 'BE-22',
  ruleMissed: 'BE-24',
};

/** 出事的细节（给演出与复盘档案）。 */
export type WrapUpDetail = 'boothShut' | 'both' | 'neither' | 'sealRadioOn' | 'stairsRadioOff';

export type HandleVerdict =
  | { readonly ok: true; readonly finale: Finale }
  | { readonly ok: false; readonly fault: WrapUpFault; readonly detail: WrapUpDetail };

/** 按把手位置判：两种拉法之一 → 交班；否则归入三类之一（先后：隔音门 → 封线闸与应急梯门 → 对讲机电源）。 */
export function classifyHandles(h: Handles): HandleVerdict {
  if (sameHandles(h, FINALES.seal)) return { ok: true, finale: 'seal' };
  if (sameHandles(h, FINALES.stairs)) return { ok: true, finale: 'stairs' };
  if (!h.booth) return { ok: false, fault: 'boothShut', detail: 'boothShut' };
  if (h.seal === h.stairs) return { ok: false, fault: 'rulesFight', detail: h.seal ? 'both' : 'neither' };
  return { ok: false, fault: 'ruleMissed', detail: h.seal ? 'sealRadioOn' : 'stairsRadioOff' };
}

// ─────────────────────────── 状态 ───────────────────────────

/** 红笔最多划几行（守则第十条：它改了其中两行）。 */
export const STRIKE_LIMIT = 2;

/** 只给提示、不出事：outOfRange 不是一行 / 不是一只把手；strikeLimit 已经划了两行；notWorking 出事期间或交班后。 */
export type WrapUpNotice = 'outOfRange' | 'strikeLimit' | 'notWorking';
export type WrapUpStatus = 'open' | 'fault' | 'done';

export interface WrapUpStats {
  /** 按过几次「执行」（倒带不清）。 */
  readonly executions: number;
  /** 出过的事（按先后）。 */
  readonly faults: readonly WrapUpFault[];
  /** 红笔一共落过几笔（含擦掉的）。 */
  readonly strokes: number;
}

export interface WrapUpState {
  readonly seed: Seed;
  /** 本局排版在 WRAPUP_LAYOUTS 里的下标。 */
  readonly layout: number;
  /** 本局印的「门」那句用哪种写法。 */
  readonly door: RuleLineId;
  /** 第 5 页印的八行（按页上的先后）。 */
  readonly lines: readonly RuleLineId[];
  readonly handles: Handles;
  /** 红笔划掉的行（八行的下标，升序）。 */
  readonly struck: readonly number[];
  readonly status: WrapUpStatus;
  readonly fault: WrapUpFault | null;
  readonly detail: WrapUpDetail | null;
  readonly finale: Finale | null;
  readonly notice: WrapUpNotice | null;
  readonly stats: WrapUpStats;
}

function shuffle<T>(rng: () => number, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function createWrapUp(seed: Seed): WrapUpState {
  const rng = createRng(`${seed}|wrapUp`);
  const layout = Math.floor(rng() * WRAPUP_LAYOUTS.length);
  const chosen = WRAPUP_LAYOUTS[layout]!;
  const door = DOOR_LINES[Math.floor(rng() * DOOR_LINES.length)]!.id;
  const lines = shuffle(rng, [...chosen.truth, door, chosen.clash]);
  return {
    seed,
    layout,
    door,
    lines,
    handles: HANDLES_START,
    struck: [],
    status: 'open',
    fault: null,
    detail: null,
    finale: null,
    notice: null,
    stats: { executions: 0, faults: [], strokes: 0 },
  };
}

function notice(s: WrapUpState, n: WrapUpNotice): WrapUpState {
  return s.notice === n ? s : { ...s, notice: n };
}

function isHandle(h: string): h is HandleId {
  return (HANDLES as readonly string[]).includes(h);
}

/** 扳一只把手到指定位置。 */
export function setHandle(s: WrapUpState, h: HandleId, on: boolean): WrapUpState {
  if (s.status !== 'open') return notice(s, 'notWorking');
  if (!isHandle(h)) return notice(s, 'outOfRange');
  if (s.handles[h] === on) return s.notice ? { ...s, notice: null } : s;
  return { ...s, handles: { ...s.handles, [h]: on }, notice: null };
}

/** 扳一下把手（换到另一头）。 */
export function toggleHandle(s: WrapUpState, h: HandleId): WrapUpState {
  if (!isHandle(h)) return notice(s, 'outOfRange');
  return setHandle(s, h, !s.handles[h]);
}

/** 红笔划掉 / 擦掉第 index 行（思考工具，不判对错）。 */
export function strikeLine(s: WrapUpState, index: number): WrapUpState {
  if (s.status !== 'open') return notice(s, 'notWorking');
  if (!Number.isInteger(index) || index < 0 || index >= s.lines.length) return notice(s, 'outOfRange');
  const strokes = s.stats.strokes + 1;
  if (s.struck.includes(index)) {
    return { ...s, struck: s.struck.filter((i) => i !== index), notice: null, stats: { ...s.stats, strokes } };
  }
  if (s.struck.length >= STRIKE_LIMIT) return notice(s, 'strikeLimit');
  const struck = [...s.struck, index].sort((a, b) => a - b);
  return { ...s, struck, notice: null, stats: { ...s.stats, strokes } };
}

/** 按「执行」：只看把手位置。 */
export function executeWrapUp(s: WrapUpState): WrapUpState {
  if (s.status !== 'open') return notice(s, 'notWorking');
  const executions = s.stats.executions + 1;
  const verdict = classifyHandles(s.handles);
  // 两种判法必须一致：真的六行 + 红笔全部成立 ⇔ 两种拉法之一（加载时已穷举保证，这里再守一道）
  if (verdict.ok !== satisfies(trueLines(s), s.handles)) throw new Error('wrap-up layout out of sync');
  if (verdict.ok) {
    return { ...s, status: 'done', finale: verdict.finale, notice: null, stats: { ...s.stats, executions } };
  }
  return {
    ...s,
    status: 'fault',
    fault: verdict.fault,
    detail: verdict.detail,
    notice: null,
    stats: { ...s.stats, executions, faults: [...s.stats.faults, verdict.fault] },
  };
}

/** 倒带：只清故障，把手与红笔原样保留（推演是玩家自己的进度）。 */
export function rewindWrapUp(s: WrapUpState): WrapUpState {
  if (s.status !== 'fault') return s;
  return { ...s, status: 'open', fault: null, detail: null, notice: null };
}

// ─────────────────────────── 查询 ───────────────────────────

export function wrapUpLayout(s: WrapUpState): WrapUpLayout {
  return WRAPUP_LAYOUTS[s.layout]!;
}

/** 本局真的六行（按页上的先后）。 */
export function trueLines(s: WrapUpState): RuleLineId[] {
  const truth = new Set(wrapUpLayout(s).truth);
  return s.lines.filter((id) => truth.has(id));
}

/** 本局被改的两行在八行里的下标（升序）。只给单测与复盘档案。 */
export function forgedLines(s: WrapUpState): [number, number] {
  const forged = [s.door, wrapUpLayout(s).clash];
  const idx = s.lines.map((id, i) => (forged.includes(id) ? i : -1)).filter((i) => i >= 0);
  return [idx[0]!, idx[1]!];
}

export function wrapUpEnding(s: WrapUpState): WrapUpEndingId | null {
  return s.status === 'fault' && s.fault ? WRAPUP_FAULT_ENDING[s.fault] : null;
}

export function wrapUpFinale(s: WrapUpState): Finale | null {
  return s.status === 'done' ? s.finale : null;
}
