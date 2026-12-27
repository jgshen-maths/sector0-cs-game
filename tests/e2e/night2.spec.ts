/**
 * WO-10 · 第二夜 B3 机柜间控制台（直链 ?night=2；WO-13 封版后大厅也能下）：
 * 开机字幕 → 灯阵与仪表台 → 拔早了（BE-11）→ 照读数拉错闸（BE-08）→ 举错证（BE-10）
 * → 一路推平钳子、认出回声举证驳回、收到 1 台拔电源交班；
 * 交给巡检车（BE-07）与倒带落点；敲柜门（BE-12，假时钟快进 6 分钟）；科技馆皮肤不串台。
 * WO-12：交班后柜门弹开、翻工牌、打印机吐纸、《异常复盘档案 #02》；档案柜 · B3 覆盖层；扬声器。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-10';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|二分|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const hasTerm = (t: string) => BANNED_CASE_INSENSITIVE.test(t) || BANNED_CASE_SENSITIVE.test(t);
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;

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
  const file = join(OUT, `${width}-n2-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

async function expectClean(page: Page, skin: 'night-shift' | 'museum'): Promise<void> {
  // 复盘档案（WO-12）允许术语，扫描时排除
  const text = await page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
  expect(hasTerm(text), `出现术语：${text.slice(0, 400)}`).toBe(false);
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '');
    expect(scrubbed.match(NIGHT_ONLY)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

async function openB3(page: Page, query: string): Promise<void> {
  await page.goto(`/?night=2&${query}`);
  await page.locator('.s0.n2').waitFor();
}

async function waitBooted(page: Page): Promise<void> {
  await passBriefing(page);
  await page.locator('.s0.n2[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
  await skipSelfTest(page); // WO-14：这些用例都从 1024 台正式巡检开始
}

async function lohi(page: Page): Promise<[number, number]> {
  const root = page.locator('.s0.n2');
  return [Number(await root.getAttribute('data-lo')), Number(await root.getAttribute('data-hi'))];
}

/** 看着左右台数，把钳子推平再下钳。 */
async function probeEven(page: Page): Promise<void> {
  const [lo, hi] = await lohi(page);
  const k = lo + Math.floor((hi - lo + 1) / 2) - 1;
  const slider = page.getByTestId('n2-clamp');
  await slider.fill(String(k));
  await expect(slider).toHaveValue(String(k));
  await expect(page.getByTestId('n2-clamp-at')).toContainText(String(k));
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

/** 屏幕上能看到的：读数描框那一段落进了哪一行封存记录。 */
async function rowUnderFrame(page: Page): Promise<number | null> {
  const { from, to } = await readingRange(page);
  const rows = await page
    .getByTestId('n2-row')
    .evaluateAll((els) => els.map((e) => [Number((e as HTMLElement).dataset.from), Number((e as HTMLElement).dataset.to)]));
  const i = rows.findIndex(([a, b]) => from <= b! && a! <= to);
  return i < 0 ? null : i;
}

async function sealCorrect(page: Page): Promise<void> {
  const { verdict } = await readingRange(page);
  await page.getByTestId(verdict === 'hot' ? 'n2-seal-right' : 'n2-seal-left').click();
  await expect(page.getByTestId('n2-reading')).not.toHaveAttribute('data-verdict', /.+/);
}

async function waitRewind(page: Page): Promise<void> {
  await expect(page.getByTestId('ending')).toBeHidden({ timeout: 7000 });
  await expect(page.locator('.s0.n2')).not.toHaveAttribute('data-ending', /.+/);
}

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-night2-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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

test('B3 直链：开机 → 三种出事入柜 → 推平钳子、举证驳回回声 → 收到 1 台拔电源交班', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);

  // 新档：B3 是锁层（先交完 B2，WO-13 封版后交完 B2 才停 B3）
  await page.goto('/');
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('floor-2')).toHaveAttribute('data-enter', 'false');

  await openB3(page, 'seed=wo10-e2e');
  await expect(page.getByTestId('briefing')).toBeVisible();
  await page.waitForTimeout(900);
  await shot(page, width, '01-boot');
  await waitBooted(page);
  await expect(page.locator('.plate-name')).toHaveText('0号地下机房 · B3 机柜间');
  await expect(page.getByTestId('n2-archive')).toContainText('0/6');
  await expect(page.locator('.n2-cell')).toHaveCount(1024);
  await expect(page.locator('.n2-cell.sealed')).toHaveCount(0);
  await expect(page.getByTestId('n2-clamp')).toHaveValue('1'); // 钳子停在第一台，不默认放正中
  await expect(page.getByTestId('n2-budget')).toContainText('0/11');
  await expectClean(page, 'night-shift');
  await expectNoOverflow(page, 'console');
  await shot(page, width, '02-console', true);

  // 拔早了 → BE-11
  await pullPlug(page);
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-ending', 'BE-11');
  await expect(page.getByTestId('ending').locator('.ending-filed')).toHaveText('新档案入柜 · 1/6');
  await expect(page.getByTestId('exit')).toHaveAttribute('aria-disabled', 'true');
  await page.waitForTimeout(700); // 盖章落下的放大动画走完再量
  await expectNoOverflow(page, 'stamp-BE-11');
  await shot(page, width, '03-stamp-BE-11');
  await waitRewind(page);
  await expect(page.getByTestId('n2-archive')).toContainText('1/6');
  await expect(page.locator('.n2-archive .archive-lamps i.lit')).toHaveCount(1);

  // 第 1 钳：温度表读数描框，按读数拉闸
  await probeEven(page);
  const first = await readingRange(page);
  await expect(page.locator('.n2-cell.f')).toHaveCount(first.to - first.from + 1);
  await expect(page.getByTestId('n2-seal-left')).toContainText(`封存第 ${first.from}–${first.to} 台`);
  await expectNoOverflow(page, 'reading');
  await shot(page, width, '04-reading', true);
  await sealCorrect(page);
  await expect(page.getByTestId('n2-row')).toHaveCount(1);
  await expect(page.locator('.n2-cell.sealed')).toHaveCount(512);
  await expect(page.getByTestId('n2-clamp')).toHaveValue(String((await lohi(page))[0])); // 封存后退回段首

  // 第 2 钳（真读数）：先故意封偏热的那一段 → BE-08，再拿记录举错证 → BE-10；倒带后读数仍挂着
  await probeEven(page);
  const second = await readingRange(page);
  await page.getByTestId(second.verdict === 'hot' ? 'n2-seal-left' : 'n2-seal-right').click();
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-ending', 'BE-08');
  await shot(page, width, '05-stamp-BE-08');
  await waitRewind(page);
  await expect(page.getByTestId('n2-reading')).toHaveAttribute('data-verdict', second.verdict);
  await page.getByTestId('n2-row').first().click();
  await expect(page.getByTestId('n2-row').first()).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('n2-present').click();
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-ending', 'BE-10');
  await waitRewind(page);
  await expect(page.getByTestId('n2-archive')).toContainText('3/6');
  await sealCorrect(page);

  // 一路收下去：描框落进封存记录 → 点那一行举证驳回
  let echoShot = false;
  for (let guard = 0; guard < 20; guard++) {
    const [lo, hi] = await lohi(page);
    if (lo === hi) break;
    await probeEven(page);
    const row = await rowUnderFrame(page);
    if (row === null) {
      await sealCorrect(page);
      continue;
    }
    const before = await page.getByTestId('n2-budget').innerText();
    await page.getByTestId('n2-row').nth(row).click();
    await page.getByTestId('n2-present').click();
    await expect(page.getByTestId('n2-overrule')).toBeVisible();
    await expect(page.getByTestId('n2-overrule')).toContainText('第七条');
    await expect(page.locator('.n2-struck del.ink-strike').first()).toBeVisible();
    expect(await page.getByTestId('n2-budget').innerText()).not.toBe(before); // 这一钳退回
    if (!echoShot) {
      await page.waitForTimeout(400);
      await expectNoOverflow(page, 'overrule');
      await shot(page, width, '06-overrule', true);
      echoShot = true;
    }
  }
  const probes = Number(await page.locator('.s0.n2').getAttribute('data-probes'));
  report.probes.push(probes);
  expect(probes).toBeLessThanOrEqual(10);
  await expect(page.getByTestId('n2-lit')).toContainText('只剩');
  await pullPlug(page);
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('n2-cleared')).toBeVisible();
  await expect(page.locator('.n2-cell.sealed')).toHaveCount(1024); // 最后一盏也熄了
  await expect(page.getByTestId('n2-lit')).toContainText('已断电');
  await expect(page.getByTestId('n2-remark')).toHaveAttribute('data-remark', 'farewell');
  await expectClean(page, 'night-shift');
  await expectNoOverflow(page, 'cleared');
  await shot(page, width, '07-cleared', true);

  // 交班后离开不用确认；档案留在存档里
  await page.getByTestId('exit').click();
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('floor-2')).toHaveAttribute('data-status', 'cleared'); // WO-13 封版：交过的班留章
  await openB3(page, 'seed=wo10-e2e-again');
  await waitBooted(page);
  await expect(page.getByTestId('n2-archive')).toContainText('3/6');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('交给巡检车：一台一台摸到烧穿（BE-07），倒带标出夹偏的那一钳；有现场时离岗要按两次', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await openB3(page, 'seed=wo10-cart');
  await waitBooted(page);
  await expect(page.getByTestId('n2-remark')).toHaveAttribute('data-remark', 'offerSweep');

  await page.getByTestId('n2-cart').click();
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-cart', 'running');
  await expect(page.getByTestId('n2-probe')).toBeDisabled();
  await page.waitForTimeout(900);
  await expectNoOverflow(page, 'cart-running');
  await shot(page, width, '08-cart-running');
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-ending', 'BE-07', { timeout: 10_000 });
  await shot(page, width, '09-stamp-BE-07');
  await waitRewind(page);
  await expect(page.getByTestId('n2-wasted')).toBeVisible();
  await expect(page.getByTestId('n2-wasted')).toContainText('第');
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-cart', 'idle');
  await expect(page.getByTestId('n2-clamp')).toHaveValue(String((await lohi(page))[0])); // 倒带后钳子回到段首
  await expectClean(page, 'night-shift');
  await expectNoOverflow(page, 'wasted');
  await shot(page, width, '10-wasted', true);

  const exit = page.getByTestId('exit');
  await exit.click();
  await expect(exit).toHaveText('再按一次离岗：本层现场不保留');
  await shot(page, width, '11-exit-confirm');
  await exit.click();
  await page.getByTestId('hall').waitFor();

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('冷却过半：第三排有人敲柜门，按「过去看看」离岗（BE-12）', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await page.clock.install();
  await openB3(page, 'seed=wo10-knock');
  await page.clock.runFor(2500);
  await passBriefing(page);
  await page.locator('.s0.n2[data-booted="true"]').waitFor();
  await skipSelfTest(page);
  await expect(page.getByTestId('n2-knock')).toBeHidden();
  await probeEven(page); // WO-14：冷却表从第 1 钳起才走字
  await page.clock.runFor('06:02');
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-knocked', 'true');
  await expect(page.getByTestId('n2-knock')).toBeVisible();
  await expect(page.locator('.n2-cell.k')).toHaveCount(1);
  await expect(page.getByTestId('n2-cooling')).toContainText(/0[56]:\d\d/);
  await expectNoOverflow(page, 'knock');
  await shot(page, width, '12-knock', true);
  await page.getByTestId('n2-knock-go').click();
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-ending', 'BE-12');
  await shot(page, width, '13-stamp-BE-12');
  await page.clock.runFor(4500);
  await expect(page.locator('.s0.n2')).not.toHaveAttribute('data-ending', /.+/);
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-status', 'searching');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('科技馆皮肤：同一块控制台换说法，不串台、不溢出', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  await openB3(page, 'skin=museum&seed=wo10-museum');
  await waitBooted(page);
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-skin', 'museum');
  await expect(page.getByTestId('n2-archive')).toContainText('地下三层');
  await probeEven(page);
  await expectClean(page, 'museum');
  await expectNoOverflow(page, 'museum');
  await shot(page, width, '14-museum', true);
  await pullPlug(page);
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-ending', 'BE-11');
  await expectClean(page, 'museum');
  await shot(page, width, '15-museum-stamp');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('守则夹 #02：翻遍 6 页、登记表本班一行随现场走、提示旁翻到对应条款、红笔圈出手里那行记录（WO-11）', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const mobile = width < 900;
  const errors = watchErrors(page);
  await openB3(page, 'seed=wo11-book');
  await waitBooted(page);

  const folder = page.getByTestId('rulebook');
  const count = folder.locator('.folder-count');
  if (mobile) {
    await expect(folder.locator('.folder-body')).toBeHidden();
    await folder.locator('.folder-handle').click();
  }
  await expect(folder.locator('.folder-body')).toBeVisible();
  await expect(count).toHaveText('第 2 / 6 页'); // WO-14：跳过自检进巡检，守则停在第 2 页总则
  await folder.getByTestId('n2-tab-cover').click(); // 第一枚索引贴回封面
  await expect(count).toHaveText('第 1 / 6 页');
  await expect(folder).toContainText('夜班巡检守则 #02');
  await expect(folder).toContainText('019 已签收');
  for (let i = 1; i <= 6; i++) {
    await expect(count).toHaveText(`第 ${i} / 6 页`);
    await expectClean(page, 'night-shift');
    await expectNoOverflow(page, `book-p${i}`);
    if (i === 1) await shot(page, width, '16-book-cover');
    if (i === 3) {
      await expect(folder.getByTestId('sketch')).toBeVisible();
      await expect(folder).toContainText('左边偏热 → 热源在左边 → 拉右闸');
      await shot(page, width, '17-book-sketch');
    }
    if (i === 4) await expect(folder).toContainText('第七条：已封存的区段不会再发热');
    if (i < 6) {
      await folder.locator('[data-dir="next"]').click();
      await page.waitForTimeout(450);
    }
  }
  await expect(folder.getByTestId('patrol')).toBeVisible();
  await expect(folder).toContainText('019 · 第 10 钳：它在敲门。');
  await expect(folder.locator('[data-testid="patrol-you"] .patrol-probes')).toHaveText('0');
  await shot(page, width, '18-book-patrol');
  await expect(folder.locator('[data-dir="next"]')).toBeDisabled();
  if (mobile) {
    await page.keyboard.press('Escape');
    await expect(folder.locator('.folder-body')).toBeHidden();
  }

  // 下一钳：登记表本班一行「下钳 1」
  await probeEven(page);
  await expect(folder.locator('[data-testid="patrol-you"] .patrol-probes')).toHaveText('1');
  await expect(folder.locator('[data-testid="patrol-you"] .patrol-seals')).toHaveText('0');

  // 读数挂着时再下钳：提示第五条，旁边「翻开守则 · 第 3 页」
  await page.getByTestId('n2-probe').click();
  await expect(page.getByTestId('n2-notice')).toContainText('第三、四页'); // WO-14：中性指引，不再引人去拉闸
  const book = page.getByTestId('n2-notice-book');
  await expect(book).toHaveText('翻开守则 · 第 3 页');
  await book.click();
  await expect(folder.locator('.folder-body')).toBeVisible();
  await expect(count).toHaveText('第 3 / 6 页');
  await expect(folder.locator('.paper')).toHaveAttribute('data-page-id', 'seal');
  await page.waitForTimeout(450);
  await expectNoOverflow(page, 'notice-book');
  await shot(page, width, '19-notice-book');
  if (mobile) await page.keyboard.press('Escape');

  // 封存一段：翻回登记表，本班「封存 1」
  await sealCorrect(page);
  if (mobile) await folder.locator('.folder-handle').click();
  for (let i = 3; i < 6; i++) {
    await folder.locator('[data-dir="next"]').click();
    await page.waitForTimeout(450);
  }
  await expect(count).toHaveText('第 6 / 6 页');
  await expect(folder.locator('[data-testid="patrol-you"] .patrol-probes')).toHaveText('1');
  await expect(folder.locator('[data-testid="patrol-you"] .patrol-seals')).toHaveText('1');
  if (mobile) await page.keyboard.press('Escape');
  await expect(page.getByTestId('n2-present')).toHaveAttribute('data-ready', 'false');

  // 下一钳之后点一行封存记录：灯阵上红笔圈出那一段，举证钮亮起；再点一次放下
  await probeEven(page);
  const row = page.getByTestId('n2-row').first();
  const from = Number(await row.getAttribute('data-from'));
  const to = Number(await row.getAttribute('data-to'));
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.n2-cell.e')).toHaveCount(to - from + 1);
  await expect(page.getByTestId('n2-present')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByTestId('n2-present-hint')).toContainText(`第 ${from}–${to} 台`);
  await expectNoOverflow(page, 'held-row');
  await shot(page, width, '20-held-row', true);
  await row.click();
  await expect(page.locator('.n2-cell.e')).toHaveCount(0);
  await expect(page.getByTestId('n2-present')).toHaveAttribute('data-ready', 'false');

  // 中途拨成英文：守则夹跟着换
  await page.getByTestId('lang-switch').click();
  await expect(page.locator('.s0.n2')).toHaveAttribute('data-locale', 'en');
  await expect(count).toHaveText('Page 6 / 6');
  await expect(folder).toContainText('Patrol register');
  await expect(folder.locator('[data-testid="patrol-you"] .patrol-probes')).toHaveText('2');
  await expectNoOverflow(page, 'book-en');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

/** 从正中间夹、认出回声就举证驳回，一路收到只剩 1 台（WO-12 用例共用）。 */
async function solveToOne(page: Page): Promise<void> {
  for (let guard = 0; guard < 20; guard++) {
    const [lo, hi] = await lohi(page);
    if (lo === hi) return;
    await probeEven(page);
    const row = await rowUnderFrame(page);
    if (row === null) {
      await sealCorrect(page);
      continue;
    }
    await page.getByTestId('n2-row').nth(row).click();
    await page.getByTestId('n2-present').click();
    await expect(page.getByTestId('n2-overrule')).toBeVisible();
  }
}

test('交班演出与复盘档案 #02：柜门弹开、翻工牌、打印机吐纸、档案柜 · B3、扬声器（WO-12）', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport!.width;
  const errors = watchErrors(page);
  const root = page.locator('.s0.n2');

  await openB3(page, 'seed=wo12-e2e');
  await waitBooted(page);
  await expect(page.getByTestId('speaker')).toBeVisible();
  await expect(page.getByTestId('speaker')).toHaveText('扬声器：开');
  await expect(root).toHaveAttribute('data-audio', /^(on|locked)$/);

  // 档案柜是空的：6 格只露编号
  await page.getByTestId('n2-archive').click();
  await expect(page.getByTestId('wall')).toBeVisible();
  await expect(root).toHaveAttribute('data-layer', 'wall');
  await expect(page.locator('.wall-title')).toHaveText('异常死亡档案柜 · B3');
  await expect(page.locator('.wall-card[data-filed="true"]')).toHaveCount(0);
  await expect(page.locator('.wall-card')).toHaveCount(6);
  await expect(page.getByTestId('n2-probe')).toBeDisabled(); // 层开着时台面不响应
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wall')).toBeHidden();
  await expect(root).not.toHaveAttribute('data-layer', /.+/);

  // 出一次事（拔早了 → #BE-11），盖章一声；再一路收到 1 台
  await pullPlug(page);
  await expect(root).toHaveAttribute('data-ending', 'BE-11');
  await expect(root).toHaveAttribute('data-cue', 'ending.BE-11');
  await waitRewind(page);
  await expect(root).toHaveAttribute('data-cue', 'rewind');
  await probeEven(page);
  await expect(root).toHaveAttribute('data-cue', /^n2\.(hot|normal)$/);
  await sealCorrect(page);
  await expect(root).toHaveAttribute('data-cue', 'n2.seal');
  await solveToOne(page);
  await pullPlug(page);
  await expect(root).toHaveAttribute('data-status', 'cleared');

  // 柜门自己弹开：纸带 + 019 工牌，翻过来才看到背面
  const cabinet = page.getByTestId('n2-cabinet');
  await expect(cabinet).toBeVisible({ timeout: 4000 });
  await expect(root).toHaveAttribute('data-cabinet', 'open');
  const ghost = (await lohi(page))[0];
  await expect(cabinet).toContainText(`第 ${ghost} 台的柜门自己弹开了`);
  await expect(cabinet.locator('.n2-tape i')).toHaveCount(36);
  await expect(cabinet).not.toContainText('我在 B4');
  await expectClean(page, 'night-shift');
  await cabinet.scrollIntoViewIfNeeded();
  await expectNoOverflow(page, 'cabinet');
  await shot(page, width, '21-cabinet');
  await page.getByTestId('n2-badge').click();
  await expect(page.getByTestId('n2-badge')).toHaveAttribute('data-flipped', 'true');
  await expect(cabinet).toContainText('如果你看到这张工牌，我在 B4。');
  await expect(root).toHaveAttribute('data-cue', 'n2.flip');
  await page.waitForTimeout(450);
  await expectNoOverflow(page, 'badge-back');
  await shot(page, width, '22-badge-back');

  // 打印机吐纸 → 《异常复盘档案 #02》
  const slip = page.getByTestId('printer-slip');
  await expect(slip).toBeVisible({ timeout: 4000 });
  await expect(slip).toHaveText('取出《异常复盘档案 #02》');
  await expectClean(page, 'night-shift');
  await slip.click();
  const debrief = page.getByTestId('debrief');
  await expect(debrief).toBeVisible();
  await expect(root).toHaveAttribute('data-layer', 'debrief');
  await expect(debrief.locator('.debrief-title')).toHaveText('异常复盘档案 #02');
  await expect(debrief.locator('.debrief-part[data-part]')).toHaveCount(6);
  const trail = debrief.getByTestId('debrief-trail');
  await expect(trail.locator('.debrief-step').first()).toHaveText('1024');
  await expect(trail.locator('.debrief-step').last()).toHaveText('1');
  await expect(debrief).toContainText('二分查找');
  await expect(debrief).toContainText('#BE-11 拔错电源');
  await expect(debrief).toContainText('B4 电报室：电报机自己响了 41 秒。');
  await expect(debrief).toContainText('第三夜《被污染的电报》 · 待接班');
  await page.waitForTimeout(4500); // 逐行打印完（与第一夜复盘档案同一节奏）
  await expectNoOverflow(page, 'debrief-02');
  await shot(page, width, '23-debrief');
  await debrief.locator('.debrief-tail').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await expectNoOverflow(page, 'debrief-02-tail');
  await shot(page, width, '24-debrief-tail');
  await debrief.locator('.debrief-close').first().click();
  await expect(debrief).toBeHidden();
  await expect(slip).toBeFocused();

  // 档案柜里多了一格
  await page.getByTestId('n2-archive').click();
  await expect(page.locator('.wall-card[data-filed="true"]')).toHaveCount(1);
  await expect(page.locator('.wall-card[data-ending="BE-11"] .wall-stamp')).toHaveText('#BE-11 拔错电源');
  await expect(page.locator('.wall-card[data-ending="BE-07"] .wall-stamp')).toHaveText('未归档');
  await page.waitForTimeout(350); // 抽屉拉开的动画走完再拍
  await expectNoOverflow(page, 'wall');
  await shot(page, width, '25-wall');
  await page.locator('.wall-close').click();
  await expect(page.getByTestId('wall')).toBeHidden();

  // 扬声器：一键静音，偏好写进存档
  await page.getByTestId('speaker').click();
  await expect(page.getByTestId('speaker')).toHaveText('扬声器：关');
  const saved = JSON.parse((await page.evaluate(() => window.localStorage.getItem('sector0.save.v1'))) ?? '{}');
  expect(saved.muted).toBe(true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
