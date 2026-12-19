/**
 * 《0号机房值班守则》牛皮纸夹（纯逻辑，不触碰 DOM）。
 *
 * - 页面结构：印刷条款、019 号的红笔划改与页边批注、交接签到表
 * - 条款里的数值取自引擎常量，守则与谜题永不吃书
 * - 翻页状态机：首页不能往前、末页不能往后、越界钳制
 * - 附页（WO-10A）：「试电练习台」沙盒与 019 的三张胶带草稿（逃生舱口分级提示）
 */
import { DEFAULT_FLIP_BUDGET, VALVE_STREAK } from './binaryValve';
import { BENCH_START, GATE_LABEL, readBench, type BenchState, type BenchSwitch } from './circuit';
import { DUTY_RULES } from './contradiction';
import {
  DEFAULT_OXYGEN_MS,
  resolveText,
  type Locale,
  type Skin,
  type TextKey,
  type TextParams,
} from './gameState';

// ─────────────────────────── 页面结构 ───────────────────────────

/** 印刷条款；`strike` 表示条款里 {fix} 处被红笔划掉旧字、改写新字。 */
export interface ClauseBlock {
  readonly kind: 'clause';
  readonly key: TextKey;
  readonly params?: TextParams;
  readonly strike?: { readonly old: TextKey; readonly fix: TextKey };
}

export interface SignRow {
  readonly id: string;
  readonly signIn: string;
  /** null = 签退栏空白；'smudge' = 墨迹洇开的空白（019 号）。 */
  readonly signOut: string | null | 'smudge';
  readonly isPlayer?: boolean;
}

export type RulebookBlock =
  | { readonly kind: 'title'; readonly key: TextKey }
  | { readonly kind: 'subtitle'; readonly key: TextKey }
  | { readonly kind: 'stamp'; readonly key: TextKey }
  | { readonly kind: 'heading'; readonly key: TextKey }
  | ClauseBlock
  /** 019 号的红笔手写批注。 */
  | { readonly kind: 'note'; readonly key: TextKey }
  | { readonly kind: 'signin'; readonly rows: readonly SignRow[] }
  /** 试电练习台：一只插座、两只拨钮、并脚与串接两个开关、一盏灯。 */
  | { readonly kind: 'bench' }
  /** 019 的胶带草稿：按顺序揭开的分级提示。 */
  | { readonly kind: 'slips'; readonly keys: readonly TextKey[] };

/** 胶带草稿的状态：防爆门验收通过（主门件烧毁）后才能撕，`opened` 是已撕开的张数。 */
export interface SlipsState {
  readonly unlocked: boolean;
  readonly opened: number;
}

export const SLIP_KEYS: readonly TextKey[] = ['rulebook.slips.1', 'rulebook.slips.2', 'rulebook.slips.3'];

export const SLIPS_START: SlipsState = { unlocked: false, opened: 0 };

/** 主门件烧毁后解封；已撕开的不会再贴回去。 */
export function unlockSlips(state: SlipsState, unlocked: boolean): SlipsState {
  return unlocked && !state.unlocked ? { ...state, unlocked: true } : state;
}

/** 撕开下一张；未解封或已撕完时不变。 */
export function peelSlip(state: SlipsState): SlipsState {
  if (!state.unlocked || state.opened >= SLIP_KEYS.length) return state;
  return { ...state, opened: state.opened + 1 };
}

export interface RulebookPage {
  readonly id: string;
  readonly blocks: readonly RulebookBlock[];
}

export const OXYGEN_MINUTES = Math.round(DEFAULT_OXYGEN_MS / 60000);

const dutyClauses: RulebookBlock[] = DUTY_RULES.map((r) => ({ kind: 'clause', key: r.textKey }));

/** 第一夜版守则全文。 */
export const NIGHT1_RULEBOOK: readonly RulebookPage[] = [
  {
    id: 'cover',
    blocks: [
      { kind: 'title', key: 'rulebook.cover.title' },
      { kind: 'subtitle', key: 'rulebook.cover.sub' },
      { kind: 'stamp', key: 'rulebook.cover.stamp' },
      { kind: 'note', key: 'rulebook.note.cover' },
    ],
  },
  {
    id: 'general',
    blocks: [
      { kind: 'heading', key: 'rulebook.h.general' },
      { kind: 'clause', key: 'rulebook.c01', strike: { old: 'rulebook.c01.old', fix: 'rulebook.c01.new' } },
      { kind: 'note', key: 'rulebook.note.count' },
      { kind: 'clause', key: 'rulebook.c02', params: { minutes: OXYGEN_MINUTES } },
    ],
  },
  {
    id: 'door',
    blocks: [
      { kind: 'heading', key: 'rulebook.h.door' },
      ...dutyClauses,
      { kind: 'clause', key: 'rulebook.c06' },
      { kind: 'note', key: 'rulebook.note.voice' },
    ],
  },
  {
    id: 'valve',
    blocks: [
      { kind: 'heading', key: 'rulebook.h.valve' },
      { kind: 'clause', key: 'rulebook.c07', params: { goal: VALVE_STREAK } },
      // WO-10B：面板不再印刻度，019 在页边写了两道换算例子（读一排开关 / 拿档位拨开关）
      { kind: 'note', key: 'rulebook.note.read' },
      { kind: 'note', key: 'rulebook.note.dial' },
      { kind: 'clause', key: 'rulebook.c08', params: { limit: DEFAULT_FLIP_BUDGET } },
      { kind: 'note', key: 'rulebook.note.flip' },
    ],
  },
  {
    id: 'blast',
    blocks: [
      { kind: 'heading', key: 'rulebook.h.blast' },
      { kind: 'clause', key: 'rulebook.c09' },
      { kind: 'clause', key: 'rulebook.c10' },
      { kind: 'clause', key: 'rulebook.c11' },
      { kind: 'note', key: 'rulebook.note.universal' },
      { kind: 'clause', key: 'rulebook.c12' },
    ],
  },
  {
    id: 'bench',
    blocks: [
      { kind: 'heading', key: 'rulebook.h.bench' },
      { kind: 'clause', key: 'rulebook.bench.intro' },
      { kind: 'bench' },
      { kind: 'note', key: 'rulebook.note.bench' },
    ],
  },
  {
    id: 'slips',
    blocks: [
      { kind: 'heading', key: 'rulebook.h.slips' },
      { kind: 'slips', keys: SLIP_KEYS },
    ],
  },
  {
    id: 'signin',
    blocks: [
      { kind: 'heading', key: 'rulebook.signin.title' },
      {
        kind: 'signin',
        rows: [
          { id: '017', signIn: '23:00', signOut: '06:00' },
          { id: '018', signIn: '23:00', signOut: '06:00' },
          { id: '019', signIn: '23:00', signOut: 'smudge' },
          { id: '020', signIn: '23:00', signOut: null, isPlayer: true },
        ],
      },
      { kind: 'note', key: 'rulebook.note.telegraph' },
      { kind: 'note', key: 'rulebook.note.radio' },
    ],
  },
];

// ─────────────────────────── 渲染（解析成纯文本片段） ───────────────────────────

export type Segment =
  | { readonly kind: 'text'; readonly text: string }
  /** 被红笔划掉的印刷字。 */
  | { readonly kind: 'struck'; readonly text: string }
  /** 红笔改写的新字。 */
  | { readonly kind: 'inked'; readonly text: string };

export interface RenderedSignRow {
  readonly id: string;
  readonly signIn: string;
  readonly signOut: string;
  readonly smudged: boolean;
  readonly isPlayer: boolean;
}

export interface RenderedBenchSwitch {
  readonly key: BenchSwitch;
  readonly label: string;
  readonly state: string;
  readonly on: boolean;
  /** 当前门型下这只拨钮是否起作用。 */
  readonly live: boolean;
}

export interface RenderedBench {
  readonly kind: 'bench';
  readonly gate: BenchState['gate'];
  readonly socket: string;
  readonly swap: string;
  readonly switches: readonly RenderedBenchSwitch[];
  readonly tied: boolean;
  readonly chained: boolean;
  readonly firstOn: boolean;
  readonly lampLabel: string;
  readonly lampLit: boolean;
  readonly lampText: string;
  /** 「灯：亮」整句（WO-10C：冒号随语言走）。 */
  readonly lampLine: string;
  /** 一行读数，供读屏与测试：左脚、右脚 → 门 → 灯。 */
  readonly reading: string;
  readonly hint: string | null;
}

export interface RenderedSlip {
  readonly n: number;
  /** 已撕开时是草稿内容，否则 null。 */
  readonly text: string | null;
  /** 可以撕的那一张给出按钮文字。 */
  readonly action: string | null;
  /** 还贴着、轮不到它时的说明。 */
  readonly waiting: string | null;
}

export type RenderedBlock =
  | { readonly kind: 'title' | 'subtitle' | 'stamp' | 'heading' | 'note'; readonly text: string }
  | RenderedBench
  | { readonly kind: 'slips'; readonly intro: string; readonly locked: string | null; readonly slips: readonly RenderedSlip[] }
  | { readonly kind: 'clause'; readonly segments: readonly Segment[] }
  | {
      readonly kind: 'signin';
      readonly columns: readonly [string, string, string];
      readonly playerMark: string;
      readonly rows: readonly RenderedSignRow[];
    };

export interface RenderedPage {
  readonly id: string;
  readonly blocks: readonly RenderedBlock[];
}

type Ctx = {
  readonly locale: Locale;
  readonly skin: Skin;
  /** 试电练习台当前拨钮；缺省为初始状态。 */
  readonly bench?: BenchState;
  /** 胶带草稿状态；缺省为未解封。 */
  readonly slips?: SlipsState;
};

function renderBench(bench: BenchState, ctx: Ctx): RenderedBench {
  const r = readBench(bench);
  const onOff = (v: boolean) => resolveText(v ? 'rulebook.bench.on' : 'rulebook.bench.off', ctx);
  const oneLeg = r.legs.length === 1;
  const gate = GATE_LABEL[bench.gate];
  const switches: RenderedBenchSwitch[] = [
    { key: 'left', label: resolveText('rulebook.bench.left', ctx), state: onOff(bench.left), on: bench.left, live: true },
    {
      key: 'right',
      label: resolveText('rulebook.bench.right', ctx),
      state: r.rightLive ? onOff(bench.right) : resolveText('rulebook.bench.idle', ctx),
      on: r.rightLive && bench.right,
      live: r.rightLive,
    },
    {
      key: 'tied',
      label: resolveText('rulebook.bench.tie', ctx),
      state: '',
      on: !oneLeg && bench.tied,
      live: !oneLeg,
    },
    { key: 'chained', label: resolveText('rulebook.bench.chain', ctx), state: '', on: bench.chained, live: true },
  ];
  const lampText = resolveText(r.out ? 'rulebook.bench.lit' : 'rulebook.bench.dark', ctx);
  const reading = resolveText('rulebook.bench.read', ctx, {
    left: onOff(r.legs[0] ?? false),
    right: oneLeg ? resolveText('rulebook.bench.idle', ctx) : onOff(r.legs[1] ?? false),
    gate,
    first: onOff(r.first),
    out: lampText,
  });
  return {
    kind: 'bench',
    gate: bench.gate,
    socket: resolveText('rulebook.bench.socket', ctx, { gate }),
    swap: resolveText('rulebook.bench.swap', ctx),
    switches,
    tied: !oneLeg && bench.tied,
    chained: bench.chained,
    firstOn: r.first,
    lampLabel: resolveText('rulebook.bench.lamp', ctx),
    lampLit: r.out,
    lampText,
    lampLine: resolveText('rulebook.bench.lampState', ctx, { lamp: resolveText('rulebook.bench.lamp', ctx), state: lampText }),
    reading,
    hint: oneLeg ? resolveText('rulebook.bench.oneLeg', ctx) : null,
  };
}

function renderSlips(keys: readonly TextKey[], slips: SlipsState, ctx: Ctx): RenderedBlock {
  return {
    kind: 'slips',
    intro: resolveText('rulebook.slips.intro', ctx),
    locked: slips.unlocked ? null : resolveText('rulebook.slips.locked', ctx),
    slips: keys.map((key, i) => {
      const n = i + 1;
      const open = slips.unlocked && i < slips.opened;
      const next = slips.unlocked && i === slips.opened;
      return {
        n,
        text: open ? resolveText(key, ctx) : null,
        action: next ? resolveText('rulebook.slips.peel', ctx, { n }) : null,
        waiting: slips.unlocked && i > slips.opened ? resolveText('rulebook.slips.wait', ctx, { n }) : null,
      };
    }),
  };
}

const FIX_MARK = '\u0000fix\u0000';

function renderClause(block: ClauseBlock, ctx: Ctx): Segment[] {
  if (!block.strike) return [{ kind: 'text', text: resolveText(block.key, ctx, block.params) }];
  const whole = resolveText(block.key, ctx, { ...block.params, fix: FIX_MARK });
  const [before = '', after = ''] = whole.split(FIX_MARK);
  const segments: Segment[] = [];
  if (before) segments.push({ kind: 'text', text: before });
  segments.push({ kind: 'struck', text: resolveText(block.strike.old, ctx) });
  segments.push({ kind: 'inked', text: resolveText(block.strike.fix, ctx) });
  if (after) segments.push({ kind: 'text', text: after });
  return segments;
}

export function renderBlock(block: RulebookBlock, ctx: Ctx): RenderedBlock {
  switch (block.kind) {
    case 'clause':
      return { kind: 'clause', segments: renderClause(block, ctx) };
    case 'signin':
      return {
        kind: 'signin',
        columns: [
          resolveText('rulebook.signin.id', ctx),
          resolveText('rulebook.signin.in', ctx),
          resolveText('rulebook.signin.out', ctx),
        ],
        playerMark: resolveText('rulebook.signin.you', ctx),
        rows: block.rows.map((r) => ({
          id: r.id,
          signIn: r.signIn,
          signOut: typeof r.signOut === 'string' && r.signOut !== 'smudge' ? r.signOut : '',
          smudged: r.signOut === 'smudge',
          isPlayer: r.isPlayer === true,
        })),
      };
    case 'bench':
      return renderBench(ctx.bench ?? BENCH_START, ctx);
    case 'slips':
      return renderSlips(block.keys, ctx.slips ?? SLIPS_START, ctx);
    default:
      return { kind: block.kind, text: resolveText(block.key, ctx) };
  }
}

export function renderPage(page: RulebookPage, ctx: Ctx): RenderedPage {
  return { id: page.id, blocks: page.blocks.map((b) => renderBlock(b, ctx)) };
}

/** 一页上所有玩家可见的文字（供术语扫描与测试）。 */
export function pageText(page: RenderedPage): string[] {
  const out: string[] = [];
  for (const b of page.blocks) {
    if (b.kind === 'clause') out.push(b.segments.map((s) => s.text).join(''));
    else if (b.kind === 'signin') {
      out.push(...b.columns, b.playerMark);
      for (const r of b.rows) out.push(r.id, r.signIn, r.signOut);
    } else if (b.kind === 'bench') {
      out.push(b.socket, b.swap, b.lampLabel, b.lampText, b.reading);
      for (const sw of b.switches) out.push(sw.label, sw.state);
      if (b.hint) out.push(b.hint);
    } else if (b.kind === 'slips') {
      out.push(b.intro);
      if (b.locked) out.push(b.locked);
      for (const sl of b.slips) for (const t of [sl.text, sl.action, sl.waiting]) if (t) out.push(t);
    } else out.push(b.text);
  }
  return out;
}

/** 试电练习台与胶带草稿用到、但不挂在具体块上的文本键。 */
export const BENCH_KEYS: readonly TextKey[] = [
  'rulebook.bench.socket',
  'rulebook.bench.swap',
  'rulebook.bench.left',
  'rulebook.bench.right',
  'rulebook.bench.on',
  'rulebook.bench.off',
  'rulebook.bench.idle',
  'rulebook.bench.tie',
  'rulebook.bench.chain',
  'rulebook.bench.lamp',
  'rulebook.bench.lit',
  'rulebook.bench.dark',
  'rulebook.bench.oneLeg',
  'rulebook.bench.read',
];

export const SLIPS_UI_KEYS: readonly TextKey[] = [
  'rulebook.slips.intro',
  'rulebook.slips.locked',
  'rulebook.slips.peel',
  'rulebook.slips.wait',
];

/** 本守则用到的全部文本键。 */
export function rulebookKeys(pages: readonly RulebookPage[] = NIGHT1_RULEBOOK): TextKey[] {
  const keys = new Set<TextKey>();
  for (const p of pages) {
    for (const b of p.blocks) {
      if (b.kind === 'signin') {
        (['rulebook.signin.id', 'rulebook.signin.in', 'rulebook.signin.out', 'rulebook.signin.you'] as const).forEach(
          (k) => keys.add(k),
        );
      } else if (b.kind === 'bench') {
        BENCH_KEYS.forEach((k) => keys.add(k));
      } else if (b.kind === 'slips') {
        SLIPS_UI_KEYS.forEach((k) => keys.add(k));
        b.keys.forEach((k) => keys.add(k));
      } else {
        keys.add(b.key);
        if (b.kind === 'clause' && b.strike) {
          keys.add(b.strike.old);
          keys.add(b.strike.fix);
        }
      }
    }
  }
  return [...keys];
}

// ─────────────────────────── 翻页状态机 ───────────────────────────

export interface RulebookState {
  /** 当前页，0 起。 */
  readonly page: number;
  readonly total: number;
}

export function createRulebook(total: number = NIGHT1_RULEBOOK.length): RulebookState {
  if (!(Number.isInteger(total) && total > 0)) throw new Error('守则页数必须为正整数');
  return { page: 0, total };
}

export function goToPage(state: RulebookState, page: number): RulebookState {
  const target = Number.isFinite(page) ? Math.trunc(page) : 0;
  const clamped = Math.min(state.total - 1, Math.max(0, target));
  return clamped === state.page ? state : { ...state, page: clamped };
}

export function canTurn(state: RulebookState, direction: 1 | -1): boolean {
  return direction === 1 ? state.page < state.total - 1 : state.page > 0;
}

export function turnPage(state: RulebookState, direction: 1 | -1): RulebookState {
  return canTurn(state, direction) ? goToPage(state, state.page + direction) : state;
}
