/**
 * WO-24A · 全层手动翻页剧情简报 + B4 电报室「4 拍过场 Demo」与常驻步骤条（1440px / 390px，中英、两皮肤）。
 *
 * 1. B1 大厅置顶背景卡两行；B2～B5 进场简报三页：等 2.5 秒仍停在第 1 页、本层不开表；「下一句」/ Enter 翻页，
 *    「跳过简报」直接进；卡片居中、0 横向溢出。
 * 2. B4：简报最后一页「开始演练」→ 4 拍 Demo（真面板上的高亮框不压住气泡里的按钮；第 4 拍电键红框）→ 再看一遍 →
 *    「我懂了，开始值班」开表 → 常驻步骤条 1 → 2；翻阅守则停表（桌面点守则 / 手机拉抽屉），回到台面恢复；
 *    守则夹 #03 首页「重看操作 Demo」；中途切英文 + 科技馆再看一遍。
 * 3. 英文 + 科技馆：大厅背景卡与四层简报。
 * 截图与报告写入 .duet/screenshots/<工单号>/（报告 report-briefing-<宽度>.json）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

const WO_ID = process.env.WO_ID ?? 'WO-24A';
const OUT = join('.duet', 'screenshots', WO_ID);
mkdirSync(OUT, { recursive: true });

const BANNED_ZH = /二进制|逻辑|真值表|布尔|比特|算法|奇偶|校验|死锁|哈希|协议|字节|加密|密钥|密码|口令/;
const BANNED_EN = /binary|truth table|logic|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|parity|checksum|deadlock|\bhash|protocol|byte|cipher|password/i;
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3400-\u9fff]/;

interface Overflow {
  step: string;
  scrollWidth: number;
  clientWidth: number;
  offenders: string[];
}

const report: {
  project: string;
  consoleErrors: string[];
  overflow: Overflow[];
  screenshots: string[];
  demoOverlap: { step: string; overlaps: number }[];
} = { project: '', consoleErrors: [], overflow: [], screenshots: [], demoOverlap: [] };

test.afterAll(({}, testInfo) => {
  report.project = testInfo.project.name;
  const width = testInfo.project.use.viewport?.width ?? 0;
  writeFileSync(join(OUT, `report-briefing-${width}.json`), `${JSON.stringify(report, null, 2)}\n`);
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
      if (node.closest('.demo-shade')) continue; // 遮罩 SVG 本身就是整屏
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (node.classList.contains('demo-focus')) continue; // 高亮框跟着目标，目标在屏外时框也在屏外（position: fixed，不撑宽页面）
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

async function shot(page: Page, width: number, name: string): Promise<void> {
  const file = join(OUT, `${width}-brief-${name}.png`);
  await page.screenshot({ path: file });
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
    expect(bare.match(CJK)?.[0] ?? null, `英文态漏了中文：${bare.slice(0, 400)}`).toBeNull();
    expect(bare.match(BANNED_EN)?.[0] ?? null, `出现术语：${bare.slice(0, 400)}`).toBeNull();
    if (skin === 'museum') {
      const scrubbed = bare.replaceAll('Night Shift', '').replaceAll('Blackout at the Isolation Door', '');
      expect(scrubbed.match(NIGHT_ONLY_EN)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
    }
    return;
  }
  expect(text.match(BANNED_ZH)?.[0] ?? null, `出现术语：${text.slice(0, 400)}`).toBeNull();
  if (skin === 'museum') {
    const scrubbed = text.replaceAll('深夜值班', '').replaceAll('《断电与隔离门》', ''); // 第一夜章节名两种皮肤同名
    expect(scrubbed.match(NIGHT_ONLY)?.[0] ?? null, `科技馆串台：${scrubbed.slice(0, 400)}`).toBeNull();
  }
}

/** 简报卡片在视口里居中（水平中线差不到 2 像素），整张在屏内。 */
async function expectCentered(page: Page, step: string): Promise<void> {
  const m = await page.evaluate(() => {
    const r = document.querySelector('.brief-card')!.getBoundingClientRect();
    return { mid: r.left + r.width / 2, vw: document.documentElement.clientWidth, top: r.top, bottom: r.bottom, vh: window.innerHeight };
  });
  expect(Math.abs(m.mid - m.vw / 2), `${step}: 水平居中`).toBeLessThan(2);
  expect(m.top, `${step}: 顶在屏内`).toBeGreaterThanOrEqual(0);
  expect(m.bottom, `${step}: 底在屏内`).toBeLessThanOrEqual(m.vh);
}

/** Demo 气泡里的按钮不被任何高亮框压住（框与按钮行不相交），高亮框至少一个在屏内。 */
async function expectDemoClear(page: Page, step: string): Promise<void> {
  await page.waitForTimeout(250); // 等滚动与重新画框落定
  const m = await page.evaluate(() => {
    const btns = document.querySelector('[data-testid="demo-btns"]')!.getBoundingClientRect();
    const skip = document.querySelector('[data-testid="demo-skip"]')!.getBoundingClientRect();
    const frames = Array.from(document.querySelectorAll('[data-testid="demo-focus"]')).map((f) => f.getBoundingClientRect());
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const onScreen = frames.filter((f) => f.bottom > 0 && f.top < window.innerHeight).length;
    return { overlaps: frames.filter((f) => hit(f, btns) || hit(f, skip)).length, frames: frames.length, onScreen };
  });
  report.demoOverlap.push({ step, overlaps: m.overlaps });
  expect(m.frames, `${step}: 高亮框`).toBeGreaterThan(0);
  expect(m.onScreen, `${step}: 屏内高亮框`).toBeGreaterThan(0);
  expect(m.overlaps, `${step}: 高亮框压住了按钮`).toBe(0);
}

const lever = (page: Page, machine: string, up: boolean) => page.locator(`[data-testid="n3-lever"][data-machine="${machine}"][data-up="${up}"]`);

async function pullUp(page: Page, machine: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const down = lever(page, machine, false);
    if ((await down.count()) === 0) return;
    await down.first().click();
  }
}

async function openRulebook(page: Page, width: number): Promise<void> {
  const folder = page.getByTestId('rulebook');
  if (width < 900 && (await folder.getAttribute('data-open')) !== 'true') await folder.locator('.folder-handle').click();
}

test('B1 背景卡 + B2～B5 简报手动翻页：不自动消失、Enter 翻页、跳过、卡片居中（中文深夜值班）', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;

  await page.goto('/');
  await page.getByTestId('hall').waitFor();
  const story = page.getByTestId('hall-story');
  await expect(story).toBeVisible();
  await expect(story).toContainText('上一班值班员 019 失联在地下深处，电梯逐层锁死。');
  await expect(story).toContainText('你是接班员 020——修好每一层的故障，才能拿到下一层权限找到他。');
  const storyBox = await story.boundingBox();
  const liftBox = await page.getByTestId('lift').boundingBox();
  expect(storyBox!.y + storyBox!.height).toBeLessThanOrEqual(liftBox!.y + 1); // 在电梯面板上方
  await expectClean(page, 'zh-CN', 'night-shift');
  await expectNoOverflow(page, 'hall-story');
  await shot(page, width, '01-hall-story');

  const nights: Array<{ n: number; cls: string; head: string; title: string }> = [
    { n: 1, cls: '.s0', head: '发生了什么', title: 'B2 · 第一夜 · 接班简报' },
    { n: 2, cls: '.s0.n2', head: '发生了什么', title: 'B3 · 第二夜 · 接班简报' },
    { n: 3, cls: '.s0.n3', head: '发生了什么', title: 'B4 · 第三夜 · 接班简报' },
    { n: 4, cls: '.s0.n4', head: '发生了什么', title: 'B5 · 第四夜 · 接班简报' },
  ];
  for (const night of nights) {
    await page.goto(`/?night=${night.n}&seed=wo24a-${night.n}`);
    const brief = page.getByTestId('briefing');
    await expect(brief).toBeVisible();
    await expect(brief.locator('.brief-title')).toHaveText(night.title);
    await expect(page.getByTestId('briefing-head')).toHaveText(night.head);
    await page.waitForTimeout(2500); // 旧字幕 1.6～1.8 秒就自己没了；现在不点就一直停着
    await expect(brief).toHaveAttribute('data-page', '1');
    await expect(page.locator(`${night.cls}[data-booted="false"]`)).toHaveCount(1);
    await expectCentered(page, `brief-${night.n}-1`);
    await expectNoOverflow(page, `brief-${night.n}-1`);
    await expectClean(page, 'zh-CN', 'night-shift');
    await shot(page, width, `0${night.n + 1}-night${night.n}-page1`);
    await page.getByTestId('briefing-next').click();
    await expect(brief).toHaveAttribute('data-page', '2');
    await expect(page.getByTestId('briefing-head')).toHaveText('不修会怎样');
    await page.keyboard.press('Enter'); // 焦点在「下一句」上：按一下只翻一页
    await expect(brief).toHaveAttribute('data-page', '3');
    await expect(page.getByTestId('briefing-head')).toHaveText('今晚怎么算过关');
    await expect(page.getByTestId('briefing-next')).toHaveText(night.n === 3 ? '开始演练' : '进入本层');
    await expectNoOverflow(page, `brief-${night.n}-3`);
    if (night.n === 2) {
      await page.getByTestId('briefing-skip').click(); // 第三页也能直接跳过
    } else {
      await page.getByTestId('briefing-next').click();
    }
    if (night.n === 3) {
      await expect(page.getByTestId('demo')).toBeVisible();
      await page.getByTestId('demo-skip').click();
    }
    await expect(page.locator(`${night.cls}[data-booted="true"]`)).toHaveCount(1);
    await expect(page.getByTestId('briefing')).toHaveCount(0, { timeout: 2000 });
  }
  // 第一页就跳过
  await page.goto('/?night=1&seed=wo24a-skip');
  await page.getByTestId('briefing-skip').click();
  await expect(page.locator('.s0[data-booted="true"]')).toHaveCount(1);
  expect(errors, errors.join('\n')).toEqual([]);
  report.consoleErrors.push(...errors);
});

test('B4：简报 → 4 拍 Demo（高亮框不压按钮、电键红框、重看）→ 开始值班 → 步骤条 → 翻阅停表 → 守则首页重看（中英、两皮肤）', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;
  const root = page.locator('.s0.n3');
  const demo = page.getByTestId('demo');

  await page.goto('/?night=3&seed=wo24a-demo');
  for (let i = 0; i < 3; i++) await page.getByTestId('briefing-next').click();
  await expect(demo).toBeVisible();
  await expect(root).toHaveAttribute('data-booted', 'false');
  await expect(page.getByTestId('demo-bubble')).toContainText('演示 · 不算数');

  const beats = [
    { n: 1, line: '第 1 拍 · 给机器通电收纸带', mini: '收报机' },
    { n: 2, line: '第 2 拍 · 拼顺序、清杂质', mini: '按段号排' },
    { n: 3, line: '第 3 拍 · 修孔灯箱', mini: '点这个孔' },
    { n: 4, line: '第 4 拍 · 送译过关', mini: '死也不能碰' },
  ];
  for (const beat of beats) {
    await expect(demo).toHaveAttribute('data-beat', String(beat.n));
    await expect(page.getByTestId('demo-beat')).toHaveText(`第 ${beat.n}/4 拍`);
    await expect(page.getByTestId('demo-line')).toContainText(beat.line);
    await expect(page.getByTestId('demo-mini')).toContainText(beat.mini);
    if (beat.n === 3) await expect(page.locator('.demo-grid i[data-cross="true"]')).toHaveCount(1);
    if (beat.n === 4) await expect(page.locator('[data-testid="demo-focus"][data-tone="danger"]')).toHaveCount(1);
    await expectDemoClear(page, `demo-${beat.n}`);
    await expectNoOverflow(page, `demo-${beat.n}`);
    await expectClean(page, 'zh-CN', 'night-shift');
    await shot(page, width, `10-demo-beat${beat.n}`);
    await page.getByTestId('demo-next').click();
  }
  // 演完：两个按钮，不自己关
  await expect(demo).toHaveAttribute('data-status', 'end');
  await expect(page.getByTestId('demo-again')).toHaveText('再看一遍 Demo');
  await expect(page.getByTestId('demo-start')).toHaveText('我懂了，开始值班');
  await shot(page, width, '11-demo-end');
  await page.getByTestId('demo-again').click();
  await expect(demo).toHaveAttribute('data-beat', '1');
  await expect(demo).toHaveAttribute('data-status', 'playing');
  // 演示期间现场纹丝不动
  await expect(root).toHaveAttribute('data-booted', 'false');
  await expect(root).toHaveAttribute('data-stage', '0');
  await expect(page.locator('[data-testid="n3-lever"][data-up="true"]')).toHaveCount(0);
  for (let i = 0; i < 4; i++) await page.getByTestId('demo-next').click();
  await page.getByTestId('demo-start').click();
  await expect(demo).toBeHidden();
  await expect(root).toHaveAttribute('data-booted', 'true');

  // 常驻步骤条：1 → 2
  const step = page.getByTestId('n3-step');
  await expect(step).toHaveAttribute('data-step', '1');
  await expect(step).toHaveText('步骤 1/4 · 收纸带：去墙上拉齐「收报机」拉杆（电1+通讯），把纸带收进托盘');
  await expectNoOverflow(page, 'step-1');
  await shot(page, width, '12-step-1');
  await pullUp(page, 'receiver');
  await expect(step).toHaveAttribute('data-step', '2', { timeout: 10_000 });
  await expect(step).toContainText('步骤 2/4 · 排纸带');
  await expectNoOverflow(page, 'step-2');

  // 翻阅守则停表
  await openRulebook(page, width);
  if (width >= 900) await page.getByTestId('rulebook').locator('.folder-btn[data-dir="next"]').click();
  await expect(root).toHaveAttribute('data-paused', 'book');
  await expect(page.getByTestId('n3-gridlock')).toHaveAttribute('data-paused', 'true');
  await expect(page.locator('.n3-gridlock-text')).toHaveText('翻阅守则中 · 台面停表');
  const trayBefore = await page.locator('[data-testid="n3-tray"] [data-testid="n3-strip"]').count();
  await page.waitForTimeout(1600);
  expect(await page.locator('[data-testid="n3-tray"] [data-testid="n3-strip"]').count()).toBe(trayBefore); // 收报也等你
  await shot(page, width, '13-book-paused');
  if (width >= 900) {
    await page.getByTestId('rulebook').locator('.folder-btn[data-dir="prev"]').click();
    await page.getByTestId('n3-stage').click(); // 状态条不在台面里：不算回到台面
    await expect(root).toHaveAttribute('data-paused', 'book');
    await page.locator('.n3-bay[data-bay="board"] .bay-head').click();
  } else {
    await page.getByTestId('rulebook').locator('.folder-handle').click();
  }
  await expect(root).toHaveAttribute('data-paused', '');
  await expect(page.locator('.n3-gridlock-text')).not.toHaveText('翻阅守则中 · 台面停表');

  // 守则夹 #03 首页：重看操作 Demo
  await openRulebook(page, width);
  const folderPaper = page.getByTestId('rulebook').locator('.paper');
  await expect(folderPaper).toHaveAttribute('data-page-id', 'cover');
  const replay = page.getByTestId('n3-demo-replay');
  await expect(replay).toBeVisible();
  await expect(replay).toHaveText('重看操作 Demo');
  await replay.click();
  await expect(demo).toBeVisible();
  await expect(demo).toHaveAttribute('data-beat', '1');
  await expect(root).toHaveAttribute('data-paused', 'idle');
  await page.keyboard.press('Escape'); // Esc 关掉 Demo
  await expect(demo).toBeHidden();
  await expect(root).toHaveAttribute('data-paused', '');

  // 切英文 + 科技馆，再看一遍
  await page.getByTestId('lang-switch').click();
  await page.getByTestId('skin-switch').click();
  await expect(root).toHaveAttribute('data-locale', 'en');
  await expect(root).toHaveAttribute('data-skin', 'museum');
  await expect(step).toContainText('Step 2/4 · Sort the slips');
  await expectClean(page, 'en', 'museum');
  await openRulebook(page, width);
  await expect(replay).toHaveText('Watch the walkthrough again');
  await replay.click();
  await expect(demo).toBeVisible();
  await expect(page.getByTestId('demo-skip')).toHaveText('Old keeper: skip the demo');
  await page.getByTestId('demo-next').click();
  await page.getByTestId('demo-next').click();
  await expect(demo).toHaveAttribute('data-beat', '3');
  await expect(page.getByTestId('demo-line')).toContainText('Step 3 · Fix the light box');
  await expectDemoClear(page, 'en-museum-demo-3');
  await expectNoOverflow(page, 'en-museum-demo-3');
  await expectClean(page, 'en', 'museum');
  await shot(page, width, '14-en-museum-demo-beat3');
  await page.getByTestId('demo-next').click();
  await expect(page.locator('[data-testid="demo-focus"][data-tone="danger"]')).toHaveCount(1);
  await expect(page.getByTestId('demo-mini')).toContainText('Never press');
  await expectDemoClear(page, 'en-museum-demo-4');
  await shot(page, width, '15-en-museum-demo-beat4');
  await page.getByTestId('demo-skip').click();
  await expect(demo).toBeHidden();
  await expectClean(page, 'en', 'museum'); // 收起的 Demo 不留旧语言的字
  await expectNoOverflow(page, 'en-museum-step');
  await shot(page, width, '16-en-museum-step');
  expect(errors, errors.join('\n')).toEqual([]);
  report.consoleErrors.push(...errors);
});

test('英文 + 科技馆：大厅背景卡与 B2～B5 简报', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const width = testInfo.project.use.viewport!.width;

  await page.goto('/?lang=en&skin=museum');
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('hall-story')).toContainText('Old keeper 019 went missing deep underground');
  await expectClean(page, 'en', 'museum');
  await expectNoOverflow(page, 'en-museum-hall');
  await shot(page, width, '20-en-museum-hall');

  for (const n of [1, 2, 3, 4]) {
    await page.goto(`/?night=${n}&lang=en&skin=museum&seed=wo24a-en-${n}`);
    const brief = page.getByTestId('briefing');
    await expect(brief).toBeVisible();
    await expect(brief.locator('.brief-title')).toHaveText(`B${n + 1} · Night ${n} · Keeper card`);
    await expect(page.getByTestId('briefing-skip')).toHaveText('Skip briefing');
    await expectCentered(page, `en-museum-brief-${n}`);
    await expectClean(page, 'en', 'museum');
    await expectNoOverflow(page, `en-museum-brief-${n}`);
    await page.getByTestId('briefing-next').click();
    await page.getByTestId('briefing-next').click();
    await expect(page.getByTestId('briefing-next')).toHaveText(n === 3 ? 'Start the drill' : 'Enter this floor');
    await shot(page, width, `2${n}-en-museum-night${n}-page3`);
  }
  // 中文科技馆：大厅背景卡
  await page.goto('/?skin=museum');
  await page.getByTestId('hall').waitFor();
  await expect(page.getByTestId('hall-story')).toContainText('老守馆员 019 在地下深处失联了');
  await expectClean(page, 'zh-CN', 'museum');
  await shot(page, width, '25-museum-hall');
  expect(errors, errors.join('\n')).toEqual([]);
  report.consoleErrors.push(...errors);
});
