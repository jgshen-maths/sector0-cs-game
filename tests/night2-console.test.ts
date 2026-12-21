/**
 * WO-10 · 第二夜控制台（UI 层的纯函数）：灯阵画法、钳子落点、读数描框、字典完整、
 * 以及「只看屏幕上能看到的东西」的整夜脚本——200 个种子都能在 10 钳内收完。
 */
import { describe, expect, it } from 'vitest';

import { TEXT_KEYS, resolveText, type Skin, type TextKey } from '../src/engine/gameState';
import {
  NIGHT2_ENDING_IDS,
  NIGHT2_PROBE_BUDGET,
  cartRemark,
  createNight2,
  delegateToCart,
  isValidClamp,
  knockCabinet,
  litCount,
  night2Ending,
  presentSeal,
  probe,
  pullPlug,
  rewindNight2,
  seal,
  type CartRemark,
  type Night2Notice,
  type Night2State,
} from '../src/engine/night2';
import {
  cellCode,
  cellState,
  clampAfter,
  endingKeys,
  fileNight2Ending,
  hasLiveNight2,
  noticeKey,
  remarkKey,
  stepClamp,
} from '../src/ui/night2';

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|二分|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const SKINS: Skin[] = ['night-shift', 'museum'];
const PARAMS = {
  count: 3, total: 6, lo: 1, hi: 1024, k: 512, n: 7, from: 1, to: 512, used: 2, limit: 11, over: 12,
  celsius: '41.3', load: 92, probe: 3, page: 3, clock: '05:12', name: '科技馆断电夜',
};
const say = (key: TextKey, skin: Skin) => resolveText(key, { locale: 'zh-CN', skin }, PARAMS);

/** 屏幕上的「钳子挪到正中」：玩家看着左右台数明牌把滑轨推平。 */
const evenClamp = (s: Night2State) => s.lo + Math.floor(litCount(s) / 2) - 1;

/** 玩家眼里的回声：温度表描框的那一段，和封存记录里某一行（屏幕上列着 from–to）重叠。 */
function rowUnderFrame(s: Night2State): number | null {
  const r = s.pending!;
  const i = s.sealedLog.findIndex((row) => r.from <= row.to && row.from <= r.to);
  return i < 0 ? null : i;
}

describe('灯阵画法', () => {
  const s = createNight2('wo10-cells', { size: 16, echoAt: [] });

  it('没读数时：钳子左段 / 右段 / 封存 三种，钳口那一台单独标出', () => {
    const narrowed = { ...s, lo: 5, hi: 12 };
    const kinds = Array.from({ length: 16 }, (_, i) => cellState(narrowed, i + 1, 8, null).kind);
    expect(kinds).toEqual([
      'sealed', 'sealed', 'sealed', 'sealed', 'left', 'left', 'left', 'left',
      'right', 'right', 'right', 'right', 'sealed', 'sealed', 'sealed', 'sealed',
    ]);
    expect(cellState(narrowed, 8, 8, null).clamp).toBe(true);
    expect(cellState(narrowed, 9, 8, null).clamp).toBe(false);
    expect(cellCode(cellState(narrowed, 8, 8, null))).toBe('left c');
  });

  it('钳位不合法或没有钳子时，亮着的段画成「亮着」', () => {
    expect(cellState(s, 3, null, null).kind).toBe('lit');
    expect(cellState(s, 3, 16, null).kind).toBe('lit');
    expect(cellState({ ...s, lo: 7, hi: 7 }, 7, null, null).kind).toBe('lit');
  });

  it('读数挂着时钳子钉在读数钳位，描框照读数的 from–to 原样画', () => {
    const p = probe(s, 6);
    const r = p.pending!;
    const framed = Array.from({ length: 16 }, (_, i) => cellState(p, i + 1, 2, null)).filter((c) => c.framed);
    expect(framed).toHaveLength(r.to - r.from + 1);
    expect(cellState(p, 6, 2, null).clamp).toBe(true);
    expect(cellState(p, 2, 2, null).clamp).toBe(false);
  });

  it('只在敲门之后，第三排那一格才闪', () => {
    const at = knockCabinet('wo10-cells');
    const big = createNight2('wo10-cells');
    expect(at).toBeGreaterThanOrEqual(65);
    expect(at).toBeLessThanOrEqual(96);
    expect(cellState(big, at, 1, at).knock).toBe(false);
    expect(cellState({ ...big, knocked: true }, at, 1, at).knock).toBe(true);
    expect(cellCode(cellState({ ...big, knocked: true }, at, 1, at))).toMatch(/ k$/);
  });
});

describe('钳子落点', () => {
  const s = createNight2('wo10-clamp', { echoAt: [] });

  it('开局停在第一台，绝不默认放在正中', () => {
    expect(clampAfter(s, null)).toBe(1);
    expect(clampAfter(s, null)).not.toBe(evenClamp(s));
  });

  it('原钳位仍合法就不动；读数挂着时停在读数钳位；只剩 1 台时没有钳位', () => {
    expect(clampAfter(s, 300)).toBe(300);
    const p = probe(s, 512);
    expect(clampAfter(p, 1)).toBe(512);
    expect(clampAfter({ ...s, lo: 9, hi: 9 }, 9)).toBeNull();
  });

  it('每次封存后退回亮着那段的第一台', () => {
    for (let i = 0; i < 40; i++) {
      let cur = createNight2(`wo10-reset-${i}`, { echoAt: [] });
      let k = clampAfter(cur, null)!;
      while (litCount(cur) > 1) {
        k = evenClamp(cur);
        cur = probe(cur, k);
        cur = seal(cur, cur.pending!.verdict === 'hot' ? 'right' : 'left');
        const next = clampAfter(cur, k);
        if (litCount(cur) > 1) expect(next).toBe(cur.lo);
        else expect(next).toBeNull();
      }
    }
  });

  it('微调钮夹紧在 [lo, hi − 1]', () => {
    const n = { ...s, lo: 100, hi: 160 };
    expect(stepClamp(n, 100, -100)).toBe(100);
    expect(stepClamp(n, 150, 100)).toBe(159);
    expect(stepClamp(n, 120, 10)).toBe(130);
    expect(stepClamp(n, 160, 0)).toBe(159);
    expect(stepClamp({ ...s, lo: 4, hi: 4 }, 4, 1)).toBeNull();
    for (const d of [-100, -10, -1, 1, 10, 100]) expect(isValidClamp(n, stepClamp(n, 130, d)!)).toBe(true);
  });
});

describe('入柜、话头与离岗', () => {
  it('档案柜按编号排序去重，注明新档案 / 已在柜中', () => {
    expect(fileNight2Ending([], 'BE-10')).toEqual({ collected: ['BE-10'], filing: 'new' });
    expect(fileNight2Ending(['BE-10'], 'BE-07')).toEqual({ collected: ['BE-07', 'BE-10'], filing: 'new' });
    expect(fileNight2Ending(['BE-07', 'BE-10'], 'BE-10')).toEqual({ collected: ['BE-07', 'BE-10'], filing: 'again' });
  });

  it('有现场才要按两次离开：开过钳、封过、划过回声或出过事；交班后不用', () => {
    const s = createNight2('wo10-exit');
    expect(hasLiveNight2(s, 0)).toBe(false);
    expect(hasLiveNight2(s, 1)).toBe(true);
    expect(hasLiveNight2(probe(s, 1), 0)).toBe(true);
    expect(hasLiveNight2({ ...s, status: 'cleared', probes: 10 }, 3)).toBe(false);
  });
});

describe('字典：第二夜控制台的每一句', () => {
  const n2Keys = TEXT_KEYS.filter((k) => k.startsWith('n2.'));
  const endKeys = NIGHT2_ENDING_IDS.flatMap((id) => [endingKeys(id).title, endingKeys(id).caption]);
  const notices: Night2Notice[] = ['sealFirst', 'nothingToSeal', 'onlyOne', 'outOfRange', 'nothingToPresent', 'noSuchRow'];
  const remarks: CartRemark[] = ['offerSweep', 'nameplate', 'trustNew', 'noted', 'farewell'];

  it('提示、话头、结局的键都在字典里', () => {
    expect(n2Keys.length).toBeGreaterThan(60);
    for (const n of notices) expect(TEXT_KEYS).toContain(noticeKey(n));
    for (const r of remarks) expect(TEXT_KEYS).toContain(remarkKey(r));
    for (const k of endKeys) expect(TEXT_KEYS).toContain(k);
  });

  it.each(SKINS)('%s：0 术语、参数都填上', (skin) => {
    for (const k of [...n2Keys, ...endKeys]) {
      const text = say(k, skin);
      expect(text, k).not.toMatch(BANNED_CASE_INSENSITIVE);
      expect(text, k).not.toMatch(BANNED_CASE_SENSITIVE);
      expect(text, k).not.toMatch(/\{\w+\}/);
      expect(text.trim().length, k).toBeGreaterThan(0);
    }
  });

  it('科技馆皮肤不串台：没有机房的叫法，且每一句都换过说法或本来就通用', () => {
    for (const k of [...n2Keys, ...endKeys]) expect(say(k, 'museum'), k).not.toMatch(NIGHT_ONLY);
    for (const id of NIGHT2_ENDING_IDS) expect(say(endingKeys(id).title, 'museum')).not.toBe(say(endingKeys(id).title, 'night-shift'));
  });

  it('第七条原文出现在驳回章里', () => {
    expect(say('n2.overrule' as TextKey, 'night-shift')).toContain('第七条');
  });
});

describe('整夜脚本：只看屏幕上能看到的东西', () => {
  it('200 个种子：推平钳子、按描框认回声、按读数拉闸，10 钳内收到 1 台并交班', () => {
    let echoes = 0;
    for (let i = 0; i < 200; i++) {
      let s = createNight2(`wo10-play-${i}`);
      let guard = 0;
      while (litCount(s) > 1) {
        expect(guard++).toBeLessThan(40);
        const k = evenClamp(s);
        expect(isValidClamp(s, k)).toBe(true);
        s = probe(s, k);
        const row = rowUnderFrame(s);
        if (row !== null) {
          // 读数的描框落进了已经封存的那一段：拿那一行举证
          expect(cartRemark(null, s)).toBe('trustNew');
          s = presentSeal(s, row);
          echoes++;
          expect(s.status).toBe('searching');
          continue;
        }
        s = seal(s, s.pending!.verdict === 'hot' ? 'right' : 'left');
        expect(s.status).toBe('searching');
      }
      expect(s.probes).toBeLessThanOrEqual(NIGHT2_PROBE_BUDGET);
      s = pullPlug(s);
      expect(s.status).toBe('cleared');
      expect(cartRemark(null, s)).toBe('farewell');
    }
    expect(echoes).toBeGreaterThan(50);
  });

  it('交给巡检车：一路摸到烧穿（#BE-07），倒带后标出夹偏的那一钳、可继续收完', () => {
    const s = delegateToCart(createNight2('wo10-cart'));
    expect(night2Ending(s)).toBe('BE-07');
    const back = rewindNight2(s);
    expect(back.status).toBe('searching');
    expect(back.wastedProbe).not.toBeNull();
    expect(clampAfter(back, null)).toBe(back.lo);
  });
});
