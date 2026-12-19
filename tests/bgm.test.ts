/**
 * WO-10C · 程序化 BGM（值班台上的旧收音机）：可复现、音量与时长有上限、情绪跟着现场走、科技馆不吓人。
 */
import { describe, expect, it } from 'vitest';

import {
  BGM_BAR_MS,
  BGM_MAX_GAIN,
  BGM_MOODS,
  BGM_STEP_MS,
  BGM_TAIL_MS,
  bgmBar,
  night1Mood,
  night2Mood,
  type BgmMood,
} from '../src/engine/bgm';
import { createGame, triggerEnding, type Skin } from '../src/engine/gameState';

const SKINS: Skin[] = ['night-shift', 'museum'];
const PLAYING = BGM_MOODS.filter((m) => m !== 'hush');

describe('BGM · 每一小节', () => {
  it('同种子、同小节、同情绪、同皮肤永远得到同一小节；换小节就不同', () => {
    for (const mood of PLAYING) {
      expect(bgmBar('s', 3, mood)).toEqual(bgmBar('s', 3, mood));
      const bars = Array.from({ length: 8 }, (_, i) => JSON.stringify(bgmBar('s', i, mood)));
      expect(new Set(bars).size, mood).toBeGreaterThan(1);
    }
  });

  it('增益、频率、起点与时长都在上限以内；起点落在拍点上', () => {
    for (const skin of SKINS) {
      for (const mood of PLAYING) {
        for (let bar = 0; bar < 40; bar++) {
          for (const ev of bgmBar(`seed-${bar % 7}`, bar, mood, skin)) {
            expect(ev.gain, `${skin}/${mood}/${ev.voice}`).toBeGreaterThan(0);
            expect(ev.gain).toBeLessThanOrEqual(BGM_MAX_GAIN);
            expect(ev.at).toBeGreaterThanOrEqual(0);
            expect(ev.at).toBeLessThan(BGM_BAR_MS);
            expect(ev.at % BGM_STEP_MS).toBe(0);
            expect(ev.dur).toBeGreaterThan(0);
            expect(ev.at + ev.dur).toBeLessThanOrEqual(BGM_BAR_MS + BGM_TAIL_MS);
            for (const f of [ev.freq, ev.toFreq ?? ev.freq]) {
              expect(f).toBeGreaterThanOrEqual(30);
              expect(f).toBeLessThanOrEqual(4000);
            }
          }
        }
      }
    }
  });

  it('每一小节都有长音铺底，回响不撞在同一拍上', () => {
    for (const mood of PLAYING) {
      for (let bar = 0; bar < 20; bar++) {
        const evs = bgmBar('x', bar, mood);
        expect(evs.some((e) => e.voice === 'drone'), mood).toBe(true);
        const bells = evs.filter((e) => e.voice === 'bell').map((e) => e.at);
        expect(new Set(bells).size).toBe(bells.length);
      }
    }
  });

  it('盖章那 3 秒（hush）一个音都没有', () => {
    for (const skin of SKINS) for (let bar = 0; bar < 10; bar++) expect(bgmBar('h', bar, 'hush', skin)).toEqual([]);
  });

  it('告急比平时多心跳脉动；平时与大厅没有脉动', () => {
    const pulses = (mood: BgmMood, skin: Skin = 'night-shift') =>
      Array.from({ length: 10 }, (_, i) => bgmBar('p', i, mood, skin).filter((e) => e.voice === 'pulse').length).reduce((a, b) => a + b, 0);
    expect(pulses('calm')).toBe(0);
    expect(pulses('hall')).toBe(0);
    expect(pulses('tense')).toBeGreaterThan(0);
    expect(pulses('alarm')).toBeGreaterThan(pulses('tense'));
  });

  it('科技馆皮肤不吓人：任何情绪都没有心跳脉动', () => {
    for (const mood of PLAYING) {
      for (let bar = 0; bar < 20; bar++) {
        expect(bgmBar('m', bar, mood, 'museum').some((e) => e.voice === 'pulse'), mood).toBe(false);
      }
    }
  });

  it('交班后音乐落下来：长音比平时轻、没有磕碰', () => {
    for (let bar = 0; bar < 20; bar++) {
      const done = bgmBar('c', bar, 'cleared');
      const calm = bgmBar('c', bar, 'calm');
      const drone = (evs: typeof done) => Math.max(...evs.filter((e) => e.voice === 'drone').map((e) => e.gain));
      expect(drone(done)).toBeLessThan(drone(calm));
      expect(done.some((e) => e.voice === 'clank')).toBe(false);
    }
  });
});

describe('BGM · 情绪跟着现场走', () => {
  it('第一夜：开机前 calm，盖章 hush，通风恢复后 tense，供氧告急 alarm', () => {
    const g = createGame({ seed: 'mood' });
    expect(night1Mood(g, false)).toBe('calm');
    expect(night1Mood(g, true)).toBe('calm');
    expect(night1Mood(triggerEnding(g, 'BE-01', 0), true)).toBe('hush');
    const powered = { ...g, solved: { ...g.solved, valve: true } };
    expect(night1Mood(powered, true)).toBe('tense');
    const low = { ...g, oxygen: { ...g.oxygen, remainingMs: g.oxygen.totalMs * 0.1 } };
    expect(night1Mood(low, true)).toBe('alarm');
    const done = { ...g, solved: { valve: true, assistant: true, blastDoor: true, escape: true } };
    expect(night1Mood(done, true)).toBe('cleared');
  });

  it('第二夜：敲柜门以后 tense，冷却告急 alarm，出事 hush，交班 cleared', () => {
    const base = { status: 'searching' as const, coolingMs: 600_000, coolingTotalMs: 600_000, knocked: false };
    expect(night2Mood(base, false, false)).toBe('calm');
    expect(night2Mood(base, true, false)).toBe('calm');
    expect(night2Mood({ ...base, knocked: true }, true, false)).toBe('tense');
    expect(night2Mood({ ...base, coolingMs: 60_000 }, true, false)).toBe('alarm');
    expect(night2Mood(base, true, true)).toBe('hush');
    expect(night2Mood({ ...base, status: 'fault' }, true, false)).toBe('hush');
    expect(night2Mood({ ...base, status: 'cleared' }, true, false)).toBe('cleared');
  });
});
