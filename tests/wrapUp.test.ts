import { describe, expect, it } from 'vitest';
import {
  ALL_HANDLES,
  ANCHOR_LINE,
  CLASH_LINES,
  CORE_LINES,
  DOOR_LINES,
  FINALES,
  HANDLES,
  HANDLES_START,
  RULE_LINES,
  STRIKE_LIMIT,
  WRAPUP_ENDING_IDS,
  WRAPUP_FAULT_ENDING,
  WRAPUP_LAYOUTS,
  classifyHandles,
  consistentStrikes,
  createWrapUp,
  executeWrapUp,
  forgedLines,
  models,
  rewindWrapUp,
  ruleLine,
  sameHandles,
  satisfies,
  setHandle,
  strikeLine,
  toggleHandle,
  trueLines,
  wrapUpEnding,
  wrapUpFinale,
  wrapUpLayout,
  type Handles,
  type WrapUpState,
} from '../src/engine/wrapUp';

const SEEDS = Array.from({ length: 500 }, (_, i) => i);
const ASCII = /^[\x20-\x7e]+$/;

/**
 * 每一句的意思，照规格 §1.8 的中文原文另写一遍（不调用引擎的 holds），用来核对引擎没写错。
 * 记法：s 封线闸拉上、b 隔音门开、t 应急梯门开、r 对讲机电源开。
 */
const MEANING: Record<string, (s: boolean, b: boolean, t: boolean, r: boolean) => boolean> = {
  boothOpen: (_s, b) => b, // 隔音门要打开。
  notBothSealStairs: (s, _b, t) => !(s && t), // 封线闸和应急梯门，不能都拉开。
  eitherSealStairs: (s, _b, t) => s || t, // 封线闸和应急梯门，至少拉开一个。
  sealRadioOff: (s, _b, _t, r) => (s ? !r : true), // 封线闸拉上时，对讲机电源要关掉。
  noSealRadioOn: (s, _b, _t, r) => (s ? true : r), // 封线闸不拉时，对讲机电源要开着。
  stairsRadioOn: (_s, _b, t, r) => (t ? r : true), // 走应急梯时，对讲机电源要开着。
  radioStairsOpen: (_s, _b, t, r) => (r ? t : true), // 对讲机电源开着时，应急梯门要打开。
  boothShut: (_s, b) => !b, // 隔音门不许打开。
  boothLocked: (_s, b) => !b, // 隔音门要一直锁着。
  bothSealStairs: (s, _b, t) => s && t, // 封线闸和应急梯门，都要拉开。
  neitherSealStairs: (s, _b, t) => !s && !t, // 封线闸和应急梯门，都不许动。
  sealWithRadio: (s, _b, _t, r) => s && r, // 封线闸拉上，对讲机电源也要开着。
  stairsNoRadio: (_s, _b, t, r) => t && !r, // 走应急梯，对讲机电源要关掉。
  noSealNoRadio: (s, _b, _t, r) => !s && !r, // 封线闸不拉，对讲机电源也要关掉。
  radioNoStairs: (_s, _b, t, r) => !t && r, // 应急梯门关着，对讲机电源要开着。
};

/** 独立的暴力求值：红笔（隔音门开着）+ 这些行全部成立的拉法。 */
function bruteModels(ids: readonly string[]): Handles[] {
  return ALL_HANDLES.filter((h) => h.booth && ids.every((id) => MEANING[id]!(h.seal, h.booth, h.stairs, h.radio)));
}

function key(h: Handles): string {
  return HANDLES.map((k) => (h[k] ? '1' : '0')).join('');
}

const FINALE_KEYS = [key(FINALES.seal), key(FINALES.stairs)].sort();

/** 每种排版 × 两种「门」的写法，印出来的八行（顺序不影响推演）。 */
function printedSets(): { layout: number; door: string; lines: string[] }[] {
  const out: { layout: number; door: string; lines: string[] }[] = [];
  WRAPUP_LAYOUTS.forEach((l, layout) => {
    for (const d of DOOR_LINES) out.push({ layout, door: d.id, lines: [...l.truth, d.id, l.clash] });
  });
  return out;
}

/** 玩家视角：只看印出来的八行，暴力试 28 种划两行，留下能成立的那一组。 */
function deduceForged(lines: readonly string[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (bruteModels(lines.filter((_, k) => k !== i && k !== j)).length > 0) out.push([i, j]);
    }
  }
  return out;
}

function atHandles(s: WrapUpState, h: Handles): WrapUpState {
  let next = s;
  for (const k of HANDLES) next = setHandle(next, k, h[k]);
  return next;
}

describe('WO-22 · 条款表', () => {
  it('15 句：甲 1 句、核心 6 句、门 2 种写法、打架 6 句，id 唯一且是 ASCII', () => {
    expect(RULE_LINES).toHaveLength(15);
    expect(ANCHOR_LINE.kind).toBe('anchor');
    expect(CORE_LINES.map((l) => l.kind)).toEqual(Array(6).fill('core'));
    expect(DOOR_LINES.map((l) => l.kind)).toEqual(['door', 'door']);
    expect(CLASH_LINES.map((l) => l.kind)).toEqual(Array(6).fill('clash'));
    const ids = RULE_LINES.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(ASCII);
    expect(Object.keys(MEANING).sort()).toEqual([...ids].sort());
  });

  it('每一句在 16 种拉法下都和规格原文的意思一致', () => {
    for (const l of RULE_LINES) {
      for (const h of ALL_HANDLES) expect(l.holds(h), `${l.id} @ ${key(h)}`).toBe(MEANING[l.id]!(h.seal, h.booth, h.stairs, h.radio));
    }
  });

  it('甲与核心六句在两种拉法下都成立；被改的八句在两种拉法下都不成立', () => {
    for (const f of [FINALES.seal, FINALES.stairs]) {
      for (const l of [ANCHOR_LINE, ...CORE_LINES]) expect(l.holds(f), l.id).toBe(true);
      for (const l of [...DOOR_LINES, ...CLASH_LINES]) expect(l.holds(f), l.id).toBe(false);
    }
  });

  it('两种拉法正是终章写的：封线（封线闸拉上、隔音门开、应急梯门关、对讲机关）与上楼（反过来、对讲机开）', () => {
    expect(FINALES.seal).toEqual({ seal: true, booth: true, stairs: false, radio: false });
    expect(FINALES.stairs).toEqual({ seal: false, booth: true, stairs: true, radio: true });
  });

  it('开场把手：对讲机开着，其余三只没动；照开场位置执行就是隔音门没开', () => {
    expect(HANDLES_START).toEqual({ seal: false, booth: false, stairs: false, radio: true });
    expect(classifyHandles(HANDLES_START)).toEqual({ ok: false, fault: 'boothShut', detail: 'boothShut' });
  });

  it('规格底稿里的「对讲机开着时隔音门要关着」确实不合格：划掉它的搭档和任意一行真的，「封线」仍能成立', () => {
    const draftTruth = ['boothOpen', 'notBothSealStairs', 'eitherSealStairs', 'sealRadioOff', 'stairsRadioOn'];
    const radioThenShut = (h: Handles) => (h.radio ? !h.booth : true);
    const survivors = ALL_HANDLES.filter((h) => h.booth && radioThenShut(h) && draftTruth.every((id) => ruleLine(id).holds(h)));
    expect(survivors.map(key)).toEqual([key(FINALES.seal)]);
  });
});

describe('WO-22 · 排版穷举（四条唯一性）', () => {
  it('合格排版恰好 18 种：6 种缺法 × 每种 3 句打架；6 句打架每句出现 3 次', () => {
    expect(WRAPUP_LAYOUTS).toHaveLength(18);
    for (const c of CORE_LINES) expect(WRAPUP_LAYOUTS.filter((l) => l.dropped === c.id)).toHaveLength(3);
    for (const c of CLASH_LINES) expect(WRAPUP_LAYOUTS.filter((l) => l.clash === c.id)).toHaveLength(3);
    for (const l of WRAPUP_LAYOUTS) {
      expect(l.truth).toHaveLength(6);
      expect(l.truth[0]).toBe('boothOpen');
      expect(l.truth).not.toContain(l.dropped);
      expect(new Set([...l.truth, l.clash]).size).toBe(7);
    }
  });

  it('真的六行（加红笔）恰好两种拉法：封线与上楼', () => {
    for (const l of WRAPUP_LAYOUTS) {
      expect(bruteModels(l.truth).map(key).sort()).toEqual(FINALE_KEYS);
      expect(models(l.truth).map(key).sort()).toEqual(FINALE_KEYS);
    }
  });

  it('① 全八行加红笔无解', () => {
    for (const p of printedSets()) expect(bruteModels(p.lines), `${p.layout}/${p.door}`).toEqual([]);
  });

  it('② 只划掉任意一行仍无解', () => {
    for (const p of printedSets()) {
      for (let i = 0; i < p.lines.length; i++) {
        expect(bruteModels(p.lines.filter((_, k) => k !== i)), `${p.layout}/${p.door} 划 ${p.lines[i]}`).toEqual([]);
      }
    }
  });

  it('③ 28 种「划两行」里只有被改的那一组有解；④ 那一组恰好两种拉法', () => {
    for (const p of printedSets()) {
      const ok = deduceForged(p.lines);
      expect(ok, `${p.layout}/${p.door}`).toEqual([[6, 7]]);
      expect(bruteModels(p.lines.slice(0, 6)).map(key).sort()).toEqual(FINALE_KEYS);
      expect(consistentStrikes(p.lines)).toEqual(ok);
    }
  });

  it('没进池子的组合确实不合格：每种缺法下其余三句打架，都能被「划掉它的搭档 + 一行真的」救活', () => {
    for (const c of CORE_LINES) {
      const truth = WRAPUP_LAYOUTS.find((l) => l.dropped === c.id)!.truth;
      const used = new Set(WRAPUP_LAYOUTS.filter((l) => l.dropped === c.id).map((l) => l.clash));
      for (const clash of CLASH_LINES.filter((x) => !used.has(x.id))) {
        const lines = [...truth, 'boothShut', clash.id];
        expect(deduceForged(lines).length, `${c.id} + ${clash.id}`).toBeGreaterThan(1);
      }
    }
  });
});

describe('WO-22 · 开局', () => {
  it('500 个种子：八行 = 甲 + 核心五句 + 门一句 + 打架一句，被改的两行可以由玩家唯一推出', () => {
    for (const seed of SEEDS) {
      const s = createWrapUp(seed);
      expect(s.lines).toHaveLength(8);
      expect(new Set(s.lines).size).toBe(8);
      const kinds = s.lines.map((id) => ruleLine(id).kind).sort();
      expect(kinds).toEqual(['anchor', 'clash', 'core', 'core', 'core', 'core', 'core', 'door']);
      expect(deduceForged(s.lines)).toEqual([forgedLines(s)]);
      expect(trueLines(s)).toHaveLength(6);
      expect(models(trueLines(s)).map(key).sort()).toEqual(FINALE_KEYS);
      expect(s.handles).toEqual(HANDLES_START);
      expect(s.struck).toEqual([]);
      expect(s.status).toBe('open');
    }
  });

  it('同一种子可复现；排版、门的写法、被改两行的位置都随种子变化', () => {
    expect(createWrapUp('abc')).toEqual(createWrapUp('abc'));
    const layouts = new Set(SEEDS.map((seed) => createWrapUp(seed).layout));
    expect(layouts.size).toBe(WRAPUP_LAYOUTS.length);
    const doors = new Set(SEEDS.map((seed) => createWrapUp(seed).door));
    expect(doors.size).toBe(2);
    const spots = new Set(SEEDS.map((seed) => forgedLines(createWrapUp(seed)).join(',')));
    expect(spots.size).toBeGreaterThan(20);
    const firstLine = new Set(SEEDS.map((seed) => createWrapUp(seed).lines[0]));
    expect(firstLine.size).toBeGreaterThan(8);
  });
});

describe('WO-22 · 执行与盖章', () => {
  it('16 种拉法 × 18 种排版：交班 ⇔ 真的六行加红笔全部成立；归类只看把手', () => {
    for (const l of WRAPUP_LAYOUTS) {
      for (const h of ALL_HANDLES) {
        const v = classifyHandles(h);
        expect(v.ok, `${l.dropped}/${l.clash} @ ${key(h)}`).toBe(satisfies(l.truth, h));
      }
    }
  });

  it('归类：隔音门没开 → #BE-23；封线闸与应急梯门同进同退 → #BE-22；对讲机电源对不上 → #BE-24', () => {
    const counts: Record<string, number> = {};
    for (const h of ALL_HANDLES) {
      const v = classifyHandles(h);
      if (v.ok) continue;
      counts[v.detail] = (counts[v.detail] ?? 0) + 1;
      if (!h.booth) expect(v.fault).toBe('boothShut');
      else if (h.seal === h.stairs) expect(v.fault).toBe('rulesFight');
      else expect(v.fault).toBe('ruleMissed');
    }
    // 14 种错拉法：门没开 8、都拉 2、都不拉 2、封线却开着对讲机 1、上楼却关了对讲机 1
    expect(counts).toEqual({ boothShut: 8, both: 2, neither: 2, sealRadioOn: 1, stairsRadioOff: 1 });
    expect(WRAPUP_FAULT_ENDING).toEqual({ boothShut: 'BE-23', rulesFight: 'BE-22', ruleMissed: 'BE-24' });
    expect(WRAPUP_ENDING_IDS).toEqual(['BE-22', 'BE-23', 'BE-24']);
  });

  it('三个结局与两种交班都可达（照被改的两行拉就出事）', () => {
    const s = createWrapUp(7);
    const hit = (h: Handles) => executeWrapUp(atHandles(s, h));
    // 照「门」那句：隔音门不开
    expect(wrapUpEnding(hit({ seal: true, booth: false, stairs: false, radio: false }))).toBe('BE-23');
    // 照「都要拉开」：封线闸与应急梯门都拉
    const both = hit({ seal: true, booth: true, stairs: true, radio: true });
    expect(wrapUpEnding(both)).toBe('BE-22');
    expect(both.detail).toBe('both');
    expect(hit({ seal: false, booth: true, stairs: false, radio: true }).detail).toBe('neither');
    // 照「封线闸拉上，对讲机电源也要开着」
    const sealOn = hit({ seal: true, booth: true, stairs: false, radio: true });
    expect(wrapUpEnding(sealOn)).toBe('BE-24');
    expect(sealOn.detail).toBe('sealRadioOn');
    expect(hit({ seal: false, booth: true, stairs: true, radio: false }).detail).toBe('stairsRadioOff');
    const sealDone = hit(FINALES.seal);
    expect(sealDone.status).toBe('done');
    expect(wrapUpFinale(sealDone)).toBe('seal');
    expect(wrapUpEnding(sealDone)).toBeNull();
    expect(wrapUpFinale(hit(FINALES.stairs))).toBe('stairs');
  });

  it('每种排版里，照着被改的那句「打架」的拉（其余把手凑成真的几行）一定出事', () => {
    for (const p of printedSets()) {
      const clash = ruleLine(p.lines[7]!);
      for (const h of ALL_HANDLES.filter((x) => x.booth && clash.holds(x))) {
        expect(classifyHandles(h).ok, `${p.lines[7]} @ ${key(h)}`).toBe(false);
      }
    }
  });

  it('红笔划线不影响执行结果', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const s = createWrapUp(seed);
      const [a, b] = forgedLines(s);
      const truthIdx = s.lines.map((_, i) => i).filter((i) => i !== a && i !== b);
      for (const h of ALL_HANDLES) {
        const plain = executeWrapUp(atHandles(s, h));
        const right = executeWrapUp(atHandles(strikeLine(strikeLine(s, a), b), h));
        const wrong = executeWrapUp(atHandles(strikeLine(strikeLine(s, truthIdx[0]!), truthIdx[1]!), h));
        expect(right.status).toBe(plain.status);
        expect(wrong.status).toBe(plain.status);
        expect(right.fault).toBe(plain.fault);
        expect(wrong.finale).toBe(plain.finale);
      }
    }
  });

  it('执行计数、故障记录；交班或出事后再动手只给 notWorking', () => {
    const s = createWrapUp(3);
    const bad = executeWrapUp(s);
    expect(bad.stats.executions).toBe(1);
    expect(bad.stats.faults).toEqual(['boothShut']);
    expect(toggleHandle(bad, 'booth').notice).toBe('notWorking');
    expect(strikeLine(bad, 0).notice).toBe('notWorking');
    expect(executeWrapUp(bad).notice).toBe('notWorking');
    const done = executeWrapUp(atHandles(s, FINALES.stairs));
    expect(toggleHandle(done, 'seal').notice).toBe('notWorking');
    expect(rewindWrapUp(done)).toBe(done);
  });
});

describe('WO-22 · 红笔与倒带', () => {
  it('红笔最多划两行，第三笔只给提示；擦掉再划可以', () => {
    let s = createWrapUp(11);
    s = strikeLine(s, 5);
    s = strikeLine(s, 2);
    expect(s.struck).toEqual([2, 5]);
    expect(STRIKE_LIMIT).toBe(2);
    const third = strikeLine(s, 0);
    expect(third.struck).toEqual([2, 5]);
    expect(third.notice).toBe('strikeLimit');
    s = strikeLine(third, 5);
    expect(s.struck).toEqual([2]);
    expect(s.notice).toBeNull();
    s = strikeLine(s, 0);
    expect(s.struck).toEqual([0, 2]);
    expect(s.stats.strokes).toBe(4);
    expect(strikeLine(s, 8).notice).toBe('outOfRange');
    expect(strikeLine(s, -1).notice).toBe('outOfRange');
    expect(strikeLine(s, 1.5).notice).toBe('outOfRange');
  });

  it('把手：扳一下换一头，扳到原位置不算改动；陌生把手只给提示', () => {
    const s = createWrapUp(2);
    const t = toggleHandle(s, 'seal');
    expect(t.handles.seal).toBe(true);
    expect(toggleHandle(t, 'seal').handles).toEqual(HANDLES_START);
    expect(setHandle(s, 'radio', true)).toBe(s);
    expect(toggleHandle(s, 'lift' as never).notice).toBe('outOfRange');
  });

  it('倒带只清故障：把手与红笔原样保留，排版不变', () => {
    let s = createWrapUp(42);
    s = strikeLine(strikeLine(s, 1), 4);
    s = atHandles(s, { seal: true, booth: true, stairs: true, radio: false });
    const bad = executeWrapUp(s);
    expect(bad.status).toBe('fault');
    const back = rewindWrapUp(bad);
    expect(back.status).toBe('open');
    expect(back.fault).toBeNull();
    expect(back.detail).toBeNull();
    expect(back.handles).toEqual(s.handles);
    expect(back.struck).toEqual([1, 4]);
    expect(back.lines).toEqual(s.lines);
    expect(wrapUpLayout(back)).toBe(wrapUpLayout(s));
    expect(back.stats.executions).toBe(1);
    expect(rewindWrapUp(s)).toBe(s);
  });

  it('引擎只给 ASCII 标识（不含玩家文本）', () => {
    const s = createWrapUp(9);
    for (const id of s.lines) expect(id).toMatch(ASCII);
    expect(sameHandles(FINALES.seal, { ...FINALES.seal })).toBe(true);
  });
});
