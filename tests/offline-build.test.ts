/**
 * WO-28 · 离线单文件版：真跑一次 `vite build --mode offline`（输出到临时目录），检查产物。
 * - 只有一个文件，名字是 `sector0-offline.html`；
 * - 脚本、样式全部内联：没有 `src=` / `href=` 指向任何外部文件，没有 `http(s)://` 地址（SVG 命名空间除外）；
 * - 运行时不联网：没有 `fetch(` / `XMLHttpRequest` / `WebSocket` / `sendBeacon` / 动态 `import(`，没有 `@import` 与外部 `url(`；
 * - 四夜都在里面：中英两种语言、两种皮肤的夜名都能在文件里找到；标题与 `<html lang>` 正确。
 * 浏览器里真打开这个文件玩完四夜，见 `tests/e2e/release.spec.ts`。
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';
import { OFFLINE_FILE } from '../vite.config';

const ROOT = resolve(process.cwd());
let dir = '';
let html = '';

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sector0-offline-'));
  await build({
    root: ROOT,
    configFile: join(ROOT, 'vite.config.ts'),
    mode: 'offline',
    logLevel: 'silent',
    build: { outDir: dir, emptyOutDir: true },
  });
  html = readFileSync(join(dir, OFFLINE_FILE), 'utf8');
}, 120_000);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('离线单文件版', () => {
  it('只产出一个文件，叫 sector0-offline.html', () => {
    expect(OFFLINE_FILE).toBe('sector0-offline.html');
    expect(readdirSync(dir)).toEqual([OFFLINE_FILE]);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html.length).toBeGreaterThan(100_000); // 四夜的脚本与样式都在里面
  });

  it('脚本与样式全部内联，不引用任何外部文件', () => {
    expect(html).not.toMatch(/<script[^>]*\ssrc=/i);
    expect(html).not.toMatch(/<link[^>]*\shref=/i);
    expect(html).not.toMatch(/<(img|audio|video|source|iframe)\b/i);
    expect(html.match(/<script type="module">/g)).toHaveLength(1);
    expect(html.match(/<style[^>]*>/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
    const urls = (html.match(/https?:\/\/[^\s"'`)<>]+/g) ?? []).filter((u) => !u.startsWith('http://www.w3.org/'));
    expect(urls).toEqual([]);
  });

  it('运行时不联网、不加载别的脚本', () => {
    for (const needle of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'import(', '@import', 'modulepreload', 'serviceWorker']) {
      expect(html.includes(needle), needle).toBe(false);
    }
    // CSS 里的 url( 只许指向页内的 SVG 片段（#id），不许指向文件
    const cssUrls = html.match(/url\((?!\s*['"]?#|\$\{|['"]?data:)[^)]*\)/g) ?? [];
    expect(cssUrls).toEqual([]);
  });

  it('标题、语言与四夜：中英两种语言、两种皮肤的夜名都在文件里', () => {
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain('<title>0号地下机房：值班守则</title>');
    const ctx: Array<{ locale: Locale; skin: Skin }> = [
      { locale: 'zh-CN', skin: 'night-shift' },
      { locale: 'zh-CN', skin: 'museum' },
      { locale: 'en', skin: 'night-shift' },
      { locale: 'en', skin: 'museum' },
    ];
    for (const night of ['night-1', 'night-2', 'night-3', 'night-4']) {
      for (const c of ctx) {
        const name = resolveText(`hall.floor.${night}` as TextKey, c);
        expect(name.length, `${night} ${c.locale} ${c.skin}`).toBeGreaterThan(0);
        // 打包后中文原样留在文件里，英文里的引号可能被转义：取最长的一段字母数字来找
        const probe = name.split(/["'“”‘’《》「」]/).sort((a, b) => b.length - a.length)[0]!;
        expect(html.includes(probe), `${night} ${c.locale} ${c.skin}: ${probe}`).toBe(true);
      }
    }
  });
});
