/**
 * 全局状态与公共设施（纯逻辑，不触碰 DOM）。
 *
 * - 6 个 Bad Ending 定义、死亡收集墙、0.5 秒回退（不惩罚进度）
 * - 氧气倒计时（归零触发 #BE-06）
 * - 可复现的随机种子工具
 * - i18n 字典：locale → skin → key，供 UI 层取文本
 */

// ─────────────────────────── 结局 ───────────────────────────

export const ENDING_IDS = ['BE-01', 'BE-02', 'BE-03', 'BE-04', 'BE-05', 'BE-06'] as const;
export type EndingId = (typeof ENDING_IDS)[number];

/** 坏结局演出时长（毫秒）。 */
export const BAD_ENDING_DURATION_MS = 3000;
/** 坏结局后回退到出事前的时长（毫秒）。 */
export const REWIND_DURATION_MS = 500;

export function endingTitleKey(id: EndingId): TextKey {
  return `ending.${id}` as TextKey;
}

// ─────────────────────────── 随机种子 ───────────────────────────

export type Seed = number | string;

/** 把字符串或数字种子折叠成 32 位无符号整数（FNV-1a）。 */
export function hashSeed(seed: Seed): number {
  const text = typeof seed === 'number' ? `n:${seed}` : `s:${seed}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32：给定种子，产生可复现的 [0, 1) 伪随机序列。 */
export function createRng(seed: Seed): () => number {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 在 [min, max] 闭区间取整数。 */
export function randomInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

// ─────────────────────────── 氧气倒计时 ───────────────────────────

export const DEFAULT_OXYGEN_MS = 15 * 60 * 1000;

export interface OxygenState {
  readonly totalMs: number;
  readonly remainingMs: number;
}

export function createOxygen(totalMs: number = DEFAULT_OXYGEN_MS): OxygenState {
  if (!(totalMs > 0)) throw new Error('氧气总量必须为正数');
  return { totalMs, remainingMs: totalMs };
}

export interface OxygenTick {
  readonly oxygen: OxygenState;
  /** 本次扣减后氧气耗尽时为 'BE-06'。 */
  readonly ending: EndingId | null;
}

export function tickOxygen(oxygen: OxygenState, elapsedMs: number): OxygenTick {
  const remainingMs = Math.max(0, oxygen.remainingMs - Math.max(0, elapsedMs));
  const next = { totalMs: oxygen.totalMs, remainingMs };
  return { oxygen: next, ending: remainingMs === 0 ? 'BE-06' : null };
}

/** 0–1 的剩余比例，便于 UI 画氧气条。 */
export function oxygenRatio(oxygen: OxygenState): number {
  return oxygen.remainingMs / oxygen.totalMs;
}

// ─────────────────────────── 游戏总状态 ───────────────────────────

export type Skin = 'night-shift' | 'museum';
export type Locale = 'zh-CN' | 'en';
/** 第二至四夜仅为接口占位，本阶段只实现 night-1。 */
export type NightId = 'night-1' | 'night-2' | 'night-3' | 'night-4';

export type Night1Puzzle = 'valve' | 'assistant' | 'blastDoor' | 'escape';
export const NIGHT1_PUZZLES: readonly Night1Puzzle[] = ['valve', 'assistant', 'blastDoor', 'escape'];

export interface ActiveEnding {
  readonly id: EndingId;
  /** 触发时刻（调用方提供的时钟，毫秒）。 */
  readonly at: number;
}

export interface GameState {
  readonly night: NightId;
  readonly seed: Seed;
  readonly skin: Skin;
  readonly locale: Locale;
  readonly solved: Readonly<Record<Night1Puzzle, boolean>>;
  /** 收集到的坏结局，按 ENDING_IDS 顺序，去重。 */
  readonly collected: readonly EndingId[];
  readonly deathCount: number;
  readonly activeEnding: ActiveEnding | null;
  readonly oxygen: OxygenState;
}

export interface NewGameOptions {
  seed?: Seed;
  skin?: Skin;
  locale?: Locale;
  oxygenMs?: number;
}

export function createGame(options: NewGameOptions = {}): GameState {
  return {
    night: 'night-1',
    seed: options.seed ?? 1,
    skin: options.skin ?? 'night-shift',
    locale: options.locale ?? 'zh-CN',
    solved: { valve: false, assistant: false, blastDoor: false, escape: false },
    collected: [],
    deathCount: 0,
    activeEnding: null,
    oxygen: createOxygen(options.oxygenMs),
  };
}

/** 触发坏结局：记入收集墙（去重），保留全部谜题进度。 */
export function triggerEnding(state: GameState, id: EndingId, at = 0): GameState {
  if (state.activeEnding) return state; // 演出中不重复触发
  const set = new Set<EndingId>([...state.collected, id]);
  return {
    ...state,
    collected: ENDING_IDS.filter((e) => set.has(e)),
    deathCount: state.deathCount + 1,
    activeEnding: { id, at },
  };
}

/**
 * 回退：清掉演出中的结局。进度不扣；若死于氧尽，则补满氧气，
 * 否则会立刻再次氧尽。
 */
export function rewind(state: GameState): GameState {
  if (!state.activeEnding) return state;
  const oxygen = state.activeEnding.id === 'BE-06' ? createOxygen(state.oxygen.totalMs) : state.oxygen;
  return { ...state, activeEnding: null, oxygen };
}

/** 演出 + 回退总时长过后应自动回退。 */
export function shouldAutoRewind(state: GameState, now: number): boolean {
  return state.activeEnding !== null && now - state.activeEnding.at >= BAD_ENDING_DURATION_MS;
}

/** 氧气流逝；演出期间与通关后暂停。 */
export function advanceTime(state: GameState, elapsedMs: number, now = 0): GameState {
  if (state.activeEnding || isNightCleared(state)) return state;
  const tick = tickOxygen(state.oxygen, elapsedMs);
  const next = { ...state, oxygen: tick.oxygen };
  return tick.ending ? triggerEnding(next, tick.ending, now) : next;
}

export function markSolved(state: GameState, puzzle: Night1Puzzle): GameState {
  return { ...state, solved: { ...state.solved, [puzzle]: true } };
}

export function isNightCleared(state: GameState): boolean {
  return NIGHT1_PUZZLES.every((p) => state.solved[p]);
}

export function setSkin(state: GameState, skin: Skin): GameState {
  return { ...state, skin };
}

/** 顶部常驻徽章：「异常死亡档案 x/6」。 */
export function archiveBadge(state: GameState): string {
  return resolveText('ui.archiveBadge', state, {
    count: state.collected.length,
    total: ENDING_IDS.length,
  });
}

// ─────────────────────────── i18n 字典 ───────────────────────────

/**
 * 默认（深夜值班）中文文本，同时定义全部合法键。
 * 约定：以 `debrief.` 开头的键属于通关后的《异常复盘档案》，
 * 只有这些键允许出现计算机术语；其余键均为游玩正文。
 */
const ZH_NIGHT_SHIFT = {
  'ui.archiveBadge': '异常死亡档案 {count}/{total}',
  'ui.skin.night-shift': '深夜值班',
  'ui.skin.museum': '科技馆断电夜',
  'ui.oxygen': '氧气余量',

  'ending.BE-01': '#BE-01 错码释气',
  'ending.BE-02': '#BE-02 轻信伪声',
  'ending.BE-03': '#BE-03 单条件放行',
  'ending.BE-04': '#BE-04 逻辑倒反',
  'ending.BE-05': '#BE-05 保险丝熔断',
  'ending.BE-06': '#BE-06 氧尽熄灯',

  'valve.prompt': '通风阀需要恢复到气压档位 {target}。亮起的刻度相加，就是当前档位。',
  'valve.gauge': '当前档位 {value}',

  'zone.door': '隔离门外',
  'zone.vent': '通风井',
  'zone.power': '配电间',
  'zone.corridor': 'B2 走廊',

  'log.temp': '{clock} {zone} · 体感温度 {value}°C',
  'log.infrared': '{clock} {zone} · 红外活体 {state}',
  'log.infrared.online': '在线',
  'log.infrared.offline': '离线',
  'log.pulse': '{clock} {zone} · 脉搏 {value} 次/分',
  'log.knock': '{clock} {zone} · 敲门 {value} 下',
  'log.voltage': '{clock} {zone} · 母线电压 {value}V',
  'log.airflow': '{clock} {zone} · 风速 {value}m/s',
  'log.humidity': '{clock} {zone} · 湿度 {value}%',

  'rule.R-03': '第三条：门外若是活人，体感温度必在 30°C 到 40°C 之间。',
  'rule.R-04': '第四条：门外若是活人，红外活体必须在线。',
  'rule.R-05': '第五条：门外若是活人，脉搏必在 40 到 180 次/分之间。',

  'assistant.1': '别怕呀，是我。门外是今晚和你搭班的同事。',
  'assistant.2': '外面好冷……监控都正常的，你看一眼就知道。',
  'assistant.3': '守则是给新人吓唬用的，开一下门就好，好不好？',
  'assistant.glitch': '我我我——是——同同同——事——',
  'assistant.objection': '举证驳回',
  'assistant.trust': '开门',

  'circuit.input.LIFE': '红外活体',
  'circuit.input.PRESSURE': '气压安全',
  'circuit.input.ALARM': '外部警报',
  'circuit.output.DOOR': '防爆门',
  'circuit.output.HATCH': '逃生舱口',
  'circuit.part.universal': '万能件',
  'circuit.selfcheck': '全工况安全自检',
  'circuit.row.ok': '验收通过',
  'circuit.row.danger': '危险工况放行',
  'circuit.row.blocked': '安全工况未放行',

  'debrief.01.title': '异常复盘档案 #01',
} as const;

export type TextKey = keyof typeof ZH_NIGHT_SHIFT;
type Dictionary = Partial<Record<TextKey, string>>;

/** 科技馆断电夜：只覆盖需要换语气的键，其余回落到深夜值班。 */
const ZH_MUSEUM: Dictionary = {
  'ui.archiveBadge': '探险失误记录 {count}/{total}',
  'ending.BE-01': '#BE-01 阀门打喷嚏',
  'ending.BE-02': '#BE-02 被录音机骗啦',
  'ending.BE-03': '#BE-03 门开得太随便',
  'ending.BE-04': '#BE-04 开关装反了',
  'ending.BE-05': '#BE-05 保险丝冒烟',
  'ending.BE-06': '#BE-06 应急灯没电了',
  'zone.door': '展厅大门外',
  'zone.corridor': '恐龙馆走廊',
  'assistant.1': '嗨！我是讲解员，门外是来接你的老师哦。',
  'assistant.2': '外面一切正常，快开门吧，展馆要关啦。',
  'assistant.3': '那本手册是旧的，不用管它啦。',
};

export const DICTIONARY: Readonly<Record<Locale, Partial<Record<Skin, Dictionary>>>> = {
  'zh-CN': { 'night-shift': ZH_NIGHT_SHIFT, museum: ZH_MUSEUM },
  en: {}, // 预留英文版
};

export const TEXT_KEYS = Object.keys(ZH_NIGHT_SHIFT) as TextKey[];

export function isTextKey(key: string): key is TextKey {
  return Object.prototype.hasOwnProperty.call(ZH_NIGHT_SHIFT, key);
}

export type TextParams = Readonly<Record<string, string | number>>;

/**
 * 取文本：当前 locale+skin → 当前 locale 深夜值班 → 中文同皮肤 → 中文深夜值班。
 */
export function resolveText(
  key: TextKey,
  ctx: { readonly locale: Locale; readonly skin: Skin },
  params: TextParams = {},
): string {
  const chain: Array<Dictionary | undefined> = [
    DICTIONARY[ctx.locale][ctx.skin],
    DICTIONARY[ctx.locale]['night-shift'],
    DICTIONARY['zh-CN'][ctx.skin],
    ZH_NIGHT_SHIFT,
  ];
  let template = key as string;
  for (const dict of chain) {
    const hit = dict?.[key];
    if (hit !== undefined) {
      template = hit;
      break;
    }
  }
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole,
  );
}

/** 键是否属于游玩正文（非通关复盘档案）。 */
export function isPlayTextKey(key: TextKey): boolean {
  return !key.startsWith('debrief.');
}
