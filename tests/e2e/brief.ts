/**
 * WO-24A：进场简报改为手动翻页（B4 后面还有 4 拍 Demo）。既有用例开局一律「跳过简报」（B4 再「跳过 Demo」），
 * 等到 `data-booted="true"`（本层开表）再往下走。简报与 Demo 本身由 `briefing.spec.ts` 验收。
 */
import type { Page } from '@playwright/test';

export async function passBriefing(page: Page): Promise<void> {
  const night = page.locator('.s0[data-booted]').first();
  await night.waitFor();
  for (let i = 0; i < 20; i++) {
    if ((await night.getAttribute('data-booted')) === 'true') return;
    const skip = page.locator('[data-testid="briefing-skip"]:visible, [data-testid="demo-skip"]:visible').first();
    if (await skip.count()) await skip.click();
    else await page.waitForTimeout(100);
  }
  await page.locator('.s0[data-booted="true"]').first().waitFor();
}
