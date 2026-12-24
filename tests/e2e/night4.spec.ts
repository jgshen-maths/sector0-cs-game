/**
 * WO-23 · 第四夜 B5 对讲室 · 外间对讲台（施工预览直链 ?night=4）：
 * 开机 → 两路频道同一句开场 → 转内圈，直到外圈 0、1、9 对着交接本前三个字 → 同一个数问两遍 #BE-20（盖章、倒带后
 * 拨号盘原样、录音条清空）→ 没拆穿就「回」#BE-19 → 问、读录音条、点住报错的那一格（中途切英文、切科技馆）→ 拆穿
 * → 回 019 问的数，接通 → 听四句，收台面板上电 → 切回中文深夜值班。
 * 另一条用例：英文 + 科技馆开机，点住听不清的那一格拆穿 #BE-21（短句里写着被关掉的是几号台）。
 * 1440px / 390px 两个视口都跑；截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

const WO_ID = process.env.WO_ID ?? 'WO-23';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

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
  writeFileSync(join(OUT, `report-night4-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
  const file = join(OUT, `${width}-n4-${name}.png`);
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
    expect(bare.match(BANNED_EN)?.[0] ?? null, `出现术语：${bare.slice(0, 400)}`).toBeNull();
    if (skin === 'museum') {
      const scrubbed = bare.replaceAll('Night Shift', '');
      expect(scrubbed.match(NIGHT_ONLY_EN)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
    }
    return;
  }
  expect(text.match(BANNED_ZH)?.[0] ?? null, `出现术语：${text.slice(0, 400)}`).toBeNull();
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '');
    expect(scrubbed.match(NIGHT_ONLY)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

const root = (page: Page) => page.locator('.s0.n4');

async function openB5(page: Page, query: string): Promise<void> {
  await page.goto(`/?night=4&${query}`);
  await root(page).waitFor();
  await page.getByTestId('boot').click();
  await page.locator('.s0.n4[data-booted="true"]').waitFor();
  await page.waitForTimeout(450);
}

/** 外圈点住一个数（已经点住就不再点，免得松开）。 */
async function setPick(page: Page, d: number): Promise<void> {
  if ((await root(page).getAttribute('data-pick')) === String(d)) return;
  await page.locator(`[data-testid="n4-outer"][data-digit="${d}"]`).click();
  await expect(root(page)).toHaveAttribute('data-pick', String(d));
}

async function askNumber(page: Page, d: number): Promise<void> {
  await setPick(page, d);
  await page.getByTestId('n4-ask').click();
}

/** 等盖章，记下编号，再等倒带收起。 */
async function expectEnding(page: Page, width: number, id: string, name: string, check?: () => Promise<void>): Promise<void> {
  await expect(page.locator('[data-testid="ending"][data-phase="stamp"]')).toBeVisible();
  await expect(root(page)).toHaveAttribute('data-ending', id);
  await expect(page.locator('.ending-stamp')).toContainText(`#${id}`);
  report.endings.push(id);
  await page.waitForTimeout(450); // 等盖章「啪」地落下（stamp-in 0.32 秒放大缩回）再量越界，同第三夜
  if (check) await check();
  await expectNoOverflow(page, `ending-${id}`);
  await shot(page, width, name);
  await expect(root(page)).not.toHaveAttribute('data-ending', /BE-/, { timeout: 6000 });
}

/** 转内圈，直到外圈 0、1、9 对着交接本的前三个字；返回拨了几格。 */
async function alignDial(page: Page): Promise<number> {
  const book = await page.locator('[data-testid="n4-book"] [data-glyph]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.glyph ?? ''));
  expect(book).toHaveLength(5);
  const facing = async (d: number) => page.locator(`[data-testid="n4-inner"][data-digit="${d}"]`).getAttribute('data-glyph');
  for (let i = 0; i < 10; i++) {
    if ((await facing(0)) === book[0] && (await facing(1)) === book[1] && (await facing(9)) === book[2]) break;
    await page.getByTestId('n4-turn-forward').click();
  }
  expect(await facing(0)).toBe(book[0]);
  expect(await facing(2)).toBe(book[3]);
  return Number(await root(page).getAttribute('data-ring'));
}

/** 在第 round 问里找一格报了数、而且数不对的回答（只读录音条上的数）。 */
async function wrongCell(page: Page, round: number, expected: number): Promise<string | null> {
  const cells = page.locator(`[data-testid="n4-cell"][data-round="${round}"]`);
  await expect(cells).toHaveCount(2);
  for (const ch of ['ch1', 'ch2']) {
    const digit = await page.locator(`[data-testid="n4-cell"][data-round="${round}"][data-channel="${ch}"]`).getAttribute('data-digit');
    if (digit !== '' && digit !== null && Number(digit) !== expected) return ch;
  }
  return null;
}

test('B5 对讲台：对出格数、两次出事倒带、拆穿回声、互认接通、听完四句面板上电；中途切英文与科技馆', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const width = testInfo.project.use.viewport?.width ?? 0;
  const errors = watchErrors(page);

  await openB5(page, 'seed=wo23-a');
  await expect(root(page)).toHaveAttribute('data-phase', 'radio');
  await expect(page.getByTestId('n4-ch-ch1').locator('.n4-ch-say')).toHaveText('我是 019。问我那句话。');
  await expect(page.getByTestId('n4-ch-ch2').locator('.n4-ch-say')).toHaveText('我是 019。问我那句话。');
  await expect(page.getByTestId('n4-panel')).toHaveAttribute('data-powered', 'false');
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'open');
  await shot(page, width, '01-open', true);

  // 没点住数就按「问」：只给提示
  await page.getByTestId('n4-ask').click();
  await expect(page.getByTestId('n4-notice')).toHaveAttribute('data-notice', 'pickFirst');

  const r = await alignDial(page);
  expect(r).toBeGreaterThan(0);
  await expectNoOverflow(page, 'dial-aligned');
  await shot(page, width, '02-dial-aligned');

  // #BE-20：同一个数问两遍
  await askNumber(page, 3);
  await expect(page.locator('[data-testid="n4-strip"] .n4-row[data-kind="round"]')).toHaveCount(1);
  await page.getByTestId('n4-ask').click();
  await expectEnding(page, width, 'BE-20', '03-be20');
  await expect(root(page)).toHaveAttribute('data-ring', String(r)); // 拨号盘原样
  await expect(page.getByTestId('n4-strip')).toHaveAttribute('data-rows', '1'); // 只剩开场
  await expect(root(page)).toHaveAttribute('data-pick', '');

  // #BE-19：还没拆穿，回声问着你数时按了「回」
  await askNumber(page, 4);
  await page.getByTestId('n4-reply').click();
  await expectEnding(page, width, 'BE-19', '04-be19');
  await expect(root(page)).toHaveAttribute('data-ring', String(r));

  // 问、读录音条：找出报错的那一格
  let n = 5;
  await askNumber(page, n);
  let round = 0;
  let wrong = await wrongCell(page, round, (n + r) % 10);
  if (!wrong) {
    n = 7;
    round = 1;
    await askNumber(page, n);
    wrong = await wrongCell(page, round, (n + r) % 10);
  }
  expect(wrong).not.toBeNull();
  // 没点住就按「拆穿」：只提醒先点住一句
  await page.getByTestId('n4-accuse').click();
  await expect(page.getByTestId('n4-notice')).toHaveAttribute('data-notice', 'pickLine');
  // 催促的那几句在纸上，但不是按钮
  await expect(page.locator('[data-testid="n4-strip"] .n4-cell[data-kind="answerMe"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="n4-strip"] button.n4-cell[data-kind="answerMe"]')).toHaveCount(0);
  const target = page.locator(`[data-testid="n4-cell"][data-round="${round}"][data-channel="${wrong}"]`);
  await target.click();
  await expect(target).toHaveAttribute('aria-pressed', 'true');
  await expectNoOverflow(page, 'held');
  await shot(page, width, '05-held', true);

  // 中途切英文、切科技馆：拨号盘、录音条与点住的那一格原样
  await page.getByTestId('lang-switch').click();
  await expect(root(page)).toHaveAttribute('data-locale', 'en');
  await expectClean(page, 'en', 'night-shift');
  await page.getByTestId('skin-switch').click();
  await expect(root(page)).toHaveAttribute('data-skin', 'museum');
  await page.waitForTimeout(500);
  await expectClean(page, 'en', 'museum');
  await expect(root(page)).toHaveAttribute('data-ring', String(r));
  await expect(target).toHaveAttribute('aria-pressed', 'true');
  await expectNoOverflow(page, 'held-en-museum');
  await shot(page, width, '06-held-en-museum', true);

  await page.getByTestId('n4-accuse').click();
  await expect(root(page)).toHaveAttribute('data-exposed', wrong!);
  const other = wrong === 'ch1' ? 'ch2' : 'ch1';
  const say = page.getByTestId(`n4-ch-${other}`).locator('.n4-ch-say');
  await expect(say).toHaveAttribute('data-kind', 'challenge');
  const m = Number(await say.getAttribute('data-digit'));
  await expect(page.getByTestId(`n4-ch-${wrong}`)).toHaveAttribute('data-lamp', 'hiss');
  await setPick(page, (m + r) % 10);
  await page.getByTestId('n4-reply').click();
  await expect(root(page)).toHaveAttribute('data-phase', 'briefing');
  await expect(page.getByTestId(`n4-ch-${other}`)).toHaveAttribute('data-lamp', 'steady');
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'linked-en-museum');
  await shot(page, width, '07-linked-en-museum');

  // 切回中文深夜值班，听四句
  await page.getByTestId('skin-switch').click();
  await page.getByTestId('lang-switch').click();
  await expect(root(page)).toHaveAttribute('data-locale', 'zh-CN');
  await expect(root(page)).toHaveAttribute('data-skin', 'night-shift');
  for (let i = 1; i <= 4; i++) {
    await page.getByTestId('n4-listen').click();
    await expect(page.locator('[data-testid="n4-brief"] li')).toHaveCount(i);
  }
  await expect(page.locator('[data-testid="n4-brief"] li').first()).toHaveText('是我。你对出来了。');
  await expect(root(page)).toHaveAttribute('data-phase', 'wrapUp');
  await expect(page.getByTestId('n4-panel')).toHaveAttribute('data-powered', 'true');
  await page.waitForTimeout(600);
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'powered');
  await shot(page, width, '08-powered', true);
  // 档案柜 · B5 记下了两张
  await expect(page.getByTestId('n4-archive')).toContainText('2/6');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});

test('B5 英文 + 科技馆开机：点住听不清的那一格揭穿 #BE-21，短句写着关掉的是几号台', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const width = testInfo.project.use.viewport?.width ?? 0;
  const errors = watchErrors(page);

  await openB5(page, 'seed=wo23-b&lang=en&skin=museum');
  await expect(root(page)).toHaveAttribute('data-locale', 'en');
  await expect(root(page)).toHaveAttribute('data-skin', 'museum');
  await expect(page.getByTestId('n4-ch-ch1').locator('.n4-ch-say')).toHaveText('This is 019. Ask me our secret game.');
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'open-en-museum');
  await shot(page, width, '09-open-en-museum', true);

  await askNumber(page, 6);
  const stat = page.locator('[data-testid="n4-cell"][data-round="0"][data-kind="static"]');
  await expect(stat).toHaveCount(1);
  const ch = await stat.getAttribute('data-channel');
  await stat.click();
  await page.getByTestId('n4-accuse').click();
  await expectEnding(page, width, 'BE-21', '10-be21-en-museum', async () => {
    await expect(page.locator('.ending-caption')).toContainText(ch === 'ch1' ? 'Desk 1' : 'Desk 2');
    await expectClean(page, 'en', 'museum');
  });
  await expect(page.getByTestId('n4-strip')).toHaveAttribute('data-rows', '1');
  await expect(page.getByTestId('n4-archive')).toContainText('1/6');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
