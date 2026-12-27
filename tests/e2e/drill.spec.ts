/**
 * WO-10A · 守则附页「试电练习台」：换件、拨钮、并脚、串接，灯实时跟着变；1440 / 390 双端截图。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-10A';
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

async function expectNoTerms(page: Page): Promise<void> {
  const text = await page.locator('body').innerText();
  expect(BANNED_CASE_INSENSITIVE.test(text) || BANNED_CASE_SENSITIVE.test(text), '页面可见文字含计算机术语').toBe(false);
}

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-drill-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

test('试电练习台：换件、拨钮、并脚、串接，灯实时变化；键盘操作不丢焦点', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await page.goto('/?night=1');
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').waitFor();
  await page.waitForTimeout(500);

  const folder = page.getByTestId('rulebook');
  if (width < 900) await folder.locator('.folder-handle').click();
  await expect(folder.locator('.folder-body')).toBeVisible();
  for (let i = 0; i < 10; i++) {
    if ((await folder.locator('.paper').getAttribute('data-page-id')) === 'bench') break;
    await folder.locator('[data-dir="next"]').click();
    await page.waitForTimeout(120);
  }
  await expect(folder.locator('.paper')).toHaveAttribute('data-page-id', 'bench');
  await expect(folder.locator('.folder-count')).toHaveText('第 6 / 8 页');

  const bench = page.getByTestId('bench');
  const sw = (key: string) => bench.locator(`[data-act="bench-${key}"]`);
  await bench.scrollIntoViewIfNeeded();
  await expect(bench.locator('.bench-socket')).toHaveText('插座：AND');
  await expect(bench).toHaveAttribute('data-lamp', 'dark');
  await expect(bench.locator('.gate-symbol[data-gate="AND"]')).toHaveCount(1);

  // AND：两只脚都来电，灯才亮
  await sw('left').click();
  await expect(bench).toHaveAttribute('data-lamp', 'dark');
  await sw('right').click();
  await expect(bench).toHaveAttribute('data-lamp', 'lit');
  await expect(sw('left')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('bench-reading')).toContainText('AND');
  await expectNoTerms(page);
  await expectNoOverflow(page, 'bench-and');
  await shot(page, width, '10-bench-and-lit');

  // 换成 OR：只留一只脚来电也亮
  await bench.locator('[data-act="bench-swap"]').click();
  await expect(bench.locator('.bench-socket')).toHaveText('插座：OR');
  await sw('right').click();
  await expect(bench).toHaveAttribute('data-lamp', 'lit');

  // 换成 NOT：只有一只脚，右脚和并脚拨不动；左脚来电灯反而灭
  await bench.locator('[data-act="bench-swap"]').click();
  await expect(bench.locator('.bench-socket')).toHaveText('插座：NOT');
  await expect(sw('right')).toBeDisabled();
  await expect(sw('tied')).toBeDisabled();
  await expect(bench.locator('.bench-hint')).toBeVisible();
  await expect(bench).toHaveAttribute('data-lamp', 'dark');
  await expectNoOverflow(page, 'bench-not');
  await shot(page, width, '11-bench-not');

  // 换成 NAND，用键盘：并脚后左脚来电灯灭、没电灯亮
  await bench.locator('[data-act="bench-swap"]').click();
  await expect(bench.locator('.bench-socket')).toHaveText('插座：NAND');
  await sw('tied').focus();
  await page.keyboard.press('Enter');
  await expect(sw('tied')).toHaveAttribute('aria-pressed', 'true');
  await expect(sw('right')).toBeDisabled();
  await expect(sw('tied')).toBeFocused(); // 重绘后焦点还在原来的拨钮上
  await expect(bench).toHaveAttribute('data-lamp', 'dark'); // 左脚仍来电
  await sw('left').click();
  await expect(bench).toHaveAttribute('data-lamp', 'lit');
  await page.waitForTimeout(600); // 跨过几次 250 毫秒刷新，拨钮不会被重建打断
  await expect(sw('tied')).toHaveAttribute('aria-pressed', 'true');

  // 串接一只并脚 NAND：两只脚都来电灯才亮（拆掉并脚）
  await sw('tied').click();
  await sw('chained').click();
  await expect(bench.locator('.gate-symbol[data-gate="NAND"]')).toHaveCount(2);
  await sw('left').click();
  await sw('right').click();
  await expect(bench).toHaveAttribute('data-lamp', 'lit');
  await expect(page.getByTestId('bench-reading')).toContainText('灯亮');
  await expectNoTerms(page);
  await expectNoOverflow(page, 'bench-nand-chain');
  await shot(page, width, '12-bench-nand-chain');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
