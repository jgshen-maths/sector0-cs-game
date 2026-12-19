/**
 * 谜题三 · 重接防爆门与逃生电路（纯逻辑）。
 *
 * 通用有向无环电路求值器：任意数量的 AND / OR / NOT / NAND 元件，
 * 导线以「端口 A ↔ 端口 B」无方向记录（与 UI 的点击连线一致），
 * 引擎把导线相连的接头归为同一张网（脚接脚的「并脚」也算），
 * 自行判定方向、短路、环路与断路，再对全部工况逐行验收。
 *
 * 判定只看电路的行为（逐工况输出），从不比对连线编号，
 * 因此任何等价的接法都能通关。
 *
 * 端口写法：
 *   in:<输入名>     传感器输出端（信号源）
 *   out:<输出名>    执行端（如防爆门），需要一路驱动
 *   <元件id>.out    元件输出端（信号源）
 *   <元件id>.in0 / <元件id>.in1   元件输入端（NOT 只有 in0）
 */
import type { EndingId } from './gameState';

export type GateType = 'AND' | 'OR' | 'NOT' | 'NAND';

export const GATE_ARITY: Readonly<Record<GateType, number>> = { AND: 2, OR: 2, NOT: 1, NAND: 2 };

/** 全部门型，按试电练习台切换的顺序排列。 */
export const GATE_TYPES: readonly GateType[] = ['AND', 'OR', 'NOT', 'NAND'];

/**
 * 门的固定标准名称（WO-10A 标准门名豁免）。
 * 铭牌一律印这个名字，不进文案字典、不随皮肤或题目改名。
 */
export const GATE_LABEL: Readonly<Record<GateType, string>> = {
  AND: 'AND',
  OR: 'OR',
  NOT: 'NOT',
  NAND: 'NAND',
};

export function applyGate(type: GateType, inputs: readonly boolean[]): boolean {
  const [a = false, b = false] = inputs;
  switch (type) {
    case 'AND':
      return a && b;
    case 'OR':
      return a || b;
    case 'NOT':
      return !a;
    case 'NAND':
      return !(a && b);
  }
}

export type PortId = string;

export interface GateInstance {
  readonly id: string;
  readonly type: GateType;
}

export interface Wire {
  readonly a: PortId;
  readonly b: PortId;
}

export interface CircuitBoard {
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly gates: readonly GateInstance[];
  readonly wires: readonly Wire[];
}

// ─────────────── 端口解析 ───────────────

type Port =
  | { readonly role: 'source'; readonly kind: 'input'; readonly name: string }
  | { readonly role: 'source'; readonly kind: 'gate'; readonly gate: string }
  | { readonly role: 'sink'; readonly kind: 'output'; readonly name: string }
  | { readonly role: 'sink'; readonly kind: 'pin'; readonly gate: string; readonly pin: number };

const GATE_ID = /^[A-Za-z0-9_-]+$/;

function parsePort(board: CircuitBoard, gateTypes: ReadonlyMap<string, GateType>, id: PortId): Port | null {
  if (id.startsWith('in:')) {
    const name = id.slice(3);
    return board.inputs.includes(name) ? { role: 'source', kind: 'input', name } : null;
  }
  if (id.startsWith('out:')) {
    const name = id.slice(4);
    return board.outputs.includes(name) ? { role: 'sink', kind: 'output', name } : null;
  }
  const m = /^([A-Za-z0-9_-]+)\.(out|in(\d))$/.exec(id);
  if (!m) return null;
  const gate = m[1]!;
  const type = gateTypes.get(gate);
  if (!type) return null;
  if (m[2] === 'out') return { role: 'source', kind: 'gate', gate };
  const pin = Number(m[3]);
  return pin < GATE_ARITY[type] ? { role: 'sink', kind: 'pin', gate, pin } : null;
}

const sourceKey = (p: Extract<Port, { role: 'source' }>) => (p.kind === 'input' ? `in:${p.name}` : `${p.gate}.out`);
const sinkKey = (p: Extract<Port, { role: 'sink' }>) => (p.kind === 'output' ? `out:${p.name}` : `${p.gate}.in${p.pin}`);

// ─────────────── 结构分析 ───────────────

export type CircuitIssue =
  | { readonly kind: 'bad-gate'; readonly gate: string; readonly reason: 'invalid-id' | 'duplicate-id' | 'unknown-type' }
  | { readonly kind: 'unknown-port'; readonly port: PortId }
  /** 同一张网里有两个及以上信号源（两个信号源直连，或一只脚 / 一组并在一起的脚吃到两路电）。 */
  | { readonly kind: 'short'; readonly ports: readonly PortId[] }
  /** 元件经由导线首尾相接成环。 */
  | { readonly kind: 'cycle'; readonly gates: readonly string[] }
  /** 一组互接的输入端（脚接脚）没有任何信号源。 */
  | { readonly kind: 'floating-wire'; readonly ports: readonly PortId[] }
  /** 通往执行端的路径上有输入端悬空。 */
  | { readonly kind: 'open'; readonly port: PortId }
  /** 使用了本段不允许的元件，或元件数量超限。 */
  | { readonly kind: 'forbidden-part'; readonly gate?: string; readonly reason: 'not-allowed' | 'too-many' };
// 注：issue 只带原因代码，不带可读文本；玩家可见的提示一律走 gameState 字典，避免元件真名漏进游玩正文。

/** 导线连在一起的一张网：网内接头电位相同。 */
export interface CircuitNet {
  /** 网内全部接头（规范键），信号源在前。 */
  readonly ports: readonly string[];
  readonly sources: readonly string[];
  readonly sinks: readonly string[];
}

export interface CircuitAnalysis {
  readonly issues: readonly CircuitIssue[];
  /** sinkKey → sourceKey：输入端所在网络的信号源，仅在无短路时可信。 */
  readonly drivers: ReadonlyMap<string, string>;
  readonly gateTypes: ReadonlyMap<string, GateType>;
  readonly nets: readonly CircuitNet[];
}

export function analyzeCircuit(board: CircuitBoard): CircuitAnalysis {
  const issues: CircuitIssue[] = [];
  const gateTypes = new Map<string, GateType>();
  for (const g of board.gates) {
    if (!GATE_ID.test(g.id)) issues.push({ kind: 'bad-gate', gate: g.id, reason: 'invalid-id' });
    else if (gateTypes.has(g.id)) issues.push({ kind: 'bad-gate', gate: g.id, reason: 'duplicate-id' });
    else if (!(g.type in GATE_ARITY)) issues.push({ kind: 'bad-gate', gate: g.id, reason: 'unknown-type' });
    else gateTypes.set(g.id, g.type);
  }

  // 网络：导线把接头连成一张张网（并查集）。一张网里的接头电位相同：
  // 恰好一个信号源 → 网内所有输入端都由它供电（脚接脚的「并脚」也算）；
  // 没有信号源 → 网内输入端悬空；两个及以上信号源 → 短接。
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let root = k;
    while (parent.get(root) !== root) root = parent.get(root)!;
    for (let cur = k; parent.get(cur) !== root; ) {
      const up = parent.get(cur)!;
      parent.set(cur, root);
      cur = up;
    }
    return root;
  };
  const join = (a: string, b: string) => {
    for (const k of [a, b]) if (!parent.has(k)) parent.set(k, k);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  const portRole = new Map<string, 'source' | 'sink'>();
  for (const w of board.wires) {
    const pa = parsePort(board, gateTypes, w.a);
    const pb = parsePort(board, gateTypes, w.b);
    if (!pa) issues.push({ kind: 'unknown-port', port: w.a });
    if (!pb) issues.push({ kind: 'unknown-port', port: w.b });
    if (!pa || !pb) continue;
    const ka = pa.role === 'source' ? sourceKey(pa) : sinkKey(pa);
    const kb = pb.role === 'source' ? sourceKey(pb) : sinkKey(pb);
    if (ka === kb) {
      // 同一个接头自己接自己：没有意义的线，保持旧判定
      issues.push(pa.role === 'source' ? { kind: 'short', ports: [w.a, w.b] } : { kind: 'floating-wire', ports: [w.a, w.b] });
      continue;
    }
    portRole.set(ka, pa.role);
    portRole.set(kb, pb.role);
    join(ka, kb);
  }

  const members = new Map<string, string[]>();
  for (const k of portRole.keys()) {
    const r = find(k);
    members.set(r, [...(members.get(r) ?? []), k]);
  }
  const drivers = new Map<string, string>();
  const nets: CircuitNet[] = [];
  for (const ports of members.values()) {
    const sources = ports.filter((k) => portRole.get(k) === 'source').sort();
    const sinks = ports.filter((k) => portRole.get(k) === 'sink').sort();
    nets.push({ ports: [...sources, ...sinks], sources, sinks });
    if (sources.length > 1) issues.push({ kind: 'short', ports: [...sinks, ...sources] });
    else if (sources.length === 0) issues.push({ kind: 'floating-wire', ports: sinks });
    if (sources.length >= 1) for (const sink of sinks) drivers.set(sink, sources[0]!);
  }

  // 环路：元件 → 被它驱动的元件
  const next = new Map<string, string[]>();
  for (const [sink, src] of drivers) {
    if (!src.endsWith('.out') || sink.startsWith('out:')) continue;
    const from = src.slice(0, -4);
    const to = sink.slice(0, sink.lastIndexOf('.'));
    next.set(from, [...(next.get(from) ?? []), to]);
  }
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const visit = (g: string): string[] | null => {
    color.set(g, 1);
    stack.push(g);
    for (const n of next.get(g) ?? []) {
      const c = color.get(n) ?? 0;
      if (c === 1) return stack.slice(stack.indexOf(n));
      if (c === 0) {
        const found = visit(n);
        if (found) return found;
      }
    }
    stack.pop();
    color.set(g, 2);
    return null;
  };
  for (const g of gateTypes.keys()) {
    if ((color.get(g) ?? 0) === 0) {
      const loop = visit(g);
      if (loop) {
        issues.push({ kind: 'cycle', gates: loop });
        break;
      }
    }
  }

  // 断路：只检查通往执行端的路径
  if (!issues.some((i) => i.kind === 'cycle')) {
    const seen = new Set<string>();
    const walk = (sink: string) => {
      const src = drivers.get(sink);
      if (!src) {
        issues.push({ kind: 'open', port: sink });
        return;
      }
      if (!src.endsWith('.out')) return;
      const gate = src.slice(0, -4);
      if (seen.has(gate)) return;
      seen.add(gate);
      const arity = GATE_ARITY[gateTypes.get(gate)!];
      for (let pin = 0; pin < arity; pin++) walk(`${gate}.in${pin}`);
    };
    for (const out of board.outputs) walk(`out:${out}`);
  }

  return { issues, drivers, gateTypes, nets };
}

/**
 * 求某一工况下各执行端的输出。电路存在结构问题时抛错，
 * 调用方应先用 analyzeCircuit / runSafetyCheck。
 */
export function evaluateCircuit(
  board: CircuitBoard,
  inputs: Readonly<Record<string, boolean>>,
  analysis: CircuitAnalysis = analyzeCircuit(board),
): Record<string, boolean> {
  const blocking = analysis.issues.filter((i) => i.kind !== 'forbidden-part');
  if (blocking.length > 0) throw new Error(`电路无法通电：${blocking.map((i) => i.kind).join(', ')}`);
  const memo = new Map<string, boolean>();
  const source = (key: string): boolean => {
    if (key.startsWith('in:')) return inputs[key.slice(3)] === true;
    const gate = key.slice(0, -4);
    const cached = memo.get(gate);
    if (cached !== undefined) return cached;
    const type = analysis.gateTypes.get(gate)!;
    const pins = Array.from({ length: GATE_ARITY[type] }, (_, pin) => source(analysis.drivers.get(`${gate}.in${pin}`)!));
    const value = applyGate(type, pins);
    memo.set(gate, value);
    return value;
  };
  const result: Record<string, boolean> = {};
  for (const out of board.outputs) result[out] = source(analysis.drivers.get(`out:${out}`)!);
  return result;
}

// ─────────────── 关卡与全工况安全自检 ───────────────

/** 放行条件：某一路传感器必须为指定状态。 */
export interface Condition {
  readonly input: string;
  readonly mustBe: boolean;
}

export interface CircuitLevel {
  readonly id: string;
  readonly inputs: readonly string[];
  readonly output: string;
  /** 全部条件同时满足才允许放行，其余工况一律视为危险。 */
  readonly conditions: readonly Condition[];
  readonly allowedGates: readonly GateType[];
  readonly maxGates?: number;
}

/** 前半段 · 防爆门：活体在线 且 气压安全 且 无警报（8 种工况）。 */
export const LEVEL_BLAST_DOOR: CircuitLevel = {
  id: 'night1-blast-door',
  inputs: ['LIFE', 'PRESSURE', 'ALARM'],
  output: 'DOOR',
  conditions: [
    { input: 'LIFE', mustBe: true },
    { input: 'PRESSURE', mustBe: true },
    { input: 'ALARM', mustBe: false },
  ],
  allowedGates: ['AND', 'OR', 'NOT'],
  maxGates: 6,
};

/** 后半段 · 逃生电路：主门件烧毁，只剩 NAND；活体在线 且 无警报（4 种工况）。 */
export const LEVEL_ESCAPE_UNIVERSAL: CircuitLevel = {
  id: 'night1-escape',
  inputs: ['LIFE', 'ALARM'],
  output: 'HATCH',
  conditions: [
    { input: 'LIFE', mustBe: true },
    { input: 'ALARM', mustBe: false },
  ],
  allowedGates: ['NAND'],
  maxGates: 6,
};

/** 判定「只用 NAND 拼出 NOT / AND」的练习关。 */
export const UNIVERSAL_DRILLS: Readonly<Record<'NOT' | 'AND', CircuitLevel>> = {
  NOT: {
    id: 'drill-universal-not',
    inputs: ['X'],
    output: 'Y',
    conditions: [{ input: 'X', mustBe: false }],
    allowedGates: ['NAND'],
  },
  AND: {
    id: 'drill-universal-and',
    inputs: ['X', 'Y'],
    output: 'Z',
    conditions: [
      { input: 'X', mustBe: true },
      { input: 'Y', mustBe: true },
    ],
    allowedGates: ['NAND'],
  },
};

/** 按计数顺序列出全部 2^n 种工况（第一路为最高位）。 */
export function enumerateConditions(inputs: readonly string[]): Record<string, boolean>[] {
  const n = inputs.length;
  return Array.from({ length: 1 << n }, (_, mask) =>
    Object.fromEntries(inputs.map((name, i) => [name, (mask & (1 << (n - 1 - i))) !== 0])),
  );
}

export function isSafeCondition(level: CircuitLevel, combo: Readonly<Record<string, boolean>>): boolean {
  return level.conditions.every((c) => combo[c.input] === c.mustBe);
}

export type RowVerdict = 'ok' | 'danger-open' | 'safe-blocked';

export interface SelfCheckRow {
  readonly inputs: Readonly<Record<string, boolean>>;
  readonly expected: boolean;
  readonly actual: boolean;
  readonly verdict: RowVerdict;
}

export type SelfCheckResult =
  | { readonly status: 'pass'; readonly rows: readonly SelfCheckRow[] }
  /** 有危险工况被放行（BE-03 / BE-04），或短路 / 成环烧保险丝（BE-05）。 */
  | {
      readonly status: 'bad-ending';
      readonly ending: EndingId;
      readonly rows: readonly SelfCheckRow[];
      /** 第一条出事的验收行；BE-05 时为 -1（通电即熔断）。 */
      readonly failingRow: number;
      readonly issues: readonly CircuitIssue[];
    }
  /** 没有危险，但安全工况也打不开：门焊死了，可继续改线。 */
  | { readonly status: 'sealed'; readonly rows: readonly SelfCheckRow[] }
  /** 有悬空的输入端或互接的输入端：接线没接完。 */
  | { readonly status: 'incomplete'; readonly issues: readonly CircuitIssue[] }
  /** 用了本段不允许的元件，或编号非法。 */
  | { readonly status: 'rejected'; readonly issues: readonly CircuitIssue[] };

/**
 * 只看逐工况输出来分级（不看接线），供自检与穷举测试共用。
 *
 * - 有危险工况放行时：若存在某一条件，其余条件都满足时
 *   「违反该条件 → 放行」而「满足该条件 → 不放行」，即对该条件反应反了 → BE-04；
 *   否则是条件不全也放行 → BE-03。
 * - 无危险放行但安全工况不放行 → sealed。
 */
export function classifyBehavior(
  level: CircuitLevel,
  behave: (combo: Readonly<Record<string, boolean>>) => boolean,
):
  | { status: 'pass'; rows: SelfCheckRow[] }
  | { status: 'sealed'; rows: SelfCheckRow[] }
  | { status: 'danger'; ending: 'BE-03' | 'BE-04'; rows: SelfCheckRow[]; failingRow: number } {
  const rows: SelfCheckRow[] = enumerateConditions(level.inputs).map((combo) => {
    const expected = isSafeCondition(level, combo);
    const actual = behave(combo);
    const verdict: RowVerdict = expected === actual ? 'ok' : actual ? 'danger-open' : 'safe-blocked';
    return { inputs: combo, expected, actual, verdict };
  });
  const failingRow = rows.findIndex((r) => r.verdict === 'danger-open');
  if (failingRow >= 0) {
    const baseline: Record<string, boolean> = Object.fromEntries(level.inputs.map((n) => [n, false]));
    for (const c of level.conditions) baseline[c.input] = c.mustBe;
    const inverted = level.conditions.some((c) => {
      const violated = behave({ ...baseline, [c.input]: !c.mustBe });
      const satisfied = behave(baseline);
      return violated && !satisfied;
    });
    return { status: 'danger', ending: inverted ? 'BE-04' : 'BE-03', rows, failingRow };
  }
  if (rows.some((r) => r.verdict === 'safe-blocked')) return { status: 'sealed', rows };
  return { status: 'pass', rows };
}

/** 检查元件种类与数量是否符合本段规定。 */
export function checkParts(board: CircuitBoard, level: CircuitLevel): CircuitIssue[] {
  const issues: CircuitIssue[] = [];
  for (const g of board.gates) {
    if (!level.allowedGates.includes(g.type)) {
      issues.push({ kind: 'forbidden-part', gate: g.id, reason: 'not-allowed' });
    }
  }
  if (level.maxGates !== undefined && board.gates.length > level.maxGates) {
    issues.push({ kind: 'forbidden-part', reason: 'too-many' });
  }
  return issues;
}

/** 红色全工况安全自检拉杆：灌入全部工况逐行验收。 */
export function runSafetyCheck(board: CircuitBoard, level: CircuitLevel): SelfCheckResult {
  const mismatch =
    board.inputs.length !== level.inputs.length ||
    level.inputs.some((n) => !board.inputs.includes(n)) ||
    !board.outputs.includes(level.output);
  if (mismatch) throw new Error(`电路板端子与关卡 ${level.id} 不匹配`);

  const analysis = analyzeCircuit(board);
  const fatal = analysis.issues.filter((i) => i.kind === 'short' || i.kind === 'cycle');
  if (fatal.length > 0) return { status: 'bad-ending', ending: 'BE-05', rows: [], failingRow: -1, issues: fatal };

  const rejected = [
    ...analysis.issues.filter((i) => i.kind === 'bad-gate' || i.kind === 'unknown-port'),
    ...checkParts(board, level),
  ];
  if (rejected.length > 0) return { status: 'rejected', issues: rejected };

  const incomplete = analysis.issues.filter((i) => i.kind === 'open' || i.kind === 'floating-wire');
  if (incomplete.length > 0) return { status: 'incomplete', issues: incomplete };

  const verdict = classifyBehavior(level, (combo) => evaluateCircuit(board, combo, analysis)[level.output] === true);
  if (verdict.status === 'danger') {
    return { status: 'bad-ending', ending: verdict.ending, rows: verdict.rows, failingRow: verdict.failingRow, issues: [] };
  }
  return verdict;
}

/** 专用接口：只用 NAND 拼出的电路是否等价于 NOT / AND。 */
export function checkUniversalEquivalent(board: CircuitBoard, target: 'NOT' | 'AND'): SelfCheckResult {
  return runSafetyCheck(board, UNIVERSAL_DRILLS[target]);
}

// ─────────────── 试电（容错求值） ───────────────

/** 端口是否是信号源（传感器输出端或元件出电口）。 */
export function isSourcePort(id: PortId): boolean {
  return id.startsWith('in:') || id.endsWith('.out');
}

/** 无方向导线的规范键：两端排序后拼接，用来判重与拆线。 */
export function wireKey(a: PortId, b: PortId): string {
  return a < b ? `${a}~${b}` : `${b}~${a}`;
}

export interface ProbeResult {
  /** 信号源键（`in:X` / `<元件>.out`）→ 是否来电；接线未完、短接或成环处为 null。 */
  readonly sources: Readonly<Record<string, boolean | null>>;
  /** 执行端键（`out:X`）→ 是否来电；同上。 */
  readonly outputs: Readonly<Record<string, boolean | null>>;
  /**
   * 接了线的元件输入端（`<元件>.inN`）与执行端 → 收到的电平；
   * 并在一起的脚和它所在网络的信号源同电位。悬空、短接或成环处为 null。
   */
  readonly pins: Readonly<Record<string, boolean | null>>;
}

/**
 * 容错求值：接线没接完、短接或成环时不抛错，只把受影响的地方记为 null。
 * 供「手动试电」与导线发光使用；验收判定仍一律走 runSafetyCheck。
 */
export function probeCircuit(board: CircuitBoard, inputs: Readonly<Record<string, boolean>>): ProbeResult {
  const analysis = analyzeCircuit(board);
  const shorted = new Set<string>();
  for (const issue of analysis.issues) {
    if (issue.kind === 'short') for (const p of issue.ports) shorted.add(p);
  }
  const memo = new Map<string, boolean | null>();
  const visiting = new Set<string>();
  const source = (key: string): boolean | null => {
    if (shorted.has(key)) return null;
    if (key.startsWith('in:')) return inputs[key.slice(3)] === true;
    if (!key.endsWith('.out')) return null;
    const gate = key.slice(0, -4);
    const type = analysis.gateTypes.get(gate);
    if (!type) return null;
    if (memo.has(key)) return memo.get(key)!;
    if (visiting.has(key)) return null; // 成环
    visiting.add(key);
    const pins: boolean[] = [];
    let ok = true;
    for (let pin = 0; pin < GATE_ARITY[type]; pin++) {
      const sink = `${gate}.in${pin}`;
      const driver = analysis.drivers.get(sink);
      const v = driver === undefined || shorted.has(sink) ? null : source(driver);
      if (v === null) ok = false;
      else pins.push(v);
    }
    visiting.delete(key);
    const value = ok ? applyGate(type, pins) : null;
    memo.set(key, value);
    return value;
  };
  // 成环时 memo 里可能记下了环上某段的「部分结果」；环上的元件一律记为 null。
  const loop = new Set<string>();
  for (const issue of analysis.issues) {
    if (issue.kind === 'cycle') for (const g of issue.gates) loop.add(`${g}.out`);
  }
  const sources: Record<string, boolean | null> = {};
  for (const name of board.inputs) sources[`in:${name}`] = source(`in:${name}`);
  for (const g of analysis.gateTypes.keys()) {
    sources[`${g}.out`] = loop.has(`${g}.out`) ? null : source(`${g}.out`);
  }
  const carried = (sink: string): boolean | null => {
    const driver = analysis.drivers.get(sink);
    return driver === undefined || shorted.has(sink) ? null : (sources[driver] ?? null);
  };
  const outputs: Record<string, boolean | null> = {};
  for (const out of board.outputs) outputs[`out:${out}`] = carried(`out:${out}`);
  const pins: Record<string, boolean | null> = {};
  for (const net of analysis.nets) for (const sink of net.sinks) pins[sink] = carried(sink);
  return { sources, outputs, pins };
}

// ─────────────── 试电练习台（守则里的沙盒，WO-10A） ───────────────

/**
 * 守则里的「试电练习台」：一只插座插一只标准门，两只脚各接一个拨钮。
 * 「并脚」把左拨钮同时接到两只脚；「串接」在后面再接一只并脚 NAND。
 * 练习台只是一只门加一只可选的翻转件，不会拼出逃生舱口的完整接法。
 */
export interface BenchState {
  readonly gate: GateType;
  readonly left: boolean;
  readonly right: boolean;
  readonly tied: boolean;
  readonly chained: boolean;
}

export type BenchSwitch = 'left' | 'right' | 'tied' | 'chained';

export const BENCH_START: BenchState = {
  gate: 'AND',
  left: false,
  right: false,
  tied: false,
  chained: false,
};

export interface BenchReading {
  /** 插座门的两只脚实际收到的电平（NOT 只有一只脚）。 */
  readonly legs: readonly boolean[];
  /** 插座门自己的输出。 */
  readonly first: boolean;
  /** 练习台末端的灯：串接时是后面那只并脚 NAND 的输出。 */
  readonly out: boolean;
  /** 当前门型下右拨钮是否接在电路里（NOT 或并脚时不接）。 */
  readonly rightLive: boolean;
}

export function readBench(state: BenchState): BenchReading {
  const oneLeg = GATE_ARITY[state.gate] === 1;
  const rightLive = !oneLeg && !state.tied;
  const legs = oneLeg ? [state.left] : [state.left, state.tied ? state.left : state.right];
  const first = applyGate(state.gate, legs);
  const out = state.chained ? applyGate('NAND', [first, first]) : first;
  return { legs, first, out, rightLive };
}

/** 把插座换成下一种门（AND → OR → NOT → NAND → AND），拨钮保持原位。 */
export function cycleBenchGate(state: BenchState): BenchState {
  const next = GATE_TYPES[(GATE_TYPES.indexOf(state.gate) + 1) % GATE_TYPES.length] ?? 'AND';
  return { ...state, gate: next };
}

/** 拨动一只拨钮。NOT 只有一只脚，此时「并脚」与右拨钮不起作用，保持不动。 */
export function toggleBench(state: BenchState, key: BenchSwitch): BenchState {
  const oneLeg = GATE_ARITY[state.gate] === 1;
  if (oneLeg && (key === 'tied' || key === 'right')) return state;
  if (key === 'right' && state.tied) return state;
  return { ...state, [key]: !state[key] };
}
