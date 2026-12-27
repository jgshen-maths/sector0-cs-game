/**
 * WO-16 · 第三夜 B4 电报室 · 电报拼接台（施工预览直链 ?night=3）：
 * 开机 → 墙上拉齐收报机、纸带掉满托盘 → 拿起 / 夹上 / 换位 → 修孔台没通电只给提示、通电后修一个孔再揭掉
 * → 缺段送译 #BE-14（盖章 + 译码机打出来的东西）→ 倒带现场原样 → 电键护盖 → #BE-18 → 第 4 格电跳闸 #BE-17
 * → 只读纸带上印着的东西（段号、段尾、全文孔数、孔格）理完三份交班，中途切英文、切科技馆。
 * 另一条用例：英文 + 科技馆开机。1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-16';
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

const report: { project: string; consoleErrors: string[]; overflow: Overflow[]; screenshots: string[]; endings: string[] } = {
  project: '',
  consoleErrors: [],
  overflow: [],
  screenshots: [],
  endings: [],
};

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-night3-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
  const file = join(OUT, `${width}-n3-${name}.png`);
  await page.screenshot({ path: file, fullPage });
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

/** 把一台机器那一排杆子拉齐。 */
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

/** 拉齐收报机，等电报机不响（收报机收完自己放下）。 */
async function receiveAll(page: Page): Promise<void> {
  const root = page.locator('.s0.n3');
  if ((await root.getAttribute('data-ringing')) !== 'true') return;
  await pullUp(page, 'receiver');
  await expect(root).toHaveAttribute('data-ringing', 'false', { timeout: 20_000 });
}

async function waitEnding(page: Page, id: string): Promise<void> {
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-ending', id);
  await expect(page.getByTestId('ending')).toHaveAttribute('data-phase', 'stamp');
  await page.waitForTimeout(450); // 等盖章「啪」地落下（stamp-in 0.32 秒放大缩回）再量越界
  report.endings.push(id);
}

async function waitRewound(page: Page): Promise<void> {
  await expect(page.locator('.s0.n3')).not.toHaveAttribute('data-ending', /.+/, { timeout: 6000 });
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-status', 'working');
}

interface Face {
  id: string;
  kind: string;
  telegram: number;
  seq: number;
  tail: number;
  full: number;
  holes: string;
}

async function trayFaces(page: Page): Promise<Face[]> {
  return page.locator('[data-testid="n3-tray"] [data-testid="n3-strip"]').evaluateAll((nodes) =>
    nodes.map((n) => {
      const d = (n as HTMLElement).dataset;
      return {
        id: d.id!,
        kind: d.kind!,
        telegram: Number(d.telegram),
        seq: Number(d.seq),
        tail: Number(d.tail ?? 0),
        full: Number(d.full ?? 0),
        holes: d.holes ?? '',
      };
    }),
  );
}

/** 数横的、数竖的（玩家看着孔格数）。 */
function countOdd(holes: string): { rows: number[]; cols: number[]; total: number } {
  const rows: number[] = [];
  const cols: number[] = [];
  let total = 0;
  for (let r = 0; r < 5; r++) {
    let n = 0;
    for (let c = 0; c < 6; c++) if (holes[r * 6 + c] === '1') n++;
    total += n;
    if (n % 2) rows.push(r);
  }
  for (let c = 0; c < 6; c++) {
    let n = 0;
    for (let r = 0; r < 5; r++) if (holes[r * 6 + c] === '1') n++;
    if (n % 2) cols.push(c);
  }
  return { rows, cols, total };
}

const sig = (f: Face) => `${f.seq}|${f.tail}|${f.holes}`;

async function pick(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="n3-tray"] [data-testid="n3-strip"][data-id="${id}"]`).click();
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-picked', id);
}

/** 只读纸带上印着的东西理一份：撕重复、补缺段、认真段、修孔、按段号夹上、送译。 */
async function workTelegram(page: Page): Promise<void> {
  const root = page.locator('.s0.n3');
  const stage = Number(await root.getAttribute('data-stage'));
  const telegram = stage + 1;
  await receiveAll(page);
  const slots = await page.getByTestId('n3-clip').count();
  for (let guard = 0; guard < 4; guard++) {
    const have = new Set((await trayFaces(page)).filter((f) => f.kind === 'segment' && f.telegram === telegram).map((f) => f.seq));
    const missing = Array.from({ length: slots }, (_, i) => i + 1).filter((q) => !have.has(q));
    if (missing.length === 0) break;
    await pullUp(page, 'bell');
    await page.locator(`[data-testid="n3-bell-key"][data-seq="${missing[0]}"]`).click();
    await receiveAll(page);
  }
  const mine = (await trayFaces(page)).filter((f) => f.kind === 'segment' && f.telegram === telegram);
  const full = mine[0]!.full;
  const bySeq = new Map<number, Face[]>();
  for (const f of mine) bySeq.set(f.seq, [...(bySeq.get(f.seq) ?? []), f]);
  const groups = [...bySeq.entries()].map(([seq, fs]) => {
    const distinct: Face[] = [];
    for (const f of fs) if (!distinct.some((d) => sig(d) === sig(f))) distinct.push(f);
    return { seq, all: fs, distinct };
  });
  const fixed = groups.filter((g) => g.distinct.length === 1).reduce((a, g) => a + g.distinct[0]!.tail, 0);
  const chosen = new Map<number, Face>();
  for (const g of groups) chosen.set(g.seq, g.distinct.length === 1 ? g.distinct[0]! : g.distinct.find((f) => fixed + f.tail === full)!);
  for (const g of groups) {
    for (const f of g.all) {
      if (f.id === chosen.get(g.seq)!.id) continue;
      await pick(page, f.id);
      await page.getByTestId('n3-discard').click();
    }
  }
  for (const f of chosen.values()) {
    const odd = countOdd(f.holes);
    if (odd.rows.length === 0) continue;
    await pullUp(page, 'patcher');
    await pick(page, f.id);
    await page.locator(`[data-testid="n3-hole"][data-row="${odd.rows[0]}"][data-col="${odd.cols[0]}"]`).click();
    await page.getByTestId('n3-back').click();
  }
  await dropAll(page, 'patcher');
  for (const [seq, f] of chosen) {
    await pick(page, f.id);
    await page.locator(`[data-testid="n3-clip"][data-slot="${seq - 1}"]`).click();
  }
  await pullUp(page, 'decoder');
  await page.getByTestId('n3-send').click();
  await expect(root).not.toHaveAttribute('data-stage', String(stage));
}

test('B4 直链：拉杆收报 → 拿起夹上换位 → 修孔 → #BE-14 / #BE-18 / #BE-17 → 理完三份交班（中途切英文、切科技馆）', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  const root = page.locator('.s0.n3');

  await openB4(page, 'seed=wo16-a');
  await expect(root).toHaveAttribute('data-stage', '0');
  await expect(page.getByTestId('n3-stage')).toHaveText('第 1 份 / 共 3 份');
  await expect(page.getByTestId('n3-clip')).toHaveCount(4);
  await expectNoOverflow(page, 'boot-desk');
  await expectClean(page, 'zh-CN', 'night-shift');
  await shot(page, width, '01-desk', true);

  // 墙上拉齐收报机：纸带一张张掉进托盘，收完收报机自己放下
  await lever(page, 'receiver', 'comms').click();
  await expect(page.locator('[data-machine="receiver"]').first()).toHaveAttribute('data-lamp', 'partial');
  await lever(page, 'receiver', 'power').click();
  await expect(root).toHaveAttribute('data-ringing', 'false', { timeout: 20_000 });
  await expect(lever(page, 'receiver', undefined, true)).toHaveCount(0);
  const strips = page.locator('[data-testid="n3-tray"] [data-testid="n3-strip"]');
  expect(await strips.count()).toBeGreaterThanOrEqual(5); // 4 段 + 1 张附言
  await expectNoOverflow(page, 'tray-full');
  await shot(page, width, '02-tray-full', true);

  // 拿起 → 夹上；再拿一张夹到同一只夹子上：原来那张退回托盘
  const faces = (await trayFaces(page)).filter((f) => f.kind === 'segment');
  const [a, b] = faces as [Face, Face];
  await pick(page, a.id);
  await expect(page.getByTestId('n3-hole')).toHaveCount(30);
  await expect(page.getByTestId('n3-discard')).toBeVisible();
  await page.locator('[data-testid="n3-clip"][data-slot="0"]').click();
  await expect(page.locator('[data-testid="n3-clip"][data-slot="0"]')).toHaveAttribute('data-id', a.id);
  await pick(page, b.id);
  await shot(page, width, '03-picked');
  await page.locator('[data-testid="n3-clip"][data-slot="0"]').click();
  await expect(page.locator('[data-testid="n3-clip"][data-slot="0"]')).toHaveAttribute('data-id', b.id);
  await expect(page.locator(`[data-testid="n3-tray"] [data-id="${a.id}"]`)).toHaveCount(1);
  // 拼接台上的拿起来换位
  await page.locator('[data-testid="n3-clip"][data-slot="0"]').click();
  await expect(page.getByTestId('n3-lift')).toBeVisible();
  await page.locator('[data-testid="n3-clip"][data-slot="2"]').click();
  await expect(page.locator('[data-testid="n3-clip"][data-slot="2"]')).toHaveAttribute('data-id', b.id);
  await expect(page.locator('[data-testid="n3-clip"][data-slot="0"]')).toHaveAttribute('data-empty', 'true');

  // 修孔台没通电：点孔只给提示；通电后修一个孔，再点揭掉
  await pick(page, a.id);
  const hole = page.locator('[data-testid="n3-hole"][data-row="1"][data-col="1"]');
  const before = await hole.getAttribute('data-look');
  await hole.click();
  await expect(page.getByTestId('n3-notice')).toHaveAttribute('data-notice', 'patcherOff');
  await pullUp(page, 'patcher');
  await page.locator('[data-testid="n3-hole"][data-row="1"][data-col="1"]').click();
  await expect(page.locator('[data-testid="n3-hole"][data-row="1"][data-col="1"]')).toHaveAttribute(
    'data-look',
    before === 'hole' ? 'patched' : 'punched',
  );
  await page.locator('[data-testid="n3-hole"][data-row="2"][data-col="2"]').click();
  await expect(page.getByTestId('n3-notice')).toHaveAttribute('data-notice', 'onePatch');
  await expectNoOverflow(page, 'patch');
  await shot(page, width, '04-patch', true);
  await page.locator('[data-testid="n3-hole"][data-row="1"][data-col="1"]').click();
  await expect(page.locator('[data-testid="n3-hole"][data-row="1"][data-col="1"]')).toHaveAttribute('data-look', before!);
  await page.getByTestId('n3-back').click();

  // 缺段送译：#BE-14，盖章下印着译码机打出来的东西；倒带后拼接台原样
  await pullUp(page, 'decoder');
  await page.getByTestId('n3-send').click();
  await waitEnding(page, 'BE-14');
  await expect(page.locator('[data-testid="n3-print"] .n3-print-line')).toHaveCount(4);
  await expect(page.locator('[data-testid="n3-print"] .n3-print-line[data-flaw="blank"]')).toHaveCount(3);
  await expectNoOverflow(page, 'ending-BE-14');
  await shot(page, width, '05-ending-BE-14');
  await waitRewound(page);
  await expect(page.locator('[data-testid="n3-clip"][data-slot="2"]')).toHaveAttribute('data-id', b.id);
  await expect(page.getByTestId('n3-archive')).toContainText('1/6');

  // 电键：第一下只掀开护盖，第二下才是电键 → #BE-18
  await page.getByTestId('n3-key-cover').click();
  await expect(page.getByTestId('n3-keybox')).toHaveAttribute('data-cover', 'open');
  await shot(page, width, '06-key-open');
  await page.getByTestId('n3-key').click();
  await waitEnding(page, 'BE-18');
  await waitRewound(page);

  // 第 4 格电：跳闸 #BE-17；倒带后电力杆全部放下
  await pullUp(page, 'decoder'); // 修孔台 1 格 + 译码机 2 格 = 满格
  await expect(page.getByTestId('n3-breaker')).toHaveAttribute('data-used', '3');
  await lever(page, 'bell', 'power').click();
  await waitEnding(page, 'BE-17');
  await shot(page, width, '07-ending-BE-17');
  await waitRewound(page);
  await expect(page.getByTestId('n3-breaker')).toHaveAttribute('data-used', '0');
  await expect(page.getByTestId('n3-archive')).toContainText('3/6');

  // 把拼接台清空再正式理第一份
  await page.locator('[data-testid="n3-clip"][data-slot="2"]').click();
  await page.getByTestId('n3-lift').click();
  await workTelegram(page);
  await expect(page.locator('[data-testid="n3-log"] li')).toHaveCount(1);
  await expect(page.getByTestId('n3-stage')).toHaveText('第 2 份 / 共 3 份');

  // 中途切英文：现场原样
  await page.getByTestId('lang-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'en');
  await expect(page.getByTestId('n3-stage')).toHaveText('Telegram 2 of 3');
  await receiveAll(page);
  await expectClean(page, 'en', 'night-shift');
  await expectNoOverflow(page, 'en-telegram-2');
  await shot(page, width, '08-en-telegram-2', true);
  await workTelegram(page);

  // 再切科技馆：英文科技馆
  await page.getByTestId('skin-switch').click();
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await receiveAll(page);
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'en-museum-telegram-3');
  await shot(page, width, '09-en-museum-telegram-3', true);
  await workTelegram(page);

  await expect(root).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('n3-cleared')).toBeVisible();
  await expect(page.locator('[data-testid="n3-log"] li')).toHaveCount(3);
  await page.getByTestId('lang-switch').click(); // 切回中文看交接本
  await expectClean(page, 'zh-CN', 'museum');
  await expectNoOverflow(page, 'cleared');
  await shot(page, width, '10-cleared', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('B4 直链：英文 + 科技馆开机，拿起一张摊上灯箱；中文深夜值班的盖章短句', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  await openB4(page, 'seed=wo16-b&lang=en&skin=museum');
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-skin', 'museum');
  await expect(page.getByTestId('n3-stage')).toHaveText('Telegram 1 of 3');
  await receiveAll(page);
  const first = (await trayFaces(page)).find((f) => f.kind === 'segment')!;
  await pick(page, first.id);
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'en-museum-picked');
  await shot(page, width, '11-en-museum-picked', true);

  await openB4(page, 'seed=wo16-b');
  await receiveAll(page);
  const note = (await trayFaces(page)).find((f) => f.kind === 'note');
  expect(note).toBeTruthy();
  await pick(page, note!.id);
  await expect(page.getByTestId('n3-lightbox')).toHaveAttribute('data-holding', 'note');
  await page.locator('[data-testid="n3-clip"][data-slot="0"]').click();
  await pullUp(page, 'decoder');
  await page.getByTestId('n3-send').click();
  await waitEnding(page, 'BE-14'); // 缺段先判（规格 §1.3 判定顺序）
  await expect(page.locator('.ending-caption')).toHaveText('译文缺了一截。空着的地方，打字锤自己敲个不停。');
  await expect(page.locator('[data-testid="n3-print"] .n3-print-line[data-flaw="note"]')).toHaveCount(1);
  await expectClean(page, 'zh-CN', 'night-shift');
  await shot(page, width, '12-ending-note');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
