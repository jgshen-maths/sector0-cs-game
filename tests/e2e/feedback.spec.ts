import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-05';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const hasTerm = (t: string) => BANNED_CASE_INSENSITIVE.test(t) || BANNED_CASE_SENSITIVE.test(t);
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

async function shot(page: Page, width: number, name: string): Promise<void> {
  const file = join(OUT, `${width}-${name}.png`);
  await page.screenshot({ path: file });
  report.screenshots.push(file);
}

/** 游玩正文 0 术语：复盘档案层之外的全部可见文字。 */
async function expectNoTermsOutsideDebrief(page: Page): Promise<void> {
  const text = await page.evaluate(() =>
    // 控制台挂在 #app 里：逐个取 .s0 的直接子层，跳过复盘档案层
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
  expect(hasTerm(text), `复盘档案之外出现术语：${text.slice(0, 400)}`).toBe(false);
}

async function boot(page: Page, seed: string): Promise<void> {
  await page.goto(`/?seed=${seed}`);
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').waitFor();
  await page.waitForTimeout(400);
}

async function dial(page: Page, value: number): Promise<void> {
  const toggles = page.locator('.toggle');
  for (let i = 0; i < WEIGHTS.length; i++) {
    const want = (value & WEIGHTS[i]!) !== 0;
    const on = (await toggles.nth(i).getAttribute('aria-pressed')) === 'true';
    if (want !== on) await toggles.nth(i).click();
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

async function target(page: Page): Promise<number> {
  return Number(await page.locator('.valve-order').getAttribute('data-target'));
}

const port = (page: Page, id: string) => page.locator(`.port[data-port="${id}"]`);

async function connect(page: Page, a: string, b: string): Promise<void> {
  const before = await page.locator('.wire').count();
  await port(page, a).click();
  await expect(port(page, a)).toHaveClass(/armed/);
  await port(page, b).click();
  await expect(page.locator('.wire')).toHaveCount(before + 1);
}

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-feedback-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

test('音效解锁与扬声器开关 → 拉错阀盖章注明新档案入柜 → 档案柜 1 格有章 5 格空白', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await boot(page, 'wo05-a');
  const root = page.locator('.s0');

  // 第一次点击解锁声音
  await expect(root).toHaveAttribute('data-audio', 'locked');
  await page.locator('.plate').click();
  await expect(root).toHaveAttribute('data-audio', 'on');
  await expect(page.getByTestId('speaker')).toHaveText('扬声器：开');

  // 拨一次开关：咔哒
  await page.locator('.toggle').nth(4).click();
  await expect(root).toHaveAttribute('data-cue', 'toggle');
  await page.locator('.toggle').nth(4).click();

  // 扬声器开关
  await page.getByTestId('speaker').click();
  await expect(root).toHaveAttribute('data-audio', 'off');
  await expect(page.getByTestId('speaker')).toHaveText('扬声器：关');
  await page.getByTestId('speaker').click();
  await expect(root).toHaveAttribute('data-audio', 'on');

  // 拉错阀 → 盖章 + 新档案入柜
  const goal = await target(page);
  await dial(page, (goal % 31) + 1);
  await page.locator('.valve-lever').click();
  const ending = page.getByTestId('ending');
  await expect(ending.locator('.ending-stamp')).toHaveText('#BE-01 错码释气');
  await expect(root).toHaveAttribute('data-cue', 'ending.BE-01');
  await expect(ending.locator('.ending-filed')).toHaveText('新档案入柜 · 1/6');
  await expect(ending.locator('.ending-filed')).toHaveAttribute('data-filed', 'new');
  await page.waitForTimeout(1300);
  await expectNoOverflow(page, 'ending-filed-new');
  await shot(page, width, '01-ending-filed-new');
  await expect(ending).toBeHidden({ timeout: 8000 });
  await expect(root).toHaveAttribute('data-cue', 'rewind');

  // 档案柜
  await page.getByTestId('archive-badge').click();
  const wall = page.getByTestId('wall');
  await expect(wall).toBeVisible();
  await expect(wall.locator('.wall-card')).toHaveCount(6);
  await expect(wall.locator('.wall-card[data-filed="true"]')).toHaveCount(1);
  await expect(wall.locator('.wall-card[data-ending="BE-01"]')).toContainText('错码释气');
  await expect(wall.locator('.wall-card[data-ending="BE-01"] .wall-caption')).toContainText('阀口');
  await expect(wall.locator('.wall-card[data-filed="false"]')).toHaveCount(5);
  await expect(wall.locator('.wall-card[data-ending="BE-03"]')).not.toContainText('单条件');
  await expect(wall.locator('.wall-clock')).toContainText('供氧');
  await page.waitForTimeout(300);
  await expectNoTermsOutsideDebrief(page);
  await expectNoOverflow(page, 'wall');
  await shot(page, width, '02-stamp-wall');
  await page.keyboard.press('Escape');
  await expect(wall).toBeHidden();
  await expect(page.getByTestId('archive-badge')).toBeFocused();

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('第一夜通关 → 交班铃 → 打印机吐出纸条 → 黑底琥珀《异常复盘档案 #01》', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await boot(page, 'wo05-b');
  const root = page.locator('.s0');
  await page.locator('.plate').click();

  // 谜题一
  const goal = await solveValve(page);
  await expect(page.getByTestId('court')).toBeVisible();
  // 谜题二
  await page.waitForTimeout(2600);
  const lines = page.locator('.log-line');
  const texts = await lines.allInnerTexts();
  const idx = texts.findIndex((t) => t.includes('隔离门外') && (t.includes('离线') || /温度 -\d/.test(t) || /脉搏 0 次/.test(t)));
  expect(idx, texts.join('\n')).toBeGreaterThanOrEqual(0);
  await lines.nth(idx).click();
  await page.locator('.objection').click();
  await expect(page.getByTestId('circuit')).toBeVisible();

  // 谜题三 · 防爆门
  await page.locator('.board').scrollIntoViewIfNeeded();
  await connect(page, 'in:LIFE', 's1.in0');
  await expect(root).toHaveAttribute('data-cue', 'clip');
  await connect(page, 'in:PRESSURE', 's1.in1');
  await connect(page, 'in:ALARM', 'v1.in0');
  await connect(page, 's1.out', 's2.in0');
  await connect(page, 'v1.out', 's2.in1');
  await connect(page, 's2.out', 'out:DOOR');
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-stage', 'escape', { timeout: 5000 });
  await expect(root).toHaveAttribute('data-cue', 'burnout');
  // 上一块板的验收表加了标题、被淡化
  await expect(page.locator('.sweep')).toHaveAttribute('data-previous', 'true');
  await expect(page.locator('.sweep-caption')).toContainText('上一块板（防爆门）');

  // 逃生舱口
  await connect(page, 'in:ALARM', 'u1.in0');
  await connect(page, 'in:ALARM', 'u1.in1');
  await connect(page, 'in:LIFE', 'u2.in0');
  await connect(page, 'u1.out', 'u2.in1');
  await connect(page, 'u2.out', 'u3.in0');
  await connect(page, 'u2.out', 'u3.in1');
  await connect(page, 'u3.out', 'out:HATCH');
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-done', 'true', { timeout: 5000 });
  await expect(page.locator('.sweep')).toHaveAttribute('data-previous', 'false');

  // 打印机
  const slip = page.getByTestId('printer-slip');
  await expect(slip).toBeVisible({ timeout: 4000 });
  await expect(root).toHaveAttribute('data-cue', 'printer');
  await expect(slip).toHaveText('取出《异常复盘档案 #01》');
  await page.waitForTimeout(1000);
  await expectNoTermsOutsideDebrief(page);
  await expectNoOverflow(page, 'printer-slip');
  await shot(page, width, '03-printer-slip');

  // 复盘档案
  await slip.click();
  const debrief = page.getByTestId('debrief');
  await expect(debrief).toBeVisible();
  await expect(debrief.locator('.debrief-title')).toHaveText('异常复盘档案 #01');
  await expect(debrief).toContainText('二进制');
  await expect(debrief).toContainText('与非门');
  await expect(debrief).toContainText('Nand to Tetris');
  await expect(debrief.locator('.debrief-bit')).toHaveCount(5);
  const bits = await debrief.locator('.debrief-bits').getAttribute('aria-label');
  expect(bits).toBe(goal.toString(2).padStart(5, '0'));
  await expect(debrief.locator('.debrief-tail')).toContainText('1024');
  await expect(debrief.locator('.debrief-next')).toContainText('1024 号幽灵节点');
  await page.waitForTimeout(4500); // 逐行打印完
  await expectNoTermsOutsideDebrief(page);
  await expectNoOverflow(page, 'debrief-top');
  await shot(page, width, '04-debrief-top');
  await debrief.locator('.debrief-tail').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await expectNoOverflow(page, 'debrief-tail');
  await shot(page, width, '05-debrief-tail');

  await debrief.locator('.debrief-close').last().click();
  await expect(debrief).toBeHidden();
  await expect(slip).toBeVisible();
  await expect(slip).toBeFocused();

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
