/**
 * 《0号机房值班守则》牛皮纸夹（纯逻辑，不触碰 DOM）。
 *
 * - 页面结构：印刷条款、019 号的红笔划改与页边批注、交接签到表
 * - 条款里的数值取自引擎常量，守则与谜题永不吃书
 * - 翻页状态机：首页不能往前、末页不能往后、越界钳制
 */
import { DEFAULT_FLIP_BUDGET } from './binaryValve';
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
  | { readonly kind: 'signin'; readonly rows: readonly SignRow[] };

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
      { kind: 'clause', key: 'rulebook.c07' },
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

export type RenderedBlock =
  | { readonly kind: 'title' | 'subtitle' | 'stamp' | 'heading' | 'note'; readonly text: string }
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

type Ctx = { readonly locale: Locale; readonly skin: Skin };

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
    } else out.push(b.text);
  }
  return out;
}

/** 本守则用到的全部文本键。 */
export function rulebookKeys(pages: readonly RulebookPage[] = NIGHT1_RULEBOOK): TextKey[] {
  const keys = new Set<TextKey>();
  for (const p of pages) {
    for (const b of p.blocks) {
      if (b.kind === 'signin') {
        (['rulebook.signin.id', 'rulebook.signin.in', 'rulebook.signin.out', 'rulebook.signin.you'] as const).forEach(
          (k) => keys.add(k),
        );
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
