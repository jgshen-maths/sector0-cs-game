/**
 * 反馈层（纯逻辑，不触碰 DOM、不触碰 Web Audio）：
 *
 * - 声音提示：比较引擎状态的前后两帧，得出「真正发生了什么」该响什么声音；
 *   每个声音是一份可单测的合成配方（几层音 / 噪声 + 滤波 + 包络 + 延迟），UI 只负责翻译成 Web Audio 节点。
 * - 自检扫描的滴答排程、底噪强弱。
 * - 盖章墙：6 格档案柜；一次盖章是否「新档案入柜」。
 * - 《异常复盘档案 #01》：用本局真实数据（档位、举证的那一行、出事次数）拼出通关档案。
 *   只有 `debrief.` 开头的文本键允许出现计算机术语。
 */
import { SWITCH_WEIGHTS, gaugeToBank } from './binaryValve';
import { renderLine } from './contradiction';
import {
  ENDING_IDS,
  endingTitleKey,
  formatClock,
  isNightCleared,
  oxygenRatio,
  resolveText,
  type EndingId,
  type GameState,
  type TextKey,
} from './gameState';
import { circuitFaults, type ShiftState } from './shift';

// ─────────────────────────── 声音配方 ───────────────────────────

export const CUE_IDS = [
  'toggle',
  'valveStage',
  'valveOpen',
  'knock',
  'objection',
  'glitch',
  'clip',
  'unclip',
  'probe',
  'spark',
  'burnout',
  'clear',
  'printer',
  'stamp',
  'ending.BE-01',
  'ending.BE-02',
  'ending.BE-03',
  'ending.BE-04',
  'ending.BE-05',
  'ending.BE-06',
  'rewind',
  'alarm',
  'page',
  'drawer',
  'sweepTick',
  'sweepFail',
  'sweepPass',
  // 第二夜 B3 机柜间（WO-12）
  'n2.clamp',
  'n2.hot',
  'n2.normal',
  'n2.seal',
  'n2.cart',
  'n2.knock',
  'n2.tap',
  'n2.strike',
  'n2.unplug',
  'n2.cabinet',
  'n2.flip',
  'ending.BE-07',
  'ending.BE-08',
  'ending.BE-09',
  'ending.BE-10',
  'ending.BE-11',
  'ending.BE-12',
  // 第三夜 B4 墙上三路通道面板（WO-17；电报机、纸带与盖章的声音是 WO-19）
  'n3.leverUp',
  'n3.leverDown',
  'n3.full',
  'n3.tick',
  'n3.tickSoft',
  // 第三夜 B4 电报室的机器与纸带（WO-19）
  'n3.strip',
  'n3.clip',
  'n3.lift',
  'n3.tear',
  'n3.punch',
  'n3.bell',
  'n3.decode',
  'n3.lastNote',
  'n3.radio',
  'ending.BE-13',
  'ending.BE-14',
  'ending.BE-15',
  'ending.BE-16',
  'ending.BE-17',
  'ending.BE-18',
  // 第四夜 B5 对讲室（WO-25）：声音只跟着看得见的变化走，拨到哪一格、划哪一行、扳哪只把手都一样
  'n4.ratchet',
  'n4.talk',
  'n4.expose',
  'n4.link',
  'n4.listen',
  'n4.handle',
  'n4.pen',
  'n4.cover',
  'n4.hiss',
  'n4.whisper',
  'n4.door',
  'n4.lineOff',
  'n4.pips',
  'n4.steps',
  'n4.paper',
  'n4.write',
  'n4.rulesShiver',
  'ending.BE-19',
  'ending.BE-20',
  'ending.BE-21',
  'ending.BE-22',
  'ending.BE-23',
  'ending.BE-24',
] as const;
export type CueId = (typeof CUE_IDS)[number];

export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';
export type FilterKind = 'lowpass' | 'highpass' | 'bandpass';

/** 一层振荡器：频率可从 freq 滑到 toFreq；可选低通让锯齿 / 方波变闷。 */
export interface ToneLayer {
  readonly kind: 'tone';
  readonly wave: Wave;
  readonly freq: number;
  readonly toFreq?: number;
  readonly cutoff?: number;
  /** 相对于触发时刻的延迟（毫秒）。 */
  readonly at: number;
  readonly attack: number;
  /** 从起音到消失的总时长（毫秒）。 */
  readonly dur: number;
  readonly gain: number;
}

/** 一层白噪声：经过滤波器，滤波频率可从 freq 滑到 toFreq。 */
export interface NoiseLayer {
  readonly kind: 'noise';
  readonly filter: FilterKind;
  readonly freq: number;
  readonly toFreq?: number;
  readonly q?: number;
  readonly at: number;
  readonly attack: number;
  readonly dur: number;
  readonly gain: number;
}

export type SoundLayer = ToneLayer | NoiseLayer;

/** 单个声音的最长时长：不超过坏结局 3 秒演出。 */
export const MAX_CUE_MS = 3000;
/** 单层峰值增益上限：课堂大屏与夜里外放都不至于吓人。 */
export const MAX_LAYER_GAIN = 0.6;

const tone = (wave: Wave, freq: number, at: number, dur: number, gain: number, more: Partial<ToneLayer> = {}): ToneLayer => ({
  kind: 'tone',
  wave,
  freq,
  at,
  dur,
  gain,
  attack: 4,
  ...more,
});
const noise = (filter: FilterKind, freq: number, at: number, dur: number, gain: number, more: Partial<NoiseLayer> = {}): NoiseLayer => ({
  kind: 'noise',
  filter,
  freq,
  at,
  dur,
  gain,
  attack: 2,
  ...more,
});

/** 闷响：一下低频「咚」加一点闷住的碰撞噪声。 */
const thump = (at: number, gain = 0.5): SoundLayer[] => [
  tone('sine', 78, at, 200, gain, { toFreq: 42 }),
  noise('lowpass', 320, at, 120, gain * 0.55),
];
const tick = (at: number, gain = 0.3): SoundLayer[] => [
  noise('highpass', 2800, at, 22, gain),
  tone('sine', 1250, at, 26, gain * 0.18),
];
const crackle = (ats: readonly number[], gain = 0.3): SoundLayer[] =>
  ats.map((at, i) => noise('highpass', 1400 + (i % 3) * 700, at, 40 + (i % 2) * 30, gain));
/** 敲铁皮柜门：空腔里一下发闷的金属回响。 */
const cabinetHit = (at: number, gain: number, long = false): SoundLayer[] => [
  tone('triangle', long ? 172 : 196, at, long ? 460 : 150, gain, { toFreq: long ? 104 : 148 }),
  noise('bandpass', 900, at, long ? 90 : 55, gain * 0.7, { q: 2 }),
];
/** 电报机的发报音簧：一下金属「嗒」，len 是这一下拖多长（毫秒）。 */
const sounder = (at: number, len: number): SoundLayer[] => [
  tone('square', 740, at, len, 0.1, { cutoff: 1800 }),
  noise('bandpass', 2600, at, 18, 0.24, { q: 5 }),
];
/** 打字锤落在纸上。 */
const hammer = (at: number, gain: number): SoundLayer[] => [
  noise('bandpass', 2000, at, 28, gain, { q: 2.5 }),
  tone('square', 260, at, 20, gain * 0.3, { cutoff: 900 }),
];
/** 敲木头展柜：更短、更亮（科技馆皮肤）。 */
const woodHit = (at: number, gain: number, long = false): SoundLayer[] => [
  tone('sine', long ? 420 : 520, at, long ? 260 : 90, gain * 0.6, { toFreq: long ? 300 : 440 }),
  noise('bandpass', 1800, at, long ? 60 : 35, gain * 0.6, { q: 3 }),
];

export const CUE_RECIPES: Readonly<Record<CueId, readonly SoundLayer[]>> = {
  toggle: [
    noise('bandpass', 3400, 0, 30, 0.4, { q: 4 }),
    tone('sine', 2100, 0, 16, 0.07),
    tone('sine', 170, 0, 45, 0.14, { toFreq: 120 }),
  ],
  // 三段加压的中间一段到位：继电器一声吸合，五只开关「咔」地弹回 0，管道里短促地进一口气
  valveStage: [
    ...tick(0, 0.35),
    noise('bandpass', 3000, 70, 40, 0.3, { q: 3 }),
    noise('bandpass', 700, 110, 420, 0.12, { toFreq: 420, q: 0.9, attack: 60 }),
  ],
  valveOpen: [
    ...tick(0, 0.35),
    ...tick(90, 0.3),
    noise('bandpass', 900, 120, 1300, 0.13, { toFreq: 380, q: 0.8, attack: 220 }),
  ],
  // 拉阀成功后，隔离门那边传来三下闷响敲门
  knock: [...thump(1400), ...thump(1660), ...thump(1920)],
  objection: [tone('sine', 140, 0, 220, 0.5, { toFreq: 58 }), noise('lowpass', 1500, 0, 90, 0.42)],
  glitch: [620, 310, 930, 155, 620, 1240, 310].map((f, i) => tone('square', f, 160 + i * 70, 55, 0.07)),
  clip: [noise('highpass', 3200, 0, 24, 0.35), tone('square', 1900, 0, 18, 0.05)],
  unclip: [noise('highpass', 2100, 0, 40, 0.25), tone('sine', 620, 0, 70, 0.08, { toFreq: 300 })],
  probe: [noise('highpass', 4200, 0, 20, 0.25), tone('sine', 900, 0, 30, 0.05)],
  spark: crackle([0, 60, 140, 230, 360, 470], 0.32),
  burnout: [
    tone('sine', 82, 0, 620, 0.6, { toFreq: 30 }),
    noise('lowpass', 2200, 0, 900, 0.42, { toFreq: 260 }),
    ...crackle([420, 520, 650, 820, 1010], 0.2),
  ],
  // 交班铃：两只继电器落定，再一声不刺耳的双音铃
  clear: [
    ...tick(0, 0.3),
    ...tick(120, 0.25),
    tone('sine', 523, 320, 1000, 0.12, { attack: 12 }),
    tone('sine', 784, 540, 1200, 0.1, { attack: 12 }),
  ],
  // 针式打印机：一串高低交替的针头声 + 走纸沙沙
  printer: [
    ...Array.from({ length: 14 }, (_, i) => tone('square', i % 2 ? 1180 : 1560, i * 46, 26, 0.045)),
    noise('bandpass', 2600, 0, 700, 0.06, { q: 1.5 }),
  ],
  // 盖章：一记闷重的「咚」压在纸上
  stamp: [
    tone('sine', 112, 0, 380, 0.6, { toFreq: 38 }),
    noise('lowpass', 720, 0, 170, 0.45),
    tone('square', 55, 0, 90, 0.08, { cutoff: 220 }),
  ],
  'ending.BE-01': [noise('highpass', 2600, 260, 2100, 0.17, { attack: 120, toFreq: 1700 })],
  'ending.BE-02': [...thump(300, 0.45), ...thump(560, 0.45), tone('triangle', 240, 950, 1400, 0.11, { toFreq: 148, attack: 160 })],
  'ending.BE-03': [
    tone('sawtooth', 60, 300, 1700, 0.18, { toFreq: 86, cutoff: 320, attack: 200 }),
    noise('lowpass', 900, 2050, 260, 0.35),
  ],
  'ending.BE-04': [
    tone('sawtooth', 88, 300, 1700, 0.18, { toFreq: 54, cutoff: 320, attack: 200 }),
    tone('triangle', 420, 400, 1500, 0.06, { toFreq: 210, attack: 300 }),
  ],
  'ending.BE-05': [...crackle([0, 70, 150, 260, 400, 520], 0.3), ...thump(620, 0.45)],
  'ending.BE-06': [tone('sine', 180, 200, 2300, 0.3, { toFreq: 28, attack: 80 }), noise('lowpass', 400, 200, 1800, 0.06, { toFreq: 80 })],
  // 倒带：磁带高速回卷的「嗖」
  rewind: [noise('bandpass', 2400, 0, 460, 0.25, { toFreq: 320, q: 2 }), tone('sine', 900, 0, 460, 0.06, { toFreq: 120 })],
  alarm: [tone('square', 880, 0, 120, 0.07, { cutoff: 2400 }), tone('square', 880, 220, 120, 0.07, { cutoff: 2400 })],
  page: [noise('bandpass', 1800, 0, 190, 0.18, { toFreq: 900, q: 1.2, attack: 30 })],
  drawer: [noise('lowpass', 900, 0, 280, 0.24, { toFreq: 500, attack: 40 }), ...thump(240, 0.25)],
  sweepTick: tick(0, 0.28),
  sweepFail: [tone('square', 220, 0, 280, 0.12, { cutoff: 1800 }), tone('sawtooth', 233, 0, 280, 0.08, { cutoff: 1800 })],
  sweepPass: [tone('sine', 660, 0, 200, 0.1), tone('sine', 990, 120, 260, 0.08)],

  // ── 第二夜 B3 机柜间（WO-12）──
  // 下钳：钳口咬上铁皮，表针扫一下
  'n2.clamp': [
    noise('bandpass', 1800, 0, 60, 0.35, { q: 3 }),
    tone('square', 260, 0, 40, 0.06, { cutoff: 900 }),
    tone('sine', 600, 80, 220, 0.04, { toFreq: 900, attack: 30 }),
  ],
  // 读数只按「偏热 / 正常」出声：串线回声说的也是偏热，听起来与真偏热完全相同（不泄题）
  'n2.hot': [tone('square', 196, 360, 140, 0.08, { cutoff: 900 }), tone('square', 196, 560, 140, 0.08, { cutoff: 900 })],
  'n2.normal': [tone('sine', 660, 360, 160, 0.07)],
  // 拉闸：闸刀一声闷响，那一段的风扇转慢、停下
  'n2.seal': [
    ...thump(0, 0.45),
    noise('highpass', 2400, 0, 30, 0.3),
    noise('bandpass', 420, 60, 900, 0.1, { toFreq: 140, q: 0.8, attack: 40 }),
  ],
  // 巡检车摸一台：伺服电机一声，探针轻点一下
  'n2.cart': [tone('sawtooth', 220, 0, 200, 0.05, { toFreq: 330, cutoff: 700, attack: 30 }), ...tick(210, 0.18)],
  // 柜门后三短一长（019：「它敲柜门的节奏和我一样」）
  'n2.knock': [...cabinetHit(0, 0.26), ...cabinetHit(230, 0.26), ...cabinetHit(460, 0.26), ...cabinetHit(940, 0.28, true)],
  'n2.tap': [...woodHit(0, 0.26), ...woodHit(230, 0.26), ...woodHit(460, 0.26), ...woodHit(940, 0.28, true)],
  // 红笔划掉回声
  'n2.strike': [noise('bandpass', 3400, 0, 260, 0.14, { toFreq: 2200, q: 2, attack: 20 })],
  // 拔掉最后一台：插头拔出，风扇声一路下滑停住
  'n2.unplug': [
    noise('highpass', 2600, 0, 40, 0.3),
    tone('sine', 120, 0, 500, 0.25, { toFreq: 40 }),
    noise('lowpass', 900, 0, 1800, 0.12, { toFreq: 80, attack: 20 }),
  ],
  // 柜门「咔」地自己弹开，门轴轻轻一声
  'n2.cabinet': [...tick(0, 0.4), ...thump(110, 0.22), tone('triangle', 340, 160, 700, 0.05, { toFreq: 260, attack: 120 })],
  // 翻过工牌
  'n2.flip': [noise('bandpass', 2600, 0, 90, 0.15, { q: 1.5, attack: 10 })],
  // 第二夜 6 个结局的专属一层（演出见 specs/night-02.md §4）
  // #BE-07：钳口发红，探针「嗤」地熔断；那一头低低的一声
  'ending.BE-07': [
    noise('highpass', 3000, 200, 900, 0.22, { toFreq: 6000, attack: 30 }),
    ...crackle([260, 380, 520, 700], 0.18),
    tone('triangle', 300, 1350, 800, 0.05, { toFreq: 210, attack: 200 }),
  ],
  // #BE-08：继电器一排一排落下，整间机柜间暗下去
  'ending.BE-08': [
    ...thump(250, 0.42),
    ...thump(520, 0.36),
    ...thump(760, 0.3),
    ...thump(960, 0.24),
    ...thump(1120, 0.18),
    tone('sawtooth', 55, 1300, 1500, 0.12, { cutoff: 200, attack: 200 }),
  ],
  // #BE-09：风扇声越拔越高，骤停
  'ending.BE-09': [
    noise('bandpass', 300, 0, 1900, 0.2, { toFreq: 1400, q: 1, attack: 300 }),
    tone('sawtooth', 80, 0, 1900, 0.12, { toFreq: 160, cutoff: 600, attack: 300 }),
  ],
  // #BE-10：温度表一遍又一遍念同一个读数，越念越快；第七遍，声音变了
  'ending.BE-10': [
    ...[200, 560, 860, 1100, 1290, 1440, 1560].flatMap((at) => tone('square', 196, at, 90, 0.07, { cutoff: 900 })),
    tone('triangle', 180, 1680, 900, 0.08, { toFreq: 118, attack: 120 }),
  ],
  // #BE-11：拔掉的那台安静地熄了；深处另一盏灯眨两下
  'ending.BE-11': [
    noise('highpass', 2600, 200, 40, 0.25),
    noise('lowpass', 600, 220, 700, 0.1, { toFreq: 120 }),
    tone('sine', 1320, 1500, 90, 0.06),
    tone('sine', 1320, 1720, 90, 0.06),
  ],
  // #BE-12：脚步走进第三排；身后控制台的灯一盏一盏灭
  'ending.BE-12': [
    ...thump(200, 0.22),
    ...thump(650, 0.22),
    ...thump(1100, 0.2),
    ...thump(1550, 0.18),
    ...tick(1950, 0.2),
    ...tick(2200, 0.18),
    ...tick(2450, 0.16),
    ...tick(2700, 0.14),
  ],
  // 第三夜墙上面板（WO-17）：闸刀落槽两种高低、总闸满格翻牌「咔」、互等预警滴答（深夜值班金属 / 科技馆木鱼）
  'n3.leverUp': [noise('bandpass', 1800, 0, 60, 0.22, { q: 3 }), tone('square', 210, 0, 90, 0.12, { toFreq: 150, cutoff: 900 })],
  'n3.leverDown': [noise('bandpass', 1100, 0, 70, 0.22, { q: 3 }), tone('square', 140, 0, 110, 0.13, { toFreq: 90, cutoff: 700 })],
  'n3.full': [
    noise('highpass', 3200, 0, 30, 0.34),
    tone('square', 1320, 0, 60, 0.14, { cutoff: 4000 }),
    noise('bandpass', 2400, 45, 50, 0.2, { q: 6 }),
    tone('sine', 660, 45, 140, 0.12, { toFreq: 520 }),
  ],
  'n3.tick': [tone('square', 1760, 0, 45, 0.16, { cutoff: 3200 }), noise('bandpass', 4200, 0, 25, 0.1, { q: 8 })],
  'n3.tickSoft': [tone('sine', 880, 0, 90, 0.18, { toFreq: 760 }), noise('bandpass', 1400, 0, 30, 0.08, { q: 4 })],

  // ── 第三夜 B4 电报室（WO-19）：没有声床，只有机器自己出声 ──
  // 收报机收下一张：发报音簧「嗒嗒—嗒」（固定的装饰节奏，不编码任何东西）+ 纸带落进托盘。真段、假段、重复、附言一模一样
  'n3.strip': [
    ...sounder(0, 50),
    ...sounder(110, 50),
    ...sounder(220, 170),
    noise('bandpass', 2200, 460, 220, 0.1, { toFreq: 1200, q: 1.2, attack: 30 }),
  ],
  // 纸带夹进不写号的夹子
  'n3.clip': [noise('highpass', 3000, 0, 26, 0.3), tone('square', 1500, 0, 20, 0.05), noise('bandpass', 1800, 30, 90, 0.07, { q: 1.4 })],
  // 从夹子上取下
  'n3.lift': [noise('highpass', 2200, 0, 36, 0.22), noise('bandpass', 1600, 20, 110, 0.07, { toFreq: 2400, q: 1.4 })],
  // 撕掉一张纸带：只有纸响（附言撕了也一样，不崩溃）
  'n3.tear': [
    noise('bandpass', 3200, 0, 180, 0.2, { toFreq: 1800, q: 1.6, attack: 8 }),
    noise('highpass', 4200, 60, 90, 0.12, { attack: 6 }),
  ],
  // 修孔台打一个孔：冲头「咔」
  'n3.punch': [...tick(0, 0.32), tone('square', 320, 0, 50, 0.1, { toFreq: 180, cutoff: 1200 }), noise('lowpass', 900, 10, 60, 0.18)],
  // 补发铃：一声铜铃
  'n3.bell': [tone('sine', 1568, 0, 900, 0.12, { attack: 3 }), tone('sine', 2093, 0, 600, 0.06, { attack: 3 }), tone('sine', 784, 0, 1100, 0.05, { attack: 3 })],
  // 译码机送译：继电器两声吸合，打字锤一串敲下去
  'n3.decode': [
    ...tick(0, 0.32),
    ...tick(100, 0.28),
    ...[240, 330, 410, 520, 590, 700, 780, 870, 990].flatMap((at) => hammer(at, 0.16)),
    tone('sine', 1180, 1100, 140, 0.05),
  ],
  // 交班后托盘里又掉下一张：轻轻的一声纸响，比收报的纸带更慢
  'n3.lastNote': [noise('bandpass', 1500, 0, 520, 0.09, { toFreq: 800, q: 1, attack: 120 })],
  // 墙角那台对讲机：「沙——」一声，灭了
  'n3.radio': [
    tone('sine', 2400, 0, 60, 0.05),
    noise('bandpass', 2600, 40, 1300, 0.1, { toFreq: 1900, q: 0.7, attack: 60 }),
    noise('lowpass', 700, 40, 1100, 0.05, { attack: 80 }),
  ],
  // 第三夜 6 个结局的专属一层（演出见 specs/night-03.md §4）
  // #BE-13：打字锤一下一下敲，敲出一个没人发过的词
  'ending.BE-13': [...[260, 620, 980, 1340, 1700].flatMap((at) => hammer(at, 0.22)), tone('triangle', 220, 1900, 900, 0.07, { toFreq: 160, attack: 160 })],
  // #BE-14：译文缺了一截，空白处打字锤自己敲个不停
  'ending.BE-14': Array.from({ length: 22 }, (_, i) => hammer(240 + i * 95, 0.12 + (i % 3) * 0.02)).flat(),
  // #BE-15：最后一行不是 019 的口气：一行打完，低低一声拖长的音
  'ending.BE-15': [...[220, 300, 380, 460, 540].flatMap((at) => hammer(at, 0.16)), tone('triangle', 164, 820, 1900, 0.1, { toFreq: 98, attack: 400 })],
  // #BE-16：两台机器的灯同时定住，整间电报室停在半拍：半声滴答，然后什么都没有
  'ending.BE-16': [tone('square', 1760, 120, 22, 0.12, { cutoff: 3200 })],
  // #BE-17：总闸「啪」地跳开，全黑；黑暗里电报机自己又响了一下
  'ending.BE-17': [
    noise('highpass', 2600, 160, 60, 0.4),
    tone('sine', 90, 160, 520, 0.4, { toFreq: 34 }),
    tone('sawtooth', 50, 160, 700, 0.1, { toFreq: 20, cutoff: 260 }),
    ...sounder(2050, 60),
  ],
  // #BE-18：电键按下去，线路那头安静了一秒，然后慢慢回了一个字
  'ending.BE-18': [...sounder(120, 90), ...sounder(1350, 60), ...sounder(1650, 220), ...sounder(2120, 60)],

  // ── 第四夜 B5 对讲室（WO-25）：对讲机、拨号盘、收台面板与终章 ──
  // 拨号盘内圈转一格：棘轮「嗒」。拨到哪一格都是这一声（拨对了不另响）
  'n4.ratchet': [noise('bandpass', 2900, 0, 20, 0.26, { q: 6 }), tone('square', 880, 0, 14, 0.05, { cutoff: 2600 })],
  // 问一个数：按键一下，两路几乎同时回话（载波「嘀」一下，两路同一个音高）
  'n4.talk': [
    ...tick(0, 0.28),
    tone('sine', 1320, 120, 70, 0.06),
    noise('bandpass', 2200, 140, 420, 0.07, { toFreq: 1600, q: 0.9, attack: 30 }),
  ],
  // 拆穿成立：那一路「咔」地被掐断，只剩沙沙声
  'n4.expose': [
    noise('highpass', 2600, 0, 40, 0.34),
    tone('sine', 120, 0, 160, 0.3, { toFreq: 60 }),
    noise('bandpass', 2400, 160, 1100, 0.07, { q: 0.7, attack: 120 }),
  ],
  // 接通：一声「咔」，载波稳住、拖长
  'n4.link': [...tick(0, 0.34), tone('sine', 660, 90, 1400, 0.07, { attack: 60 }), tone('sine', 990, 90, 1100, 0.03, { attack: 80 })],
  // 「听」：耳机里一声轻咔，接着一小段载波
  'n4.listen': [noise('highpass', 3600, 0, 16, 0.18), tone('sine', 520, 30, 260, 0.05, { attack: 40 })],
  // 扳一只把手：铸铁把手落到另一头（四只把手、两个方向都是这一声）
  'n4.handle': [
    noise('bandpass', 1300, 0, 70, 0.24, { q: 3 }),
    tone('square', 160, 0, 120, 0.12, { toFreq: 96, cutoff: 700 }),
    ...tick(110, 0.2),
  ],
  // 红笔：划一道（擦掉也是这一声）
  'n4.pen': [noise('bandpass', 3800, 0, 220, 0.12, { toFreq: 2600, q: 2.2, attack: 18 })],
  // 掀开「执行」的护盖
  'n4.cover': [noise('highpass', 2400, 0, 30, 0.24), tone('triangle', 420, 0, 90, 0.07, { toFreq: 300 })],
  // 被拆穿那一路：一阵很轻的沙沙声
  'n4.hiss': [noise('bandpass', 2400, 0, 1600, 0.05, { toFreq: 2000, q: 0.6, attack: 400 })],
  // 沙沙声里一声很轻的「好」：两个元音般的低音，像有人隔着一层布学话
  'n4.whisper': [
    noise('bandpass', 2400, 0, 1500, 0.045, { toFreq: 2000, q: 0.6, attack: 380 }),
    tone('triangle', 196, 620, 260, 0.05, { toFreq: 176, attack: 70 }),
    tone('sine', 740, 620, 220, 0.025, { toFreq: 620, attack: 70 }),
  ],
  // 终章 · 隔音门「咔」地开了
  'n4.door': [...thump(0, 0.36), noise('highpass', 2400, 40, 50, 0.3), tone('triangle', 92, 60, 900, 0.08, { toFreq: 70, attack: 120 })],
  // 终章 · 一条线暗下去：继电器落开，嗡声往下沉
  'n4.lineOff': [...tick(0, 0.26), tone('sawtooth', 100, 30, 700, 0.06, { toFreq: 40, cutoff: 300 })],
  // 终章 · 收音机报时：五短一长（收音机不接机房的线，音色更暖）
  'n4.pips': [...[0, 260, 520, 780, 1040].map((at) => tone('sine', 1000, at, 100, 0.09)), tone('sine', 1000, 1300, 520, 0.1)],
  // 终章 · 两个人的脚步，一级一级往上
  'n4.steps': [0, 300, 600, 900, 1200, 1500].flatMap((at, i) => [
    tone('sine', i % 2 ? 92 : 104, at, 110, 0.16, { toFreq: 60 }),
    noise('lowpass', 500, at, 70, 0.1),
  ]),
  // 终章 · 便签被撕下、翻到背面
  'n4.paper': [noise('bandpass', 2800, 0, 260, 0.16, { toFreq: 1600, q: 1.4, attack: 10 }), noise('bandpass', 1400, 420, 160, 0.08, { q: 1 })],
  // 终章 · 用红笔写一个方框字
  'n4.write': [noise('bandpass', 4200, 0, 140, 0.1, { toFreq: 3000, q: 2.4, attack: 14 }), noise('bandpass', 3600, 170, 90, 0.08, { q: 2.4 })],
  // #BE-22（都不拉）：把手纹丝不动，墙上两条守则的字自己抖起来——一阵纸在抖的细碎声
  'n4.rulesShiver': Array.from({ length: 10 }, (_, i) => noise('bandpass', 3000 + (i % 3) * 400, 200 + i * 120, 60, 0.08)),

  // 第四夜 6 个结局的专属一层（演出见 specs/night-04.md §4）
  // #BE-19：线路那头安静一秒，沙沙声里有人学着你的口气说话
  'ending.BE-19': [
    noise('bandpass', 2400, 1200, 1500, 0.05, { q: 0.6, attack: 300 }),
    tone('triangle', 220, 1500, 240, 0.05, { toFreq: 200, attack: 60 }),
    tone('triangle', 247, 1850, 300, 0.05, { toFreq: 210, attack: 60 }),
  ],
  // #BE-20：两路回了一模一样的一句——同一个音同时响两遍，叠成一声
  'ending.BE-20': [
    tone('sine', 1320, 300, 180, 0.07),
    tone('sine', 1320, 300, 180, 0.07),
    noise('bandpass', 2200, 500, 900, 0.06, { q: 0.8, attack: 60 }),
  ],
  // #BE-21：被指着的那一路「咔」地断了，另一路还在说话
  'ending.BE-21': [
    noise('highpass', 2600, 200, 40, 0.34),
    tone('sine', 120, 200, 200, 0.3, { toFreq: 50 }),
    tone('triangle', 260, 900, 900, 0.05, { toFreq: 240, attack: 120 }),
  ],
  // #BE-22（都拉）：应急梯门「砰」地撞上，封线闸弹回去，四只把手一起抖
  'ending.BE-22': [...thump(200, 0.4), ...tick(420, 0.3), ...crackle([600, 680, 760, 840, 920, 1000], 0.14)],
  // #BE-23：隔音门那边的敲门声越来越远
  'ending.BE-23': [...thump(300, 0.3), ...thump(900, 0.2), ...thump(1500, 0.12), ...thump(2100, 0.06)],
  // #BE-24：楼梯间的灯一盏一盏亮上去，后面多了一串跟着的脚步声
  'ending.BE-24': [
    ...[200, 560, 920, 1280].flatMap((at) => tick(at, 0.18)),
    ...[400, 760, 1120, 1480, 1840].map((at) => tone('sine', 88, at, 120, 0.12, { toFreq: 56 })),
  ],
};

/** 一个声音从触发到完全消失的时长（毫秒）。 */
export function cueLength(id: CueId): number {
  return Math.max(0, ...CUE_RECIPES[id].map((l) => l.at + l.dur));
}

export function endingCue(id: EndingId): CueId {
  return `ending.${id}` as CueId;
}

// ─────────────────────────── 状态 → 声音 ───────────────────────────

/** 供氧低于此比例转为告警（控制台的「供氧不足」也用它）。 */
export const LOW_OXYGEN_RATIO = 0.2;
/** 告警期间每隔这么久再响一次。 */
export const ALARM_EVERY_MS = 30_000;

function alarmBucket(g: GameState): number {
  return Math.ceil(g.oxygen.remainingMs / ALARM_EVERY_MS);
}

function probeChanged(a: ShiftState, b: ShiftState): boolean {
  const keys = new Set([...Object.keys(a.circuit.probe), ...Object.keys(b.circuit.probe)]);
  for (const k of keys) if (a.circuit.probe[k] !== b.circuit.probe[k]) return true;
  return false;
}

/**
 * 前后两帧之间真正发生的事 → 该响的声音（按播放先后）。
 * 只看状态，不看按钮：引擎没接受的操作（演出中、未上电）不会响。
 */
export function deriveCues(prev: ShiftState, next: ShiftState): CueId[] {
  if (prev === next) return [];
  const pg = prev.game;
  const ng = next.game;
  const out: CueId[] = [];

  if (ng.activeEnding && !pg.activeEnding) return ['stamp', endingCue(ng.activeEnding.id)];
  if (!ng.activeEnding && pg.activeEnding) out.push('rewind');
  if (ng.activeEnding) return out;

  if (next.valve.round === prev.valve.round && next.valve.flips > prev.valve.flips) out.push('toggle');
  if (ng.solved.valve && !pg.solved.valve) out.push('valveOpen', 'knock');
  else if (next.valve.cleared.length > prev.valve.cleared.length) out.push('valveStage');
  if (ng.solved.assistant && !pg.solved.assistant) out.push('objection', 'glitch');

  if (next.circuit.stage !== prev.circuit.stage) {
    out.push('burnout');
  } else if (next.circuit.wires !== prev.circuit.wires) {
    const dw = next.circuit.wires.length - prev.circuit.wires.length;
    if (dw > 0) out.push('clip');
    else if (dw < 0) out.push('unclip');
    if (circuitFaults(next).short.length > circuitFaults(prev).short.length) out.push('spark');
  }
  if (next.circuit.stage === prev.circuit.stage && probeChanged(prev, next)) out.push('probe');
  if (ng.solved.escape && !pg.solved.escape) out.push('clear');

  const sameTank = pg.oxygen.totalMs === ng.oxygen.totalMs;
  if (sameTank && !isNightCleared(ng) && oxygenRatio(ng.oxygen) < LOW_OXYGEN_RATIO) {
    if (oxygenRatio(pg.oxygen) >= LOW_OXYGEN_RATIO || alarmBucket(ng) < alarmBucket(pg)) out.push('alarm');
  }
  return out;
}

export interface ScheduledCue {
  readonly cue: CueId;
  /** 相对于拉杆时刻（毫秒）。 */
  readonly at: number;
}

/**
 * 自检逐行扫描的继电器滴答：与 UI 的逐行亮灯同一节奏。
 * failAt ≥ 0：扫到这一行换成刺耳的一声并停住；否则最后一行之后一声通过音。
 */
export function sweepSchedule(rows: number, failAt: number, rowMs: number): ScheduledCue[] {
  if (rows <= 0) return [];
  const stopAt = failAt >= 0 ? Math.min(failAt, rows - 1) : rows - 1;
  const out: ScheduledCue[] = [];
  for (let i = 0; i <= stopAt; i++) out.push({ cue: i === failAt ? 'sweepFail' : 'sweepTick', at: i * rowMs });
  if (failAt < 0) out.push({ cue: 'sweepPass', at: stopAt * rowMs + rowMs });
  return out;
}

/**
 * 50Hz 底噪强弱（0 为静音，1 为正常）：开机前没有；
 * 盖章那 3 秒掐断（突然的安静）；供氧告警时更压抑；通关后降下来。
 */
export function humLevel(g: GameState, booted: boolean): number {
  if (!booted || g.activeEnding) return 0;
  if (isNightCleared(g)) return 0.35;
  return oxygenRatio(g.oxygen) < LOW_OXYGEN_RATIO ? 1.25 : 1;
}

// ─────────────────────────── 盖章墙 ───────────────────────────

export interface WallSlot {
  readonly id: EndingId;
  readonly filed: boolean;
  readonly title: TextKey;
  readonly caption: TextKey;
}

/** 异常死亡档案柜：6 格，按编号排；没收过的格子只露编号，不剧透死法。 */
export function stampWall(g: GameState): WallSlot[] {
  return ENDING_IDS.map((id) => ({
    id,
    filed: g.collected.includes(id),
    title: endingTitleKey(id),
    caption: `ending.${id}.caption` as TextKey,
  }));
}

/** 刚刚盖下的章是新收进档案柜的，还是柜里已有的；不在盖章时为 null。 */
export function endingFiling(before: GameState, after: GameState): 'new' | 'again' | null {
  const id = after.activeEnding?.id;
  if (!id || before.activeEnding) return null;
  return before.collected.includes(id) ? 'again' : 'new';
}

// ─────────────────────────── 《异常复盘档案 #01》 ───────────────────────────

/** 第一夜五节；第二夜五节（WO-12，见 `night2Feedback.ts`）。 */
export type DebriefSectionId =
  | 'valve'
  | 'assistant'
  | 'door'
  | 'escape'
  | 'loop'
  | 'search'
  | 'dodge'
  | 'invariant'
  | 'echo'
  | 'edge'
  // 第三夜七节（WO-19，见 `night3Feedback.ts`；第八节「档案柜在册」走 lessons）
  | 'packets'
  | 'order'
  | 'resend'
  | 'checksum'
  | 'parity'
  | 'lanes'
  | 'notes'
  // 第四夜九节（WO-25，见 `night4Feedback.ts`；第十节「本班归档」走 lessons）
  | 'voice'
  | 'oldway'
  | 'countersign'
  | 'fresh'
  | 'recording'
  | 'mutual'
  | 'paper'
  | 'forged'
  | 'ways';

/** 第三夜：一段纸带的孔格小图（修之前的样子），单数的那一行、那一列描红，交叉点就是修过的孔。 */
export interface DebriefGrid {
  readonly holes: readonly (readonly boolean[])[];
  readonly row: number;
  readonly col: number;
  /** 读屏用的一句话。 */
  readonly label: string;
}

export interface DebriefBits {
  readonly weights: readonly number[];
  readonly on: readonly boolean[];
  /** 形如 10110。 */
  readonly text: string;
}

export interface DebriefSection {
  readonly id: DebriefSectionId;
  readonly heading: string;
  readonly scene: string;
  readonly notes: readonly string[];
  readonly bits?: DebriefBits;
  /** 第二夜：本局每封存一段之后还亮着的台数（从 1024 起，到 1 止）。 */
  readonly trail?: readonly number[];
  /** 第三夜：逐行列出的东西（本局三份译文）。 */
  readonly lines?: readonly string[];
  /** 第三夜：你修过的那一段孔格。 */
  readonly grid?: DebriefGrid;
  /** 第四夜：交接本上那五个方框字（字形序号）与它们对出来的数。 */
  readonly glyphs?: DebriefGlyphs;
}

/** 第四夜：方框字一行（字形由 UI 画），下面写对出来的数。 */
export interface DebriefGlyphs {
  readonly glyphs: readonly number[];
  readonly digits: readonly number[];
  /** 读屏用的一句话。 */
  readonly label: string;
}

export interface DebriefLesson {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

export interface DebriefDoc {
  readonly title: string;
  readonly sub: string;
  readonly stats: string;
  readonly sceneLabel: string;
  readonly noteLabel: string;
  readonly sections: readonly DebriefSection[];
  readonly lessonsHeading: string;
  readonly lessons: readonly DebriefLesson[];
  readonly noLessons: string;
  readonly tailHeading: string;
  readonly tail: readonly string[];
  readonly next: string;
  readonly close: string;
}

/** 档案用到的全部文本键（供单测检查两种皮肤都能完整渲染）。 */
export const DEBRIEF_KEYS: readonly TextKey[] = [
  'debrief.01.title',
  'debrief.01.sub',
  'debrief.01.stats',
  'debrief.01.scene',
  'debrief.01.note',
  'debrief.01.valve.h',
  'debrief.01.valve.scene',
  'debrief.01.valve.note.1',
  'debrief.01.valve.note.2',
  'debrief.01.assistant.h',
  'debrief.01.assistant.scene',
  'debrief.01.assistant.note.1',
  'debrief.01.door.h',
  'debrief.01.door.scene',
  'debrief.01.door.note.1',
  'debrief.01.door.note.2',
  'debrief.01.escape.h',
  'debrief.01.escape.scene',
  'debrief.01.escape.note.1',
  'debrief.01.escape.note.2',
  'debrief.01.loop.h',
  'debrief.01.loop.scene',
  'debrief.01.loop.note.1',
  'debrief.01.lessons.h',
  'debrief.01.lessons.none',
  'debrief.01.lesson.BE-01',
  'debrief.01.lesson.BE-02',
  'debrief.01.lesson.BE-03',
  'debrief.01.lesson.BE-04',
  'debrief.01.lesson.BE-05',
  'debrief.01.lesson.BE-06',
  'debrief.01.tail.h',
  'debrief.01.tail.1',
  'debrief.01.tail.2',
  'debrief.01.tail.3',
  'debrief.01.next',
  'debrief.01.close',
];

const SECTION_NOTES: Readonly<Partial<Record<DebriefSectionId, readonly TextKey[]>>> = {
  valve: ['debrief.01.valve.note.1', 'debrief.01.valve.note.2'],
  assistant: ['debrief.01.assistant.note.1'],
  door: ['debrief.01.door.note.1', 'debrief.01.door.note.2'],
  escape: ['debrief.01.escape.note.1', 'debrief.01.escape.note.2'],
  loop: ['debrief.01.loop.note.1'],
};

/** 用本局真实数据拼出《异常复盘档案 #01》。 */
export function renderDebrief(s: ShiftState): DebriefDoc {
  const g = s.game;
  const t = (key: TextKey, params?: Record<string, string | number>) => resolveText(key, g, params);

  const target = s.valve.target;
  const on = [...gaugeToBank(target)];
  const bits: DebriefBits = { weights: [...SWITCH_WEIGHTS], on, text: on.map((b) => (b ? '1' : '0')).join('') };
  const weights = SWITCH_WEIGHTS.filter((_, i) => on[i]).join(' + ');

  const refuted = s.assistant.scenario.lines.find((l) => l.id === s.assistant.refutedLine);
  const line = refuted ? renderLine(refuted, g) : '—';

  const section = (id: DebriefSectionId, scene: string): DebriefSection => ({
    id,
    heading: t(`debrief.01.${id}.h` as TextKey),
    scene,
    notes: (SECTION_NOTES[id] ?? []).map((k) => t(k, { bits: bits.text })),
    ...(id === 'valve' ? { bits } : {}),
  });

  return {
    title: t('debrief.01.title'),
    sub: t('debrief.01.sub'),
    stats: t('debrief.01.stats', {
      clock: formatClock(g.oxygen.totalMs - g.oxygen.remainingMs),
      deaths: g.deathCount,
      count: g.collected.length,
      total: ENDING_IDS.length,
    }),
    sceneLabel: t('debrief.01.scene'),
    noteLabel: t('debrief.01.note'),
    sections: [
      section('valve', t('debrief.01.valve.scene', { target, weights, targets: s.valve.cleared.join(' → ') || String(target) })),
      section('assistant', t('debrief.01.assistant.scene', { line })),
      section('door', t('debrief.01.door.scene')),
      section('escape', t('debrief.01.escape.scene')),
      section('loop', t('debrief.01.loop.scene')),
    ],
    lessonsHeading: t('debrief.01.lessons.h'),
    lessons: g.collected.map((id) => ({
      id,
      title: t(endingTitleKey(id)),
      text: t(`debrief.01.lesson.${id}` as TextKey),
    })),
    noLessons: t('debrief.01.lessons.none'),
    tailHeading: t('debrief.01.tail.h'),
    tail: [t('debrief.01.tail.1'), t('debrief.01.tail.2'), t('debrief.01.tail.3')],
    next: t('debrief.01.next'),
    close: t('debrief.01.close'),
  };
}
