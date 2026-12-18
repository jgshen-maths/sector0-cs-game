import { describe, expect, it } from 'vitest';

import { DEFAULT_FLIP_BUDGET } from '../src/engine/binaryValve';
import { DUTY_RULES } from '../src/engine/contradiction';
import {
  DEFAULT_OXYGEN_MS,
  DICTIONARY,
  TEXT_KEYS,
  formatClock,
  isPlayTextKey,
  resolveText,
  type Skin,
} from '../src/engine/gameState';
import {
  NIGHT1_RULEBOOK,
  OXYGEN_MINUTES,
  canTurn,
  createRulebook,
  goToPage,
  pageText,
  renderPage,
  rulebookKeys,
  turnPage,
  type RenderedBlock,
} from '../src/engine/rulebook';

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const hasTerm = (t: string) => BANNED_CASE_INSENSITIVE.test(t) || BANNED_CASE_SENSITIVE.test(t);

const SKINS: Skin[] = ['night-shift', 'museum'];
const ctxOf = (skin: Skin) => ({ locale: 'zh-CN' as const, skin });

describe('守则夹 · 翻页状态机', () => {
  it('从首页开始，首页不能往前翻', () => {
    const s = createRulebook();
    expect(s).toEqual({ page: 0, total: NIGHT1_RULEBOOK.length });
    expect(canTurn(s, -1)).toBe(false);
    expect(turnPage(s, -1)).toBe(s);
  });

  it('逐页往后翻到末页，末页不能再往后', () => {
    let s = createRulebook();
    for (let i = 1; i < s.total; i++) {
      expect(canTurn(s, 1)).toBe(true);
      s = turnPage(s, 1);
      expect(s.page).toBe(i);
    }
    expect(canTurn(s, 1)).toBe(false);
    expect(turnPage(s, 1)).toBe(s);
    expect(canTurn(s, -1)).toBe(true);
  });

  it('跳页越界会被钳制，非法输入回首页', () => {
    const s = createRulebook(6);
    expect(goToPage(s, 99).page).toBe(5);
    expect(goToPage(s, -3).page).toBe(0);
    expect(goToPage(s, 2.7).page).toBe(2);
    expect(goToPage(goToPage(s, 3), Number.NaN).page).toBe(0);
    expect(goToPage(s, 0)).toBe(s);
  });

  it('页数必须为正整数', () => {
    expect(() => createRulebook(0)).toThrow();
    expect(() => createRulebook(1.5)).toThrow();
  });
});

describe('守则夹 · 内容与引擎一致', () => {
  it('第一夜守则至少 6 页，页号唯一', () => {
    expect(NIGHT1_RULEBOOK.length).toBeGreaterThanOrEqual(6);
    const ids = NIGHT1_RULEBOOK.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('谜题二用到的全部守则条款都印在守则里', () => {
    const keys = rulebookKeys();
    for (const rule of DUTY_RULES) expect(keys).toContain(rule.textKey);
  });

  it('第二条的供氧时长、第八条的拨动上限取自引擎常量', () => {
    expect(OXYGEN_MINUTES).toBe(DEFAULT_OXYGEN_MS / 60000);
    for (const skin of SKINS) {
      const all = NIGHT1_RULEBOOK.flatMap((p) => pageText(renderPage(p, ctxOf(skin)))).join('\n');
      expect(all).toContain(`${OXYGEN_MINUTES} 分钟`);
      expect(all).toContain(`${DEFAULT_FLIP_BUDGET} 次`);
    }
  });

  it('第一条被红笔划掉 1023、改为 1024（第二夜伏笔）', () => {
    for (const skin of SKINS) {
      const page = renderPage(NIGHT1_RULEBOOK[1]!, ctxOf(skin));
      const clause = page.blocks.find((b): b is Extract<RenderedBlock, { kind: 'clause' }> =>
        b.kind === 'clause' && b.segments.some((s) => s.kind === 'struck'),
      );
      expect(clause).toBeDefined();
      expect(clause!.segments.find((s) => s.kind === 'struck')!.text).toBe('1023');
      expect(clause!.segments.find((s) => s.kind === 'inked')!.text).toBe('1024');
      expect(clause!.segments.map((s) => s.text).join('')).not.toContain('{');
    }
  });

  it('签到表：019 签退栏墨迹洇开，020 是本班玩家', () => {
    const last = renderPage(NIGHT1_RULEBOOK[NIGHT1_RULEBOOK.length - 1]!, ctxOf('night-shift'));
    const table = last.blocks.find((b) => b.kind === 'signin');
    expect(table && table.kind === 'signin').toBe(true);
    if (table?.kind !== 'signin') return;
    const r019 = table.rows.find((r) => r.id === '019')!;
    expect(r019.smudged).toBe(true);
    expect(r019.signOut).toBe('');
    expect(table.rows.filter((r) => r.isPlayer).map((r) => r.id)).toEqual(['020']);
  });

  it('两种皮肤下每页都完整渲染：无残留占位、无空文本、0 术语', () => {
    for (const skin of SKINS) {
      for (const page of NIGHT1_RULEBOOK) {
        for (const text of pageText(renderPage(page, ctxOf(skin)))) {
          expect(text, `${skin}/${page.id}`).not.toMatch(/\{\w+\}/);
          expect(hasTerm(text), `${skin}/${page.id}: ${text}`).toBe(false);
        }
        const nonEmpty = pageText(renderPage(page, ctxOf(skin))).filter((t) => t.trim().length > 0);
        expect(nonEmpty.length).toBeGreaterThan(2);
      }
    }
  });

  it('守则用到的键都是合法的游玩正文键', () => {
    for (const key of rulebookKeys()) {
      expect(TEXT_KEYS).toContain(key);
      expect(isPlayTextKey(key)).toBe(true);
    }
  });

  it('019 号批注在科技馆皮肤里一一对应（每条都有自己的措辞）', () => {
    const museum = DICTIONARY['zh-CN'].museum ?? {};
    const notes = rulebookKeys().filter((k) => k.startsWith('rulebook.note.'));
    expect(notes.length).toBeGreaterThanOrEqual(6);
    for (const key of notes) expect(Object.keys(museum), key).toContain(key);
    for (const key of rulebookKeys().filter((k) => /^rulebook\.(c\d\d|cover\.|h\.)/.test(k) && !k.endsWith('.old') && !k.endsWith('.new'))) {
      if (key === 'rulebook.h.general') continue; // 「总则」两种皮肤同名
      expect(Object.keys(museum), key).toContain(key);
    }
  });

  it('控制台外壳文本两种皮肤 0 术语', () => {
    for (const skin of SKINS) {
      for (const key of TEXT_KEYS.filter((k) => k.startsWith('console.'))) {
        const text = resolveText(key, ctxOf(skin), { count: 0, total: 6 });
        expect(hasTerm(text), `${skin}/${key}`).toBe(false);
        expect(text).not.toMatch(/\{\w+\}/);
      }
    }
  });
});

describe('供氧表时钟', () => {
  it('mm:ss，向上取整到秒，负数按 0', () => {
    expect(formatClock(DEFAULT_OXYGEN_MS)).toBe('15:00');
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(-500)).toBe('00:00');
    expect(formatClock(1)).toBe('00:01');
    expect(formatClock(59_001)).toBe('01:00');
    expect(formatClock(61_000)).toBe('01:01');
  });
});
