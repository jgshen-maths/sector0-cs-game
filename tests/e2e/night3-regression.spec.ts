/**
 * WO-20 · 第三夜封版整夜回归（两种语言 × 两种皮肤都完整交一遍班）：
 * ① 中文：存档里交过 B2、B3 → 大厅 B4「可接班」→ 坐电梯下 B4 → 深夜值班撞一次 #BE-18 → 理完第一份 →
 *    第二份理到一半（手上一张、夹子里一张、修孔台拉着）拨到科技馆，现场逐项不变 → 盖章演出中拨杆不响应 →
 *    科技馆下交班 → 交班卡与复盘档案（档案柜在册含 #BE-18）→ 回电梯厅：B4 盖章、B5 正在布展、存档记住 →
 *    再下 B4：档案柜开局就有 #BE-18，再撞一次写「已在柜中」。
 * ② 英文：`?lang=en&skin=museum` 从大厅下 B4 → 中途拨回深夜值班，纸条随语言来回重画（WO-19 意见 1）→
 *    交班、复盘档案 → 全程 0 汉字、0 术语 → 回电梯厅 B4 交班、存档氛围改为深夜值班。
 * 另验 390 下铅笔勾不压段头（WO-18 意见 1）。判断只看屏幕上印着的东西（段头、孔格、段尾），不偷看引擎。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-20';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });
const SAVE_KEY = 'sector0.save.v1';
const SAVE_B3_CLEARED = JSON.stringify({
  version: 1,
  skin: null,
  muted: false,
  nights: {
    'night-1': { cleared: true, bestMs: 431_000, collected: ['BE-01'] },
    'night-2': { cleared: true, bestMs: 300_000, collected: ['BE-11'] },
  },
});

const BANNED_ZH = /二进制|逻辑门|真值表|布尔|比特|算法|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|字节/;
const BANNED_EN =
  /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|packet|checksum|parity|deadlock|schedul|priority|protocol|byte/i;
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3400-\u9fff]/;

interface Overflow {
  step: string;
  scrollWidth: number;
  clientWidth: number;
  offenders: string[];
}

const report: { project: string; consoleErrors: string[]; overflow: Overflow[]; screenshots: string[]; endings: string[] } = {
  project: '',
  consoleErrors: [],
  overflow: [],
  screenshots: [],
  endings: [],
};

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-night3-regression-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

async function expectNoOverflow(page: Page, step: string): Promise<void> {
  const m = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const offenders: string[] = [];
    for (const node of Array.from(document.querySelectorAll('body *'))) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 0.5 || r.left < -0.5) {
        const cls = node.getAttribute('class') ?? '';
        offenders.push(`${node.tagName.toLowerCase()}.${cls} [${Math.round(r.left)}, ${Math.round(r.right)}]`);
      }
    }
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: vw, offenders: offenders.slice(0, 10) };
  });
  report.overflow.push({ step, ...m });
  expect(m.scrollWidth, `${step}: scrollWidth`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.offenders, `${step}: 越界元素`).toEqual([]);
}

async function shot(page: Page, width: number, name: string, fullPage = false): Promise<void> {
  const file = join(OUT, `${width}-n3x-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief') // 复盘档案允许术语
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
}

async function expectClean(page: Page, locale: 'zh-CN' | 'en', skin: 'night-shift' | 'museum'): Promise<void> {
  const text = await visibleText(page);
  if (locale === 'en') {
    const bare = text.replaceAll('中文', '');
    expect(bare.match(CJK)?.[0] ?? null, `英文态漏了中文：${bare.slice(0, 500)}`).toBeNull();
    expect(BANNED_EN.test(bare), `出现术语：${bare.slice(0, 400)}`).toBe(false);
    if (skin === 'museum') {
      const scrubbed = bare.replaceAll('Night Shift', '');
      expect(scrubbed.match(NIGHT_ONLY_EN)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
    }
    return;
  }
  expect(BANNED_ZH.test(text), `出现术语：${text.slice(0, 400)}`).toBe(false);
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '');
    expect(scrubbed.match(NIGHT_ONLY)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

const lever = (page: Page, machine: string, lane?: string, up?: boolean) =>
  page.locator(
    `[data-testid="n3-lever"][data-machine="${machine}"]${lane ? `[data-lane="${lane}"]` : ''}${up === undefined ? '' : `[data-up="${up}"]`}`,
  );

/** 把一台机器那一排杆子拉齐。 */
async function pullUp(page: Page, machine: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const down = lever(page, machine, undefined, false);
    if ((await down.count()) === 0) return;
    await down.first().click();
  }
}

async function dropAll(page: Page, machine: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const up = lever(page, machine, undefined, true);
    if ((await up.count()) === 0) return;
    await up.first().click();
  }
}

/** 拉齐收报机，等电报机不响（收报机收完自己放下）。 */
async function receiveAll(page: Page): Promise<void> {
  const root = page.locator('.s0.n3');
  if ((await root.getAttribute('data-ringing')) !== 'true') return;
  await pullUp(page, 'receiver');
  await expect(root).toHaveAttribute('data-ringing', 'false', { timeout: 20_000 });
}

async function waitEnding(page: Page, id: string): Promise<void> {
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-ending', id);
  await expect(page.getByTestId('ending')).toHaveAttribute('data-phase', 'stamp');
  await page.waitForTimeout(450); // 等盖章「啪」地落下（stamp-in 0.32 秒放大缩回）再量越界
  report.endings.push(id);
}

async function waitRewound(page: Page): Promise<void> {
  await expect(page.locator('.s0.n3')).not.toHaveAttribute('data-ending', /.+/, { timeout: 6000 });
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-status', 'working');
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

/** 数横的、数竖的（玩家看着孔格数）。 */
function countOdd(holes: string): { rows: number[]; cols: number[]; total: number } {
  const rows: number[] = [];
  const cols: number[] = [];
  let total = 0;
  for (let r = 0; r < 5; r++) {
    let n = 0;
    for (let c = 0; c < 6; c++) if (holes[r * 6 + c] === '1') n++;
    total += n;
    if (n % 2) rows.push(r);
  }
  for (let c = 0; c < 6; c++) {
    let n = 0;
    for (let r = 0; r < 5; r++) if (holes[r * 6 + c] === '1') n++;
    if (n % 2) cols.push(c);
  }
  return { rows, cols, total };
}

const sig = (f: Face) => `${f.seq}|${f.tail}|${f.holes}`;

async function pick(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="n3-tray"] [data-testid="n3-strip"][data-id="${id}"]`).click();
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-picked', id);
}

/** 只读纸带上印着的东西理一份：撕重复、补缺段、认真段、修孔、按段号夹上、送译。 */
async function workTelegram(page: Page): Promise<void> {
  const root = page.locator('.s0.n3');
  const stage = Number(await root.getAttribute('data-stage'));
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
  await expect(root).not.toHaveAttribute('data-stage', String(stage));
}


async function openWall(page: Page): Promise<void> {
  await page.getByTestId('n3-archive').click();
  await expect(page.getByTestId('wall')).toBeVisible();
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-layer', 'wall');
  await page.waitForTimeout(350); // 抽屉拉开的动画（0.22 秒）走完再截图
}

async function closeWall(page: Page): Promise<void> {
  await page.getByTestId('wall-close').click();
  await expect(page.getByTestId('wall')).toBeHidden();
}

async function openDebrief(page: Page): Promise<void> {
  await page.getByTestId('printer-slip').click();
  await expect(page.getByTestId('debrief')).toBeVisible();
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-layer', 'debrief');
  await page.waitForTimeout(5000); // 逐行打印完（每行 0.09 秒，#03 约 40 行）
}


async function readSave(page: Page): Promise<Record<string, any>> {
  return JSON.parse((await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)) ?? '{}');
}

/** 从大厅出发：写好「交过 B2、B3」的存档，B4 亮「可接班」。 */
async function hallWithB3Cleared(page: Page, query: string): Promise<void> {
  await page.goto(`/${query}`);
  await page.getByTestId('hall').waitFor();
  await page.evaluate(([key, value]) => window.localStorage.setItem(key!, value!), [SAVE_KEY, SAVE_B3_CLEARED]);
  await page.reload();
  await page.getByTestId('hall').waitFor();
}

async function bootB4(page: Page): Promise<void> {
  await page.locator('.s0.n3').waitFor();
  await passBriefing(page);
  await page.locator('.s0.n3[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
}

/** 现场快照：托盘、夹子、手上、每根杆子、电网、第几份。拨氛围前后必须逐项相同。 */
async function scene(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.s0.n3')!;
    const q = (sel: string) => Array.from(document.querySelectorAll<HTMLElement>(sel));
    return {
      stage: root.dataset.stage,
      status: root.dataset.status,
      picked: root.dataset.picked ?? '',
      tray: q('[data-testid="n3-tray"] [data-testid="n3-strip"]').map((n) => n.dataset.id),
      clips: q('[data-testid="n3-clip"]').map((n) => n.dataset.id ?? '-'),
      levers: q('[data-testid="n3-lever"]').map((n) => `${n.dataset.machine}:${n.dataset.lane}:${n.dataset.up}`),
      breaker: document.querySelector<HTMLElement>('[data-testid="n3-breaker"]')?.dataset.used,
      archive: q('[data-testid="n3-archive"] .lit').length,
      printouts: q('[data-testid="n3-log"] li[data-telegram]').length,
    };
  });
}

test('中文整夜：大厅下 B4 → 深夜值班出事 → 理到一半拨到科技馆（现场不变）→ 科技馆交班 → 复盘档案 → 回电梯厅 → 再下 B4 档案柜还在', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n3');

  await hallWithB3Cleared(page, '');
  const b4 = page.getByTestId('floor-3');
  await expect(b4).toHaveAttribute('data-status', 'open');
  await expect(b4).toHaveAttribute('data-enter', 'true');
  await expect(b4.locator('.floor-state')).toHaveText('可接班');
  await expect(page.getByTestId('floor-4')).toHaveAttribute('data-status', 'locked');
  await expectNoOverflow(page, 'hall-b4-open');
  await shot(page, width, '01-hall-b4-open', true);

  // 坐电梯下 B4
  await b4.click();
  await bootB4(page);
  expect(new URL(page.url()).searchParams.get('night')).toBe('3');
  await expect(root).toHaveAttribute('data-skin', 'night-shift');
  await expect(page.getByTestId('n3-archive')).toContainText('0/6');
  const sw = page.getByTestId('skin-switch');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(sw).toHaveAttribute('aria-disabled', 'false');
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'b4-night-shift');
  await shot(page, width, '02-b4-night-shift');

  // #BE-18：掀开护盖、按下电键（新档案入柜）
  await page.getByTestId('n3-key-cover').click();
  await page.getByTestId('n3-key').click();
  await waitEnding(page, 'BE-18');
  await expect(page.locator('.ending-filed')).toHaveAttribute('data-filed', 'new');
  await waitRewound(page);
  await expect(page.getByTestId('n3-archive')).toContainText('1/6');
  // 出事就入柜：还没交班，存档里已经有这一格
  let saved = await readSave(page);
  expect(saved.nights['night-3'].collected).toEqual(['BE-18']);
  expect(saved.nights['night-3'].cleared).toBe(false);

  // 理完第一份
  await workTelegram(page);
  await expect(root).toHaveAttribute('data-stage', '1');

  // 第二份理到一半：夹子里一张、手上一张、修孔台拉着
  await receiveAll(page);
  const segs = (await trayFaces(page)).filter((f) => f.kind === 'segment' && f.telegram === 2);
  await pick(page, segs[0]!.id);
  await page.locator(`[data-testid="n3-clip"][data-slot="${segs[0]!.seq - 1}"]`).click();
  await pullUp(page, 'patcher');
  await pick(page, segs[1]!.id);
  const before = await scene(page);
  expect(before.picked).toBe(segs[1]!.id);
  await shot(page, width, '03-mid-night-shift');

  // 拨到科技馆：现场逐项不变，地址栏同步，纸条第三夜科技馆措辞
  await sw.click();
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  expect(new URL(page.url()).searchParams.get('skin')).toBe('museum');
  await expect(page.getByTestId('skin-note')).toContainText('小筐、拼图桌和拉杆都还在');
  expect(await scene(page)).toEqual(before);
  await expectClean(page, 'zh-CN', 'museum');
  await page.waitForTimeout(450); // 纸条滑入、换台闪动走完再量、再截图
  await expectNoOverflow(page, 'mid-museum');
  await shot(page, width, '04-mid-museum');

  // 盖章演出中拨杆不响应（同一个结局再撞一次：已在柜中）
  await page.keyboard.press('Escape'); // 放下手上那张
  await page.getByTestId('n3-key-cover').click();
  await page.getByTestId('n3-key').click();
  await waitEnding(page, 'BE-18');
  await expect(page.locator('.ending-filed')).toHaveAttribute('data-filed', 'again');
  await expect(sw).toHaveAttribute('aria-disabled', 'true');
  await sw.dispatchEvent('click');
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await shot(page, width, '05-museum-stamp');
  await waitRewound(page);
  await expect(page.getByTestId('n3-archive')).toContainText('1/6');

  // 夹子里那张拿回托盘，接着在科技馆下理完第二、三份
  await page.locator(`[data-testid="n3-clip"][data-slot="${segs[0]!.seq - 1}"]`).click();
  await page.getByTestId('n3-lift').click();
  await dropAll(page, 'patcher');
  await workTelegram(page);
  await workTelegram(page);
  await expect(root).toHaveAttribute('data-status', 'cleared');

  // 交班卡（科技馆）与打印机
  await expect(page.getByTestId('n3-last-note')).toContainText('你一下都没按。', { timeout: 5000 });
  await expect(page.getByTestId('printer-slip')).toBeVisible({ timeout: 6000 });
  await expectClean(page, 'zh-CN', 'museum');
  await expectNoOverflow(page, 'museum-show');
  await shot(page, width, '06-museum-show', true);
  saved = await readSave(page);
  expect(saved.nights['night-3'].cleared).toBe(true);
  expect(saved.nights['night-3'].bestMs).toBeGreaterThan(0);

  // 复盘档案 #03：档案柜在册只有 #BE-18（存档里来的）
  await openDebrief(page);
  const sheet = page.getByTestId('debrief');
  await expect(sheet.locator('[data-part]')).toHaveCount(8);
  await expect(sheet.locator('.debrief-lesson')).toHaveCount(1);
  await expect(sheet.locator('.debrief-next')).toHaveText('第四夜《对讲机里的伙伴》 · 等你来值守');
  await expectNoOverflow(page, 'museum-debrief');
  await shot(page, width, '07-museum-debrief');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  // 回电梯厅：B4 盖「已完成」，B5 正在布展；存档记住交班、档案与最后拨到的氛围
  await page.getByTestId('exit').click();
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('hall')).toHaveAttribute('data-skin', 'museum');
  await expect(page.getByTestId('floor-3')).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('floor-3').locator('.floor-state')).toContainText('已完成 · 最快');
  await expect(page.getByTestId('floor-3').locator('.floor-stamp')).toBeVisible();
  await expect(page.getByTestId('floor-4')).toHaveAttribute('data-status', 'building');
  await page.getByTestId('floor-4').click();
  await expect(page.getByTestId('lift-status')).toContainText('正在布展');
  saved = await readSave(page);
  expect(saved.skin).toBe('museum');
  expect(saved.nights['night-3']).toMatchObject({ cleared: true, collected: ['BE-18'] });
  await expect(page.locator('.tally-text')).toContainText('3/24');
  await expectNoOverflow(page, 'hall-b4-cleared');
  await shot(page, width, '08-hall-b4-cleared', true);

  // 再下 B4：新的一局，档案柜开局就有 #BE-18
  await page.getByTestId('floor-3').click();
  await bootB4(page);
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(root).toHaveAttribute('data-stage', '0');
  await expect(root).toHaveAttribute('data-status', 'working');
  await expect(page.getByTestId('n3-archive')).toContainText('1/6');
  await openWall(page);
  await expect(page.locator('[data-testid="wall"] .wall-card[data-filed="true"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="wall"] .wall-card[data-ending="BE-18"]')).toHaveAttribute('data-filed', 'true');
  await expectNoOverflow(page, 'replay-wall');
  await shot(page, width, '09-replay-wall');
  await closeWall(page);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('英文整夜：科技馆开局下 B4 → 中途拨回深夜值班（纸条随语言重画）→ 交班 → 复盘档案 → 回电梯厅', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n3');

  await hallWithB3Cleared(page, '?lang=en&skin=museum');
  const b4 = page.getByTestId('floor-3');
  await expect(b4).toHaveAttribute('data-status', 'open');
  await expect(b4.locator('.floor-state')).toHaveText('Ready to go');
  await b4.click();
  await bootB4(page);
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(root).toHaveAttribute('data-locale', 'en');
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'en-museum-boot');
  await shot(page, width, '10-en-museum-boot');

  // 铅笔：记两张，390 下勾打在纸带外沿、不压段头（WO-18 意见 1）
  await receiveAll(page);
  await page.getByTestId('n3-pencil-toggle').click();
  const faces = (await trayFaces(page)).filter((f) => f.kind === 'segment');
  for (const f of faces.slice(0, 2)) await page.locator(`[data-testid="n3-tray"] [data-testid="n3-strip"][data-id="${f.id}"]`).click();
  const overlap = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('.n3-tick')).map((tick) => {
      const head = tick.parentElement?.querySelector<HTMLElement>('.n3-strip-head');
      if (!head) return true;
      // 量的是段头真正的字（每一行文字的框），不是段头整块
      const range = document.createRange();
      range.selectNodeContents(head);
      const a = tick.getBoundingClientRect();
      return Array.from(range.getClientRects()).some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
    }),
  );
  expect(overlap.length).toBe(2);
  expect(overlap).toEqual([false, false]);
  await expectNoOverflow(page, 'en-pencil-ticks');
  await shot(page, width, '11-en-pencil-ticks');
  await page.getByTestId('n3-pencil-erase').click();
  await page.keyboard.press('Escape'); // 放下铅笔

  await workTelegram(page);

  // 拨回深夜值班；纸条开着时切中文、再切回英文，纸条跟着换语言
  const before = await scene(page);
  await page.getByTestId('skin-switch').click();
  await expect(root).toHaveAttribute('data-skin', 'night-shift');
  const note = page.getByTestId('skin-note');
  await expect(note).toHaveText('Switched to "Night Shift" · the tray, the splicing board and the levers stay as they were');
  await page.getByTestId('lang-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'zh-CN');
  await expect(note).toHaveText('已切换至「深夜值班」· 托盘、拼接台与拉杆原样保留');
  await page.getByTestId('lang-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'en');
  await expect(note).toContainText('stay as they were');
  expect(await scene(page)).toEqual(before);
  await expectClean(page, 'en', 'night-shift');
  await page.waitForTimeout(450); // 纸条滑入、换台闪动走完再量、再截图
  await expectNoOverflow(page, 'en-switched');
  await shot(page, width, '12-en-switched');

  await workTelegram(page);
  await workTelegram(page);
  await expect(root).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('n3-last-note')).toContainText('You did not send back a single word.', { timeout: 5000 });
  await expect(page.getByTestId('printer-slip')).toBeVisible({ timeout: 6000 });
  await expectClean(page, 'en', 'night-shift');
  await expectNoOverflow(page, 'en-show');
  await shot(page, width, '13-en-show', true);

  await openDebrief(page);
  const sheet = page.getByTestId('debrief');
  await expect(sheet.locator('.debrief-title')).toHaveText('Incident Review File #03');
  await expect(sheet.locator('.debrief-lesson')).toHaveCount(0);
  expect((await sheet.innerText()).match(CJK)?.[0] ?? null).toBeNull();
  await expectNoOverflow(page, 'en-debrief');
  await shot(page, width, '14-en-debrief');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  await page.getByTestId('exit').click();
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('hall')).toHaveAttribute('data-skin', 'night-shift');
  await expect(page.getByTestId('floor-3')).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('floor-3').locator('.floor-state')).toContainText('Shift handed over · best');
  await expect(page.getByTestId('floor-4')).toHaveAttribute('data-status', 'building');
  await page.getByTestId('floor-4').click();
  await expect(page.getByTestId('lift-status')).toContainText('wiring under repair');
  const hallText = (await page.getByTestId('hall').innerText()).replaceAll('中文', '');
  expect(hallText.match(CJK)?.[0] ?? null, hallText.slice(0, 300)).toBeNull();
  const saved = await readSave(page);
  expect(saved.skin).toBe('night-shift');
  expect(saved.nights['night-3'].cleared).toBe(true);
  await expectNoOverflow(page, 'en-hall-b4-cleared');
  await shot(page, width, '15-en-hall-b4-cleared', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
