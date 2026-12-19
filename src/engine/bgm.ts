/**
 * 程序化 BGM（WO-10C，纯逻辑，不触碰 DOM 与 Web Audio）。
 *
 * 值班台上那台旧收音机放的东西：机房深处的低频长音、管道里偶尔一声金属回响、远处的磕碰、
 * 通风口的气流；局势紧了多一层心跳似的低频脉动。这里只负责「每一小节放什么」，
 * `src/ui/bgm.ts` 把事件翻译成振荡器与噪声，零音频文件。
 *
 * - 一小节 16 拍、每拍 375 毫秒，共 6 秒。同一（种子、小节号、情绪、皮肤）永远得到同一小节。
 * - 情绪由现场决定（`night1Mood` / `night2Mood`）；盖章那 3 秒是 `hush`，整层静下来。
 * - 单个事件增益不超过 `BGM_MAX_GAIN`，事件最多拖出小节末尾 `BGM_TAIL_MS`。
 * - 科技馆皮肤：音阶更亮、没有心跳脉动、磕碰更少（不吓人）。
 */
import { createRng, isNightCleared, oxygenRatio, type GameState, type Seed, type Skin } from './gameState';

export const BGM_MOODS = ['hall', 'calm', 'tense', 'alarm', 'cleared', 'hush'] as const;
export type BgmMood = (typeof BGM_MOODS)[number];

export const BGM_STEPS = 16;
export const BGM_STEP_MS = 375;
export const BGM_BAR_MS = BGM_STEPS * BGM_STEP_MS;
/** 事件最多拖出小节末尾多久（长音与下一小节交叉淡入淡出）。 */
export const BGM_TAIL_MS = 2500;
/** 单个事件的增益上限（UI 层总线再乘 0.5）。 */
export const BGM_MAX_GAIN = 0.22;
/** 供氧 / 冷却余量低于这个比例时，情绪转为告急。 */
export const BGM_LOW_RATIO = 0.2;

export type BgmVoice = 'drone' | 'bell' | 'pulse' | 'clank' | 'air';

export interface BgmEvent {
  readonly voice: BgmVoice;
  /** 小节内的起点（毫秒，落在拍点上）。 */
  readonly at: number;
  readonly dur: number;
  /** 振荡器频率；噪声类为滤波中心 / 截止频率。 */
  readonly freq: number;
  /** 滑音或滤波扫到的频率（可选）。 */
  readonly toFreq?: number;
  readonly gain: number;
}

interface MoodShape {
  readonly drone: number;
  /** 管道回响：每小节最少 / 最多几声。 */
  readonly bells: readonly [number, number];
  /** 回响从音阶的第几级以上取（告急时偏高）。 */
  readonly bellFloor: number;
  readonly clank: number;
  readonly air: number;
  /** 心跳脉动：每隔几拍一次（0 = 没有）。 */
  readonly pulseEvery: number;
  /** 长音上叠一个小二度（紧张时）。 */
  readonly rub: boolean;
}

const MOODS: Readonly<Record<Exclude<BgmMood, 'hush'>, MoodShape>> = {
  hall: { drone: 0.11, bells: [2, 3], bellFloor: 0, clank: 0.25, air: 0.25, pulseEvery: 0, rub: false },
  calm: { drone: 0.13, bells: [1, 3], bellFloor: 0, clank: 0.35, air: 0.3, pulseEvery: 0, rub: false },
  tense: { drone: 0.16, bells: [3, 5], bellFloor: 1, clank: 0.5, air: 0.4, pulseEvery: 8, rub: true },
  alarm: { drone: 0.18, bells: [4, 6], bellFloor: 3, clank: 0.6, air: 0.45, pulseEvery: 4, rub: true },
  cleared: { drone: 0.08, bells: [1, 1], bellFloor: 0, clank: 0, air: 0.2, pulseEvery: 0, rub: false },
};

interface Palette {
  /** 长音根音（Hz）与五度。 */
  readonly root: number;
  /** 管道回响的音阶（Hz）。 */
  readonly scale: readonly number[];
  readonly pulse: boolean;
  /** 磕碰概率倍率。 */
  readonly clankScale: number;
}

const semis = (base: number, steps: readonly number[]) => steps.map((s) => Math.round(base * 2 ** (s / 12) * 100) / 100);

const PALETTES: Readonly<Record<Skin, Palette>> = {
  // 深夜值班：D 弗里几亚，管道里的回响带着小二度的不安
  'night-shift': { root: 73.42, scale: semis(293.66, [0, 1, 3, 7, 8, 10, 12, 13]), pulse: true, clankScale: 1 },
  // 科技馆断电夜：C 五声，像展厅里的风铃
  museum: { root: 130.81, scale: semis(523.25, [0, 2, 4, 7, 9, 12, 14, 16]), pulse: false, clankScale: 0.5 },
};

const clampGain = (g: number) => Math.min(BGM_MAX_GAIN, Math.max(0, Math.round(g * 1000) / 1000));

/**
 * 生成第 `bar` 小节的全部事件（按起点排序）。纯函数：同样的参数永远得到同样的结果。
 */
export function bgmBar(seed: Seed, bar: number, mood: BgmMood, skin: Skin = 'night-shift'): BgmEvent[] {
  if (mood === 'hush') return [];
  const shape = MOODS[mood];
  const pal = PALETTES[skin];
  const rng = createRng(`${seed}|bgm|${bar}|${mood}|${skin}`);
  const events: BgmEvent[] = [];
  const longDur = BGM_BAR_MS + 1500;

  // 长音：根音 + 五度，紧张时叠一个小二度
  events.push({ voice: 'drone', at: 0, dur: longDur, freq: pal.root, toFreq: pal.root * (1 + (rng() - 0.5) * 0.004), gain: clampGain(shape.drone) });
  events.push({ voice: 'drone', at: 0, dur: longDur, freq: Math.round(pal.root * 1.5 * 100) / 100, gain: clampGain(shape.drone * 0.55) });
  if (shape.rub) {
    events.push({ voice: 'drone', at: 0, dur: longDur, freq: Math.round(pal.root * 2 * 2 ** (1 / 12) * 100) / 100, gain: clampGain(shape.drone * 0.3) });
  }

  // 管道里的回响：落在不同的拍点上
  const [lo, hi] = shape.bells;
  const count = lo + Math.floor(rng() * (hi - lo + 1));
  const used = new Set<number>();
  for (let i = 0; i < count; i++) {
    let step = Math.floor(rng() * BGM_STEPS);
    for (let tries = 0; used.has(step) && tries < BGM_STEPS; tries++) step = (step + 5) % BGM_STEPS;
    if (used.has(step)) break;
    used.add(step);
    const degree = shape.bellFloor + Math.floor(rng() * (pal.scale.length - shape.bellFloor));
    events.push({
      voice: 'bell',
      at: step * BGM_STEP_MS,
      dur: Math.min(2200 + Math.floor(rng() * 1600), BGM_BAR_MS + BGM_TAIL_MS - step * BGM_STEP_MS),
      freq: pal.scale[degree]!,
      gain: clampGain(0.05 + rng() * 0.05),
    });
  }

  // 远处的一声金属磕碰
  if (rng() < shape.clank * pal.clankScale) {
    events.push({
      voice: 'clank',
      at: (4 + Math.floor(rng() * 10)) * BGM_STEP_MS,
      dur: 400 + Math.floor(rng() * 500),
      freq: 600 + Math.floor(rng() * 1400),
      gain: clampGain(0.06 + rng() * 0.06),
    });
  }

  // 通风口的气流
  if (rng() < shape.air) {
    const start = Math.floor(rng() * 6);
    events.push({
      voice: 'air',
      at: start * BGM_STEP_MS,
      dur: 3000 + Math.floor(rng() * 2000),
      freq: 300 + Math.floor(rng() * 300),
      toFreq: 900 + Math.floor(rng() * 600),
      gain: clampGain(0.04 + rng() * 0.03),
    });
  }

  // 心跳似的低频脉动（只在深夜值班）：每次两下，咚—咚
  if (pal.pulse && shape.pulseEvery > 0) {
    for (let step = 0; step < BGM_STEPS; step += shape.pulseEvery) {
      for (const [offset, g] of [
        [0, 0.2],
        [1, 0.13],
      ] as const) {
        if (step + offset >= BGM_STEPS) continue;
        events.push({ voice: 'pulse', at: (step + offset) * BGM_STEP_MS, dur: 280, freq: 52, toFreq: 38, gain: clampGain(g) });
      }
    }
  }

  return events.sort((a, b) => a.at - b.at || a.voice.localeCompare(b.voice));
}

/** 第一夜的情绪：开机前安静，盖章时静音，交班后落下来，供氧告急时心跳加快。 */
export function night1Mood(game: GameState, booted: boolean): BgmMood {
  if (game.activeEnding) return 'hush';
  if (isNightCleared(game)) return 'cleared';
  if (!booted) return 'calm';
  if (oxygenRatio(game.oxygen) < BGM_LOW_RATIO) return 'alarm';
  // 通风恢复、监控亮屏以后，门禁对讲里的声音开始说话
  return game.solved.valve ? 'tense' : 'calm';
}

export interface Night2MoodInput {
  readonly status: 'searching' | 'fault' | 'cleared';
  readonly coolingMs: number;
  readonly coolingTotalMs: number;
  readonly knocked: boolean;
}

/** 第二夜的情绪：敲柜门以后紧起来，冷却告急时心跳加快。 */
export function night2Mood(s: Night2MoodInput, booted: boolean, endingShown: boolean): BgmMood {
  if (endingShown || s.status === 'fault') return 'hush';
  if (s.status === 'cleared') return 'cleared';
  if (!booted) return 'calm';
  const ratio = s.coolingTotalMs > 0 ? s.coolingMs / s.coolingTotalMs : 0;
  if (ratio < BGM_LOW_RATIO) return 'alarm';
  return s.knocked ? 'tense' : 'calm';
}
