import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-02';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;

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

async function measureOverflow(page: Page, step: string): Promise<Overflow> {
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
  const result = { step, ...m };
  report.overflow.push(result);
  return result;
}

async function expectNoOverflow(page: Page, step: string): Promise<void> {
  const m = await measureOverflow(page, step);
  expect(m.scrollWidth, `${step}: scrollWidth`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.offenders, `${step}: 越界元素`).toEqual([]);
}

async function shot(page: Page, width: number, name: string, fullPage = false): Promise<void> {
  const file = join(OUT, `${width}-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

async function boot(page: Page): Promise<void> {
  await page.goto('/?night=1');
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').waitFor();
  await page.waitForTimeout(500); // 开机字幕淡出
}

async function expectNoTerms(page: Page): Promise<void> {
  const text = await page.locator('body').innerText();
  expect(BANNED_CASE_INSENSITIVE.test(text) || BANNED_CASE_SENSITIVE.test(text), '页面可见文字含计算机术语').toBe(false);
}

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

test('开机字幕 → 控制台外壳：0 报错、0 横向溢出、0 术语', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await page.goto('/?night=1');
  await expect(page.getByTestId('briefing')).toBeVisible();
  await page.waitForTimeout(900);
  await shot(page, width, '01-boot');
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').waitFor();
  await page.waitForTimeout(500);

  await expect(page.getByTestId('archive-badge')).toContainText('异常死亡档案 0/6');
  await expect(page.locator('.oxygen-clock')).toHaveText(/^1[45]:\d\d$/); // 开机后供氧开始走字
  await expect(page.locator('.bay')).toHaveCount(3);
  await expectNoTerms(page);
  await expectNoOverflow(page, 'console');
  await shot(page, width, '02-console', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('守则夹：翻遍全部页面，划改、批注与签到表都能看到', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const mobile = width < 900;
  const errors = watchErrors(page);
  await boot(page);

  const folder = page.getByTestId('rulebook');
  if (mobile) {
    await expect(folder.locator('.folder-body')).toBeHidden();
    await folder.locator('.folder-handle').click();
  }
  await expect(folder.locator('.folder-body')).toBeVisible();
  await expect(folder.locator('.folder-count')).toHaveText('第 1 / 8 页');
  await expect(folder.locator('[data-dir="prev"]')).toBeDisabled();
  await expectNoOverflow(page, 'rulebook-cover');
  await shot(page, width, '03-rulebook-cover');

  // 翻到第 2 页：红笔划改 1023 → 1024
  await folder.locator('[data-dir="next"]').click();
  await page.waitForTimeout(500);
  await expect(folder.locator('.ink-strike')).toHaveText('1023');
  await expect(folder.locator('.ink-fix')).toHaveText('1024');
  await expectNoOverflow(page, 'rulebook-p2');
  await shot(page, width, '04-rulebook-p2-strike');

  // 用折角继续翻到末页
  for (let i = 0; i < 6; i++) {
    await folder.locator('.paper-corner').click();
    await page.waitForTimeout(450);
    await expectNoOverflow(page, `rulebook-p${i + 3}`);
    if (i === 1) {
      // WO-10B：第 4 页通风阀，第七条讲最右一格记 1、往左翻倍，019 页边两道换算例子
      await expect(folder.locator('.folder-count')).toHaveText('第 4 / 8 页');
      await expect(folder).toContainText('最右边一格记 1');
      await expect(folder).toContainText(/19 就是 1[\s\u00a0]0[\s\u00a0]0[\s\u00a0]1[\s\u00a0]1/);
      await expect(folder.locator('.ink-note')).toHaveCount(3);
      await shot(page, width, '04b-rulebook-valve');
    }
  }
  await expect(folder.locator('.folder-count')).toHaveText('第 8 / 8 页');
  await expect(folder.locator('[data-dir="next"]')).toBeDisabled();
  await expect(folder.locator('.paper-corner')).toBeDisabled();
  await expect(folder.locator('.signin-smudge')).toHaveCount(1);
  await expect(folder.locator('.ink-note')).toHaveCount(2);
  await expectNoTerms(page);
  await shot(page, width, '05-rulebook-signin');

  // 键盘左键回翻一页
  await page.keyboard.press('ArrowLeft');
  await expect(folder.locator('.folder-count')).toHaveText('第 7 / 8 页');

  if (mobile) {
    await page.keyboard.press('Escape');
    await expect(folder.locator('.folder-body')).toBeHidden();
    await expectNoOverflow(page, 'drawer-closed');
  }

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
