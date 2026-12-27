/**
 * WO-24 起：面板上电后接着走守则夹 #04 第 5 页——读八行、红笔划两行、第三笔「只够划两行」、擦掉再划；
 * 照开场位置按「执行」#BE-23（把手与红笔倒带后原样）；中途切英文 + 科技馆看第 5 页；按推出来的拉法交班，
 * 金章与登记表签退。第二条用例另翻到第 4 页看 018 的五个方框字。
 *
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

import { passBriefing } from './brief';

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
  await passBriefing(page);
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


type Handles = { seal: boolean; booth: boolean; stairs: boolean; radio: boolean };
/** 第 5 页八行的意思：测试只读页上印着的中文字，自己推（不读引擎）。 */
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

/** 划掉哪两行后剩下六行加 019 红笔「我在隔音门后面」能同时成立：只有一组。 */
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

const narrowView = (width: number) => width <= 900;

async function closeDrawer(page: Page, width: number): Promise<void> {
  if (!narrowView(width)) return;
  if ((await page.getByTestId('rulebook').getAttribute('data-open')) === 'true') await page.keyboard.press('Escape');
  await expect(page.getByTestId('rulebook')).toHaveAttribute('data-open', 'false');
}

async function setHandles(page: Page, target: Handles): Promise<void> {
  for (const h of ['seal', 'booth', 'stairs', 'radio'] as const) {
    const lever = page.locator(`[data-testid="n4-handle"][data-handle="${h}"]`);
    if ((await lever.getAttribute('data-on')) !== String(target[h])) await lever.click();
    await expect(lever).toHaveAttribute('data-on', String(target[h]));
  }
}

async function execute(page: Page): Promise<void> {
  await page.getByTestId('n4-execute').click(); // 掀开护盖
  await expect(page.getByTestId('n4-execute')).toHaveAttribute('data-armed', 'true');
  await page.getByTestId('n4-execute').click();
}

/** 终章（WO-25）：等它升起、走到最后一拍（上楼先写纸条、贴好），按「回到对讲台」。 */
async function finishFinale(page: Page, finale: string): Promise<void> {
  const layer = page.getByTestId('n4-finale');
  await expect(layer).toBeVisible({ timeout: 6000 });
  if (finale === 'stairs') {
    await expect(page.getByTestId('n4-note-write')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('n4-note-write').click();
    await expect(page.getByTestId('n4-note-pin')).toBeVisible({ timeout: 5000 });
    await page.getByTestId('n4-note-pin').click();
  }
  await expect(page.getByTestId('n4-finale-close')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('n4-finale-close').click();
  await expect(layer).toBeHidden();
}

async function shotAt(page: Page, width: number, name: string, testid: string): Promise<void> {
  await page.getByTestId(testid).scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot(page, width, name);
}

test('B5 对讲台：对出格数、两次出事倒带、拆穿回声、互认接通、听完四句面板上电；中途切英文与科技馆', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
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

  // ── WO-24：守则夹 #04 第 5 页 ──
  await page.getByTestId('n4-panel-book').click();
  const folderBox = page.getByTestId('rulebook');
  await expect(folderBox).toHaveAttribute('data-open', 'true');
  await expect(folderBox.locator('.paper')).toHaveAttribute('data-page-id', 'wrap');
  await expect(page.getByTestId('rb-rules')).toHaveAttribute('data-live', 'true');
  await expect(page.getByTestId('n4-handoff')).toBeHidden(); // 交班前面板上没有金章（连空框也没有）
  const ruleButtons = page.locator('[data-testid="rb-rules"] button.rb-rule-text');
  await expect(ruleButtons).toHaveCount(8);
  const lines = (await ruleButtons.allInnerTexts()).map((x) => x.trim());
  for (const line of lines) expect(READ_LINE[line], line).toBeDefined();
  // 八行同一种块、同一种字：每一行的字体、字号、颜色都一样
  const looks = await ruleButtons.evaluateAll((els) =>
    els.map((e) => {
      const c = getComputedStyle(e);
      return `${c.fontFamily}|${c.fontSize}|${c.color}|${c.fontWeight}|${c.lineHeight}`;
    }),
  );
  expect(new Set(looks).size).toBe(1);
  const { pair, ways } = reason(lines);
  const strike = (i: number) => page.locator(`[data-testid="rb-rules"] button.rb-rule-text[data-line="${i}"]`).click();
  const row = (i: number) => page.locator(`[data-testid="rb-rules"] .rb-rule[data-line="${i}"]`);
  await strike(pair[0]);
  await strike(pair[1]);
  await expect(row(pair[0])).toHaveAttribute('data-struck', 'true');
  await expect(row(pair[1])).toHaveAttribute('data-struck', 'true');
  // 第三笔：红笔只够划两行（不出事、不划）
  const third = [0, 1, 2].find((i) => !pair.includes(i))!;
  await strike(third);
  await expect(page.getByTestId('n4-folder-notice')).toHaveAttribute('data-notice', 'strikeLimit');
  await expect(row(third)).toHaveAttribute('data-struck', 'false');
  // 擦掉一行再划回来
  await strike(pair[1]);
  await expect(row(pair[1])).toHaveAttribute('data-struck', 'false');
  await strike(pair[1]);
  await expect(row(pair[1])).toHaveAttribute('data-struck', 'true');
  await expectClean(page, 'zh-CN', 'night-shift');
  await page.waitForTimeout(500); // 抽屉重新拉开时纸页的翻页动画（translateX 12px）会重播，等它落定再量
  await expectNoOverflow(page, 'rules-struck');
  await shotAt(page, width, '11-rules-struck', 'rb-rules');

  // 照开场位置按「执行」：隔音门没开 → #BE-23；倒带后把手与红笔原样
  await closeDrawer(page, width);
  const before = await root(page).getAttribute('data-handles');
  await execute(page);
  await expectEnding(page, width, 'BE-23', '12-be23');
  await expect(root(page)).toHaveAttribute('data-handles', before!);
  await expect(root(page)).toHaveAttribute('data-struck', [...pair].sort((a, b) => a - b).join(','));

  // 中途切英文 + 科技馆看第 5 页：八行换成科技馆的英文，划线原样
  await page.getByTestId('lang-switch').click();
  await page.getByTestId('skin-switch').click();
  await expect(root(page)).toHaveAttribute('data-skin', 'museum');
  await page.waitForTimeout(500);
  await page.getByTestId('n4-panel-book').click();
  await expect(page.getByTestId('rb-rules')).toContainText('hut door');
  await expect(row(pair[0])).toHaveAttribute('data-struck', 'true');
  await expectClean(page, 'en', 'museum');
  await page.waitForTimeout(500); // 抽屉重新拉开时纸页的翻页动画（translateX 12px）会重播，等它落定再量
  await expectNoOverflow(page, 'rules-en-museum');
  await shotAt(page, width, '13-rules-en-museum', 'rb-rules');
  await closeDrawer(page, width);
  await expect(page.getByTestId('n4-execute')).toContainText('Execute');

  // 切回中文深夜值班，按推出来的拉法之一交班
  await page.getByTestId('skin-switch').click();
  await page.getByTestId('lang-switch').click();
  await expect(root(page)).toHaveAttribute('data-locale', 'zh-CN');
  const way = ways[0]!;
  await setHandles(page, way);
  await execute(page);
  await expect(root(page)).toHaveAttribute('data-status', 'cleared');
  const finale = await root(page).getAttribute('data-finale');
  expect(['seal', 'stairs']).toContain(finale);
  await expect(page.getByTestId('n4-handoff')).toBeVisible();
  await expect(page.getByTestId('n4-handoff')).toContainText(finale === 'seal' ? '已交班 · 封线' : '已交班 · 上楼');
  // WO-25：金章落定后升起终章，走完（上楼要先写好给 021 的纸条）再回到对讲台，再量面板（金章与「再看一遍终章」）
  await finishFinale(page, finale!);
  await expect(page.getByTestId('n4-finale-again')).toBeVisible();
  await page.waitForTimeout(450);
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'handoff');
  await shotAt(page, width, '14-handoff', 'n4-panel');
  // 登记表本班一行：认出打勾、签退写交班时刻
  await page.getByTestId('n4-panel-book').click();
  await folderBox.locator('.folder-btn[data-dir="next"]').click();
  await expect(folderBox.locator('.paper')).toHaveAttribute('data-page-id', 'register');
  const you = page.getByTestId('radio-register-you');
  await expect(you.locator('.radio-register-known')).toHaveText('✓');
  await expect(you.locator('.patrol-out')).toHaveText(/^\d\d:\d\d$/);
  await page.waitForTimeout(500); // 抽屉重新拉开时纸页的翻页动画（translateX 12px）会重播，等它落定再量
  await expectNoOverflow(page, 'register');
  await shotAt(page, width, '15-register', 'radio-register');
  await expect(page.getByTestId('n4-archive')).toContainText('3/6');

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
  await expect(page.getByTestId('n4-ch-ch1').locator('.n4-ch-say')).toHaveText('This is 019. Play our secret game with me.');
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

  // WO-24：翻到守则第 4 页，018 留给 019 的纸条——五个方框字与对讲台同形
  const folderBox = page.getByTestId('rulebook');
  if (narrowView(width)) await folderBox.locator('.folder-handle').click();
  for (let i = 0; i < 3; i++) await folderBox.locator('.folder-btn[data-dir="next"]').click();
  await expect(folderBox.locator('.paper')).toHaveAttribute('data-page-id', 'oldway');
  const marks = await page.locator('[data-testid="rb-example"] [data-glyph]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.glyph));
  expect(marks).toEqual(['g3', 'g4', 'g1', 'g4', 'g2']);
  await expect(page.getByTestId('rb-example')).toContainText('His secret count was 3');
  // 没上电时第 5 页八行只是印着的字
  await folderBox.locator('.folder-btn[data-dir="next"]').click();
  await expect(page.getByTestId('rb-rules')).toHaveAttribute('data-live', 'false');
  await expect(page.locator('[data-testid="rb-rules"] button')).toHaveCount(0);
  await folderBox.locator('.folder-btn[data-dir="prev"]').click();
  await expectClean(page, 'en', 'museum');
  await page.waitForTimeout(500); // 抽屉重新拉开时纸页的翻页动画（translateX 12px）会重播，等它落定再量
  await expectNoOverflow(page, 'example-en-museum');
  await shotAt(page, width, '16-example-en-museum', 'rb-example');

  report.consoleErrors.push(...errors);
  expect(errors).toEqual([]);
});
