import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-04';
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

async function waitRewind(page: Page): Promise<void> {
  await expect(page.getByTestId('ending')).toBeHidden({ timeout: 8000 });
}

/** 开机 → 拨对通风阀 → 圈出破绽驳回助手 → 配电板上电。 */
async function powerBoard(page: Page, seed: string): Promise<void> {
  await page.goto(`/?seed=${seed}`);
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').waitFor();
  await page.waitForTimeout(400);
  // WO-10B 三段加压：每段到位后开关弹回 0，照指令从全 0 拨起即可
  const toggles = page.locator('.toggle');
  for (let k = 0; k < 3; k++) {
    const target = Number(await page.locator('.valve-order').getAttribute('data-target'));
    for (let i = 0; i < WEIGHTS.length; i++) {
      if ((target & WEIGHTS[i]!) !== 0) await toggles.nth(i).click();
    }
    await page.locator('.valve-lever').click();
    if (k < 2) await expect(page.getByTestId('valve')).toHaveAttribute('data-streak', String(k + 1));
  }
  await expect(page.getByTestId('court')).toBeVisible();
  await page.waitForTimeout(2600); // 日志逐行滚出
  const lines = page.locator('.log-line');
  const texts = await lines.allInnerTexts();
  const idx = texts.findIndex((t) => t.includes('隔离门外') && (t.includes('离线') || /温度 -\d/.test(t) || /脉搏 0 次/.test(t)));
  expect(idx, texts.join('\n')).toBeGreaterThanOrEqual(0);
  await lines.nth(idx).click();
  await page.locator('.objection').click();
  await expect(page.getByTestId('circuit')).toBeVisible();
  await expect(page.locator('.bay[data-bay="circuit"]')).toHaveAttribute('data-state', 'live');
}

const port = (page: Page, id: string) => page.locator(`.port[data-port="${id}"]`);

async function connect(page: Page, a: string, b: string): Promise<void> {
  const before = await page.locator('.wire').count();
  await port(page, a).click();
  await expect(port(page, a)).toHaveClass(/armed/);
  await port(page, b).click();
  await expect(page.locator('.wire')).toHaveCount(before + 1);
}

/** 拆线：导线弯成弧形，包围盒中心不一定落在线上，用键盘拆（也顺带覆盖键盘操作）。 */
async function cut(page: Page, a: string, b: string): Promise<void> {
  const key = a < b ? `${a}~${b}` : `${b}~${a}`;
  const before = await page.locator('.wire').count();
  await page.locator(`.wire[data-wire="${key}"]`).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.wire')).toHaveCount(before - 1);
}

/** 打开守则夹并翻到指定附页（手机上先拉开抽屉）。 */
async function openRulebookAt(page: Page, pageId: string, width: number): Promise<void> {
  const folder = page.getByTestId('rulebook');
  if (width < 900 && (await folder.getAttribute('data-open')) !== 'true') await folder.locator('.folder-handle').click();
  await expect(folder.locator('.folder-body')).toBeVisible();
  for (let i = 0; i < 10; i++) {
    if ((await folder.locator('.paper').getAttribute('data-page-id')) === pageId) break;
    await folder.locator('[data-dir="next"]').click();
    await page.waitForTimeout(120);
  }
  await expect(folder.locator('.paper')).toHaveAttribute('data-page-id', pageId);
  await folder.locator('.paper').scrollIntoViewIfNeeded();
}

/** 手机上收起守则抽屉；桌面守则一直摊在旁边，不用收。 */
async function closeRulebook(page: Page, width: number): Promise<void> {
  if (width >= 900) return;
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('rulebook').locator('.folder-body')).toBeHidden();
}

async function boardInView(page: Page): Promise<void> {
  await page.getByTestId('circuit').scrollIntoViewIfNeeded();
  await page.locator('.board').scrollIntoViewIfNeeded();
}

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-circuit-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

test('配电板：标准门符号 → 漏接 NOT 扫描到红行盖 #BE-04 → 回退导线还在 → 改线试电 → 防爆门通过、主门件烧毁 → 撕开 019 草稿 → NAND 接通逃生舱口', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await powerBoard(page, 'wo04-a');

  await expect(page.locator('.circuit-order')).toContainText('守则第九条');
  await expect(page.locator('.part')).toHaveCount(5);
  await expect(page.locator('.board')).toHaveAttribute('data-layout', width < 600 ? 'tall' : 'wide');
  // WO-10A：每只件都画标准门符号、印固定标准名称
  await expect(page.locator('.part .gate-symbol')).toHaveCount(5);
  await expect(page.locator('.part[data-gate="AND"] .gate-symbol[data-gate="AND"]')).toHaveCount(2);
  await expect(page.locator('.part[data-gate="OR"] .gate-symbol[data-gate="OR"]')).toHaveCount(1);
  await expect(page.locator('.part[data-gate="NOT"] .gate-bubble')).toHaveCount(2);
  await expect(page.locator('.part-name')).toHaveText(['AND 1', 'AND 2', 'OR 1', 'NOT 1', 'NOT 2']);
  await expect(port(page, 's1.in0')).toHaveAttribute('aria-label', 'AND 1 号 · 左脚');
  // 主门件没烧之前，019 的草稿撕不开
  await openRulebookAt(page, 'slips', width);
  await expect(page.getByTestId('slips')).toHaveAttribute('data-locked', 'true');
  await expect(page.locator('.slip-tape')).toHaveCount(0);
  await closeRulebook(page, width);
  await boardInView(page);
  await expectNoTerms(page);
  await expectNoOverflow(page, 'board-powered');
  await shot(page, width, '01-board-powered');

  // 漏接反相件：警报直接接到串联件上
  await connect(page, 'in:LIFE', 's1.in0');
  await connect(page, 'in:PRESSURE', 's1.in1');
  await connect(page, 's1.out', 's2.in0');
  await connect(page, 'in:ALARM', 's2.in1');
  await connect(page, 's2.out', 'out:DOOR');
  await expect(page.locator('.circuit-warn')).toBeHidden();
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit-status')).toContainText('自检中');
  await expect(page.locator('.sweep tr.fail')).toHaveCount(1);
  const ending = page.getByTestId('ending');
  await expect(ending.locator('.ending-stamp')).toHaveText('#BE-04 逻辑倒反', { timeout: 4000 });
  await expect(ending.locator('.ending-caption')).toContainText('听反了');
  await page.waitForTimeout(700);
  await expectNoOverflow(page, 'ending-BE-04');
  await shot(page, width, '02-ending-BE-04');
  await waitRewind(page);

  // 回到拉杆之前：导线还在，出事那一行仍标红
  await expect(page.locator('.wire')).toHaveCount(5);
  await expect(page.locator('.sweep tr.fail')).toHaveCount(1);
  await expect(page.locator('.circuit-status')).toContainText('上次出事');
  await expect(page.getByTestId('archive-badge')).toContainText('异常死亡档案 1/6');
  await boardInView(page);
  await expectNoOverflow(page, 'after-rewind');
  await shot(page, width, '03-after-rewind-red-row');

  // 改线：警报先过反相件
  await cut(page, 'in:ALARM', 's2.in1');
  await connect(page, 'in:ALARM', 'v1.in0');
  await connect(page, 'v1.out', 's2.in1');
  // 试电：活体、气压来电，警报没响 → 门灯开
  await page.locator('.probe-btn[data-input="LIFE"]').click();
  await page.locator('.probe-btn[data-input="PRESSURE"]').click();
  await expect(page.locator('.probe-door')).toHaveAttribute('data-open', 'true');
  await expect(page.locator('.wire[data-state="live"]')).not.toHaveCount(0);
  await expect(page.getByTestId('ending')).toBeHidden(); // 试电不盖章
  await page.waitForTimeout(800); // 新导线晃动停稳
  await boardInView(page);
  await expectNoOverflow(page, 'probe');
  await shot(page, width, '04-probe-door-open');

  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-stage', 'escape', { timeout: 5000 });
  await expect(page.locator('.circuit-burnt')).toBeVisible();
  await expect(page.locator('.part')).toHaveCount(4);
  await expect(page.locator('.wire')).toHaveCount(0);
  await expect(page.locator('.sweep tr[data-verdict="ok"]')).toHaveCount(8);
  await expect(page.locator('.circuit-order')).toContainText('NAND');
  await expect(page.locator('.part-name')).toHaveText(['NAND 1', 'NAND 2', 'NAND 3', 'NAND 4']);
  await expect(page.locator('.part[data-gate="NAND"] .gate-bubble')).toHaveCount(4);
  await expect(page.locator('.circuit-burnt')).toContainText('守则夹');
  await boardInView(page);
  await expectNoTerms(page);
  await expectNoOverflow(page, 'escape-start');
  await shot(page, width, '05-escape-burnt');

  // 分级提示：主门件烧了，草稿可以一张张撕开
  await openRulebookAt(page, 'slips', width);
  const slips = page.getByTestId('slips');
  await expect(slips).toHaveAttribute('data-locked', 'false');
  await expect(page.locator('.slip-tape')).toHaveCount(1);
  await expect(page.locator('.slip-tape')).toHaveText('撕开第 1 张');
  await expect(slips.locator('.slip-sealed')).toHaveCount(2);
  for (let n = 1; n <= 3; n++) {
    await page.locator('.slip-tape').click();
    await expect(slips.locator('.slip[data-open="true"]')).toHaveCount(n);
    if (n < 3) await expect(page.locator('.slip-tape')).toHaveText(`撕开第 ${n + 1} 张`);
    if (n === 1) {
      await expect(slips.locator('.slip-text').first()).not.toContainText('NAND');
      await expectNoOverflow(page, 'slip-1');
      await shot(page, width, '05b-slip-1');
    }
  }
  await expect(page.locator('.slip-tape')).toHaveCount(0);
  await expect(slips.locator('.slip-text').nth(2)).toContainText('三只就够');
  await expectNoTerms(page);
  await expectNoOverflow(page, 'slips-all');
  await shot(page, width, '05c-slips-all');
  await closeRulebook(page, width);

  // 019 的提示：两只脚并在一起
  await connect(page, 'in:ALARM', 'u1.in0');
  await connect(page, 'in:ALARM', 'u1.in1');
  await connect(page, 'in:LIFE', 'u2.in0');
  await connect(page, 'u1.out', 'u2.in1');
  await connect(page, 'u2.out', 'u3.in0');
  await connect(page, 'u2.out', 'u3.in1');
  await connect(page, 'u3.out', 'out:HATCH');
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-done', 'true', { timeout: 5000 });
  await expect(page.locator('.bay[data-bay="circuit"]')).toHaveAttribute('data-state', 'solved');
  await expect(page.locator('.circuit-status')).toContainText('逃生舱口验收通过');
  await expect(page.locator('.oxygen-state')).toContainText('供氧表停走');
  await expect(page.locator('.selfcheck-lever')).toBeDisabled();
  const clock = await page.locator('.oxygen-clock').innerText();
  await page.waitForTimeout(1300);
  await expect(page.locator('.oxygen-clock')).toHaveText(clock);
  await boardInView(page);
  await expectNoTerms(page);
  await expectNoOverflow(page, 'escape-pass');
  await shot(page, width, '06-escape-pass');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('短接：两个出电口直连当场冒火花，执意拉杆盖 #BE-05，回退后火花线还在', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await powerBoard(page, 'wo04-b');

  await connect(page, 'in:LIFE', 's1.in0');
  await connect(page, 'in:LIFE', 'v1.out');
  await expect(page.locator('.wire[data-state="short"]')).toHaveCount(1);
  await expect(page.locator('.circuit-warn')).toContainText('火花');
  await boardInView(page);
  await expectNoOverflow(page, 'short-warning');
  await shot(page, width, '07-short-spark');

  await page.locator('.selfcheck-lever').click();
  await expect(page.getByTestId('ending').locator('.ending-stamp')).toHaveText('#BE-05 保险丝熔断', { timeout: 4000 });
  await page.waitForTimeout(700);
  await expectNoOverflow(page, 'ending-BE-05');
  await shot(page, width, '08-ending-BE-05');
  await waitRewind(page);
  await expect(page.locator('.wire[data-state="short"]')).toHaveCount(1);

  // 夹住后再点同一个接头 = 松开
  await port(page, 'in:PRESSURE').click();
  await expect(page.locator('.circuit-status')).toContainText('已夹住');
  await port(page, 'in:PRESSURE').click();
  await expect(port(page, 'in:PRESSURE')).not.toHaveClass(/armed/);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('逃生舱口并脚接法（插队修复）：脚接脚再接一路信号，试电发光、拉杆通过；中英两种语言态', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await powerBoard(page, 'wo04-a');

  for (const [a, b] of [
    ['in:LIFE', 's1.in0'],
    ['in:PRESSURE', 's1.in1'],
    ['in:ALARM', 'v1.in0'],
    ['s1.out', 's2.in0'],
    ['v1.out', 's2.in1'],
    ['s2.out', 'out:DOOR'],
  ] as const) {
    await connect(page, a, b);
  }
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-stage', 'escape', { timeout: 5000 });

  // 切到英文再接逃生舱口（中途切换不动桌上的东西）
  const s0 = page.locator('.s0');
  await page.getByTestId('lang-switch').click();
  await expect(s0).toHaveAttribute('data-locale', 'en');
  await expect(page.locator('.circuit')).toHaveAttribute('data-stage', 'escape');
  await page.waitForTimeout(2600); // 切换纸条收起

  // 照守则练习台「并脚」：先把两只脚连起来，再从其中一只脚接一路信号
  for (const [a, b] of [
    ['u1.in0', 'u1.in1'],
    ['in:ALARM', 'u1.in0'],
    ['in:LIFE', 'u2.in0'],
    ['u1.out', 'u2.in1'],
    ['u3.in0', 'u3.in1'],
    ['u2.out', 'u3.in0'],
    ['u3.out', 'out:HATCH'],
  ] as const) {
    await connect(page, a, b);
  }
  await expect(page.locator('.wire[data-state="short"]')).toHaveCount(0);
  await expect(page.locator('.wire[data-state="loop"]')).toHaveCount(0);

  // 试电：只有警报 → u1 的并脚线来电，u2 出电，u3 的并脚线也来电，舱口不开
  await page.locator('.probe-btn[data-input="ALARM"]').click();
  await expect(page.locator('.wire[data-wire="u1.in0~u1.in1"]')).toHaveAttribute('data-state', 'live');
  await expect(page.locator('.wire[data-wire="u3.in0~u3.in1"]')).toHaveAttribute('data-state', 'live');
  await expect(page.locator('.probe-door')).toHaveAttribute('data-open', 'false');
  // 只有活体 → 两根并脚线都没电，舱口来电
  await page.locator('.probe-btn[data-input="ALARM"]').click();
  await page.locator('.probe-btn[data-input="LIFE"]').click();
  await expect(page.locator('.wire[data-wire="u1.in0~u1.in1"]')).toHaveAttribute('data-state', 'dead');
  await expect(page.locator('.wire[data-wire="u3.in0~u3.in1"]')).toHaveAttribute('data-state', 'dead');
  await expect(page.locator('.probe-door')).toHaveAttribute('data-open', 'true');
  await page.waitForTimeout(800); // 新导线晃动停稳
  await boardInView(page);
  await expectNoTerms(page);
  await expectNoOverflow(page, 'tied-pins-en-probe');
  await shot(page, width, '09-tied-pins-en-probe');

  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-done', 'true', { timeout: 5000 });
  await expect(page.locator('.circuit-status')).toContainText('Escape hatch passed');
  await expect(page.locator('.circuit-status')).not.toContainText('loose terminal');
  await expect(page.locator('.sweep tr[data-verdict="ok"]')).toHaveCount(4);
  await boardInView(page);
  await expectNoTerms(page);
  await expectNoOverflow(page, 'tied-pins-en-pass');
  await shot(page, width, '10-tied-pins-en-pass');

  // 切回中文：结论照旧
  await page.getByTestId('lang-switch').click();
  await expect(s0).toHaveAttribute('data-locale', 'zh-CN');
  await expect(page.locator('.circuit-status')).toContainText('逃生舱口验收通过');
  await page.waitForTimeout(2600);
  await boardInView(page);
  await expectNoTerms(page);
  await expectNoOverflow(page, 'tied-pins-zh-pass');
  await shot(page, width, '11-tied-pins-zh-pass');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
