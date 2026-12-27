/**
 * WO-28 · 四夜总回归的解题助手。
 *
 * 写法与各夜整夜回归（`regression.spec.ts` / `night2-regression.spec.ts` / `night3-regression.spec.ts` /
 * `night4-finale.spec.ts`）一样：**只读屏幕上印着的东西**（守则、日志、读数、纸带孔格、交接本、第 5 页条款），
 * 不碰引擎的判定。和那几份不同的是这里中英两种语言、两种皮肤都能读：
 * - 第一夜门外日志按中英两套印法找违规的那一行；
 * - 第四夜第 5 页的八行，用例自己写死 15 句条款各自的意思（按条款键），再用字典把当前语言与皮肤下
 *   印出来的那句字对回键——认的是「页上印的字」。
 */
import { expect, type Page } from '@playwright/test';

import { resolveText, type Locale, type Skin, type TextKey } from '../../src/engine/gameState';
import { passBriefing } from './brief';

// ─────────────────────────── 第一夜 · B2 ───────────────────────────

const WEIGHTS = [16, 8, 4, 2, 1];

export async function dial(page: Page, value: number): Promise<void> {
  const toggles = page.locator('.toggle');
  for (let i = 0; i < WEIGHTS.length; i++) {
    const want = (value & WEIGHTS[i]!) !== 0;
    const on = (await toggles.nth(i).getAttribute('aria-pressed')) === 'true';
    if (want !== on) await toggles.nth(i).click();
  }
}

export async function valveTarget(page: Page): Promise<number> {
  return Number(await page.locator('.valve-order').getAttribute('data-target'));
}

/** 故意拉错一次阀：`#BE-01`，等倒带回来。 */
export async function n1Mistake(page: Page): Promise<void> {
  const goal = await valveTarget(page);
  await dial(page, (goal % 31) + 1);
  await page.locator('.valve-lever').click();
  await expect(page.locator('.s0[data-booted]').first()).toHaveAttribute('data-ending', 'BE-01');
}

/** 三段加压：逐段读指令、拨开关、拉阀。 */
export async function n1SolveValve(page: Page): Promise<void> {
  const from = Number(await page.getByTestId('valve').getAttribute('data-streak'));
  for (let k = from; k < 3; k++) {
    await dial(page, await valveTarget(page));
    await page.locator('.valve-lever').click();
    if (k < 2) await expect(page.getByTestId('valve')).toHaveAttribute('data-streak', String(k + 1));
  }
}

/** 守则第三至五条：门外若是活人，体感温度 30～40°C、脉搏 40～180、红外在线。中英两套印法都认。 */
export function n1Violates(line: string): boolean {
  if (/离线|offline/.test(line)) return true;
  const temp = line.match(/(?:体感温度|body heat) (-?\d+)/);
  if (temp && (Number(temp[1]) < 30 || Number(temp[1]) > 40)) return true;
  const pulse = line.match(/(?:脉搏|pulse) (-?\d+)/);
  return !!pulse && (Number(pulse[1]) < 40 || Number(pulse[1]) > 180);
}

export async function n1Refute(page: Page): Promise<void> {
  await page.waitForTimeout(2600); // 对讲逐句说完、日志滚完
  const lines = page.locator('.log-line[data-zone="door"]');
  const texts = await lines.allInnerTexts();
  const idx = texts.findIndex(n1Violates);
  expect(idx, texts.join('\n')).toBeGreaterThanOrEqual(0);
  await lines.nth(idx).click();
  await page.locator('.objection').click();
  await expect(page.getByTestId('circuit')).toBeVisible();
}

const port = (page: Page, id: string) => page.locator(`.port[data-port="${id}"]`);

async function connect(page: Page, a: string, b: string): Promise<void> {
  const before = await page.locator('.wire').count();
  await port(page, a).click();
  await expect(port(page, a)).toHaveClass(/armed/);
  await port(page, b).click();
  await expect(page.locator('.wire')).toHaveCount(before + 1);
}

/** 防爆门（AND / AND / NOT）→ 逃生舱口（三只 NAND）。 */
export async function n1Wire(page: Page): Promise<void> {
  await page.locator('.board').scrollIntoViewIfNeeded();
  await connect(page, 'in:LIFE', 's1.in0');
  await connect(page, 'in:PRESSURE', 's1.in1');
  await connect(page, 'in:ALARM', 'v1.in0');
  await connect(page, 's1.out', 's2.in0');
  await connect(page, 'v1.out', 's2.in1');
  await connect(page, 's2.out', 'out:DOOR');
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-stage', 'escape', { timeout: 5000 });
  await connect(page, 'in:ALARM', 'u1.in0');
  await connect(page, 'in:ALARM', 'u1.in1');
  await connect(page, 'in:LIFE', 'u2.in0');
  await connect(page, 'u1.out', 'u2.in1');
  await connect(page, 'u2.out', 'u3.in0');
  await connect(page, 'u2.out', 'u3.in1');
  await connect(page, 'u3.out', 'out:HATCH');
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-done', 'true', { timeout: 5000 });
}

// ─────────────────────────── 第二夜 · B3 ───────────────────────────

const n2 = (page: Page) => page.locator('.s0.n2');

export async function n2SkipSelfTest(page: Page): Promise<void> {
  await page.getByTestId('n2-cal-skip').click();
  await expect(n2(page)).toHaveAttribute('data-phase', 'patrol');
}

/** 拔电源有真护盖：第 1 下掀开，第 2 下才拔。 */
export async function n2PullPlug(page: Page): Promise<void> {
  const plug = page.getByTestId('n2-plug');
  await plug.click();
  await expect(plug).toHaveAttribute('data-cover', 'open');
  await plug.click();
}

async function lohi(page: Page): Promise<[number, number]> {
  return [Number(await n2(page).getAttribute('data-lo')), Number(await n2(page).getAttribute('data-hi'))];
}

async function probeEven(page: Page): Promise<void> {
  const [lo, hi] = await lohi(page);
  const k = lo + Math.floor((hi - lo + 1) / 2) - 1;
  const slider = page.getByTestId('n2-clamp');
  await slider.fill(String(k));
  await expect(slider).toHaveValue(String(k));
  await page.getByTestId('n2-probe').click();
  await expect(page.getByTestId('n2-reading')).toHaveAttribute('data-verdict', /^(hot|normal)$/);
}

async function settleReading(page: Page): Promise<void> {
  const r = page.getByTestId('n2-reading');
  const from = Number(await r.getAttribute('data-from'));
  const to = Number(await r.getAttribute('data-to'));
  const rows = await page
    .getByTestId('n2-row')
    .evaluateAll((els) => els.map((e) => [Number((e as HTMLElement).dataset.from), Number((e as HTMLElement).dataset.to)]));
  const row = rows.findIndex(([a, b]) => from <= b! && a! <= to);
  if (row < 0) {
    const verdict = (await r.getAttribute('data-verdict')) ?? '';
    await page.getByTestId(verdict === 'hot' ? 'n2-seal-right' : 'n2-seal-left').click();
    await expect(r).not.toHaveAttribute('data-verdict', /.+/);
    return;
  }
  // 描框落进封存记录：那是假读数，举证驳回
  await page.getByTestId('n2-row').nth(row).click();
  await page.getByTestId('n2-present').click();
  await expect(page.getByTestId('n2-overrule')).toBeVisible();
}

/** 从正中间夹，一路收到只剩 1 台，再拔掉它。返回用了几钳。 */
export async function n2Solve(page: Page): Promise<number> {
  for (let guard = 0; guard < 20; guard++) {
    const [lo, hi] = await lohi(page);
    if (lo === hi) break;
    await probeEven(page);
    await settleReading(page);
  }
  const probes = Number(await n2(page).getAttribute('data-probes'));
  expect(probes).toBeLessThanOrEqual(10);
  await n2PullPlug(page);
  await expect(n2(page)).toHaveAttribute('data-status', 'cleared');
  return probes;
}

// ─────────────────────────── 第三夜 · B4 ───────────────────────────

const n3 = (page: Page) => page.locator('.s0.n3');

const lever = (page: Page, machine: string, up?: boolean) =>
  page.locator(`[data-testid="n3-lever"][data-machine="${machine}"]${up === undefined ? '' : `[data-up="${up}"]`}`);

async function pullUp(page: Page, machine: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const down = lever(page, machine, false);
    if ((await down.count()) === 0) return;
    await down.first().click();
  }
}

async function dropAll(page: Page, machine: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const up = lever(page, machine, true);
    if ((await up.count()) === 0) return;
    await up.first().click();
  }
}

async function receiveAll(page: Page): Promise<void> {
  if ((await n3(page).getAttribute('data-ringing')) !== 'true') return;
  await pullUp(page, 'receiver');
  await expect(n3(page)).toHaveAttribute('data-ringing', 'false', { timeout: 20_000 });
}

interface Face {
  id: string;
  kind: string;
  telegram: number;
  seq: number;
  tail: number;
  full: number;
  holes: string;
}

async function trayFaces(page: Page): Promise<Face[]> {
  return page.locator('[data-testid="n3-tray"] [data-testid="n3-strip"]').evaluateAll((nodes) =>
    nodes.map((n) => {
      const d = (n as HTMLElement).dataset;
      return {
        id: d.id!,
        kind: d.kind!,
        telegram: Number(d.telegram),
        seq: Number(d.seq),
        tail: Number(d.tail ?? 0),
        full: Number(d.full ?? 0),
        holes: d.holes ?? '',
      };
    }),
  );
}

/** 数横的、数竖的：单数的那一行与那一列交叉处就是被污染的孔。 */
function countOdd(holes: string): { rows: number[]; cols: number[] } {
  const rows: number[] = [];
  const cols: number[] = [];
  for (let r = 0; r < 5; r++) {
    let n = 0;
    for (let c = 0; c < 6; c++) if (holes[r * 6 + c] === '1') n++;
    if (n % 2) rows.push(r);
  }
  for (let c = 0; c < 6; c++) {
    let n = 0;
    for (let r = 0; r < 5; r++) if (holes[r * 6 + c] === '1') n++;
    if (n % 2) cols.push(c);
  }
  return { rows, cols };
}

const sig = (f: Face) => `${f.seq}|${f.tail}|${f.holes}`;

async function pick(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="n3-tray"] [data-testid="n3-strip"][data-id="${id}"]`).click();
  await expect(n3(page)).toHaveAttribute('data-picked', id);
}

/** 掀开护盖按电键：`#BE-18`。 */
export async function n3Mistake(page: Page): Promise<void> {
  await page.getByTestId('n3-key-cover').click();
  await page.getByTestId('n3-key').click();
  await expect(n3(page)).toHaveAttribute('data-ending', 'BE-18');
}

/** 理一份：撕重复、补缺段、段尾孔数相加认真段、修孔、按段号夹上、送译。 */
export async function n3WorkTelegram(page: Page): Promise<void> {
  const stage = Number(await n3(page).getAttribute('data-stage'));
  const telegram = stage + 1;
  await receiveAll(page);
  const slots = await page.getByTestId('n3-clip').count();
  for (let guard = 0; guard < 4; guard++) {
    const have = new Set((await trayFaces(page)).filter((f) => f.kind === 'segment' && f.telegram === telegram).map((f) => f.seq));
    const missing = Array.from({ length: slots }, (_, i) => i + 1).filter((q) => !have.has(q));
    if (missing.length === 0) break;
    await pullUp(page, 'bell');
    await page.locator(`[data-testid="n3-bell-key"][data-seq="${missing[0]}"]`).click();
    await receiveAll(page);
  }
  const mine = (await trayFaces(page)).filter((f) => f.kind === 'segment' && f.telegram === telegram);
  const full = mine[0]!.full;
  const bySeq = new Map<number, Face[]>();
  for (const f of mine) bySeq.set(f.seq, [...(bySeq.get(f.seq) ?? []), f]);
  const groups = [...bySeq.entries()].map(([seq, fs]) => {
    const distinct: Face[] = [];
    for (const f of fs) if (!distinct.some((d) => sig(d) === sig(f))) distinct.push(f);
    return { seq, all: fs, distinct };
  });
  const fixed = groups.filter((g) => g.distinct.length === 1).reduce((a, g) => a + g.distinct[0]!.tail, 0);
  const chosen = new Map<number, Face>();
  for (const g of groups) chosen.set(g.seq, g.distinct.length === 1 ? g.distinct[0]! : g.distinct.find((f) => fixed + f.tail === full)!);
  for (const g of groups) {
    for (const f of g.all) {
      if (f.id === chosen.get(g.seq)!.id) continue;
      await pick(page, f.id);
      await page.getByTestId('n3-discard').click();
    }
  }
  for (const f of chosen.values()) {
    const odd = countOdd(f.holes);
    if (odd.rows.length === 0) continue;
    await pullUp(page, 'patcher');
    await pick(page, f.id);
    await page.locator(`[data-testid="n3-hole"][data-row="${odd.rows[0]}"][data-col="${odd.cols[0]}"]`).click();
    await page.getByTestId('n3-back').click();
  }
  await dropAll(page, 'patcher');
  for (const [seq, f] of chosen) {
    await pick(page, f.id);
    await page.locator(`[data-testid="n3-clip"][data-slot="${seq - 1}"]`).click();
  }
  await pullUp(page, 'decoder');
  await page.getByTestId('n3-send').click();
  await expect(n3(page)).not.toHaveAttribute('data-stage', String(stage));
}

// ─────────────────────────── 第四夜 · B5 ───────────────────────────

const n4 = (page: Page) => page.locator('.s0.n4');

async function setPick(page: Page, d: number): Promise<void> {
  if ((await n4(page).getAttribute('data-pick')) === String(d)) return;
  await page.locator(`[data-testid="n4-outer"][data-digit="${d}"]`).click();
  await expect(n4(page)).toHaveAttribute('data-pick', String(d));
}

/** 转内圈，直到外圈 0、1、9 对着交接本的前三个字；返回拨了几格。 */
async function alignDial(page: Page): Promise<number> {
  const book = await page.locator('[data-testid="n4-book"] [data-glyph]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.glyph ?? ''));
  const facing = async (d: number) => page.locator(`[data-testid="n4-inner"][data-digit="${d}"]`).getAttribute('data-glyph');
  for (let i = 0; i < 10; i++) {
    if ((await facing(0)) === book[0] && (await facing(1)) === book[1] && (await facing(9)) === book[2]) break;
    await page.getByTestId('n4-turn-forward').click();
  }
  expect(await facing(0)).toBe(book[0]);
  return Number(await n4(page).getAttribute('data-ring'));
}

/** 对讲机那一半：对出格数、问、找出回错的那一路拆穿、回 019 的数、听完四句。 */
export async function n4LinkAndListen(page: Page): Promise<void> {
  const r = await alignDial(page);
  let wrong: string | null = null;
  let round = -1;
  for (const n of [5, 7, 2, 8]) {
    round += 1;
    await setPick(page, n);
    await page.getByTestId('n4-ask').click();
    const cells = page.locator(`[data-testid="n4-cell"][data-round="${round}"]`);
    await expect(cells).toHaveCount(2);
    for (const ch of ['ch1', 'ch2']) {
      const digit = await page.locator(`[data-testid="n4-cell"][data-round="${round}"][data-channel="${ch}"]`).getAttribute('data-digit');
      if (digit !== '' && digit !== null && Number(digit) !== (n + r) % 10) wrong = ch;
    }
    if (wrong) break;
  }
  expect(wrong).not.toBeNull();
  await page.locator(`[data-testid="n4-cell"][data-round="${round}"][data-channel="${wrong}"]`).click();
  await page.getByTestId('n4-accuse').click();
  await expect(n4(page)).toHaveAttribute('data-exposed', wrong!);
  const other = wrong === 'ch1' ? 'ch2' : 'ch1';
  const say = page.getByTestId(`n4-ch-${other}`).locator('.n4-ch-say');
  await expect(say).toHaveAttribute('data-kind', 'challenge');
  const m = Number(await say.getAttribute('data-digit'));
  await setPick(page, (m + r) % 10);
  await page.getByTestId('n4-reply').click();
  await expect(n4(page)).toHaveAttribute('data-phase', 'briefing');
  for (let i = 1; i <= 4; i++) await page.getByTestId('n4-listen').click();
  await expect(n4(page)).toHaveAttribute('data-phase', 'wrapUp');
}

export type Handles = { seal: boolean; booth: boolean; stairs: boolean; radio: boolean };

/** 15 句条款各自的意思（玩家读字就懂的那层意思，用例自己写死，不取引擎的判定）。 */
const CLAUSE: Record<string, (h: Handles) => boolean> = {
  'n4.rule.boothOpen': (h) => h.booth,
  'n4.rule.notBothSealStairs': (h) => !(h.seal && h.stairs),
  'n4.rule.eitherSealStairs': (h) => h.seal || h.stairs,
  'n4.rule.sealRadioOff': (h) => !h.seal || !h.radio,
  'n4.rule.noSealRadioOn': (h) => h.seal || h.radio,
  'n4.rule.stairsRadioOn': (h) => !h.stairs || h.radio,
  'n4.rule.radioStairsOpen': (h) => !h.radio || h.stairs,
  'n4.rule.boothShut': (h) => !h.booth,
  'n4.rule.boothLocked': (h) => !h.booth,
  'n4.rule.bothSealStairs': (h) => h.seal && h.stairs,
  'n4.rule.neitherSealStairs': (h) => !h.seal && !h.stairs,
  'n4.rule.sealWithRadio': (h) => h.seal && h.radio,
  'n4.rule.stairsNoRadio': (h) => h.stairs && !h.radio,
  'n4.rule.noSealNoRadio': (h) => !h.seal && !h.radio,
  'n4.rule.radioNoStairs': (h) => !h.stairs && h.radio,
};

const POSITIONS: Handles[] = Array.from({ length: 16 }, (_, m) => ({
  seal: (m & 1) !== 0,
  booth: (m & 2) !== 0,
  stairs: (m & 4) !== 0,
  radio: (m & 8) !== 0,
}));

/** 把页上印的一句字对回条款（当前语言与皮肤下的印法）。 */
export function readClause(text: string, locale: Locale, skin: Skin): (h: Handles) => boolean {
  const key = Object.keys(CLAUSE).find((k) => resolveText(k as TextKey, { locale, skin }).trim() === text.trim());
  expect(key, `第 5 页上这一句对不上任何条款：${text}`).toBeDefined();
  return CLAUSE[key!]!;
}

/** 八行里划掉哪两行，剩下的才能同时做到（隔音门开着）：唯一一对，两种拉法。 */
export function reasonPage5(lines: string[], locale: Locale, skin: Skin): { pair: [number, number]; ways: Handles[] } {
  const rules = lines.map((t) => readClause(t, locale, skin));
  const found: { pair: [number, number]; ways: Handles[] }[] = [];
  for (let a = 0; a < rules.length; a++)
    for (let b = a + 1; b < rules.length; b++) {
      const rest = rules.filter((_, i) => i !== a && i !== b);
      const ways = POSITIONS.filter((h) => h.booth && rest.every((f) => f(h)));
      if (ways.length) found.push({ pair: [a, b], ways });
    }
  expect(found).toHaveLength(1);
  return found[0]!;
}

/** 翻到第 5 页，读八行，红笔划掉两行；手机上读完合上抽屉。 */
export async function n4ReadPage5(page: Page, locale: Locale, skin: Skin, narrow: boolean): Promise<{ ways: Handles[] }> {
  await page.getByTestId('n4-panel-book').click();
  await expect(page.getByTestId('rb-rules')).toHaveAttribute('data-live', 'true');
  const lines = (await page.locator('[data-testid="rb-rules"] button.rb-rule-text').allInnerTexts()).map((x) => x.trim());
  expect(lines).toHaveLength(8);
  const out = reasonPage5(lines, locale, skin);
  for (const i of out.pair) await page.locator(`[data-testid="rb-rules"] button.rb-rule-text[data-line="${i}"]`).click();
  if (narrow && (await page.getByTestId('rulebook').getAttribute('data-open')) === 'true') await page.keyboard.press('Escape');
  if (narrow) await expect(page.getByTestId('rulebook')).toHaveAttribute('data-open', 'false');
  return { ways: out.ways };
}

export async function n4SetHandles(page: Page, target: Handles): Promise<void> {
  for (const h of ['seal', 'booth', 'stairs', 'radio'] as const) {
    const handle = page.locator(`[data-testid="n4-handle"][data-handle="${h}"]`);
    if ((await handle.getAttribute('data-on')) !== String(target[h])) await handle.click();
    await expect(handle).toHaveAttribute('data-on', String(target[h]));
  }
}

/** 「执行」带护盖：第 1 下掀开，第 2 下才按。 */
export async function n4Execute(page: Page): Promise<void> {
  await page.getByTestId('n4-execute').click();
  await expect(page.getByTestId('n4-execute')).toHaveAttribute('data-armed', 'true');
  await page.getByTestId('n4-execute').click();
}

// ─────────────────────────── 通用 ───────────────────────────

/** 进层：过简报（B4 还有 Demo），等本层开表。 */
export async function enterFloor(page: Page, cls: 'n1' | 'n2' | 'n3' | 'n4'): Promise<void> {
  if (cls === 'n1') await page.getByTestId('valve').waitFor();
  else await page.locator(`.s0.${cls}`).waitFor();
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').first().waitFor();
  await page.waitForTimeout(450);
}

/** 等盖章落定（stamp-in 0.32 秒）后返回；`rewound` 等倒带回来。 */
export async function waitStamp(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="ending"][data-phase="stamp"]')).toBeVisible();
  await page.waitForTimeout(450);
}

export async function waitRewound(page: Page): Promise<void> {
  await expect(page.locator('.s0[data-booted]').first()).not.toHaveAttribute('data-ending', /BE-/, { timeout: 8000 });
  await expect(page.getByTestId('ending')).toBeHidden({ timeout: 8000 });
}
