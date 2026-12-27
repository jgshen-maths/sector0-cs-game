import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-03';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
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
        offenders.push(`${node.tagName.toLowerCase()}.${(node as HTMLElement).className} [${Math.round(r.left)}, ${Math.round(r.right)}]`);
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

async function expectNoTerms(page: Page): Promise<void> {
  const text = await page.locator('body').innerText();
  expect(BANNED_CASE_INSENSITIVE.test(text) || BANNED_CASE_SENSITIVE.test(text), '页面可见文字含计算机术语').toBe(false);
}

async function boot(page: Page, seed: string): Promise<void> {
  await page.goto(`/?seed=${seed}`);
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').waitFor();
  await page.waitForTimeout(500);
}

async function target(page: Page): Promise<number> {
  return Number(await page.locator('.valve-order').getAttribute('data-target'));
}

/** 把开关拨成某个档位（按刻度相加）。 */
async function dial(page: Page, value: number): Promise<void> {
  const toggles = page.locator('.toggle');
  for (let i = 0; i < WEIGHTS.length; i++) {
    const want = (value & WEIGHTS[i]!) !== 0;
    const now = (await toggles.nth(i).getAttribute('aria-pressed')) === 'true';
    if (want !== now) await toggles.nth(i).click();
  }
}

/** WO-10B 三段加压：从当前进度起逐段读指令、拨开关、拉阀；返回最后一段的档位。 */
async function solveValve(page: Page): Promise<number> {
  let goal = 0;
  const from = Number(await page.getByTestId('valve').getAttribute('data-streak'));
  for (let k = from; k < 3; k++) {
    goal = Number(await page.locator('.valve-order').getAttribute('data-target'));
    await dial(page, goal);
    await page.locator('.valve-lever').click();
    if (k < 2) await expect(page.getByTestId('valve')).toHaveAttribute('data-streak', String(k + 1));
  }
  return goal;
}

async function waitRewind(page: Page): Promise<void> {
  await expect(page.getByTestId('ending')).toBeHidden({ timeout: 6000 });
}

async function restoreValve(page: Page): Promise<void> {
  await solveValve(page);
  await expect(page.locator('.valve-readback')).toContainText('阀门回报');
}

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-puzzles-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

test('通风阀：错码盖章并回退换新指令；开关只亮 0 / 1，三段加压逐段到位后阀门回报、监控上电；圈出破绽拍桌，助手乱码崩溃', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await boot(page, 'wo03-a');

  await expect(page.locator('.valve-lever')).toBeDisabled(); // 一个刻度都没亮时拉杆锁住
  await expect(page.locator('.bay[data-bay="log"] .bay-offline')).toBeVisible();
  await expectNoOverflow(page, 'valve-start');
  await shot(page, width, '01-valve-start');

  // 故意拨错 → #BE-01
  const first = await target(page);
  await dial(page, first === 31 ? 30 : first + 1);
  await expect(page.locator('.valve-relay')).not.toContainText('已拨 0 ');
  await page.locator('.valve-lever').click();
  const ending = page.getByTestId('ending');
  await expect(ending).toBeVisible();
  await expect(ending.locator('.ending-stamp')).toHaveText('#BE-01 错码释气');
  await expect(page.getByTestId('archive-badge')).toContainText('异常死亡档案 1/6');
  await page.waitForTimeout(700);
  await expectNoOverflow(page, 'ending-BE-01');
  await shot(page, width, '02-ending-BE-01');
  await waitRewind(page);
  await expect(page.locator('.valve-relay')).toContainText('已拨 0 / 20 次');
  await expect(page.locator('.toggle[aria-pressed="true"]')).toHaveCount(0);

  // WO-10B：开关灯上只有 0 / 1，没有刻度；工位只指路到守则第七条
  await expect(page.locator('.toggle-lamp')).toHaveText(['0', '0', '0', '0', '0']);
  await expect(page.locator('.valve-hint')).toContainText('守则第七条');
  await expect(page.getByTestId('valve')).toHaveAttribute('data-streak', '0');

  // 第一段拨对 → 加压灯亮一盏、开关弹回 0、计数归零、指令报第二段；监控仍未上电
  const seg1 = await target(page);
  await dial(page, seg1);
  await expect(page.locator('.toggle-lamp')).toHaveText(
    WEIGHTS.map((w) => ((seg1 & w) !== 0 ? '1' : '0')),
  );
  await page.locator('.valve-lever').click();
  await expect(page.getByTestId('valve')).toHaveAttribute('data-streak', '1');
  await expect(page.locator('.valve-pip.lit')).toHaveCount(1);
  await expect(page.locator('.valve-readback')).toContainText(`第 1 段到位：气压档位 ${seg1}`);
  await expect(page.locator('.valve-order')).toContainText('第 2 段');
  await expect(page.locator('.toggle[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator('.valve-relay')).toContainText('已拨 0 / 20 次');
  await expect(page.locator('.bay[data-bay="log"] .bay-offline')).toBeVisible();
  await expectNoTerms(page);
  await expectNoOverflow(page, 'valve-stage-1');
  await shot(page, width, '02b-valve-stage-1');

  // 后两段拨对 → 阀门回报，监控上电
  await restoreValve(page);
  await expect(page.locator('.bay[data-bay="valve"]')).toHaveAttribute('data-state', 'solved');
  await expect(page.getByTestId('court')).toBeVisible();
  await page.waitForTimeout(3800); // 助手三句话与日志逐行出现
  await expectNoTerms(page);
  await expectNoOverflow(page, 'valve-restored');
  await shot(page, width, '03-valve-restored-court', true);

  // 找出与守则矛盾的那一行（隔离门外：体感零下 / 红外离线 / 脉搏 0）
  const lines = page.locator('.log-line');
  const texts = await lines.allInnerTexts();
  const idx = texts.findIndex((t) => t.includes('隔离门外') && (t.includes('离线') || /温度 -\d/.test(t) || /脉搏 0 次/.test(t)));
  expect(idx, texts.join('\n')).toBeGreaterThanOrEqual(0);
  await expect(page.locator('.objection')).toBeDisabled(); // 还没圈中任何一行
  await lines.nth(idx).click();
  await expect(lines.nth(idx)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.objection')).toBeEnabled();
  await page.getByTestId('court').scrollIntoViewIfNeeded();
  await shot(page, width, '04-evidence-circled');

  await page.locator('.objection').click();
  await expect(page.getByTestId('court')).toHaveAttribute('data-status', 'refuted');
  await expect(page.locator('.log-hint')).toContainText('驳回成立');
  await expect(page.locator('.voice-glitch')).toBeVisible();
  await expect(page.locator('.trust')).toBeDisabled();
  await expect(page.locator('.bay[data-bay="log"]')).toHaveAttribute('data-state', 'solved');
  await page.waitForTimeout(1900);
  await expect(page.locator('.voice-cut')).toBeVisible();
  await expectNoTerms(page);
  await expectNoOverflow(page, 'refuted');
  await shot(page, width, '05-refuted-glitch');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('轻信伪声：按开门盖章 #BE-02，回退后换一份新日志，通风阀进度保留', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await boot(page, 'wo03-b');
  await restoreValve(page);
  await page.waitForTimeout(2200);
  const before = await page.locator('.log-line').allInnerTexts();

  await page.locator('.trust').click();
  const ending = page.getByTestId('ending');
  await expect(ending.locator('.ending-stamp')).toHaveText('#BE-02 轻信伪声');
  await expect(ending.locator('.ending-caption')).toContainText('外面没有人');
  await page.waitForTimeout(900);
  await expectNoOverflow(page, 'ending-BE-02');
  await shot(page, width, '06-ending-BE-02');
  await waitRewind(page);

  await expect(page.getByTestId('archive-badge')).toContainText('异常死亡档案 1/6');
  await expect(page.locator('.bay[data-bay="valve"]')).toHaveAttribute('data-state', 'solved');
  await expect(page.getByTestId('court')).toHaveAttribute('data-status', 'listening');
  const after = await page.locator('.log-line').allInnerTexts();
  expect(after).not.toEqual(before);
  await expectNoOverflow(page, 'after-rewind');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
