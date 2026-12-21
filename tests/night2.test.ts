import { describe, expect, it } from 'vitest';
import { createRng } from '../src/engine/gameState';
import { NIGHT_ENDINGS } from '../src/engine/hub';
import {
  NIGHT2_CABINETS,
  NIGHT2_COOLING_MS,
  NIGHT2_FAULT_ENDING,
  NIGHT2_GRID,
  NIGHT2_HOT_CELSIUS,
  NIGHT2_HOT_LOAD,
  NIGHT2_NORMAL_CELSIUS,
  NIGHT2_NORMAL_LOAD,
  NIGHT2_PROBE_BUDGET,
  cellOf,
  clampCounts,
  createNight2,
  echoConflictRows,
  isEcho,
  ghostCabinet,
  isBalanced,
  isPerfectShift,
  isWinnable,
  litCount,
  offCenterCount,
  midpointClamp,
  presentSeal,
  probe,
  probesNeeded,
  pullPlug,
  readingFigures,
  rewindNight2,
  seal,
  type Night2State,
} from '../src/engine/night2';

/** 按读数封存「正常」的那一段（玩家应做的反推：左边偏热 ⇒ 封右边）。 */
function sealNormal(s: Night2State): Night2State {
  const r = s.pending;
  if (!r) throw new Error('没有待封存的读数');
  return seal(s, r.verdict === 'hot' ? 'right' : 'left');
}

/**
 * 一钳：下钳 + 封存正常段。读数若是串线回声（WO-09），先拿冲突的封存记录驳回，再在同一钳位重新下钳。
 */
function step(s: Night2State, k: number): Night2State {
  let after = probe(s, k);
  while (after.pending && isEcho(after.pending, after.sealedLog)) {
    after = probe(presentSeal(after, echoConflictRows(after.pending, after.sealedLog)[0]!), k);
  }
  return after.pending ? sealNormal(after) : after;
}

/** 一直夹正中，直到收到 1 台或出事。 */
function playMidpoint(s: Night2State, pickUpper = false): Night2State {
  let cur = s;
  while (cur.status === 'searching' && litCount(cur) > 1) {
    const n = litCount(cur);
    const k = pickUpper && n % 2 === 1 ? cur.lo + Math.ceil(n / 2) - 1 : midpointClamp(cur)!;
    cur = step(cur, k);
  }
  return cur;
}

describe('第二夜 · 常量与规格一致', () => {
  it('1024 台、32 × 32、正中十钳 + 1 钳容错（WO-14 插队单：上限 11）、冷却 12 分钟', () => {
    expect(NIGHT2_CABINETS).toBe(1024);
    expect(NIGHT2_GRID * NIGHT2_GRID).toBe(NIGHT2_CABINETS);
    expect(NIGHT2_PROBE_BUDGET).toBe(11);
    expect(probesNeeded(NIGHT2_CABINETS)).toBe(10);
    expect(NIGHT2_PROBE_BUDGET).toBe(probesNeeded(NIGHT2_CABINETS) + 1);
    expect(NIGHT2_COOLING_MS).toBe(12 * 60 * 1000);
  });

  it('故障映射到第二夜预留的结局编号，6 个编号恰好用满（WO-09：两种听信回声的错共用 #BE-10）', () => {
    const codes = Object.values(NIGHT2_FAULT_ENDING);
    expect([...new Set(codes)].sort()).toEqual([...NIGHT_ENDINGS['night-2']].sort());
    expect(codes.filter((c) => c === 'BE-10')).toHaveLength(2);
    expect(NIGHT2_FAULT_ENDING.probeBurnt).toBe('BE-07');
    expect(NIGHT2_FAULT_ENDING.sealedHot).toBe('BE-08');
    expect(NIGHT2_FAULT_ENDING.pluggedEarly).toBe('BE-11');
  });

  it('上限不够收完时拒绝开局（防死解）', () => {
    expect(() => createNight2(1, { budget: 9 })).toThrow(RangeError);
    expect(() => createNight2(1, { size: 0 })).toThrow(RangeError);
    expect(() => createNight2(1, { size: 1, budget: 0 })).not.toThrow();
  });
});

describe('第二夜 · 最优钳数穷举（对手式最坏情况）', () => {
  // W(n) = 1 + min over k of max(W(左), W(右))，热源总往台数多的一边躲。
  const W: number[] = [0, 0];
  const bestSplits: number[][] = [[], []];
  for (let n = 2; n <= NIGHT2_CABINETS; n++) {
    let best = Infinity;
    let at: number[] = [];
    for (let left = 1; left < n; left++) {
      const cost = 1 + Math.max(W[left]!, W[n - left]!);
      if (cost < best) {
        best = cost;
        at = [left];
      } else if (cost === best) at.push(left);
    }
    W[n] = best;
    bestSplits[n] = at;
  }

  it('1–1024 每个规模的最少钳数都等于 ⌈log₂ n⌉', () => {
    for (let n = 1; n <= NIGHT2_CABINETS; n++) expect(W[n], `n=${n}`).toBe(probesNeeded(n));
  });

  it('1024 台时唯一最优钳位是正中（左右各 512）', () => {
    expect(bestSplits[1024]).toEqual([512]);
  });

  it('每个规模下，左右相差不超过 1 的钳位都是最优的', () => {
    for (let n = 2; n <= NIGHT2_CABINETS; n++) {
      expect(bestSplits[n], `n=${n}`).toContain(Math.floor(n / 2));
      expect(bestSplits[n], `n=${n}`).toContain(Math.ceil(n / 2));
    }
  });
});

describe('第二夜 · 夹正中必通关', () => {
  it('1–1024 每个规模：夹正中恰好 ⌈log₂ n⌉ 钳收到 1 台并通关', () => {
    for (let n = 1; n <= NIGHT2_CABINETS; n++) {
      const end = playMidpoint(createNight2(n, { size: n }));
      expect(end.status, `n=${n}`).toBe('searching');
      expect(litCount(end), `n=${n}`).toBe(1);
      expect(end.probes, `n=${n}`).toBe(probesNeeded(n));
      expect(pullPlug(end).status, `n=${n}`).toBe('cleared');
    }
  });

  it('防死解种子：300 个数字种子 + 字符串种子，1024 台都在 10 钳内通关（两个中点任选）', () => {
    const seeds = [...Array.from({ length: 300 }, (_, i) => i), 'classroom', '020', 'B3', '', 'night-2'];
    for (const seed of seeds) {
      for (const upper of [false, true]) {
        const end = playMidpoint(createNight2(seed), upper);
        expect(end.probes, `seed=${String(seed)}`).toBe(10);
        expect(litCount(end)).toBe(1);
        const done = pullPlug(end);
        expect(done.status).toBe('cleared');
        expect(done.fault).toBeNull();
      }
    }
  });

  it('不同种子收到的那一台不总是同一台（背位置没用）', () => {
    const ghosts = new Set<number>();
    for (let seed = 0; seed < 64; seed++) ghosts.add(ghostCabinet(playMidpoint(createNight2(seed)))!);
    expect(ghosts.size).toBeGreaterThan(16);
  });
});

describe('第二夜 · 夹偏一次仍可通关、夹偏两次必烧穿（WO-14：11 钳容错）', () => {
  /** 按给定钳号夹偏（offset 台），其余夹正中；偏位非法或恰好仍在正中时返回 null。 */
  function playDeviating(seed: number | string, deviations: ReadonlyMap<number, number>): Night2State | null {
    let s = createNight2(seed);
    while (s.status === 'searching' && litCount(s) > 1) {
      let k = midpointClamp(s)!;
      const off = deviations.get(s.probes + 1);
      if (off !== undefined) {
        k += off;
        if (isBalanced(s, k) || k < s.lo || k >= s.hi) return null;
      }
      s = step(s, k);
    }
    return s;
  }

  it('第 1 钳穷举全部偏位：每一个都还能在 11 钳内收完，夹偏计 1 钳，不是满分', () => {
    let checked = 0;
    for (let k = 1; k < NIGHT2_CABINETS; k++) {
      if (k === 512) continue;
      const end = playDeviating(7, new Map([[1, k - 512]]));
      expect(end, `k=${k}`).not.toBeNull();
      expect(end!.status, `k=${k}`).toBe('searching');
      expect(litCount(end!)).toBe(1);
      expect(end!.probes).toBe(11);
      expect(offCenterCount(end!)).toBe(1);
      const done = pullPlug(end!);
      expect(done.status).toBe('cleared');
      expect(isPerfectShift(done)).toBe(false);
      checked++;
    }
    expect(checked).toBe(1022);
  });

  it('第 1 钳夹偏后，第 2～11 钳任一钳再夹偏（抽 3 个种子）：钳数当场不够 → 第 12 钳烧穿 → 倒带回到第二次夹偏之前 → 夹正中通关', () => {
    for (const seed of [1, 42, 'museum']) {
      for (let at = 2; at <= 10; at++) {
        let s = step(createNight2(seed), 511); // 第 1 钳夹偏 1 台：用掉唯一的容错
        expect(isWinnable(s)).toBe(true);
        while (s.probes + 1 < at) s = step(s, midpointClamp(s)!);
        const before = s;
        for (let k = before.lo; k < before.hi; k += Math.max(1, Math.floor(litCount(before) / 7))) {
          if (isBalanced(before, k)) continue;
          const cur = step(before, k);
          if (isWinnable(cur)) continue; // 奇数段上偏 2 台有时仍够（见下一条）
          const burnt = playMidpoint(cur);
          expect(litCount(burnt)).toBeGreaterThan(1);
          expect(burnt.fault).toBe('probeBurnt');
          expect(burnt.probes).toBe(12);
          expect(NIGHT2_FAULT_ENDING[burnt.fault!]).toBe('BE-07');
          const back = rewindNight2(burnt);
          expect(back.wastedProbe).toBe(at);
          expect([back.lo, back.hi, back.probes]).toEqual([before.lo, before.hi, before.probes]);
          expect(back.sealedLog).toEqual(before.sealedLog);
          expect(back.readings).toEqual(before.readings);
          const end = playMidpoint(back);
          expect(end.probes).toBe(11);
          expect(pullPlug(end).status).toBe('cleared');
        }
      }
    }
  });

  it('开局两钳都夹偏必烧穿：钳数当场不够，倒带回到第二次夹偏之前', () => {
    for (const seed of [3, 'b3']) {
      let s = step(createNight2(seed), 1); // 左 1 台：剩 1023 台，还要 10 钳，正好用完容错
      expect(isWinnable(s)).toBe(true);
      s = step(s, s.lo); // 再偏：剩 1022 台，只剩 9 钳
      expect(isWinnable(s)).toBe(false);
      expect(offCenterCount(s)).toBe(2);
      const burnt = playMidpoint(s);
      expect(burnt.fault).toBe('probeBurnt');
      expect(burnt.probes).toBe(12);
      const back = rewindNight2(burnt);
      expect(back.wastedProbe).toBe(2);
      expect(back.probes).toBe(1);
      expect(offCenterCount(back)).toBe(1);
    }
  });

  it('倒带后重夹同一钳，读数完全一样', () => {
    let s = createNight2(99);
    s = step(s, 300); // 第一次夹偏：容错用掉
    s = step(s, s.lo + 3); // 第二次夹偏：不够了
    const second = s.readings[1]!;
    while (litCount(s) > 1 && s.status === 'searching') s = step(s, midpointClamp(s)!);
    if (litCount(s) > 1) s = probe(s, midpointClamp(s)!);
    expect(s.fault).toBe('probeBurnt');
    const back = rewindNight2(s);
    expect(back.probes).toBe(1);
    expect(back.wastedProbe).toBe(2);
    const again = probe(back, second.k).pending!;
    expect(again).toEqual(second);
  });
});

describe('第二夜 · 读数自洽（它会躲，但从不说谎）', () => {
  it('500 局乱夹：读数与最终那 1 台一致，封存段从不含它，亮着的始终连续', () => {
    for (let game = 0; game < 500; game++) {
      const rng = createRng(`chaos|${game}`);
      let s = createNight2(game, { budget: 40 });
      while (litCount(s) > 1) {
        const k = s.lo + Math.floor(rng() * (s.hi - s.lo));
        s = step(s, k);
        expect(s.status).toBe('searching');
        expect(s.lo).toBeLessThanOrEqual(s.hi);
        // 亮着的 = [lo, hi]，封存的正好补满其余编号。
        const sealedCount = s.sealedLog.reduce((sum, e) => sum + (e.to - e.from + 1), 0);
        expect(sealedCount + litCount(s)).toBe(NIGHT2_CABINETS);
      }
      const ghost = ghostCabinet(s)!;
      for (const r of s.readings) {
        const inside = ghost >= r.from && ghost <= r.to;
        expect(r.verdict === 'hot', `game=${game} probe=${r.index}`).toBe(inside);
      }
      for (const e of s.sealedLog) expect(ghost < e.from || ghost > e.to).toBe(true);
    }
  });

  it('读数总指向台数多的一边；平手时由种子和钳位决定，同一现场同一结果', () => {
    const s = createNight2(5);
    expect(probe(s, 100).pending!.verdict).toBe('normal'); // 左 100 < 右 924
    expect(probe(s, 900).pending!.verdict).toBe('hot'); // 左 900 > 右 124
    const tie = probe(s, 512).pending!.verdict;
    expect(probe(createNight2(5), 512).pending!.verdict).toBe(tie);
    const sides = new Set<string>();
    for (let seed = 0; seed < 32; seed++) sides.add(probe(createNight2(seed), 512).pending!.verdict);
    expect(sides).toEqual(new Set(['hot', 'normal']));
  });

  it('钳子两侧台数是明牌，正中判定含两个中点', () => {
    const s = createNight2(1);
    expect(clampCounts(s, 512)).toEqual({ left: 512, right: 512 });
    expect(isBalanced(s, 512)).toBe(true);
    expect(isBalanced(s, 511)).toBe(false);
    const odd = createNight2(1, { size: 7 });
    expect(isBalanced(odd, 3)).toBe(true);
    expect(isBalanced(odd, 4)).toBe(true);
    expect(isBalanced(odd, 5)).toBe(false);
    expect(isBalanced(odd, 7)).toBe(false);
  });
});

describe('第二夜 · 规则拒绝与故障', () => {
  it('读数没封存就再下钳：只提示，不扣钳（连点也不会多扣）', () => {
    const s = probe(createNight2(3), 512);
    const again = probe(probe(s, 256), 256);
    expect(again.notice).toBe('sealFirst');
    expect(again.probes).toBe(1);
    expect(again.readings).toHaveLength(1);
    expect(again.status).toBe('searching');
  });

  it('钳位越界、无读数封存、只剩 1 台再下钳：只提示', () => {
    const s = createNight2(3);
    for (const k of [0, 1024, 2000, 1.5, -3]) {
      const r = probe(s, k);
      expect(r.notice, `k=${k}`).toBe('outOfRange');
      expect(r.probes).toBe(0);
    }
    expect(seal(s, 'left').notice).toBe('nothingToSeal');
    const one = playMidpoint(s);
    const extra = probe(one, one.lo);
    expect(extra.notice).toBe('onlyOne');
    expect(extra.probes).toBe(10);
  });

  it('封了偏热的那一段 → sealedHot（BE-08），现场不变，倒带只清故障', () => {
    const s = probe(createNight2(3), 100); // 左 100 台：正常，热源在右边
    expect(s.pending!.verdict).toBe('normal');
    const bad = seal(s, 'right');
    expect(bad.status).toBe('fault');
    expect(bad.fault).toBe('sealedHot');
    expect([bad.lo, bad.hi]).toEqual([1, 1024]);
    expect(bad.sealedLog).toEqual([]);
    const back = rewindNight2(bad);
    expect(back.status).toBe('searching');
    expect(back.pending).toEqual(s.pending);
    const good = seal(back, 'left');
    expect([good.lo, good.hi]).toEqual([101, 1024]);
    expect(good.sealedLog).toEqual([{ from: 1, to: 100, probe: 1 }]);
  });

  it('偏热在左 → 封右边；封存记录写对区段和钳号', () => {
    const s = probe(createNight2(3), 900);
    expect(s.pending!.verdict).toBe('hot');
    expect(seal(s, 'left').fault).toBe('sealedHot');
    const good = seal(s, 'right');
    expect([good.lo, good.hi]).toEqual([1, 900]);
    expect(good.sealedLog).toEqual([{ from: 901, to: 1024, probe: 1 }]);
  });

  it('剩不止 1 台就拔电源 → pluggedEarly（BE-11），现场保留；收到 1 台才通关', () => {
    const s = step(createNight2(8), 512);
    const bad = pullPlug(s);
    expect(bad.fault).toBe('pluggedEarly');
    expect([bad.lo, bad.hi]).toEqual([s.lo, s.hi]);
    const back = rewindNight2(bad);
    expect(back.status).toBe('searching');
    expect(back.sealedLog).toEqual(s.sealedLog);
    const end = playMidpoint(back);
    const done = pullPlug(end);
    expect(done.status).toBe('cleared');
    expect(ghostCabinet(done)).toBe(end.lo);
  });

  it('出事或通关后，所有操作都不改变现场', () => {
    const bad = pullPlug(createNight2(2));
    for (const next of [probe(bad, 512), seal(bad, 'left'), pullPlug(bad)]) expect(next).toBe(bad);
    const done = pullPlug(playMidpoint(createNight2(2)));
    for (const next of [probe(done, 1), seal(done, 'left'), pullPlug(done), rewindNight2(done)]) expect(next).toBe(done);
  });

  it('还没收到 1 台时不给热源编号', () => {
    expect(ghostCabinet(createNight2(1))).toBeNull();
  });
});

describe('第二夜 · 读数仪表（温度 / 负载）', () => {
  it('两档区间不重叠，数值落在本档区间内', () => {
    expect(NIGHT2_NORMAL_CELSIUS[1]).toBeLessThan(NIGHT2_HOT_CELSIUS[0]);
    expect(NIGHT2_NORMAL_LOAD[1]).toBeLessThan(NIGHT2_HOT_LOAD[0]);
    for (let seed = 0; seed < 50; seed++) {
      for (let index = 1; index <= 10; index++) {
        const hot = readingFigures(seed, index, 'hot');
        const normal = readingFigures(seed, index, 'normal');
        expect(hot.celsius).toBeGreaterThanOrEqual(NIGHT2_HOT_CELSIUS[0]);
        expect(hot.celsius).toBeLessThanOrEqual(NIGHT2_HOT_CELSIUS[1]);
        expect(hot.load).toBeGreaterThanOrEqual(NIGHT2_HOT_LOAD[0]);
        expect(hot.load).toBeLessThanOrEqual(NIGHT2_HOT_LOAD[1]);
        expect(normal.celsius).toBeGreaterThanOrEqual(NIGHT2_NORMAL_CELSIUS[0]);
        expect(normal.celsius).toBeLessThanOrEqual(NIGHT2_NORMAL_CELSIUS[1]);
        expect(normal.load).toBeGreaterThanOrEqual(NIGHT2_NORMAL_LOAD[0]);
        expect(normal.load).toBeLessThanOrEqual(NIGHT2_NORMAL_LOAD[1]);
        expect(Number.isInteger(hot.load) && Number.isInteger(normal.load)).toBe(true);
        expect(Math.round(hot.celsius * 10)).toBeCloseTo(hot.celsius * 10, 6);
      }
    }
  });

  it('同一（种子, 第几钳）同一数值；数值与钳位、热源离多远无关', () => {
    const a = probe(createNight2(11), 100).pending!; // 左 100 台正常
    const b = probe(createNight2(11), 300).pending!; // 左 300 台正常
    expect(a.verdict).toBe('normal');
    expect(b.verdict).toBe('normal');
    expect([a.celsius, a.load]).toEqual([b.celsius, b.load]);
    expect(readingFigures(11, 1, 'normal')).toEqual({ celsius: a.celsius, load: a.load });
  });
});

describe('第二夜 · 灯阵坐标', () => {
  it('1–1024 一一映射到 32 × 32，越界抛错', () => {
    const seen = new Set<string>();
    for (let n = 1; n <= NIGHT2_CABINETS; n++) {
      const { row, col } = cellOf(n);
      expect(row >= 1 && row <= 32 && col >= 1 && col <= 32).toBe(true);
      seen.add(`${row},${col}`);
    }
    expect(seen.size).toBe(1024);
    expect(cellOf(1)).toEqual({ row: 1, col: 1 });
    expect(cellOf(32)).toEqual({ row: 1, col: 32 });
    expect(cellOf(33)).toEqual({ row: 2, col: 1 });
    expect(cellOf(1024)).toEqual({ row: 32, col: 32 });
    for (const bad of [0, 1025, 2.5]) expect(() => cellOf(bad)).toThrow(RangeError);
  });
});
