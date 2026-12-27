/**
 * WO-10C · 中英双语与收音机：英文大厅（两种皮肤）、大厅里拨语言写存档、第一夜英文开机与守则 8 页、
 * 三段阀门与 #BE-01 盖章、科技馆英文、值班中途切语言保留现场、收音机开关写存档、第二夜英文与中途切换。
 * 1440px / 390px 两个视口都跑；中文态由其余 spec 覆盖。截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-10C';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const SAVE_KEY = 'sector0.save.v1';
const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
const BANNED_EN = /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|logarithm|\bnode\b/i;
const BANNED_ZH = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法/;
const RENAMED = /\bXOR\b|万能件|反相件|串联件|并联件/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom/i;
const WEIGHTS = [16, 8, 4, 2, 1];

interface Overflow {
  step: string;
  scrollWidth: number;
  clientWidth: number;
  offenders: string[];
}

const report: { project: string; consoleErrors: string[]; overflow: Overflow[]; screenshots: string[] } = {
  project: '',
  consoleErrors: [],
  overflow: [],
  screenshots: [],
};

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-i18n-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
  const file = join(OUT, `${width}-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

/** `.s0` 里看得到的字（复盘档案除外）。 */
async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
}

/** 英文态：除拨钮上的「中文」外不许有汉字；0 术语；科技馆不串台。 */
async function expectEnglish(page: Page, skin: 'night-shift' | 'museum' = 'night-shift'): Promise<void> {
  const text = (await visibleText(page)).replaceAll('中文', '');
  expect(text.match(CJK)?.[0] ?? null, `英文态漏了中文：${text.slice(0, 600)}`).toBeNull();
  expect(BANNED_EN.test(text) || RENAMED.test(text), `出现术语：${text.slice(0, 400)}`).toBe(false);
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('Night Shift', '').replaceAll('Blackout at the Isolation Door', '');
    expect(scrubbed.match(NIGHT_ONLY_EN)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

async function readSave(page: Page): Promise<Record<string, unknown>> {
  return JSON.parse((await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)) ?? '{}');
}

async function bootNight1(page: Page, query: string): Promise<void> {
  await page.goto(`/?${query}`);
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').waitFor();
  await page.waitForTimeout(500);
}

async function dial(page: Page, value: number): Promise<void> {
  const toggles = page.locator('.toggle');
  for (let i = 0; i < WEIGHTS.length; i++) {
    const want = (value & WEIGHTS[i]!) !== 0;
    const now = (await toggles.nth(i).getAttribute('aria-pressed')) === 'true';
    if (want !== now) await toggles.nth(i).click();
  }
}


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

test('英文大厅：?lang=en 开机，两种皮肤，0 汉字、0 术语、0 溢出', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await page.goto('/?lang=en');
  const hall = page.getByTestId('hall');
  await expect(hall).toHaveAttribute('data-locale', 'en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Sector 0: Night Shift Rules');
  await expect(page.getByTestId('lift')).toContainText('Duty lift');
  await expect(page.getByTestId('floor-1')).toContainText('Blackout at the Isolation Door');
  await expect(page.getByTestId('lang-switch')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('music')).toHaveText('Radio: on');
  await expectEnglish(page);
  await expectNoOverflow(page, 'hall-en');
  await shot(page, width, '01-hall-en', true);
  // 只开机不写存档（带 ?lang= 的链接不改写偏好）
  expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBeNull();

  await page.goto('/?lang=en&skin=museum');
  await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', 'en');
  await expect(page.getByTestId('lift')).toContainText('Exhibit lift');
  await expect(page.getByTestId('music')).toHaveText('Music: on');
  await expectEnglish(page, 'museum');
  await expectNoOverflow(page, 'hall-en-museum');
  await shot(page, width, '01b-hall-en-museum', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('大厅里拨语言：原地重画、改地址、写存档；再拨回中文', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', 'zh-CN');
  await expect(page.getByTestId('lang-switch')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('lang-switch').click();
  await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', 'en');
  await expect(page.getByTestId('lang-switch')).toBeFocused();
  await expect(page).toHaveURL(/lang=en/);
  expect((await readSave(page)).locale).toBe('en');
  await expectEnglish(page);
  await expectNoOverflow(page, 'hall-switched-en');
  await shot(page, width, '02-hall-switched-en');

  // 偏好生效：去掉地址参数重开，仍是英文
  await page.goto('/');
  await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', 'en');
  await page.getByTestId('lang-switch').click();
  await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', 'zh-CN');
  await expect(page.getByTestId('lift')).toContainText('值班电梯');
  expect((await readSave(page)).locale).toBe('zh-CN');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('第一夜英文：开机、守则 8 页、三段阀门第一段、#BE-01 盖章', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const mobile = width < 900;
  const errors = watchErrors(page);
  await bootNight1(page, 'night=1&seed=wo10c&lang=en');
  await expect(page.locator('.s0')).toHaveAttribute('data-locale', 'en');
  await expect(page.getByTestId('archive-badge')).toContainText('Incident Death Files 0/6');
  await expect(page.locator('.valve-order')).toContainText('Dispatch order');
  await expectEnglish(page);
  await expectNoOverflow(page, 'console-en');
  await shot(page, width, '03-console-en', true);

  const folder = page.getByTestId('rulebook');
  if (mobile) await folder.locator('.folder-handle').click();
  await expect(folder.locator('.folder-count')).toHaveText('Page 1 / 8');
  for (let i = 1; i <= 8; i++) {
    await expect(folder.locator('.folder-count')).toHaveText(`Page ${i} / 8`);
    await expectEnglish(page);
    await expectNoOverflow(page, `rulebook-en-p${i}`);
    if (i === 4) {
      await expect(folder).toContainText('The slot on the far right counts 1');
      await expect(folder).toContainText(/So 19 is 1[\s\u00a0]0[\s\u00a0]0[\s\u00a0]1[\s\u00a0]1/);
      await shot(page, width, '04-rulebook-en-valve');
    }
    if (i === 6) await shot(page, width, '04b-rulebook-en-bench');
    if (i < 8) {
      await folder.locator('[data-dir="next"]').click();
      await page.waitForTimeout(420);
    }
  }
  await shot(page, width, '04c-rulebook-en-signin');
  if (mobile) await page.keyboard.press('Escape');

  // 第一段到位
  const goal = Number(await page.locator('.valve-order').getAttribute('data-target'));
  await dial(page, goal);
  await page.locator('.valve-lever').click();
  await expect(page.getByTestId('valve')).toHaveAttribute('data-streak', '1');
  await expect(page.locator('.valve-readback')).toContainText('Stage 1 in place');
  await expectEnglish(page);
  await expectNoOverflow(page, 'valve-stage-1-en');
  await shot(page, width, '05-valve-stage-1-en');

  // 第二段故意拨错：#BE-01
  const next = Number(await page.locator('.valve-order').getAttribute('data-target'));
  await dial(page, next === 1 ? 3 : next ^ 1);
  await page.locator('.valve-lever').click();
  const ending = page.getByTestId('ending');
  await expect(ending.locator('.ending-stamp')).toHaveText('#BE-01 Wrong Setting, Gas Out');
  await expect(ending.locator('.ending-caption')).toContainText('The valve hisses');
  await expect(page.getByTestId('lang-switch')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('.s0')).toHaveAttribute('data-bgm', 'hush');
  await page.waitForTimeout(900);
  await expectNoOverflow(page, 'ending-BE-01-en');
  await shot(page, width, '06-ending-BE-01-en');
  await expect(ending).toBeHidden({ timeout: 7000 });
  await expect(page.getByTestId('archive-badge')).toContainText('Incident Death Files 1/6');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('第一夜科技馆英文：孩子口吻、不串台、0 溢出', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await bootNight1(page, 'night=1&seed=wo10c-m&lang=en&skin=museum');
  await expect(page.getByTestId('archive-badge')).toContainText('Oops Records 0/6');
  await expect(page.locator('.valve-order')).toContainText('Task card');
  await expect(page.getByTestId('music')).toHaveText('Music: on');
  await expectEnglish(page, 'museum');
  await expectNoOverflow(page, 'console-en-museum');
  await shot(page, width, '07-console-en-museum', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('值班中途切语言：开关与加压段数原样保留，地址与存档同步', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await bootNight1(page, 'night=1&seed=wo10c-mid');
  const s0 = page.locator('.s0');
  await expect(s0).toHaveAttribute('data-locale', 'zh-CN');
  await expect(page.locator('.valve-order')).toContainText('调度指令');
  const goal = Number(await page.locator('.valve-order').getAttribute('data-target'));
  await dial(page, goal);
  await page.locator('.valve-lever').click();
  await expect(page.getByTestId('valve')).toHaveAttribute('data-streak', '1');
  await page.locator('.toggle').first().click();
  await expect(page.locator('.toggle').first()).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('lang-switch').click();
  await expect(s0).toHaveAttribute('data-locale', 'en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByTestId('skin-note')).toContainText('everything on the desk stays as it was');
  await expect(page.getByTestId('valve')).toHaveAttribute('data-streak', '1');
  await expect(page.locator('.toggle').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.valve-order')).toContainText('stage 2');
  await expect(page).toHaveURL(/lang=en/);
  expect((await readSave(page)).locale).toBe('en');
  await expectNoOverflow(page, 'mid-switch-en');
  await shot(page, width, '08-mid-switch-en');
  await page.waitForTimeout(2600); // 纸条收起
  await expectEnglish(page);

  await page.getByTestId('lang-switch').click();
  await expect(s0).toHaveAttribute('data-locale', 'zh-CN');
  await expect(page.locator('.valve-order')).toContainText('第 2 段');
  await expect(page.locator('.toggle').first()).toHaveAttribute('aria-pressed', 'true');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('收音机：独立于扬声器，一键开关，偏好写进存档并带到大厅', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await bootNight1(page, 'night=1&seed=wo10c-radio');
  const s0 = page.locator('.s0');
  const music = page.getByTestId('music');
  await expect(music).toHaveText('收音机：开');
  await expect(music).toHaveAttribute('aria-pressed', 'true');
  await expect(s0).toHaveAttribute('data-bgm', 'calm');
  await music.click();
  await expect(music).toHaveText('收音机：关');
  await expect(s0).toHaveAttribute('data-music', /^(off|none)$/);
  // 扬声器不受影响
  await expect(page.getByTestId('speaker')).toHaveAttribute('aria-pressed', 'true');
  expect((await readSave(page)).music).toBe(false);
  await expectNoOverflow(page, 'radio-off');
  await shot(page, width, '09-radio-off');

  await page.goto('/');
  await expect(page.getByTestId('music')).toHaveText('收音机：关');
  await page.getByTestId('music').click();
  await expect(page.getByTestId('music')).toHaveText('收音机：开');
  expect((await readSave(page)).music).toBe(true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('第二夜英文：两种皮肤 0 汉字、0 溢出；中途切回中文', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await page.goto('/?night=2&seed=wo10c-n2&lang=en');
  const root = page.locator('.s0.n2');
  await passBriefing(page);
  await page.locator('.s0.n2[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
  // WO-14：英文态的 8 台试手校准
  await expect(root).toHaveAttribute('data-phase', 'calibration');
  await expect(page.getByTestId('n2-calnote')).toContainText('Sticky note from 019');
  await expect(page.getByTestId('n2-cal-skip')).toHaveText('Skip self-test');
  await expectEnglish(page);
  await expectNoOverflow(page, 'night2-en-calibration');
  await shot(page, width, '10a-night2-en-calibration', true);
  await skipSelfTest(page);
  await expect(root).toHaveAttribute('data-locale', 'en');
  await expect(page.getByTestId('n2-probe')).toHaveText('Clamp down');
  await expectEnglish(page);
  await expectNoOverflow(page, 'night2-en');
  await shot(page, width, '10-night2-en', true);

  // WO-11：守则夹 #02 英文态（封面与登记表）
  const mobile = width < 900;
  const book = page.getByTestId('rulebook');
  if (mobile) await book.locator('.folder-handle').click();
  await book.getByTestId('n2-tab-cover').click(); // WO-14：跳过自检后守则停在第 2 页，索引贴翻回封面
  await expect(book.locator('.folder-count')).toHaveText('Page 1 / 6');
  await expect(book).toContainText('Night Patrol Rules #02');
  await expectEnglish(page);
  await expectNoOverflow(page, 'night2-en-book-cover');
  for (let i = 1; i < 6; i++) {
    await book.locator('[data-dir="next"]').click();
    await page.waitForTimeout(420);
    await expectEnglish(page);
    await expectNoOverflow(page, `night2-en-book-p${i + 1}`);
  }
  await expect(book.getByTestId('patrol')).toBeVisible();
  await expect(book).toContainText('it is knocking');
  await shot(page, width, '10b-night2-en-book');
  if (mobile) await page.keyboard.press('Escape');

  await page.getByTestId('n2-probe').click();
  await expect(page.getByTestId('n2-reading')).toHaveAttribute('data-verdict', /^(hot|normal)$/);
  await page.getByTestId('lang-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'zh-CN');
  await expect(page.getByTestId('n2-probe')).toHaveText('下钳');
  await expect(page.getByTestId('n2-reading')).toHaveAttribute('data-verdict', /^(hot|normal)$/);
  await expect(root).toHaveAttribute('data-probes', '1');
  await expectNoOverflow(page, 'night2-back-zh');

  await page.goto('/?night=2&seed=wo10c-n2m&lang=en&skin=museum');
  await passBriefing(page);
  await page.locator('.s0.n2[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
  await expectEnglish(page, 'museum'); // 科技馆英文态的试手校准也 0 汉字、不串台
  await skipSelfTest(page);
  await expect(page.getByTestId('n2-probe')).toHaveText('Clip it');
  await expectEnglish(page, 'museum');
  await expectNoOverflow(page, 'night2-en-museum');
  await shot(page, width, '11-night2-en-museum', true);
  const mbook = page.getByTestId('rulebook');
  if (mobile) await mbook.locator('.folder-handle').click();
  await mbook.getByTestId('n2-tab-cover').click();
  await expect(mbook).toContainText('Storeroom Round Handbook #02');
  await mbook.locator('[data-dir="next"]').click();
  await mbook.locator('[data-dir="next"]').click();
  await page.waitForTimeout(450);
  await expect(mbook.getByTestId('sketch')).toContainText('turn off the right lights');
  await expectEnglish(page, 'museum');
  await expectNoOverflow(page, 'night2-en-museum-book');
  await shot(page, width, '11b-night2-en-museum-book');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('中文态也过一遍：新加的两只按钮不撑爆工具条，0 术语', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await bootNight1(page, 'night=1&seed=wo10c-zh');
  const text = await visibleText(page);
  expect(BANNED_ZH.test(text) || RENAMED.test(text)).toBe(false);
  await expectNoOverflow(page, 'console-zh-tools');
  await shot(page, width, '12-console-zh-tools');
  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('第二夜英文交班：柜门、工牌、打印机、复盘档案 #02、档案柜（WO-12，两种皮肤）', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  for (const skin of ['night-shift', 'museum'] as const) {
    await page.goto(`/?night=2&seed=wo12-en-${skin}&lang=en&skin=${skin}`);
    const root = page.locator('.s0.n2');
    await passBriefing(page);
    await page.locator('.s0.n2[data-booted="true"]').waitFor();
    await page.waitForTimeout(450);
    await skipSelfTest(page);
    for (let guard = 0; guard < 20; guard++) {
      const lo = Number(await root.getAttribute('data-lo'));
      const hi = Number(await root.getAttribute('data-hi'));
      if (lo === hi) break;
      const k = lo + Math.floor((hi - lo + 1) / 2) - 1;
      await page.getByTestId('n2-clamp').fill(String(k));
      await page.getByTestId('n2-probe').click();
      const reading = page.getByTestId('n2-reading');
      await expect(reading).toHaveAttribute('data-verdict', /^(hot|normal)$/);
      const from = Number(await reading.getAttribute('data-from'));
      const to = Number(await reading.getAttribute('data-to'));
      const verdict = await reading.getAttribute('data-verdict');
      const rows = await page
        .getByTestId('n2-row')
        .evaluateAll((els) => els.map((e) => [Number((e as HTMLElement).dataset.from), Number((e as HTMLElement).dataset.to)]));
      const row = rows.findIndex(([a, b]) => from <= b! && a! <= to);
      if (row >= 0) {
        await page.getByTestId('n2-row').nth(row).click();
        await page.getByTestId('n2-present').click();
      } else {
        await page.getByTestId(verdict === 'hot' ? 'n2-seal-right' : 'n2-seal-left').click();
      }
      await expect(reading).not.toHaveAttribute('data-verdict', /.+/);
    }
    await pullPlug(page);
    await expect(root).toHaveAttribute('data-status', 'cleared');
    await expect(page.getByTestId('n2-cabinet')).toBeVisible({ timeout: 4000 });
    await page.getByTestId('n2-badge').click();
    await expect(page.getByTestId('n2-cabinet')).toContainText(skin === 'museum' ? 'I am on floor B4.' : 'I am on B4.');
    await expect(page.getByTestId('printer-slip')).toBeVisible({ timeout: 4000 });
    await expect(page.getByTestId('printer-slip')).toHaveText('Take out Incident Review File #02');
    await expectEnglish(page, skin);
    await page.getByTestId('n2-cabinet').scrollIntoViewIfNeeded();
    await expectNoOverflow(page, `night2-en-cabinet-${skin}`);
    await shot(page, width, `12-night2-en-cabinet-${skin}`);

    await page.getByTestId('printer-slip').click();
    const debrief = page.getByTestId('debrief');
    await expect(debrief).toBeVisible();
    await expect(debrief.locator('.debrief-title')).toHaveText('Incident Review File #02');
    await expect(debrief).toContainText('binary search');
    await expect(debrief).toContainText(skin === 'museum' ? 'Night 3: The Smudged Telegrams' : 'Night 3: The Tainted Telegrams');
    const docText = await debrief.innerText();
    expect(docText.match(CJK)?.[0] ?? null, `复盘档案漏了中文：${docText.slice(0, 400)}`).toBeNull();
    await page.waitForTimeout(600);
    await expectNoOverflow(page, `night2-en-debrief-${skin}`);
    await shot(page, width, `13-night2-en-debrief-${skin}`);
    await page.keyboard.press('Escape');
    await expect(debrief).toBeHidden();

    await page.getByTestId('n2-archive').click();
    await expect(page.locator('.wall-title')).toHaveText(skin === 'museum' ? 'Oops Record Wall · B3' : 'Incident Death File Cabinet · B3');
    await expectEnglish(page, skin);
    await page.waitForTimeout(350);
    await expectNoOverflow(page, `night2-en-wall-${skin}`);
    await shot(page, width, `14-night2-en-wall-${skin}`);
    await page.keyboard.press('Escape');
  }
  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
