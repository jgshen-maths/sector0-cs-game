/**
 * WO-27 · 无障碍对比度：读 console.css，按 WCAG 2.x 相对亮度算文字与底色的对比度。
 * 正文字（≤ 18px 的一般字重）至少 4.5 : 1。两种皮肤各算一遍；只认样式表里写着的颜色，不在这里另抄一份。
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const CSS = readFileSync(new URL('../src/ui/console.css', import.meta.url), 'utf8');

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`不是六位色值：${hex}`);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** 取某个选择器第一处声明块的正文。 */
function block(selector: string): string {
  const at = CSS.indexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`样式表里没有 ${selector}`);
  const open = CSS.indexOf('{', at);
  return CSS.slice(open + 1, CSS.indexOf('}', open));
}

function vars(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block(selector).matchAll(/(--[a-z-]+):\s*(#[0-9a-fA-F]{3,6})\b/g)) out[m[1]!] = m[2]!;
  return out;
}

const NIGHT = vars(':root');
const MUSEUM = { ...NIGHT, ...vars(".s0[data-skin='museum']") };

function resolve(value: string, palette: Record<string, string>): string {
  const v = value.trim();
  const m = v.match(/^var\((--[a-z-]+)(?:,\s*(#[0-9a-fA-F]{3,6}))?\)$/);
  if (m) {
    const hit = palette[m[1]!] ?? m[2];
    if (!hit) throw new Error(`没有定义 ${m[1]}`);
    return hit;
  }
  return v;
}

function colorOf(selector: string, palette: Record<string, string>): string {
  const m = block(selector).match(/(?:^|\n)\s*color:\s*([^;]+);/);
  if (!m) throw new Error(`${selector} 没写 color`);
  return resolve(m[1]!, palette);
}

describe('主题色：文字与底色', () => {
  for (const [name, palette] of [
    ['深夜值班', NIGHT],
    ['科技馆断电夜', MUSEUM],
  ] as const) {
    it(`${name}：荧光字、暗荧光字、琥珀、警示红在底色与面板上都 ≥ 4.5`, () => {
      for (const fg of ['--phosphor', '--phosphor-dim', '--amber', '--danger']) {
        for (const bg of ['--bg', '--panel']) {
          const ratio = contrast(palette[fg]!, palette[bg]!);
          expect(ratio, `${name} ${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it(`${name}：牛皮纸上的墨字与红笔字 ≥ 4.5`, () => {
      for (const fg of ['--paper-ink', '--red-ink']) {
        const ratio = contrast(palette[fg]!, palette['--paper']!);
        expect(ratio, `${name} ${fg} on --paper = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it('档案卡：红章在卡面上、未归档的字在暗卡上 ≥ 4.5', () => {
    const cardTop = block('.wall-card').match(/linear-gradient\(180deg,\s*(#[0-9a-f]{6})/i)![1]!;
    expect(contrast(colorOf('.wall-stamp', NIGHT), cardTop)).toBeGreaterThanOrEqual(4.5);
    const emptyTop = block(".wall-card[data-filed='false']").match(/linear-gradient\(180deg,\s*(#[0-9a-f]{6})/i)![1]!;
    expect(contrast(colorOf(".wall-card[data-filed='false']", NIGHT), emptyTop)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colorOf(".wall-card[data-filed='false'] .wall-stamp", NIGHT), emptyTop)).toBeGreaterThanOrEqual(4.5);
  });

  it('大厅：锁着 / 检修中的楼层字仍然看得清（按钮能按，就要读得出原因）', () => {
    const floorBg = block('.floor').match(/background:\s*(#[0-9a-f]{6})/i)![1]!;
    for (const sel of [".floor[data-status='building'] .floor-state", ".floor[data-status='building'] .floor-no"]) {
      expect(contrast(colorOf(sel, NIGHT), floorBg), sel).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('台面上的小字：离线提示、空记录、空夹子、简报按键提示、刻度尺、仪表名', () => {
    for (const sel of ['.bay-offline', '.n2-log-empty', '.brief-keys', '.n2-ruler', '.n2-meter-title']) {
      for (const [name, palette] of [
        ['深夜值班', NIGHT],
        ['科技馆断电夜', MUSEUM],
      ] as const) {
        const ratio = contrast(colorOf(sel, palette), palette['--panel']!);
        expect(ratio, `${name} ${sel} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('自检：对比度公式与 WCAG 示例一致', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});
