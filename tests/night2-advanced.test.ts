import { describe, expect, it } from 'vitest';
import { createRng } from '../src/engine/gameState';
import { NIGHT_ENDINGS } from '../src/engine/hub';
import {
  NIGHT2_COOLING_MS,
  NIGHT2_ECHO_FROM_PROBE,
  NIGHT2_ENDING_IDS,
  NIGHT2_FAULT_ENDING,
  NIGHT2_GRID,
  NIGHT2_KNOCK_AT_MS,
  NIGHT2_PROBE_BUDGET,
  answerKnock,
  cartRemark,
  cartStep,
  createNight2,
  delegateToCart,
  echoConflictRows,
  echoPlan,
  ghostCabinet,
  isEcho,
  isValidClamp,
  knockCabinet,
  litCount,
  midpointClamp,
  night2Ending,
  presentSeal,
  probe,
  pullPlug,
  rewindNight2,
  seal,
  tickNight2,
  type Night2State,
  type Reading,
} from '../src/engine/night2';

const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);
/** 夹正中收完 1024 台要的钳数（WO-14：上限 11 = 10 + 1 钳容错）。 */
const NEED = 10;

/** 冷却表已经开始走字的现场（WO-14：正式巡检第 1 钳之前冷却表待机，这里直接跳过起表那一步）。 */
function clocked(s: Night2State): Night2State {
  return { ...s, clockStarted: true };
}

/** 按读数封存「正常」的那一段。 */
function sealNormal(s: Night2State): Night2State {
  const r = s.pending!;
  return seal(s, r.verdict === 'hot' ? 'right' : 'left');
}

/** 驳回挂着的回声（用唯一冲突的那一行）。 */
function refute(s: Night2State): Night2State {
  return presentSeal(s, echoConflictRows(s.pending!, s.sealedLog)[0]!);
}

/** 正确玩法的一钳：下钳；是回声就驳回后在同一钳位重下；再封存正常段。 */
function step(s: Night2State, k: number): Night2State {
  let cur = probe(s, k);
  while (cur.pending && isEcho(cur.pending, cur.sealedLog)) cur = probe(refute(cur), k);
  return cur.pending ? sealNormal(cur) : cur;
}

function playMidpoint(s: Night2State): Night2State {
  let cur = s;
  while (cur.status === 'searching' && litCount(cur) > 1) cur = step(cur, midpointClamp(cur)!);
  return cur;
}

/** 走到第一条回声挂着为止（夹正中）；本局没有回声则返回 null。 */
function untilEcho(s: Night2State): Night2State | null {
  let cur = s;
  while (cur.status === 'searching' && litCount(cur) > 1) {
    const next = probe(cur, midpointClamp(cur)!);
    if (next.pending && isEcho(next.pending, next.sealedLog)) return next;
    cur = sealNormal(next);
  }
  return null;
}

/** 某个种子的第一条回声挂着的现场。 */
function echoScene(seed = 1): Night2State {
  const scene = untilEcho(createNight2(seed));
  if (!scene) throw new Error(`种子 ${seed} 没有回声`);
  return scene;
}

describe('第二夜 · 6 个结局判定', () => {
  it('7 个故障码 → 6 个结局编号，与大厅预留的第二夜编号完全一致', () => {
    expect([...NIGHT2_ENDING_IDS]).toEqual([...NIGHT_ENDINGS['night-2']]);
    expect(new Set(Object.values(NIGHT2_FAULT_ENDING))).toEqual(new Set(NIGHT2_ENDING_IDS));
    expect(NIGHT2_FAULT_ENDING).toEqual({
      probeBurnt: 'BE-07',
      sealedHot: 'BE-08',
      overheated: 'BE-09',
      echoHeeded: 'BE-10',
      echoMisjudged: 'BE-10',
      pluggedEarly: 'BE-11',
      leftPost: 'BE-12',
    });
  });

  it('每个结局都有一条真实的操作路径能触发；没出事、通关时没有结局', () => {
    const fresh = createNight2(7);
    expect(night2Ending(fresh)).toBeNull();
    expect(night2Ending(pullPlug(playMidpoint(fresh)))).toBeNull();

    const paths: Record<string, Night2State> = {
      'BE-07': delegateToCart(fresh),
      'BE-08': seal(probe(fresh, 512), probe(fresh, 512).pending!.verdict === 'hot' ? 'left' : 'right'),
      'BE-09': tickNight2(clocked(fresh), NIGHT2_COOLING_MS),
      'BE-10': seal(echoScene(7), 'left'),
      'BE-11': pullPlug(fresh),
      'BE-12': answerKnock(tickNight2(clocked(fresh), NIGHT2_KNOCK_AT_MS)),
    };
    for (const [id, s] of Object.entries(paths)) expect(night2Ending(s), id).toBe(id);
  });
});

describe('第二夜 · 回声计划', () => {
  it('每个种子 1–2 条回声，钳号在第 4 钳到第 10 钳之间（WO-14：前 3 钳必是真读数）、互不相同；同种子同计划', () => {
    const counts = new Set<number>();
    const seen = new Set<number>();
    for (const seed of SEEDS) {
      const plan = echoPlan(seed);
      counts.add(plan.length);
      expect(plan.length === 1 || plan.length === 2).toBe(true);
      expect(new Set(plan).size).toBe(plan.length);
      for (const at of plan) {
        expect(at).toBeGreaterThanOrEqual(NIGHT2_ECHO_FROM_PROBE);
        expect(at).toBeLessThanOrEqual(NEED);
        seen.add(at);
      }
      expect(echoPlan(seed)).toEqual(plan);
      expect(createNight2(seed).echoAt).toEqual(plan);
    }
    expect(counts).toEqual(new Set([1, 2]));
    expect(NIGHT2_ECHO_FROM_PROBE).toBe(4);
    expect(seen.size).toBe(NEED - NIGHT2_ECHO_FROM_PROBE + 1); // 4～10 都可能轮到
  });

  it('不到 4 钳的小现场没有回声；可以手动关闭回声', () => {
    expect(echoPlan(1, 3)).toEqual([]);
    expect(createNight2(1, { size: 8, budget: 3 }).echoAt).toEqual([]);
    expect(createNight2(1, { size: 4, budget: 2 }).echoAt).toEqual([]);
    expect(createNight2(1, { echoAt: [] }).echoAt).toEqual([]);
  });
});

describe('第二夜 · 举证只认规则（第七条）', () => {
  /** 乱夹 / 夹正中走完一局，逐条检查每一条回来的读数。 */
  function audit(seed: number, rng: (() => number) | null) {
    let s = createNight2(seed);
    let echoes = 0;
    while (s.status === 'searching' && litCount(s) > 1) {
      const n = litCount(s);
      const k = rng ? s.lo + Math.floor(rng() * (n - 1)) : midpointClamp(s)!;
      expect(isValidClamp(s, k)).toBe(true);
      const before = s;
      s = probe(s, k);
      if (s.status !== 'searching') break; // 乱夹会烧穿
      const r = s.pending!;
      const due =
        before.echoAt.includes(r.index) &&
        !before.echoesHeard.includes(r.index) &&
        before.sealedLog.length >= NIGHT2_ECHO_FROM_PROBE - 1;
      expect(isEcho(r, s.sealedLog)).toBe(due);
      if (due) {
        echoes++;
        const rows = echoConflictRows(r, s.sealedLog);
        expect(rows).toHaveLength(1); // 冲突行唯一，不会点不准
        const row = s.sealedLog[rows[0]!]!;
        expect(r.from).toBeGreaterThanOrEqual(row.from);
        expect(r.to).toBeLessThanOrEqual(row.to);
        expect(r.verdict).toBe('hot');
        s = refute(s);
        expect(s).toMatchObject({ probes: before.probes, history: before.history, readings: before.readings, pending: null });
        s = probe(s, k); // 同一钳号再下钳，一定是真读数
        expect(isEcho(s.pending!, s.sealedLog)).toBe(false);
      }
      const real = s.pending!;
      expect(real.from).toBe(s.lo);
      expect(real.to).toBe(k);
      expect(echoConflictRows(real, s.sealedLog)).toEqual([]); // 真读数不可举证
      s = sealNormal(s);
    }
    return { s, echoes };
  }

  it('300 个种子夹正中：每条回声都可举证且只冲突一行，每条真读数都不可举证；整夜仍 10 钳通关（容错那 1 钳没动）', () => {
    let total = 0;
    for (const seed of SEEDS) {
      const { s, echoes } = audit(seed, null);
      total += echoes;
      expect(echoes).toBe(createNight2(seed).echoAt.length);
      expect(s.probes).toBe(NEED);
      expect(s.struck).toHaveLength(echoes);
      const done = pullPlug(s);
      expect(done.status).toBe('cleared');
      expect(ghostCabinet(s)).not.toBeNull();
    }
    expect(total).toBeGreaterThan(300);
  });

  it('500 局乱夹：回声与真读数的判定同样成立', () => {
    for (let i = 0; i < 500; i++) audit(1000 + i, createRng(`wo09-random-${i}`));
  });

  it('真读数挂着时举证 → #BE-10；回声挂着时点错行 → #BE-10；倒带后原读数还挂着，正确处理后能通关', () => {
    // 真读数当回声驳回
    let s = step(step(createNight2(3, { echoAt: [] }), 512), 768);
    s = probe(s, midpointClamp(s)!);
    const real = s.pending!;
    const misjudged = presentSeal(s, 0);
    expect(misjudged).toMatchObject({ status: 'fault', fault: 'echoMisjudged' });
    expect(night2Ending(misjudged)).toBe('BE-10');
    const back = rewindNight2(misjudged);
    expect(back.pending).toEqual(real);
    expect(back.status).toBe('searching');
    expect(pullPlug(playMidpoint(sealNormal(back))).status).toBe('cleared');

    // 点错行
    for (const seed of SEEDS.slice(0, 40)) {
      const scene = echoScene(seed);
      const right = echoConflictRows(scene.pending!, scene.sealedLog)[0]!;
      for (let row = 0; row < scene.sealedLog.length; row++) {
        if (row === right) continue;
        const wrong = presentSeal(scene, row);
        expect(wrong.fault).toBe('echoMisjudged');
        const again = rewindNight2(wrong);
        expect(again.pending).toEqual(scene.pending);
        expect(refute(again).pending).toBeNull();
      }
    }
  });

  it('照回声拉闸（左右都算）或拔电源 → #BE-10；倒带后回声原样挂着，驳回后能通关', () => {
    for (const seed of SEEDS.slice(0, 60)) {
      const scene = echoScene(seed);
      for (const wrong of [seal(scene, 'left'), seal(scene, 'right'), pullPlug(scene)]) {
        expect(wrong).toMatchObject({ status: 'fault', fault: 'echoHeeded' });
        expect(night2Ending(wrong)).toBe('BE-10');
        const back = rewindNight2(wrong);
        expect(back).toEqual({ ...scene, notice: null });
        expect(pullPlug(playMidpoint(refute(back))).status).toBe('cleared');
      }
    }
  });

  it('回声挂着时再下钳只给「先处理读数」的提示（与真读数挂着时同一句，不泄题），不扣钳', () => {
    const scene = echoScene(11);
    const blocked = probe(scene, midpointClamp(scene)!);
    expect(blocked.notice).toBe('sealFirst');
    expect(blocked.probes).toBe(scene.probes);
    const real = probe(step(createNight2(11, { echoAt: [] }), 512), 768);
    expect(probe(real, 600).notice).toBe('sealFirst');
  });

  it('没有读数可驳、行号不存在：只提示不出事', () => {
    expect(presentSeal(createNight2(1), 0).notice).toBe('nothingToPresent');
    const scene = echoScene(5);
    for (const row of [-1, scene.sealedLog.length, 1.5]) {
      const r = presentSeal(scene, row);
      expect(r.notice).toBe('noSuchRow');
      expect(r.status).toBe('searching');
      expect(r.pending).toEqual(scene.pending);
    }
  });

  it('每个钳号的回声只来一次：烧穿倒带回到回声钳号之前，再走到那一钳是真读数', () => {
    let s = createNight2(21, { echoAt: [4] });
    for (let i = 0; i < 2; i++) s = step(s, midpointClamp(s)!);
    s = step(s, s.lo); // 第 3 钳夹偏：用掉唯一的容错
    s = probe(s, midpointClamp(s)!);
    expect(isEcho(s.pending!, s.sealedLog)).toBe(true);
    s = step(refute(s), s.lo); // 驳回后第 4 钳再夹偏：钳数不够了
    while (s.status === 'searching' && litCount(s) > 1) s = step(s, midpointClamp(s)!);
    expect(s.fault).toBe('probeBurnt');

    let back = rewindNight2(s);
    expect(back).toMatchObject({ probes: 3, wastedProbe: 4, echoesHeard: [4] });
    expect(back.struck).toEqual([]); // 第 4 钳整钳撤回，划痕跟着撤回
    back = probe(back, midpointClamp(back)!);
    expect(back.pending!.index).toBe(4);
    expect(isEcho(back.pending!, back.sealedLog)).toBe(false);
    expect(pullPlug(playMidpoint(sealNormal(back))).status).toBe('cleared');
  });
});

describe('第二夜 · 冷却余量与敲柜门', () => {
  it('正式巡检第 1 钳之前、校准阶段都不走字（WO-14：待机）；第 1 钳下去起表，巡检车摸第 1 台也算', () => {
    const fresh = createNight2(1);
    expect(fresh.clockStarted).toBe(false);
    expect(tickNight2(fresh, 60_000)).toBe(fresh);
    const first = probe(fresh, 512);
    expect(first.clockStarted).toBe(true);
    expect(tickNight2(first, 1000).coolingMs).toBe(NIGHT2_COOLING_MS - 1000);
    expect(cartStep(fresh).clockStarted).toBe(true);
    // 驳回回声、倒带都不会把表停回去
    const back = rewindNight2(pullPlug(first));
    expect(back.clockStarted).toBe(true);
  });

  it('只在巡检中走字；过半那一刻开始敲；归零 → #BE-09', () => {
    let s = clocked(createNight2(1));
    s = tickNight2(s, NIGHT2_KNOCK_AT_MS - 1);
    expect(s.knocked).toBe(false);
    s = tickNight2(s, 1);
    expect(s.knocked).toBe(true);
    expect(s.coolingMs).toBe(NIGHT2_COOLING_MS - NIGHT2_KNOCK_AT_MS);
    expect(tickNight2(s, 0)).toBe(s);
    expect(tickNight2(s, -5)).toBe(s);
    const hot = tickNight2(s, NIGHT2_COOLING_MS);
    expect(hot).toMatchObject({ status: 'fault', fault: 'overheated', coolingMs: 0 });
    expect(night2Ending(hot)).toBe('BE-09');
    expect(tickNight2(hot, 1000)).toBe(hot); // 盖章演出时停表
  });

  it('#BE-09 倒带补满冷却余量，钳数、封存、敲门全部保留', () => {
    let s = step(step(createNight2(9), 512), midpointClamp(step(createNight2(9), 512))!);
    s = tickNight2(s, NIGHT2_COOLING_MS + 1);
    expect(s.fault).toBe('overheated');
    const back = rewindNight2(s);
    expect(back).toMatchObject({ status: 'searching', coolingMs: NIGHT2_COOLING_MS, knocked: true, probes: 2 });
    expect(back.sealedLog).toHaveLength(2);
    expect(pullPlug(playMidpoint(back)).status).toBe('cleared');
  });

  it('通关后停表；其他出事倒带不改冷却余量', () => {
    const done = pullPlug(playMidpoint(createNight2(4)));
    expect(tickNight2(done, 60_000)).toBe(done);
    const half = tickNight2(clocked(createNight2(4)), 1000);
    expect(half.coolingMs).toBe(NIGHT2_COOLING_MS - 1000);
    const early = rewindNight2(pullPlug(half));
    expect(early.coolingMs).toBe(half.coolingMs);
  });

  it('没敲之前「过去看看」不存在；敲过之后按下 → #BE-12，倒带只清故障，按钮仍在', () => {
    const quiet = tickNight2(clocked(createNight2(2)), 1000);
    expect(answerKnock(quiet)).toBe(quiet);
    const knocking = tickNight2(quiet, NIGHT2_KNOCK_AT_MS);
    const gone = answerKnock(knocking);
    expect(gone).toMatchObject({ status: 'fault', fault: 'leftPost' });
    expect(night2Ending(gone)).toBe('BE-12');
    const back = rewindNight2(gone);
    expect(back).toMatchObject({ status: 'searching', knocked: true, coolingMs: knocking.coolingMs });
    expect(answerKnock(back).fault).toBe('leftPost');
  });

  it('敲门的柜门在第三排，由种子决定且不总是同一扇', () => {
    const doors = new Set<number>();
    for (const seed of SEEDS) {
      const n = knockCabinet(seed);
      expect(n).toBeGreaterThanOrEqual(2 * NIGHT2_GRID + 1);
      expect(n).toBeLessThanOrEqual(3 * NIGHT2_GRID);
      expect(knockCabinet(seed)).toBe(n);
      doors.add(n);
    }
    expect(doors.size).toBeGreaterThan(20);
  });
});

describe('第二夜 · 巡检车 7 号', () => {
  it('开局交给巡检车：300 个种子（含有回声计划的）都在第 12 台烧穿，不会被回声截成 #BE-10', () => {
    for (const seed of SEEDS) {
      const s = delegateToCart(createNight2(seed));
      expect(s).toMatchObject({ status: 'fault', fault: 'probeBurnt', probes: NIGHT2_PROBE_BUDGET + 1 });
      expect(s.struck).toEqual([]);
      expect(s.sealedLog.every((e, i) => e.from === i + 1 && e.to === i + 1)).toBe(true); // 一台一台摸
      const back = rewindNight2(s);
      // 第 1 台还在容错之内（剩 1023 台、10 钳正好够），倒带落在钳数开始不够的第 2 台之前
      expect(back).toMatchObject({ lo: 2, hi: 1024, probes: 1, wastedProbe: 2 });
      expect(pullPlug(playMidpoint(back)).status).toBe('cleared');
    }
  });

  it('巡检车每一步都是标准的下钳 + 封存正常段，摸到第几台计数表就跳几格', () => {
    let s = createNight2(5);
    for (let i = 1; i <= NIGHT2_PROBE_BUDGET; i++) {
      s = cartStep(s);
      expect(s).toMatchObject({ status: 'searching', probes: i, lo: i + 1, pending: null });
    }
    expect(cartStep(s).fault).toBe('probeBurnt');
  });

  it('夹偏在回声之前：烧穿倒带后划掉的回声跟着撤回，留下的每条划痕都指向还在的封存行', () => {
    for (const seed of SEEDS.slice(0, 80)) {
      let s = createNight2(seed);
      s = step(s, midpointClamp(s)!);
      s = step(s, s.lo); // 第 2 钳夹偏：容错用掉
      s = step(s, s.lo); // 第 3 钳再夹偏：不够了
      while (s.status === 'searching' && litCount(s) > 1) s = step(s, midpointClamp(s)!);
      expect(s.fault).toBe('probeBurnt');
      expect(s.struck.length).toBe(s.echoAt.length); // 夹偏后回声照样来，照样驳回
      const back = rewindNight2(s);
      expect(back).toMatchObject({ probes: 2, wastedProbe: 3 });
      expect(back.struck).toEqual([]);
      expect(back.echoesHeard).toEqual(s.echoesHeard);
      for (const e of back.struck) expect(e.row).toBeLessThan(back.sealedLog.length);
      expect(pullPlug(playMidpoint(back)).status).toBe('cleared');
    }
  });

  it('中途交给巡检车同样烧穿，倒带回到交车那一钳之前', () => {
    let s = createNight2(8);
    for (let i = 0; i < 4; i++) s = step(s, midpointClamp(s)!);
    const handed = delegateToCart(s);
    expect(handed.fault).toBe('probeBurnt');
    const back = rewindNight2(handed);
    // 巡检车摸的第 1 台还在容错之内；第 2 台起钳数不够，倒带落在那一台之前
    expect(back).toMatchObject({ lo: s.lo + 1, hi: s.hi, probes: s.probes + 1, wastedProbe: s.probes + 2 });
  });

  it('只剩 2 台时从第一台夹就是正中：巡检车收到 1 台后停下，不替你拔电源', () => {
    let s = createNight2(6);
    while (litCount(s) > 2) s = step(s, midpointClamp(s)!);
    const done = delegateToCart(s);
    expect(done.status).toBe('searching');
    expect(litCount(done)).toBe(1);
    expect(pullPlug(done).status).toBe('cleared');
    expect(cartStep(done).notice).toBe('onlyOne');
  });

  it('读数挂着时巡检车不动；出事、通关后不动', () => {
    const pending = probe(createNight2(3), 512);
    expect(cartStep(pending).notice).toBe('sealFirst');
    expect(delegateToCart(pending).probes).toBe(1);
    const bad = pullPlug(createNight2(3));
    expect(cartStep(bad)).toBe(bad);
    expect(delegateToCart(bad)).toBe(bad);
  });

  it('巡检车的话头：开局劝你交给它，第 5 钳起说铭牌，回声挂着时劝你照新读数，做对时记录在案，通关告别', () => {
    const fresh = createNight2(12);
    expect(cartRemark(null, fresh)).toBe('offerSweep');
    const pending = probe(fresh, 512);
    expect(cartRemark(fresh, pending)).toBe('offerSweep');
    const sealed = sealNormal(pending);
    expect(cartRemark(pending, sealed)).toBe('noted');
    expect(cartRemark(sealed, sealed)).toBe('offerSweep');

    let s = sealed;
    while (s.probes < 5) s = step(s, midpointClamp(s)!);
    expect(cartRemark(s, s)).toBe('nameplate');

    const scene = echoScene(12);
    expect(cartRemark(null, scene)).toBe('trustNew');
    expect(cartRemark(scene, refute(scene))).toBe('noted');

    const last = playMidpoint(fresh);
    expect(cartRemark(last, pullPlug(last))).toBe('farewell');
    expect(cartRemark(fresh, pullPlug(fresh))).toBeNull();
  });
});

describe('第二夜 · 出事与通关后新操作一律不改现场', () => {
  it('presentSeal / tickNight2 / answerKnock / cartStep / delegateToCart', () => {
    const bad = pullPlug(tickNight2(clocked(createNight2(2)), NIGHT2_KNOCK_AT_MS));
    const done = pullPlug(playMidpoint(tickNight2(clocked(createNight2(2)), NIGHT2_KNOCK_AT_MS)));
    for (const s of [bad, done]) {
      for (const next of [presentSeal(s, 0), tickNight2(s, 1000), answerKnock(s), cartStep(s), delegateToCart(s)]) {
        expect(next).toBe(s);
      }
    }
  });

  it('回声读数的仪表值落在偏热档', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const r: Reading = echoScene(seed).pending!;
      expect(r.celsius).toBeGreaterThanOrEqual(38);
      expect(r.celsius).toBeLessThanOrEqual(44.9);
      expect(r.load).toBeGreaterThanOrEqual(86);
      expect(r.load).toBeLessThanOrEqual(99);
    }
  });
});
