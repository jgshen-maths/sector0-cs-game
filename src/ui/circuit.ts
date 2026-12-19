/**
 * 第一夜谜题三工位（UI 层）：防爆门配电板 → 逃生舱口。
 *
 * - SVG 电路板：固定插好的元件、传感器端子、门；点接头 A → 点接头 B 接线，点导线拆线。
 * - 元件一律画标准门符号、印固定标准名称（AND / OR / NOT / NAND），名称取自引擎常量，不随皮肤或题目改名。
 * - 导线是向下坠的软线，刚接上时晃两下；带电发琥珀光，短接 / 成环变红冒火花。
 * - 手动试电拨钮：只看不判，不会盖章。
 * - 红色全工况安全自检拉杆：先取引擎的同一份判定播逐行扫描，播完再把动作交给引擎提交。
 *
 * 能不能接、带不带电、验收过不过，一律由 `engine/shift.ts` / `engine/circuit.ts` 判定。
 */
import { GATE_LABEL, isSourcePort, wireKey, type GateType, type SelfCheckResult, type SelfCheckRow } from '../engine/circuit';
import { isNightCleared, type TextKey } from '../engine/gameState';
import {
  CIRCUIT_STAGES,
  canWire,
  circuitFaults,
  circuitProbe,
  isBoardPowered,
  previewSelfCheck,
  type CircuitStage,
  type ShiftState,
} from '../engine/shift';
import type { BayView } from './puzzles';

export type CircuitAction =
  | { readonly type: 'wire'; readonly a: string; readonly b: string }
  | { readonly type: 'probe'; readonly input: string }
  | { readonly type: 'selfcheck' };

export interface CircuitContext {
  t(key: TextKey, params?: Record<string, string | number>): string;
  dispatch(action: CircuitAction): void;
  /** 逐行扫描开始时交出节奏（行数、出事行、行间隔），供控制台排继电器滴答声；不影响判定。 */
  sweep?(rows: number, failAt: number, rowMs: number): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** 容器窄于此宽度时改用竖排电路板。 */
const TALL_BELOW_PX = 560;
/** 逐行扫描每行的间隔、出事行停顿、通过后停顿（毫秒）。 */
const SWEEP_ROW_MS = 160;
const SWEEP_FAIL_HOLD_MS = 520;
const SWEEP_PASS_HOLD_MS = 380;
const SWEEP_SPARK_MS = 360;
/** 新导线晃动时长。 */
const SWAY_MS = 700;

const PART_PLATE: Readonly<Record<GateType, TextKey>> = {
  AND: 'circuit.plate.AND',
  OR: 'circuit.plate.OR',
  NOT: 'circuit.plate.NOT',
  NAND: 'circuit.plate.NAND',
};

/** 门符号的局部坐标：输入在左，输出在右，两只输入脚在 y = ±SYMBOL_LEG。 */
export const SYMBOL_LEG = 12;

/**
 * 标准逻辑门符号（特征形状）：AND 半圆头、OR 弯弓、NOT 三角加小圈、NAND 半圆头加小圈。
 * 画在以 (cx, cy) 为中心的局部坐标里；`rotate` 为 90 时整体顺时针转 90°（输入朝上、输出朝下）。
 * 同时画出从符号到两侧接头的短引线，`reach` 是接头离符号中心的距离。
 */
export function gateSymbol(type: GateType, cx: number, cy: number, reach = 32, rotate: 0 | 90 = 0): SVGGElement {
  const g = svg('g', {
    class: 'gate-symbol',
    'data-gate': type,
    transform: `translate(${cx} ${cy})${rotate ? ' rotate(90)' : ''}`,
  });
  const legs = type === 'NOT' ? [0] : [-SYMBOL_LEG, SYMBOL_LEG];
  const bodyLeft = type === 'NOT' ? -20 : type === 'OR' ? -19 : -24;
  for (const y of legs) g.append(svg('line', { class: 'gate-lead', x1: -reach, y1: y, x2: bodyLeft, y2: y }));
  const tip = type === 'NAND' ? 32 : type === 'NOT' ? 28 : 24;
  if (reach > tip) g.append(svg('line', { class: 'gate-lead', x1: tip, y1: 0, x2: reach, y2: 0 }));
  switch (type) {
    case 'AND':
    case 'NAND':
      g.append(svg('path', { class: 'gate-body', d: 'M-24 -18 H6 A18 18 0 0 1 6 18 H-24 Z' }));
      break;
    case 'OR':
      g.append(svg('path', { class: 'gate-body', d: 'M-26 -18 Q-14 0 -26 18 Q6 18 24 0 Q6 -18 -26 -18 Z' }));
      break;
    case 'NOT':
      g.append(svg('path', { class: 'gate-body', d: 'M-20 -17 L20 0 L-20 17 Z' }));
      break;
  }
  if (type === 'NAND') g.append(svg('circle', { class: 'gate-bubble', cx: 28, cy: 0, r: 4 }));
  if (type === 'NOT') g.append(svg('circle', { class: 'gate-bubble', cx: 24, cy: 0, r: 4 }));
  return g;
}

type Layout = 'wide' | 'tall';

interface Point {
  readonly x: number;
  readonly y: number;
}

interface PartBox {
  readonly id: string;
  readonly type: GateType;
  readonly n: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** 门符号中心与朝向。 */
  readonly sx: number;
  readonly sy: number;
  readonly rotate: 0 | 90;
  /** 引线从符号中心伸到接头的长度。 */
  readonly reach: number;
}

interface Geometry {
  readonly width: number;
  readonly height: number;
  readonly ports: ReadonlyMap<string, Point>;
  readonly inputs: ReadonlyArray<{ readonly name: string; readonly port: Point; readonly label: Point; readonly anchor: 'end' | 'middle' }>;
  readonly parts: readonly PartBox[];
  readonly output: { readonly name: string; readonly port: Point; readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** 两套坐标：宽屏横排（传感器 → 元件 → 门，自左向右），窄屏竖排（自上而下）。 */
function geometry(stage: CircuitStage, layout: Layout): Geometry {
  const def = CIRCUIT_STAGES[stage];
  const ports = new Map<string, Point>();
  const counters = new Map<GateType, number>();
  const rows = Math.ceil(def.gates.length / 2);
  const out = def.level.output;

  if (layout === 'wide') {
    const width = 760;
    const height = Math.max(320, rows * 116 + 60);
    const inputs = def.level.inputs.map((name, i) => {
      const y = (height * (i + 1)) / (def.level.inputs.length + 1);
      const port = { x: 120, y };
      ports.set(`in:${name}`, port);
      return { name, port, label: { x: 104, y: y + 5 }, anchor: 'end' as const };
    });
    const w = 156;
    const h = 84;
    const parts = def.gates.map((g, i) => {
      const n = (counters.get(g.type) ?? 0) + 1;
      counters.set(g.type, n);
      const col = i % 2;
      const row = Math.floor(i / 2);
      const cx = col === 0 ? 290 : 480;
      const cy = (height * (row + 1)) / (rows + 1) + (col === 1 ? 18 : -18);
      const x = cx - w / 2;
      const y = cy - h / 2;
      // 符号中心比盒子中心略低，给顶上的铭牌留位置；接头与符号的引脚对齐。
      const sy = cy + 2;
      if (g.type === 'NOT') ports.set(`${g.id}.in0`, { x, y: sy });
      else {
        ports.set(`${g.id}.in0`, { x, y: sy - SYMBOL_LEG });
        ports.set(`${g.id}.in1`, { x, y: sy + SYMBOL_LEG });
      }
      ports.set(`${g.id}.out`, { x: x + w, y: sy });
      return { id: g.id, type: g.type, n, x, y, w, h, sx: cx, sy, rotate: 0 as const, reach: w / 2 };
    });
    const oy = height / 2;
    const output = { name: out, port: { x: 640, y: oy }, x: 640, y: oy - 44, w: 104, h: 88 };
    ports.set(`out:${out}`, output.port);
    return { width, height, ports, inputs, parts, output };
  }

  const width = 360;
  const top = 86;
  const rowGap = 124;
  const height = top + rows * rowGap + 140;
  const inputs = def.level.inputs.map((name, i) => {
    const x = (width * (i + 1)) / (def.level.inputs.length + 1);
    const port = { x, y: 56 };
    ports.set(`in:${name}`, port);
    return { name, port, label: { x, y: 30 }, anchor: 'middle' as const };
  });
  const w = 156;
  const h = 88;
  const parts = def.gates.map((g, i) => {
    const n = (counters.get(g.type) ?? 0) + 1;
    counters.set(g.type, n);
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = col === 0 ? 90 : 270;
    const cy = top + rowGap * row + rowGap / 2 + (col === 1 ? 14 : 0);
    const x = cx - w / 2;
    const y = cy - h / 2;
    // 竖排：符号转 90°，输入脚朝上、输出朝下；铭牌放在符号左侧。
    const sx = cx + 40;
    if (g.type === 'NOT') ports.set(`${g.id}.in0`, { x: sx, y });
    else {
      ports.set(`${g.id}.in0`, { x: sx - SYMBOL_LEG, y });
      ports.set(`${g.id}.in1`, { x: sx + SYMBOL_LEG, y });
    }
    ports.set(`${g.id}.out`, { x: sx, y: y + h });
    return { id: g.id, type: g.type, n, x, y, w, h, sx, sy: cy, rotate: 90 as const, reach: h / 2 };
  });
  const oy = height - 92;
  const output = { name: out, port: { x: width / 2, y: oy }, x: width / 2 - 60, y: oy, w: 120, h: 70 };
  ports.set(`out:${out}`, output.port);
  return { width, height, ports, inputs, parts, output };
}

/** 竖排元件里，铭牌说明从元件左边缘到符号左侧可用的宽度（viewBox 单位）。 */
const PLATE_TALL_PX = 84;
/** 竖排每行最多的字数（等宽字体 10px 时约 6 单位一个字母）。 */
const PLATE_TALL_CHARS = 14;

/** 竖排铭牌说明：先在逗号处断开，太长的一段再按空格折行，最多三行。 */
export function wrapPlate(text: string, max = PLATE_TALL_CHARS): string[] {
  const pieces: string[] = [];
  const cut = text.search(/[，,]/);
  for (const piece of cut > 0 ? [text.slice(0, cut + 1), text.slice(cut + 1).trim()] : [text]) {
    if (piece.length <= max || !piece.includes(' ')) {
      pieces.push(piece);
      continue;
    }
    let line = '';
    for (const word of piece.split(' ')) {
      if (line && `${line} ${word}`.length > max) {
        pieces.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) pieces.push(line);
  }
  return pieces.length > 3 ? [...pieces.slice(0, 2), pieces.slice(2).join(' ')] : pieces;
}

/** 软线：两端之间的三次贝塞尔曲线，控制点向下坠；sway 为刚接上时的晃动系数。 */
function sagPath(p: Point, q: Point, sway = 1): string {
  const dist = Math.hypot(q.x - p.x, q.y - p.y);
  const sag = Math.min(96, 18 + dist * 0.28) * sway;
  const c1 = { x: p.x + (q.x - p.x) / 3, y: p.y + sag };
  const c2 = { x: p.x + ((q.x - p.x) * 2) / 3, y: q.y + sag };
  return `M${p.x.toFixed(1)} ${p.y.toFixed(1)} C${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
}

/** 阻尼振荡：刚接上时多坠一点又弹回，600 多毫秒后停稳。 */
function swayAt(ageMs: number): number {
  if (ageMs >= SWAY_MS) return 1;
  return 1 + 0.45 * Math.exp(-ageMs / 190) * Math.cos(ageMs / 62);
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string): HTMLButtonElement {
  const b = el('button', className);
  b.type = 'button';
  return b;
}

function rowsOf(result: SelfCheckResult): readonly SelfCheckRow[] {
  return 'rows' in result ? result.rows : [];
}

export function mountCircuitBay(screen: HTMLElement, ctx: CircuitContext): BayView {
  const offline = el('p', 'bay-offline');

  const root = el('div', 'circuit');
  root.dataset.testid = 'circuit';
  const order = el('p', 'circuit-order');
  const burnt = el('p', 'circuit-burnt');

  const board = svg('svg', { class: 'board', role: 'group' });
  const gParts = svg('g', { class: 'board-parts' });
  const gWires = svg('g', { class: 'board-wires' });
  const gPorts = svg('g', { class: 'board-ports' });
  board.append(gParts, gWires, gPorts);

  const warn = el('p', 'circuit-warn');
  warn.setAttribute('role', 'alert');
  const status = el('p', 'circuit-status');
  status.setAttribute('role', 'status');

  const probe = el('div', 'probe');
  const probeTitle = el('p', 'probe-title');
  const probeRow = el('div', 'probe-row');
  const probeDoor = el('span', 'probe-door');
  probe.append(probeTitle, probeRow);

  const foot = el('div', 'circuit-foot');
  const lever = button('selfcheck-lever');
  const leverLabel = el('span', 'selfcheck-label');
  lever.append(el('span', 'selfcheck-grip'), leverLabel);
  foot.append(probe, lever);

  const sheet = el('table', 'sweep');
  sheet.dataset.testid = 'sweep';
  const sheetCaption = el('caption', 'sweep-caption');
  const sheetHead = el('thead');
  const sheetBody = el('tbody');
  sheet.append(sheetCaption, sheetHead, sheetBody);

  root.append(order, burnt, board, warn, status, foot, sheet);

  let layout: Layout = 'wide';
  let builtStage = '';
  let wiresSig = '';
  let geo: Geometry = geometry('blastDoor', layout);
  let armed: string | null = null;
  let last: ShiftState | null = null;
  let sweeping = false;
  let sweepTimers: number[] = [];
  let sheetSig = '';
  const born = new Map<string, number>();
  let swayFrame = 0;
  const portNodes = new Map<string, SVGGElement>();
  const probeButtons = new Map<string, HTMLButtonElement>();

  // ── 文本 ──
  function partLabel(p: PartBox): string {
    return `${GATE_LABEL[p.type]} ${p.n}`;
  }

  function portLabel(port: string): string {
    if (port.startsWith('in:')) return ctx.t(`circuit.input.${port.slice(3)}` as TextKey);
    if (port.startsWith('out:')) return ctx.t(`circuit.output.${port.slice(4)}` as TextKey);
    const [id, leg] = port.split('.') as [string, string];
    const part = geo.parts.find((p) => p.id === id);
    if (!part) return port;
    return ctx.t('circuit.port.part', {
      part: GATE_LABEL[part.type],
      n: part.n,
      leg: ctx.t(`circuit.port.${leg}` as TextKey),
    });
  }

  // ── 电路板骨架（换段 / 换布局 / 换皮肤时重建） ──
  function buildBoard(s: ShiftState): void {
    geo = geometry(s.circuit.stage, layout);
    board.setAttribute('viewBox', `0 0 ${geo.width} ${geo.height}`);
    board.dataset.layout = layout;
    board.setAttribute('aria-label', ctx.t('console.bay.circuit'));
    gParts.replaceChildren();
    gPorts.replaceChildren();
    portNodes.clear();

    // 背景（点空白处松开夹子）
    const bg = svg('rect', { class: 'board-bg', x: 0, y: 0, width: geo.width, height: geo.height, rx: 6 });
    bg.addEventListener('click', () => setArmed(null));
    gParts.append(bg);

    for (const inp of geo.inputs) {
      const g = svg('g', { class: 'terminal', 'data-input': inp.name });
      const label = svg('text', { class: 'terminal-label', x: inp.label.x, y: inp.label.y, 'text-anchor': inp.anchor });
      label.textContent = ctx.t(`circuit.input.${inp.name}` as TextKey);
      g.append(label);
      gParts.append(g);
    }

    for (const p of geo.parts) {
      const g = svg('g', { class: 'part', 'data-part': p.id, 'data-kind': p.type.toLowerCase(), 'data-gate': p.type });
      g.append(svg('rect', { class: 'part-body', x: p.x, y: p.y, width: p.w, height: p.h, rx: 4 }));
      g.append(gateSymbol(p.type, p.sx, p.sy, p.reach, p.rotate));
      const tall = p.rotate === 90;
      // 铭牌：宽屏在符号上方居中；竖排在符号左侧。
      const name = svg('text', {
        class: 'part-name',
        x: tall ? p.x + 8 : p.x + p.w / 2,
        y: tall ? p.y + p.h / 2 - 10 : p.y + 15,
        'text-anchor': tall ? 'start' : 'middle',
      });
      name.textContent = partLabel(p);
      g.append(name);
      const plateText = ctx.t(PART_PLATE[p.type]);
      if (tall) {
        // 窄屏：说明在铭牌下方，逗号处断行；英文没有逗号时按词折行，最多三行。
        const lines = wrapPlate(plateText);
        const three = lines.length > 2;
        lines.forEach((line, i) => {
          const t = svg('text', {
            class: 'part-plate',
            x: p.x + 8,
            y: p.y + p.h / 2 + (three ? 4 + i * 12 : 8 + i * 14),
            'text-anchor': 'start',
          });
          if (three) t.setAttribute('style', 'font-size: 10px');
          // 兜底：估算超出符号左侧的空位时压窄这一行，绝不伸出元件
          if (line.length * (three ? 6 : 6.6) > PLATE_TALL_PX) {
            t.setAttribute('textLength', String(PLATE_TALL_PX));
            t.setAttribute('lengthAdjust', 'spacingAndGlyphs');
          }
          t.textContent = line;
          g.append(t);
        });
      } else {
        const plate = svg('text', { class: 'part-plate', x: p.x + p.w / 2, y: p.y + p.h - 7, 'text-anchor': 'middle' });
        plate.textContent = plateText;
        g.append(plate);
      }
      gParts.append(g);
    }

    const o = geo.output;
    const door = svg('g', { class: 'door', 'data-output': o.name });
    door.append(svg('rect', { class: 'door-body', x: o.x, y: o.y, width: o.w, height: o.h, rx: 4 }));
    const doorName = svg('text', { class: 'door-name', x: o.x + o.w / 2, y: o.y + o.h / 2 - 2, 'text-anchor': 'middle' });
    doorName.textContent = ctx.t(`circuit.output.${o.name}` as TextKey);
    const doorLamp = svg('circle', { class: 'door-lamp', cx: o.x + o.w / 2, cy: o.y + o.h / 2 + 18, r: 7 });
    door.append(doorName, doorLamp);
    gParts.append(door);

    for (const [id, pt] of geo.ports) {
      const g = svg('g', { class: 'port', 'data-port': id, tabindex: 0, role: 'button' });
      g.setAttribute('aria-label', portLabel(id));
      g.append(svg('circle', { class: 'port-hit', cx: pt.x, cy: pt.y, r: 18 }));
      g.append(svg('circle', { class: 'port-dot', cx: pt.x, cy: pt.y, r: 7 }));
      g.addEventListener('click', (e) => {
        e.stopPropagation();
        pickPort(id);
      });
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pickPort(id);
        } else if (e.key === 'Escape') setArmed(null);
      });
      gPorts.append(g);
      portNodes.set(id, g);
    }

    probeButtons.clear();
    probeRow.replaceChildren();
    for (const name of CIRCUIT_STAGES[s.circuit.stage].level.inputs) {
      const b = button('probe-btn');
      b.dataset.input = name;
      b.append(el('i', 'probe-lamp'), document.createTextNode(ctx.t(`circuit.input.${name}` as TextKey)));
      b.addEventListener('click', () => ctx.dispatch({ type: 'probe', input: name }));
      probeRow.append(b);
      probeButtons.set(name, b);
    }
    probeRow.append(probeDoor);
    wiresSig = '';
  }

  // ── 导线（导线、试电或隐患变化时重画） ──
  function drawWires(s: ShiftState): void {
    const p = circuitProbe(s);
    const faults = circuitFaults(s);
    const short = new Set(faults.short);
    const loop = new Set(faults.loop);
    const now = performance.now();
    gWires.replaceChildren();
    let swaying = false;
    for (const w of s.circuit.wires) {
      const key = wireKey(w.a, w.b);
      const a = geo.ports.get(w.a);
      const b = geo.ports.get(w.b);
      if (!a || !b) continue;
      // 脚接脚的并脚线两头都不是信号源：按它所在网络收到的电平发光
      const live = isSourcePort(w.a) ? p.sources[w.a] === true : isSourcePort(w.b) ? p.sources[w.b] === true : p.pins[w.a] === true;
      const state = short.has(key) ? 'short' : loop.has(key) ? 'loop' : live ? 'live' : 'dead';
      const age = now - (born.get(key) ?? -SWAY_MS);
      if (age < SWAY_MS) swaying = true;
      const d = sagPath(a, b, swayAt(age));
      const g = svg('g', { class: 'wire', 'data-wire': key, 'data-state': state, tabindex: 0, role: 'button' });
      g.setAttribute('aria-label', ctx.t('circuit.wire', { a: portLabel(w.a), b: portLabel(w.b) }));
      g.append(svg('path', { class: 'wire-hit', d }), svg('path', { class: 'wire-core', d }));
      g.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!sweeping) ctx.dispatch({ type: 'wire', a: w.a, b: w.b });
      });
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (!sweeping) ctx.dispatch({ type: 'wire', a: w.a, b: w.b });
        }
      });
      gWires.append(g);
    }
    // 传感器端子与门灯随试电亮灭
    for (const inp of geo.inputs) portNodes.get(`in:${inp.name}`)?.setAttribute('data-live', String(p.sources[`in:${inp.name}`] === true));
    const door = p.outputs[`out:${geo.output.name}`];
    gParts.querySelector('.door')?.setAttribute('data-open', door === null || door === undefined ? 'unknown' : String(door));
    probeDoor.textContent = ctx.t('circuit.door.state', {
      door: ctx.t(`circuit.output.${geo.output.name}` as TextKey),
      state: door === true ? ctx.t('circuit.door.open') : door === false ? ctx.t('circuit.door.shut') : '—',
    });
    probeDoor.dataset.open = door === null || door === undefined ? 'unknown' : String(door);

    warn.textContent = faults.short.length > 0 ? ctx.t('circuit.warn.short') : faults.loop.length > 0 ? ctx.t('circuit.warn.loop') : '';
    warn.hidden = warn.textContent === '';

    if (swaying && !swayFrame) {
      swayFrame = requestAnimationFrame(() => {
        swayFrame = 0;
        if (last) drawWires(last);
      });
    }
  }

  // ── 逐行验收表 ──
  function buildSheet(stage: CircuitStage, rows: readonly SelfCheckRow[]): HTMLTableRowElement[] {
    const level = CIRCUIT_STAGES[stage].level;
    const head = el('tr');
    for (const name of level.inputs) head.append(el('th', undefined, ctx.t(`circuit.input.${name}` as TextKey)));
    head.append(el('th', undefined, ctx.t(`circuit.output.${level.output}` as TextKey)), el('th'));
    sheetHead.replaceChildren(head);
    const trs = rows.map((row) => {
      const tr = el('tr');
      for (const name of level.inputs) {
        const td = el('td');
        const on = row.inputs[name] === true;
        const lamp = el('i', on ? 'cell-lamp on' : 'cell-lamp');
        lamp.setAttribute('aria-label', ctx.t(on ? 'circuit.state.on' : 'circuit.state.off'));
        td.append(lamp);
        tr.append(td);
      }
      tr.append(el('td', 'cell-door', ctx.t(row.actual ? 'circuit.door.open' : 'circuit.door.shut')));
      const verdict = row.verdict === 'ok' ? 'circuit.row.ok' : row.verdict === 'danger-open' ? 'circuit.row.danger' : 'circuit.row.blocked';
      tr.append(el('td', 'cell-verdict', ctx.t(verdict)));
      tr.dataset.verdict = row.verdict;
      return tr;
    });
    sheetBody.replaceChildren(...trs);
    return trs;
  }

  function paintSheet(s: ShiftState): void {
    if (sweeping) return;
    const rec = s.circuit.lastCheck;
    const rows = rec ? rowsOf(rec.result) : [];
    // 切到逃生段后，表里还是上一块板的记录：加一行标题并淡化，免得看成这块板的结果
    const previous = rec !== null && rec.stage !== s.circuit.stage;
    sheet.dataset.previous = String(previous);
    sheetCaption.hidden = !previous;
    if (previous) {
      const output = ctx.t(`circuit.output.${CIRCUIT_STAGES[rec.stage].level.output}` as TextKey);
      sheetCaption.textContent = ctx.t('circuit.check.previous', { output });
    }
    const sig = rec ? `${rec.stage}|${rec.result.status}|${rows.length}|${s.game.skin}|${s.game.locale}` : '';
    sheet.hidden = rows.length === 0;
    if (sig === sheetSig) return;
    sheetSig = sig;
    if (!rec || rows.length === 0) {
      sheetBody.replaceChildren();
      return;
    }
    const trs = buildSheet(rec.stage, rows);
    const failing = rec.result.status === 'bad-ending' ? rec.result.failingRow : -1;
    trs.forEach((tr, i) => {
      tr.classList.add('shown');
      if (failing >= 0 && i > failing) tr.classList.add('skipped');
      if (i === failing) tr.classList.add('fail');
    });
  }

  function clearSweep(): void {
    for (const id of sweepTimers) window.clearTimeout(id);
    sweepTimers = [];
    sweeping = false;
    root.dataset.sweeping = 'false';
  }

  function startSweep(s: ShiftState): void {
    const result = previewSelfCheck(s);
    sweeping = true;
    root.dataset.sweeping = 'true';
    setArmed(null);
    const rows = rowsOf(result);
    const commit = (delay: number) => {
      sweepTimers.push(
        window.setTimeout(() => {
          clearSweep();
          sheetSig = '';
          ctx.dispatch({ type: 'selfcheck' });
        }, delay),
      );
    };
    if (rows.length === 0) {
      // 短接成环：通电即熔断；没接完：直接给结论
      root.dataset.spark = String(result.status === 'bad-ending');
      commit(result.status === 'bad-ending' ? SWEEP_SPARK_MS : 0);
      if (last) paint(last);
      return;
    }
    sheetSig = 'sweeping';
    sheet.hidden = false;
    sheet.dataset.previous = 'false';
    sheetCaption.hidden = true;
    const trs = buildSheet(s.circuit.stage, rows);
    const failing = result.status === 'bad-ending' ? result.failingRow : -1;
    ctx.sweep?.(rows.length, failing, SWEEP_ROW_MS);
    const stopAt = failing >= 0 ? failing : rows.length - 1;
    for (let i = 0; i <= stopAt; i++) {
      sweepTimers.push(
        window.setTimeout(() => {
          trs[i]!.classList.add('shown');
          if (i === failing) trs[i]!.classList.add('fail');
        }, i * SWEEP_ROW_MS),
      );
    }
    commit(stopAt * SWEEP_ROW_MS + (failing >= 0 ? SWEEP_FAIL_HOLD_MS : SWEEP_PASS_HOLD_MS));
    if (last) paint(last);
  }

  lever.addEventListener('click', () => {
    if (!last || sweeping || !canWire(last)) return;
    startSweep(last);
  });

  // ── 夹线 ──
  function setArmed(port: string | null): void {
    armed = port;
    for (const [id, node] of portNodes) node.classList.toggle('armed', id === armed);
    if (last) paintStatus(last);
  }

  function pickPort(port: string): void {
    if (!last || sweeping || !canWire(last)) return;
    if (armed === null) return setArmed(port);
    if (armed === port) return setArmed(null);
    const from = armed;
    setArmed(null);
    born.set(wireKey(from, port), performance.now());
    ctx.dispatch({ type: 'wire', a: from, b: port });
  }

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setArmed(null);
  });

  function paintStatus(s: ShiftState): void {
    const rec = s.circuit.lastCheck;
    const output = ctx.t(`circuit.output.${CIRCUIT_STAGES[s.circuit.stage].level.output}` as TextKey);
    let text: string;
    let tone = 'idle';
    if (sweeping) {
      text = ctx.t('circuit.check.running');
      tone = 'running';
    } else if (s.game.solved.escape) {
      text = ctx.t('circuit.done');
      tone = 'pass';
    } else if (armed) {
      text = ctx.t('circuit.armed', { port: portLabel(armed) });
      tone = 'armed';
    } else if (rec && rec.stage === s.circuit.stage) {
      const r = rec.result;
      if (r.status === 'incomplete') text = ctx.t('circuit.check.incomplete', { output });
      else if (r.status === 'sealed') text = ctx.t('circuit.check.sealed', { output });
      else if (r.status === 'bad-ending') text = r.rows.length > 0 ? ctx.t('circuit.check.lastFail') : ctx.t('circuit.hint');
      else text = ctx.t('circuit.check.pass', { count: r.status === 'pass' ? r.rows.length : 0 });
      tone = r.status === 'bad-ending' ? 'fail' : r.status === 'pass' ? 'pass' : 'idle';
    } else {
      text = ctx.t('circuit.hint');
    }
    status.textContent = text;
    status.dataset.tone = tone;
  }

  function paint(s: ShiftState): void {
    last = s;
    if (!isBoardPowered(s)) {
      offline.textContent = ctx.t('console.bay.offline');
      if (screen.firstChild !== offline) screen.replaceChildren(offline);
      return;
    }
    if (screen.firstChild !== root) screen.replaceChildren(root);
    if (s.game.activeEnding && sweeping) clearSweep(); // 扫描中供氧耗尽：作废这次扫描
    if (!s.game.activeEnding) delete root.dataset.spark;

    const width = screen.clientWidth || root.clientWidth;
    const want: Layout = width > 0 && width < TALL_BELOW_PX ? 'tall' : 'wide';
    const stageKey = `${s.circuit.stage}|${want}|${s.game.skin}|${s.game.locale}`;
    if (stageKey !== builtStage) {
      layout = want;
      buildBoard(s);
      builtStage = stageKey;
    }
    const faults = circuitFaults(s);
    const sig = `${s.circuit.wires.map((w) => wireKey(w.a, w.b)).join(',')}|${Object.values(s.circuit.probe).join(',')}|${faults.short.length}|${faults.loop.length}`;
    if (sig !== wiresSig) {
      wiresSig = sig;
      drawWires(s);
    }

    const live = canWire(s) && !sweeping;
    root.dataset.stage = s.circuit.stage;
    root.dataset.done = String(isNightCleared(s.game));
    root.dataset.live = String(live);
    order.textContent = ctx.t(s.circuit.stage === 'blastDoor' ? 'circuit.order.blastDoor' : 'circuit.order.escape');
    burnt.textContent = ctx.t('circuit.burnt');
    burnt.hidden = s.circuit.stage !== 'escape' || s.game.solved.escape;
    for (const node of portNodes.values()) node.setAttribute('aria-disabled', String(!live));
    probeTitle.textContent = ctx.t('circuit.probe.title');
    for (const [name, b] of probeButtons) {
      b.setAttribute('aria-pressed', String(s.circuit.probe[name] === true));
      b.setAttribute('aria-label', `${ctx.t('circuit.probe')} · ${ctx.t(`circuit.input.${name}` as TextKey)}`);
      b.disabled = !live;
    }
    leverLabel.textContent = ctx.t('circuit.selfcheck');
    lever.disabled = !live;
    paintSheet(s);
    paintStatus(s);
  }

  // 只关心宽度跨过换布局的门槛；放到下一帧处理，避免在尺寸回调里同步改尺寸
  if (typeof ResizeObserver === 'function') {
    let pending = 0;
    let lastWidth = -1;
    new ResizeObserver(() => {
      const w = screen.clientWidth;
      if (w === lastWidth || pending) return;
      lastWidth = w;
      pending = requestAnimationFrame(() => {
        pending = 0;
        if (last) paint(last);
      });
    }).observe(screen);
  }

  return { paint };
}
