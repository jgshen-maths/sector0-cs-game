/**
 * WO-07 · 四夜主控大厅与本地存档：坏存档容错、合并幂等、楼层状态、路由、开局皮肤、存储降级、大厅文本红线。
 */
import { describe, expect, it } from 'vitest';

import { renderDebrief } from '../src/engine/feedback';
import {
  ENDING_IDS,
  SKINS,
  TEXT_KEYS,
  createGame,
  isPlayTextKey,
  resolveText,
  type NightId,
  type TextKey,
} from '../src/engine/gameState';
import {
  NIGHTS,
  NIGHT_ENDINGS,
  NIGHT_IDS,
  SAVE_KEY,
  TOTAL_ENDINGS,
  canEnter,
  createSaveStore,
  emptySave,
  floorStatus,
  hallSearch,
  hallTally,
  night1Collected,
  night1Result,
  night2Collected,
  night2Result,
  night4Collected,
  night4Result,
  nightSearch,
  parseRoute,
  parseSave,
  recordNight,
  serializeSave,
  setMutedPref,
  setSkinPref,
  startSkin,
  type KeyValueStorage,
  type NightFloor,
  type SaveData,
} from '../src/engine/hub';
import { createShift } from '../src/engine/shift';

const BANNED_CASE_INSENSITIVE = /二进制|逻辑门|与门|或门|非门|与非|真值表|布尔|比特|位运算|算法|binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b/i;
// WO-10A 标准门名豁免：AND / OR / NOT / NAND 是元件的固定标准名称，允许出现在游玩正文；
// 反过来，为迎合题目给门改的旧称（万能件 / 反相件 / 串联件 / 并联件）一律不许再出现。
const BANNED_CASE_SENSITIVE = /\bXOR\b|万能件|反相件|串联件|并联件/;
const hasTerm = (t: string) => BANNED_CASE_INSENSITIVE.test(t) || BANNED_CASE_SENSITIVE.test(t);
const NIGHT_ONLY = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function withNight(save: SaveData, night: NightId, patch: Partial<SaveData['nights'][NightId]>): SaveData {
  return { ...save, nights: { ...save.nights, [night]: { ...save.nights[night], ...patch } } };
}

describe('楼层表与结局编号', () => {
  it('四夜各 6 个结局，编号连续 BE-01 至 BE-24，第一夜沿用引擎编号', () => {
    expect(NIGHT_IDS).toEqual(['night-1', 'night-2', 'night-3', 'night-4']);
    expect(NIGHT_ENDINGS['night-1']).toEqual(ENDING_IDS);
    const all = NIGHT_IDS.flatMap((id) => NIGHT_ENDINGS[id]);
    expect(all).toHaveLength(TOTAL_ENDINGS);
    expect(TOTAL_ENDINGS).toBe(24);
    expect(all).toEqual(Array.from({ length: 24 }, (_, i) => `BE-${String(i + 1).padStart(2, '0')}`));
  });

  it('第四夜施工完成（WO-25）：四夜全部开放、不再有施工预览；新档仍要先交完 B2', () => {
    expect(NIGHTS.filter((n) => n.built).map((n) => n.id)).toEqual(['night-1', 'night-2', 'night-3', 'night-4']);
    expect(NIGHTS.filter((n) => n.preview).map((n) => n.id)).toEqual([]);
    expect(canEnter(emptySave(), 'night-2')).toBe(false);
  });
});

describe('存档容错', () => {
  const BAD: Array<string | null | undefined> = [
    null,
    undefined,
    '',
    '   ',
    'not json',
    '{',
    '[]',
    '42',
    'null',
    '"text"',
    '{}',
    JSON.stringify({ version: 2, nights: {} }),
    JSON.stringify({ version: '1' }),
  ];

  it('读不出、版本不对的内容一律当新档，不抛错', () => {
    for (const raw of BAD) expect(parseSave(raw), String(raw)).toEqual(emptySave());
  });

  it('字段被篡改时逐项清洗：未知结局丢弃、乱序重排、未交班不留用时、负数与非数用时作废', () => {
    const raw = JSON.stringify({
      version: 1,
      skin: 'disco',
      muted: 'yes',
      nights: {
        'night-1': { cleared: true, bestMs: -5, collected: ['BE-04', 'BE-99', 'BE-01', 'BE-01', 7, null] },
        'night-2': { cleared: false, bestMs: 1000, collected: ['BE-07', 'BE-01'] },
        'night-3': 'oops',
        'night-9': { cleared: true },
      },
    });
    const save = parseSave(raw);
    expect(save.skin).toBeNull();
    expect(save.muted).toBe(false);
    expect(save.nights['night-1']).toEqual({ cleared: true, bestMs: null, collected: ['BE-01', 'BE-04'] });
    expect(save.nights['night-2']).toEqual({ cleared: false, bestMs: null, collected: ['BE-07'] });
    expect(save.nights['night-3']).toEqual(emptySave().nights['night-3']);
    expect(Object.keys(save.nights)).toEqual(NIGHT_IDS);
  });

  it('合法存档往返序列化不走样', () => {
    let save = emptySave();
    save = setSkinPref(save, 'museum');
    save = setMutedPref(save, true);
    save = withNight(save, 'night-1', { cleared: true, bestMs: 123456, collected: ['BE-02', 'BE-05'] });
    expect(parseSave(serializeSave(save))).toEqual(save);
  });
});

describe('并入一局结果', () => {
  it('档案只增不减、按编号排序；同一结果并入多次结果不变（幂等，原对象返回）', () => {
    const a = recordNight(emptySave(), 'night-1', { collected: ['BE-03'], cleared: false, usedMs: 1000 });
    const b = recordNight(a, 'night-1', { collected: ['BE-01'], cleared: false, usedMs: 2000 });
    expect(b.nights['night-1'].collected).toEqual(['BE-01', 'BE-03']);
    expect(recordNight(b, 'night-1', { collected: ['BE-01'], cleared: false, usedMs: 9 })).toBe(b);
    expect(recordNight(b, 'night-1', { collected: [], cleared: false, usedMs: 9 }).nights['night-1'].collected).toEqual([
      'BE-01',
      'BE-03',
    ]);
  });

  it('交班记录不会被后来的失败抹掉；最快用时取较小值；未交班的局不写用时', () => {
    let s = recordNight(emptySave(), 'night-1', { collected: [], cleared: false, usedMs: 500 });
    expect(s.nights['night-1'].bestMs).toBeNull();
    s = recordNight(s, 'night-1', { collected: [], cleared: true, usedMs: 600_000 });
    expect(s.nights['night-1']).toMatchObject({ cleared: true, bestMs: 600_000 });
    s = recordNight(s, 'night-1', { collected: [], cleared: true, usedMs: 700_000 });
    expect(s.nights['night-1'].bestMs).toBe(600_000);
    s = recordNight(s, 'night-1', { collected: [], cleared: true, usedMs: 420_400.6 });
    expect(s.nights['night-1'].bestMs).toBe(420_401);
    s = recordNight(s, 'night-1', { collected: ['BE-06'], cleared: false, usedMs: 900_000 });
    expect(s.nights['night-1']).toMatchObject({ cleared: true, bestMs: 420_401, collected: ['BE-06'] });
  });

  it('别的夜的编号混进来会被丢弃', () => {
    const s = recordNight(emptySave(), 'night-1', { collected: ['BE-07', 'BE-02'], cleared: false, usedMs: 0 });
    expect(s.nights['night-1'].collected).toEqual(['BE-02']);
  });

  it('第一夜：从引擎总状态读出结果；存档里的档案带进下一局的档案柜', () => {
    const g = createGame({ seed: 'x', oxygenMs: 60_000, collected: ['BE-05', 'BE-02', 'BE-77'] });
    expect(g.collected).toEqual(['BE-02', 'BE-05']);
    expect(g.deathCount).toBe(0);
    const used = { ...g, oxygen: { ...g.oxygen, remainingMs: 15_000 } };
    expect(night1Result(used, true)).toEqual({ collected: ['BE-02', 'BE-05'], cleared: true, usedMs: 45_000 });
    const save = recordNight(emptySave(), 'night-1', night1Result(used, false));
    expect(night1Collected(save)).toEqual(['BE-02', 'BE-05']);
    expect(createGame({ collected: night1Collected(save) }).collected).toEqual(['BE-02', 'BE-05']);
    expect(createGame().collected).toEqual([]);
  });

  it('第二夜：只收 BE-07～BE-12，并入存档；交过 B2 再交 B3，大厅 B3 盖已交班章（WO-13 封版）', () => {
    const r = night2Result(['BE-10', 'BE-03', 'BE-07', 'BE-10', 'BE-99'], true, 61_000.4);
    expect(r).toEqual({ collected: ['BE-07', 'BE-10'], cleared: true, usedMs: 61_000.4 });
    const save = recordNight(emptySave(), 'night-2', r);
    expect(night2Collected(save)).toEqual(['BE-07', 'BE-10']);
    expect(save.nights['night-2'].bestMs).toBe(61_000);
    expect(night2Collected(emptySave())).toEqual([]);
    const opened = recordNight(emptySave(), 'night-1', { collected: [], cleared: true, usedMs: 1000 });
    expect(floorStatus(opened, 'night-2')).toBe('open');
    expect(floorStatus(recordNight(opened, 'night-2', r), 'night-2')).toBe('cleared');
  });

  it('第四夜（WO-23 施工预览）：只收 BE-19～BE-24 并入存档，大厅 B5 仍线路检修中 / 先锁着', () => {
    const r = night4Result(['BE-21', 'BE-13', 'BE-19', 'BE-21', 'BE-25'], false, 1234);
    expect(r).toEqual({ collected: ['BE-19', 'BE-21'], cleared: false, usedMs: 1234 });
    const save = recordNight(emptySave(), 'night-4', r);
    expect(night4Collected(save)).toEqual(['BE-19', 'BE-21']);
    expect(night4Collected(emptySave())).toEqual([]);
    expect(floorStatus(save, 'night-4')).toBe('locked');
    expect(canEnter(save, 'night-4')).toBe(false);
  });

  it('偏好：皮肤与扬声器，没有变化时返回原对象', () => {
    const s = emptySave();
    expect(setSkinPref(s, 'museum').skin).toBe('museum');
    expect(setMutedPref(s, false)).toBe(s);
    const m = setSkinPref(s, 'night-shift');
    expect(setSkinPref(m, 'night-shift')).toBe(m);
  });
});

describe('楼层状态', () => {
  it('新档：B2 可接班；B3 起先交完上一层', () => {
    const s = emptySave();
    expect(NIGHT_IDS.map((id) => floorStatus(s, id))).toEqual(['open', 'locked', 'locked', 'locked']);
    expect(NIGHT_IDS.map((id) => canEnter(s, id))).toEqual([true, false, false, false]);
  });

  it('第一夜交班后：B2 已交班（可重玩），B3 可接班（WO-13 封版），B4 仍锁', () => {
    const s = withNight(emptySave(), 'night-1', { cleared: true, bestMs: 1 });
    expect(NIGHT_IDS.map((id) => floorStatus(s, id))).toEqual(['cleared', 'open', 'locked', 'locked']);
    expect(canEnter(s, 'night-1')).toBe(true);
    expect(canEnter(s, 'night-2')).toBe(true);
  });

  it('第二夜交班后：B3 已交班，B4 可接班（WO-20 第三夜封版），B5 仍锁', () => {
    const s = withNight(withNight(emptySave(), 'night-1', { cleared: true, bestMs: 1 }), 'night-2', { cleared: true, bestMs: 2 });
    expect(NIGHT_IDS.map((id) => floorStatus(s, id))).toEqual(['cleared', 'cleared', 'open', 'locked']);
    expect(canEnter(s, 'night-3')).toBe(true);
    expect(floorStatus(emptySave(), 'night-3')).toBe('locked');
  });

  it('第三夜交班后：B4 已交班，B5 可接班（WO-25 第四夜施工完成）', () => {
    let s = withNight(withNight(emptySave(), 'night-1', { cleared: true, bestMs: 1 }), 'night-2', { cleared: true, bestMs: 2 });
    s = withNight(s, 'night-3', { cleared: true, bestMs: 3 });
    expect(NIGHT_IDS.map((id) => floorStatus(s, id))).toEqual(['cleared', 'cleared', 'cleared', 'open']);
    expect(canEnter(s, 'night-4')).toBe(true);
  });

  it('第四夜施工完成后（未来翻转 built），交过第三夜即可下 B5', () => {
    const future: NightFloor[] = NIGHTS.map((n) => (n.id === 'night-4' ? { ...n, built: true } : n));
    let s = withNight(withNight(emptySave(), 'night-1', { cleared: true, bestMs: 1 }), 'night-2', { cleared: true, bestMs: 2 });
    s = withNight(s, 'night-3', { cleared: true, bestMs: 3 });
    expect(floorStatus(s, 'night-4', future)).toBe('open');
    expect(canEnter(s, 'night-4', future)).toBe(true);
  });

  it('穷举 16 种「各夜交班与否」组合：只有上一层交过班才可能开放；状态与 canEnter 一致', () => {
    const allBuilt: NightFloor[] = NIGHTS.map((n) => ({ ...n, built: true }));
    for (let mask = 0; mask < 16; mask++) {
      let s = emptySave();
      NIGHT_IDS.forEach((id, i) => {
        if (mask & (1 << i)) s = withNight(s, id, { cleared: true, bestMs: 1 });
      });
      for (const nights of [NIGHTS, allBuilt]) {
        NIGHT_IDS.forEach((id, i) => {
          const st = floorStatus(s, id, nights);
          const prevCleared = i === 0 || (mask & (1 << (i - 1))) !== 0;
          if (!prevCleared && !(st === 'cleared')) expect(st, `${mask}/${id}`).toBe('locked');
          expect(canEnter(s, id, nights)).toBe(st === 'open' || st === 'cleared');
          if (!nights[i]!.built) expect(canEnter(s, id, nights)).toBe(false);
        });
      }
    }
  });

  it('档案总表：四夜合计 x/24，逐层计数', () => {
    let s = withNight(emptySave(), 'night-1', { collected: ['BE-01', 'BE-02', 'BE-06'] });
    s = withNight(s, 'night-2', { collected: ['BE-07'] });
    const sum = hallTally(s);
    expect(sum).toEqual({ count: 4, total: 24, perNight: { 'night-1': 3, 'night-2': 1, 'night-3': 0, 'night-4': 0 } });
  });

  it('未知的夜抛错（防止 UI 传错编号）', () => {
    expect(() => floorStatus(emptySave(), 'night-9' as NightId)).toThrow();
  });
});

describe('路由与开局皮肤', () => {
  it('裸地址进大厅；?night=1 直达第一夜；带 ?seed= 视为第一夜；未开放或不认识的夜回大厅', () => {
    expect(parseRoute('')).toEqual({ view: 'hall' });
    expect(parseRoute('?skin=museum')).toEqual({ view: 'hall' });
    expect(parseRoute('?night=1')).toEqual({ view: 'night', night: 'night-1' });
    expect(parseRoute('?night=night-1&skin=museum')).toEqual({ view: 'night', night: 'night-1' });
    expect(parseRoute('?seed=wo03-a')).toEqual({ view: 'night', night: 'night-1' });
    expect(parseRoute('?seed=')).toEqual({ view: 'hall' });
    expect(parseRoute('?night=2')).toEqual({ view: 'night', night: 'night-2' }); // WO-13 起第二夜已封版
    expect(parseRoute('?night=night-2&skin=museum')).toEqual({ view: 'night', night: 'night-2' });
    expect(parseRoute('?night=3')).toEqual({ view: 'night', night: 'night-3' }); // WO-20 起第三夜已封版
    expect(parseRoute('?night=4')).toEqual({ view: 'night', night: 'night-4' }); // WO-23 起第四夜施工预览，只有直链能下
    expect(parseRoute('?night=9')).toEqual({ view: 'hall' });
    expect(parseRoute('?night=abc&seed=x')).toEqual({ view: 'night', night: 'night-1' });
    const future: NightFloor[] = NIGHTS.map((n) => ({ ...n, built: true }));
    expect(parseRoute('?night=3', future)).toEqual({ view: 'night', night: 'night-3' });
  });

  it('下楼与回大厅的地址：保留 skin，去掉 seed', () => {
    expect(nightSearch('?skin=museum&seed=abc', 'night-1')).toBe('?skin=museum&night=1');
    expect(nightSearch('', 'night-1')).toBe('?night=1');
    expect(hallSearch('?seed=x&night=1&skin=museum')).toBe('?skin=museum');
    expect(hallSearch('?night=1')).toBe('');
    expect(parseRoute(hallSearch('?seed=x&night=1'))).toEqual({ view: 'hall' });
    expect(parseRoute(nightSearch('?skin=museum', 'night-1'))).toEqual({ view: 'night', night: 'night-1' });
  });

  it('开局皮肤：地址栏优先，其次是存档，最后默认深夜值班', () => {
    const museum = setSkinPref(emptySave(), 'museum');
    expect(startSkin(null, emptySave())).toBe('night-shift');
    expect(startSkin(null, museum)).toBe('museum');
    expect(startSkin('night-shift', museum)).toBe('night-shift');
    expect(startSkin('museum', emptySave())).toBe('museum');
  });
});

describe('存储降级', () => {
  it('正常存储：写入后可读回，撕档后是新档', () => {
    const mem = memoryStorage();
    const store = createSaveStore(mem);
    expect(store.durable).toBe(true);
    const s = setSkinPref(emptySave(), 'museum');
    store.save(s);
    expect(mem.data.get(SAVE_KEY)).toBe(serializeSave(s));
    expect(createSaveStore(mem).load()).toEqual(s);
    expect(store.clear()).toEqual(emptySave());
    expect(mem.data.has(SAVE_KEY)).toBe(false);
    expect(store.load()).toEqual(emptySave());
  });

  it('存储不可用（null / 一碰就抛错）：退回内存存档，本页内照常读写', () => {
    const throwing: KeyValueStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    for (const storage of [null, undefined, throwing]) {
      const store = createSaveStore(storage);
      expect(store.durable).toBe(false);
      expect(store.load()).toEqual(emptySave());
      const s = setMutedPref(emptySave(), true);
      store.save(s);
      expect(store.load()).toEqual(s);
    }
  });

  it('能探测成功但写入时配额已满：读回内存里的新档，而不是旧档', () => {
    const mem = memoryStorage();
    let full = false;
    const flaky: KeyValueStorage = {
      getItem: (k) => mem.getItem(k),
      setItem: (k, v) => {
        if (full && k === SAVE_KEY) throw new Error('quota');
        mem.setItem(k, v);
      },
      removeItem: (k) => mem.removeItem(k),
    };
    const store = createSaveStore(flaky);
    store.save(setSkinPref(emptySave(), 'night-shift'));
    full = true;
    const s = setSkinPref(emptySave(), 'museum');
    store.save(s);
    expect(store.load()).toEqual(s);
  });

  it('存储里是坏数据：读出新档，不抛错', () => {
    const mem = memoryStorage();
    mem.setItem(SAVE_KEY, '{broken');
    expect(createSaveStore(mem).load()).toEqual(emptySave());
  });
});

describe('大厅与离岗文本', () => {
  const HALL_KEYS = TEXT_KEYS.filter((k) => k.startsWith('hall.') || k.startsWith('console.exit'));
  const PARAMS = { floor: 'B3', title: '第二夜', status: '可接班', clock: '07:42', count: 3, total: 24, finales: '封线' };

  it('键齐全：每一夜都有楼层名与标题', () => {
    for (const id of NIGHT_IDS) {
      expect(HALL_KEYS).toContain(`hall.floor.${id}`);
      expect(HALL_KEYS).toContain(`hall.title.${id}`);
    }
    expect(HALL_KEYS.every((k) => isPlayTextKey(k))).toBe(true);
  });

  it('两种皮肤：0 术语、参数填满、无空文本', () => {
    for (const skin of SKINS) {
      for (const key of HALL_KEYS) {
        const text = resolveText(key, { locale: 'zh-CN', skin }, PARAMS);
        expect(text.trim().length, `${skin}/${key}`).toBeGreaterThan(0);
        expect(text, `${skin}/${key}`).not.toMatch(/\{\w+\}/);
        expect(hasTerm(text), `${skin}/${key}: ${text}`).toBe(false);
      }
    }
  });

  it('科技馆不串台：不出现深夜值班专用叫法，且大厅铭牌、楼层、档案总表都有自己的措辞', () => {
    const museum = { locale: 'zh-CN' as const, skin: 'museum' as const };
    const night = { locale: 'zh-CN' as const, skin: 'night-shift' as const };
    for (const key of HALL_KEYS) {
      const text = resolveText(key, museum, PARAMS).replace('《断电与隔离门》', '');
      expect(NIGHT_ONLY.test(text), `${key}: ${text}`).toBe(false);
    }
    const own: TextKey[] = ['hall.plate', 'hall.sub', 'hall.tally', 'console.exit', 'console.exit.confirm', 'hall.title.night-4'];
    for (const id of NIGHT_IDS) own.push(`hall.floor.${id}` as TextKey);
    for (const key of own) expect(resolveText(key, museum, PARAMS), key).not.toBe(resolveText(key, night, PARAMS));
  });

  it('楼层与夜对应：第一夜在 B2（与谜题里的「B2 通风阀」一致），每层名都以楼层号开头', () => {
    const night = { locale: 'zh-CN' as const, skin: 'night-shift' as const };
    expect(NIGHT_IDS.map((id) => resolveText(`hall.floor.${id}` as TextKey, night).split(' · ')[0])).toEqual([
      'B2',
      'B3',
      'B4',
      'B5',
    ]);
    expect(resolveText('console.bay.valve', night)).toContain('B2');
    expect(resolveText('hall.title.night-2', night)).toContain('1024 号幽灵节点');
  });

  it('复盘档案第六节改为「档案柜在册」（档案柜跨局保留后不再说成本班）', () => {
    const doc = renderDebrief(createShift(createGame({ seed: 'wo07' })));
    expect(doc.lessonsHeading).toContain('档案柜在册');
    expect(doc.noLessons).not.toContain('本班');
  });
});
