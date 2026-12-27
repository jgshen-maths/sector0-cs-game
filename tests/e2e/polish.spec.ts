/**
 * WO-27 · 全站体验精修（浏览器）：手机触控热区、英文窄屏不拆整词、总图鉴墙。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 *
 * - 触控热区（只在 390 量）：大厅与四夜台面上看得见的每一个能按的东西，量它的可按范围（按钮本身，
 *   加上 `.s0` 统一给的透明外延，见 console.css「WO-27 触控热区」），不足 44 × 44 记下来
 * - 整词：英文态下逐词量它占了几行；一个词被拆到两行就记下来（带连字符的词按两段算）
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-27';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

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

interface Split {
  step: string;
  word: string;
  where: string;
}

const report: {
  project: string;
  consoleErrors: string[];
  overflow: Check[];
  small: Small[];
  splits: Split[];
  measured: string[];
  screenshots: string[];
} = { project: '', consoleErrors: [], overflow: [], small: [], splits: [], measured: [], screenshots: [] };

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-polish-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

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

/**
 * 量能按的东西。可按范围 = 元素本身，并上 `::before` 外延（`.s0` 在触屏上给小按钮加的透明外延）。
 * 灯阵、孔格、接线端子这类成片密排、另有大按钮兜底的格子不量（`data-dense` 或在白名单容器里）。
 */
async function measureTargets(page: Page, step: string): Promise<Small[]> {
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
        out.push({ step: stepName, what: `${node.tagName.toLowerCase()}.${node.getAttribute("class") ?? ""}${id} "${label}"`, w: Math.round(w), h: Math.round(h) });
      }
    }
    return out;
  }, step);
  report.small.push(...found);
  report.measured.push(step);
  return found;
}

/** 英文态下，逐词量占了几行（只量看得见的字）。 */
async function measureSplits(page: Page, step: string): Promise<Split[]> {
  const found = await page.evaluate((stepName) => {
    const out: Array<{ step: string; word: string; where: string }> = [];
    const roots = Array.from(document.querySelectorAll<HTMLElement>('#app .s0'));
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent ?? '';
        const parent = n.parentElement;
        if (!parent || parent.closest('[hidden]')) continue;
        const re = /[A-Za-z0-9'’]{2,}/g;
        for (let m = re.exec(text); m; m = re.exec(text)) {
          const range = document.createRange();
          range.setStart(n, m.index);
          range.setEnd(n, m.index + m[0].length);
          const tops = new Set(
            Array.from(range.getClientRects())
              .filter((rc) => rc.width > 0.5 && rc.height > 0)
              .map((rc) => Math.round(rc.top)),
          );
          if (tops.size > 1) out.push({ step: stepName, word: m[0], where: `${parent.tagName.toLowerCase()}.${parent.className}` });
        }
      }
    }
    return out;
  }, step);
  report.splits.push(...found);
  return found;
}

type Locale = 'zh-CN' | 'en';

for (const locale of ['zh-CN', 'en'] as Locale[]) {
  const tag = locale === 'en' ? 'en' : 'zh';

  test(`精修 · 大厅 · ${tag}`, async ({ page }, testInfo) => {
    const width = testInfo.project.use.viewport!.width;
    const errors = watchErrors(page);
    await page.goto(`/?lang=${locale}`);
    await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', locale);
    await page.waitForTimeout(400);
    const step = `hall-${tag}`;
    if (width < 500) await measureTargets(page, step);
    if (locale === 'en') await measureSplits(page, step);
    await expectNoOverflow(page, step);
    report.consoleErrors.push(...errors);
    expect(errors).toEqual([]);
  });

  for (const night of [1, 2, 3, 4]) {
    test(`精修 · 第${night}夜台面 · ${tag}`, async ({ page }, testInfo) => {
      const width = testInfo.project.use.viewport!.width;
      const errors = watchErrors(page);
      await page.goto(`/?night=${night}&lang=${locale}&seed=2026`);
      await page.locator('.s0[data-booted]').first().waitFor();
      await page.waitForTimeout(300);
      const brief = `n${night}-brief-${tag}`;
      if (width < 500) await measureTargets(page, brief);
      if (locale === 'en') await measureSplits(page, brief);
      await passBriefing(page);
      await page.waitForTimeout(500);
      const step = `n${night}-desk-${tag}`;
      if (width < 500) await measureTargets(page, step);
      if (locale === 'en') await measureSplits(page, step);
      await expectNoOverflow(page, step);
      if (width < 500) await shot(page, width, `po-n${night}-desk-${tag}`, true);
      report.consoleErrors.push(...errors);
      expect(errors).toEqual([]);
    });
  }
}
