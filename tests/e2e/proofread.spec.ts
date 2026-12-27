/**
 * WO-26 · 全流程中英双语终校（浏览器）：大厅 + 四夜 × 中英 × 两种皮肤，1440px / 390px 两个视口。
 * 每种组合从地址栏直达：先在简报第一页扫一次可见文字，跳过简报后在台面上再扫一次。
 * 扫的是四夜禁词并集（门名豁免）、英文态不漏汉字、科技馆不串深夜值班的叫法；同时量横向溢出、记控制台报错。
 * 截图与报告写入 .duet/screenshots/<工单号>/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { passBriefing } from './brief';

const WO_ID = process.env.WO_ID ?? 'WO-26';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
const BANNED_ZH =
  /二进制|逻辑|真值表|布尔|比特|位运算|算法|二分|对数|节点|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|信道|重传|字节|加密|解密|密钥|密匙|密文|明文|密码|认证|口令|哈希|重放|挑战|命题|凯撒|移位|与门|或门|非门|与非|万能件|反相件|串联件|并联件/;
const BANNED_EN =
  /binary|truth table|logic|boolean|\bbits?\b|\bcpu\b|algorithm|logarithm|\bnodes?\b|\binputs?\b|\boutputs?\b|\bcode\b|parity|checksum|deadlock|\bhash|protocol|schedul|\bbytes?\b|packet|encrypt|decrypt|cipher|password|authenticat|replay|nonce|proposition|caesar|\bXOR\b/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味|守则|隔音间|电报室|拆穿|交班|收台/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|booth|handover|line breaker/i;

interface Check {
  step: string;
  scrollWidth: number;
  clientWidth: number;
  offenders: string[];
}

const report: { project: string; consoleErrors: string[]; overflow: Check[]; scanned: string[]; screenshots: string[] } = {
  project: '',
  consoleErrors: [],
  overflow: [],
  scanned: [],
  screenshots: [],
};

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-proofread-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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

/** 页面上看得到的字（复盘档案层除外）。 */
async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('#app .s0'))
      .flatMap((root) => Array.from(root.children))
      .filter((n) => (n as HTMLElement).dataset.testid !== 'debrief')
      .map((n) => (n as HTMLElement).innerText ?? '')
      .join('\n'),
  );
}

type Locale = 'zh-CN' | 'en';
type Skin = 'night-shift' | 'museum';

async function scan(page: Page, step: string, locale: Locale, skin: Skin): Promise<void> {
  let text = await visibleText(page);
  expect(text.trim().length, `${step}: 页面上没有字`).toBeGreaterThan(0);
  // 两皮肤同名的拨杆档名、第一夜章节名
  text = text
    .replaceAll('深夜值班', '')
    .replaceAll('科技馆断电夜', '')
    .replaceAll('Night Shift', '')
    .replaceAll('Museum Blackout', '')
    .replaceAll('Blackout at the Isolation Door', '')
    .replaceAll('《断电与隔离门》', '');
  if (locale === 'en') {
    const en = text.replaceAll('中文', '');
    expect(en.match(CJK)?.[0] ?? null, `${step}: 英文态漏了中文：${en.slice(0, 400)}`).toBeNull();
    expect(en.match(BANNED_EN)?.[0] ?? null, `${step}: 出现术语：${en.slice(0, 400)}`).toBeNull();
    if (skin === 'museum') expect(en.match(NIGHT_ONLY_EN)?.[0] ?? null, `${step}: 科技馆串台`).toBeNull();
  } else {
    // SPEC 定名的「#BE-04 逻辑倒反」「1024 号幽灵节点」与第一夜深夜值班的「调度指令」
    const zh = text.replaceAll('逻辑倒反', '').replaceAll('幽灵节点', '').replaceAll('调度指令', '');
    expect(zh.match(BANNED_ZH)?.[0] ?? null, `${step}: 出现术语：${zh.slice(0, 400)}`).toBeNull();
    if (skin === 'museum') expect(zh.match(NIGHT_ONLY_ZH)?.[0] ?? null, `${step}: 科技馆串台：${zh.slice(0, 400)}`).toBeNull();
  }
  report.scanned.push(step);
}

async function shot(page: Page, width: number, name: string): Promise<void> {
  const file = join(OUT, `${width}-${name}.png`);
  await page.screenshot({ path: file });
  report.screenshots.push(file);
}

const COMBOS: Array<{ locale: Locale; skin: Skin }> = [
  { locale: 'zh-CN', skin: 'night-shift' },
  { locale: 'zh-CN', skin: 'museum' },
  { locale: 'en', skin: 'night-shift' },
  { locale: 'en', skin: 'museum' },
];
const tag = (c: { locale: Locale; skin: Skin }) => `${c.locale === 'en' ? 'en' : 'zh'}-${c.skin === 'museum' ? 'museum' : 'night'}`;

for (const combo of COMBOS) {
  test(`终校 · 大厅 · ${tag(combo)}`, async ({ page }, testInfo) => {
    const width = testInfo.project.use.viewport!.width;
    const errors = watchErrors(page);
    await page.goto(`/?lang=${combo.locale}&skin=${combo.skin}`);
    await expect(page.getByTestId('hall')).toHaveAttribute('data-locale', combo.locale);
    await page.waitForTimeout(400);
    const step = `hall-${tag(combo)}`;
    await scan(page, step, combo.locale, combo.skin);
    await expectNoOverflow(page, step);
    await shot(page, width, `pf-hall-${tag(combo)}`);
    report.consoleErrors.push(...errors);
    expect(errors).toEqual([]);
  });

  for (const night of [1, 2, 3, 4]) {
    test(`终校 · 第${night}夜 · ${tag(combo)}`, async ({ page }, testInfo) => {
      const width = testInfo.project.use.viewport!.width;
      const errors = watchErrors(page);
      await page.goto(`/?night=${night}&lang=${combo.locale}&skin=${combo.skin}&seed=2026`);
      await page.locator('.s0[data-booted]').first().waitFor();
      // 简报第一页
      const brief = page.locator('[data-testid="briefing-skip"]:visible').first();
      if (await brief.count()) {
        await page.waitForTimeout(300);
        const step = `n${night}-brief-${tag(combo)}`;
        await scan(page, step, combo.locale, combo.skin);
        await expectNoOverflow(page, step);
        await shot(page, width, `pf-n${night}-brief-${tag(combo)}`);
      }
      await passBriefing(page);
      await page.waitForTimeout(500);
      const step = `n${night}-desk-${tag(combo)}`;
      await scan(page, step, combo.locale, combo.skin);
      await expectNoOverflow(page, step);
      await shot(page, width, `pf-n${night}-desk-${tag(combo)}`);
      report.consoleErrors.push(...errors);
      expect(errors).toEqual([]);
    });
  }
}
