/**
 * WO-25 · 第四夜终章、#BE-22 两种演出、档案柜 · B5 与《异常复盘档案 #04》（1440px / 390px）：
 *
 * 一、中文深夜值班（存档里已交完 B2～B4）：对出格数、拆穿、接通、听完四句 → 翻守则第 5 页读八行 →
 *    封线闸与应急梯门都拉开 #BE-22（四只小把手一起抖）→ 都不动 #BE-22（两只纹丝不动、墙上两条守则自己抖）→
 *    打开档案柜 · B5 → 红笔划掉推出的两行、按「上楼」拉好交班 → 终章：隔音门开、019 的剪影、楼层灯一层层灭、
 *    便签翻面、019 递红笔 → 拨自己的格数、写下 0 2 0 2 1（字照外圈 → 内圈对照）、贴到电梯厅 → 打印纸 →
 *    复盘档案 #04（十节、五个方框字）→ 回到对讲台 → 回大厅：B5 已交班、「B5 交班：上楼」、便签换成你的纸条。
 * 二、英文 + 科技馆：同样接通、按「Power Down」交班 → 终章走到收音机报时与签退 → 英文复盘档案 → 大厅。
 * 截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-25';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });
const SAVE_KEY = 'sector0.save.v1';

const BANNED_ZH =
  /二进制|逻辑|真值表|布尔|比特|算法|加密|解密|密钥|密匙|密文|明文|密码|认证|口令|哈希|重放|挑战|命题|凯撒|移位|校验|协议|字节/;
const BANNED_EN =
  /binary|truth table|logic|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|encrypt|decrypt|cipher|password|authenticat|\bhash|replay|nonce|proposition|caesar|protocol|byte/i;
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
  writeFileSync(join(OUT, `report-night4-finale-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
  const file = join(OUT, `${width}-fin-${name}.png`);
  await page.screenshot({ path: file, fullPage });
  report.screenshots.push(file);
}

/** 游玩正文（复盘档案 `debrief` 允许术语，扫描时排除）。 */
async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelector('.s0')?.children ?? [])
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
}

async function expectClean(page: Page, locale: 'zh-CN' | 'en', skin: 'night-shift' | 'museum'): Promise<void> {
  const text = await visibleText(page);
  if (locale === 'en') {
    const bare = text.replaceAll('中文', '');
    expect(bare.match(CJK)?.[0] ?? null, `英文态漏了中文：${bare.slice(0, 500)}`).toBeNull();
    expect(bare.match(BANNED_EN)?.[0] ?? null, `出现术语：${bare.slice(0, 400)}`).toBeNull();
    if (skin === 'museum') {
      // 拨杆上的皮肤名「Night Shift」、第一夜章节名「Blackout at the Isolation Door」两种皮肤同名（同 tests/i18n.test.ts）
      const scrubbed = bare.replaceAll('Night Shift', '').replaceAll('Blackout at the Isolation Door', '');
      expect(scrubbed.match(NIGHT_ONLY_EN)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
    }
    return;
  }
  expect(text.match(BANNED_ZH)?.[0] ?? null, `出现术语：${text.slice(0, 400)}`).toBeNull();
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '').replaceAll('《断电与隔离门》', '');
    expect(scrubbed.match(NIGHT_ONLY)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

const root = (page: Page) => page.locator('.s0.n4');
const narrowView = (width: number) => width <= 900;

/** 存档：B2～B4 已交班（大厅 B5 可接班）。 */
const SAVE_B4_CLEARED = JSON.stringify({
  version: 1,
  skin: null,
  muted: false,
  locale: null,
  music: true,
  nights: {
    'night-1': { cleared: true, bestMs: 400_000, collected: [] },
    'night-2': { cleared: true, bestMs: 300_000, collected: [] },
    'night-3': { cleared: true, bestMs: 500_000, collected: [] },
    'night-4': { cleared: false, bestMs: null, collected: [] },
  },
});

async function readSave(page: Page): Promise<Record<string, any>> {
  return JSON.parse((await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY)) ?? '{}');
}

async function openB5(page: Page, query: string): Promise<void> {
  await page.goto(`/?${query.replace(/seed=[^&]*&?/, '').replace(/&$/, '')}`);
  await page.getByTestId('hall').waitFor();
  await page.evaluate(([key, value]) => window.localStorage.setItem(key!, value!), [SAVE_KEY, SAVE_B4_CLEARED]);
  await page.goto(`/?night=4&${query}`);
  await root(page).waitFor();
  await passBriefing(page);
  await page.locator('.s0.n4[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
}

async function setPick(page: Page, d: number): Promise<void> {
  if ((await root(page).getAttribute('data-pick')) === String(d)) return;
  await page.locator(`[data-testid="n4-outer"][data-digit="${d}"]`).click();
  await expect(root(page)).toHaveAttribute('data-pick', String(d));
}

async function askNumber(page: Page, d: number): Promise<void> {
  await setPick(page, d);
  await page.getByTestId('n4-ask').click();
}

/** 转内圈，直到外圈 0、1、9 对着交接本的前三个字；返回拨了几格。 */
async function alignDial(page: Page): Promise<number> {
  const book = await page.locator('[data-testid="n4-book"] [data-glyph]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.glyph ?? ''));
  const facing = async (d: number) => page.locator(`[data-testid="n4-inner"][data-digit="${d}"]`).getAttribute('data-glyph');
  for (let i = 0; i < 10; i++) {
    if ((await facing(0)) === book[0] && (await facing(1)) === book[1] && (await facing(9)) === book[2]) break;
    await page.getByTestId('n4-turn-forward').click();
  }
  expect(await facing(0)).toBe(book[0]);
  return Number(await root(page).getAttribute('data-ring'));
}

async function wrongCell(page: Page, round: number, expected: number): Promise<string | null> {
  const cells = page.locator(`[data-testid="n4-cell"][data-round="${round}"]`);
  await expect(cells).toHaveCount(2);
  for (const ch of ['ch1', 'ch2']) {
    const digit = await page.locator(`[data-testid="n4-cell"][data-round="${round}"][data-channel="${ch}"]`).getAttribute('data-digit');
    if (digit !== '' && digit !== null && Number(digit) !== expected) return ch;
  }
  return null;
}

/** 对讲机那一半：对出格数、问、拆穿、回 019 的数、听完四句。 */
async function linkAndListen(page: Page): Promise<number> {
  const r = await alignDial(page);
  let wrong: string | null = null;
  let round = -1;
  for (const n of [5, 7, 2, 8]) {
    round += 1;
    await askNumber(page, n);
    wrong = await wrongCell(page, round, (n + r) % 10);
    if (wrong) break;
  }
  expect(wrong).not.toBeNull();
  await page.locator(`[data-testid="n4-cell"][data-round="${round}"][data-channel="${wrong}"]`).click();
  await page.getByTestId('n4-accuse').click();
  await expect(root(page)).toHaveAttribute('data-exposed', wrong!);
  const other = wrong === 'ch1' ? 'ch2' : 'ch1';
  const say = page.getByTestId(`n4-ch-${other}`).locator('.n4-ch-say');
  await expect(say).toHaveAttribute('data-kind', 'challenge');
  const m = Number(await say.getAttribute('data-digit'));
  await setPick(page, (m + r) % 10);
  await page.getByTestId('n4-reply').click();
  await expect(root(page)).toHaveAttribute('data-phase', 'briefing');
  for (let i = 1; i <= 4; i++) await page.getByTestId('n4-listen').click();
  await expect(root(page)).toHaveAttribute('data-phase', 'wrapUp');
  return r;
}

type Handles = { seal: boolean; booth: boolean; stairs: boolean; radio: boolean };
/** 第 5 页八行的意思：只读页上印着的字（中文深夜值班 / 英文科技馆两套），自己推。 */
const READ_LINE: Record<string, (h: Handles) => boolean> = {
  '隔音门要打开。': (h) => h.booth,
  '封线闸和应急梯门，不能都拉开。': (h) => !(h.seal && h.stairs),
  '封线闸和应急梯门，至少拉开一个。': (h) => h.seal || h.stairs,
  '封线闸拉上时，对讲机电源要关掉。': (h) => !h.seal || !h.radio,
  '封线闸不拉时，对讲机电源要开着。': (h) => h.seal || h.radio,
  '走应急梯时，对讲机电源要开着。': (h) => !h.stairs || h.radio,
  '对讲机电源开着时，应急梯门要打开。': (h) => !h.radio || h.stairs,
  '隔音门不许打开。': (h) => !h.booth,
  '隔音门要一直锁着。': (h) => !h.booth,
  '封线闸和应急梯门，都要拉开。': (h) => h.seal && h.stairs,
  '封线闸和应急梯门，都不许动。': (h) => !h.seal && !h.stairs,
  '封线闸拉上，对讲机电源也要开着。': (h) => h.seal && h.radio,
  '走应急梯，对讲机电源要关掉。': (h) => h.stairs && !h.radio,
  '封线闸不拉，对讲机电源也要关掉。': (h) => !h.seal && !h.radio,
  '应急梯门关着，对讲机电源要开着。': (h) => !h.stairs && h.radio,
};
const POSITIONS: Handles[] = Array.from({ length: 16 }, (_, m) => ({
  seal: (m & 1) !== 0,
  booth: (m & 2) !== 0,
  stairs: (m & 4) !== 0,
  radio: (m & 8) !== 0,
}));

function reason(lines: string[]): { pair: [number, number]; ways: Handles[] } {
  const found: { pair: [number, number]; ways: Handles[] }[] = [];
  for (let a = 0; a < lines.length; a++)
    for (let b = a + 1; b < lines.length; b++) {
      const rest = lines.filter((_, i) => i !== a && i !== b);
      const ways = POSITIONS.filter((h) => h.booth && rest.every((t) => READ_LINE[t]!(h)));
      if (ways.length) found.push({ pair: [a, b], ways });
    }
  expect(found).toHaveLength(1);
  return found[0]!;
}

async function closeDrawer(page: Page, width: number): Promise<void> {
  if (!narrowView(width)) return;
  if ((await page.getByTestId('rulebook').getAttribute('data-open')) === 'true') await page.keyboard.press('Escape');
  await expect(page.getByTestId('rulebook')).toHaveAttribute('data-open', 'false');
}

/** 中文深夜值班下读第 5 页（切语言前读）：返回划哪两行与两种拉法。 */
async function readPage5(page: Page, width: number): Promise<{ pair: [number, number]; ways: Handles[] }> {
  await page.getByTestId('n4-panel-book').click();
  await expect(page.getByTestId('rb-rules')).toHaveAttribute('data-live', 'true');
  const lines = (await page.locator('[data-testid="rb-rules"] button.rb-rule-text').allInnerTexts()).map((x) => x.trim());
  const out = reason(lines);
  for (const i of out.pair) await page.locator(`[data-testid="rb-rules"] button.rb-rule-text[data-line="${i}"]`).click();
  await closeDrawer(page, width);
  return out;
}

async function setHandles(page: Page, target: Handles): Promise<void> {
  for (const h of ['seal', 'booth', 'stairs', 'radio'] as const) {
    const lever = page.locator(`[data-testid="n4-handle"][data-handle="${h}"]`);
    if ((await lever.getAttribute('data-on')) !== String(target[h])) await lever.click();
    await expect(lever).toHaveAttribute('data-on', String(target[h]));
  }
}

async function execute(page: Page): Promise<void> {
  await page.getByTestId('n4-execute').click();
  await expect(page.getByTestId('n4-execute')).toHaveAttribute('data-armed', 'true');
  await page.getByTestId('n4-execute').click();
}

async function expectStamp(page: Page, width: number, id: string, name: string, check?: () => Promise<void>): Promise<void> {
  await expect(page.locator('[data-testid="ending"][data-phase="stamp"]')).toBeVisible();
  await expect(root(page)).toHaveAttribute('data-ending', id);
  report.endings.push(id);
  await page.waitForTimeout(450); // 等盖章「啪」地落定（stamp-in 0.32 秒）再量越界
  if (check) await check();
  await expectNoOverflow(page, `ending-${id}-${name}`);
  await shot(page, width, name);
  await expect(root(page)).not.toHaveAttribute('data-ending', /BE-/, { timeout: 6000 });
}

const fin = (page: Page) => page.getByTestId('n4-finale');

test('终章「上楼」：#BE-22 两种演出、档案柜 · B5、写给 021 的纸条、复盘档案 #04、大厅便签换成你的纸条', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const width = testInfo.project.use.viewport?.width ?? 0;
  const errors = watchErrors(page);

  await openB5(page, 'seed=wo25-a');
  await linkAndListen(page);
  const { ways } = await readPage5(page, width);

  // #BE-22 · 都拉：四只小把手一起抖
  await setHandles(page, { seal: true, booth: true, stairs: true, radio: true });
  await execute(page);
  await expectStamp(page, width, 'BE-22', '01-be22-both', async () => {
    await expect(page.getByTestId('n4-scene')).toHaveAttribute('data-variant', 'both');
    await expect(page.locator('[data-testid="n4-scene"] .n4-scene-handle')).toHaveCount(4);
    await expect(page.locator('[data-testid="n4-scene"] .n4-scene-handle[data-still="true"]')).toHaveCount(0);
    await expect(page.locator('.ending-caption')).toHaveText('封线闸和应急梯门一起动了。两条守则在墙上打了起来，谁也不让谁。');
    await expectClean(page, 'zh-CN', 'night-shift');
  });
  // #BE-22 · 都不拉：封线闸与应急梯门纹丝不动，墙上两条守则自己抖；盖章短句同一句
  await setHandles(page, { seal: false, booth: true, stairs: false, radio: true });
  await execute(page);
  await expectStamp(page, width, 'BE-22', '02-be22-neither', async () => {
    await expect(page.getByTestId('n4-scene')).toHaveAttribute('data-variant', 'neither');
    await expect(page.locator('[data-testid="n4-scene"] .n4-scene-handle[data-still="true"]')).toHaveCount(4);
    await expect(page.locator('[data-testid="n4-scene"] .n4-scene-handle[data-key="true"]')).toHaveCount(2);
    await expect(page.locator('[data-testid="n4-scene"] .n4-scene-rule')).toHaveCount(2);
    await expect(page.locator('.ending-caption')).toHaveText('封线闸和应急梯门一起动了。两条守则在墙上打了起来，谁也不让谁。');
  });
  await expect(page.getByTestId('n4-scene')).toBeEmpty(); // 收起后清空

  // 档案柜 · B5：#BE-22 在册（第二次是「此档案已在柜中」）
  await page.getByTestId('n4-archive').click();
  await expect(page.getByTestId('wall')).toBeVisible();
  await expect(page.locator('.wall-title')).toHaveText('异常死亡档案柜 · B5');
  await expect(page.locator('.wall-card[data-filed="true"]')).toHaveCount(1);
  await expect(page.locator('.wall-card[data-ending="BE-22"]')).toHaveAttribute('data-filed', 'true');
  await expect(page.locator('.wall-card[data-ending="BE-19"] .wall-stamp')).toHaveText('未归档');
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'wall');
  await shot(page, width, '03-wall');
  await page.getByTestId('wall-close').click();
  await expect(page.getByTestId('wall')).toBeHidden();

  // 按「上楼」交班
  const stairs = ways.find((h) => !h.seal)!;
  expect(stairs).toBeDefined();
  await setHandles(page, stairs);
  await execute(page);
  await expect(root(page)).toHaveAttribute('data-finale', 'stairs');
  await expect(fin(page)).toBeVisible({ timeout: 6000 });
  await expect(fin(page)).toHaveAttribute('data-finale', 'stairs');
  await expect(page.locator('.n4-fin-title')).toHaveText('终章 · 上楼');
  // 隔音门开了，019 的剪影
  await expect(page.getByTestId('n4-fin-figure')).toHaveAttribute('data-shown', 'true', { timeout: 6000 });
  await expect(page.getByTestId('n4-fin-caption')).toHaveText('隔音门开了。门后面站着一个人，手里攥着一支红笔。');
  await page.waitForTimeout(1300); // 剪影淡入 1.2 秒
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'fin-door');
  await shot(page, width, '04-stairs-door');
  // 楼层灯一层一层灭（B5 → B2）
  await expect(page.getByTestId('n4-fin-rows')).toHaveAttribute('data-dark', '4', { timeout: 8000 });
  await expect(page.locator('[data-testid="n4-fin-rows"] .n4-fin-row').first()).toContainText('B5');
  // 便签被撕下翻到背面，019 递红笔
  await expect(page.getByTestId('n4-fin-memo')).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('n4-note')).toBeVisible({ timeout: 6000 });
  await expect(page.getByTestId('n4-fin-caption')).toHaveText('019 把红笔递给你：「下一班是 021。用老办法给接班的人留一张纸条。」');
  await expect(page.getByTestId('n4-finale-close')).toBeHidden(); // 纸条没贴好之前不收场

  // 拨自己的格数：◀ 从 1 回到 9（0 不算），再往前到 4
  await expect(page.getByTestId('n4-note-count')).toContainText('1');
  await page.getByTestId('n4-note-back').click();
  await expect(page.getByTestId('n4-note')).toHaveAttribute('data-count', '9');
  for (let i = 0; i < 4; i++) await page.getByTestId('n4-note-forward').click();
  await expect(page.getByTestId('n4-note')).toHaveAttribute('data-count', '4');
  await page.getByTestId('n4-note-write').click();
  await expect(page.getByTestId('n4-note-glyphs')).toHaveAttribute('data-written', '5');
  // 写出来的五个字 = 外圈 0 2 0 2 1 在这个格数下对着的字（老办法）
  const legend = async (d: number) => page.locator(`[data-testid="n4-note-legend"] .n4-legend-cell[data-digit="${d}"]`).getAttribute('data-glyph');
  const marks = await page.locator('[data-testid="n4-note-glyphs"] .n4-fin-note-mark').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.glyph));
  expect(marks).toEqual([await legend(0), await legend(2), await legend(0), await legend(2), await legend(1)]);
  expect(marks).toEqual(['g4', 'g6', 'g4', 'g6', 'g5']);
  // WO-27：写满之后、贴上之前可以「擦掉重写」，不用再去改格数
  await expect(page.getByTestId('n4-note-rewrite')).toHaveText('擦掉重写');
  await page.getByTestId('n4-note-rewrite').click();
  await expect(page.getByTestId('n4-note-glyphs')).toHaveAttribute('data-written', '0');
  await expect(page.getByTestId('n4-note-pin')).toBeHidden();
  await expect(page.getByTestId('n4-note-rewrite')).toBeHidden();
  await expect(page.getByTestId('n4-note')).toHaveAttribute('data-count', '4'); // 格数不变
  await page.getByTestId('n4-note-write').click();
  await expect(page.getByTestId('n4-note-glyphs')).toHaveAttribute('data-written', '5');
  const again = await page.locator('[data-testid="n4-note-glyphs"] .n4-fin-note-mark').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.glyph));
  expect(again).toEqual(marks);
  await page.getByTestId('n4-note').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'fin-note');
  await shot(page, width, '05-stairs-note');
  await page.getByTestId('n4-note-pin').click();
  await expect(fin(page)).toHaveAttribute('data-beat', '10');
  await expect(page.getByTestId('n4-fin-caption')).toHaveText('0 号机房还有夜班。守则里多了你的红笔。');
  await expect(page.getByTestId('printer-slip')).toBeVisible();
  await page.waitForTimeout(1100); // 打印纸 0.9 秒吐出来
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'fin-end');
  await shot(page, width, '06-stairs-end');

  // 复盘档案 #04：十节（九节 + 本班归档）、第二节五个方框字、落款「交给 021」
  await page.getByTestId('printer-slip').click();
  const sheet = page.getByTestId('debrief');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.debrief-title')).toHaveText('异常复盘档案 #04');
  await expect(sheet.locator('.debrief-part')).toHaveCount(10); // 九节 + 本班归档
  await expect(sheet.locator('[data-testid="debrief-glyphs"] .debrief-glyph')).toHaveCount(5);
  await expect(sheet).toContainText('凯撒移位密码');
  await expect(sheet).toContainText('全文完 · 交给 021 · 待接班');
  await expect(sheet).toContainText('格数 4');
  await expect(sheet).toContainText('#BE-22 守则打架');
  await page.waitForTimeout(1500);
  await expectNoOverflow(page, 'debrief');
  await shot(page, width, '07-debrief-top');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(fin(page)).toBeVisible();

  // 回到对讲台：金章、登记表还在；面板上多一枚「再看一遍终章」
  await page.getByTestId('n4-finale-close').click();
  await expect(fin(page)).toBeHidden();
  await expect(page.getByTestId('n4-finale-again')).toBeVisible();
  await expect(page.getByTestId('n4-handoff')).toContainText('已交班 · 上楼');
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'back-to-desk');

  // 回大厅：B5 已交班、「B5 交班：上楼」、便签换成你的纸条；存档记住
  await page.getByTestId('exit').click();
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('floor-4')).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('hall-finale')).toHaveText('B5 交班：上楼');
  await expect(page.getByTestId('hall-note')).toHaveAttribute('data-by', '020');
  await expect(page.getByTestId('hall-note')).toContainText('—— 020 · 给 021');
  const hallMarks = await page.locator('[data-testid="hall-note-marks"] [data-glyph]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.glyph));
  expect(hallMarks).toEqual(['g4', 'g6', 'g4', 'g6', 'g5']);
  const saved = await readSave(page);
  expect(saved.nights['night-4']).toMatchObject({ cleared: true, collected: ['BE-22'] });
  expect(saved.epilogue).toEqual({ finales: ['stairs'], note: { count: 4, glyphs: [4, 6, 4, 6, 5] } });
  await expectNoOverflow(page, 'hall-note');
  await shot(page, width, '08-hall-note', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('英文 + 科技馆：按「Power Down」交班，终章走到收音机报时与签退，英文复盘档案，大厅记下 B5', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const width = testInfo.project.use.viewport?.width ?? 0;
  const errors = watchErrors(page);

  await openB5(page, 'seed=wo25-b');
  await linkAndListen(page);
  // 第 5 页用中文深夜值班读（推演只认中文原文），再切英文 + 科技馆交班
  const { ways } = await readPage5(page, width);
  await page.getByTestId('lang-switch').click();
  await page.getByTestId('skin-switch').click();
  await expect(root(page)).toHaveAttribute('data-locale', 'en');
  await expect(root(page)).toHaveAttribute('data-skin', 'museum');
  await page.waitForTimeout(500);

  // 先出一次事看英文科技馆的小场景：照开场位置按 Execute（门没开）#BE-23
  await execute(page);
  await expectStamp(page, width, 'BE-23', '09-be23-en-museum', async () => {
    await expect(page.getByTestId('n4-scene')).toHaveAttribute('data-scene', 'BE-23');
    await expect(page.locator('[data-testid="n4-scene"] .n4-scene-ring')).toHaveCount(3);
    await expectClean(page, 'en', 'museum');
  });

  const seal = ways.find((h) => h.seal)!;
  expect(seal).toBeDefined();
  await setHandles(page, seal);
  await execute(page);
  await expect(root(page)).toHaveAttribute('data-finale', 'seal');
  await expect(fin(page)).toBeVisible({ timeout: 6000 });
  await expect(page.locator('.n4-fin-title')).toHaveText('Finale · Power Down');
  // 四条线一条一条暗下去
  await expect(page.getByTestId('n4-fin-rows')).toHaveAttribute('data-dark', '2', { timeout: 8000 });
  await page.waitForTimeout(300);
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'fin-seal-dark-en');
  await shot(page, width, '10-seal-dark-en-museum');
  // 收音机报时 → 最后一拍：签退、结束语、打印纸
  await expect(page.getByTestId('n4-fin-caption')).toContainText('Six in the morning!', { timeout: 10_000 });
  await expect(fin(page)).toHaveAttribute('data-beat', '10', { timeout: 6000 });
  await expect(page.getByTestId('n4-fin-rows')).toHaveAttribute('data-dark', '4');
  await expect(page.getByTestId('n4-fin-caption')).toHaveText('The underground museum never needs a night keeper again!');
  await expect(page.getByTestId('n4-fin-signout')).toHaveText(/^Keeper log · signed out: 019 (\d\d:\d\d) · 020 \1$/);
  await expect(page.getByTestId('n4-note')).toBeHidden();
  await page.waitForTimeout(1100); // 打印纸 0.9 秒吐出来
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'fin-seal-end-en');
  await shot(page, width, '11-seal-end-en-museum');

  await page.getByTestId('printer-slip').click();
  const sheet = page.getByTestId('debrief');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.debrief-part')).toHaveCount(10); // 九节 + 本班归档
  await expect(sheet).toContainText('Caesar shift cipher');
  await expect(sheet).toContainText('The end · the underground museum powered down');
  const text = (await sheet.innerText()).replaceAll('中文', '');
  expect(text.match(CJK)?.[0] ?? null, text.slice(0, 300)).toBeNull();
  await page.waitForTimeout(1500);
  await expectNoOverflow(page, 'debrief-en');
  await shot(page, width, '12-debrief-en-museum');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.keyboard.press('Escape'); // 最后一拍：Esc 也能回到对讲台
  await expect(fin(page)).toBeHidden();

  await page.getByTestId('exit').click();
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('floor-4')).toHaveAttribute('data-status', 'cleared');
  await expect(page.getByTestId('hall-finale')).toHaveText('B5: Power Down');
  await expect(page.getByTestId('hall-note')).toHaveAttribute('data-by', '019'); // 只封过线：019 的便签照旧
  const saved = await readSave(page);
  expect(saved.epilogue).toEqual({ finales: ['seal'], note: null });
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'hall-en-museum');
  await shot(page, width, '13-hall-en-museum', true);

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
