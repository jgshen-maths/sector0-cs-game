/**
 * WO-10A · 标准门名、试电练习台、019 胶带草稿（逃生舱口分级提示）。
 */
import { describe, expect, it } from 'vitest';

import {
  BENCH_START,
  GATE_ARITY,
  GATE_LABEL,
  GATE_TYPES,
  LEVEL_ESCAPE_UNIVERSAL,
  cycleBenchGate,
  readBench,
  runSafetyCheck,
  toggleBench,
  type BenchState,
  type GateType,
} from '../src/engine/circuit';
import { CIRCUIT_STAGES } from '../src/engine/shift';
import { TEXT_KEYS, isTextKey, resolveText, type Skin } from '../src/engine/gameState';
import {
  NIGHT1_RULEBOOK,
  SLIPS_START,
  SLIP_KEYS,
  pageText,
  peelSlip,
  renderPage,
  rulebookKeys,
  unlockSlips,
  type RenderedBench,
  type RenderedBlock,
} from '../src/engine/rulebook';

const BANNED = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
const RENAMED = /万能件|反相件|串联件|并联件|\bXOR\b/;
const SKINS: Skin[] = ['night-shift', 'museum'];
const TF = [false, true];

/** 与引擎实现无关的手写规则表。 */
const TRUTH: Record<GateType, (a: boolean, b: boolean) => boolean> = {
  AND: (a, b) => a && b,
  OR: (a, b) => a || b,
  NOT: (a) => !a,
  NAND: (a, b) => !(a && b),
};

function allBenchStates(): BenchState[] {
  const out: BenchState[] = [];
  for (const gate of GATE_TYPES)
    for (const left of TF) for (const right of TF) for (const tied of TF) for (const chained of TF)
      out.push({ gate, left, right, tied, chained });
  return out;
}

describe('标准门名（固定、不随题改名）', () => {
  it('四种门的铭牌就是标准名称，且覆盖全部门型', () => {
    expect(GATE_TYPES).toEqual(['AND', 'OR', 'NOT', 'NAND']);
    expect(Object.keys(GATE_ARITY).sort()).toEqual([...GATE_TYPES].sort());
    for (const t of GATE_TYPES) expect(GATE_LABEL[t]).toBe(t);
  });

  it('字典里不再有可随题改名的元件名键，铭牌小字按门型取键', () => {
    for (const old of ['circuit.part.series', 'circuit.part.parallel', 'circuit.part.invert', 'circuit.part.universal'])
      expect(isTextKey(old)).toBe(false);
    for (const t of GATE_TYPES) expect(isTextKey(`circuit.plate.${t}`)).toBe(true);
  });

  it('两种皮肤的全部游玩正文都不再出现旧称', () => {
    for (const skin of SKINS)
      for (const key of TEXT_KEYS) {
        const text = resolveText(key, { locale: 'zh-CN', skin });
        expect(RENAMED.test(text), `${skin}/${key}: ${text}`).toBe(false);
      }
  });

  it('两段配电板上插的件都是标准门型', () => {
    for (const stage of Object.values(CIRCUIT_STAGES))
      for (const g of stage.gates) expect(GATE_TYPES).toContain(g.type);
    expect(CIRCUIT_STAGES.escape.gates.every((g) => g.type === 'NAND')).toBe(true);
  });
});

describe('试电练习台（守则沙盒）', () => {
  it('全部 64 种拨法与手写规则表一致', () => {
    const states = allBenchStates();
    expect(states).toHaveLength(64);
    for (const s of states) {
      const r = readBench(s);
      const oneLeg = GATE_ARITY[s.gate] === 1;
      const a = s.left;
      const b = oneLeg ? false : s.tied ? s.left : s.right;
      const first = TRUTH[s.gate](a, b);
      expect(r.legs, JSON.stringify(s)).toEqual(oneLeg ? [a] : [a, b]);
      expect(r.first, JSON.stringify(s)).toBe(first);
      expect(r.out, JSON.stringify(s)).toBe(s.chained ? !first : first);
      expect(r.rightLive).toBe(!oneLeg && !s.tied);
    }
  });

  it('并脚的 NAND 把一路反过来；NAND 后再接并脚 NAND 就是 AND', () => {
    for (const left of TF) {
      expect(readBench({ ...BENCH_START, gate: 'NAND', tied: true, left }).out).toBe(!left);
      for (const right of TF)
        expect(readBench({ ...BENCH_START, gate: 'NAND', chained: true, left, right }).out).toBe(left && right);
    }
  });

  it('练习台只演示零件，不会直接拼出逃生舱口那张表（活体在 且 警报没响）', () => {
    for (const gate of GATE_TYPES)
      for (const tied of TF)
        for (const chained of TF) {
          const same = TF.every((l) => TF.every((r) => readBench({ gate, left: l, right: r, tied, chained }).out === (l && !r)));
          expect(same, `${gate} tied=${tied} chained=${chained}`).toBe(false);
        }
  });

  it('换件按 AND → OR → NOT → NAND 循环，拨钮位置保留', () => {
    let s: BenchState = { ...BENCH_START, left: true, right: true };
    const seen: GateType[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(s.gate);
      s = cycleBenchGate(s);
    }
    expect(seen).toEqual(['AND', 'OR', 'NOT', 'NAND']);
    expect(s).toEqual({ ...BENCH_START, left: true, right: true });
  });

  it('NOT 只有一只脚：右拨钮与并脚拨不动；并脚时右拨钮也拨不动', () => {
    const not: BenchState = { ...BENCH_START, gate: 'NOT' };
    expect(toggleBench(not, 'right')).toBe(not);
    expect(toggleBench(not, 'tied')).toBe(not);
    expect(toggleBench(not, 'left').left).toBe(true);
    expect(toggleBench(not, 'chained').chained).toBe(true);
    const tied = toggleBench(BENCH_START, 'tied');
    expect(tied.tied).toBe(true);
    expect(toggleBench(tied, 'right')).toBe(tied);
  });

  it('两种皮肤下练习台完整渲染：插座印标准名、读数齐全、0 术语', () => {
    const page = NIGHT1_RULEBOOK.find((p) => p.id === 'bench')!;
    for (const skin of SKINS)
      for (const s of allBenchStates()) {
        const rendered = renderPage(page, { locale: 'zh-CN', skin, bench: s });
        const bench = rendered.blocks.find((b): b is RenderedBench => b.kind === 'bench')!;
        expect(bench.socket).toContain(GATE_LABEL[s.gate]);
        expect(bench.lampLit).toBe(readBench(s).out);
        expect(bench.reading).toContain(GATE_LABEL[s.gate]);
        expect(bench.switches.map((w) => w.key)).toEqual(['left', 'right', 'tied', 'chained']);
        expect(bench.hint !== null).toBe(s.gate === 'NOT');
        for (const text of pageText(rendered)) {
          expect(text).not.toMatch(/\{|\}/);
          expect(BANNED.test(text) || RENAMED.test(text), `${skin}: ${text}`).toBe(false);
        }
      }
  });
});

describe('019 的胶带草稿（逃生舱口分级提示）', () => {
  const page = NIGHT1_RULEBOOK.find((p) => p.id === 'slips')!;
  const slipsOf = (skin: Skin, slips = SLIPS_START) =>
    renderPage(page, { locale: 'zh-CN', skin, slips }).blocks.find(
      (b): b is Extract<RenderedBlock, { kind: 'slips' }> => b.kind === 'slips',
    )!;

  it('主门件烧毁前撕不开；解封后按顺序一张张撕，最多三张，不会再贴回去', () => {
    expect(peelSlip(SLIPS_START)).toBe(SLIPS_START);
    let s = unlockSlips(SLIPS_START, false);
    expect(s).toBe(SLIPS_START);
    s = unlockSlips(s, true);
    expect(s).toEqual({ unlocked: true, opened: 0 });
    for (let i = 1; i <= 3; i++) {
      s = peelSlip(s);
      expect(s.opened).toBe(i);
    }
    expect(peelSlip(s)).toBe(s);
    expect(unlockSlips(s, false)).toBe(s);
  });

  it('渲染：未解封时只见封条；解封后只有下一张可撕，后面的写着「还贴着」', () => {
    for (const skin of SKINS) {
      const locked = slipsOf(skin);
      expect(locked.locked).not.toBeNull();
      expect(locked.slips.every((sl) => sl.text === null && sl.action === null)).toBe(true);
      let state = unlockSlips(SLIPS_START, true);
      for (let opened = 0; opened <= 3; opened++) {
        const r = slipsOf(skin, state);
        expect(r.locked).toBeNull();
        r.slips.forEach((sl, i) => {
          expect(sl.text !== null).toBe(i < opened);
          expect(sl.action !== null).toBe(i === opened);
          expect(sl.waiting !== null).toBe(i > opened);
        });
        state = peelSlip(state);
      }
    }
  });

  it('提示由浅到深：第一张不点名 NAND 的接法，第二、三张才给出并脚与收尾', () => {
    for (const skin of SKINS) {
      const [s1, s2, s3] = SLIP_KEYS.map((k) => resolveText(k, { locale: 'zh-CN', skin }));
      expect(s1).not.toContain('NAND');
      expect(s2).toContain('NAND');
      expect(s2).toMatch(/并在一起/);
      expect(s3).toContain('NAND');
      expect(s3!.length).toBeGreaterThan(s2!.length);
      for (const t of [s1, s2, s3]) expect(BANNED.test(t!) || RENAMED.test(t!)).toBe(false);
    }
  });

  it('照第三张草稿接出来的逃生舱口能通过全工况自检（提示可兑现）', () => {
    const board = {
      inputs: [...LEVEL_ESCAPE_UNIVERSAL.inputs],
      outputs: [LEVEL_ESCAPE_UNIVERSAL.output],
      gates: CIRCUIT_STAGES.escape.gates,
      wires: [
        // 第二张：一只 NAND 并脚接警报
        { a: 'in:ALARM', b: 'u1.in0' },
        { a: 'in:ALARM', b: 'u1.in1' },
        // 第三张：再一只 NAND 接活体和反过来的警报，后面接一只并脚 NAND 翻回来
        { a: 'in:LIFE', b: 'u2.in0' },
        { a: 'u1.out', b: 'u2.in1' },
        { a: 'u2.out', b: 'u3.in0' },
        { a: 'u2.out', b: 'u3.in1' },
        { a: 'u3.out', b: 'out:HATCH' },
      ],
    };
    expect(runSafetyCheck(board, LEVEL_ESCAPE_UNIVERSAL).status).toBe('pass');
  });

  it('守则 8 页：防爆门页之后依次是练习台、草稿、签到表；新键全在页面键清单里', () => {
    expect(NIGHT1_RULEBOOK.map((p) => p.id)).toEqual([
      'cover',
      'general',
      'door',
      'valve',
      'blast',
      'bench',
      'slips',
      'signin',
    ]);
    const keys = rulebookKeys();
    for (const k of [...SLIP_KEYS, 'rulebook.slips.peel', 'rulebook.bench.read', 'rulebook.note.bench'] as const)
      expect(keys).toContain(k);
    for (const skin of SKINS)
      expect(resolveText('rulebook.note.universal', { locale: 'zh-CN', skin })).toMatch(/NAND.*草稿/);
  });
});
