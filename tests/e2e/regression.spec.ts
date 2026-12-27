/**
 * WO-06 · 第一夜端到端回归：两种氛围皮肤各走一遍完整通关，并验证中途拨氛围拨杆不丢进度。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-06';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const hasTerm = (t: string) => BANNED_CASE_INSENSITIVE.test(t) || BANNED_CASE_SENSITIVE.test(t);
/** 深夜值班专用叫法：科技馆皮肤的游玩画面里不该出现（皮肤名与章节名除外）。 */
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

async function shot(page: Page, width: number, name: string): Promise<void> {
  const file = join(OUT, `${width}-${name}.png`);
  await page.screenshot({ path: file });
  report.screenshots.push(file);
}

/** 复盘档案层之外的全部可见文字（控制台挂在 #app 里，逐个取 .s0 的子层）。 */
async function playText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
}

async function expectCleanPlayText(page: Page, skin: 'night-shift' | 'museum'): Promise<void> {
  const text = await playText(page);
  expect(hasTerm(text), `复盘档案之外出现术语：${text.slice(0, 400)}`).toBe(false);
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '').replaceAll('《断电与隔离门》', '');
    const hit = scrubbed.match(NIGHT_ONLY);
    expect(hit?.[0] ?? null, `科技馆皮肤里串了深夜值班的叫法：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

async function boot(page: Page, query: string): Promise<void> {
  await page.goto(`/?${query}`);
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

/** 只凭守则第三至五条，在「门外」区域的日志里找出违规的那一行。 */
async function refute(page: Page): Promise<string> {
  await page.waitForTimeout(2600); // 对讲逐句说完、日志滚完
  const lines = page.locator('.log-line[data-zone="door"]');
  const texts = await lines.allInnerTexts();
  const idx = texts.findIndex((t) => {
    if (t.includes('离线')) return true;
    const temp = t.match(/体感温度 (-?\d+)/);
    if (temp && (Number(temp[1]) < 30 || Number(temp[1]) > 40)) return true;
    const pulse = t.match(/脉搏 (-?\d+)/);
    return !!pulse && (Number(pulse[1]) < 40 || Number(pulse[1]) > 180);
  });
  expect(idx, texts.join('\n')).toBeGreaterThanOrEqual(0);
  await lines.nth(idx).click();
  await page.locator('.objection').click();
  await expect(page.getByTestId('circuit')).toBeVisible();
  return texts[idx]!;
}

const port = (page: Page, id: string) => page.locator(`.port[data-port="${id}"]`);

async function connect(page: Page, a: string, b: string): Promise<void> {
  const before = await page.locator('.wire').count();
  await port(page, a).click();
  await expect(port(page, a)).toHaveClass(/armed/);
  await port(page, b).click();
  await expect(page.locator('.wire')).toHaveCount(before + 1);
}

async function wireBoth(page: Page): Promise<void> {
  await page.locator('.board').scrollIntoViewIfNeeded();
  await connect(page, 'in:LIFE', 's1.in0');
  await connect(page, 'in:PRESSURE', 's1.in1');
  await connect(page, 'in:ALARM', 'v1.in0');
  await connect(page, 's1.out', 's2.in0');
  await connect(page, 'v1.out', 's2.in1');
  await connect(page, 's2.out', 'out:DOOR');
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-stage', 'escape', { timeout: 5000 });
  await connect(page, 'in:ALARM', 'u1.in0');
  await connect(page, 'in:ALARM', 'u1.in1');
  await connect(page, 'in:LIFE', 'u2.in0');
  await connect(page, 'u1.out', 'u2.in1');
  await connect(page, 'u2.out', 'u3.in0');
  await connect(page, 'u2.out', 'u3.in1');
  await connect(page, 'u3.out', 'out:HATCH');
  await page.locator('.selfcheck-lever').click();
  await expect(page.locator('.circuit')).toHaveAttribute('data-done', 'true', { timeout: 5000 });
}

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-regression-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

test('科技馆断电夜：?skin=museum 开机 → 失误盖章 → 一路修好 → 打印机 → 探险复盘', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await boot(page, 'seed=wo06-m&skin=museum');
  const root = page.locator('.s0');
  const sw = page.getByTestId('skin-switch');

  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(sw.locator('.skin-opt[data-on="true"]')).toHaveText('科技馆断电夜');
  await expect(page.locator('.plate-name')).toHaveText('科技馆 · 地下配电值守台');
  await expect(page.locator('.oxygen-label')).toHaveText('应急灯电量');
  await page.locator('.plate').click(); // 解锁声音
  await expectCleanPlayText(page, 'museum');
  await expectNoOverflow(page, 'museum-boot');
  await shot(page, width, '01-museum-boot');

  // 失误：拉错阀
  const goal = await target(page);
  await dial(page, (goal % 31) + 1);
  await page.locator('.valve-lever').click();
  const ending = page.getByTestId('ending');
  await expect(ending.locator('.ending-stamp')).toHaveText('#BE-01 阀门打喷嚏');
  await expect(ending.locator('.ending-filed')).toHaveText('新的失误记录 · 1/6');
  await expect(sw).toHaveAttribute('aria-disabled', 'true');
  await page.waitForTimeout(1300);
  await expectNoOverflow(page, 'museum-ending');
  await shot(page, width, '02-museum-ending');
  await expect(ending).toBeHidden({ timeout: 8000 });
  await expect(sw).toHaveAttribute('aria-disabled', 'false');
  await expect(page.getByTestId('archive-badge')).toContainText('探险失误记录 1/6');

  // 通风口 → 大门广播（拉错后任务卡换了新档位，重新读）
  const goal2 = await solveValve(page);
  await expect(page.getByTestId('court')).toBeVisible();
  await expect(page.locator('.voice-label')).toHaveText('大门广播');
  const line = await refute(page);
  expect(line).toContain('展厅大门外');
  await expect(page.locator('.voice-glitch')).toContainText('讲');
  await expect(page.locator('.voice-cut')).toHaveText('—— 录音机卡带了 ——');
  await page.getByTestId('court').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await expectCleanPlayText(page, 'museum');
  await expectNoOverflow(page, 'museum-court');
  await shot(page, width, '03-museum-court');

  // 大门配电板 → 逃生口
  await wireBoth(page);
  await expect(page.locator('.oxygen-state')).toHaveText('全部修好 · 应急灯省电待命');
  const slip = page.getByTestId('printer-slip');
  await expect(slip).toBeVisible({ timeout: 4000 });
  await expect(page.locator('.printer-note')).toHaveText('打印机「滋滋」吐出一张纸');
  await page.waitForTimeout(1000);
  await expectCleanPlayText(page, 'museum');
  await expectNoOverflow(page, 'museum-printer');
  await shot(page, width, '04-museum-printer');

  // 探险复盘
  await slip.click();
  const debrief = page.getByTestId('debrief');
  await expect(debrief).toBeVisible();
  await expect(debrief.locator('.debrief-sub')).toContainText('守馆员 020');
  await expect(debrief.locator('[data-part="assistant"] .debrief-h')).toHaveText('二 · 大门广播：一个反例就够了');
  await expect(debrief.locator('[data-part="door"] .debrief-h')).toHaveText('三 · 大门：三种零件，八行检查');
  await expect(debrief).toContainText('与非门');
  await expect(debrief.locator('.debrief-tail')).toContainText('展柜');
  const bits = await debrief.locator('.debrief-bits').getAttribute('aria-label');
  expect(bits).toBe(goal2.toString(2).padStart(5, '0'));
  await page.waitForTimeout(4500);
  await expectNoOverflow(page, 'museum-debrief');
  await shot(page, width, '05-museum-debrief');
  await debrief.locator('.debrief-close').last().click();
  await expect(debrief).toBeHidden();

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('深夜值班中途一键拨到科技馆再拨回：进度原样、地址栏同步、档案层打开时拨杆不响应', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await boot(page, 'seed=wo06-n');
  const root = page.locator('.s0');
  const sw = page.getByTestId('skin-switch');
  const note = page.getByTestId('skin-note');

  await expect(root).toHaveAttribute('data-skin', 'night-shift');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.plate-name')).toHaveText('0号地下机房 · 值班控制台');
  await page.locator('.plate').click();

  // 修好通风阀
  const goal = await solveValve(page);
  await expect(page.getByTestId('court')).toBeVisible();
  await expect(page.locator('.bay[data-bay="valve"]')).toHaveAttribute('data-state', 'solved');

  // 拨到科技馆
  await sw.click();
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(root).toHaveAttribute('data-cue', 'toggle');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(note).toBeVisible();
  await expect(note).toHaveText('换好啦：科技馆断电夜。刚才修好的都还在。');
  expect(new URL(page.url()).searchParams.get('skin')).toBe('museum');
  expect(new URL(page.url()).searchParams.get('seed')).toBe('wo06-n');
  await expect(page.locator('.bay[data-bay="valve"]')).toHaveAttribute('data-state', 'solved');
  await expect(page.locator('.valve-order')).toHaveAttribute('data-target', String(goal));
  await expect(page.getByTestId('court')).toBeVisible();
  await expect(page.locator('.voice-label')).toHaveText('大门广播');
  await expect(page.getByTestId('archive-badge')).toContainText('探险失误记录 0/6');
  await page.waitForTimeout(400);
  await expectCleanPlayText(page, 'museum');
  await expectNoOverflow(page, 'switch-to-museum');
  await shot(page, width, '06-switch-to-museum');
  await expect(note).toBeHidden({ timeout: 4000 });

  // 在科技馆皮肤下举证
  const line = await refute(page);
  expect(line).toContain('展厅大门外');

  // 档案层打开时拨杆不响应
  await page.getByTestId('archive-badge').click();
  await expect(page.getByTestId('wall')).toBeVisible();
  await expect(sw).toHaveAttribute('aria-disabled', 'true');
  await sw.dispatchEvent('click');
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wall')).toBeHidden();
  await expect(sw).toHaveAttribute('aria-disabled', 'false');

  // 拨回深夜值班：配电板仍然上电，监控仍是驳回成立
  await sw.click();
  await expect(root).toHaveAttribute('data-skin', 'night-shift');
  await expect(note).toHaveText('已切换至「深夜值班」· 现场进度原样保留');
  expect(new URL(page.url()).searchParams.get('skin')).toBe('night-shift');
  await expect(page.locator('.bay[data-bay="log"]')).toHaveAttribute('data-state', 'solved');
  await expect(page.locator('.voice-cut')).toHaveText('—— 信号中断 ——');
  await expect(page.getByTestId('circuit')).toHaveAttribute('data-live', 'true');
  await expect(page.locator('.oxygen-label')).toHaveText('氧气余量');

  // 接线通关
  await wireBoth(page);
  const slip = page.getByTestId('printer-slip');
  await expect(slip).toBeVisible({ timeout: 4000 });
  await expect(slip).toHaveText('取出《异常复盘档案 #01》');
  await page.waitForTimeout(1000);
  await expectCleanPlayText(page, 'night-shift');
  await expectNoOverflow(page, 'night-cleared');
  await shot(page, width, '07-night-cleared');

  // 通关后也能拨；刷新后仍是拨到的那种夜晚（新开一局）
  await sw.click();
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(page.locator('.oxygen-state')).toHaveText('全部修好 · 应急灯省电待命');
  await page.waitForTimeout(400);
  await expectCleanPlayText(page, 'museum');
  await expectNoOverflow(page, 'museum-cleared');
  await shot(page, width, '08-museum-cleared');
  await page.reload();
  await passBriefing(page);
  await page.locator('.s0[data-booted="true"]').waitFor();
  await expect(page.locator('.s0')).toHaveAttribute('data-skin', 'museum');
  await expect(page.getByTestId('skin-switch')).toHaveAttribute('aria-checked', 'true');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
