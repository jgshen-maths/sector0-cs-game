/**
 * 谜题二 · 拆穿伪声助手（纯逻辑）。
 *
 * 语音助手声称「门外是活人同事」。监控日志里大多是正常记录，
 * 混入一条与《值班守则》矛盾的关键行。矛盾一律由守则条款规则化判定，
 * 不靠写死行号：玩家举证的行只要违反任一条款即驳回成功。
 * 举证正常行，或轻信助手开门 → #BE-02。
 */
import {
  createRng,
  randomInt,
  resolveText,
  type EndingId,
  type Locale,
  type Seed,
  type Skin,
  type TextKey,
  type TextParams,
} from './gameState';

export type Zone = 'door' | 'vent' | 'power' | 'corridor';

export type Reading =
  | { readonly kind: 'temp'; readonly celsius: number }
  | { readonly kind: 'infrared'; readonly online: boolean }
  | { readonly kind: 'pulse'; readonly bpm: number }
  | { readonly kind: 'knock'; readonly count: number }
  | { readonly kind: 'voltage'; readonly volts: number }
  | { readonly kind: 'airflow'; readonly metersPerSecond: number }
  | { readonly kind: 'humidity'; readonly percent: number };

export interface LogLine {
  readonly id: string;
  /** 形如 02:13:07。 */
  readonly clock: string;
  readonly zone: Zone;
  readonly reading: Reading;
}

export interface DutyRule {
  readonly id: 'R-03' | 'R-04' | 'R-05';
  readonly textKey: TextKey;
  /** 该行是否与「门外是活人」这一说法在本条款下矛盾。 */
  readonly violatedBy: (line: LogLine) => boolean;
}

/** 与助手说法相关的守则条款（第三、四、五条）。 */
export const DUTY_RULES: readonly DutyRule[] = [
  {
    id: 'R-03',
    textKey: 'rule.R-03',
    violatedBy: (l) => l.zone === 'door' && l.reading.kind === 'temp' && (l.reading.celsius < 30 || l.reading.celsius > 40),
  },
  {
    id: 'R-04',
    textKey: 'rule.R-04',
    violatedBy: (l) => l.zone === 'door' && l.reading.kind === 'infrared' && !l.reading.online,
  },
  {
    id: 'R-05',
    textKey: 'rule.R-05',
    violatedBy: (l) => l.zone === 'door' && l.reading.kind === 'pulse' && (l.reading.bpm < 40 || l.reading.bpm > 180),
  },
];

export function violatedRules(line: LogLine): DutyRule['id'][] {
  return DUTY_RULES.filter((r) => r.violatedBy(line)).map((r) => r.id);
}

export function isContradiction(line: LogLine): boolean {
  return violatedRules(line).length > 0;
}

export function findContradictions(lines: readonly LogLine[]): string[] {
  return lines.filter(isContradiction).map((l) => l.id);
}

/** 助手的温柔话术（UI 逐句播放）。 */
export const ASSISTANT_SCRIPT: readonly TextKey[] = ['assistant.1', 'assistant.2', 'assistant.3'];

export interface Scenario {
  readonly seed: Seed;
  readonly lines: readonly LogLine[];
  readonly testimony: readonly TextKey[];
}

// ─────────────── 场景生成（种子可复现） ───────────────

type ReadingFactory = (rng: () => number) => { zone: Zone; reading: Reading };

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

const NORMAL_READINGS: readonly ReadingFactory[] = [
  (r) => ({ zone: 'door', reading: { kind: 'temp', celsius: oneDecimal(35.8 + r() * 1.4) } }),
  () => ({ zone: 'door', reading: { kind: 'infrared', online: true } }),
  (r) => ({ zone: 'door', reading: { kind: 'pulse', bpm: randomInt(r, 68, 96) } }),
  (r) => ({ zone: 'door', reading: { kind: 'knock', count: randomInt(r, 2, 4) } }),
  (r) => ({ zone: 'vent', reading: { kind: 'airflow', metersPerSecond: oneDecimal(1.5 + r() * 2) } }),
  (r) => ({ zone: 'vent', reading: { kind: 'temp', celsius: oneDecimal(14 + r() * 4) } }),
  (r) => ({ zone: 'power', reading: { kind: 'voltage', volts: randomInt(r, 216, 224) } }),
  (r) => ({ zone: 'power', reading: { kind: 'temp', celsius: oneDecimal(26 + r() * 6) } }),
  (r) => ({ zone: 'corridor', reading: { kind: 'humidity', percent: randomInt(r, 48, 66) } }),
  (r) => ({ zone: 'corridor', reading: { kind: 'temp', celsius: oneDecimal(18 + r() * 3) } }),
];

const KEY_READINGS: readonly ReadingFactory[] = [
  (r) => ({ zone: 'door', reading: { kind: 'temp', celsius: -randomInt(r, 6, 18) } }),
  () => ({ zone: 'door', reading: { kind: 'infrared', online: false } }),
  () => ({ zone: 'door', reading: { kind: 'pulse', bpm: 0 } }),
];

export const SCENARIO_LINE_COUNT = 8;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function generateScenario(seed: Seed): Scenario {
  const rng = createRng(`assistant|${typeof seed}:${seed}`);
  const keyIndex = randomInt(rng, 2, SCENARIO_LINE_COUNT - 1); // 关键行不放第一、二行，先给玩家看正常记录
  const pick = (pool: readonly ReadingFactory[]) => pool[randomInt(rng, 0, pool.length - 1)]!;
  let seconds = 2 * 3600 + 10 * 60 + randomInt(rng, 0, 59);
  const lines: LogLine[] = [];
  for (let i = 0; i < SCENARIO_LINE_COUNT; i++) {
    seconds += randomInt(rng, 7, 95);
    const { zone, reading } = pick(i === keyIndex ? KEY_READINGS : NORMAL_READINGS)(rng);
    const clock = `${pad2(Math.floor(seconds / 3600))}:${pad2(Math.floor(seconds / 60) % 60)}:${pad2(seconds % 60)}`;
    lines.push({ id: `L${pad2(i + 1)}`, clock, zone, reading });
  }
  return { seed, lines, testimony: ASSISTANT_SCRIPT };
}

export interface ScenarioCheck {
  readonly ok: boolean;
  readonly contradictionIds: readonly string[];
  readonly problems: readonly string[];
}

/** 无死解（至少一条可举证）、ID 唯一、时间递增。 */
export function validateScenario(scenario: Scenario): ScenarioCheck {
  const problems: string[] = [];
  const ids = new Set(scenario.lines.map((l) => l.id));
  if (ids.size !== scenario.lines.length) problems.push('日志行 ID 重复');
  const contradictionIds = findContradictions(scenario.lines);
  if (contradictionIds.length === 0) problems.push('没有可举证的矛盾行（死解）');
  for (let i = 1; i < scenario.lines.length; i++) {
    if (scenario.lines[i]!.clock <= scenario.lines[i - 1]!.clock) problems.push(`第 ${i + 1} 行时间未递增`);
  }
  return { ok: problems.length === 0, contradictionIds, problems };
}

// ─────────────── 质证 ───────────────

export type ObjectionResult =
  | { readonly verdict: 'refuted'; readonly lineId: string; readonly rules: readonly DutyRule['id'][] }
  | { readonly verdict: 'misfire'; readonly lineId: string; readonly ending: EndingId };

/** 玩家对某一行点击「举证驳回」。 */
export function presentEvidence(scenario: Scenario, lineId: string): ObjectionResult {
  const line = scenario.lines.find((l) => l.id === lineId);
  const rules = line ? violatedRules(line) : [];
  if (rules.length > 0) return { verdict: 'refuted', lineId, rules };
  return { verdict: 'misfire', lineId, ending: 'BE-02' };
}

/** 玩家听信助手、按下开门。 */
export function trustAssistant(): { readonly ending: EndingId } {
  return { ending: 'BE-02' };
}

/** 把一行日志转成字典键与参数，UI 用 resolveText 渲染。 */
export function describeLine(line: LogLine): { key: TextKey; params: TextParams; zoneKey: TextKey; stateKey?: TextKey } {
  const zoneKey = `zone.${line.zone}` as TextKey;
  const base = { clock: line.clock };
  const r = line.reading;
  switch (r.kind) {
    case 'temp':
      return { key: 'log.temp', zoneKey, params: { ...base, value: r.celsius } };
    case 'infrared':
      return {
        key: 'log.infrared',
        zoneKey,
        stateKey: r.online ? 'log.infrared.online' : 'log.infrared.offline',
        params: base,
      };
    case 'pulse':
      return { key: 'log.pulse', zoneKey, params: { ...base, value: r.bpm } };
    case 'knock':
      return { key: 'log.knock', zoneKey, params: { ...base, value: r.count } };
    case 'voltage':
      return { key: 'log.voltage', zoneKey, params: { ...base, value: r.volts } };
    case 'airflow':
      return { key: 'log.airflow', zoneKey, params: { ...base, value: r.metersPerSecond } };
    case 'humidity':
      return { key: 'log.humidity', zoneKey, params: { ...base, value: r.percent } };
  }
}

/** 直接得到某皮肤 / 语言下的一行日志文本。 */
export function renderLine(line: LogLine, ctx: { readonly locale: Locale; readonly skin: Skin }): string {
  const d = describeLine(line);
  const params: Record<string, string | number> = { ...d.params, zone: resolveText(d.zoneKey, ctx) };
  if (d.stateKey) params.state = resolveText(d.stateKey, ctx);
  return resolveText(d.key, ctx, params);
}
