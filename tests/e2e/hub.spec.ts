/**
 * WO-07 · B1 主控大厅与本地存档：电梯面板、锁层原因、下楼进入第一夜、档案柜跨局保留、
 * 离岗两次确认、已交班红章与检修层、科技馆皮肤大厅、氛围与扬声器偏好、撕档。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-07';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const SAVE_KEY = 'sector0.save.v1';
const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const hasTerm = (t: string) => BANNED_CASE_INSENSITIVE.test(t) || BANNED_CASE_SENSITIVE.test(t);
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲/;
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

async function shot(page: Page, width: number, name: string, fullPage = false): Promise<void> {
  const file = join(OUT, `${width}-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
}

async function expectClean(page: Page, skin: 'night-shift' | 'museum'): Promise<void> {
  const text = await visibleText(page);
  expect(hasTerm(text), `出现术语：${text.slice(0, 400)}`).toBe(false);
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '').replaceAll('《断电与隔离门》', '');
    expect(scrubbed.match(NIGHT_ONLY)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

async function openHall(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await page.getByTestId('hall').waitFor();
  await page.waitForTimeout(300);
}

async function waitConsole(page: Page): Promise<void> {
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

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-hub-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

test('大厅 → 锁层原因 → 下到 B2 → 出事入柜 → 两次确认离岗 → 档案柜跨局保留', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);

  // 新档：只有 B2 亮着
  await openHall(page);
  await expect(page.locator('.plate-name')).toHaveText('0号地下机房 · B1 主控大厅');
  await expect(page.getByTestId('floor-1')).toHaveAttribute('data-status', 'open');
  for (const n of [2, 3, 4]) await expect(page.getByTestId(`floor-${n}`)).toHaveAttribute('data-status', 'locked');
  // 锁着的楼层不是禁用按钮：照样能按，按下说明原因
  await expect(page.getByTestId('floor-3')).toHaveAttribute('data-enter', 'false');
  await expect(page.getByTestId('floor-3')).not.toHaveAttribute('aria-disabled', /.*/);
  await expect(page.getByTestId('floor-2')).toContainText('第二夜《1024 号幽灵节点》');
  await expect(page.locator('.tally-text')).toHaveText('异常死亡档案 · 四层合计 0/24');
  await expect(page.locator('.hall-nostore')).toBeHidden();
  await expectClean(page, 'night-shift');
  await expectNoOverflow(page, 'hall-new');
  await shot(page, width, '01-hall-new', true);

  // 暗按钮照样能按，状态条写出原因
  await page.getByTestId('floor-3').click();
  await expect(page.getByTestId('lift-status')).toHaveText('电梯不停 B4：先交完上一层的班。');
  await expect(page).toHaveURL(/\/(\?.*)?$/);
  await expect(page.getByTestId('hall')).toBeVisible();
  await expectNoOverflow(page, 'hall-locked');
  await shot(page, width, '02-hall-locked');

  // 下到 B2：电梯门合拢 → 第一夜控制台
  await page.getByTestId('floor-1').click();
  await expect(page.getByTestId('lift-status')).toHaveText('电梯下行……');
  await expect(page.getByTestId('hall')).toHaveAttribute('data-going', 'night-1');
  await waitConsole(page);
  expect(new URL(page.url()).searchParams.get('night')).toBe('1');
  await expect(page.getByTestId('archive-badge')).toContainText('异常死亡档案 0/6');
  const exit = page.getByTestId('exit');
  await expect(exit).toHaveText('回主控大厅');

  // 故意拉错阀 → 新档案入柜
  const goal = Number(await page.locator('.valve-order').getAttribute('data-target'));
  await dial(page, (goal % 31) + 1);
  await page.locator('.valve-lever').click();
  await expect(page.getByTestId('ending').locator('.ending-filed')).toHaveText('新档案入柜 · 1/6');
  await expect(exit).toHaveAttribute('aria-disabled', 'true'); // 盖章演出中不能离岗
  await expect(page.getByTestId('ending')).toBeHidden({ timeout: 6000 });

  // 有现场：第一次按只提示，第二次才离开
  await exit.click();
  await expect(exit).toHaveText('再按一次离岗：本层现场不保留');
  await expect(page.locator('.s0[data-booted="true"]')).toBeVisible();
  await expectNoOverflow(page, 'exit-confirm');
  await shot(page, width, '03-exit-confirm');
  await exit.click();
  await page.getByTestId('hall').waitFor();
  await expect(page.locator('.tally-text')).toHaveText('异常死亡档案 · 四层合计 1/24');
  await expect(page.locator('.tally-row[data-night="night-1"]')).toHaveAttribute('data-count', '1');
  await expectNoOverflow(page, 'hall-after-death');
  await shot(page, width, '04-hall-after-death');

  // 刷新后仍在；再下 B2，档案柜里那份档案还在；没动过现场时一次即走
  await page.reload();
  await page.getByTestId('hall').waitFor();
  await expect(page.locator('.tally-text')).toHaveText('异常死亡档案 · 四层合计 1/24');
  await page.getByTestId('floor-1').click();
  await waitConsole(page);
  await expect(page.getByTestId('archive-badge')).toContainText('异常死亡档案 1/6');
  await page.getByTestId('archive-badge').click();
  await expect(page.locator('.wall-card[data-filed="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByTestId('exit').click();
  await page.getByTestId('hall').waitFor();

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('已交班：B2、B3 盖红章、显示最快用时；B4 可接班、B5 先锁；坏存档不白屏；撕档两次确认', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await openHall(page);
  await page.evaluate(
    ([key, value]) => window.localStorage.setItem(key!, value!),
    [
      SAVE_KEY,
      JSON.stringify({
        version: 1,
        skin: null,
        muted: false,
        nights: {
          'night-1': { cleared: true, bestMs: 431_000, collected: ['BE-01', 'BE-02', 'BE-04'] },
          'night-2': { cleared: true, bestMs: 300_000, collected: [] },
        },
      }),
    ],
  );
  await page.reload();
  await page.getByTestId('hall').waitFor();
  const b2 = page.getByTestId('floor-1');
  await expect(b2).toHaveAttribute('data-status', 'cleared');
  await expect(b2.locator('.floor-stamp')).toBeVisible();
  await expect(b2.locator('.floor-state')).toHaveText('已交班 · 最快 07:11');
  // WO-13 第二夜封版：B3 交过班同样盖章；WO-20 第三夜封版：B4 可接班，B5 还在施工（上一层没交班，先锁着）
  await expect(page.getByTestId('floor-2')).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('floor-2').locator('.floor-state')).toHaveText('已交班 · 最快 05:00');
  await expect(page.getByTestId('floor-3')).toHaveAttribute('data-status', 'open');
  await expect(page.getByTestId('floor-3').locator('.floor-state')).toHaveText('可接班');
  await expect(page.getByTestId('floor-4')).toHaveAttribute('data-status', 'locked');
  await page.getByTestId('floor-4').click();
  await expect(page.getByTestId('lift-status')).toHaveText('电梯不停 B5：先交完上一层的班。');
  await expect(page.locator('.tally-text')).toHaveText('异常死亡档案 · 四层合计 3/24');
  await expectClean(page, 'night-shift');
  await expectNoOverflow(page, 'hall-cleared');
  await shot(page, width, '05-hall-cleared', true);

  // 撕档：第一次只提示
  const reset = page.getByTestId('hall-reset');
  await expect(reset).toHaveText('撕掉交接记录');
  await reset.click();
  await expect(reset).toHaveText('再按一次：撕掉全部交接记录');
  await reset.click();
  await expect(page.getByTestId('lift-status')).toHaveText('交接记录已撕掉。');
  await expect(page.locator('.tally-text')).toHaveText('异常死亡档案 · 四层合计 0/24');
  await expect(b2).toHaveAttribute('data-status', 'open');
  expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBeNull();

  // 坏存档：当新档
  await page.evaluate((key) => window.localStorage.setItem(key, '{broken'), SAVE_KEY);
  await page.reload();
  await page.getByTestId('hall').waitFor();
  await expect(page.locator('.tally-text')).toHaveText('异常死亡档案 · 四层合计 0/24');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('科技馆：?skin=museum 大厅不串台；拨氛围与关扬声器写进存档，裸地址回来仍记得', async ({ page }, testInfo) => {
  test.setTimeout(45_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);

  await openHall(page, '?skin=museum');
  await expect(page.getByTestId('hall')).toHaveAttribute('data-skin', 'museum');
  await expect(page.locator('.plate-name')).toHaveText('科技馆 · 地下一层电梯厅');
  await expect(page.getByTestId('floor-1')).toContainText('地下二层 · 配电值守台');
  await expect(page.getByTestId('floor-4')).toContainText('第四夜《对讲机里的伙伴》');
  await page.getByTestId('floor-2').click();
  await expect(page.getByTestId('lift-status')).toHaveText('电梯不去地下三层：先完成上一层。');
  await expect(page.locator('.tally-text')).toHaveText('探险失误记录 · 四层合计 0/24');
  await expectClean(page, 'museum');
  await expectNoOverflow(page, 'hall-museum');
  await shot(page, width, '06-hall-museum', true);

  // 带 ?skin= 的课堂链接不改写存档
  await page.getByTestId('floor-1').click();
  await waitConsole(page);
  await expect(page.locator('.s0')).toHaveAttribute('data-skin', 'museum');
  await expect(page.getByTestId('exit')).toHaveText('回电梯厅');
  await expectClean(page, 'museum');
  await expectNoOverflow(page, 'console-museum-exit');
  await shot(page, width, '07-console-museum');
  expect(await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)).toBeNull();

  // 裸地址进第一夜，亲手拨到科技馆、关掉扬声器
  await page.goto('/?night=1');
  await waitConsole(page);
  await expect(page.locator('.s0')).toHaveAttribute('data-skin', 'night-shift');
  await page.getByTestId('skin-switch').click();
  await expect(page.locator('.s0')).toHaveAttribute('data-skin', 'museum');
  await page.getByTestId('speaker').click();
  await expect(page.getByTestId('speaker')).toHaveText('喇叭：关');
  const saved = JSON.parse((await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)) ?? '{}');
  expect(saved.skin).toBe('museum');
  expect(saved.muted).toBe(true);

  // 裸地址回来：大厅是科技馆；再下楼扬声器仍是关
  await openHall(page);
  await expect(page.getByTestId('hall')).toHaveAttribute('data-skin', 'museum');
  await page.getByTestId('floor-1').click();
  await waitConsole(page);
  await expect(page.locator('.s0')).toHaveAttribute('data-skin', 'museum');
  await expect(page.getByTestId('speaker')).toHaveText('喇叭：关');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
