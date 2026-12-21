/**
 * WO-14（插队单）· 第二夜新手引导、11 钳容错与防误导：
 * Stage 0 校准与跳过、11 钳上限与 1 次夹偏可通关、10 钳满分印章、钳数不够预警与回退、
 * 冷却待机与翻阅守则暂停、真护盖两步拔电、巡检车中途叫停、串线回声第 4 钳起、步骤条与灯阵标尺。
 */
import { describe, expect, it } from 'vitest';

import { resolveText, type Locale, type Skin } from '../src/engine/gameState';
import {
  NIGHT2_CALIBRATION_BUDGET,
  NIGHT2_CALIBRATION_SIZE,
  NIGHT2_COOLING_MS,
  NIGHT2_ECHO_FROM_PROBE,
  NIGHT2_PROBE_BUDGET,
  cartStep,
  createNight2,
  delegateToCart,
  echoConflictRows,
  finishCalibration,
  isEcho,
  isPerfectShift,
  isWinnable,
  isWinnableNow,
  litCount,
  midpointClamp,
  night2Ending,
  offCenterCount,
  presentSeal,
  probe,
  pullPlug,
  recallCart,
  rewindNight2,
  rewindToWinnable,
  seal,
  skipCalibration,
  startCalibration,
  tickNight2,
  type Night2State,
} from '../src/engine/night2';
import { dodges, renderDebrief02 } from '../src/engine/night2Feedback';
import { NIGHT2_RULEBOOK, renderPage } from '../src/engine/rulebook';
import {
  NIGHT2_TABS,
  calibrationCue,
  coolingPause,
  guidedLever,
  hasLiveNight2,
  night2Step,
  noticePage,
  offCenterNote,
  patrolFolderPage,
  plugCoverStep,
  rulerLabels,
  showShortWarning,
} from '../src/ui/night2';

const CONTEXTS: { locale: Locale; skin: Skin }[] = [
  { locale: 'zh-CN', skin: 'night-shift' },
  { locale: 'zh-CN', skin: 'museum' },
  { locale: 'en', skin: 'night-shift' },
  { locale: 'en', skin: 'museum' },
];

function sealNormal(s: Night2State): Night2State {
  return seal(s, s.pending!.verdict === 'hot' ? 'right' : 'left');
}

/** 一钳：下钳；是回声就驳回后同一钳位重下；再封存正常段。 */
function step(s: Night2State, k: number): Night2State {
  let cur = probe(s, k);
  while (cur.pending && isEcho(cur.pending, cur.sealedLog)) {
    cur = probe(presentSeal(cur, echoConflictRows(cur.pending, cur.sealedLog)[0]!), k);
  }
  return cur.pending ? sealNormal(cur) : cur;
}

function playMidpoint(s: Night2State): Night2State {
  let cur = s;
  while (cur.status === 'searching' && litCount(cur) > 1) cur = step(cur, midpointClamp(cur)!);
  return cur;
}

describe('Stage 0 · 8 台测试柜校准', () => {
  it('开局：8 台、3 钳、没有回声、冷却 12:00 待机、没有巡检车', () => {
    const cal = startCalibration('wo14-cal');
    expect(cal).toMatchObject({ phase: 'calibration', size: 8, budget: 3, lo: 1, hi: 8, echoAt: [], clockStarted: false });
    expect(NIGHT2_CALIBRATION_SIZE).toBe(8);
    expect(NIGHT2_CALIBRATION_BUDGET).toBe(3);
    expect(cal.coolingMs).toBe(NIGHT2_COOLING_MS);
    expect(tickNight2(cal, 60_000)).toBe(cal); // 冷却表不走字
    expect(cartStep(cal)).toBe(cal); // 没有巡检车
    expect(delegateToCart(cal)).toBe(cal);
    expect(createNight2('x', { phase: 'calibration' })).toEqual(startCalibration('x'));
  });

  it('三步闭环：第 1 钳只认第 4 台 → 第 1 次封存只亮正确闸刀 → 4 → 2 → 1 拔电源 → 自检通过', () => {
    for (const seed of ['wo14-a', 'wo14-b', 3, 7, 11]) {
      let s = startCalibration(seed);
      expect(calibrationCue(s)).toBe('step1');
      expect(night2Step(s)).toBe(1);
      // 夹偏只提示，不扣钳、不出事
      for (const k of [1, 2, 3, 5, 6, 7]) {
        const off = probe(s, k);
        expect(off.notice, `k=${k}`).toBe('calibrateCenter');
        expect(off.probes).toBe(0);
        expect(off.status).toBe('searching');
      }
      s = probe(s, 4);
      expect(calibrationCue(s)).toBe('step2');
      expect(night2Step(s)).toBe(2);
      const right = guidedLever(s)!;
      expect(right).toBe(s.pending!.verdict === 'hot' ? 'right' : 'left');
      // 拉错闸：只提示，不出事
      const wrong = seal(s, right === 'left' ? 'right' : 'left');
      expect(wrong.notice).toBe('calibrateHot');
      expect(wrong.status).toBe('searching');
      expect(night2Ending(wrong)).toBeNull();
      s = seal(s, right);
      expect(litCount(s)).toBe(4);
      expect(guidedLever(s)).toBeNull(); // 之后两只闸刀都解锁
      expect(calibrationCue(s)).toBe('step3');
      // 没收到 1 台就拔：只提示
      expect(pullPlug(s).notice).toBe('calibratePlugEarly');
      s = playMidpoint(s);
      expect(litCount(s)).toBe(1);
      expect(s.probes).toBe(3);
      expect(night2Step(s)).toBe(3);
      expect(s.clockStarted).toBe(false); // 校准不起表
      s = pullPlug(s);
      expect(s.status).toBe('cleared');
      expect(calibrationCue(s)).toBe('passed');
      const patrol = finishCalibration(s);
      expect(patrol).toEqual(createNight2(seed));
      expect(patrol.phase).toBe('patrol');
    }
  });

  it('没通关不能「自检通过」；跳过随时可以；正式巡检里跳过、通过都原样返回', () => {
    const cal = probe(startCalibration(5), 4);
    expect(finishCalibration(cal)).toBe(cal);
    expect(skipCalibration(cal)).toEqual(createNight2(5));
    expect(skipCalibration(startCalibration(5))).toEqual(createNight2(5));
    const patrol = createNight2(5);
    expect(skipCalibration(patrol)).toBe(patrol);
    expect(finishCalibration(pullPlug(playMidpoint(patrol)))).toEqual(pullPlug(playMidpoint(patrol)));
  });

  it('试手校准不算现场：回大厅、重开校准都不用按两次；正式巡检下过钳才算', () => {
    expect(hasLiveNight2(probe(startCalibration(1), 4), 0)).toBe(false);
    expect(hasLiveNight2(createNight2(1), 0)).toBe(false);
    expect(hasLiveNight2(probe(createNight2(1), 512), 0)).toBe(true);
  });

  it('进正式巡检时守则翻到：做完校准 → 第 3 页图解；跳过 → 第 2 页总则', () => {
    expect(patrolFolderPage(true)).toBe('seal');
    expect(patrolFolderPage(false)).toBe('general');
    const ids = NIGHT2_RULEBOOK.map((p) => p.id);
    expect(ids.indexOf('seal') + 1).toBe(3);
    expect(ids.indexOf('general') + 1).toBe(2);
    expect(NIGHT2_TABS.map((t) => t.page)).toEqual(['cover', 'general', 'verify', 'patrol']);
    for (const tab of NIGHT2_TABS) expect(ids).toContain(tab.page);
  });
});

describe('方案 B · 11 钳容错', () => {
  it('上限 11 钳，第 12 钳烧穿；守则第三条写 11 / 12，#BE-07 盖章短句按参数写第 12 钳', () => {
    expect(NIGHT2_PROBE_BUDGET).toBe(11);
    let s = createNight2('wo14-burn');
    for (let i = 0; i < 11; i++) s = cartStep(s);
    expect(s.status).toBe('searching');
    expect(s.probes).toBe(11);
    s = cartStep(s);
    expect(s).toMatchObject({ status: 'fault', fault: 'probeBurnt', probes: 12 });
    const page = renderPage(NIGHT2_RULEBOOK[1]!, { locale: 'zh-CN', skin: 'night-shift' });
    expect(JSON.stringify(page)).toContain('每晚只能下 11 次。第 12 次，探针会烧穿');
    for (const ctx of CONTEXTS) {
      const caption = resolveText('ending.BE-07.caption', ctx, { over: NIGHT2_PROBE_BUDGET + 1 });
      expect(caption, `${ctx.locale}/${ctx.skin}`).toContain('12');
      expect(caption).not.toMatch(/\{\w+\}|十一/);
    }
  });

  it('夹偏 1 次：照样在 11 钳内收完交班，复盘档案「它会躲」写有夹偏', () => {
    for (const seed of ['wo14-one-a', 'wo14-one-b', 9]) {
      let s = step(createNight2(seed), 400); // 第 1 钳夹偏
      expect(offCenterCount(s)).toBe(1);
      expect(offCenterNote(s)).toBe(1);
      expect(isWinnable(s)).toBe(true);
      expect(showShortWarning(s)).toBe(false);
      s = playMidpoint(s);
      expect(offCenterNote(s)).toBeNull(); // 之后夹正中，注记跟着消失
      expect(s.probes).toBe(11);
      const done = pullPlug(s);
      expect(done.status).toBe('cleared');
      expect(dodges(done.sealedLog)).toBe(1);
      const doc = renderDebrief02(done, { locale: 'zh-CN', skin: 'night-shift', deaths: 0, collected: [] });
      const dodge = doc.sections.find((x) => x.id === 'dodge')!;
      expect(dodge.scene).toBe(resolveText('debrief.02.dodge.scene.some', { locale: 'zh-CN', skin: 'night-shift' }, { n: 1 }));
      expect(isPerfectShift(done)).toBe(false);
    }
  });

  it('夹偏注记按现场算：驳回的回声、倒带撤回的钳不算', () => {
    let s = createNight2('wo14-note', { echoAt: [] });
    s = probe(s, 100);
    expect(offCenterNote(s)).toBe(1);
    s = sealNormal(s);
    s = probe(s, s.lo + 10);
    expect(offCenterNote(s)).toBe(2);
    expect(offCenterCount(s)).toBe(2);
    const back = rewindToWinnable(s);
    expect(offCenterCount(back)).toBe(1);
  });
});

describe('isWinnable 当场预警与「回退至夹偏前」', () => {
  it('第二次夹偏的读数一回来就亮预警（按钳位明牌估算，不等封存）；回退落在第二次夹偏之前', () => {
    let s = step(createNight2('wo14-warn', { echoAt: [] }), 1); // 第 1 钳夹偏：剩 1023 台，10 钳正好
    expect(showShortWarning(s)).toBe(false);
    const before = s;
    s = probe(s, s.lo); // 第 2 钳又夹偏，读数还挂着
    expect(isWinnableNow(s)).toBe(false);
    expect(showShortWarning(s)).toBe(true);
    const back = rewindToWinnable(s);
    expect(back).toMatchObject({ status: 'searching', lo: before.lo, hi: before.hi, probes: before.probes, pending: null, wastedProbe: 2 });
    expect(back.sealedLog).toEqual(before.sealedLog);
    expect(back.coolingMs).toBe(s.coolingMs); // 不补冷却
    expect(showShortWarning(back)).toBe(false);
    expect(pullPlug(playMidpoint(back)).status).toBe('cleared');
  });

  it('不强制阻断：预警亮着也能继续夹，照样在第 12 钳烧穿、收进 #BE-07', () => {
    let s = step(step(createNight2('wo14-ignore'), 1), 2);
    expect(showShortWarning(s)).toBe(true);
    s = playMidpoint(s);
    expect(night2Ending(s)).toBe('BE-07');
    expect(s.probes).toBe(12);
  });

  it('钳数还够、出事、交班时「回退」原样返回；夹正中挂着读数时不误报', () => {
    const fresh = createNight2(4);
    expect(rewindToWinnable(fresh)).toBe(fresh);
    const centered = probe(fresh, 512);
    expect(showShortWarning(centered)).toBe(false);
    const bad = pullPlug(fresh);
    expect(rewindToWinnable(bad)).toBe(bad);
    const done = pullPlug(playMidpoint(fresh));
    expect(rewindToWinnable(done)).toBe(done);
    expect(showShortWarning(startCalibration(4))).toBe(false);
  });

  it('回声挂着时预警只看钳位，不泄露是不是回声：300 个种子夹正中，整夜都不亮预警', () => {
    for (let seed = 0; seed < 300; seed++) {
      let s = createNight2(seed);
      while (s.status === 'searching' && litCount(s) > 1) {
        s = probe(s, midpointClamp(s)!);
        expect(showShortWarning(s), `seed=${seed}`).toBe(false);
        if (s.pending && isEcho(s.pending, s.sealedLog)) {
          s = presentSeal(s, echoConflictRows(s.pending, s.sealedLog)[0]!);
          continue;
        }
        s = sealNormal(s);
      }
    }
  });
});

describe('满分印章：10 钳零失误', () => {
  it('一钳不偏 10 钳交班 → 满分；登记表本班一行与复盘档案统计行都盖章（四种语境）', () => {
    const done = pullPlug(playMidpoint(createNight2('wo14-perfect')));
    expect(done.probes).toBe(10);
    expect(isPerfectShift(done)).toBe(true);
    for (const ctx of CONTEXTS) {
      const stamp = resolveText('rb2.patrol.perfect', ctx);
      const patrolPage = NIGHT2_RULEBOOK.find((p) => p.id === 'patrol')!;
      const page = renderPage(patrolPage, { ...ctx, patrol: { probes: 10, seals: 10, cleared: true, perfect: true } });
      expect(JSON.stringify(page), `${ctx.locale}/${ctx.skin}`).toContain(stamp);
      const plain = renderPage(patrolPage, { ...ctx, patrol: { probes: 10, seals: 10, cleared: true } });
      expect(JSON.stringify(plain)).not.toContain(stamp);
      const doc = renderDebrief02(done, { ...ctx, deaths: 0, collected: [] });
      expect(doc.stats).toContain(resolveText('debrief.02.perfect', ctx));
      expect(stamp).toMatch(/10/);
    }
    expect(resolveText('rb2.patrol.perfect', { locale: 'en', skin: 'night-shift' })).toBe('Perfect · 10 Clamps');
  });

  it('夹偏过、倒回过夹偏前、校准通关都不算满分；登记表里 017 / 018 仍是 10 钳标杆', () => {
    const off = pullPlug(playMidpoint(step(createNight2('wo14-np'), 300)));
    expect(isPerfectShift(off)).toBe(false);
    const rescued = pullPlug(playMidpoint(rewindToWinnable(probe(step(createNight2('wo14-np'), 1), 2))));
    expect(rescued.wastedProbe).not.toBeNull();
    expect(isPerfectShift(rescued)).toBe(false);
    expect(isPerfectShift(pullPlug(playMidpoint(startCalibration(1))))).toBe(false);
    const doc = renderDebrief02(off, { locale: 'zh-CN', skin: 'night-shift', deaths: 0, collected: [] });
    expect(doc.stats).not.toContain('满分');
    const rows = JSON.stringify(renderPage(NIGHT2_RULEBOOK.find((p) => p.id === 'patrol')!, { locale: 'zh-CN', skin: 'night-shift' }));
    expect(rows).toContain('"id":"017","probes":"10"');
    expect(rows).toContain('"id":"018","probes":"10"');
  });
});

describe('冷却余量：延迟起表与翻阅守则暂停', () => {
  const base = { booted: true, phase: 'patrol' as const, clockStarted: true, narrow: false, folderOpen: false, bookHold: false };

  it('开机字幕、校准、正式巡检第 1 钳之前都是待机', () => {
    expect(coolingPause({ ...base, booted: false })).toBe('idle');
    expect(coolingPause({ ...base, phase: 'calibration' })).toBe('idle');
    expect(coolingPause({ ...base, clockStarted: false })).toBe('idle');
    expect(coolingPause(base)).toBeNull();
    const fresh = createNight2('wo14-clock');
    expect(tickNight2(fresh, 5000)).toBe(fresh);
    const first = probe(fresh, 512);
    expect(tickNight2(first, 5000).coolingMs).toBe(NIGHT2_COOLING_MS - 5000);
  });

  it('手机：守则抽屉打开时暂停，合上恢复；桌面：点了守则里的东西暂停，点控制台恢复', () => {
    expect(coolingPause({ ...base, narrow: true, folderOpen: true })).toBe('book');
    expect(coolingPause({ ...base, narrow: true, folderOpen: false })).toBeNull();
    expect(coolingPause({ ...base, narrow: true, folderOpen: false, bookHold: true })).toBeNull(); // 手机只看抽屉
    expect(coolingPause({ ...base, narrow: false, bookHold: true })).toBe('book');
    expect(coolingPause({ ...base, narrow: false, bookHold: false, folderOpen: true })).toBeNull(); // 桌面守则常驻，不看「开没开」
    for (const ctx of CONTEXTS) {
      expect(resolveText('n2.cooling.book', ctx)).toMatch(ctx.locale === 'en' ? /paused/ : /计时暂停/);
      expect(resolveText('n2.cooling.idle', ctx).length).toBeGreaterThan(0);
    }
  });
});

describe('真护盖：两步拔电', () => {
  it('合着按一下只掀开；掀开再按才拔；做别的操作自动合上', () => {
    expect(plugCoverStep(false, 'plug')).toEqual({ coverOpen: true, pull: false });
    expect(plugCoverStep(true, 'plug')).toEqual({ coverOpen: false, pull: true });
    expect(plugCoverStep(true, 'other')).toEqual({ coverOpen: false, pull: false });
    expect(plugCoverStep(false, 'other')).toEqual({ coverOpen: false, pull: false });
    // 整套按键：掀开 → 挪钳子（合盖）→ 再按只是重新掀开，没拔
    let cover = false;
    let pulls = 0;
    for (const press of ['plug', 'other', 'plug', 'plug'] as const) {
      const r = plugCoverStep(cover, press);
      cover = r.coverOpen;
      if (r.pull) pulls++;
    }
    expect(pulls).toBe(1);
  });
});

describe('巡检车：中途叫停', () => {
  it('叫停：它这一趟摸过的钳与封存全部撤回，冷却照走，提示一台一台摸得摸到天亮', () => {
    let s = createNight2('wo14-halt');
    for (let i = 0; i < 3; i++) s = step(s, midpointClamp(s)!);
    const start = s;
    let now = start;
    for (let i = 0; i < 4; i++) now = cartStep(now);
    now = { ...now, coolingMs: now.coolingMs - 3000 };
    expect(now.probes).toBe(start.probes + 4);
    const halted = recallCart(start, now);
    expect(halted).toMatchObject({ lo: start.lo, hi: start.hi, probes: start.probes, notice: 'cartHalted', status: 'searching' });
    expect(halted.sealedLog).toEqual(start.sealedLog);
    expect(halted.readings).toEqual(start.readings);
    expect(halted.history).toEqual(start.history);
    expect(halted.coolingMs).toBe(now.coolingMs);
    expect(noticePage('cartHalted')).toBe('cart');
    expect(resolveText('n2.notice.cartHalted', { locale: 'zh-CN', skin: 'night-shift' })).toContain('1024 台得摸到天亮');
    expect(pullPlug(playMidpoint(halted)).status).toBe('cleared');
  });

  it('开局就交车、半路叫停：冷却表已起表，不会停回待机', () => {
    const fresh = createNight2('wo14-halt2');
    const halted = recallCart(fresh, cartStep(cartStep(fresh)));
    expect(halted.probes).toBe(0);
    expect(halted.clockStarted).toBe(true);
  });

  it('放任它跑：第 12 台照常烧穿收进 #BE-07；烧穿之后叫停不改现场', () => {
    const fresh = createNight2('wo14-run');
    const burnt = delegateToCart(fresh);
    expect(night2Ending(burnt)).toBe('BE-07');
    expect(burnt.probes).toBe(12);
    expect(recallCart(fresh, burnt)).toBe(burnt);
    expect(rewindNight2(burnt).status).toBe('searching');
  });
});

describe('串线回声：第 4 钳起', () => {
  it('前 3 钳一定是真读数（含强行把回声排在第 2、3 钳的现场）', () => {
    expect(NIGHT2_ECHO_FROM_PROBE).toBe(4);
    for (let seed = 0; seed < 300; seed++) {
      const forced = seed % 3 === 0 ? { echoAt: [1, 2, 3] } : {};
      let s = createNight2(seed, forced);
      for (let i = 1; i <= 3; i++) {
        s = probe(s, midpointClamp(s)!);
        expect(isEcho(s.pending!, s.sealedLog), `seed=${seed} 第 ${i} 钳`).toBe(false);
        s = sealNormal(s);
      }
    }
  });

  it('排在第 4 钳的回声准时出现', () => {
    let s = createNight2('wo14-echo4', { echoAt: [4] });
    for (let i = 0; i < 3; i++) s = step(s, midpointClamp(s)!);
    s = probe(s, midpointClamp(s)!);
    expect(s.pending!.index).toBe(4);
    expect(isEcho(s.pending!, s.sealedLog)).toBe(true);
  });

  it('回声挂着时再下钳：提示改成中性的「先核对它在不在亮着的那段里」，不再引人去拉闸', () => {
    for (const ctx of CONTEXTS) {
      const text = resolveText('n2.notice.sealFirst', ctx);
      expect(text, `${ctx.locale}/${ctx.skin}`).toMatch(ctx.locale === 'en' ? /still lit/ : /亮着/);
      expect(text).not.toMatch(ctx.locale === 'en' ? /seal the normal|pack the normal/ : /拉闸封存|关灯封箱/);
    }
  });
});

describe('控制台步骤条与灯阵标尺', () => {
  it('步骤条随现场切换：待下钳 1 / 读数挂着 2 / 只剩 1 台 3；四套措辞都写着 1/3、2/3、3/3', () => {
    const s = createNight2('wo14-step');
    expect(night2Step(s)).toBe(1);
    expect(night2Step(probe(s, 512))).toBe(2);
    expect(night2Step(playMidpoint(s))).toBe(3);
    for (const ctx of CONTEXTS) {
      for (const n of [1, 2, 3] as const) {
        expect(resolveText(`n2.step.${n}`, ctx), `${ctx.locale}/${ctx.skin}`).toContain(`${n}/3`);
      }
    }
  });

  it('32 × 32 灯阵左侧标尺是每行第一台：1、33、…、993', () => {
    const labels = rulerLabels(1024, 32);
    expect(labels).toHaveLength(32);
    expect(labels.slice(0, 3)).toEqual([1, 33, 65]);
    expect(labels.at(-1)).toBe(993);
    expect(rulerLabels(8, 4)).toEqual([1, 5]);
  });
});
