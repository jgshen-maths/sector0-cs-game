/**
 * WO-13 · 第二夜封版：Playwright 双端整夜通关回归（两种皮肤 × 两种语言）。
 *
 * ① 中文：存档里交过 B2 → 大厅 B3 亮「可接班」→ 坐电梯下 B3（深夜值班）→ 出一次事、盖章时氛围拨杆不响应
 *    → 读数挂着时拨到科技馆：灯阵、钳位、读数、封存记录逐项不变，地址栏与纸条同步 → 档案柜打开时拨杆不响应
 *    → 在科技馆下一路收到 1 台交班 → 展柜门、胸牌、复盘档案 → 回电梯厅：B3 盖章、存档记住科技馆。
 * ② 英文：`?lang=en&skin=museum` 开局 → 中途拨回深夜值班 → 交班、柜门、工牌、复盘档案 → 0 汉字、0 术语。
 *
 * 判断只看屏幕上能看到的东西（读数描框落进哪一行封存记录），不偷看引擎。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-13';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const SAVE_KEY = 'sector0.save.v1';
const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
const BANNED_ZH = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|二分/;
const BANNED_EN = /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|logarithm|\bnode\b|\binput\b|\boutput\b|\bcode\b/i;
const RENAMED = /\bXOR\b|万能件|反相件|串联件|并联件|universal part|inverter part/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;

interface Overflow {
  step: string;
  scrollWidth: number;
  clientWidth: number;
  offenders: string[];
}

const report: { project: string; consoleErrors: string[]; overflow: Overflow[]; screenshots: string[]; probes: number[] } = {
  project: '',
  consoleErrors: [],
  overflow: [],
  screenshots: [],
  probes: [],
};

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-night2-regression-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
  const file = join(OUT, `${width}-n2r-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

/** `.s0` 里看得到的字（复盘档案除外，它允许术语）。 */
async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
}

async function expectChinese(page: Page, skin: 'night-shift' | 'museum'): Promise<void> {
  const text = await visibleText(page);
  expect(BANNED_ZH.test(text) || RENAMED.test(text), `出现术语：${text.slice(0, 400)}`).toBe(false);
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '');
    expect(scrubbed.match(NIGHT_ONLY_ZH)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

async function expectEnglish(page: Page, skin: 'night-shift' | 'museum'): Promise<void> {
  const text = (await visibleText(page)).replaceAll('中文', '');
  expect(text.match(CJK)?.[0] ?? null, `英文态漏了中文：${text.slice(0, 600)}`).toBeNull();
  expect(BANNED_EN.test(text) || RENAMED.test(text), `出现术语：${text.slice(0, 400)}`).toBe(false);
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('Night Shift', '');
    expect(scrubbed.match(NIGHT_ONLY_EN)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

async function readSave(page: Page): Promise<Record<string, any>> {
  return JSON.parse((await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)) ?? '{}');
}

async function waitBooted(page: Page): Promise<void> {
  await passBriefing(page);
  await page.locator('.s0.n2[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
  await skipSelfTest(page); // WO-14：整夜回归从 1024 台正式巡检开始
}

async function lohi(page: Page): Promise<[number, number]> {
  const root = page.locator('.s0.n2');
  return [Number(await root.getAttribute('data-lo')), Number(await root.getAttribute('data-hi'))];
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

async function readingRange(page: Page): Promise<{ from: number; to: number; verdict: string }> {
  const r = page.getByTestId('n2-reading');
  return {
    from: Number(await r.getAttribute('data-from')),
    to: Number(await r.getAttribute('data-to')),
    verdict: (await r.getAttribute('data-verdict')) ?? '',
  };
}

async function rowUnderFrame(page: Page): Promise<number | null> {
  const { from, to } = await readingRange(page);
  const rows = await page
    .getByTestId('n2-row')
    .evaluateAll((els) => els.map((e) => [Number((e as HTMLElement).dataset.from), Number((e as HTMLElement).dataset.to)]));
  const i = rows.findIndex(([a, b]) => from <= b! && a! <= to);
  return i < 0 ? null : i;
}

/** 读数挂着时，照屏幕处理掉它：描框落进封存记录就举证驳回，否则封正常的那一段。 */
async function settleReading(page: Page): Promise<void> {
  const row = await rowUnderFrame(page);
  if (row === null) {
    const { verdict } = await readingRange(page);
    await page.getByTestId(verdict === 'hot' ? 'n2-seal-right' : 'n2-seal-left').click();
    await expect(page.getByTestId('n2-reading')).not.toHaveAttribute('data-verdict', /.+/);
    return;
  }
  await page.getByTestId('n2-row').nth(row).click();
  await page.getByTestId('n2-present').click();
  await expect(page.getByTestId('n2-overrule')).toBeVisible();
}

async function solveToOne(page: Page): Promise<void> {
  for (let guard = 0; guard < 20; guard++) {
    const [lo, hi] = await lohi(page);
    if (lo === hi) return;
    await probeEven(page);
    await settleReading(page);
  }
}

async function waitRewind(page: Page): Promise<void> {
  await expect(page.getByTestId('ending')).toBeHidden({ timeout: 7000 });
  await expect(page.locator('.s0.n2')).not.toHaveAttribute('data-ending', /.+/);
}

/** 现场快照：只读屏幕上的东西。拨氛围前后必须逐项相同。 */
async function scene(page: Page): Promise<Record<string, unknown>> {
  const root = page.locator('.s0.n2');
  return {
    lo: await root.getAttribute('data-lo'),
    hi: await root.getAttribute('data-hi'),
    probes: await root.getAttribute('data-probes'),
    status: await root.getAttribute('data-status'),
    clamp: await page.getByTestId('n2-clamp').inputValue(),
    reading: await readingRange(page),
    rows: await page.getByTestId('n2-row').evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.from}-${(e as HTMLElement).dataset.to}`)),
    struck: await page.locator('.n2-struck').count(),
    sealedCells: await page.locator('.n2-cell.sealed').count(),
    framedCells: await page.locator('.n2-cell.f').count(),
    archive: await page.locator('.n2-archive .archive-lamps i.lit').count(),
  };
}

const SAVE_B2_CLEARED = JSON.stringify({
  version: 1,
  skin: null,
  muted: false,
  nights: { 'night-1': { cleared: true, bestMs: 431_000, collected: ['BE-01'] } },
});


/** WO-14：开机后先是 8 台试手校准，点「老值班员跳过自检」进 1024 台正式巡检。 */
async function skipSelfTest(page: Page): Promise<void> {
  await page.getByTestId('n2-cal-skip').click();
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-phase', 'patrol');
}

/** WO-14：拔电源有真护盖——第 1 下掀开，第 2 下才拔。 */
async function pullPlug(page: Page): Promise<void> {
  const plug = page.getByTestId('n2-plug');
  await plug.click();
  await expect(plug).toHaveAttribute('data-cover', 'open');
  await plug.click();
}

test('中文整夜：大厅下 B3 → 深夜值班出事 → 读数挂着拨到科技馆（现场不变）→ 科技馆交班 → 复盘档案 → 回电梯厅', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n2');

  // 交过 B2 的存档：B3 亮「可接班」
  await page.goto('/');
  await page.getByTestId('hall').waitFor();
  await page.evaluate(([key, value]) => window.localStorage.setItem(key!, value!), [SAVE_KEY, SAVE_B2_CLEARED]);
  await page.reload();
  await page.getByTestId('hall').waitFor();
  const b3 = page.getByTestId('floor-2');
  await expect(b3).toHaveAttribute('data-status', 'open');
  await expect(b3).toHaveAttribute('data-enter', 'true');
  await expect(b3.locator('.floor-state')).toHaveText('可接班');
  await expect(page.getByTestId('floor-3')).toHaveAttribute('data-status', 'locked');
  await expectChinese(page, 'night-shift');
  await expectNoOverflow(page, 'hall-b3-open');
  await shot(page, width, '01-hall-b3-open', true);

  // 坐电梯下 B3
  await b3.click();
  await root.waitFor();
  expect(new URL(page.url()).searchParams.get('night')).toBe('2');
  await waitBooted(page);
  await expect(root).toHaveAttribute('data-skin', 'night-shift');
  await expect(page.locator('.plate-name')).toHaveText('0号地下机房 · B3 机柜间');
  const sw = page.getByTestId('skin-switch');
  await expect(sw).toBeVisible();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(sw).toHaveAttribute('aria-disabled', 'false');
  await expect(sw).toContainText('深夜值班');
  await expect(sw).toContainText('科技馆断电夜');
  await expectChinese(page, 'night-shift');
  await expectNoOverflow(page, 'b3-night-shift');
  await shot(page, width, '02-b3-night-shift');

  // 出一次事：盖章演出中拨杆不响应
  await pullPlug(page);
  await expect(root).toHaveAttribute('data-ending', 'BE-11');
  await expect(sw).toHaveAttribute('aria-disabled', 'true');
  await sw.dispatchEvent('click'); // aria-disabled 的按钮 Playwright 不肯点，直接派发一次点击：确实不响应
  await expect(root).toHaveAttribute('data-skin', 'night-shift');
  await expect(page.getByTestId('skin-note')).toBeHidden();
  await waitRewind(page);
  await expect(sw).toHaveAttribute('aria-disabled', 'false');

  // 先收两段，再下一钳让读数挂着
  await probeEven(page);
  await settleReading(page);
  await probeEven(page);
  await settleReading(page);
  await probeEven(page);
  const before = await scene(page);
  expect(before.reading).toMatchObject({ verdict: /^(hot|normal)$/ });

  // 拨到科技馆：现场逐项不变，只换措辞与材质
  await sw.click();
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  const note = page.getByTestId('skin-note');
  await expect(note).toBeVisible();
  await expect(note).toHaveText('换好啦：科技馆断电夜。关掉的灯和封箱记录都还在。');
  expect(new URL(page.url()).searchParams.get('skin')).toBe('museum');
  expect(await scene(page)).toEqual(before);
  await expect(page.locator('.plate-name')).toHaveText('科技馆 · 地下三层展柜库房');
  await expect(page.locator('.n2-log-title')).toHaveText('封箱记录');
  await expect(page.getByTestId('n2-archive')).toContainText('地下三层');
  await expectChinese(page, 'museum');
  await expectNoOverflow(page, 'switched-museum');
  await shot(page, width, '03-switched-museum', true);
  expect((await readSave(page)).skin).toBe('museum'); // 亲手拨的才写进存档

  // 档案柜打开时拨杆不响应
  await page.getByTestId('n2-archive').click();
  await expect(page.getByTestId('wall')).toBeVisible();
  await expect(sw).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('.wall-title')).toContainText('地下三层');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wall')).toBeHidden();
  await expect(sw).toHaveAttribute('aria-disabled', 'false');

  // 在科技馆下把这一钳处理完，一路收到 1 台
  await settleReading(page);
  await solveToOne(page);
  const probes = Number(await root.getAttribute('data-probes'));
  report.probes.push(probes);
  expect(probes).toBeLessThanOrEqual(10);
  await expect(page.getByTestId('n2-lit')).toContainText('只剩');
  await pullPlug(page);
  await expect(root).toHaveAttribute('data-status', 'cleared');
  await expect(page.locator('.n2-cell.sealed')).toHaveCount(1024);
  await expect(page.getByTestId('n2-cleared')).toHaveText('最后一盏灯熄了，库房里的风扇也停了下来。');

  // 展柜门自己弹开 → 胸牌
  const ghost = (await lohi(page))[0];
  const cabinet = page.getByTestId('n2-cabinet');
  await expect(cabinet).toBeVisible({ timeout: 4000 });
  await expect(cabinet).toContainText(`第 ${ghost} 个展柜的门自己弹开了`);
  await page.getByTestId('n2-badge').click();
  await expect(cabinet).toContainText('我在地下四层');
  await expectChinese(page, 'museum');
  await cabinet.scrollIntoViewIfNeeded();
  await page.waitForTimeout(450);
  await expectNoOverflow(page, 'cabinet-museum');
  await shot(page, width, '04-cabinet-museum');

  // 打印机 → 复盘档案（层开着时拨杆不响应）
  const slip = page.getByTestId('printer-slip');
  await expect(slip).toBeVisible({ timeout: 4000 });
  await slip.click();
  const debrief = page.getByTestId('debrief');
  await expect(debrief).toBeVisible();
  await expect(sw).toHaveAttribute('aria-disabled', 'true');
  await expect(debrief.locator('.debrief-part[data-part]')).toHaveCount(6);
  await expect(debrief.getByTestId('debrief-trail').locator('.debrief-step').first()).toHaveText('1024');
  await expect(debrief.getByTestId('debrief-trail').locator('.debrief-step').last()).toHaveText('1');
  await expect(debrief).toContainText('#BE-11');
  await page.waitForTimeout(4500); // 逐行打印完
  await expectNoOverflow(page, 'debrief-museum');
  await shot(page, width, '05-debrief-museum');
  await debrief.locator('.debrief-close').first().click();
  await expect(debrief).toBeHidden();

  // 交班后拨回深夜值班：柜门卡跟着换措辞
  await sw.click();
  await expect(root).toHaveAttribute('data-skin', 'night-shift');
  await expect(page.getByTestId('skin-note')).toHaveText('已切换至「深夜值班」· 灯阵、读数与封存记录原样保留');
  await expect(cabinet).toContainText(`第 ${ghost} 台的柜门自己弹开了`);
  await expect(cabinet).toContainText('我在 B4');
  await expect(page.getByTestId('n2-badge')).toHaveAttribute('data-flipped', 'true');
  await expectChinese(page, 'night-shift');
  await cabinet.scrollIntoViewIfNeeded();
  await expectNoOverflow(page, 'cabinet-night-shift');
  await shot(page, width, '06-cabinet-night-shift');

  // 回电梯厅：B3 盖章，存档记住交班与最后拨到的氛围
  await page.getByTestId('exit').click();
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('hall')).toHaveAttribute('data-skin', 'night-shift');
  await expect(page.getByTestId('floor-2')).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('floor-2').locator('.floor-state')).toContainText('已交班 · 最快');
  await expect(page.getByTestId('floor-3')).toHaveAttribute('data-status', 'open'); // WO-20 第三夜封版：交完 B3 即可下 B4
  const saved = await readSave(page);
  expect(saved.skin).toBe('night-shift');
  expect(saved.nights['night-2'].cleared).toBe(true);
  expect(saved.nights['night-2'].collected).toEqual(['BE-11']);
  await expect(page.locator('.tally-text')).toHaveText('异常死亡档案 · 四层合计 2/24');
  await expectNoOverflow(page, 'hall-b3-cleared');
  await shot(page, width, '07-hall-b3-cleared', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('英文整夜：?lang=en&skin=museum 开局 → 中途拨回深夜值班 → 交班、柜门、工牌、复盘档案（0 汉字）', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n2');

  await page.goto('/?night=2&lang=en&skin=museum&seed=wo13-en');
  await root.waitFor();
  await waitBooted(page);
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(root).toHaveAttribute('data-locale', 'en');
  const sw = page.getByTestId('skin-switch');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(sw).toContainText('Museum Blackout');
  await expectEnglish(page, 'museum');
  await expectNoOverflow(page, 'en-museum');
  await shot(page, width, '11-en-museum');
  expect((await readSave(page)).skin ?? null).toBeNull(); // 带 ?skin= 的链接不改写存档

  await probeEven(page);
  await settleReading(page);
  await probeEven(page);
  const before = await scene(page);
  await sw.click();
  await expect(root).toHaveAttribute('data-skin', 'night-shift');
  await expect(page.getByTestId('skin-note')).toHaveText('Switched to "Night Shift" · the light grid, the reading and the seal log stay as they were');
  expect(new URL(page.url()).searchParams.get('skin')).toBe('night-shift');
  expect(await scene(page)).toEqual(before);
  await expect(page.locator('.n2-log-title')).toHaveText('Seal log');
  await expectEnglish(page, 'night-shift');
  await expectNoOverflow(page, 'en-switched-night-shift');
  await shot(page, width, '12-en-switched-night-shift', true);
  expect((await readSave(page)).skin).toBe('night-shift'); // 亲手拨了才写

  await settleReading(page);
  await solveToOne(page);
  await pullPlug(page);
  await expect(root).toHaveAttribute('data-status', 'cleared');
  const ghost = (await lohi(page))[0];
  const cabinet = page.getByTestId('n2-cabinet');
  await expect(cabinet).toBeVisible({ timeout: 4000 });
  await expect(cabinet).toContainText(`The door of cabinet ${ghost} swings open by itself.`);
  await page.getByTestId('n2-badge').click();
  await expect(cabinet).toContainText('I am on B4.');
  await expectEnglish(page, 'night-shift');
  await cabinet.scrollIntoViewIfNeeded();
  await page.waitForTimeout(450);
  await expectNoOverflow(page, 'en-cabinet');
  await shot(page, width, '13-en-cabinet');

  const slip = page.getByTestId('printer-slip');
  await expect(slip).toBeVisible({ timeout: 4000 });
  await expect(slip).toHaveText('Take out Incident Review File #02');
  await slip.click();
  const debrief = page.getByTestId('debrief');
  await expect(debrief).toBeVisible();
  await expect(debrief.locator('.debrief-title')).toHaveText('Incident Review File #02');
  await page.waitForTimeout(4500);
  const paper = await debrief.innerText();
  expect(paper.match(CJK)?.[0] ?? null, `英文复盘档案漏了中文：${paper.slice(0, 400)}`).toBeNull();
  await expectNoOverflow(page, 'en-debrief');
  await shot(page, width, '14-en-debrief');
  await debrief.locator('.debrief-close').first().click();
  await expect(debrief).toBeHidden();

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
