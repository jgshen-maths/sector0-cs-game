/**
 * WO-17 · 第三夜墙上三路通道面板的声光（`src/ui/night3.ts` 的纯函数）。
 *
 * - 预警条三档与滴答点：前一半每 1 秒、再 2 秒每 0.5 秒、最后 2 秒每 0.25 秒，走满那一刻不滴；
 * - 面板声音只由杆子、总闸格数与预警条推出：拉上 / 放下、满格「咔」（第 4 格跳闸时不「咔」）、滴答（科技馆木鱼）；
 * - 互等时四台机器的灯照旧：灯态只看各自的杆子，不随预警条变（不标出谁在等谁）；
 * - 补发铃响了一次才「微亮」，补发被拒不亮；
 * - 新文案四套齐全、0 术语。
 */
import { describe, expect, it } from 'vitest';
import { SKINS, resolveText, type Locale, type TextKey } from '../src/engine/gameState';
import { CUE_IDS, cueLength, MAX_CUE_MS } from '../src/engine/feedback';
import {
  GRIDLOCK_MS,
  MACHINES,
  MACHINE_NEEDS,
  createNight3,
  night3Discard,
  pullLever,
  ringBell,
  tickNight3,
  type MachineId,
  type Night3State,
} from '../src/engine/night3';
import {
  BECKON_MS,
  GRIDLOCK_TICKS,
  bellRang,
  gridlockStage,
  gridlockTicks,
  machineLamp,
  night3PanelCues,
} from '../src/ui/night3';

const BANNED_ZH = /二进制|逻辑门|真值表|布尔|比特|算法|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|信道|重传|字节/;
const BANNED_EN =
  /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|packet|checksum|parity|deadlock|schedul|priority|process|protocol|byte|retransmi/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3400-\u9fff]/;
const NEW_KEYS = ['n3.lamp.standby.note', 'n3.breaker.full', 'n3.mirror.title', 'n3.mirror.toPanel', 'n3.mirror.toBoard'] as TextKey[];

function pullAll(s: Night3State, m: MachineId): Night3State {
  let next = s;
  MACHINE_NEEDS[m].forEach((_, i) => {
    if (!next.levers[m][i]) next = pullLever(next, m, i);
  });
  return next;
}

/** 收报机拿齐，把第一份全部收进托盘（收完它自己放下）。 */
function receiveFirst(seed: number): Night3State {
  let s = pullAll(createNight3(seed), 'receiver');
  for (let i = 0; i < 200 && s.tape.incoming.length > 0; i++) s = tickNight3(s, 250);
  return s;
}

/** 造一个互等：收报机只拿通讯线、补发铃只拿 1 格电、译码机拿 2 格电（总闸满，收报机缺电、补发铃缺通讯线）。 */
function standOff(seed: number): Night3State {
  let s = createNight3(seed);
  s = pullLever(s, 'receiver', MACHINE_NEEDS.receiver.indexOf('comms'));
  s = pullLever(s, 'bell', MACHINE_NEEDS.bell.indexOf('power'));
  s = pullLever(s, 'decoder', 0);
  s = pullLever(s, 'decoder', 1);
  return s;
}

describe('WO-17 · 互等预警条三档与滴答', () => {
  it('三档：没走 0、前一半 1、再 2 秒 2、最后 2 秒 3', () => {
    expect(gridlockStage(0)).toBe(0);
    expect(gridlockStage(1)).toBe(1);
    expect(gridlockStage(GRIDLOCK_MS / 2 - 1)).toBe(1);
    expect(gridlockStage(GRIDLOCK_MS / 2)).toBe(2);
    expect(gridlockStage(GRIDLOCK_MS - 2001)).toBe(2);
    expect(gridlockStage(GRIDLOCK_MS - 2000)).toBe(3);
    expect(gridlockStage(GRIDLOCK_MS)).toBe(3);
  });

  it('滴答点越来越密，都落在走满之前', () => {
    expect([...GRIDLOCK_TICKS].sort((a, b) => a - b)).toEqual([...GRIDLOCK_TICKS]);
    expect(GRIDLOCK_TICKS[0]).toBeGreaterThan(0);
    expect(GRIDLOCK_TICKS.at(-1)!).toBeLessThan(GRIDLOCK_MS);
    const gaps = GRIDLOCK_TICKS.slice(1).map((p, i) => p - GRIDLOCK_TICKS[i]!);
    for (let i = 2; i < gaps.length; i++) expect(gaps[i]!).toBeLessThanOrEqual(gaps[i - 1]!);
    expect(new Set(gaps.slice(1))).toEqual(new Set([1000, 500, 250]));
    expect(gridlockTicks(0, 0)).toBe(0);
    expect(gridlockTicks(3000, 0)).toBe(0); // 圈断了归零：不滴
    expect(gridlockTicks(0, GRIDLOCK_MS)).toBe(GRIDLOCK_TICKS.length);
  });

  it('按 250 毫秒一步走满：每步最多滴一下，最后 2 秒每步都滴', () => {
    let total = 0;
    for (let ms = 0; ms < GRIDLOCK_MS; ms += 250) {
      const n = gridlockTicks(ms, ms + 250);
      expect(n).toBeLessThanOrEqual(1);
      if (ms >= GRIDLOCK_MS - 2000 && ms + 250 < GRIDLOCK_MS) expect(n).toBe(1);
      total += n;
    }
    expect(total).toBe(GRIDLOCK_TICKS.length);
  });
});

describe('WO-17 · 面板声音只由杆子、总闸与预警条推出', () => {
  it('拉上一根是「嗒」上，自己放下是「嗒」下', () => {
    const s0 = createNight3(7);
    const s1 = pullLever(s0, 'patcher', 0);
    expect(night3PanelCues(s0, s1, 'night-shift')).toEqual(['n3.leverUp']);
    const s2 = pullLever(s1, 'patcher', 0);
    expect(night3PanelCues(s1, s2, 'night-shift')).toEqual(['n3.leverDown']);
    // 收报机收完最后一张自己放下
    let s = pullAll(createNight3(7), 'receiver');
    let heard: string[] = [];
    for (let i = 0; i < 200 && s.tape.incoming.length > 0; i++) {
      const next = tickNight3(s, 250);
      heard = heard.concat(night3PanelCues(s, next, 'night-shift'));
      s = next;
    }
    expect(heard).toEqual(['n3.leverDown']);
  });

  it('拉到满 3 格「咔」一声；第 4 格跳闸时不「咔」', () => {
    let s = createNight3(11);
    s = pullLever(s, 'decoder', 0);
    s = pullLever(s, 'decoder', 1);
    const full = pullLever(s, 'patcher', 0);
    expect(night3PanelCues(s, full, 'night-shift')).toEqual(['n3.leverUp', 'n3.full']);
    const tripped = pullLever(full, 'bell', MACHINE_NEEDS.bell.indexOf('power'));
    expect(tripped.status).toBe('fault');
    expect(night3PanelCues(full, tripped, 'night-shift')).toEqual(['n3.leverUp']);
  });

  it('互等时预警条一走就滴，越走越密；科技馆换木鱼声；放下一根，条归零，不再滴', () => {
    for (const seed of [1, 2, 3, 42, 99]) {
      let s = standOff(seed);
      expect(s.status).toBe('working');
      const ticks: string[] = [];
      for (let ms = 0; ms < GRIDLOCK_MS - 250; ms += 250) {
        const next = tickNight3(s, 250);
        ticks.push(...night3PanelCues(s, next, 'night-shift'));
        expect(night3PanelCues(s, next, 'museum').every((c) => c === 'n3.tickSoft')).toBe(true);
        s = next;
      }
      expect(s.gridlockMs).toBe(GRIDLOCK_MS - 250);
      expect(ticks.length).toBe(GRIDLOCK_TICKS.length);
      expect(ticks.every((c) => c === 'n3.tick')).toBe(true);
      const broken = pullLever(s, 'decoder', 0);
      expect(broken.gridlockMs).toBe(0);
      const after = tickNight3(broken, 250);
      expect(night3PanelCues(broken, after, 'night-shift')).toEqual([]);
    }
  });

  it('面板用到的声音都有配方，且不超过 3 秒', () => {
    for (const id of ['n3.leverUp', 'n3.leverDown', 'n3.full', 'n3.tick', 'n3.tickSoft'] as const) {
      expect(CUE_IDS).toContain(id);
      expect(cueLength(id)).toBeLessThanOrEqual(MAX_CUE_MS);
    }
  });
});

describe('WO-17 · 不标出谁在等谁', () => {
  it('互等前后、预警条走到哪一档，四台机器的灯态完全相同', () => {
    for (const seed of [5, 17, 123]) {
      let s = standOff(seed);
      const before = MACHINES.map((m) => machineLamp(s.levers, m, false));
      for (let ms = 0; ms < GRIDLOCK_MS - 250; ms += 250) {
        s = tickNight3(s, 250);
        expect(MACHINES.map((m) => machineLamp(s.levers, m, false))).toEqual(before);
      }
      // 没拿齐的都是「没拿齐」，灯不分「在等」和「被等」
      expect(before).toEqual(['partial', 'partial', 'off', 'partial']);
    }
  });
});

describe('WO-17 · 补发铃响完收报机那一排微亮', () => {
  it('补发成功才亮；补发被拒（手上已有这一段）不亮', () => {
    let s = receiveFirst(3);
    const one = s.tape.tray.find((id) => s.tape.strips[id]!.seq === 1)!;
    s = pullAll(s, 'bell');
    const refused = ringBell(s, 1); // 托盘里还有第 1 段
    expect(bellRang(s, refused)).toBe(false);
    s = night3Discard(s, one);
    const rang = ringBell(s, 1);
    expect(bellRang(s, rang)).toBe(true);
    expect(night3PanelCues(s, rang, 'night-shift')).toEqual(['n3.leverDown']); // 补发铃响一次自己放下
    expect(BECKON_MS).toBeGreaterThan(1000);
    expect(BECKON_MS).toBeLessThan(3000);
  });
});

describe('WO-17 · 面板新文案（中英 × 两皮肤）', () => {
  it('四套齐全、0 术语、科技馆不串台、英文没有汉字', () => {
    for (const locale of ['zh-CN', 'en'] as Locale[]) {
      for (const skin of SKINS) {
        for (const key of NEW_KEYS) {
          const text = resolveText(key, { locale, skin });
          expect(text.length, key).toBeGreaterThan(0);
          expect(text).not.toBe(key);
          if (locale === 'en') {
            expect(CJK.test(text), `${key}: ${text}`).toBe(false);
            expect(BANNED_EN.test(text), `${key}: ${text}`).toBe(false);
            if (skin === 'museum') expect(NIGHT_ONLY_EN.test(text), `${key}: ${text}`).toBe(false);
          } else {
            expect(BANNED_ZH.test(text), `${key}: ${text}`).toBe(false);
            if (skin === 'museum') expect(NIGHT_ONLY_ZH.test(text), `${key}: ${text}`).toBe(false);
          }
        }
      }
    }
    // 科技馆有自己的说法（不是照搬深夜值班）
    expect(resolveText('n3.lamp.standby.note', { locale: 'zh-CN', skin: 'museum' })).not.toBe(
      resolveText('n3.lamp.standby.note', { locale: 'zh-CN', skin: 'night-shift' }),
    );
  });
});
