/**
 * WO-18 · 第三夜《机房通讯守则 #03》守则夹、铅笔对账与交接本（施工预览直链 ?night=3）：
 * 守则夹叠在托盘下（手机上是底部抽屉）→ 翻遍 6 页（手绘孔格、登记表）→ 提示旁「翻开守则」翻到对应页
 * → 铅笔对账：记下、划掉、附言记不了 → 理完三份（第三份真假两张用铅笔认）→ 交接本第三份末组单独起行、
 * 翻到登记表页边、交班后假段现形的红笔一行、登记表本班「3 份 · 已交班」→ 中英、两皮肤。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/（报告 report-night3-rulebook-<宽度>.json）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-18';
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
  writeFileSync(join(OUT, `report-night3-rulebook-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
  const file = join(OUT, `${width}-n3r-${name}.png`);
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
const pencilShots: string[] = [];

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
  const sure = groups.filter((g) => g.distinct.length === 1).map((g) => g.distinct[0]!);
  const chosen = new Map<number, Face>();
  for (const g of groups) {
    if (g.distinct.length === 1) {
      chosen.set(g.seq, g.distinct[0]!);
      continue;
    }
    // 真假两张：拿铅笔记下没争议的各段，再分别加上一张候选，看铅笔那一行是不是等于段头的全文孔数
    const real: Face[] = [];
    for (const cand of g.distinct) {
      if ((await page.getByTestId('n3-pencil-toggle').getAttribute('aria-pressed')) !== 'true') {
        await page.getByTestId('n3-pencil-toggle').click();
      }
      for (const f of [...sure, cand]) await page.locator(`[data-testid="n3-tray"] [data-testid="n3-strip"][data-id="${f.id}"]`).click();
      const line = page.getByTestId('n3-pencil-line');
      await expect(line).toHaveAttribute('data-count', String(sure.length + 1));
      if (Number(await line.getAttribute('data-sum')) === full) real.push(cand);
      pencilShots.push(await line.innerText());
      await page.getByTestId('n3-pencil-erase').click();
      await expect(line).toHaveAttribute('data-count', '0');
    }
    await page.getByTestId('n3-pencil-toggle').click(); // 放下铅笔
    await expect(page.locator('.s0.n3')).toHaveAttribute('data-pencil', 'false');
    expect(real.length).toBe(1);
    chosen.set(g.seq, real[0]!);
  }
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


// ─────────────────────────── 守则夹 ───────────────────────────

const folder = (page: Page) => page.getByTestId('rulebook');
const paper = (page: Page) => folder(page).locator('.paper');

async function isNarrow(page: Page): Promise<boolean> {
  return page.evaluate(() => window.matchMedia('(max-width: 900px)').matches);
}

async function openFolder(page: Page): Promise<void> {
  if (!(await isNarrow(page))) return;
  if ((await folder(page).getAttribute('data-open')) !== 'true') await folder(page).locator('.folder-handle').click();
  await expect(folder(page)).toHaveAttribute('data-open', 'true');
}

async function closeFolder(page: Page): Promise<void> {
  if (!(await isNarrow(page))) return;
  if ((await folder(page).getAttribute('data-open')) === 'true') await folder(page).locator('.folder-handle').click();
  await expect(folder(page)).toHaveAttribute('data-open', 'false');
}

async function turnTo(page: Page, pageId: string): Promise<void> {
  const order = ['cover', 'general', 'sorting', 'holes', 'lanes', 'register'];
  for (let guard = 0; guard < 8; guard++) {
    const now = await paper(page).getAttribute('data-page-id');
    if (now === pageId) break;
    const dir = order.indexOf(now ?? 'cover') < order.indexOf(pageId) ? 'next' : 'prev';
    await folder(page).locator(`.folder-btn[data-dir="${dir}"]`).click();
  }
  await expect(paper(page)).toHaveAttribute('data-page-id', pageId);
  await page.waitForTimeout(500); // 翻页动画（0.42 秒）走完再量越界、再截图
}

/** 截守则夹那一块（宽屏）或打开的抽屉（手机）。 */
async function shotFolder(page: Page, width: number, name: string): Promise<void> {
  const file = join(OUT, `${width}-n3r-${name}.png`);
  await folder(page).scrollIntoViewIfNeeded();
  await folder(page).screenshot({ path: file });
  report.screenshots.push(file);
}

test('守则夹 #03：翻遍 6 页 → 翻开守则 → 铅笔对账 → 理完三份，交接本末组、假段现形、登记表本班（中英、两皮肤）', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  const root = page.locator('.s0.n3');

  await openB4(page, 'seed=wo18-a');
  await expect(folder(page)).toBeVisible();
  await expectNoOverflow(page, 'desk-with-folder');
  await expectClean(page, 'zh-CN', 'night-shift');
  await shot(page, width, '01-desk-folder', true);

  // 翻遍 6 页
  await openFolder(page);
  await expect(paper(page)).toHaveAttribute('data-page-id', 'cover');
  await expect(paper(page)).toContainText('0号地下机房 · 机房通讯守则 #03');
  await expect(paper(page)).toContainText('019 已签收');
  await shotFolder(page, width, '02-cover');
  await turnTo(page, 'general');
  await expect(paper(page)).toContainText('它会求你回一个字。一个字也不行。');
  await turnTo(page, 'sorting');
  await expect(paper(page)).toContainText('同一段来了两张不一样的，加一加就知道哪张是真的。');
  await turnTo(page, 'holes');
  await expect(page.getByTestId('holegrid')).toBeVisible();
  await expect(page.locator('[data-testid="holegrid"] i')).toHaveCount(30);
  await expect(page.locator('[data-testid="holegrid"] i.cross')).toHaveCount(1);
  await expectNoOverflow(page, 'rulebook-holes');
  await shotFolder(page, width, '03-holes');
  await turnTo(page, 'lanes');
  await expect(paper(page)).toContainText('总闸只有 3 格电');
  await shotFolder(page, width, '04-lanes');
  await turnTo(page, 'register');
  await expect(page.getByTestId('register')).toContainText('备注：第三份没收完。我回了一个字。');
  await expect(page.getByTestId('register-you').locator('.register-received')).toHaveText('0 份');
  await expectNoOverflow(page, 'rulebook-register');
  await shotFolder(page, width, '05-register');
  await closeFolder(page);

  // 提示旁的「翻开守则」：修孔台没通电 → 翻到通道与总闸
  await receiveAll(page);
  const faces = (await trayFaces(page)).filter((f) => f.kind === 'segment');
  await pick(page, faces[0]!.id);
  await page.locator('[data-testid="n3-hole"][data-row="0"][data-col="0"]').click();
  await expect(page.getByTestId('n3-notice')).toHaveAttribute('data-notice', 'patcherOff');
  await expect(page.getByTestId('n3-notice-book')).toBeVisible();
  await expect(page.getByTestId('n3-notice-book')).toHaveAttribute('data-page', 'lanes');
  await expect(page.getByTestId('n3-notice-book')).toHaveText('翻开守则 · 第 5 页');
  await page.getByTestId('n3-notice-book').click();
  await expect(paper(page)).toHaveAttribute('data-page-id', 'lanes');
  await page.waitForTimeout(500);
  await expectNoOverflow(page, 'notice-book');
  await shot(page, width, '06-notice-book');
  await closeFolder(page);
  await page.getByTestId('n3-back').click();

  // 铅笔对账：记三张、划掉一张、附言记不了
  await page.getByTestId('n3-pencil-toggle').click();
  await expect(root).toHaveAttribute('data-pencil', 'true');
  await expect(page.getByTestId('n3-hand')).toHaveAttribute('data-from', 'pencil');
  const [a, b, c] = faces as [Face, Face, Face];
  for (const f of [a, b, c]) await page.locator(`[data-testid="n3-tray"] [data-testid="n3-strip"][data-id="${f.id}"]`).click();
  const line = page.getByTestId('n3-pencil-line');
  await expect(line).toHaveAttribute('data-count', '3');
  await expect(line).toHaveAttribute('data-sum', String(a.tail + b.tail + c.tail));
  await expect(line).toHaveText(`铅笔：${a.tail} + ${b.tail} + ${c.tail} = ${a.tail + b.tail + c.tail}`);
  await expect(page.locator('[data-testid="n3-tray"] [data-tallied="true"]')).toHaveCount(3);
  await expect(root).toHaveAttribute('data-picked', ''); // 拿着铅笔点纸带不会把它拿起来
  await page.locator(`[data-testid="n3-tray"] [data-testid="n3-strip"][data-id="${b.id}"]`).click();
  await expect(line).toHaveAttribute('data-count', '2');
  const note = (await trayFaces(page)).find((f) => f.kind === 'note')!;
  await page.locator(`[data-testid="n3-tray"] [data-testid="n3-strip"][data-id="${note.id}"]`).click();
  await expect(page.locator('.n3-pencil-warn')).toBeVisible();
  await expect(line).toHaveAttribute('data-count', '2');
  await expectNoOverflow(page, 'pencil');
  await shot(page, width, '07-pencil', true);
  await page.getByTestId('n3-pencil-erase').click();
  await expect(line).toHaveAttribute('data-count', '0');
  await page.keyboard.press('Escape'); // Esc 放下铅笔
  await expect(root).toHaveAttribute('data-pencil', 'false');

  // 理第一份；切英文理第二份；切科技馆理第三份（真假两张用铅笔认）
  await workTelegram(page);
  await page.getByTestId('lang-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'en');
  await openFolder(page);
  await turnTo(page, 'holes');
  await expect(paper(page)).toContainText('Count across, count down. Where they cross, that is the one.');
  await expectClean(page, 'en', 'night-shift');
  await expectNoOverflow(page, 'en-rulebook');
  await shotFolder(page, width, '08-en-holes');
  await closeFolder(page);
  await workTelegram(page);
  await page.getByTestId('skin-switch').click();
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await workTelegram(page);
  expect(pencilShots.length).toBe(2);
  expect(pencilShots.every((p) => p.startsWith('Pencil: '))).toBe(true);

  // 交班：交接本第三份末组单独起行；假段现形；登记表本班 3 份 · 值守完成
  await expect(root).toHaveAttribute('data-status', 'cleared');
  await page.getByTestId('lang-switch').click(); // 切回中文
  await expect(root).toHaveAttribute('data-locale', 'zh-CN');
  await expect(page.getByTestId('n3-log-codebook')).toContainText('翻译机看不懂：□□□□□');
  const reveal = page.getByTestId('n3-reveal');
  await expect(reveal).toBeVisible();
  await expect(reveal).toHaveAttribute('data-where', 'discarded');
  await expect(reveal).toContainText('混进来的那一张：第 3 份');
  await expect(reveal).toContainText('你把它撕掉啦。');
  await expect(page.getByTestId('n3-pencil')).toBeHidden();
  await expectClean(page, 'zh-CN', 'museum');
  await expectNoOverflow(page, 'cleared-log');
  await page.getByTestId('n3-log').scrollIntoViewIfNeeded();
  await shot(page, width, '09-log-reveal');
  await page.getByTestId('n3-log-book').click();
  await expect(paper(page)).toHaveAttribute('data-page-id', 'register');
  await page.waitForTimeout(500);
  await expect(page.getByTestId('register-you').locator('.register-received')).toHaveText('3 份');
  await expect(page.getByTestId('register-you').locator('.patrol-out')).toHaveText('值守完成');
  await expect(paper(page)).toContainText('翻译机看不懂。那是写给你的');
  await expectNoOverflow(page, 'register-done');
  await shotFolder(page, width, '10-museum-register-done');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('守则夹 #03：英文科技馆封面与登记表；中文科技馆手绘孔格；方向键翻页', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  await openB4(page, 'seed=wo18-b&lang=en&skin=museum');
  await openFolder(page);
  await expect(paper(page)).toContainText('Science Museum · Telegraph Hall Keeper Handbook #03');
  await shotFolder(page, width, '11-en-museum-cover');
  await turnTo(page, 'register');
  await expect(page.getByTestId('register')).toContainText('I pressed the send button.');
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'en-museum-register');
  await shotFolder(page, width, '12-en-museum-register');
  await closeFolder(page);

  await openB4(page, 'seed=wo18-b&skin=museum');
  await openFolder(page);
  await expect(paper(page)).toContainText('电报展厅值守手册 #03');
  if (!(await isNarrow(page))) {
    // 宽屏：焦点不在别处时方向键翻页
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('ArrowRight');
    await expect(paper(page)).toHaveAttribute('data-page-id', 'general');
  }
  await turnTo(page, 'holes');
  await expect(paper(page)).toContainText('数横的，数竖的，交叉那个就是它！');
  await expectClean(page, 'zh-CN', 'museum');
  await expectNoOverflow(page, 'museum-holes');
  await shotFolder(page, width, '13-museum-holes');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
