/**
 * WO-14（插队单）· 第二夜新手引导双端检查（1440px / 390px）：
 * ① 8 台试手校准：编号清晰、019 便利贴三步、第 1 次封存只亮正确闸刀、真护盖两步拔电 → 自检通过自动进 1024 台巡检，
 *    守则翻到第 3 页、冷却表 12:00 待机，第 1 钳起才走字；灯阵行首标尺与常驻步骤条不遮挡、不溢出；
 * ② 正式巡检：夹偏注记、连偏两钳亮琥珀色预警并「回退至夹偏前」、悬停闸刀虚线预览；
 * ③ 巡检车中途叫停：步数撤回、提示一台一台摸得摸到天亮；
 * ④ 翻阅守则暂停计时（手机抽屉 / 桌面点守则）、4 枚索引贴、第 3 页「重开 8 台试手校准」；
 * ⑤ 科技馆皮肤的试手校准不串台。
 * 截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-14';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const BANNED = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|二分|对手论证|循环不变式|复杂度|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|logarithm/i;
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;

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
  const file = join(OUT, `${width}-n2ux-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

async function expectClean(page: Page, skin: 'night-shift' | 'museum'): Promise<void> {
  const text = await page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
  expect(text.match(BANNED)?.[0] ?? null, `出现术语：${text.slice(0, 300)}`).toBeNull();
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '');
    expect(scrubbed.match(NIGHT_ONLY)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 300)}`).toBeNull();
  }
}

async function boot(page: Page, query: string): Promise<void> {
  await page.goto(`/?night=2&${query}`);
  await passBriefing(page);
  await page.locator('.s0.n2[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
}

async function lohi(page: Page): Promise<[number, number]> {
  const root = page.locator('.s0.n2');
  return [Number(await root.getAttribute('data-lo')), Number(await root.getAttribute('data-hi'))];
}

async function clampAt(page: Page, k: number): Promise<void> {
  const slider = page.getByTestId('n2-clamp');
  await slider.fill(String(k));
  await expect(slider).toHaveValue(String(k));
}

async function probeAt(page: Page, k: number): Promise<void> {
  await clampAt(page, k);
  await page.getByTestId('n2-probe').click();
  await expect(page.getByTestId('n2-reading')).toHaveAttribute('data-verdict', /^(hot|normal)$/);
}

async function probeEven(page: Page): Promise<void> {
  const [lo, hi] = await lohi(page);
  await probeAt(page, lo + Math.floor((hi - lo + 1) / 2) - 1);
}

async function sealCorrect(page: Page): Promise<void> {
  const verdict = await page.getByTestId('n2-reading').getAttribute('data-verdict');
  await page.getByTestId(verdict === 'hot' ? 'n2-seal-right' : 'n2-seal-left').click();
  await expect(page.getByTestId('n2-reading')).not.toHaveAttribute('data-verdict', /.+/);
}

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-night2-onboarding-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

test('8 台试手校准：编号清晰、三步便利贴、只亮正确闸刀、真护盖两步 → 自检通过进 1024 台巡检', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n2');
  await boot(page, 'seed=wo14-cal');

  await expect(root).toHaveAttribute('data-phase', 'calibration');
  await expect(page.locator('.n2-cell')).toHaveCount(8);
  await expect(page.locator('.n2-cell').first()).toHaveText('1');
  await expect(page.locator('.n2-cell').last()).toHaveText('8');
  await expect(page.locator('.n2-bay[data-bay="matrix"] .bay-title')).toHaveText('8 台测试柜 · 2 × 4');
  const note = page.getByTestId('n2-calnote');
  await expect(note).toBeVisible();
  await expect(note).toHaveAttribute('data-cue', 'step1');
  await expect(note).toContainText('把钳子挪到第 4 台');
  await expect(page.getByTestId('n2-cal-skip')).toHaveText('老值班员跳过自检');
  await expect(page.getByTestId('n2-cooling')).toContainText('12:00');
  await expect(page.getByTestId('n2-cooling')).toContainText('待机');
  await expect(page.getByTestId('n2-step')).toContainText('步骤 1/3');
  await expect(page.getByTestId('n2-budget')).toContainText('0/3');
  await expect(page.getByTestId('n2-seal-left')).toBeDisabled();
  await expect(page.getByTestId('n2-seal-right')).toBeDisabled();
  await expect(page.getByTestId('n2-plug')).toBeDisabled();
  await expect(page.getByTestId('n2-cart')).toBeHidden(); // 校准没有巡检车
  // 编号醒目：每一格都量得出至少 28px 宽
  const cellW = await page.locator('.n2-cell').first().evaluate((n) => n.getBoundingClientRect().width);
  expect(cellW).toBeGreaterThan(28);
  await expectClean(page, 'night-shift');
  await expectNoOverflow(page, 'calibration');
  await shot(page, width, '01-calibration', true);

  // 夹偏只提示
  await clampAt(page, 3);
  await expect(page.getByTestId('n2-centered')).toBeHidden();
  await page.getByTestId('n2-probe').click();
  await expect(page.getByTestId('n2-notice')).toContainText('试手只认正中');
  await expect(root).toHaveAttribute('data-probes', '0');
  // 推到第 4 台：左右计数亮绿「正中对齐」
  await clampAt(page, 4);
  await expect(page.locator('.n2-counts')).toHaveAttribute('data-centered', 'true');
  await expect(page.getByTestId('n2-centered')).toContainText('正中对齐');
  await page.getByTestId('n2-probe').click();
  await expect(page.getByTestId('n2-reading')).toHaveAttribute('data-verdict', /^(hot|normal)$/);
  await expect(note).toHaveAttribute('data-cue', 'step2');
  await expect(note).toContainText('温度表只报左边');
  await expect(page.getByTestId('n2-step')).toContainText('步骤 2/3');
  const verdict = await page.getByTestId('n2-reading').getAttribute('data-verdict');
  const good = page.getByTestId(verdict === 'hot' ? 'n2-seal-right' : 'n2-seal-left');
  const bad = page.getByTestId(verdict === 'hot' ? 'n2-seal-left' : 'n2-seal-right');
  await expect(good).toBeEnabled();
  await expect(good).toHaveAttribute('data-guide', 'true');
  await expect(bad).toBeDisabled();
  await expectNoOverflow(page, 'calibration-step2');
  await shot(page, width, '02-calibration-step2', true);
  await good.click();
  await expect(note).toHaveAttribute('data-cue', 'step3');

  await probeEven(page);
  await sealCorrect(page);
  await probeEven(page);
  await sealCorrect(page);
  await expect(page.getByTestId('n2-step')).toContainText('步骤 3/3');
  // 真护盖：第 1 下只掀开
  const plug = page.getByTestId('n2-plug');
  await expect(plug).toHaveText('掀开护盖');
  await plug.click();
  await expect(plug).toHaveAttribute('data-cover', 'open');
  await expect(plug).toHaveText('拔电源');
  await expect(page.getByTestId('n2-plug-armed')).toContainText('护盖已掀开');
  await expectNoOverflow(page, 'calibration-cover');
  await shot(page, width, '03-calibration-cover', true);
  await plug.click();
  await expect(note).toHaveAttribute('data-cue', 'passed');
  await expect(note).toContainText('自检通过');

  // 自动切进 1024 台正式巡检：守则第 3 页、冷却 12:00 待机、行首标尺 1…993
  await expect(root).toHaveAttribute('data-phase', 'patrol', { timeout: 5000 });
  await expect(page.locator('.n2-cell')).toHaveCount(1024);
  await expect(page.getByTestId('n2-budget')).toContainText('0/11');
  await expect(page.getByTestId('rulebook').locator('.paper')).toHaveAttribute('data-page-id', 'seal');
  await expect(page.getByTestId('n2-cooling')).toContainText('12:00');
  await expect(page.getByTestId('n2-cooling')).toContainText('待机');
  const ruler = page.locator('.n2-ruler-no');
  await expect(ruler).toHaveCount(32);
  await expect(ruler.first()).toHaveText('1');
  await expect(ruler.nth(1)).toHaveText('33');
  await expect(ruler.last()).toHaveText('993');
  await expect(page.locator('.n2-grid-hint')).toContainText('可直接点击格子或拖滑轨挪钳子');
  await expect(page.getByTestId('n2-step')).toContainText('步骤 1/3');
  // 标尺与灯阵逐行对齐：第一行、最后一行的中线相差不到半格
  const align = await page.evaluate(() => {
    const labels = Array.from(document.querySelectorAll('.n2-ruler-no'));
    const cells = Array.from(document.querySelectorAll('.n2-cell'));
    const mid = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.top + r.height / 2;
    };
    const cell = cells[0]!.getBoundingClientRect().height;
    return { first: Math.abs(mid(labels[0]!) - mid(cells[0]!)), last: Math.abs(mid(labels[31]!) - mid(cells[992]!)), cell };
  });
  expect(align.first).toBeLessThan(align.cell / 2);
  expect(align.last).toBeLessThan(align.cell / 2);
  // 步骤条不被遮挡：它的中心点上就是它自己
  const covered = await page.getByTestId('n2-step').evaluate((n) => {
    const r = n.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit === n || n.contains(hit);
  });
  if (width >= 900) expect(covered).toBe(true);
  await expectClean(page, 'night-shift');
  await expectNoOverflow(page, 'patrol-start');
  await shot(page, width, '04-patrol-start', true);

  // 第 1 钳下去，冷却表才走字
  await probeEven(page);
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('n2-cooling')).not.toContainText('12:00');
  await expect(page.getByTestId('n2-cooling')).toHaveAttribute('data-pause', 'none');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('正式巡检：夹偏注记、连偏两钳的琥珀色预警与「回退至夹偏前」、悬停闸刀虚线预览', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n2');
  await boot(page, 'seed=wo14-warn');
  await page.getByTestId('n2-cal-skip').click();
  await expect(root).toHaveAttribute('data-phase', 'patrol');
  await expect(page.getByTestId('rulebook').locator('.paper')).toHaveAttribute('data-page-id', 'general');

  // 第 1 钳夹偏：一行注记，还能通关
  await probeAt(page, 400);
  await expect(page.getByTestId('n2-offcenter')).toContainText('已消耗 1 钳容错');
  await expect(page.getByTestId('n2-warn')).toBeHidden();
  // 悬停左闸：将被封存的那一半虚线预览
  await page.getByTestId('n2-seal-left').hover();
  await expect(page.getByTestId('n2-matrix')).toHaveAttribute('data-preview', 'left');
  await shot(page, width, '05-preview-left');
  await page.getByTestId('n2-step').hover();
  await expect(page.getByTestId('n2-matrix')).not.toHaveAttribute('data-preview', /.+/);
  await sealCorrect(page);

  // 第 2 钳又夹偏：读数一回来就亮预警
  const [lo] = await lohi(page);
  await probeAt(page, lo + 2);
  const warn = page.getByTestId('n2-warn');
  await expect(warn).toBeVisible();
  await expect(warn).toContainText('第 12 钳会烧穿');
  await expectNoOverflow(page, 'warn');
  await shot(page, width, '06-warn', true);
  await page.getByTestId('n2-warn-rewind').click();
  await expect(warn).toBeHidden();
  await expect(root).toHaveAttribute('data-probes', '1');
  await expect(page.getByTestId('n2-wasted')).toContainText('第 2 钳');
  await expectClean(page, 'night-shift');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('巡检车：按下后能「叫停巡检车」，摸过的步数撤回；回主控大厅一直能按', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n2');
  await boot(page, 'seed=wo14-cart');
  await page.getByTestId('n2-cal-skip').click();
  await expect(root).toHaveAttribute('data-phase', 'patrol');

  const cart = page.getByTestId('n2-cart');
  await cart.click();
  await expect(root).toHaveAttribute('data-cart', 'running');
  await expect(cart).toHaveText('叫停巡检车');
  await expect(cart).toBeEnabled();
  await expect(page.getByTestId('exit')).toHaveAttribute('aria-disabled', 'false');
  await page.waitForTimeout(1300);
  await shot(page, width, '07-cart-running');
  await cart.click();
  await expect(root).toHaveAttribute('data-cart', 'idle');
  await expect(root).toHaveAttribute('data-probes', '0');
  await expect(root).toHaveAttribute('data-lo', '1');
  await expect(page.getByTestId('n2-notice')).toContainText('1024 台得摸到天亮');
  await expect(page.locator('.n2-cell.sealed')).toHaveCount(0);
  await expectNoOverflow(page, 'cart-halted');
  await shot(page, width, '08-cart-halted', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('守则：翻阅时暂停计时、4 枚索引贴、第 3 页重开 8 台试手校准', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport!.width;
  const mobile = width < 900;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n2');
  await boot(page, 'seed=wo14-book');
  await page.getByTestId('n2-cal-skip').click();
  await expect(root).toHaveAttribute('data-phase', 'patrol');
  await probeEven(page); // 起表
  await sealCorrect(page);
  const cooling = page.getByTestId('n2-cooling');
  await expect(cooling).toHaveAttribute('data-pause', 'none');

  const folder = page.getByTestId('rulebook');
  if (mobile) await folder.locator('.folder-handle').click();
  await expect(folder.getByTestId('n2-tabs').locator('.n2-tab')).toHaveCount(4);
  await folder.getByTestId('n2-tab-verify').click();
  await expect(folder.locator('.paper')).toHaveAttribute('data-page-id', 'verify');
  await expect(cooling).toHaveAttribute('data-pause', 'book');
  await expect(cooling).toContainText('翻阅守则 · 计时暂停');
  const frozen = await cooling.locator('.oxygen-clock').innerText();
  await page.waitForTimeout(1300);
  await expect(cooling.locator('.oxygen-clock')).toHaveText(frozen);
  await folder.getByTestId('n2-tab-patrol').click();
  await expect(folder.locator('.paper')).toHaveAttribute('data-page-id', 'patrol');
  await folder.getByTestId('n2-tab-general').click();
  await expect(folder.locator('.paper')).toHaveAttribute('data-page-id', 'general');
  await expectNoOverflow(page, 'book-tabs');
  await shot(page, width, '09-book-tabs');

  // 第 3 页：重开 8 台试手校准（下过正式钳，要按两次）
  await folder.locator('[data-dir="next"]').click();
  await expect(folder.locator('.paper')).toHaveAttribute('data-page-id', 'seal');
  const replay = folder.getByTestId('n2-replay');
  await expect(replay).toBeVisible();
  await replay.click();
  await expect(replay).toHaveAttribute('data-confirm', 'true');
  await shot(page, width, '10-replay-confirm');
  await replay.click();
  await expect(root).toHaveAttribute('data-phase', 'calibration');
  await expect(page.locator('.n2-cell')).toHaveCount(8);

  // 合上守则 / 点控制台：恢复计时（试手校准里是待机）
  if (mobile) await page.keyboard.press('Escape');
  await page.getByTestId('n2-step').click();
  await expect(cooling).toHaveAttribute('data-pause', 'idle');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('科技馆皮肤的试手校准：不串台、不溢出', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await boot(page, 'skin=museum&seed=wo14-museum');
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-phase', 'calibration');
  await expect(page.getByTestId('n2-cal-skip')).toHaveText('老守馆员跳过试手');
  await expect(page.getByTestId('n2-calnote')).toContainText('把夹子挪到第 4 个');
  await expectClean(page, 'museum');
  await expectNoOverflow(page, 'museum-calibration');
  await shot(page, width, '11-museum-calibration', true);
  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
