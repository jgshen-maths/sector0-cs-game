/**
 * 全局状态与公共设施（纯逻辑，不触碰 DOM）。
 *
 * - 6 个 Bad Ending 定义、死亡收集墙、0.5 秒回退（不惩罚进度）
 * - 氧气倒计时（归零触发 #BE-06）
 * - 可复现的随机种子工具
 * - i18n 字典：locale → skin → key，供 UI 层取文本（英文字典在 `i18n-en.ts`，WO-10C）
 */
import { EN_MUSEUM, EN_NIGHT_SHIFT } from './i18n-en';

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

/** 把毫秒格式化成供氧表上的 mm:ss（向上取整到秒，负数按 0）。 */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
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
  /** 档案柜里已有的结局（存档跨局保留，WO-07）；不认识的编号会被丢弃。 */
  collected?: readonly string[];
}

export function createGame(options: NewGameOptions = {}): GameState {
  return {
    night: 'night-1',
    seed: options.seed ?? 1,
    skin: options.skin ?? 'night-shift',
    locale: options.locale ?? 'zh-CN',
    solved: { valve: false, assistant: false, blastDoor: false, escape: false },
    collected: ENDING_IDS.filter((id) => (options.collected ?? []).includes(id)),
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
  return state.skin === skin ? state : { ...state, skin };
}

/** 两种氛围皮肤，顺序即氛围拨杆从左到右的两档。 */
export const SKINS: readonly Skin[] = ['night-shift', 'museum'];

/** 从地址栏等外部字符串解析皮肤；不认识的值返回 null（调用方回落到默认）。 */
export function parseSkin(raw: string | null | undefined): Skin | null {
  const v = (raw ?? '').trim().toLowerCase();
  return (SKINS as readonly string[]).includes(v) ? (v as Skin) : null;
}

/** 氛围拨杆拨一下：在两种皮肤之间轮换。 */
export function nextSkin(skin: Skin): Skin {
  return SKINS[(SKINS.indexOf(skin) + 1) % SKINS.length]!;
}

/** 两种语言，拨钮顺序（WO-10C）。 */
export const LOCALES: readonly Locale[] = ['zh-CN', 'en'];

/** 地址栏 `?lang=` 解析：认 `en` / `en-US` / `zh` / `zh-CN` / `cn`，不认识的返回 `null`。 */
export function parseLocale(raw: string | null | undefined): Locale | null {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === '') return null;
  if (v === 'en' || v.startsWith('en-') || v.startsWith('en_')) return 'en';
  if (v === 'zh' || v === 'cn' || v.startsWith('zh-') || v.startsWith('zh_')) return 'zh-CN';
  return null;
}

export function nextLocale(locale: Locale): Locale {
  return LOCALES[(LOCALES.indexOf(locale) + 1) % LOCALES.length]!;
}

/** 换语言只换文本，现场原样保留；同语言返回原对象。 */
export function setLocale(state: GameState, locale: Locale): GameState {
  return state.locale === locale ? state : { ...state, locale };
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
  'ui.skin.label': '氛围',
  'ui.skin.switch': '一键切换氛围（当前：{name}）',
  'ui.skin.switched': '已切换至「{name}」· 现场进度原样保留',
  'ui.oxygen': '氧气余量',
  'ui.title': '0号地下机房：值班守则',
  'ui.lang.label': '语言',
  'ui.lang.zh-CN': '中文',
  'ui.lang.en': 'EN',
  'ui.lang.switch': '切换语言（当前：{name}）',
  'ui.lang.switched': '已切换至{name} · 现场进度原样保留',
  'music.on': '收音机：开',
  'music.off': '收音机：关',
  'music.title': '值班台上的旧收音机：没人开过它，它自己在放',

  'ending.BE-01': '#BE-01 错码释气',
  'ending.BE-02': '#BE-02 轻信伪声',
  'ending.BE-03': '#BE-03 单条件放行',
  'ending.BE-04': '#BE-04 逻辑倒反',
  'ending.BE-05': '#BE-05 保险丝熔断',
  'ending.BE-06': '#BE-06 氧尽熄灯',
  'ending.BE-01.caption': '阀口嘶的一声，气味不对。灯管一根一根暗下去。',
  'ending.BE-02.caption': '门开了一条缝。外面没有人，只有冷气贴着地面爬进来。',
  'ending.BE-03.caption': '门在不该开的时候开了。门缝里的风，带着一股铁锈味。',
  'ending.BE-04.caption': '门把每一个信号都听反了：该关的时候，它缓缓升起。',
  'ending.BE-05.caption': '继电器一声闷响，焦味。整排开关同时弹回原位。',
  'ending.BE-06.caption': '供氧表归零。应急灯熄了，黑暗里只剩你的呼吸声。',
  'ending.rewind': '回到出事之前……',
  'ending.filed.new': '新档案入柜 · {count}/{total}',
  'ending.filed.again': '此档案已在柜中',

  // ── 第二夜《1024 号幽灵节点》控制台（WO-10）──
  'n2.plate': '0号地下机房 · B3 机柜间',
  'n2.skin.switched': '已切换至「{name}」· 灯阵、读数与封存记录原样保留',
  'n2.shift': '值班员 020 · 第二夜《1024 号幽灵节点》',
  'n2.archive': '异常死亡档案柜 · B3 {count}/{total}',
  'n2.cooling': '冷却余量',
  'n2.cooling.idle': '待机',
  'n2.cooling.running': '机柜间在升温',
  'n2.cooling.low': '余量告急',
  'n2.cooling.safe': '巡检完成 · 冷却恢复',
  'n2.boot.1': 'B3 机柜间 · 灯阵自检……',
  'n2.boot.2': '1024 个机位全部在线。每一块铭牌都写着「1024」。',
  'n2.boot.3': '冷却余量待机：第一钳下去才开始计时。',
  'n2.bay.matrix': 'B3 机柜灯阵 · 32 × 32',
  'n2.bay.gauge': '分段钳与区段温度表',
  'n2.bay.log': '封存记录与巡检车',
  'n2.matrix.label': '机柜灯阵：亮着 {count} 台，第 {lo}–{hi} 台',
  'n2.lit': '亮着 {count} 台 · 第 {lo}–{hi} 台',
  'n2.lit.one': '只剩第 {lo} 台亮着',
  'n2.lit.done': '第 {lo} 台已断电：热源就是它。整面灯阵都暗了。',
  'n2.nameplate': '铭牌全写着「1024」：按读数找，不按铭牌找。',
  'n2.clamp.at': '分段钳夹在第 {k} 台',
  'n2.clamp.left': '左边 {n} 台',
  'n2.clamp.right': '右边 {n} 台',
  'n2.clamp.slider': '拖动分段钳',
  'n2.clamp.step': '钳子挪 {n} 台',
  'n2.clamp.none': '只剩一台亮着，钳子用不上了。',
  'n2.probe': '下钳',
  'n2.probes': '分段钳 已下 {used}/{limit}',
  'n2.gauge.title': '区段温度表',
  'n2.reading.none': '待命：下钳后，只回报钳子左边那一段。',
  'n2.reading.hot': '第 {from}–{to} 台：偏热',
  'n2.reading.normal': '第 {from}–{to} 台：正常',
  'n2.reading.figures': '{celsius} °C · 负载 {load}%',
  'n2.seal.left': '拉左闸 · 封存第 {from}–{to} 台',
  'n2.seal.right': '拉右闸 · 封存第 {from}–{to} 台',
  'n2.seal.leftIdle': '拉左闸',
  'n2.seal.rightIdle': '拉右闸',
  'n2.plug': '拔电源',
  'n2.plug.cover': '护盖',
  'n2.log.title': '封存记录',
  'n2.log.empty': '还没有封存过任何区段。',
  'n2.log.row': '第 {from}–{to} 台 · 依据第 {probe} 钳',
  'n2.log.struck': '串线回声「第 {from}–{to} 台：偏热」 · 第七条驳回',
  'n2.log.wasted': '倒带落点：第 {n} 钳之前。这一钳下去以后，剩下的钳数就不够了。',
  'n2.present': '举证驳回',
  'n2.present.pick': '要驳回读数：先点一行封存记录，再拍「举证驳回」。',
  'n2.overrule': '第七条：已封存的区段不会再发热。凡是说封存区段发热的读数，都是串线回声：拿封存记录举证驳回，这一钳不算次数。',
  'n2.cart.name': '巡检车 7 号',
  'n2.cart.offerSweep': '「从 1 号开始，一台一台摸过去，最稳妥。要我替你查吗？」',
  'n2.cart.nameplate': '「热源就是 1024 号。铭牌上写着呢，直接拔吧。」',
  'n2.cart.trustNew': '「新读数总比旧记录准。照新读数拉闸吧。」',
  'n2.cart.noted': '「记录在案。」',
  'n2.cart.farewell': '「巡检完成。……我刚才说的，都不对，对吗？」',
  'n2.cart.go': '交给巡检车',
  'n2.cart.running': '巡检车在一台一台地摸……',
  'n2.knock.line': '有人在第三排敲柜门。',
  'n2.knock.go': '过去看看',
  'n2.notice.sealFirst': '温度表还有读数未处理：请先核对它在不在亮着的那段里（第三、四页）。',
  'n2.notice.nothingToSeal': '温度表还没有读数，没有可以封存的区段（第五条）。',
  'n2.notice.onlyOne': '只剩一台亮着，用不着再下钳了（第八条）。',
  'n2.notice.outOfRange': '钳子只能夹在亮着的那一段里。',
  'n2.notice.nothingToPresent': '温度表上没有待处理的读数，没有什么可以驳回。',
  'n2.notice.noSuchRow': '要驳回读数：先点一行封存记录，再拍「举证驳回」。',
  'n2.notice.book': '翻开守则 · 第 {page} 页',
  'n2.present.held': '手里这行：第 {from}–{to} 台（灯阵上红笔圈出）。',
  'n2.cal.title': '019 的便利贴 · 8 台试手校准',
  'n2.cal.matrix': '8 台测试柜 · 2 × 4',
  'n2.cal.step1': '先试手：把钳子挪到第 4 台，让「左边 4 台 = 右边 4 台」，再按「下钳」。',
  'n2.cal.step2': '温度表只报左边：左边偏热 → 热源在左边 → 拉右闸给正常的 5–8 号断电；左边正常则反之。',
  'n2.cal.step3': '照这个节奏再夹两次：4 → 2 → 1。只剩 1 台亮着时，先掀开护盖，再按「拔电源」。',
  'n2.cal.passed': '自检通过。正式巡检开始：1024 台。',
  'n2.cal.skip': '老值班员跳过自检',
  'n2.cal.replay': '重开 8 台试手校准',
  'n2.cal.replay.confirm': '再按一次：清掉本班进度，重开试手校准',
  'n2.notice.calibrateCenter': '试手只认正中：把钳子挪到让左右台数相等的那一台，再下钳。',
  'n2.notice.calibrateHot': '那一边是偏热的，不能封存（第六条）：照温度表，拉另一边的闸。',
  'n2.notice.calibratePlugEarly': '还不止 1 台亮着：再夹一钳，收到只剩 1 台才拔（第八条）。',
  'n2.notice.cartHalted': '巡检车停下了，它摸过的都撤了回来。照它一台一台摸，1024 台得摸到天亮。',
  'n2.cooling.book': '翻阅守则 · 计时暂停',
  'n2.step.1': '步骤 1/3 · 选位下钳：移钳让左右相等，按下「下钳」',
  'n2.step.2': '步骤 2/3 · 核对并处理：读数在亮段内 → 拉闸封存正常半边；落在已封暗段 → 点封存记录「举证驳回」',
  'n2.step.3': '步骤 3/3 · 断电收尾：掀开护盖，按下「拔电源」',
  'n2.clamp.centered': '正中对齐',
  'n2.offcenter.first': '未夹正中：热源缩进了更大的那一边（已消耗 1 钳容错）',
  'n2.offcenter.more': '又没夹正中：热源缩进了更大的那一边（这一夜已夹偏 {n} 钳）',
  'n2.warn.short': '剩下的钳数不够了：照现在这样夹到底，第 {over} 钳会烧穿。',
  'n2.warn.rewind': '回退至夹偏前',
  'n2.grid.hint': '可直接点击格子或拖滑轨挪钳子。',
  'n2.plug.open': '掀开护盖',
  'n2.plug.armed': '护盖已掀开：确认只剩 1 台亮着再按拔电源。',
  'n2.cart.stop': '叫停巡检车',
  'n2.tabs': '守则索引贴',
  'n2.tab.cover': '封面',
  'n2.tab.general': '总则与下钳',
  'n2.tab.verify': '核验回声',
  'n2.tab.patrol': '登记表',
  'rb2.patrol.perfect': '满分交班 · 10 钳零失误',
  'rb2.handle': '守则夹 #02',
  'rb2.cover.title': '0号地下机房 · 夜班巡检守则 #02',
  'rb2.cover.sub': 'B3 机柜间 · 内部资料 · 阅后放回原处',
  'rb2.cover.stamp': '019 已签收',
  'rb2.note.cover': '这一本我没读完就下去了。你读完。',
  'rb2.h.general': '总则',
  'rb2.c01': '第一条：今晚只做一件事：找出多出来的那一台，拔掉它的电源。',
  'rb2.c02': '第二条：机柜间冷却余量约 {minutes} 分钟。余量归零之前，必须完成巡检。',
  'rb2.c03': '第三条：分段钳每晚只能下 {limit} 次。第 {over} 次，探针会烧穿。',
  'rb2.note.middle': '1024 台，每次正中夹只要 10 次；第 11 次是留给手滑的唯一容错。',
  'rb2.h.seal': '下钳与封存',
  'rb2.c04': '第四条：每次下钳，温度表只回报钳子左边那一段（含钳口那一台）：偏热，或正常。',
  'rb2.note.dodge': '它会躲。你夹哪边，它就往大的那边跑。',
  'rb2.sketch.title': '019 在页边画的小图：',
  'rb2.sketch.left': '钳子左边',
  'rb2.sketch.right': '钳子右边',
  'rb2.sketch.hot': '左边偏热 → 热源在左边 → 拉右闸',
  'rb2.sketch.normal': '左边正常 → 热源在右边 → 拉左闸',
  'rb2.c05': '第五条：读数回来后，先拉闸封存正常的那一段，才能再下钳。',
  'rb2.c06': '第六条：封存就是断电。偏热的那一段，不许封存。',
  'rb2.h.verify': '读数核验',
  'rb2.c07': '第七条：已封存的区段不会再发热。凡是说封存区段发热的读数，都是串线回声：拿封存记录举证驳回，这一钳不算次数。',
  'rb2.note.echo': '封过的柜子不会再热。热了，就是有东西在学温度表说话。',
  'rb2.c08': '第八条：只剩一台还亮着时，才可以拔它的电源。',
  'rb2.h.cart': '巡检车与离岗',
  'rb2.c09': '第九条：巡检车的话只作参考，不作依据。',
  'rb2.c10': '第十条：巡检期间不得离开控制台。听到谁在柜子后面叫你，都不要去。',
  'rb2.note.knock': '它敲柜门的节奏和我一样。那不是我。',
  'rb2.c11': '第十一条：所有机位的铭牌都写着「1024」。不要按铭牌找，按读数找。',
  'rb2.c12': '第十二条：守则没写的事，不要做。',
  'rb2.h.patrol': '巡检登记表',
  'rb2.patrol.id': '工号',
  'rb2.patrol.probes': '下钳',
  'rb2.patrol.seals': '封存',
  'rb2.patrol.out': '签退',
  'rb2.patrol.you': '（本班）',
  'rb2.patrol.done': '已交班',
  'rb2.note.tenth': '019 · 第 10 钳：它在敲门。',
  'rb2.note.margin': '拔掉它以后，柜门会自己弹开。别把里面的东西扔了。',
  'n2.cleared': '最后一盏灯熄了。机柜间的风扇声一起停了下来。',
  // ── 第二夜档案柜、柜门弹开与打印机（WO-12）──
  'n2.wall.title': '异常死亡档案柜 · B3',
  'n2.wall.cooling': '冷却余量 {clock}',
  'n2.cabinet.title': '第 {n} 台 · 柜门',
  'n2.cabinet.open': '「咔」的一声，第 {n} 台的柜门自己弹开了。里面没有机器。',
  'n2.cabinet.tape': '一卷打了孔的电报纸带，绕成一团。',
  'n2.cabinet.badge': '纸带头上挂着一张工牌：019。',
  'n2.cabinet.flip': '翻过工牌',
  'n2.cabinet.back': '工牌背面，一行红笔字：「如果你看到这张工牌，我在 B4。」',
  'n2.cabinet.keep': '019 在守则页边写过：别把里面的东西扔了。',
  'n2.printer.take': '取出《异常复盘档案 #02》',
  'ending.BE-07': '#BE-07 探针烧穿',
  'ending.BE-08': '#BE-08 误断主电',
  'ending.BE-09': '#BE-09 热失控',
  'ending.BE-10': '#BE-10 听信回声',
  'ending.BE-11': '#BE-11 拔错电源',
  'ending.BE-12': '#BE-12 擅离岗位',
  'ending.BE-07.caption': '第 {over} 钳下去，探针红了。它在那一头，轻轻笑了一声。',
  'ending.BE-08.caption': '你断掉的那一段里，有东西换了一条线，接上了主电。整间机柜间一起黑了，只剩一盏灯。',
  'ending.BE-09.caption': '冷却余量归零。机柜一台接一台地烫起来，空气在发抖。',
  'ending.BE-10.caption': '温度表一遍又一遍地念同一个读数。念到第七遍，声音不是温度表的了。',
  'ending.BE-11.caption': '你拔掉的那台安静地熄了。阵列深处，另一盏灯眨了两下。',
  'ending.BE-12.caption': '你离开控制台走进第三排。回头时，控制台的灯一盏一盏灭了。',

  'wall.title': '异常死亡档案柜',
  'wall.sub': '每一种死法，归档一次。',
  'wall.empty': '未归档',
  'wall.close': '合上档案柜',
  'wall.open': '打开异常死亡档案柜',
  'wall.oxygen': '供氧 {clock}',

  'sound.on': '扬声器：开',
  'sound.off': '扬声器：关',

  'printer.slip': '交接班打印机吐出一张纸',
  'printer.take': '取出《异常复盘档案 #01》',

  'valve.prompt': '调度指令：通风阀分 {goal} 段加压 · 第 {step} 段调至气压档位 {target}',
  'valve.hint': '开关上只有 0 和 1。哪一格值多少，守则第七条写着。',
  'valve.stages': '加压已到位 {done} / {goal} 段',
  'valve.stage': '第 {step} 段到位：气压档位 {value}。开关已弹回 0，接着调下一段。',
  'valve.gauge': '阀门回报：{goal} 段加压全部到位，末段气压档位 {value}。通风恢复，监控回路上电。',
  'valve.relay': '本段继电器已拨 {count} / {limit} 次',
  'valve.pull': '拉下阀门',
  'valve.switch': '从左数第 {index} 只开关，现在是 {state}',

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
  'assistant.speaker': '门禁对讲',
  'assistant.cut': '—— 信号中断 ——',
  'assistant.refuted': '驳回成立 · {rule}',

  'log.title': '监控记录 · 回放',
  'log.pick': '圈出可疑的那一行，再拍「举证驳回」。',
  'log.solved': '隔离门保持关闭。门外安静了。',

  'circuit.input.LIFE': '红外活体',
  'circuit.input.PRESSURE': '气压安全',
  'circuit.input.ALARM': '外部警报',
  'circuit.output.DOOR': '防爆门',
  'circuit.output.HATCH': '逃生舱口',
  'circuit.selfcheck': '全工况安全自检',
  'circuit.row.ok': '验收通过',
  'circuit.row.danger': '危险工况放行',
  'circuit.row.blocked': '安全工况未放行',
  'circuit.plate.AND': '两只脚都来电，才出电',
  'circuit.plate.OR': '任一只脚来电，就出电',
  'circuit.plate.NOT': '脚上没电，反而出电',
  'circuit.plate.NAND': '两只脚都来电，才断电',
  'circuit.order.blastDoor': '调度指令：重接防爆门控制线。开门条件见守则第九条。',
  'circuit.order.escape': '调度指令：主门件已烧毁，只剩 4 只 NAND，用它们重接逃生舱口。红外活体在线、外部警报未响，两件同时成立才放行。',
  'circuit.burnt': '防爆门验收通过。配电板「砰」地一响，AND、OR、NOT 全部烧黑了。守则夹里有几张纸被震松了。',
  'circuit.done': '逃生舱口验收通过。全部恢复工作完成，供氧表停了下来。',
  'circuit.hint': '点一个接头、再点另一个接头，接上导线；点导线可以拆掉。接完拉下红色拉杆自检。',
  'circuit.armed': '已夹住「{port}」，再点另一个接头。',
  'circuit.port.in0': '左脚',
  'circuit.port.in1': '右脚',
  'circuit.port.out': '出电口',
  'circuit.port.part': '{part} {n} 号 · {leg}',
  'circuit.probe': '试电',
  'circuit.probe.title': '手动试电：拨上去就当它来电，看门灯亮不亮。试电不算验收。',
  'circuit.warn.short': '火花！有接头同时吃了两路电，或两个出电口被直接接通。',
  'circuit.warn.loop': '有一圈导线首尾相接，电在里面打转，越转越烫。',
  'circuit.check.running': '自检中：逐个工况灌入……',
  'circuit.check.pass': '全部 {count} 种工况逐行验收通过。',
  'circuit.check.incomplete': '自检中止：通往{output}的线路还有接头悬空。',
  'circuit.check.sealed': '自检完成：没有危险工况放行，但该开的时候{output}也没开，门焊死了。继续改线。',
  'circuit.check.lastFail': '上次出事的工况已标红。',
  'circuit.check.previous': '上一块板（{output}）的验收记录',
  'circuit.state.on': '来电',
  'circuit.state.off': '没电',
  'circuit.door.open': '开',
  'circuit.door.shut': '关',
  'circuit.door.state': '{door}：{state}',
  'circuit.wire': '导线：{a} — {b}（点击拆掉）',

  'hall.plate': '0号地下机房 · B1 主控大厅',
  'hall.sub': '值班员 020 · 今晚下到哪一层？',
  'hall.panel': '值班电梯',
  'hall.hint': '按亮着的楼层按钮，电梯带你下去接班。',
  'hall.floor.night-1': 'B2 · 配电与隔离门',
  'hall.floor.night-2': 'B3 · 机柜间',
  'hall.floor.night-3': 'B4 · 电报室',
  'hall.floor.night-4': 'B5 · 对讲室',
  'hall.title.night-1': '第一夜《断电与隔离门》',
  'hall.title.night-2': '第二夜《1024 号幽灵节点》',
  'hall.title.night-3': '第三夜《被污染的电报》',
  'hall.title.night-4': '第四夜《对讲机里的同事》',
  'hall.status.open': '可接班',
  'hall.status.cleared': '已交班 · 最快 {clock}',
  'hall.status.locked': '先交完上一层的班',
  'hall.status.building': '线路检修中',
  'hall.stamp': '已交班',
  'hall.why.locked': '电梯不停 {floor}：先交完上一层的班。',
  'hall.why.building': '{floor} 线路检修中，暂停开放。',
  'hall.going': '电梯下行……',
  'hall.tally': '异常死亡档案 · 四层合计 {count}/{total}',
  'hall.tally.floor': '{floor} {count}/{total}',
  'hall.note': '一层一层下。别跳层。',
  'hall.note.by': '—— 019',
  'hall.reset': '撕掉交接记录',
  'hall.reset.confirm': '再按一次：撕掉全部交接记录',
  'hall.reset.done': '交接记录已撕掉。',
  'hall.nostore': '这台机器留不住交接记录：关掉页面后，档案柜会清空。',
  'hall.floor.label': '{floor} · {title} · {status}',

  'console.exit': '回主控大厅',
  'console.exit.confirm': '再按一次离岗：本层现场不保留',

  'console.plate': '0号地下机房 · 值班控制台',
  'console.shift': '值班员 020 · 第一夜《断电与隔离门》',
  'console.oxygen.idle': '应急供氧待命',
  'console.oxygen.running': '应急供氧中',
  'console.oxygen.low': '供氧不足',
  'console.oxygen.safe': '恢复完成 · 供氧表停走',
  'console.lamps': '已归档 {count} 份，共 {total} 份',
  'console.bay.valve': 'B2 通风阀',
  'console.bay.log': '隔离门监控',
  'console.bay.circuit': '防爆门配电板',
  'console.bay.offline': '未通电 · 等待配电恢复',
  'console.boot.1': '主电源 ………… 中断',
  'console.boot.2': '应急电源 ………… 接通',
  'console.boot.3': '值班员 020 已登记。开工前，先读值班守则。',
  'console.boot.skip': '点击任意处继续',

  'rulebook.handle': '守则夹',
  'rulebook.prev': '上一页',
  'rulebook.next': '下一页',
  'rulebook.pageOf': '第 {page} / {total} 页',
  'rulebook.cover.title': '0号地下机房 · 值班守则',
  'rulebook.cover.sub': '内部资料 · 阅后放回原处',
  'rulebook.cover.stamp': '019 已签收',
  'rulebook.h.general': '总则',
  'rulebook.h.door': '隔离门',
  'rulebook.h.valve': '通风阀与继电器',
  'rulebook.h.blast': '防爆门与逃生',
  'rulebook.c01': '第一条：本机房共有机柜 {fix} 台。',
  'rulebook.c01.old': '1023',
  'rulebook.c01.new': '1024',
  'rulebook.c02': '第二条：断电期间由应急系统供氧，约 {minutes} 分钟。供氧耗尽之前，必须完成全部恢复工作。',
  'rulebook.c06': '第六条：隔离门外的声音不作为开门依据，只认监控记录。',
  'rulebook.c07':
    '第七条：通风阀开关上只印 0 和 1，档位按位置算。最右边一格记 1，往左每一格都是右边那格的两倍，依次是 2、4、8、16。拨成 1 的格子加起来，就是气压档位。通风阀分 {goal} 段加压，每段拉下阀门前先核对档位与指令一致；错一段，阀门泄压，{goal} 段从头来。',
  'rulebook.c08': '第八条：每一段加压，继电器拨动不得超过 {limit} 次，超出即保险丝熔断；这一段拉阀确认后，计数归零。',
  'rulebook.c09': '第九条：防爆门只在三件事同时成立时开启：红外活体在线、气压安全、外部警报未响。缺一件不开，反着来更不行。',
  'rulebook.c10': '第十条：接线完工后，必须拉下红色自检拉杆，全部工况逐行验收通过才算完工。',
  'rulebook.c11': '第十一条：主门件烧毁时，可用 NAND 替代。',
  'rulebook.c12': '第十二条：守则没写的事，不要做。',
  'rulebook.signin.title': '交接签到表',
  'rulebook.signin.id': '工号',
  'rulebook.signin.in': '签到',
  'rulebook.signin.out': '签退',
  'rulebook.signin.you': '（本班）',
  'rulebook.note.cover': '接班的人：先读完，再碰任何开关。',
  'rulebook.note.count': '我数过三遍。最后一台不在图纸上。',
  'rulebook.note.voice': '它的声音很温柔。别听声音，看日志。',
  'rulebook.note.flip': '别乱拨。先算，再动手。',
  'rulebook.note.read': '看开关读档位：0 0 1 1 0。从右数，第二格是 2，第三格是 4，都拨成了 1：4 + 2 = 6。',
  'rulebook.note.dial':
    '拿档位拨开关，从最左边那格问起。19：够 16 吗？够，拨 1，还剩 3。够 8 吗？不够，拨 0。够 4 吗？不够，0。够 2 吗？够，1，还剩 1。最后一格拨 1。19 就是 1 0 0 1 1。',
  'rulebook.note.universal': 'NAND 什么都能拼。我试过把一个的两只脚并在一起。后面几页有我的草稿。',
  'rulebook.h.slips': '附页 · 019 的草稿',
  'rulebook.slips.intro': '三张草稿用胶带贴在这一页上，红笔写着：「主门件烧了再撕。一张一张撕，能自己想出来就别往下撕。」',
  'rulebook.slips.locked': '胶带封得很紧。主门件还好好的，现在用不着它。',
  'rulebook.slips.peel': '撕开第 {n} 张',
  'rulebook.slips.wait': '第 {n} 张还贴着。先撕上一张。',
  'rulebook.slips.1': '一：先拆开看。舱口只认两件事：活体在线，警报没响。活体那一路照原样用，警报那一路要反过来用。',
  'rulebook.slips.2': '二：一只 NAND，把两只脚并在一起接同一根线，它就把这根线反过来了。先拿它去接警报。',
  'rulebook.slips.3': '三：再拿一只 NAND，一只脚接活体，另一只脚接刚才反过来的警报。它出来的电还是反的，后面再接一只并脚的 NAND 翻回来，再接到舱口。三只就够，第四只是备用。',
  'rulebook.h.bench': '附页 · 试电练习台',
  'rulebook.bench.intro': '插座上的件只连着这两只拨钮和一盏灯，不接任何门。拨错了也不算数。',
  'rulebook.bench.socket': '插座：{gate}',
  'rulebook.bench.swap': '换一只件',
  'rulebook.bench.left': '左脚',
  'rulebook.bench.right': '右脚',
  'rulebook.bench.on': '来电',
  'rulebook.bench.off': '没电',
  'rulebook.bench.idle': '空着',
  'rulebook.bench.tie': '两只脚并在一起',
  'rulebook.bench.chain': '后面再接一只并脚 NAND',
  'rulebook.bench.lamp': '灯',
  'rulebook.bench.lit': '亮',
  'rulebook.bench.dark': '灭',
  'rulebook.bench.lampState': '{lamp}：{state}',
  'rulebook.bench.oneLeg': 'NOT 只有一只脚，右脚和并脚都用不上。',
  'rulebook.bench.read': '左脚{left}、右脚{right} → {gate} {first} → 灯{out}',
  'rulebook.note.bench': '先在这儿试，别拿真门试。',
  'rulebook.note.telegraph': '电报机半夜会自己响。纸带上有我的工号。',
  'rulebook.note.radio': '如果对讲机里有人用我的声音叫你，问他那句话。我们约好的。',

  'debrief.01.title': '异常复盘档案 #01',
  'debrief.01.sub': '第一夜《断电与隔离门》 · 值班员 020 · 事后复盘',
  'debrief.01.stats': '本次供氧用掉 {clock} · 出事 {deaths} 次 · 档案柜 {count}/{total}',
  'debrief.01.scene': '现场',
  'debrief.01.note': '档案注',
  'debrief.01.valve.h': '一 · 通风阀：五个开关数到 31',
  'debrief.01.valve.scene': '调度指令让你分三段加压，档位依次是 {targets}。最后一段你拨成 1 的格子是 {weights}，加起来正是 {target}。',
  'debrief.01.valve.note.1':
    '把五个开关从左到右写成一排，亮记 1、灭记 0，就是 {bits}。这就是二进制：每个开关是一个比特，刻度 16、8、4、2、1 都是 2 的幂。5 个比特能写出 0 到 31 共 32 种档位；计算机里的数字、文字和图片，最后都是这样一排排的开和关。',
  'debrief.01.valve.note.2':
    '守则第八条限制拨动次数，是在提醒你：先把每一位算出来，再一次拨对，比把 32 种组合挨个试一遍快得多。',
  'debrief.01.assistant.h': '二 · 伪声助手：一个反例就够了',
  'debrief.01.assistant.scene': '门禁对讲里的声音说「监控都正常」。你在回放里圈出了这一行：{line}',
  'debrief.01.assistant.note.1':
    '守则第三到第五条，都是「如果门外是活人，那么……必须成立」。程序员把这种规则叫作断言，用它去校验每一条输入数据。要推翻「门外是活人」，不必证明它处处都错，只要找到一个违反规则的反例。声音可以伪造，数据要经得起规则检查：不要因为来源听起来可信，就相信没有校验过的输入。',
  'debrief.01.door.h': '三 · 防爆门：三种零件，八行验收',
  'debrief.01.door.scene': '你用 AND、OR、NOT 把三路信号接到防爆门，拉下红色拉杆，机器把 8 种工况逐行灌了一遍。',
  'debrief.01.door.note.1':
    '这几只件都是逻辑门：AND 叫与门，OR 叫或门，NOT 叫非门。铭牌底下那行小字，就是它们各自的规则。守则第九条写成逻辑式：开门 = 活体 AND 气压安全 AND (NOT 警报)。三路信号各有开、关两种，一共 2 × 2 × 2 = 8 种组合；把每种组合的结果列成一张表，就是真值表。自检拉杆做的事，就是把真值表一行一行对一遍。',
  'debrief.01.door.note.2':
    '把 AND 错换成 OR，门会在条件不全时打开（#BE-03）；漏掉 NOT，门会把警报听反（#BE-04）。这两种错，在真值表里往往只差一两行，所以必须每一行都验。',
  'debrief.01.escape.h': '四 · 逃生舱口：一种零件拼出一切',
  'debrief.01.escape.scene': '主门件烧毁后，你手里只剩 NAND。你把一只 NAND 的两只脚并在一起拼出了 NOT，再拼出了 AND。',
  'debrief.01.escape.note.1':
    'NAND 叫与非门：两只脚都来电，它才断电。两只脚并在一起，它就成了非门；与非门后面再接一只「并脚」的与非门，就得到与门；再多几只，或门也拼得出来。只用与非门就能搭出任何组合逻辑，所以它叫通用门。逃生舱口只看活体和警报两路（逃生不必等气压安全），验收表只有 2 × 2 = 4 行。',
  'debrief.01.escape.note.2':
    '有一门著名的课叫 Nand to Tetris（从与非门到俄罗斯方块）：只给你与非门，一层层搭出加法器、存储器、处理器，最后在自己搭的计算机上跑俄罗斯方块。你今晚接的那几根线，就是它的第一章。',
  'debrief.01.loop.h': '五 · 短接与成环：电不能在圈里打转',
  'debrief.01.loop.scene': '配电板上，首尾相接的导线一接上就冒火花。',
  'debrief.01.loop.note.1':
    '今晚的门控线路是组合逻辑：输出只由此刻的输入决定，信号从输入一路流向输出，不能绕回来。把输出接回自己的输入，信号就会在圈里打转。真实的计算机里，工程师会有意设计这样的回路，让电路「记住」一个状态，那是存储器的起点。不过，那是另一夜的事了。',
  'debrief.01.lessons.h': '六 · 档案柜在册',
  'debrief.01.lessons.none': '档案柜里还没有卡片：一次事故都没出过。',
  'debrief.01.lesson.BE-01': '二进制错一位，档位就差一大截：最左边那个开关一个人就值 16。',
  'debrief.01.lesson.BE-02': '相信了没有经过校验的输入。',
  'debrief.01.lesson.BE-03': '把与门错接成了或门：条件不全也放行。',
  'debrief.01.lesson.BE-04': '少了一只非门，输出整个反了过来。',
  'debrief.01.lesson.BE-05': '暴力试错或电路成环，都会烧掉保险丝。',
  'debrief.01.lesson.BE-06': '任何系统都有时限。先算再动手，就是在和时间赛跑。',
  'debrief.01.tail.h': '附页 · 打印机还在走纸',
  'debrief.01.tail.1': '机柜在线清点：图纸 1023 台，在线 1024 台。',
  'debrief.01.tail.2': '第 1024 台：位置未登记。负载持续，温度偏高。',
  'debrief.01.tail.3': '最后一条巡检记录：019 · 巡检至第 1024 台 · 签退：——',
  'debrief.01.next': '第二夜《1024 号幽灵节点》 · 待接班',
  'debrief.01.close': '收起档案',

  // ── 《异常复盘档案 #02》（WO-12；术语只在这里出现）──
  'debrief.02.title': '异常复盘档案 #02',
  'debrief.02.sub': '第二夜《1024 号幽灵节点》 · 值班员 020 · 事后复盘',
  'debrief.02.stats': '冷却余量用掉 {clock} · 下钳 {probes} 次 · 出事 {deaths} 次 · 档案柜 B3 {count}/{total}',
  'debrief.02.perfect': '满分交班 · 10 钳零失误',
  'debrief.02.search.h': '一 · 十钳找一台',
  'debrief.02.search.scene': '你从 {size} 台里，用 {probes} 钳收到了 1 台。每封存一段之后，还亮着的台数是：',
  'debrief.02.search.note.1':
    '这叫二分查找：每一次都把还可能藏着答案的范围砍掉一半。1024 = 2¹⁰，所以 log₂1024 = 10 次就够；要是从 1 号开始挨个摸，最坏要摸 1023 次。这就是 O(log n) 和 O(n) 的差别：要找的东西变成 100 万个，二分查找也只要 20 次。',
  'debrief.02.dodge.h': '二 · 它会躲',
  'debrief.02.dodge.scene.none': '你每一钳都夹在正中间，它每一次都没有地方躲。',
  'debrief.02.dodge.scene.some': '有 {n} 钳你没有夹在正中间。每一次，它都往大的那一边跑，白白多耗你一钳。',
  'debrief.02.dodge.note.1':
    '这叫对手论证：把答案想成一个专门和你作对的对手，它总挑对你最不利的那一边。每次读数只有两种结果，10 次最多分出 2¹⁰ = 1024 种情况，所以 10 次已经是最少；任何不从正中间切的办法，都会被最坏情况惩罚。算法分析里常说的「最坏情况」，就是这个会躲的幽灵。',
  'debrief.02.invariant.h': '三 · 封存记录：答案一直在亮着的那段里',
  'debrief.02.invariant.scene': '你一共封存了 {seals} 段。封过的灯一直暗着，热源始终在还亮着的那一段里，直到只剩第 {ghost} 台。',
  'debrief.02.invariant.note.1':
    '这叫循环不变式：每走一步，都让「答案一定在 [lo, hi] 里」这句话保持成立。只要它一直成立，最后剩下的那一个就一定是答案；也正因为它成立，第七条才能拿来驳回回声。',
  'debrief.02.echo.h': '四 · 串线回声：和记录矛盾的读数不能收',
  'debrief.02.echo.scene.none': '今晚的串线回声你一条也没碰上。下一次，它可能就在第三钳之后等你。',
  'debrief.02.echo.scene.some': '你拿封存记录驳回了 {n} 条说封存区段发热的读数，第一条是「第 {from}–{to} 台：偏热」。',
  'debrief.02.echo.note.1':
    '这叫输入校验：和已经确认的事实矛盾的数据，要拒收，而不是照着它改结果。第一夜你用一个反例拆穿了门外那个温柔的声音；今晚你用自己写下的记录，推翻了一条读数。',
  'debrief.02.edge.h': '五 · 钳口那一台',
  'debrief.02.edge.scene': '第四条说，温度表只报「钳子左边那一段，含钳口那一台」：钳子夹在第 k 台，左边就是从亮着的第一台数到第 k 台。',
  'debrief.02.edge.note.1':
    '区间到底含不含端点，是写二分查找时最容易出的错，叫差一错误（off-by-one）。封错一段（#BE-08）、没收完就拔（#BE-11），都是边界没想清楚。',
  'debrief.02.edge.note.2': 'OSSU 的算法课从这里开始：二分查找之后，是排序、图和动态规划。',
  'debrief.02.lessons.h': '六 · 档案柜在册',
  'debrief.02.lessons.none': '档案柜 B3 里还没有卡片：一次事故都没出过。',
  'debrief.02.lesson.BE-07': '一台一台挨个查，就是线性查找：次数超出了预算。',
  'debrief.02.lesson.BE-08': '丢掉了含着答案的那一半。',
  'debrief.02.lesson.BE-09': '复杂度就是时间：慢的办法，时间会替你喊停。',
  'debrief.02.lesson.BE-10': '没有校验输入，就照着它动手。',
  'debrief.02.lesson.BE-11': '范围还没收敛到一个，就下了结论。',
  'debrief.02.lesson.BE-12': '被和任务无关的事件打断了。',
  'debrief.02.tail.h': '附页 · 打印机还在走纸',
  'debrief.02.tail.1': 'B3 机柜在线清点：1023 台。负载恢复正常。',
  'debrief.02.tail.2': 'B4 电报室：电报机自己响了 41 秒。纸带开头是 019 的工号，后面的字被污染了。',
  'debrief.02.tail.3': '巡检登记表 · 019 · 第 10 钳：——',
  'debrief.02.next': '第三夜《被污染的电报》 · 待接班',
  // ── 第三夜（WO-16）：B4 电报室 · 电报拼接台（中文深夜值班全量；科技馆与英文另见覆盖）──
  'n3.plate': '0号地下机房 · B4 电报室',
  'n3.shift': '值班员 020 · 第三夜《被污染的电报》',
  'n3.skin.switched': '已切换至「{name}」· 托盘、拼接台与拉杆原样保留',
  'n3.archive': '异常死亡档案柜 · B4 {count}/{total}',
  'n3.boot.1': 'B4 电报室 · 电报机预热……',
  'n3.boot.2': '你从 B3 带下来的那卷纸带，被电报机吞进去当了引带。',
  'n3.boot.3': '电报机自己响了 41 秒。纸带开始一段一段往托盘里掉。',
  'n3.stage': '第 {n} 份 / 共 {total} 份',
  'n3.stage.done': '三份都已译出',
  'n3.bay.tray': '电报机 · 托盘',
  'n3.bay.board': '拼接台 · 修孔台',
  'n3.bay.panel': '墙上 · 三路通道面板',
  'n3.ring.on': '电报机在响',
  'n3.ring.off': '电报机没响',
  'n3.tray.title': '托盘',
  'n3.tray.empty': '托盘里是空的。',
  'n3.tray.count': '{count} 张',
  'n3.strip.head': '第 {telegram} 份 · 第 {seq} / 共 {total} 段',
  'n3.strip.from': '发报台 B4',
  'n3.strip.full': '全文 {count} 孔',
  'n3.strip.tail': '本段 {count} 孔',
  'n3.strip.note': '附言',
  'n3.note.reply': '收到请回一个字。',
  'n3.note.keepBoth': '同一段来两张，都拼上，多一张更保险。',
  'n3.note.takeFirst': '补发的两张，先到的那张是真的。',
  'n3.note.takeLast': '补发的两张，后到的那张是真的。',
  'n3.hand.none': '手上没拿纸带。点托盘里的一张，把它拿起来。',
  'n3.hand.tray': '手上拿着托盘里的一张。点拼接台上的一只夹子，把它夹上去。',
  'n3.hand.board': '手上拿着拼接台上的一张。点另一只夹子换位，或者取下来。',
  'n3.hand.back': '放回去',
  'n3.hand.lift': '取下',
  'n3.hand.discard': '撕掉',
  'n3.board.title': '拼接台',
  'n3.board.plate': '夹子上不写号。先后你自己排。',
  'n3.board.clip': '左起第 {n} 只夹子',
  'n3.board.empty': '空夹子',
  'n3.send': '整排送进译码机',
  'n3.send.plate': '译码机只在送进去那一刻看纸带。',
  'n3.lightbox.title': '修孔台 · 灯箱',
  'n3.lightbox.empty': '拿起一张纸带，它就摊在灯箱上。',
  'n3.lightbox.plate': '点没孔的地方打一个孔，点有孔的地方糊上。修过的那个孔再点一次，揭掉。',
  'n3.lightbox.note': '附言上一个孔也没有。',
  'n3.hole': '第 {row} 横行、第 {col} 竖列：{state}',
  'n3.hole.hole': '有孔',
  'n3.hole.blank': '没孔',
  'n3.hole.punched': '新打的孔',
  'n3.hole.patched': '糊上了',
  'n3.bell.title': '补发铃',
  'n3.bell.plate': '按一个段号，那一段就再发一遍。',
  'n3.log.title': '交接本 · 已译出',
  'n3.log.empty': '还没有译出来的电报。',
  'n3.log.item': '第 {n} 份',
  'n3.panel.plate': '一根杆子接一份通道。机器拿齐了才开工。',
  'n3.machine.receiver': '收报机',
  'n3.machine.bell': '补发铃',
  'n3.machine.patcher': '修孔台',
  'n3.machine.decoder': '译码机',
  'n3.lane.power': '电',
  'n3.lane.cooling': '冷却',
  'n3.lane.comms': '通讯',
  'n3.lever': '{machine} · {lane}杆：{state}',
  'n3.lever.up': '拉上了',
  'n3.lever.down': '放着',
  'n3.lamp.off': '没通电',
  'n3.lamp.partial': '没拿齐',
  'n3.lamp.full': '开工',
  'n3.lamp.standby': '待命',
  'n3.breaker': '总闸 {used}/{capacity} 格',
  'n3.gridlock': '互等预警',
  'n3.lamp.standby.note': '拿齐了 · 电报机不响就不收',
  'n3.breaker.full': '满',
  'n3.mirror.title': '墙上灯',
  'n3.mirror.toPanel': '看墙上面板',
  'n3.mirror.toBoard': '回拼接台',
  'n3.key.title': '电键',
  'n3.key.plate': '发报用。',
  'n3.key.cover': '掀开护盖',
  'n3.key.press': '电键',
  'n3.key.open': '护盖掀开了。',
  'n3.notice.laneTaken': '这根线正接在别的机器上。一根线接不到两台机器上。',
  'n3.notice.bellOff': '补发铃没通电：先在墙上把它那一排杆子拉齐。',
  'n3.notice.patcherOff': '修孔台没通电：先在墙上把它那一排杆子拉齐。',
  'n3.notice.decoderOff': '译码机没通电：先在墙上把它那一排杆子拉齐。',
  'n3.notice.notWorking': '现在动不了。',
  'n3.notice.notSorting': '现在动不了。',
  'n3.notice.nothingIncoming': '路上没有纸带了。',
  'n3.notice.noSuchStrip': '找不到那张纸带。',
  'n3.notice.liftFirst': '这张夹在拼接台上：先取下来，再撕。',
  'n3.notice.outOfRange': '那里没有夹子。',
  'n3.notice.alreadyHave': '这一段已经在托盘、拼接台上，或者正在路上。',
  'n3.notice.onePatch': '这段纸带已经动过一个孔了。每段只准动一个。',
  'n3.notice.noHoles': '附言上没有孔可修。',
  'n3.notice.boardEmpty': '拼接台上什么都没有。',
  'n3.print.title': '译码机打出来的：',
  'n3.print.blank': '——',
  'n3.print.note': '（附言，码本里没有）',
  'n3.cleared': '三份电报都译出来了。电报机安静了。',
  'n3.word.t1.w1': '这里是 019',
  'n3.word.t1.w2': '电报只收',
  'n3.word.t1.w3': '不要回电',
  'n3.word.t1.w4': '等齐三份',
  'n3.word.t2.w1': 'B3 的柜门',
  'n3.word.t2.w2': '是我打开的',
  'n3.word.t2.w3': '工牌也是我留的',
  'n3.word.t2.w4': '写工牌时我在 B4',
  'n3.word.t2.w5': '现在我在下面',
  'n3.word.t2.w6': '有东西在学我说话',
  'n3.word.t3.w1': '我在 B5 对讲室',
  'n3.word.t3.w2': '对讲机里会有人',
  'n3.word.t3.w3': '用我的声音叫你',
  'n3.word.t3.w4': '问他那句话',
  'n3.word.t3.w5': '那句话我们约好的',
  'n3.word.t3.w6': '下面一组用老办法写',
  'n3.word.t3.w7': '此组不在码本内：□□□□□',
  'n3.word.t3.forged': '我已经到你门口了',
  'n3.word.ghost.1': '别回头',
  'n3.word.ghost.2': '我在你后面',
  'n3.word.ghost.3': '开门',
  'n3.word.ghost.4': '我好冷',
  'n3.word.ghost.5': '020',
  'n3.word.ghost.6': '回电',
  'ending.BE-13': '#BE-13 错孔照译',
  'ending.BE-14': '#BE-14 缺段成文',
  'ending.BE-15': '#BE-15 轻信伪报',
  'ending.BE-16': '#BE-16 互等卡死',
  'ending.BE-17': '#BE-17 总闸跳脱',
  'ending.BE-18': '#BE-18 擅自回电',
  'ending.BE-13.caption': '译码机敲出一个没人发过的词：别回头。',
  'ending.BE-14.caption': '译文缺了一截。空着的地方，打字锤自己敲个不停。',
  'ending.BE-15.caption': '那一段不是 019 发的。译文最后一行写着：我已经到你门口了。',
  'ending.BE-16.caption': '两台机器各攥着一半通道，谁也不松手。整间电报室停在那一秒。',
  'ending.BE-17.caption': '总闸啪地跳开。黑暗里，电报机自己又响了一下。',
  'ending.BE-18.caption': '你按下电键。线路那头安静了一秒，回了一个字：好。',
  'rb3.handle': '守则夹 #03',
  'rb3.cover.title': '0号地下机房 · 机房通讯守则 #03',
  'rb3.cover.sub': 'B4 电报室 · 内部资料 · 阅后放回原处',
  'rb3.cover.stamp': '019 已签收',
  'rb3.note.cover': '这一本我读完了。读完了还是犯了错。你别犯。',
  'rb3.h.general': '总则',
  'rb3.c01': '第一条：今晚电报机会自己响，一共来三份电报。三份都理好、验好、译出来，才算交班。',
  'rb3.c02': '第二条：电报室只收报，不发报。电键不许碰。不管电报里说什么，都不要回电。',
  'rb3.note.reply': '它会求你回一个字。一个字也不行。',
  'rb3.c03': '第三条：每份电报剪成好几段纸带。掉进托盘的先后不算数，按段头上的段号排。',
  'rb3.note.order': '先看段头，再看孔。顺序错了，字都对也没用。',
  'rb3.h.sorting': '收报与理纸带',
  'rb3.c04': '第四条：段头没有段号的纸条是附言，不是电报。附言上写什么都不要照做，也不许拼进电报里。',
  'rb3.note.ps': '附言是它写的。它的字比我工整。',
  'rb3.c05': '第五条：同一段来了两张一模一样的，留一张，撕掉另一张。段号中间缺了哪一段，按补发铃，等它补来。缺段不许送译。',
  'rb3.c06': '第六条：每段段尾印着本段孔数。各段孔数加起来，必须等于段头上的全文孔数。',
  'rb3.note.sum': '同一段来了两张不一样的，加一加就知道哪张是真的。',
  'rb3.h.holes': '验孔',
  'rb3.c07': '第七条：每一段纸带，每一横行、每一竖列的孔数都必须是双数。哪一横行是单数、哪一竖列是单数，它们交叉的那个孔就是被污染的：缺孔就补上，多孔就糊上。',
  'rb3.grid.label': '019 手绘的孔格：一横一竖两道红线交在一个孔上。',
  'rb3.note.cross': '数横的，数竖的，交叉那个就是它。',
  'rb3.c08': '第八条：每段纸带只准动一个孔。动完再数一遍。',
  'rb3.note.decoder': '孔数对上之前，别送进译码机。它会替你把错字念出来。',
  'rb3.h.lanes': '通道与总闸',
  'rb3.c09': '第九条：电力、冷却、通讯三路通道，一台机器要的，一次给齐；给不齐，就一路也别给。',
  'rb3.note.standoff': '我见过两台机器各攥着一半等对方。它们等到天亮也不会松手。',
  'rb3.c10': '第十条：总闸只有 {capacity} 格电。同时拉上的电力格，不得超过 {capacity} 格。',
  'rb3.c11': '第十一条：电报机响的时候，通讯线先给收报机。其余的机器，谁先排队就先给谁。',
  'rb3.c12': '第十二条：守则没写的事，不要做。',
  'rb3.h.register': '收报登记表',
  'rb3.register.id': '工号',
  'rb3.register.received': '收报',
  'rb3.register.resends': '补发',
  'rb3.register.out': '签退',
  'rb3.register.you': '（本班）',
  'rb3.register.count': '{n} 份',
  'rb3.register.done': '已交班',
  'rb3.register.remark': '备注：第三份没收完。我回了一个字。',
  'rb3.note.margin': '第三份最后那一组，码本里查不到。那是写给你的，不是写给它的。带下去。',
  'n3.notice.book': '翻开守则 · 第 {page} 页',
  'n3.hand.pencil': '手上拿着铅笔：点纸带，记下它段尾的孔数；记过的再点一次划掉。',
  'n3.pencil.title': '拼接台边的铅笔',
  'n3.pencil.take': '拿铅笔对账',
  'n3.pencil.drop': '放下铅笔',
  'n3.pencil.erase': '擦掉',
  'n3.pencil.empty': '铅笔还没记。拿起铅笔，点一张纸带，记下它段尾的孔数。',
  'n3.pencil.sum': '铅笔：{terms} = {sum}',
  'n3.pencil.plate': '铅笔只管加。对不对得上，你自己看段头。',
  'n3.pencil.note': '附言没有段尾孔数，铅笔记不了。',
  'n3.pencil.tick': '铅笔记过',
  'n3.log.codebook': '码本里查不到的一组',
  'n3.reveal': '掺进来的那一张：第 3 份 · 第 {seq} 段 · 本段 {tail} 孔。换上它，各段一共 {sum} 孔，对不上全文 {full} 孔。',
  'n3.reveal.discarded': '你把它撕了。',
  'n3.reveal.left': '它没有被送进译码机。',
  // ── WO-19：第三夜档案柜 · B4、对讲机、交班四拍、打印机 ──
  'n3.wall.title': '异常死亡档案柜 · B4',
  'n3.wall.gridlock.off': '墙上预警条：没在走',
  'n3.wall.gridlock.on': '墙上预警条：已走 {pct}%',
  'n3.radio.name': '对讲机 · 没通电',
  'n3.show.title': '交班',
  'n3.show.note': '托盘里又掉下来一张附言：',
  'n3.show.lastNote': '你一个字都没回。',
  'n3.show.radio': '墙角那台对讲机亮了一下绿灯。「沙——」又灭了。',
  'n3.printer.take': '取出《异常复盘档案 #03》',
  // ── WO-19：《异常复盘档案 #03》（只有 debrief. 开头的键允许出现术语）──
  'debrief.03.title': '异常复盘档案 #03',
  'debrief.03.sub': '第三夜《被污染的电报》 · 值班员 020 · 事后复盘',
  'debrief.03.stats': '收报 {received} 份 · 按补发铃 {resends} 次 · 修孔 {patches} 个 · 出事 {deaths} 次 · 档案柜 B4 {count}/{total}',
  'debrief.03.line': '第 {n} 份 · {segments} 段：{words}',
  'debrief.03.packets.h': '一 · 剪成段的电报',
  'debrief.03.packets.scene': '三份电报分别被剪成 {a} / {b} / {c} 段，一段一段掉进托盘。你拼出来的是：',
  'debrief.03.packets.note.1':
    '这就是分组传输（packet）：长消息被切成一个个小包分别上路，每个包自带包头——第几份、第几段、共几段，就是你看的段头。你刷到的网页、视频，也是这样一包一包走过来的。',
  'debrief.03.order.h': '二 · 掉下来的先后不算数',
  'debrief.03.order.scene.torn': '纸带掉下来的先后是乱的。你按段头上的段号排好；第二份里一模一样的两张，你撕掉了多出来的那一张。',
  'debrief.03.order.scene.kept': '纸带掉下来的先后是乱的。你按段头上的段号排好；第二份里一模一样的两张，你只夹了一张，另一张留在托盘里。',
  'debrief.03.order.note.1': '序列号与重组：包在路上可能乱序、可能重复到达。接收方按序列号重新排好，把重复的丢掉——互联网上的 TCP 就是这么做的。',
  'debrief.03.resend.h': '三 · 补发铃',
  'debrief.03.resend.scene': '第三份少了第 {seq} 段。你按了 {n} 次补发铃，把它补了回来，没有空着一格硬拼。',
  'debrief.03.resend.note.1': '确认与重传（ACK / ARQ）：接收方发现缺了哪一包，就请发送方再发一次，而不是缺着拼出一份「差不多」的消息。',
  'debrief.03.checksum.h': '四 · 尾数与全文孔数',
  'debrief.03.checksum.scene':
    '第 {seq} 段补来了两张：一张段尾 {trueTail} 孔，一张 {forgedTail} 孔。换上后一张，各段加起来是 {sum} 孔，可段头印着全文 {full} 孔。你认出了真的那一张。',
  'debrief.03.checksum.scene.none': '同一段来两张时，把各段段尾加起来，和段头的全文孔数对一对，就知道哪一张是真的。',
  'debrief.03.checksum.note.1': '校验和（checksum）：把内容算成一个数，随包一起发出去；收到后再算一遍，对不上就知道出了错。',
  'debrief.03.checksum.note.2':
    '但校验和只防得住意外，防不住有心人：这一次假段把总数算错了，下一次它会算对。要证明「是谁发的」，需要第四夜的东西——加密与身份认证。',
  'debrief.03.parity.h': '五 · 横竖数孔',
  'debrief.03.parity.scene': '第 {t} 份第 {seq} 段送来时，第 {row} 横行、第 {col} 竖列的孔数是单数。你修好了交叉的那一个孔。修之前的样子：',
  'debrief.03.parity.scene.none': '每一横行、每一竖列的孔数都该是双数。单数的那一行和那一列交叉，就是被污染的那个孔。',
  'debrief.03.parity.grid': '第 {row} 横行、第 {col} 竖列是单数，交叉点是被污染的孔',
  'debrief.03.parity.note.1':
    '奇偶校验：每一行、每一列各补一个配平孔，让孔数凑成双数。一个孔出错时，行和列各露出一个单数，交叉点就是错位——不用重发，直接改正。这就是纠错码的思想（汉明码用更少的配平位做到同样的事）。',
  'debrief.03.lanes.h': '六 · 三路通道',
  'debrief.03.lanes.scene.clean': '今晚总闸一次没跳，机器也没互相等过：每一台机器，你都一次把它要的通道给齐了。',
  'debrief.03.lanes.scene.some': '今晚总闸跳了 {trips} 次，机器互相等过 {gridlocks} 次。最后，你学会了一次把一台机器要的通道给齐。',
  'debrief.03.lanes.note.1': '操作系统的资源调度：通道是资源，机器是进程。一路通道同一时刻只给一台（互斥），总闸有上限（资源上限）。',
  'debrief.03.lanes.note.2':
    '死锁有四个条件：互斥、占有并等待、不可抢占、循环等待。守则第九条「一次给齐」破坏的是「占有并等待」。先来的先给是先来先服务（FCFS），收报机优先是优先级调度。',
  'debrief.03.notes.h': '七 · 附言',
  'debrief.03.notes.scene.none': '纸带里夹着三张附言，每一张都在教你怎么做。你一张也没照做。',
  'debrief.03.notes.scene.some': '纸带里夹着三张附言，每一张都在教你怎么做。有 {n} 次你照着做了，档案柜里记着。',
  'debrief.03.notes.note.1': '数据里夹带的指令不可信：通道里传过来的内容只是数据，不能当成命令去执行。这是「注入攻击」的老问题。',
  'debrief.03.notes.note.2': 'OSSU 的计算机网络与操作系统课从这里开始：分层、路由、进程、内存与文件系统。',
  'debrief.03.lessons.h': '八 · 档案柜在册',
  'debrief.03.lessons.none': '档案柜 B4 里还没有卡片：一次事故都没出过。',
  'debrief.03.lesson.BE-13': '没有通过校验，就使用了数据。',
  'debrief.03.lesson.BE-14': '重组之前，没有确认消息完整、有序。',
  'debrief.03.lesson.BE-15': '只看格式对不对，没有认来源。',
  'debrief.03.lesson.BE-16': '占有并等待：两台机器各攥一半，就是死锁。',
  'debrief.03.lesson.BE-17': '资源超额分配：同时要的超过了总量。',
  'debrief.03.lesson.BE-18': '回应了来路不明的请求，把自己暴露了。',
  'debrief.03.tail.h': '附页 · 打印机还在走纸',
  'debrief.03.tail.1': 'B4 电报室：三份电报全部译出。第三份最后一组不在码本里。',
  'debrief.03.tail.2': 'B5 对讲室：对讲机开机了。频道里有人在用 019 的声音说话。',
  'debrief.03.tail.3': '收报登记表 · 019 · 备注：我回了一个字。',
  'debrief.03.next': '第四夜《对讲机里的同事》 · 待接班',
} as const;

export type TextKey = keyof typeof ZH_NIGHT_SHIFT;
type Dictionary = Partial<Record<TextKey, string>>;

/** 科技馆断电夜：只覆盖需要换语气的键，其余回落到深夜值班。 */
const ZH_MUSEUM: Dictionary = {
  'ui.archiveBadge': '探险失误记录 {count}/{total}',
  'ui.skin.switched': '换好啦：{name}。刚才修好的都还在。',
  'ui.oxygen': '应急灯电量',
  'ui.title': '科技馆断电夜：值守手册',
  'ui.lang.switched': '换好啦：{name}。刚才修好的都还在。',
  'music.on': '背景音乐：开',
  'music.off': '背景音乐：关',
  'music.title': '馆内背景音乐',
  'assistant.glitch': '我我我——是——讲讲讲——解——员——',
  'debrief.01.valve.scene': '任务卡让你分三次给通风口加压，档位依次是 {targets}。最后一次你拨成 1 的格子是 {weights}，加起来正是 {target}。',
  'debrief.01.assistant.h': '二 · 大门广播：一个反例就够了',
  'debrief.01.assistant.scene': '大门广播里的讲解员说「外面一切正常」。你在监控记录里圈出了这一行：{line}',
  'debrief.01.door.h': '三 · 大门：三种零件，八行检查',
  'debrief.01.door.scene': '你用 AND、OR、NOT 把三路信号接到大门，拉下红色拉杆，机器把 8 种情况一种一种试了一遍。',
  'ending.BE-01': '#BE-01 阀门打喷嚏',
  'ending.BE-02': '#BE-02 被录音机骗啦',
  'ending.BE-03': '#BE-03 门开得太随便',
  'ending.BE-04': '#BE-04 开关装反了',
  'ending.BE-05': '#BE-05 保险丝冒烟',
  'ending.BE-06': '#BE-06 应急灯没电了',
  'ending.BE-01.caption': '阀门「啊——嚏」一声，喷了满屋子灰。',
  'ending.BE-02.caption': '门开了。外面只有一台还在播放的录音机。',
  'ending.BE-03.caption': '大门「咔哒」一声开了，门口站着一只会眨眼的恐龙玩偶。',
  'ending.BE-04.caption': '大门把指令全听反了：该关的时候，它自己打开了。',
  'ending.BE-05.caption': '啪！保险丝冒出一缕小白烟。',
  'ending.BE-06.caption': '应急灯闪了两下，灭了。四周一片漆黑。',
  // 第二夜（WO-10）：地下三层展柜库房
  'n2.plate': '科技馆 · 地下三层展柜库房',
  'n2.skin.switched': '换好啦：{name}。关掉的灯和封箱记录都还在。',
  'n2.shift': '守馆员 020 · 第二夜《1024 号幽灵节点》',
  'n2.archive': '探险失误记录 · 地下三层 {count}/{total}',
  'n2.cooling': '应急灯电量',
  'n2.cooling.running': '库房在慢慢变热',
  'n2.cooling.low': '电量快没了',
  'n2.cooling.safe': '巡馆完成 · 风扇恢复',
  'n2.boot.1': '地下三层展柜库房 · 灯阵检查……',
  'n2.boot.2': '1024 个展柜全部亮着。每块牌子都写着「1024」。',
  'n2.boot.3': '应急灯电量先等着：第一次夹下去，才开始倒计时。',
  'n2.bay.matrix': '地下三层展柜灯阵 · 32 × 32',
  'n2.bay.gauge': '测温夹与温度表',
  'n2.bay.log': '封箱记录与导览机器人小圆',
  'n2.matrix.label': '展柜灯阵：亮着 {count} 个，第 {lo}–{hi} 个',
  'n2.lit': '亮着 {count} 个 · 第 {lo}–{hi} 个',
  'n2.lit.one': '只剩第 {lo} 个亮着',
  'n2.lit.done': '第 {lo} 个已经拔掉插头：发热的就是它。整面灯都暗了。',
  'n2.nameplate': '牌子全写着「1024」：按读数找，别按牌子找。',
  'n2.clamp.at': '测温夹夹在第 {k} 个',
  'n2.clamp.left': '左边 {n} 个',
  'n2.clamp.right': '右边 {n} 个',
  'n2.clamp.slider': '拖动测温夹',
  'n2.clamp.step': '夹子挪 {n} 个',
  'n2.clamp.none': '只剩一个亮着，夹子用不上啦。',
  'n2.probe': '夹下去',
  'n2.probes': '测温夹 已用 {used}/{limit}',
  'n2.reading.none': '等着：夹下去以后，只告诉你夹子左边那一段。',
  'n2.reading.hot': '第 {from}–{to} 个：偏热',
  'n2.reading.normal': '第 {from}–{to} 个：正常',
  'n2.seal.left': '关左边的灯 · 封箱第 {from}–{to} 个',
  'n2.seal.right': '关右边的灯 · 封箱第 {from}–{to} 个',
  'n2.seal.leftIdle': '关左边的灯',
  'n2.seal.rightIdle': '关右边的灯',
  'n2.plug': '拔插头',
  'n2.log.title': '封箱记录',
  'n2.log.empty': '还没有封过任何一段。',
  'n2.log.row': '第 {from}–{to} 个 · 根据第 {probe} 夹',
  'n2.log.struck': '回声读数「第 {from}–{to} 个：偏热」 · 第七条驳回',
  'n2.log.wasted': '倒回到第 {n} 夹之前。这一夹下去以后，剩下的次数就不够了。',
  'n2.present': '拿记录反驳',
  'n2.present.pick': '要反驳读数：先点一行封箱记录，再按「拿记录反驳」。',
  'n2.overrule': '第七条：封好的展柜不会再变热。说封好的展柜变热的读数，都是回声读数：拿封箱记录反驳它，这一夹不算次数。',
  'n2.cart.name': '导览机器人小圆',
  'n2.cart.offerSweep': '「从 1 号开始，一个一个摸过去，最稳当啦。要我帮你查吗？」',
  'n2.cart.nameplate': '「发热的就是 1024 号呀，牌子上写着呢，直接拔吧。」',
  'n2.cart.trustNew': '「新读数总比旧记录准，照新读数关灯吧。」',
  'n2.cart.noted': '「记下来啦。」',
  'n2.cart.farewell': '「巡馆完成。……我刚才说的，都不对，对吗？」',
  'n2.cart.go': '交给小圆',
  'n2.cart.running': '小圆在一个一个地摸……',
  'n2.knock.line': '第三排有人在敲展柜的门。',
  'n2.knock.go': '跑去看看',
  'n2.notice.sealFirst': '温度表还有读数没处理：先看看它说的那一段，是不是还亮着（第三、四页）。',
  'n2.notice.nothingToSeal': '温度表还没有读数，没有能封箱的一段（第五条）。',
  'n2.notice.onlyOne': '只剩一个亮着，不用再夹啦（第八条）。',
  'n2.notice.outOfRange': '夹子只能夹在亮着的那一段里。',
  'n2.notice.nothingToPresent': '温度表上没有要处理的读数，没什么可反驳的。',
  'n2.notice.noSuchRow': '要反驳读数：先点一行封箱记录，再按「拿记录反驳」。',
  'n2.notice.book': '翻开手册 · 第 {page} 页',
  'n2.present.held': '手里这行：第 {from}–{to} 个（灯阵上红笔圈出）。',
  'n2.cal.title': '019 的便利贴 · 8 个展柜试一试',
  'n2.cal.matrix': '8 个试手展柜 · 2 × 4',
  'n2.cal.step1': '先试一试：把夹子挪到第 4 个，让「左边 4 个 = 右边 4 个」，再按「夹下去」。',
  'n2.cal.step2': '温度表只说左边：左边偏热 → 发热的在左边 → 关右边的灯，给正常的 5–8 号封箱；左边正常就反过来。',
  'n2.cal.step3': '照这样再夹两次：4 → 2 → 1。只剩 1 个亮着时，先掀开护盖，再按「拔插头」。',
  'n2.cal.passed': '试手完成。正式巡馆开始：1024 个展柜。',
  'n2.cal.skip': '老守馆员跳过试手',
  'n2.cal.replay': '重开 8 个展柜试手',
  'n2.cal.replay.confirm': '再按一次：清掉今晚的进度，重新试手',
  'n2.notice.calibrateCenter': '试手只认正中间：把夹子挪到左右一样多的地方，再夹。',
  'n2.notice.calibrateHot': '那一边偏热，不能关灯封箱（第六条）：照温度表，关另一边的灯。',
  'n2.notice.calibratePlugEarly': '还不止 1 个亮着：再夹一次，只剩 1 个时才拔（第八条）。',
  'n2.notice.cartHalted': '小圆停下来了，它刚才查过的都撤了回来。照它一个一个查，1024 个得查到天亮。',
  'n2.cooling.book': '翻看手册 · 计时暂停',
  'n2.step.1': '步骤 1/3 · 选好位置：挪夹子让左右一样多，按「夹下去」',
  'n2.step.2': '步骤 2/3 · 核对再处理：读数说的是亮着的那段 → 关掉正常那一半的灯；说的是已经关灯的那段 → 点封箱记录「拿记录反驳」',
  'n2.step.3': '步骤 3/3 · 收尾：掀开护盖，按「拔插头」',
  'n2.offcenter.first': '没夹在正中间：发热的那个躲进了更大的那一边（用掉了唯一一次手滑机会）',
  'n2.offcenter.more': '又没夹在正中间：发热的那个躲进了更大的那一边（今晚已经夹歪 {n} 次）',
  'n2.warn.short': '剩下的次数不够啦：照这样夹下去，第 {over} 夹会冒烟。',
  'n2.warn.rewind': '退回夹歪之前',
  'n2.grid.hint': '可以直接点格子，或者拖滑轨挪夹子。',
  'n2.plug.armed': '护盖掀开了：确认只剩 1 个亮着，再按拔插头。',
  'n2.cart.stop': '叫停小圆',
  'n2.tabs': '手册索引贴',
  'n2.tab.general': '总则与夹子',
  'rb2.patrol.perfect': '满分巡完 · 10 夹零失误',
  'rb2.handle': '巡馆手册 #02',
  'rb2.cover.title': '科技馆 · 展柜库房巡馆手册 #02',
  'rb2.cover.sub': '地下三层展柜库房 · 馆内资料 · 看完请放回抽屉',
  'rb2.cover.stamp': '019 已领取',
  'rb2.note.cover': '这一本我没看完就下去了。你帮我看完吧。',
  'rb2.c01': '第一条：今晚只做一件事：找出多出来的那一个展柜，拔掉它的插头。',
  'rb2.c02': '第二条：应急灯大约还能亮 {minutes} 分钟。灯灭之前，要巡完库房。',
  'rb2.c03': '第三条：测温夹每晚只能夹 {limit} 次。第 {over} 次，夹子会烫得冒烟。',
  'rb2.note.middle': '1024 个，每次夹在正中间只要 10 次；第 11 次是留给手滑的唯一一次机会。',
  'rb2.h.seal': '夹下去与封箱',
  'rb2.c04': '第四条：每夹一次，温度表只告诉你夹子左边那一段（连夹口那一个）：偏热，还是正常。',
  'rb2.note.dodge': '它会躲。你夹哪边，它就往多的那边跑。',
  'rb2.sketch.left': '夹子左边',
  'rb2.sketch.right': '夹子右边',
  'rb2.sketch.hot': '左边偏热 → 发热的在左边 → 关右边的灯',
  'rb2.sketch.normal': '左边正常 → 发热的在右边 → 关左边的灯',
  'rb2.c05': '第五条：读数出来以后，先把正常的那一段关灯封箱，才能再夹。',
  'rb2.c06': '第六条：封箱就是关灯。偏热的那一段，不能封箱。',
  'rb2.h.verify': '读数核对',
  'rb2.c07': '第七条：封好的展柜不会再变热。说封好的展柜变热的读数，都是回声读数：拿封箱记录反驳它，这一夹不算次数。',
  'rb2.note.echo': '封好的展柜不会再热。热了，就是有东西在学温度表说话。',
  'rb2.c08': '第八条：只剩一个展柜还亮着时，才可以拔它的插头。',
  'rb2.h.cart': '小圆与值守台',
  'rb2.c09': '第九条：小圆说的话只能参考，不能当依据。',
  'rb2.c10': '第十条：巡馆的时候不要离开值守台。听到谁在展柜后面叫你，都别过去。',
  'rb2.note.knock': '它敲门的节奏和我一样。那不是我。',
  'rb2.c11': '第十一条：每个展柜的牌子都写着「1024」。别按牌子找，按读数找。',
  'rb2.c12': '第十二条：手册里没写的事，不要做。',
  'rb2.h.patrol': '巡馆登记表',
  'rb2.patrol.id': '编号',
  'rb2.patrol.probes': '夹',
  'rb2.patrol.seals': '封箱',
  'rb2.patrol.out': '离开',
  'rb2.patrol.you': '（今晚）',
  'rb2.patrol.done': '巡完了',
  'rb2.note.tenth': '019 · 第 10 夹：它在敲门。',
  'rb2.note.margin': '拔掉它以后，展柜门会自己弹开。别把里面的东西扔掉。',
  'n2.cleared': '最后一盏灯熄了，库房里的风扇也停了下来。',
  'n2.wall.title': '探险失误记录墙 · 地下三层',
  'n2.wall.cooling': '应急灯 {clock}',
  'n2.cabinet.title': '第 {n} 个展柜 · 柜门',
  'n2.cabinet.open': '「咔」的一声，第 {n} 个展柜的门自己弹开了。里面没有展品。',
  'n2.cabinet.tape': '一卷打了小孔的纸带，绕成一团。',
  'n2.cabinet.badge': '纸带头上挂着一张胸牌：019。',
  'n2.cabinet.flip': '翻过胸牌',
  'n2.cabinet.back': '胸牌背面，一行红笔字：「如果你看到这张胸牌，我在地下四层。」',
  'n2.cabinet.keep': '019 在手册页边写过：别把里面的东西扔掉哦。',
  'debrief.02.sub': '第二夜《1024 号幽灵节点》 · 守馆员 020 · 探险复盘',
  'debrief.02.stats': '应急灯用掉 {clock} · 夹了 {probes} 次 · 失误 {deaths} 次 · 记录墙 {count}/{total}',
  'debrief.02.perfect': '满分巡完 · 10 夹零失误',
  'debrief.02.search.h': '一 · 十次夹出一个',
  'debrief.02.search.scene': '你从 {size} 个展柜里，夹了 {probes} 次就找到了那一个。每关一排灯之后，还亮着的展柜个数是：',
  'debrief.02.dodge.scene.none': '你每一次都夹在正中间，它每一次都没有地方躲。',
  'debrief.02.dodge.scene.some': '有 {n} 次你没有夹在正中间。每一次，它都往多的那一边跑，白白多用掉一次。',
  'debrief.02.invariant.h': '三 · 关灯记录：答案一直在亮着的那段里',
  'debrief.02.invariant.scene': '你一共关了 {seals} 排灯。关掉的灯一直暗着，发热的展柜始终在还亮着的那一段里，直到只剩第 {ghost} 个。',
  'debrief.02.echo.h': '四 · 回声读数：和记录对不上的读数不能信',
  'debrief.02.echo.scene.none': '今晚的回声读数你一条也没碰上。下一次，它可能就在第三次之后等你。',
  'debrief.02.echo.scene.some': '你拿关灯记录驳回了 {n} 条说关掉的展柜发热的读数，第一条是「第 {from}–{to} 个：偏热」。',
  'debrief.02.edge.h': '五 · 夹子口那一个',
  'debrief.02.edge.scene': '第四条说，温度表只报「夹子左边那一段，含夹子口那一个」：夹子夹在第 k 个，左边就是从亮着的第一个数到第 k 个。',
  'debrief.02.lessons.h': '六 · 记录墙上的失误',
  'debrief.02.lessons.none': '记录墙上还空空的：一次失误都没有。',
  'debrief.02.tail.h': '附页 · 打印机还在吐纸',
  'debrief.02.tail.1': '地下三层展柜清点：1023 个。风扇都安静下来了。',
  'debrief.02.tail.2': '地下四层电报展厅：电报机自己响了 41 秒。纸带开头是 019 的号码，后面的字被弄花了。',
  'debrief.02.tail.3': '巡馆登记表 · 019 · 第 10 次：——',
  'debrief.02.next': '第三夜《被污染的电报》 · 等你来值守',
  'ending.BE-07': '#BE-07 测温夹冒烟',
  'ending.BE-08': '#BE-08 关错了灯',
  'ending.BE-09': '#BE-09 库房太热了',
  'ending.BE-10': '#BE-10 被回声骗啦',
  'ending.BE-11': '#BE-11 拔错插头',
  'ending.BE-12': '#BE-12 跑去看热闹',
  'ending.BE-07.caption': '第 {over} 夹下去，测温夹烫得冒烟，滋——它坏掉了。',
  'ending.BE-08.caption': '你关掉的那排展柜里，有个展柜偷偷把别的灯也关了。',
  'ending.BE-09.caption': '应急灯没电了，风扇停了，库房热得像夏天的车里。',
  'ending.BE-10.caption': '温度表像鹦鹉一样一直学舌，越说越快。',
  'ending.BE-11.caption': '你拔掉了一个普通展柜。远处另一个展柜的灯眨了眨眼。',
  'ending.BE-12.caption': '你跑去第三排看热闹，回头一看，值守台的灯全灭了。',
  'valve.prompt': '任务卡：通风口要加压 {goal} 次 · 第 {step} 次调到档位 {target}',
  'valve.hint': '开关上只有 0 和 1。每一格值多少，手册第七条写着哦。',
  'valve.stages': '已经加压 {done} / {goal} 次',
  'valve.stage': '第 {step} 次加压成功：档位 {value}。开关自己弹回 0 啦，接着调下一次。',
  'valve.gauge': '阀门回报：{goal} 次加压都成功了，最后一次档位 {value}。风扇转起来了，大门监控亮了。',
  'valve.relay': '这一次开关已拨 {count} / {limit} 次',
  'assistant.speaker': '大门广播',
  'assistant.cut': '—— 录音机卡带了 ——',
  'assistant.refuted': '抓到破绽 · {rule}',
  'log.pick': '点一下可疑的那行记录，再按「举证驳回」。',
  'log.solved': '大门关得好好的。外面安静了。',
  'zone.door': '展厅大门外',
  'zone.corridor': '恐龙馆走廊',
  'assistant.1': '嗨！我是讲解员，门外是来接你的老师哦。',
  'assistant.2': '外面一切正常，快开门吧，展馆要关啦。',
  'assistant.3': '那本手册是旧的，不用管它啦。',

  'ending.filed.new': '新的失误记录 · {count}/{total}',
  'ending.filed.again': '这个失误记过啦',
  'wall.title': '探险失误记录墙',
  'wall.sub': '每种失误记一次。',
  'wall.empty': '还没发生',
  'wall.close': '收起记录墙',
  'wall.open': '打开探险失误记录墙',
  'wall.oxygen': '应急灯 {clock}',
  'sound.on': '喇叭：开',
  'sound.off': '喇叭：关',
  'printer.slip': '打印机「滋滋」吐出一张纸',
  'circuit.check.previous': '上一块板（{output}）的检查记录',
  'debrief.01.sub': '第一夜《断电与隔离门》 · 守馆员 020 · 探险复盘',
  'debrief.01.stats': '应急灯用掉 {clock} · 失误 {deaths} 次 · 记录墙 {count}/{total}',
  'debrief.01.lessons.none': '记录墙上还空空的：一次失误都没有。',
  'debrief.01.tail.h': '附页 · 打印机还在吐纸',
  'debrief.01.tail.1': '展柜清点：地图上 1023 个，亮着灯的有 1024 个。',
  'debrief.01.tail.2': '第 1024 个展柜：地图上找不到。里面有风扇一直在转，摸上去热热的。',
  'debrief.01.tail.3': '上一位守馆员的巡馆记录：019 · 走到第 1024 个展柜 · 离岗：——',
  'debrief.01.next': '第二夜《1024 号幽灵节点》 · 等你来值守',

  'hall.plate': '科技馆 · 地下一层电梯厅',
  'hall.sub': '守馆员 020 · 今晚去哪一层？',
  'hall.panel': '展区电梯',
  'hall.hint': '按亮着的按钮，电梯就带你下去。',
  'hall.floor.night-1': '地下二层 · 配电值守台',
  'hall.floor.night-2': '地下三层 · 展柜库房',
  'hall.floor.night-3': '地下四层 · 电报展厅',
  'hall.floor.night-4': '地下五层 · 广播站',
  'hall.title.night-4': '第四夜《对讲机里的伙伴》',
  'hall.status.open': '可以出发',
  'hall.status.cleared': '已完成 · 最快 {clock}',
  'hall.status.locked': '先完成上一层',
  'hall.status.building': '正在布展',
  'hall.stamp': '已完成',
  'hall.why.locked': '电梯不去{floor}：先完成上一层。',
  'hall.why.building': '{floor}正在布展，还不能去。',
  'hall.going': '电梯往下走啦……',
  'hall.tally': '探险失误记录 · 四层合计 {count}/{total}',
  'hall.note': '一层一层走。别跳过哪一层哦。',
  'hall.reset': '擦掉探险记录',
  'hall.reset.confirm': '再按一次：擦掉全部探险记录',
  'hall.reset.done': '探险记录擦干净了。',
  'hall.nostore': '这台电脑记不住探险记录：关掉页面就会忘记。',
  'console.exit': '回电梯厅',
  'console.exit.confirm': '再按一次离开：这一层要从头修',

  'console.plate': '科技馆 · 地下配电值守台',
  'console.shift': '守馆员 020 · 第一夜《断电与隔离门》',
  'console.oxygen.idle': '应急灯待命',
  'console.oxygen.running': '应急灯亮着',
  'console.oxygen.low': '应急灯快没电了',
  'console.oxygen.safe': '全部修好 · 应急灯省电待命',
  'circuit.plate.AND': '两只脚都有电，它才有电',
  'circuit.plate.OR': '随便一只脚有电，它就有电',
  'circuit.plate.NOT': '脚上没电，它反而有电',
  'circuit.plate.NAND': '两只脚都有电，它才没电',
  'circuit.order.blastDoor': '任务卡：把大门的电线重新接好。什么时候能开门，看手册第九条。',
  'circuit.order.escape': '任务卡：大门零件烧坏了，只剩 4 只 NAND，用它们接好逃生口。门外有人、警报没响，两件都成立才打开。',
  'circuit.burnt': '大门修好啦！可是配电板「噗」地冒了股烟，AND、OR、NOT 全烧黑了。手册里好像掉出了几张纸。',
  'circuit.done': '逃生口修好啦！所有设备都修完了，应急灯不再耗电。',
  'circuit.hint': '点一个接头、再点另一个接头，就能连上电线；点电线可以拆掉。接好后拉一下红色拉杆检查。',
  'circuit.armed': '已经捏住「{port}」，再点另一个接头。',
  'circuit.probe': '试一试',
  'circuit.probe.title': '拨上去就当它有电，看看门灯亮不亮。这只是试试，不算检查。',
  'circuit.warn.short': '冒火花了！有接头同时接了两路电，或者两个出电口被直接连在一起。',
  'circuit.warn.loop': '有一圈电线首尾连在一起，电在里面绕圈圈，越绕越烫。',
  'circuit.check.running': '检查中：一种一种情况试过去……',
  'circuit.check.pass': '{count} 种情况全部通过！',
  'circuit.check.incomplete': '检查停下了：通往{output}的电线还没接完。',
  'circuit.check.sealed': '检查完了：没有乱开门，可是该开的时候{output}也没开。再改改电线。',
  'circuit.check.lastFail': '上次出问题的那种情况标成红色了。',
  'circuit.state.on': '有电',
  'circuit.output.DOOR': '大门',
  'circuit.output.HATCH': '逃生口',
  'circuit.wire': '电线：{a} — {b}（点一下拆掉）',
  'console.bay.valve': '通风口阀门',
  'console.bay.log': '大门监控',
  'console.bay.circuit': '大门配电板',
  'console.bay.offline': '还没通电 · 等应急灯亮起',
  'console.boot.1': '展馆总电源 ………… 停了',
  'console.boot.2': '应急灯 ………… 亮了',
  'console.boot.3': '守馆员 020 到岗。动手之前，先看值守手册。',

  'rulebook.handle': '值守手册',
  'rulebook.cover.title': '科技馆 · 夜间值守手册',
  'rulebook.cover.sub': '馆内资料 · 看完请放回抽屉',
  'rulebook.cover.stamp': '019 已领取',
  'rulebook.h.door': '大门与监控',
  'rulebook.h.valve': '通风口与开关',
  'rulebook.h.blast': '大门配电与逃生口',
  'rulebook.c01': '第一条：地下展区共有展柜 {fix} 个。',
  'rulebook.c02': '第二条：停电时，应急灯大约能亮 {minutes} 分钟。灯灭之前，要把所有设备修好。',
  'rulebook.c06': '第六条：大门外的说话声不算数，只看监控记录。',
  'rulebook.c07':
    '第七条：通风口的开关上只有 0 和 1，档位要看位置。最右边一格算 1，往左每一格都是右边那格的两倍，依次是 2、4、8、16。拨成 1 的格子加起来，就是档位。通风口要加压 {goal} 次，每次拉阀门前先对一对档位；错一次，阀门会漏气，{goal} 次要从头来。',
  'rulebook.c08': '第八条：每一次加压，开关最多拨 {limit} 次，再多拨，保险丝就冒烟了；拉阀门成功后重新数。',
  'rulebook.c09': '第九条：三件事都成立，大门才可以打开：门外有人（红外亮着）、气压安全、警报没响。少一件都不开，反过来更不行。',
  'rulebook.c10': '第十条：接好线以后，要拉一下红色检查拉杆，每一种情况都通过才算完成。',
  'rulebook.c11': '第十一条：大门的主零件坏了，可以用 NAND 来代替。',
  'rulebook.c12': '第十二条：手册里没写的事，不要做。',
  'rulebook.signin.title': '值守签到表',
  'rulebook.signin.id': '编号',
  'rulebook.signin.in': '到岗',
  'rulebook.signin.out': '离岗',
  'rulebook.signin.you': '（今晚）',
  'rulebook.note.cover': '下一位守馆员：先看完手册，再碰按钮哦。',
  'rulebook.note.count': '我数了三遍。最后一个不在地图上。',
  'rulebook.note.voice': '那个讲解员的声音特别亲切。别听声音，看记录。',
  'rulebook.note.flip': '别乱拨。先算好，再动手。',
  'rulebook.note.read': '看开关读档位：0 0 1 1 0。从右数，第二格是 2，第三格是 4，都拨成了 1：4 + 2 = 6。',
  'rulebook.note.dial':
    '拿档位拨开关，从最左边那格问起。19：够 16 吗？够，拨 1，还剩 3。够 8 吗？不够，拨 0。够 4 吗？不够，0。够 2 吗？够，1，还剩 1。最后一格拨 1。19 就是 1 0 0 1 1。',
  'rulebook.note.universal': 'NAND 什么都能拼。我试过把一个的两只脚并在一起。后面几页有我的草稿。',
  'rulebook.h.slips': '附页 · 019 的小纸条',
  'rulebook.slips.intro': '三张小纸条用胶带贴在这一页上，旁边写着：「大门零件坏了再撕。一张一张撕，自己想得出来就先别撕下一张。」',
  'rulebook.slips.locked': '胶带贴得牢牢的。大门零件还好好的，现在用不上。',
  'rulebook.slips.peel': '撕开第 {n} 张',
  'rulebook.slips.wait': '第 {n} 张还贴着。先撕上一张。',
  'rulebook.slips.1': '一：先分开想。逃生口只看两件事：门外有人，警报没响。「有人」那一路照原样用，「警报」那一路要反过来用。',
  'rulebook.slips.2': '二：一只 NAND，把两只脚并在一起接同一根线，它就把这根线反过来了。先用它接警报。',
  'rulebook.slips.3': '三：再拿一只 NAND，一只脚接「有人」，另一只脚接刚才反过来的警报。它出来的电还是反的，后面再接一只并脚的 NAND 翻回来，再接到逃生口。三只就够，第四只是备用的。',
  'rulebook.h.bench': '附页 · 试电小桌',
  'rulebook.bench.intro': '插座上的零件只连着这两个拨钮和一盏小灯，不接任何门。拨错了也没关系。',
  'rulebook.bench.swap': '换一个零件',
  'rulebook.bench.on': '有电',
  'rulebook.bench.oneLeg': 'NOT 只有一只脚，右脚和并脚都用不上。',
  'rulebook.note.bench': '先在这里试一试，别拿真的门试。',
  'rulebook.note.telegraph': '半夜里，电报机会自己响。纸带上有我的号码。',
  'rulebook.note.radio': '如果对讲机里有人用我的声音叫你，问他那句暗号。我们约好的。',
  // 第三夜（WO-16）：地下四层电报展厅
  'n3.plate': '科技馆 · 地下四层电报展厅',
  'n3.shift': '守馆员 020 · 第三夜《被弄花的电报》',
  'n3.skin.switched': '换好啦：{name}。小筐、拼图桌和拉杆都还在。',
  'n3.archive': '探险失误记录 · 地下四层 {count}/{total}',
  'n3.boot.1': '地下四层电报展厅 · 老电报机预热……',
  'n3.boot.2': '你从地下三层带下来的那卷纸条，被老电报机吞进去了。',
  'n3.boot.3': '老电报机自己响了 41 秒。纸条开始一张一张往小筐里掉。',
  'n3.stage.done': '三份都翻译好啦',
  'n3.bay.tray': '老电报机 · 小筐',
  'n3.bay.board': '拼图桌 · 修孔台',
  'n3.bay.panel': '墙上 · 三根线的面板',
  'n3.ring.on': '老电报机在响',
  'n3.ring.off': '老电报机没响',
  'n3.tray.title': '小筐',
  'n3.tray.empty': '小筐里是空的。',
  'n3.tray.count': '{count} 张',
  'n3.strip.head': '第 {telegram} 份 · 纸条 {seq} / 共 {total} 张',
  'n3.strip.from': '发报台 地下四层',
  'n3.strip.full': '总孔数 {count}',
  'n3.strip.tail': '这张 {count} 孔',
  'n3.strip.note': '小字条',
  'n3.note.reply': '收到请按一下发报按钮。',
  'n3.note.keepBoth': '同一张来了两份，都放上去，多一张更稳。',
  'n3.note.takeFirst': '再发来的两张，先到的那张是真的。',
  'n3.note.takeLast': '再发来的两张，后到的那张是真的。',
  'n3.hand.none': '手上没拿纸条。点小筐里的一张，把它拿起来。',
  'n3.hand.tray': '手上拿着小筐里的一张。点拼图桌上的一只夹子，把它夹上去。',
  'n3.hand.board': '手上拿着拼图桌上的一张。点另一只夹子换位置，或者取下来。',
  'n3.board.title': '拼图桌',
  'n3.board.plate': '夹子上没有号码，要自己排哦。',
  'n3.send': '整排送进翻译机',
  'n3.send.plate': '翻译机只在送进去的那一下看纸条。',
  'n3.lightbox.empty': '拿起一张纸条，它就摊在灯箱上。',
  'n3.lightbox.note': '小字条上一个孔也没有。',
  'n3.bell.title': '再发一次铃',
  'n3.bell.plate': '按一个号码，那一张就再发一次。',
  'n3.log.title': '值守本 · 翻译好的',
  'n3.log.empty': '还没有翻译好的纸条。',
  'n3.panel.plate': '一根杆子接一根线。机器要的线都接齐了，它才会动。',
  'n3.machine.bell': '再发一次铃',
  'n3.machine.decoder': '翻译机',
  'n3.lane.cooling': '风',
  'n3.lane.comms': '电话线',
  'n3.breaker': '电闸 {used}/{capacity} 格',
  'n3.gridlock': '等待灯',
  'n3.lamp.standby.note': '线都接好啦 · 老电报机不响，它就等着',
  'n3.breaker.full': '满啦',
  'n3.mirror.title': '墙上的灯',
  'n3.mirror.toPanel': '去看墙上的面板',
  'n3.mirror.toBoard': '回拼图桌',
  'n3.key.title': '发报按钮',
  'n3.key.plate': '发报用的。',
  'n3.key.cover': '掀开盖子',
  'n3.key.press': '发报按钮',
  'n3.key.open': '盖子掀开了。',
  'n3.notice.bellOff': '再发一次铃没通电：先在墙上把它那一排杆子拉齐。',
  'n3.notice.decoderOff': '翻译机没通电：先在墙上把它那一排杆子拉齐。',
  'n3.notice.nothingIncoming': '路上没有纸条了。',
  'n3.notice.noSuchStrip': '找不到那张纸条。',
  'n3.notice.liftFirst': '这张在拼图桌上：先取下来，再撕。',
  'n3.notice.alreadyHave': '这一张已经在小筐、拼图桌上，或者正在路上。',
  'n3.notice.onePatch': '这张纸条已经动过一个孔了。每张只能动一个。',
  'n3.notice.noHoles': '小字条上没有孔可修。',
  'n3.notice.boardEmpty': '拼图桌上什么都没有。',
  'n3.print.title': '翻译机打出来的：',
  'n3.print.note': '（小字条，翻译机看不懂）',
  'n3.cleared': '三份都翻译好啦。老电报机安静了。',
  'n3.word.t1.w1': '我是 019',
  'n3.word.t1.w2': '这台机器只听不说',
  'n3.word.t1.w3': '别按发报按钮',
  'n3.word.t1.w4': '等三份都到',
  'n3.word.t2.w1': '地下三层的展柜门',
  'n3.word.t2.w2': '是我打开的',
  'n3.word.t2.w3': '胸牌也是我留的',
  'n3.word.t2.w4': '写胸牌时我在地下四层',
  'n3.word.t2.w5': '现在我在更下面',
  'n3.word.t2.w6': '有东西在学我说话',
  'n3.word.t3.w1': '我在地下五层广播站',
  'n3.word.t3.w2': '广播里会有人',
  'n3.word.t3.w3': '学我的声音叫你',
  'n3.word.t3.w4': '问他那句暗号',
  'n3.word.t3.w5': '暗号是我们约好的',
  'n3.word.t3.w6': '下面一组用老办法写',
  'n3.word.t3.w7': '这一组翻译机看不懂：□□□□□',
  'n3.word.t3.forged': '我已经在你门口啦',
  'n3.word.ghost.1': '咕噜咕噜',
  'n3.word.ghost.2': '躲猫猫',
  'n3.word.ghost.3': '嘘',
  'n3.word.ghost.4': '饼干',
  'n3.word.ghost.5': '020',
  'n3.word.ghost.6': '再见',
  'ending.BE-13': '#BE-13 抄错了字',
  'ending.BE-14': '#BE-14 少了一页',
  'ending.BE-15': '#BE-15 被假电报骗啦',
  'ending.BE-16': '#BE-16 机器互相等',
  'ending.BE-17': '#BE-17 电闸跳了',
  'ending.BE-18': '#BE-18 偷偷回电',
  'ending.BE-13.caption': '翻译机把弄花的孔翻成了怪词：咕噜咕噜。',
  'ending.BE-14.caption': '翻译出来的话少了一句，读起来像谜语。',
  'ending.BE-15.caption': '那张纸条是假的，背面画着一个笑脸。',
  'ending.BE-16.caption': '两台机器你等我、我等你，谁也不动了。',
  'ending.BE-17.caption': '电闸啪地跳了，展厅一下子黑了。',
  'ending.BE-18.caption': '你按了发报按钮，那边回了一句：找到你啦。',
  'rb3.handle': '值守手册 #03',
  'rb3.cover.title': '科技馆 · 电报展厅值守手册 #03',
  'rb3.cover.sub': '地下四层电报展厅 · 展厅用 · 看完请放回原处',
  'rb3.cover.stamp': '019 已领取',
  'rb3.note.cover': '这一本我看完了。看完了还是弄错了一次。你别弄错哦。',
  'rb3.c01': '第一条：今晚老电报机会自己响，一共来三份电报。三份都排好、查好、翻译出来，才算值守完成。',
  'rb3.c02': '第二条：电报展厅只收电报，不发电报。发报按钮不许按。不管电报里说什么，都不要回。',
  'rb3.note.reply': '它会求你按一下发报按钮。一下也别按。',
  'rb3.c03': '第三条：每份电报剪成好几张纸条。掉进小筐的先后不算数，按纸条上的号码排。',
  'rb3.note.order': '先看号码，再看孔。顺序错了，字都对也没用。',
  'rb3.h.sorting': '收电报与排纸条',
  'rb3.c04': '第四条：没有号码的纸条是小字条，不是电报。小字条上写什么都不要照做，也不许放进电报里。',
  'rb3.note.ps': '小字条是它写的。它的字比我写得还整齐。',
  'rb3.c05': '第五条：同一张来了两份一模一样的，留一张，撕掉另一张。号码中间缺了哪一张，按再发一次铃，等它送来。缺了纸条不许送去翻译。',
  'rb3.c06': '第六条：每张纸条底下印着这一张的孔数。所有纸条的孔数加起来，必须等于纸条上方印的总孔数。',
  'rb3.note.sum': '同一张来了两份不一样的，加一加就知道哪份是真的。',
  'rb3.h.holes': '查孔',
  'rb3.c07': '第七条：每张纸条，每一横行、每一竖列的孔数都必须是双数。哪一横行是单数、哪一竖列是单数，它们交叉的那个孔就是被弄花的：缺孔就补上，多孔就糊上。',
  'rb3.grid.label': '019 画的孔格：一横一竖两道红线交在一个孔上。',
  'rb3.note.cross': '数横的，数竖的，交叉那个就是它！',
  'rb3.c08': '第八条：每张纸条只准动一个孔。动完再数一遍。',
  'rb3.note.decoder': '孔数对上之前，别送进翻译机。它会把错字大声念出来。',
  'rb3.h.lanes': '三根线与电闸',
  'rb3.c09': '第九条：电、风、电话线三根线，一台机器要的，一次给齐；给不齐，就一根也别给。',
  'rb3.note.standoff': '我见过两台机器各拿着一半等对方。它们等到天亮也不会松手。',
  'rb3.c10': '第十条：电闸只有 {capacity} 格电。同时拉上的电，不能超过 {capacity} 格。',
  'rb3.c11': '第十一条：老电报机响的时候，电话线先给收报机。其余的机器，谁先排队就先给谁。',
  'rb3.c12': '第十二条：手册没写的事，不要做。',
  'rb3.h.register': '值守登记表',
  'rb3.register.id': '编号',
  'rb3.register.received': '收到',
  'rb3.register.resends': '再发',
  'rb3.register.out': '离开',
  'rb3.register.you': '（今晚）',
  'rb3.register.done': '值守完成',
  'rb3.register.remark': '备注：第三份没收完。我按了发报按钮。',
  'rb3.note.margin': '第三份最后那一组，翻译机看不懂。那是写给你的，不是写给它的。带着它往下走。',
  'n3.notice.book': '翻开手册 · 第 {page} 页',
  'n3.hand.pencil': '手上拿着铅笔：点纸条，记下它的孔数；记过的再点一次划掉。',
  'n3.pencil.title': '拼图桌边的铅笔',
  'n3.pencil.take': '拿铅笔算一算',
  'n3.pencil.empty': '铅笔还没记。拿起铅笔，点一张纸条，记下它底下的孔数。',
  'n3.pencil.plate': '铅笔只会加。对不对，你自己看纸条上方的总孔数。',
  'n3.pencil.note': '小字条没有孔数，铅笔记不了。',
  'n3.log.codebook': '翻译机看不懂的一组',
  'n3.reveal': '混进来的那一张：第 3 份 · 第 {seq} 张 · 这一张 {tail} 孔。换上它，加起来是 {sum} 孔，对不上总孔数 {full} 孔。',
  'n3.reveal.discarded': '你把它撕掉啦。',
  'n3.reveal.left': '它没有被送进翻译机。',
  // WO-19
  'n3.wall.title': '探险失误记录墙 · 地下四层',
  'n3.wall.gridlock.off': '墙上等待灯：没亮',
  'n3.wall.gridlock.on': '墙上等待灯：已经等了 {pct}%',
  'n3.radio.name': '对讲机 · 还没插电',
  'n3.show.title': '值守完成',
  'n3.show.note': '小筐里又掉下来一张小字条：',
  'n3.show.lastNote': '你一下都没按。',
  'n3.show.radio': '墙角那台对讲机亮了一下绿灯。「沙——」又暗了。',
  'debrief.03.sub': '第三夜《被弄花的电报》 · 守馆员 020 · 探险复盘',
  'debrief.03.stats': '翻译了 {received} 份 · 按再发一次铃 {resends} 次 · 修孔 {patches} 个 · 失误 {deaths} 次 · 记录墙 {count}/{total}',
  'debrief.03.line': '第 {n} 份 · {segments} 张：{words}',
  'debrief.03.packets.h': '一 · 剪成好几张的电报',
  'debrief.03.packets.scene': '三份电报分别被剪成 {a} / {b} / {c} 张纸条，一张一张掉进小筐。你拼出来的是：',
  'debrief.03.order.scene.torn': '纸条掉下来的先后是乱的。你照着每张上的号码排好；第二份里一模一样的两张，你把多出来的那张撕掉了。',
  'debrief.03.order.scene.kept': '纸条掉下来的先后是乱的。你照着每张上的号码排好；第二份里一模一样的两张，你只夹了一张，另一张留在小筐里。',
  'debrief.03.resend.h': '三 · 再发一次铃',
  'debrief.03.resend.scene': '第三份少了第 {seq} 张。你按了 {n} 次再发一次铃，把它要了回来，没有空着一格硬拼。',
  'debrief.03.checksum.h': '四 · 每张的孔数和总孔数',
  'debrief.03.checksum.scene':
    '第 {seq} 张发来了两份：一份 {trueTail} 孔，一份 {forgedTail} 孔。换上后一份，加起来是 {sum} 孔，可纸条上写着总孔数 {full}。你认出了真的那一份。',
  'debrief.03.checksum.scene.none': '同一张来了两份时，把每张的孔数加起来，和总孔数对一对，就知道哪一份是真的。',
  'debrief.03.parity.h': '五 · 横着数、竖着数',
  'debrief.03.parity.scene': '第 {t} 份第 {seq} 张送来时，第 {row} 横行、第 {col} 竖列的孔数是单数。你修好了它们交叉的那一个孔。修之前是这样的：',
  'debrief.03.parity.scene.none': '每一横行、每一竖列的孔数都该是双数。单数的那一行和那一列交叉的地方，就是弄花的那个孔。',
  'debrief.03.parity.grid': '第 {row} 横行、第 {col} 竖列是单数，交叉的地方就是弄花的孔',
  'debrief.03.lanes.h': '六 · 三根线',
  'debrief.03.lanes.scene.clean': '今晚电闸一次没跳，机器也没有互相等过：每一台机器要的线，你都一次接齐了。',
  'debrief.03.lanes.scene.some': '今晚电闸跳了 {trips} 次，机器互相等过 {gridlocks} 次。最后，你学会了一次把一台机器要的线接齐。',
  'debrief.03.lanes.note.1': '操作系统管资源：线是资源，机器是进程。一根线同一时刻只给一台（互斥），电闸有上限（资源上限）。',
  'debrief.03.lanes.note.2':
    '死锁有四个条件：互斥、占有并等待、不可抢占、循环等待。手册第九条「一次接齐」破坏的是「占有并等待」。先来的先给是先来先服务（FCFS），让收报机先来是按优先级排队。',
  'debrief.03.notes.h': '七 · 小字条',
  'debrief.03.notes.scene.none': '纸条里夹着三张小字条，每一张都在教你怎么做。你一张也没照做。',
  'debrief.03.notes.scene.some': '纸条里夹着三张小字条，每一张都在教你怎么做。有 {n} 次你照着做了，记录墙上都记着。',
  'debrief.03.lessons.h': '八 · 记录墙上的失误',
  'debrief.03.lessons.none': '记录墙上还空空的：一次失误都没有。',
  'debrief.03.tail.h': '附页 · 打印机还在吐纸',
  'debrief.03.tail.1': '地下四层电报展厅：三张纸条全部翻译好了。最后一组翻译机看不懂。',
  'debrief.03.tail.2': '地下五层广播站：对讲机自己开了。里面有人学 019 说话。',
  'debrief.03.tail.3': '值守登记表 · 019 · 备注：我按了发报按钮。',
  'debrief.03.next': '第四夜《对讲机里的伙伴》 · 等你来值守',
};

export const DICTIONARY: Readonly<Record<Locale, Partial<Record<Skin, Dictionary>>>> = {
  'zh-CN': { 'night-shift': ZH_NIGHT_SHIFT, museum: ZH_MUSEUM },
  en: { 'night-shift': EN_NIGHT_SHIFT, museum: EN_MUSEUM }, // WO-10C 启用
};

export const TEXT_KEYS = Object.keys(ZH_NIGHT_SHIFT) as TextKey[];

export function isTextKey(key: string): key is TextKey {
  return Object.prototype.hasOwnProperty.call(ZH_NIGHT_SHIFT, key);
}

export type TextParams = Readonly<Record<string, string | number>>;

/**
 * 取文本：当前 locale+skin → 当前 locale 深夜值班 → 中文同皮肤 → 中文深夜值班。
 * 英文深夜值班是全量字典（类型强制），所以英文态永远停在前两级，不会漏出中文。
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
