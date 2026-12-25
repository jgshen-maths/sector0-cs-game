/**
 * 《0号机房值班守则》牛皮纸夹（纯逻辑，不触碰 DOM）。
 *
 * - 页面结构：印刷条款、019 号的红笔划改与页边批注、交接签到表
 * - 条款里的数值取自引擎常量，守则与谜题永不吃书
 * - 翻页状态机：首页不能往前、末页不能往后、越界钳制
 * - 附页（WO-10A）：「试电练习台」沙盒与 019 的三张胶带草稿（逃生舱口分级提示）
 * - 第二夜《夜班巡检守则 #02》（WO-11）：6 页，019 的手绘示意，末页巡检登记表的本班一行随现场填写
 * - 第三夜《机房通讯守则 #03》（WO-18）：6 页，019 手绘的孔格（一横一竖交叉），末页收报登记表的本班一行随现场填写
 * - 第四夜《对讲室守则 #04》（WO-24）：6 页，第 4 页 018 留给 019 的纸条（五个方框字），第 5 页印今晚的八行
 *   （按 `wrap.lines` 的先后，同一种块、同一种字；红笔划线只是玩家的思考工具，这里不判真假），
 *   末页对讲登记表的本班一行随现场填写
 */
import { DEFAULT_FLIP_BUDGET, VALVE_STREAK } from './binaryValve';
import { BENCH_START, GATE_LABEL, readBench, type BenchState, type BenchSwitch } from './circuit';
import { DUTY_RULES } from './contradiction';
import { NIGHT2_COOLING_MS, NIGHT2_PROBE_BUDGET } from './night2';
import { POWER_CAPACITY } from './night3';
import { ASK_LIMIT, RULEBOOK_EXAMPLE } from './radio';
import { RULE_LINES } from './wrapUp';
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

/** 巡检登记表的一行（第二夜，WO-11）。 */
export interface PatrolRow {
  readonly id: string;
  /** 下钳次数；本班一行取现场。 */
  readonly probes: number | null;
  readonly seals: number | null;
  /** null = 签退栏空白；'torn' = 墨迹被划破的「——」（019 号）。 */
  readonly signOut: string | null | 'torn';
  readonly isPlayer?: boolean;
}

/** 收报登记表的一行（第三夜，WO-18）。 */
export interface RegisterRow {
  readonly id: string;
  /** 收报份数；本班一行取现场。 */
  readonly received: number | null;
  readonly resends: number | null;
  /** null = 签退栏空白；'torn' = 「——」（019 号）。 */
  readonly signOut: string | null | 'torn';
  /** 备注栏（019 号）。 */
  readonly remark?: TextKey;
  readonly isPlayer?: boolean;
}

/** 对讲登记表的一行（第四夜，WO-24）。 */
export interface RadioRegisterRow {
  readonly id: string;
  /** 问过几个数；null 时 019 一行写「——」，本班一行取现场。 */
  readonly asks: number | null;
  /** 认出了没有；null 同上。 */
  readonly known: boolean | null;
  /** null = 签退栏空白（本班取现场）；'torn' = 「——」（019 号）。 */
  readonly signOut: string | null | 'torn';
  readonly remark?: TextKey;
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
  | { readonly kind: 'slips'; readonly keys: readonly TextKey[] }
  /** 第二夜巡检登记表：工号 / 下钳 / 封存 / 签退，本班一行随现场填写。 */
  | { readonly kind: 'patrol'; readonly rows: readonly PatrolRow[] }
  /** 第三夜收报登记表：工号 / 收报 / 补发 / 签退（+ 备注），本班一行随现场填写（WO-18）。 */
  | { readonly kind: 'register'; readonly rows: readonly RegisterRow[] }
  /** 019 手绘的 5 × 6 孔格：一横一竖两道红线交在被污染的那个孔上（WO-18）。 */
  | { readonly kind: 'holegrid' }
  /** 019 在页边画的示意：钳子左右两只小方框，下面两行推论。 */
  | { readonly kind: 'sketch' }
  /** 第四夜第 4 页：018 交班时留给 019 的纸条（五个方框字），前后各一句 019 的红笔（WO-24）。 */
  | { readonly kind: 'example'; readonly lead: TextKey; readonly tail: TextKey; readonly params?: TextParams }
  /** 第四夜第 5 页：今晚打印机吐出来的八行（取现场；没有现场时这一块空着）（WO-24）。 */
  | { readonly kind: 'rules' }
  /** 第四夜对讲登记表：工号 / 问过几个数 / 认出 / 签退（+ 备注），本班一行随现场（WO-24）。 */
  | { readonly kind: 'radioRegister'; readonly rows: readonly RadioRegisterRow[] };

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

/** 第二夜冷却余量（分钟），守则第二条取它。 */
export const NIGHT2_COOLING_MINUTES = Math.round(NIGHT2_COOLING_MS / 60000);

/** 第二夜版《夜班巡检守则 #02》全文（`specs/night-02.md` §2）。 */
export const NIGHT2_RULEBOOK: readonly RulebookPage[] = [
  {
    id: 'cover',
    blocks: [
      { kind: 'title', key: 'rb2.cover.title' },
      { kind: 'subtitle', key: 'rb2.cover.sub' },
      { kind: 'stamp', key: 'rb2.cover.stamp' },
      { kind: 'note', key: 'rb2.note.cover' },
    ],
  },
  {
    id: 'general',
    blocks: [
      { kind: 'heading', key: 'rb2.h.general' },
      { kind: 'clause', key: 'rb2.c01' },
      { kind: 'clause', key: 'rb2.c02', params: { minutes: NIGHT2_COOLING_MINUTES } },
      { kind: 'clause', key: 'rb2.c03', params: { limit: NIGHT2_PROBE_BUDGET, over: NIGHT2_PROBE_BUDGET + 1 } },
      { kind: 'note', key: 'rb2.note.middle' },
    ],
  },
  {
    id: 'seal',
    blocks: [
      { kind: 'heading', key: 'rb2.h.seal' },
      { kind: 'clause', key: 'rb2.c04' },
      { kind: 'note', key: 'rb2.note.dodge' },
      // WO-08 审计建议：读数只说左边，右边要自己反推——019 在页边画了一张小图
      { kind: 'sketch' },
      { kind: 'clause', key: 'rb2.c05' },
      { kind: 'clause', key: 'rb2.c06' },
    ],
  },
  {
    id: 'verify',
    blocks: [
      { kind: 'heading', key: 'rb2.h.verify' },
      { kind: 'clause', key: 'rb2.c07' },
      { kind: 'note', key: 'rb2.note.echo' },
      { kind: 'clause', key: 'rb2.c08' },
    ],
  },
  {
    id: 'cart',
    blocks: [
      { kind: 'heading', key: 'rb2.h.cart' },
      { kind: 'clause', key: 'rb2.c09' },
      { kind: 'clause', key: 'rb2.c10' },
      { kind: 'note', key: 'rb2.note.knock' },
      { kind: 'clause', key: 'rb2.c11' },
      { kind: 'clause', key: 'rb2.c12' },
    ],
  },
  {
    id: 'patrol',
    blocks: [
      { kind: 'heading', key: 'rb2.h.patrol' },
      {
        kind: 'patrol',
        rows: [
          { id: '017', probes: 10, seals: 9, signOut: '03:12' },
          { id: '018', probes: 10, seals: 9, signOut: '02:47' },
          { id: '019', probes: 9, seals: 9, signOut: 'torn' },
          { id: '020', probes: null, seals: null, signOut: null, isPlayer: true },
        ],
      },
      { kind: 'note', key: 'rb2.note.tenth' },
      { kind: 'note', key: 'rb2.note.margin' },
    ],
  },
];

/**
 * 019 手绘的孔格（守则 #03 第七条旁）：一张本来每行每列都是双数的 5 × 6 孔格，
 * 第 2 横行、第 4 竖列交叉处多打了一个孔——于是恰好这一横行、这一竖列是单数。
 * 只是示意图，不是今晚任何一段纸带。
 */
export const HOLEGRID_CROSS: readonly [number, number] = [1, 3];
export const HOLEGRID_SAMPLE: readonly (readonly boolean[])[] = (
  [
    '110011',
    '011111',
    '101101',
    '110110',
    '110011',
  ] as const
).map((row) => row.split('').map((c) => c === '1'));

/** 第三夜版守则全文（规格 `specs/night-03.md` §2）。 */
export const NIGHT3_RULEBOOK: readonly RulebookPage[] = [
  {
    id: 'cover',
    blocks: [
      { kind: 'title', key: 'rb3.cover.title' },
      { kind: 'subtitle', key: 'rb3.cover.sub' },
      { kind: 'stamp', key: 'rb3.cover.stamp' },
      { kind: 'note', key: 'rb3.note.cover' },
    ],
  },
  {
    id: 'general',
    blocks: [
      { kind: 'heading', key: 'rb3.h.general' },
      { kind: 'clause', key: 'rb3.c01' },
      { kind: 'clause', key: 'rb3.c02' },
      { kind: 'note', key: 'rb3.note.reply' },
      { kind: 'clause', key: 'rb3.c03' },
      { kind: 'note', key: 'rb3.note.order' },
    ],
  },
  {
    id: 'sorting',
    blocks: [
      { kind: 'heading', key: 'rb3.h.sorting' },
      { kind: 'clause', key: 'rb3.c04' },
      { kind: 'note', key: 'rb3.note.ps' },
      { kind: 'clause', key: 'rb3.c05' },
      { kind: 'clause', key: 'rb3.c06' },
      { kind: 'note', key: 'rb3.note.sum' },
    ],
  },
  {
    id: 'holes',
    blocks: [
      { kind: 'heading', key: 'rb3.h.holes' },
      { kind: 'clause', key: 'rb3.c07' },
      { kind: 'holegrid' },
      { kind: 'clause', key: 'rb3.c08' },
      { kind: 'note', key: 'rb3.note.decoder' },
    ],
  },
  {
    id: 'lanes',
    blocks: [
      { kind: 'heading', key: 'rb3.h.lanes' },
      { kind: 'clause', key: 'rb3.c09' },
      { kind: 'note', key: 'rb3.note.standoff' },
      { kind: 'clause', key: 'rb3.c10', params: { capacity: POWER_CAPACITY } },
      { kind: 'clause', key: 'rb3.c11' },
      { kind: 'clause', key: 'rb3.c12' },
    ],
  },
  {
    id: 'register',
    blocks: [
      { kind: 'heading', key: 'rb3.h.register' },
      {
        kind: 'register',
        rows: [
          { id: '017', received: 3, resends: 1, signOut: '04:05' },
          { id: '018', received: 3, resends: 2, signOut: '03:38' },
          { id: '019', received: 2, resends: 1, signOut: 'torn', remark: 'rb3.register.remark' },
          { id: '020', received: null, resends: null, signOut: null, isPlayer: true },
        ],
      },
      { kind: 'note', key: 'rb3.note.margin' },
    ],
  },
];

/** 第四夜版守则全文（规格 `specs/night-04.md` §2）。第五条的数取 `ASK_LIMIT`，第 4 页示意取 `RULEBOOK_EXAMPLE`。 */
export const NIGHT4_RULEBOOK: readonly RulebookPage[] = [
  {
    id: 'cover',
    blocks: [
      { kind: 'title', key: 'rb4.cover.title' },
      { kind: 'subtitle', key: 'rb4.cover.sub' },
      { kind: 'stamp', key: 'rb4.cover.stamp' },
      { kind: 'note', key: 'rb4.note.cover' },
    ],
  },
  {
    id: 'general',
    blocks: [
      { kind: 'heading', key: 'rb4.h.general' },
      { kind: 'clause', key: 'rb4.c01' },
      { kind: 'clause', key: 'rb4.c02' },
      { kind: 'note', key: 'rb4.note.voice' },
      { kind: 'clause', key: 'rb4.c03' },
      { kind: 'note', key: 'rb4.note.count' },
    ],
  },
  {
    id: 'asks',
    blocks: [
      { kind: 'heading', key: 'rb4.h.asks' },
      { kind: 'clause', key: 'rb4.c04' },
      { kind: 'note', key: 'rb4.note.recorded' },
      { kind: 'clause', key: 'rb4.c05', params: { limit: ASK_LIMIT } },
      { kind: 'clause', key: 'rb4.c06' },
      { kind: 'note', key: 'rb4.note.numbers' },
      { kind: 'clause', key: 'rb4.c07' },
      { kind: 'note', key: 'rb4.note.first' },
      { kind: 'clause', key: 'rb4.c08' },
      { kind: 'note', key: 'rb4.note.me' },
    ],
  },
  {
    id: 'oldway',
    blocks: [
      { kind: 'heading', key: 'rb4.h.oldway' },
      { kind: 'clause', key: 'rb4.c09' },
      {
        kind: 'example',
        lead: 'rb4.example.lead',
        tail: 'rb4.example.tail',
        params: { turn: RULEBOOK_EXAMPLE.turn, plain: RULEBOOK_EXAMPLE.plain.join(' ') },
      },
      { kind: 'note', key: 'rb4.note.mine' },
      { kind: 'note', key: 'rb4.note.yours' },
    ],
  },
  {
    id: 'wrap',
    blocks: [
      { kind: 'heading', key: 'rb4.h.wrap' },
      { kind: 'clause', key: 'rb4.c10' },
      { kind: 'rules' },
      { kind: 'note', key: 'rb4.note.forged' },
      { kind: 'note', key: 'rb4.note.booth' },
      { kind: 'clause', key: 'rb4.c11' },
      { kind: 'clause', key: 'rb4.c12' },
    ],
  },
  {
    id: 'register',
    blocks: [
      { kind: 'heading', key: 'rb4.h.register' },
      {
        kind: 'radioRegister',
        rows: [
          { id: '017', asks: 2, known: true, signOut: '04:20' },
          { id: '018', asks: 3, known: true, signOut: '03:51' },
          { id: '019', asks: null, known: null, signOut: 'torn', remark: 'rb4.register.remark' },
          { id: '020', asks: null, known: null, signOut: null, isPlayer: true },
        ],
      },
      { kind: 'note', key: 'rb4.note.margin' },
    ],
  },
];

/** 第 5 页八行的字典键（每局印哪八行随种子，所以 15 句全部要有字）。 */
export function ruleLineKey(id: string): TextKey {
  return `n4.rule.${id}` as TextKey;
}
export const RULE_LINE_KEYS: readonly TextKey[] = RULE_LINES.map((l) => ruleLineKey(l.id));

/** 交班时刻：23:00 上岗，往后数在岗的整分钟（满 24 小时回卷），写进登记表签退栏。 */
export function dutyClock(onDutyMs: number): string {
  const minutes = 23 * 60 + Math.max(0, Math.floor(onDutyMs / 60000));
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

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

export interface RenderedPatrolRow {
  readonly id: string;
  readonly probes: string;
  readonly seals: string;
  readonly signOut: string;
  readonly torn: boolean;
  readonly isPlayer: boolean;
}

export interface RenderedRegisterRow {
  readonly id: string;
  readonly received: string;
  readonly resends: string;
  readonly signOut: string;
  readonly torn: boolean;
  readonly remark: string | null;
  readonly isPlayer: boolean;
}

export interface RenderedHolegrid {
  readonly kind: 'holegrid';
  readonly holes: readonly (readonly boolean[])[];
  readonly row: number;
  readonly col: number;
  /** 读屏用的一句说明。 */
  readonly label: string;
  /** 019 的红笔：数横的，数竖的…… */
  readonly caption: string;
}

export interface RenderedSketch {
  readonly kind: 'sketch';
  readonly title: string;
  readonly left: string;
  readonly right: string;
  readonly hot: string;
  readonly normal: string;
}

/** 第 4 页 018 的纸条：五个方框字（字序号 0–9，字形由界面画）与前后两句红笔。 */
export interface RenderedExample {
  readonly kind: 'example';
  readonly lead: string;
  readonly glyphs: readonly number[];
  readonly tail: string;
  /** 读屏用：五个方框字。 */
  readonly label: string;
}

/** 第 5 页的一行：印的字，红笔划掉了没有。不带这一行是真是假。 */
export interface RenderedRuleLine {
  readonly index: number;
  readonly text: string;
  readonly struck: boolean;
}

export interface RenderedRules {
  readonly kind: 'rules';
  readonly lines: readonly RenderedRuleLine[];
  /** 面板上电后才能拿红笔划（之前只是印着的字）。 */
  readonly live: boolean;
  /** 上电后印在八行下面的红笔用法；之前为 null。 */
  readonly hint: string | null;
}

export interface RenderedRadioRegisterRow {
  readonly id: string;
  readonly asks: string;
  readonly known: string;
  readonly signOut: string;
  readonly torn: boolean;
  readonly remark: string | null;
  readonly isPlayer: boolean;
}

export type RenderedBlock =
  | { readonly kind: 'title' | 'subtitle' | 'stamp' | 'heading' | 'note'; readonly text: string }
  | RenderedExample
  | RenderedRules
  | {
      readonly kind: 'radioRegister';
      readonly columns: readonly [string, string, string, string];
      readonly playerMark: string;
      readonly rows: readonly RenderedRadioRegisterRow[];
    }
  | RenderedBench
  | { readonly kind: 'slips'; readonly intro: string; readonly locked: string | null; readonly slips: readonly RenderedSlip[] }
  | { readonly kind: 'clause'; readonly segments: readonly Segment[] }
  | {
      readonly kind: 'signin';
      readonly columns: readonly [string, string, string];
      readonly playerMark: string;
      readonly rows: readonly RenderedSignRow[];
    }
  | {
      readonly kind: 'patrol';
      readonly columns: readonly [string, string, string, string];
      readonly playerMark: string;
      readonly rows: readonly RenderedPatrolRow[];
    }
  | {
      readonly kind: 'register';
      readonly columns: readonly [string, string, string, string];
      readonly playerMark: string;
      readonly rows: readonly RenderedRegisterRow[];
    }
  | RenderedHolegrid
  | RenderedSketch;

export interface RenderedPage {
  readonly id: string;
  readonly blocks: readonly RenderedBlock[];
}

/**
 * 本班在巡检登记表上的一行：取现场的下钳次数、封存段数，交班后签退栏写「已交班」；
 * 满分交班（WO-14：10 钳零失误）时签退栏盖「满分交班 · 10 钳零失误」。
 */
export interface PatrolLive {
  readonly probes: number;
  readonly seals: number;
  readonly cleared: boolean;
  readonly perfect?: boolean;
}

/** 本班在收报登记表上的一行：已译出几份、按过几次补发铃，交班后签退栏写「已交班」（WO-18）。 */
export interface RegisterLive {
  readonly received: number;
  readonly resends: number;
  readonly cleared: boolean;
}

/** 第四夜第 5 页的现场（WO-24）：页上八行（条款 id，按页上先后）、红笔划掉的行、面板上电了没有。 */
export interface WrapLive {
  readonly lines: readonly string[];
  readonly struck: readonly number[];
  readonly live: boolean;
}

/** 本班在对讲登记表上的一行：这段对话问过几个数、认出了没有，交班后签退栏写交班时刻（WO-24）。 */
export interface RadioRegisterLive {
  readonly asks: number;
  readonly linked: boolean;
  readonly signOut: string | null;
}

export type RulebookContext = {
  readonly locale: Locale;
  readonly skin: Skin;
  /** 试电练习台当前拨钮；缺省为初始状态。 */
  readonly bench?: BenchState;
  /** 胶带草稿状态；缺省为未解封。 */
  readonly slips?: SlipsState;
  /** 第二夜登记表本班一行；缺省时本班一行空着。 */
  readonly patrol?: PatrolLive;
  /** 第三夜登记表本班一行；缺省时本班一行空着。 */
  readonly register?: RegisterLive;
  /** 第四夜第 5 页八行；缺省时这一块空着。 */
  readonly wrap?: WrapLive;
  /** 第四夜对讲登记表本班一行；缺省时本班一行空着。 */
  readonly radioRegister?: RadioRegisterLive;
};

type Ctx = RulebookContext;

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
    case 'patrol':
      return {
        kind: 'patrol',
        columns: [
          resolveText('rb2.patrol.id', ctx),
          resolveText('rb2.patrol.probes', ctx),
          resolveText('rb2.patrol.seals', ctx),
          resolveText('rb2.patrol.out', ctx),
        ],
        playerMark: resolveText('rb2.patrol.you', ctx),
        rows: block.rows.map((r) => {
          const live = r.isPlayer ? ctx.patrol : undefined;
          const num = (fixed: number | null, now: number | undefined) =>
            fixed !== null ? String(fixed) : now !== undefined ? String(now) : '';
          return {
            id: r.id,
            probes: num(r.probes, live?.probes),
            seals: num(r.seals, live?.seals),
            signOut:
              r.signOut === 'torn'
                ? '——'
                : typeof r.signOut === 'string'
                  ? r.signOut
                  : live?.cleared
                    ? resolveText(live.perfect ? 'rb2.patrol.perfect' : 'rb2.patrol.done', ctx)
                    : '',
            torn: r.signOut === 'torn',
            isPlayer: r.isPlayer === true,
          };
        }),
      };
    case 'register':
      return {
        kind: 'register',
        columns: [
          resolveText('rb3.register.id', ctx),
          resolveText('rb3.register.received', ctx),
          resolveText('rb3.register.resends', ctx),
          resolveText('rb3.register.out', ctx),
        ],
        playerMark: resolveText('rb3.register.you', ctx),
        rows: block.rows.map((r) => {
          const live = r.isPlayer ? ctx.register : undefined;
          const received = r.received ?? live?.received;
          const resends = r.resends ?? live?.resends;
          return {
            id: r.id,
            received: received === undefined ? '' : resolveText('rb3.register.count', ctx, { n: received }),
            resends: resends === undefined ? '' : String(resends),
            signOut:
              r.signOut === 'torn'
                ? '——'
                : typeof r.signOut === 'string'
                  ? r.signOut
                  : live?.cleared
                    ? resolveText('rb3.register.done', ctx)
                    : '',
            torn: r.signOut === 'torn',
            remark: r.remark ? resolveText(r.remark, ctx) : null,
            isPlayer: r.isPlayer === true,
          };
        }),
      };
    case 'holegrid':
      return {
        kind: 'holegrid',
        holes: HOLEGRID_SAMPLE,
        row: HOLEGRID_CROSS[0],
        col: HOLEGRID_CROSS[1],
        label: resolveText('rb3.grid.label', ctx),
        caption: resolveText('rb3.note.cross', ctx),
      };
    case 'sketch':
      return {
        kind: 'sketch',
        title: resolveText('rb2.sketch.title', ctx),
        left: resolveText('rb2.sketch.left', ctx),
        right: resolveText('rb2.sketch.right', ctx),
        hot: resolveText('rb2.sketch.hot', ctx),
        normal: resolveText('rb2.sketch.normal', ctx),
      };
    case 'example':
      return {
        kind: 'example',
        lead: resolveText(block.lead, ctx, block.params),
        glyphs: RULEBOOK_EXAMPLE.glyphs,
        tail: resolveText(block.tail, ctx, block.params),
        label: resolveText('rb4.example.label', ctx),
      };
    case 'rules': {
      const wrap = ctx.wrap;
      const live = wrap?.live === true;
      return {
        kind: 'rules',
        lines: (wrap?.lines ?? []).map((id, index) => ({
          index,
          text: resolveText(ruleLineKey(id), ctx),
          struck: wrap!.struck.includes(index),
        })),
        live,
        hint: live ? resolveText('rb4.rules.hint', ctx) : null,
      };
    }
    case 'radioRegister': {
      const dash = '——';
      return {
        kind: 'radioRegister',
        columns: [
          resolveText('rb4.register.id', ctx),
          resolveText('rb4.register.asks', ctx),
          resolveText('rb4.register.known', ctx),
          resolveText('rb4.register.out', ctx),
        ],
        playerMark: resolveText('rb4.register.you', ctx),
        rows: block.rows.map((r) => {
          const live = r.isPlayer ? ctx.radioRegister : undefined;
          const torn = r.signOut === 'torn';
          const asks = r.asks ?? live?.asks;
          const known = r.known ?? live?.linked;
          return {
            id: r.id,
            asks: asks === undefined ? (torn ? dash : '') : String(asks),
            known: known === undefined ? (torn ? dash : '') : known ? resolveText('rb4.register.check', ctx) : '',
            signOut: torn ? dash : typeof r.signOut === 'string' ? r.signOut : (live?.signOut ?? ''),
            torn,
            remark: r.remark ? resolveText(r.remark, ctx) : null,
            isPlayer: r.isPlayer === true,
          };
        }),
      };
    }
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
    } else if (b.kind === 'patrol') {
      out.push(...b.columns, b.playerMark);
      for (const r of b.rows) out.push(r.id, r.probes, r.seals, r.signOut);
    } else if (b.kind === 'register') {
      out.push(...b.columns, b.playerMark);
      for (const r of b.rows) out.push(r.id, r.received, r.resends, r.signOut, ...(r.remark ? [r.remark] : []));
    } else if (b.kind === 'radioRegister') {
      out.push(...b.columns, b.playerMark);
      for (const r of b.rows) out.push(r.id, r.asks, r.known, r.signOut, ...(r.remark ? [r.remark] : []));
    } else if (b.kind === 'example') {
      out.push(b.lead, b.tail, b.label);
    } else if (b.kind === 'rules') {
      for (const l of b.lines) out.push(l.text);
      if (b.hint) out.push(b.hint);
    } else if (b.kind === 'holegrid') {
      out.push(b.label, b.caption);
    } else if (b.kind === 'sketch') {
      out.push(b.title, b.left, b.right, b.hot, b.normal);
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

export const PATROL_KEYS: readonly TextKey[] = [
  'rb2.patrol.id',
  'rb2.patrol.probes',
  'rb2.patrol.seals',
  'rb2.patrol.out',
  'rb2.patrol.you',
  'rb2.patrol.done',
  'rb2.patrol.perfect',
];

export const SKETCH_KEYS: readonly TextKey[] = [
  'rb2.sketch.title',
  'rb2.sketch.left',
  'rb2.sketch.right',
  'rb2.sketch.hot',
  'rb2.sketch.normal',
];

export const REGISTER_KEYS: readonly TextKey[] = [
  'rb3.register.id',
  'rb3.register.received',
  'rb3.register.resends',
  'rb3.register.out',
  'rb3.register.you',
  'rb3.register.count',
  'rb3.register.done',
];

export const HOLEGRID_KEYS: readonly TextKey[] = ['rb3.grid.label', 'rb3.note.cross'];

export const RADIO_REGISTER_KEYS: readonly TextKey[] = [
  'rb4.register.id',
  'rb4.register.asks',
  'rb4.register.known',
  'rb4.register.out',
  'rb4.register.you',
  'rb4.register.check',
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
      } else if (b.kind === 'patrol') {
        PATROL_KEYS.forEach((k) => keys.add(k));
      } else if (b.kind === 'sketch') {
        SKETCH_KEYS.forEach((k) => keys.add(k));
      } else if (b.kind === 'register') {
        REGISTER_KEYS.forEach((k) => keys.add(k));
        for (const r of b.rows) if (r.remark) keys.add(r.remark);
      } else if (b.kind === 'holegrid') {
        HOLEGRID_KEYS.forEach((k) => keys.add(k));
      } else if (b.kind === 'radioRegister') {
        RADIO_REGISTER_KEYS.forEach((k) => keys.add(k));
        for (const r of b.rows) if (r.remark) keys.add(r.remark);
      } else if (b.kind === 'example') {
        [b.lead, b.tail, 'rb4.example.label' as TextKey].forEach((k) => keys.add(k));
      } else if (b.kind === 'rules') {
        RULE_LINE_KEYS.forEach((k) => keys.add(k));
        keys.add('rb4.rules.hint');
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
