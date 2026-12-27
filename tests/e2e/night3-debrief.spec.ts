/**
 * WO-19 · 第三夜档案柜 · B4、交班四拍与《异常复盘档案 #03》（施工预览直链 ?night=3）：
 * 开机 → 档案柜 6 格空着 → 撞一次 #BE-18、一次 #BE-14 → 档案柜 2 格红章 → 理完三份交班 →
 * 最后一张附言「你一个字都没回。」→ 墙角对讲机亮一下绿灯 → 打印机吐纸 → 复盘档案 #03（八节、三行译文、孔格小图、附页）
 * → 切英文再看档案 → 切科技馆看交班卡与记录墙 → 切回中文看科技馆档案。
 * 另一条用例：英文 + 科技馆开机看空的记录墙，跳闸 #BE-17 时台面全黑。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-19';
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
  writeFileSync(join(OUT, `report-night3-debrief-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
  const file = join(OUT, `${width}-n3d-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief') // 复盘档案允许术语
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


async function openWall(page: Page): Promise<void> {
  await page.getByTestId('n3-archive').click();
  await expect(page.getByTestId('wall')).toBeVisible();
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-layer', 'wall');
  await page.waitForTimeout(350); // 抽屉拉开的动画（0.22 秒）走完再截图
}

async function closeWall(page: Page): Promise<void> {
  await page.getByTestId('wall-close').click();
  await expect(page.getByTestId('wall')).toBeHidden();
}

async function openDebrief(page: Page): Promise<void> {
  await page.getByTestId('printer-slip').click();
  await expect(page.getByTestId('debrief')).toBeVisible();
  await expect(page.locator('.s0.n3')).toHaveAttribute('data-layer', 'debrief');
  await page.waitForTimeout(5000); // 逐行打印完（每行 0.09 秒，#03 约 40 行）
}

test('B4 交班：档案柜两格红章 → 理完三份 → 最后一张附言、对讲机绿灯、打印机 → 复盘档案 #03（中英、两皮肤）', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  const root = page.locator('.s0.n3');

  await openB4(page, 'seed=wo19-a');
  await expect(page.getByTestId('n3-radio')).toHaveAttribute('data-lit', 'false');
  await expect(page.getByTestId('n3-radio')).toContainText('没通电');
  await expect(page.getByTestId('n3-show')).toBeHidden();

  // 档案柜 · B4：6 格都空着，只露编号；层头复述预警条
  await openWall(page);
  await expect(page.locator('[data-testid="wall"] .wall-card')).toHaveCount(6);
  await expect(page.locator('[data-testid="wall"] .wall-card[data-filed="false"]')).toHaveCount(6);
  await expect(page.locator('.wall-title')).toHaveText('异常死亡档案柜 · B4');
  await expect(page.getByTestId('wall-gridlock')).toHaveText('墙上预警条：没在走');
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'wall-empty');
  await shot(page, width, '01-wall-empty');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wall')).toBeHidden();

  // #BE-18：掀开护盖、按下电键
  await page.getByTestId('n3-key-cover').click();
  await page.getByTestId('n3-key').click();
  await waitEnding(page, 'BE-18');
  await waitRewound(page);

  // #BE-14：只夹一段就送译
  await receiveAll(page);
  const first = (await trayFaces(page)).find((f) => f.kind === 'segment')!;
  await pick(page, first.id);
  await page.locator('[data-testid="n3-clip"][data-slot="0"]').click();
  await pullUp(page, 'decoder');
  await page.getByTestId('n3-send').click();
  await waitEnding(page, 'BE-14');
  await shot(page, width, '02-ending-BE-14');
  await waitRewound(page);
  await dropAll(page, 'decoder');
  await page.locator('[data-testid="n3-clip"][data-slot="0"]').click();
  await page.getByTestId('n3-lift').click();
  await expect(page.getByTestId('n3-archive')).toContainText('2/6');

  // 档案柜两格红章 + 短句
  await openWall(page);
  await expect(page.locator('[data-testid="wall"] .wall-card[data-filed="true"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="wall"] .wall-card[data-ending="BE-18"] .wall-stamp')).toHaveText('#BE-18 擅自回电');
  await expect(page.locator('[data-testid="wall"] .wall-card[data-ending="BE-14"] .wall-caption')).toContainText('打字锤');
  await expectNoOverflow(page, 'wall-two');
  await shot(page, width, '03-wall-two');
  await closeWall(page);

  // 理完三份
  await workTelegram(page);
  await workTelegram(page);
  const lit = page.waitForFunction(() => document.querySelector<HTMLElement>('[data-testid="n3-radio"]')?.dataset.lit === 'true', undefined, {
    polling: 50,
    timeout: 90_000, // 从第三份开理时就开始等：收报 + 补发要走一阵
  });
  await workTelegram(page);
  await expect(root).toHaveAttribute('data-status', 'cleared');

  // 交班四拍：最后一张附言 → 对讲机绿灯一闪 → 打印机
  await expect(page.getByTestId('n3-show')).toBeVisible();
  await expect(page.getByTestId('n3-last-note')).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('n3-last-note')).toContainText('你一个字都没回。');
  await expect(page.getByTestId('n3-last-note').locator('button')).toHaveCount(0);
  await shot(page, width, '04-last-note');
  await lit;
  await expect(page.getByTestId('n3-show-radio')).toBeVisible();
  await expect(page.getByTestId('n3-show-radio')).toContainText('沙——');
  await shot(page, width, '05-radio');
  await expect(page.getByTestId('printer-slip')).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('n3-radio')).toHaveAttribute('data-lit', 'false');
  await expect(root).toHaveAttribute('data-show', '4');
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'show-printer');
  await shot(page, width, '06-printer', true);

  // 《异常复盘档案 #03》
  await openDebrief(page);
  const sheet = page.getByTestId('debrief');
  await expect(sheet.locator('.debrief-title')).toHaveText('异常复盘档案 #03');
  await expect(sheet.locator('[data-part]')).toHaveCount(8);
  await expect(sheet.locator('[data-testid="debrief-lines"] li')).toHaveCount(3);
  await expect(sheet.locator('[data-testid="debrief-lines"] li').nth(2)).toContainText('□□□□□');
  await expect(sheet.locator('[data-testid="debrief-grid"] .debrief-cell')).toHaveCount(30);
  await expect(sheet.locator('[data-testid="debrief-grid"] .debrief-cell[data-cross="true"]')).toHaveCount(1);
  await expect(sheet.locator('.debrief-lesson')).toHaveCount(2);
  await expect(sheet.locator('[data-part="notes"]')).toContainText('有 1 次你照着做了');
  await expect(sheet.locator('.debrief-tail-line').nth(2)).toHaveText('收报登记表 · 019 · 备注：我回了一个字。');
  await expect(sheet.locator('.debrief-next')).toHaveText('第四夜《对讲机里的同事》 · 待接班');
  await expectNoOverflow(page, 'debrief');
  await shot(page, width, '07-debrief');
  await sheet.locator('[data-testid="debrief-grid"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await expectNoOverflow(page, 'debrief-grid');
  await shot(page, width, '08-debrief-grid');
  await sheet.locator('.debrief-next').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await shot(page, width, '09-debrief-tail');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(sheet.locator('*')).toHaveCount(0);

  // 切英文：交班卡原地重画，复盘档案英文
  await page.getByTestId('lang-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'en');
  await expect(page.getByTestId('n3-last-note')).toContainText('You did not send back a single word.');
  await expectClean(page, 'en', 'night-shift');
  await expectNoOverflow(page, 'en-show');
  await shot(page, width, '10-en-show', true);
  await openDebrief(page);
  await expect(sheet.locator('.debrief-title')).toHaveText('Incident Review File #03');
  await expect(sheet.locator('.debrief-next')).toHaveText('Night 4: The Coworker on the Radio · waiting for the next shift');
  const enText = await sheet.innerText();
  expect(enText.match(/[\u3400-\u9fff]/)?.[0] ?? null).toBeNull();
  await expectNoOverflow(page, 'en-debrief');
  await shot(page, width, '11-en-debrief');
  await page.getByRole('button', { name: 'Put the file away' }).first().click();
  await expect(sheet).toBeHidden();

  // 再切科技馆（英文）：记录墙
  await page.getByTestId('skin-switch').click();
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(page.getByTestId('n3-last-note')).toContainText("You didn't press it even once.");
  await expectClean(page, 'en', 'museum');
  await openWall(page);
  await expect(page.locator('.wall-title')).toHaveText('Oops Record Wall · B4');
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'en-museum-wall');
  await shot(page, width, '12-en-museum-wall');
  await closeWall(page);

  // 切回中文：科技馆交班卡与档案
  await page.getByTestId('lang-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'zh-CN');
  await expect(page.getByTestId('n3-last-note')).toContainText('你一下都没按。');
  await expect(page.getByTestId('n3-radio')).toContainText('还没插电');
  await expectClean(page, 'zh-CN', 'museum');
  await expectNoOverflow(page, 'museum-show');
  await shot(page, width, '13-museum-show', true);
  await openDebrief(page);
  await expect(sheet.locator('.debrief-next')).toHaveText('第四夜《对讲机里的伙伴》 · 等你来值守');
  await expectNoOverflow(page, 'museum-debrief');
  await shot(page, width, '14-museum-debrief');
  await page.keyboard.press('Escape');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('B4：英文 + 科技馆开机看空的记录墙；跳闸 #BE-17 时台面全黑', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  await openB4(page, 'seed=wo19-b&lang=en&skin=museum');
  await expect(page.getByTestId('n3-radio')).toContainText('not plugged in');
  await openWall(page);
  await expect(page.locator('[data-testid="wall"] .wall-card[data-filed="false"] .wall-stamp').first()).toHaveText('Not yet');
  await expect(page.getByTestId('wall-gridlock')).toHaveText('Waiting light on the wall: off');
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'en-museum-wall-empty');
  await shot(page, width, '15-en-museum-wall-empty');
  // 档案柜开着时台面锁住：氛围拨杆不响应
  await expect(page.getByTestId('skin-switch')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wall')).toBeHidden();

  // 第 4 格电：跳闸，台面全黑
  await pullUp(page, 'patcher');
  await pullUp(page, 'decoder');
  await lever(page, 'bell', 'power').click();
  await waitEnding(page, 'BE-17');
  await expect(page.locator('.s0.n3[data-ending="BE-17"] .n3-desk')).toHaveCSS('filter', /brightness/);
  await shot(page, width, '16-en-museum-be17');
  await waitRewound(page);
  await expect(page.getByTestId('n3-archive')).toContainText('1/6');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
