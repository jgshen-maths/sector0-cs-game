/**
 * WO-28 · 四夜全流程端到端总回归（离线单文件版）。
 *
 * 打开 `npm run build` 产出的 `dist/offline/sector0-offline.html`（`file://`，不经任何服务器），
 * 把所有非 `file:` 的网络请求拦下记账；从一份空存档开始，像新玩家一样一层一层往下走：
 * 大厅 → B2 → 交班回大厅 → B3 → 大厅换语言 → B4（台上拨氛围）→ B5 → 终章 → 大厅总柜 → 刷新后存档还在。
 * 每一夜都先出一次事（入柜、倒带）再交班。两个视口走相反的语言与皮肤组合：
 * - 1440：中文深夜值班（B2、B3）→ 英文科技馆（B4、B5），终章「封线」；
 * - 390：英文科技馆（B2、B3）→ 中文深夜值班（B4、B5），终章「上楼」并写纸条。
 * 390 上另把每一夜的守则夹逐页、复盘档案层、终章层（写纸条一拍与最后一拍）、大厅总柜量触控热区（WO-27 的尺：
 * 可按范围不足 44 × 44 记下）；先记账、整条走完再一起判。两个视口各拍一张 `#BE-24` 楼梯小场景（WO-27 遗留）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import type { Locale, Skin } from '../../src/engine/gameState';
import {
  enterFloor,
  n1Mistake,
  n1Refute,
  n1SolveValve,
  n1Wire,
  n2PullPlug,
  n2SkipSelfTest,
  n2Solve,
  n3Mistake,
  n3WorkTelegram,
  n4Execute,
  n4LinkAndListen,
  n4ReadPage5,
  n4SetHandles,
  waitRewound,
  waitStamp,
} from './solve';

const WO_ID = process.env.WO_ID ?? 'WO-28';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });
const SAVE_KEY = 'sector0.save.v1';
const OFFLINE = pathToFileURL(resolve('dist', 'offline', 'sector0-offline.html')).href;
const CJK = /[\u3400-\u9fff]/;

interface Check {
  step: string;
  scrollWidth: number;
  clientWidth: number;
  offenders: string[];
}

interface Small {
  step: string;
  what: string;
  w: number;
  h: number;
}

const report: {
  project: string;
  file: string;
  consoleErrors: string[];
  network: string[];
  overflow: Check[];
  small: Small[];
  measured: string[];
  screenshots: string[];
  steps: string[];
  endings: string[];
} = { project: '', file: OFFLINE, consoleErrors: [], network: [], overflow: [], small: [], measured: [], screenshots: [], steps: [], endings: [] };

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-release-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

/** 离线版不许联网：除了 `file:` / `data:` / `blob:` / `about:`，任何请求都拦下并记一笔。 */
async function cutTheCable(page: Page): Promise<void> {
  await page.context().route(/^(https?|wss?):/, async (route) => {
    report.network.push(route.request().url());
    await route.abort();
  });
  page.on('request', (req) => {
    if (!/^(file|data|blob|about):/.test(req.url())) report.network.push(req.url());
  });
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
  const file = join(OUT, `${width}-rel-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

/**
 * 量能按的东西（同 `polish.spec.ts` 的尺）：可按范围 = 元素本身并上 `::before` 外延；
 * 灯阵、孔格、接线端子这类成片密排、另有大按钮兜底的格子不量。只记账，整条走完再判。
 */
async function measureTargets(page: Page, width: number, step: string): Promise<void> {
  if (width >= 500) return;
  const found = await page.evaluate((stepName) => {
    const SEL = 'button, a[href], [role="button"], [role="switch"], [role="tab"], input, select, summary';
    const DENSE = '[data-dense], .n2-grid, svg.board, .n3-light-grid, .holegrid-grid';
    const out: Array<{ step: string; what: string; w: number; h: number }> = [];
    for (const node of Array.from(document.querySelectorAll<HTMLElement>(SEL))) {
      if (node.closest(DENSE)) continue;
      if (node.closest('[hidden]') || node.closest('[aria-hidden="true"]')) continue;
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(node);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
      let w = r.width;
      let h = r.height;
      const before = getComputedStyle(node, '::before');
      if (before.content !== 'none' && before.position === 'absolute' && before.pointerEvents !== 'none') {
        const px = (v: string) => (v.endsWith('px') ? parseFloat(v) : 0);
        w = Math.max(w, r.width - px(before.left) - px(before.right));
        h = Math.max(h, r.height - px(before.top) - px(before.bottom));
      }
      if (w < 44 - 0.5 || h < 44 - 0.5) {
        const id = node.dataset.testid ? `[${node.dataset.testid}]` : '';
        const label = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 24);
        out.push({ step: stepName, what: `${node.tagName.toLowerCase()}.${node.getAttribute('class') ?? ''}${id} "${label}"`, w: Math.round(w), h: Math.round(h) });
      }
    }
    return out;
  }, step);
  report.small.push(...found);
  report.measured.push(step);
}

/** 游玩正文（复盘档案允许术语，不扫）：英文态不许漏出汉字（语言拨钮上的「中文」除外）。 */
async function expectLocaleText(page: Page, locale: Locale, step: string): Promise<void> {
  if (locale !== 'en') return;
  const text = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('#app > *, #app .s0 > *'))
      .filter((n) => !n.closest('[data-testid="debrief"]'))
      .map((n) => n.innerText ?? '')
      .join('\n'),
  );
  const bare = text.replaceAll('中文', '');
  expect(bare.match(CJK)?.[0] ?? null, `${step}: 英文态漏了中文：${bare.slice(0, 400)}`).toBeNull();
}

async function readSave(page: Page): Promise<Record<string, any>> {
  return JSON.parse((await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)) ?? '{}');
}

/** 手机上把守则夹拉开，从第 1 页翻到最后一页，每页落定后量一遍；量完合上。 */
async function measureRulebook(page: Page, width: number, tag: string): Promise<void> {
  if (width >= 500) return;
  const book = page.getByTestId('rulebook');
  if ((await book.getAttribute('data-open')) !== 'true') await book.locator('.folder-handle').click();
  await expect(book).toHaveAttribute('data-open', 'true');
  const prev = book.locator('.folder-btn[data-dir="prev"]');
  for (let i = 0; i < 12 && (await prev.isEnabled()); i++) {
    await prev.click();
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(450); // 抽屉拉开、翻页动画落定
  const next = book.locator('.folder-btn[data-dir="next"]');
  for (let p = 1; p <= 12; p++) {
    await measureTargets(page, width, `${tag}-rulebook-p${p}`);
    await expectNoOverflow(page, `${tag}-rulebook-p${p}`);
    if (p === 1) await shot(page, width, `${tag}-rulebook-p1`);
    if (!(await next.isEnabled())) break;
    await next.click();
    await page.waitForTimeout(450);
  }
  await page.keyboard.press('Escape');
  if ((await book.getAttribute('data-open')) === 'true') await book.locator('.folder-handle').click();
  await expect(book).toHaveAttribute('data-open', 'false');
}

/** 打印纸 → 复盘档案：等标题出来、量一遍、合上。 */
async function readDebrief(page: Page, width: number, tag: string, close: 'button' | 'escape'): Promise<void> {
  const slip = page.getByTestId('printer-slip');
  await expect(slip).toBeVisible({ timeout: 8000 });
  await slip.click();
  const sheet = page.getByTestId('debrief');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.debrief-title').first()).not.toBeEmpty();
  await page.waitForTimeout(1200);
  await measureTargets(page, width, `${tag}-debrief`);
  await expectNoOverflow(page, `${tag}-debrief`);
  await shot(page, width, `${tag}-debrief`);
  if (close === 'escape') await page.keyboard.press('Escape');
  else await sheet.locator('.debrief-close').last().click();
  await expect(sheet).toBeHidden();
}

/** 交完班按「回主控大厅」：一次就走（已交班没有现场要确认）。 */
async function backToHall(page: Page): Promise<void> {
  await page.getByTestId('exit').click();
  await page.getByTestId('hall').waitFor();
  await page.waitForTimeout(300);
}

async function expectFloors(page: Page, status: [string, string, string, string]): Promise<void> {
  for (let i = 0; i < 4; i++) await expect(page.getByTestId(`floor-${i + 1}`)).toHaveAttribute('data-status', status[i]!);
}

interface Route {
  tag: string;
  first: { locale: Locale; skin: Skin };
  second: { locale: Locale; skin: Skin };
  finale: 'seal' | 'stairs';
}

const ROUTES: Record<string, Route> = {
  wide: { tag: 'wide', first: { locale: 'zh-CN', skin: 'night-shift' }, second: { locale: 'en', skin: 'museum' }, finale: 'seal' },
  narrow: { tag: 'narrow', first: { locale: 'en', skin: 'museum' }, second: { locale: 'zh-CN', skin: 'night-shift' }, finale: 'stairs' },
};

test('四夜总回归 · 离线单文件：空存档从大厅一层层下到 B5，中途换语言、拨氛围，每夜出一次事再交班，终章后存档还在', async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  const width = testInfo.project.use.viewport!.width;
  const narrow = width <= 900;
  const route = width < 500 ? ROUTES.narrow! : ROUTES.wide!;
  const errors = watchErrors(page);
  await cutTheCable(page);
  const step = (s: string) => report.steps.push(s);

  // ── 大厅 · 新档 ──
  const q = route.first.locale === 'en' ? '?lang=en&skin=museum' : '';
  await page.goto(`${OFFLINE}${q}`);
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', route.first.locale);
  await expectFloors(page, ['open', 'locked', 'locked', 'locked']);
  await page.waitForTimeout(300);
  await expectLocaleText(page, route.first.locale, 'hall-new');
  await measureTargets(page, width, 'hall-new');
  await expectNoOverflow(page, 'hall-new');
  await shot(page, width, '01-hall-new', true);
  step('hall-new');

  // ── B2 · 第一夜 ──
  await page.getByTestId('floor-1').click();
  await enterFloor(page, 'n1');
  const n1 = page.locator('.s0[data-booted="true"]').first();
  await expect(n1).toHaveAttribute('data-skin', route.first.skin);
  await expectLocaleText(page, route.first.locale, 'n1-boot');
  await expectNoOverflow(page, 'n1-boot');
  await shot(page, width, '02-n1-boot');
  await measureRulebook(page, width, 'n1');
  await n1Mistake(page);
  report.endings.push('BE-01');
  await waitStamp(page);
  await waitRewound(page);
  await n1SolveValve(page);
  await n1Refute(page);
  await n1Wire(page);
  await expect(page.getByTestId('printer-slip')).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(900);
  await expectLocaleText(page, route.first.locale, 'n1-cleared');
  await expectNoOverflow(page, 'n1-cleared');
  await shot(page, width, '03-n1-cleared');
  await readDebrief(page, width, 'n1', 'button');
  await backToHall(page);
  await expectFloors(page, ['cleared', 'open', 'locked', 'locked']);
  let saved = await readSave(page);
  expect(saved.nights['night-1']).toMatchObject({ cleared: true, collected: ['BE-01'] });
  step('n1-cleared');

  // ── B3 · 第二夜 ──
  await page.getByTestId('floor-2').click();
  await enterFloor(page, 'n2');
  const n2 = page.locator('.s0.n2');
  await expect(n2).toHaveAttribute('data-skin', route.first.skin);
  await measureRulebook(page, width, 'n2');
  await n2SkipSelfTest(page);
  await n2PullPlug(page);
  await expect(n2).toHaveAttribute('data-ending', 'BE-11');
  report.endings.push('BE-11');
  await waitStamp(page);
  await waitRewound(page);
  await n2Solve(page);
  const cabinet = page.getByTestId('n2-cabinet');
  await expect(cabinet).toBeVisible({ timeout: 5000 });
  await page.getByTestId('n2-badge').click();
  await expect(page.getByTestId('n2-badge')).toHaveAttribute('data-flipped', 'true');
  await cabinet.scrollIntoViewIfNeeded();
  await page.waitForTimeout(450);
  await expectLocaleText(page, route.first.locale, 'n2-cleared');
  await expectNoOverflow(page, 'n2-cleared');
  await shot(page, width, '04-n2-cabinet');
  await readDebrief(page, width, 'n2', 'button');
  await backToHall(page);
  await expectFloors(page, ['cleared', 'cleared', 'open', 'locked']);
  saved = await readSave(page);
  expect(saved.nights['night-2']).toMatchObject({ cleared: true, collected: ['BE-11'] });
  step('n2-cleared');

  // ── 大厅换语言：楼层、档案、存档原样 ──
  if (route.second.locale !== route.first.locale) {
    await page.getByTestId('lang-switch').click();
    await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', route.second.locale);
  }
  await expectFloors(page, ['cleared', 'cleared', 'open', 'locked']);
  await expect(page.locator('.tally-text')).toContainText('2/24');
  expect(new URL(page.url()).searchParams.get('lang')).toBe(route.second.locale);
  saved = await readSave(page);
  expect(saved.locale).toBe(route.second.locale);
  expect(saved.nights['night-1'].cleared && saved.nights['night-2'].cleared).toBe(true);
  await page.waitForTimeout(300);
  await expectLocaleText(page, route.second.locale, 'hall-switched');
  await measureTargets(page, width, 'hall-switched');
  await expectNoOverflow(page, 'hall-switched');
  await shot(page, width, '05-hall-switched', true);
  step('hall-locale');

  // ── B4 · 第三夜（开局在台上拨氛围）──
  await page.getByTestId('floor-3').click();
  await enterFloor(page, 'n3');
  const n3 = page.locator('.s0.n3');
  await expect(n3).toHaveAttribute('data-locale', route.second.locale);
  if (route.second.skin !== route.first.skin) {
    await page.getByTestId('skin-switch').click();
    await expect(n3).toHaveAttribute('data-skin', route.second.skin);
    await expect(page.getByTestId('skin-note')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('skin')).toBe(route.second.skin);
    await page.waitForTimeout(450);
  }
  await expectLocaleText(page, route.second.locale, 'n3-boot');
  await expectNoOverflow(page, 'n3-boot');
  await shot(page, width, '06-n3-boot');
  await measureRulebook(page, width, 'n3');
  await n3Mistake(page);
  report.endings.push('BE-18');
  await waitStamp(page);
  await waitRewound(page);
  await expect(n3).toHaveAttribute('data-status', 'working');
  for (let k = 0; k < 3; k++) await n3WorkTelegram(page);
  await expect(n3).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('printer-slip')).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600);
  await expectLocaleText(page, route.second.locale, 'n3-cleared');
  await expectNoOverflow(page, 'n3-cleared');
  await shot(page, width, '07-n3-cleared');
  await readDebrief(page, width, 'n3', 'escape');
  await backToHall(page);
  await expectFloors(page, ['cleared', 'cleared', 'cleared', 'open']);
  saved = await readSave(page);
  expect(saved.skin).toBe(route.second.skin);
  expect(saved.nights['night-3']).toMatchObject({ cleared: true, collected: ['BE-18'] });
  step('n3-cleared');

  // ── B5 · 第四夜 ──
  await page.getByTestId('floor-4').click();
  await enterFloor(page, 'n4');
  const n4 = page.locator('.s0.n4');
  await expect(n4).toHaveAttribute('data-skin', route.second.skin);
  await expect(n4).toHaveAttribute('data-locale', route.second.locale);
  await expectLocaleText(page, route.second.locale, 'n4-boot');
  await expectNoOverflow(page, 'n4-boot');
  await shot(page, width, '08-n4-boot');
  await measureRulebook(page, width, 'n4');
  await n4LinkAndListen(page);
  const { ways } = await n4ReadPage5(page, route.second.locale, route.second.skin, narrow);
  expect(ways).toHaveLength(2);
  await page.waitForTimeout(300);
  await expectNoOverflow(page, 'n4-wrapup');
  await shot(page, width, '09-n4-wrapup');

  // #BE-24：照一种拉法摆好，只把对讲机电源扳反（WO-27 遗留：楼梯小场景补截图，手机上放大）
  const sealWay = ways.find((h) => h.seal)!;
  const stairsWay = ways.find((h) => !h.seal)!;
  expect(sealWay && stairsWay).toBeTruthy();
  await n4SetHandles(page, { ...stairsWay, radio: !stairsWay.radio });
  await n4Execute(page);
  await waitStamp(page);
  await expect(n4).toHaveAttribute('data-ending', 'BE-24');
  await expect(page.getByTestId('n4-scene')).toHaveAttribute('data-scene', 'BE-24');
  report.endings.push('BE-24');
  await expectLocaleText(page, route.second.locale, 'n4-be24');
  await expectNoOverflow(page, 'n4-be24');
  await shot(page, width, '10-n4-be24-stairs');
  await waitRewound(page);

  const fin = page.getByTestId('n4-finale');
  if (route.finale === 'stairs') {
    await n4SetHandles(page, stairsWay);
    await n4Execute(page);
    await expect(n4).toHaveAttribute('data-finale', 'stairs');
    await expect(fin).toBeVisible({ timeout: 6000 });
    await expect(page.getByTestId('n4-note')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('n4-note').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await measureTargets(page, width, 'fin-note');
    await expectNoOverflow(page, 'fin-note');
    await page.getByTestId('n4-note-forward').click();
    await page.getByTestId('n4-note-write').click();
    await expect(page.getByTestId('n4-note-glyphs')).toHaveAttribute('data-written', '5');
    await expect(page.getByTestId('n4-note-rewrite')).toBeVisible();
    await page.waitForTimeout(300);
    await measureTargets(page, width, 'fin-note-written');
    await expectNoOverflow(page, 'fin-note-written');
    await shot(page, width, '11-fin-note');
    await page.getByTestId('n4-note-pin').click();
  } else {
    await n4SetHandles(page, sealWay);
    await n4Execute(page);
    await expect(n4).toHaveAttribute('data-finale', 'seal');
    await expect(fin).toBeVisible({ timeout: 6000 });
  }
  await expect(fin).toHaveAttribute('data-beat', '10', { timeout: 30_000 });
  await expect(page.getByTestId('printer-slip')).toBeVisible();
  await page.waitForTimeout(1100); // 打印纸 0.9 秒吐出来
  await expectLocaleText(page, route.second.locale, 'fin-end');
  await measureTargets(page, width, 'fin-end');
  await expectNoOverflow(page, 'fin-end');
  await shot(page, width, '12-fin-end');
  await readDebrief(page, width, 'n4', 'escape');
  await expect(fin).toBeVisible();
  await page.getByTestId('n4-finale-close').click();
  await expect(fin).toBeHidden();
  await expect(page.getByTestId('n4-finale-again')).toBeVisible();
  await backToHall(page);
  step(`n4-cleared-${route.finale}`);

  // ── 大厅 · 四层交完：总柜 4/24、空相框；刷新（离线文件重新打开）后存档还在 ──
  await expectFloors(page, ['cleared', 'cleared', 'cleared', 'cleared']);
  await expect(page.getByTestId('hall-finale')).toBeVisible();
  await expect(page.locator('.tally-text')).toContainText('4/24');
  saved = await readSave(page);
  expect(saved.nights['night-4']).toMatchObject({ cleared: true, collected: ['BE-24'] });
  expect(saved.epilogue.finales).toEqual([route.finale]);
  await page.getByTestId('hall-wall-open').click();
  const wall = page.getByTestId('hall-wall');
  await expect(wall).toBeVisible();
  await expect(wall.locator('.hall-drawer-grid .wall-card[data-filed="true"]')).toHaveCount(4);
  for (const id of ['BE-01', 'BE-11', 'BE-18', 'BE-24']) await expect(wall.locator(`.wall-card[data-ending="${id}"]`)).toHaveAttribute('data-filed', 'true');
  await expect(page.getByTestId('hall-photo')).toHaveAttribute('data-state', 'empty');
  await expect(page.getByTestId('hall-egg')).toBeHidden();
  await page.waitForTimeout(400); // 抽屉滑出动画落定
  await expectLocaleText(page, route.second.locale, 'hall-wall');
  await measureTargets(page, width, 'hall-wall');
  await expectNoOverflow(page, 'hall-wall');
  await shot(page, width, '13-hall-wall');
  await page.keyboard.press('Escape');
  await expect(wall).toBeHidden();

  await page.goto(OFFLINE); // 不带任何参数重新打开那个文件：语言、氛围、四层交班都记在存档里
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', route.second.locale);
  await expect(page.getByTestId('hall')).toHaveAttribute('data-skin', route.second.skin);
  await expectFloors(page, ['cleared', 'cleared', 'cleared', 'cleared']);
  await expect(page.locator('.tally-text')).toContainText('4/24');
  await page.waitForTimeout(300);
  await expectNoOverflow(page, 'hall-reopened');
  await shot(page, width, '14-hall-reopened', true);
  step('hall-reopened');

  report.consoleErrors.push(...errors);
  expect(errors, '控制台报错').toEqual([]);
  expect(report.network, '离线版发出了网络请求').toEqual([]);
  expect(report.small, '触控热区不足 44 × 44').toEqual([]);
});
