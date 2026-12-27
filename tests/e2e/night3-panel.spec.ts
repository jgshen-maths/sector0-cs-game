/**
 * WO-17 · 第三夜墙上三路通道面板（施工预览直链 ?night=3）：
 * 铆钉墙板 → 拉满 3 格总闸翻牌「满」+「咔」→ 造一个互等：预警灯 / 预警条三档、滴答越来越密，机器灯照旧 → 走满 #BE-16、倒带全放下
 * → 收报机待命刻字 → 撕掉一段再补发，补发铃响完收报机那一排微亮一下 → 中英、两皮肤；390 下拼接台顶上的「墙上灯」镜子与跳转。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/（报告 report-night3-panel-<宽度>.json）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-17';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const BANNED_ZH = /二进制|逻辑门|真值表|布尔|比特|算法|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|字节/;
const BANNED_EN =
  /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|packet|checksum|parity|deadlock|schedul|priority|protocol|byte/i;
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3400-\u9fff]/;

interface Overflow {
  step: string;
  scrollWidth: number;
  clientWidth: number;
  offenders: string[];
}

const report: { project: string; consoleErrors: string[]; overflow: Overflow[]; screenshots: string[]; endings: string[]; cues: string[] } = {
  project: '',
  consoleErrors: [],
  overflow: [],
  screenshots: [],
  endings: [],
  cues: [],
};

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-night3-panel-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
  const file = join(OUT, `${width}-n3p-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

async function panelShot(page: Page, width: number, name: string): Promise<void> {
  const file = join(OUT, `${width}-n3p-${name}.png`);
  await page.locator('.n3-bay[data-bay="panel"]').screenshot({ path: file });
  report.screenshots.push(file);
}

async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
}

async function expectClean(page: Page, locale: 'zh-CN' | 'en', skin: 'night-shift' | 'museum'): Promise<void> {
  const text = await visibleText(page);
  if (locale === 'en') {
    const bare = text.replaceAll('中文', '');
    expect(bare.match(CJK)?.[0] ?? null, `英文态漏了中文：${bare.slice(0, 500)}`).toBeNull();
    expect(BANNED_EN.test(bare), `出现术语：${bare.slice(0, 400)}`).toBe(false);
    if (skin === 'museum') {
      const scrubbed = bare.replaceAll('Night Shift', '');
      expect(scrubbed.match(NIGHT_ONLY_EN)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
    }
    return;
  }
  expect(BANNED_ZH.test(text), `出现术语：${text.slice(0, 400)}`).toBe(false);
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '');
    expect(scrubbed.match(NIGHT_ONLY)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

async function openB4(page: Page, query: string): Promise<void> {
  await page.goto(`/?night=3&${query}`);
  await page.locator('.s0.n3').waitFor();
  await passBriefing(page);
  await page.locator('.s0.n3[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
}

const lever = (page: Page, machine: string, lane?: string, up?: boolean) =>
  page.locator(
    `[data-testid="n3-lever"][data-machine="${machine}"]${lane ? `[data-lane="${lane}"]` : ''}${up === undefined ? '' : `[data-up="${up}"]`}`,
  );
const row = (page: Page, machine: string) => page.locator(`.n3-machine[data-machine="${machine}"]`);

async function pullUp(page: Page, machine: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const down = lever(page, machine, undefined, false);
    if ((await down.count()) === 0) return;
    await down.first().click();
  }
}

async function dropAll(page: Page, machine: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const up = lever(page, machine, undefined, true);
    if ((await up.count()) === 0) return;
    await up.first().click();
  }
}

async function lamps(page: Page): Promise<string[]> {
  return page.locator('.n3-machine').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset.lamp ?? ''));
}

async function cue(page: Page): Promise<string> {
  const c = (await page.locator('.s0.n3').getAttribute('data-cue')) ?? '';
  report.cues.push(c);
  return c;
}

/** 造一个互等：收报机只拿通讯线、补发铃只拿 1 格电，译码机攥着 2 格电（总闸满）。 */
async function standOff(page: Page): Promise<void> {
  await lever(page, 'decoder', 'power').nth(0).click();
  await lever(page, 'decoder', 'power').nth(1).click();
  await lever(page, 'receiver', 'comms').click();
  await lever(page, 'bell', 'power').click();
}

test('B4 墙上面板：满格「咔」→ 互等预警三档 → #BE-16 → 待命刻字 → 补发后收报机微亮（中英、两皮肤）', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  const root = page.locator('.s0.n3');
  const breaker = page.getByTestId('n3-breaker');
  const flag = page.getByTestId('n3-breaker-flag');
  const beacon = page.getByTestId('n3-beacon');
  const gridlock = page.getByTestId('n3-gridlock');
  const mirror = page.getByTestId('n3-mirror');

  await openB4(page, 'seed=wo17-a');
  await expect(page.getByTestId('speaker')).toBeVisible();
  await expect(beacon).toHaveAttribute('data-stage', '0');
  await expectNoOverflow(page, 'boot-wall');
  await expectClean(page, 'zh-CN', 'night-shift');
  if (width < 900) {
    // 手机：拼接台顶上的「墙上灯」镜子，一按滚到墙上面板，面板上一按回拼接台
    await expect(mirror).toBeVisible();
    await expect(mirror.locator('[data-mirror]')).toHaveCount(4);
    await shot(page, width, '00-mirror');
    await page.getByTestId('n3-to-panel').click();
    await expect
      .poll(async () => (await page.locator('.n3-bay[data-bay="panel"]').boundingBox())!.y, { timeout: 3000 })
      .toBeLessThan(200);
    await expect(page.getByTestId('n3-to-board')).toBeVisible();
  } else {
    await expect(mirror).toBeHidden();
    await expect(page.getByTestId('n3-to-board')).toBeHidden();
  }
  await panelShot(page, width, '01-wall');

  // 拉满 3 格：总闸翻牌翻到「满」，「咔」一声
  await lever(page, 'decoder', 'power').nth(0).click();
  await expect(await cue(page)).toBe('n3.leverUp');
  await lever(page, 'decoder', 'power').nth(1).click();
  await lever(page, 'patcher', 'power').click();
  await expect(breaker).toHaveAttribute('data-used', '3');
  await expect(breaker).toHaveAttribute('data-full', 'true');
  await expect(flag).toHaveText('满');
  expect(await cue(page)).toBe('n3.full');
  await page.waitForTimeout(400); // 翻牌落定
  await expectNoOverflow(page, 'breaker-full');
  await panelShot(page, width, '02-breaker-full');
  await dropAll(page, 'patcher');
  await expect(flag).toHaveText('');
  await expect(root).toHaveAttribute('data-status', 'working');

  // 互等：预警灯与预警条分档，机器灯照旧（不标谁在等谁）
  await lever(page, 'receiver', 'comms').click();
  await lever(page, 'bell', 'power').click();
  await expect(beacon).toHaveAttribute('data-stage', '1', { timeout: 2000 });
  await expect(gridlock).toHaveAttribute('data-level', 'on');
  const before = await lamps(page);
  expect(before).toEqual(['partial', 'partial', 'off', 'partial']);
  expect(await cue(page)).toBe('n3.tick');
  if (width < 900) await expect(mirror).toHaveAttribute('data-stage', '1');
  await panelShot(page, width, '03-standoff-stage1');
  await expect(beacon).toHaveAttribute('data-stage', '3', { timeout: 8000 });
  expect(await lamps(page)).toEqual(before);
  await expectNoOverflow(page, 'standoff-stage3');
  await panelShot(page, width, '04-standoff-stage3');
  await expect(root).toHaveAttribute('data-ending', 'BE-16', { timeout: 4000 });
  await expect(page.getByTestId('ending')).toHaveAttribute('data-phase', 'stamp');
  await page.waitForTimeout(450);
  report.endings.push('BE-16');
  await expectNoOverflow(page, 'ending-BE-16');
  await shot(page, width, '05-ending-BE-16');
  await expect(root).not.toHaveAttribute('data-ending', /.+/, { timeout: 6000 });
  await expect(page.locator('[data-testid="n3-lever"][data-up="true"]')).toHaveCount(0);
  await expect(beacon).toHaveAttribute('data-stage', '0');

  // 收报机：先收完第一份（收完自己放下），再拉齐 = 待命，铭牌下多一行刻字
  await pullUp(page, 'receiver');
  await expect(root).toHaveAttribute('data-ringing', 'false', { timeout: 20_000 });
  await expect(lever(page, 'receiver', undefined, true)).toHaveCount(0);
  await pullUp(page, 'receiver');
  await expect(row(page, 'receiver')).toHaveAttribute('data-lamp', 'standby');
  await expect(row(page, 'receiver').locator('.n3-machine-note')).toHaveText('拿齐了 · 电报机不响就不收');
  await panelShot(page, width, '06-standby');
  await dropAll(page, 'receiver');
  await expect(row(page, 'receiver').locator('.n3-machine-note')).toHaveCount(0);

  // 撕掉第 1 段再补发：补发铃响完自己放下，收报机那一排微亮一下（不写字）
  const one = page.locator('[data-testid="n3-tray"] [data-testid="n3-strip"][data-kind="segment"][data-seq="1"]').first();
  const id = (await one.getAttribute('data-id'))!;
  await one.click();
  await expect(root).toHaveAttribute('data-picked', id);
  await page.getByTestId('n3-discard').click();
  await pullUp(page, 'bell');
  await page.locator('[data-testid="n3-bell-key"][data-seq="1"]').click();
  await expect(row(page, 'receiver')).toHaveAttribute('data-beckon', 'true');
  await expect(lever(page, 'bell', undefined, true)).toHaveCount(0);
  await expect(root).toHaveAttribute('data-ringing', 'true');
  const beckonText = await row(page, 'receiver').innerText();
  expect(beckonText).not.toContain('补发');
  await panelShot(page, width, '07-beckon');
  await expect(row(page, 'receiver')).toHaveAttribute('data-beckon', 'false', { timeout: 3000 });
  await pullUp(page, 'receiver');
  await expect(root).toHaveAttribute('data-ringing', 'false', { timeout: 20_000 });

  // 英文态 → 英文科技馆
  await page.getByTestId('lang-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'en');
  await lever(page, 'decoder', 'power').nth(0).click();
  await lever(page, 'decoder', 'power').nth(1).click();
  await lever(page, 'patcher', 'power').click();
  await expect(flag).toHaveText('Full');
  await page.waitForTimeout(400);
  await expectNoOverflow(page, 'en-wall');
  await expectClean(page, 'en', 'night-shift');
  await panelShot(page, width, '08-en-wall');
  await page.getByTestId('skin-switch').click();
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(flag).toHaveText('Full!');
  await page.waitForTimeout(450); // 换台闪动与纸条
  await expectNoOverflow(page, 'en-museum-wall');
  await expectClean(page, 'en', 'museum');
  await panelShot(page, width, '09-en-museum-wall');
  if (width < 900) await shot(page, width, '10-en-museum-mirror');

  expect(errors).toEqual([]);
  report.consoleErrors.push(...errors);
});

test('B4 墙上面板：中文科技馆开机，等待灯滴木鱼声，放下一根就归零；待命刻字', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  const root = page.locator('.s0.n3');
  const beacon = page.getByTestId('n3-beacon');

  await openB4(page, 'seed=wo17-b&skin=museum');
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expectClean(page, 'zh-CN', 'museum');
  await panelShot(page, width, '11-museum-wall');
  await standOff(page);
  await expect(page.getByTestId('n3-breaker-flag')).toHaveText('满啦');
  await expect(beacon).toHaveAttribute('data-stage', '2', { timeout: 6000 });
  expect(await cue(page)).toBe('n3.tickSoft');
  await expectNoOverflow(page, 'museum-standoff');
  await panelShot(page, width, '12-museum-standoff');
  await lever(page, 'bell', 'power', true).click(); // 放下一根，圈断开
  await expect(beacon).toHaveAttribute('data-stage', '0');
  await expect(page.getByTestId('n3-gridlock')).toHaveAttribute('data-level', 'off');
  await expect(root).toHaveAttribute('data-status', 'working');
  await dropAll(page, 'decoder');
  await dropAll(page, 'receiver');
  // 收完第一份再拉齐收报机：待命
  await pullUp(page, 'receiver');
  await expect(root).toHaveAttribute('data-ringing', 'false', { timeout: 20_000 });
  await pullUp(page, 'receiver');
  await expect(page.locator('.n3-machine[data-machine="receiver"] .n3-machine-note')).toHaveText('线都接好啦 · 老电报机不响，它就等着');
  await expectClean(page, 'zh-CN', 'museum');
  await expectNoOverflow(page, 'museum-standby');
  await panelShot(page, width, '13-museum-standby');

  expect(errors).toEqual([]);
  report.consoleErrors.push(...errors);
});
