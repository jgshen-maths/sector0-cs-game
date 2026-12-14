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
  'ending.BE-01.caption': '阀口嘶的一声，气味不对。灯管一根一根暗下去。',
  'ending.BE-02.caption': '门开了一条缝。外面没有人，只有冷气贴着地面爬进来。',
  'ending.BE-03.caption': '门在不该开的时候开了。门缝里的风，带着一股铁锈味。',
  'ending.BE-04.caption': '门把每一个信号都听反了：该关的时候，它缓缓升起。',
  'ending.BE-05.caption': '继电器一声闷响，焦味。整排开关同时弹回原位。',
  'ending.BE-06.caption': '供氧表归零。应急灯熄了，黑暗里只剩你的呼吸声。',
  'ending.rewind': '回到出事之前……',

  'valve.prompt': '调度指令：通风阀恢复至气压档位 {target}',
  'valve.gauge': '阀门回报：气压档位 {value}。通风恢复，监控回路上电。',
  'valve.relay': '继电器已拨 {count} / {limit} 次',
  'valve.pull': '拉下阀门',
  'valve.switch': '刻度 {weight}',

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
  'circuit.part.universal': '万能件',
  'circuit.selfcheck': '全工况安全自检',
  'circuit.row.ok': '验收通过',
  'circuit.row.danger': '危险工况放行',
  'circuit.row.blocked': '安全工况未放行',
  'circuit.part.series': '串联件',
  'circuit.part.parallel': '并联件',
  'circuit.part.invert': '反相件',
  'circuit.plate.series': '两只脚都来电，才出电',
  'circuit.plate.parallel': '任一只脚来电，就出电',
  'circuit.plate.invert': '脚上没电，反而出电',
  'circuit.plate.universal': '两只脚都来电，才断电',
  'circuit.order.blastDoor': '调度指令：重接防爆门控制线。开门条件见守则第九条。',
  'circuit.order.escape': '调度指令：主门件已烧毁，用万能件重接逃生舱口。红外活体在线、外部警报未响，两件同时成立才放行。',
  'circuit.burnt': '防爆门验收通过。配电板「砰」地一响，串联件、并联件、反相件全部烧黑了。',
  'circuit.done': '逃生舱口验收通过。全部恢复工作完成，供氧表停了下来。',
  'circuit.hint': '点一个接头、再点另一个接头，接上导线；点导线可以拆掉。接完拉下红色拉杆自检。',
  'circuit.armed': '已夹住「{port}」，再点另一个接头。',
  'circuit.port.in0': '左脚',
  'circuit.port.in1': '右脚',
  'circuit.port.out': '出电口',
  'circuit.port.part': '{part}{n}号 · {leg}',
  'circuit.probe': '试电',
  'circuit.probe.title': '手动试电：拨上去就当它来电，看门灯亮不亮。试电不算验收。',
  'circuit.warn.short': '火花！有接头同时吃了两路电，或两个出电口被直接接通。',
  'circuit.warn.loop': '有一圈导线首尾相接，电在里面打转，越转越烫。',
  'circuit.check.running': '自检中：逐个工况灌入……',
  'circuit.check.pass': '全部 {count} 种工况逐行验收通过。',
  'circuit.check.incomplete': '自检中止：通往{output}的线路还有接头悬空。',
  'circuit.check.sealed': '自检完成：没有危险工况放行，但该开的时候{output}也没开，门焊死了。继续改线。',
  'circuit.check.lastFail': '上次出事的工况已标红。',
  'circuit.state.on': '来电',
  'circuit.state.off': '没电',
  'circuit.door.open': '开',
  'circuit.door.shut': '关',
  'circuit.wire': '导线：{a} — {b}（点击拆掉）',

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
  'rulebook.c07': '第七条：通风阀的气压档位，等于亮起的刻度相加。拉下阀门前，先核对档位与指令一致。',
  'rulebook.c08': '第八条：继电器累计拨动不得超过 {limit} 次，超出即保险丝熔断。',
  'rulebook.c09': '第九条：防爆门只在三件事同时成立时开启：红外活体在线、气压安全、外部警报未响。缺一件不开，反着来更不行。',
  'rulebook.c10': '第十条：接线完工后，必须拉下红色自检拉杆，全部工况逐行验收通过才算完工。',
  'rulebook.c11': '第十一条：主门件烧毁时，可用万能件替代。',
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
  'rulebook.note.universal': '万能件什么都能拼。我试过把一个的两只脚并在一起。',
  'rulebook.note.telegraph': '电报机半夜会自己响。纸带上有我的工号。',
  'rulebook.note.radio': '如果对讲机里有人用我的声音叫你，问他那句话。我们约好的。',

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
  'ending.BE-01.caption': '阀门「啊——嚏」一声，喷了满屋子灰。',
  'ending.BE-02.caption': '门开了。外面只有一台还在播放的录音机。',
  'ending.BE-03.caption': '大门「咔哒」一声开了，门口站着一只会眨眼的恐龙玩偶。',
  'ending.BE-04.caption': '大门把指令全听反了：该关的时候，它自己打开了。',
  'ending.BE-05.caption': '啪！保险丝冒出一缕小白烟。',
  'ending.BE-06.caption': '应急灯闪了两下，灭了。四周一片漆黑。',
  'valve.prompt': '任务卡：把通风口调到档位 {target}',
  'valve.gauge': '阀门回报：档位 {value}。风扇转起来了，大门监控亮了。',
  'valve.relay': '开关已拨 {count} / {limit} 次',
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

  'console.plate': '科技馆 · 地下配电值守台',
  'console.shift': '守馆员 020 · 第一夜《断电与隔离门》',
  'console.oxygen.idle': '应急灯待命',
  'console.oxygen.running': '应急灯亮着',
  'console.oxygen.low': '应急灯快没电了',
  'console.oxygen.safe': '全部修好 · 应急灯省电待命',
  'circuit.plate.series': '两只脚都有电，它才有电',
  'circuit.plate.parallel': '随便一只脚有电，它就有电',
  'circuit.plate.invert': '脚上没电，它反而有电',
  'circuit.plate.universal': '两只脚都有电，它才没电',
  'circuit.order.blastDoor': '任务卡：把大门的电线重新接好。什么时候能开门，看手册第九条。',
  'circuit.order.escape': '任务卡：大门零件烧坏了，用万能件接好逃生口。门外有人、警报没响，两件都成立才打开。',
  'circuit.burnt': '大门修好啦！可是配电板「噗」地冒了股烟，零件全烧黑了。',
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
  'rulebook.c07': '第七条：通风口的档位，等于亮着的刻度加起来。拉下阀门前，先对一对档位。',
  'rulebook.c08': '第八条：开关一共只能拨 {limit} 次，再多拨，保险丝就冒烟了。',
  'rulebook.c09': '第九条：三件事都成立，大门才可以打开：门外有人（红外亮着）、气压安全、警报没响。少一件都不开，反过来更不行。',
  'rulebook.c10': '第十条：接好线以后，要拉一下红色检查拉杆，每一种情况都通过才算完成。',
  'rulebook.c11': '第十一条：大门的主零件坏了，可以用万能件来代替。',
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
  'rulebook.note.universal': '万能件什么都能拼。我试过把一个的两只脚并在一起。',
  'rulebook.note.telegraph': '半夜里，电报机会自己响。纸带上有我的号码。',
  'rulebook.note.radio': '如果对讲机里有人用我的声音叫你，问他那句暗号。我们约好的。',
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
