/**
 * WO-27 · 大厅总图鉴墙（纯逻辑）：四层 24 格一层一屉、签退合影三种状态、第 1024 台隐藏彩蛋，
 * 以及图鉴墙用到的文本键四套齐全、占位符都有值、不串台。
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';
import {
  NIGHT_ENDINGS,
  NIGHT_IDS,
  TOTAL_ENDINGS,
  emptySave,
  galleryWall,
  parseSave,
  recordFinale,
  recordNight,
  serializeSave,
  type SaveData,
} from '../src/engine/hub';
import { NIGHT2_PROBE_BUDGET } from '../src/engine/night2';

function collectAll(save: SaveData, except: readonly string[] = []): SaveData {
  let s = save;
  for (const night of NIGHT_IDS) {
    s = recordNight(s, night, { collected: NIGHT_ENDINGS[night].filter((id) => !except.includes(id)), cleared: true, usedMs: 1000 });
  }
  return s;
}

describe('总图鉴墙', () => {
  it('新档：四屉、每屉 6 格按编号排、全部未归档；不挂相框、不露彩蛋', () => {
    const g = galleryWall(emptySave());
    expect(g.drawers.map((d) => d.night)).toEqual(NIGHT_IDS);
    expect(g.drawers.flatMap((d) => d.slots.map((s) => s.id))).toEqual(
      Array.from({ length: 24 }, (_, i) => `BE-${String(i + 1).padStart(2, '0')}`),
    );
    expect(g.drawers.every((d) => d.slots.length === 6 && d.count === 0)).toBe(true);
    expect(g.count).toBe(0);
    expect(g.total).toBe(TOTAL_ENDINGS);
    expect(g.photo).toBe('hidden');
    expect(g.egg).toBe(false);
  });

  it('每一格只照存档亮：收过的 filed，没收过的不 filed；每屉计数与大厅总表一致', () => {
    let s = emptySave();
    s = recordNight(s, 'night-2', { collected: ['BE-07', 'BE-12'], cleared: false, usedMs: 0 });
    s = recordNight(s, 'night-4', { collected: ['BE-24'], cleared: false, usedMs: 0 });
    const g = galleryWall(s);
    const filed = g.drawers.flatMap((d) => d.slots.filter((x) => x.filed).map((x) => x.id));
    expect(filed).toEqual(['BE-07', 'BE-12', 'BE-24']);
    expect(g.drawers.map((d) => d.count)).toEqual([0, 2, 0, 1]);
    expect(g.count).toBe(3);
  });

  it('签退合影：一种拉法都没走过不挂；走过一种挂空相框；两种都走过才有照片', () => {
    const s0 = emptySave();
    expect(galleryWall(s0).photo).toBe('hidden');
    const s1 = recordFinale(s0, 'stairs');
    expect(galleryWall(s1).photo).toBe('empty');
    expect(galleryWall(recordFinale(s0, 'seal')).photo).toBe('empty');
    expect(galleryWall(recordFinale(s1, 'seal')).photo).toBe('taken');
  });

  it('第 1024 台：差一格都不出现，24 格收齐才出现；与有没有交班、走没走过拉法无关', () => {
    for (const missing of ['BE-01', 'BE-13', 'BE-24']) {
      expect(galleryWall(collectAll(emptySave(), [missing])).egg, missing).toBe(false);
    }
    const all = collectAll(emptySave());
    expect(galleryWall(all).count).toBe(24);
    expect(galleryWall(all).egg).toBe(true);
    expect(galleryWall(all).photo).toBe('hidden');
  });

  it('只读：不改存档；存档往返后图鉴一样', () => {
    const s = recordFinale(collectAll(emptySave(), ['BE-05']), 'seal');
    const before = serializeSave(s);
    const g = galleryWall(s);
    expect(serializeSave(s)).toBe(before);
    expect(galleryWall(parseSave(before))).toEqual(g);
  });
});

const COMBOS: Array<{ locale: Locale; skin: Skin }> = [
  { locale: 'zh-CN', skin: 'night-shift' },
  { locale: 'zh-CN', skin: 'museum' },
  { locale: 'en', skin: 'night-shift' },
  { locale: 'en', skin: 'museum' },
];

const GALLERY_KEYS: TextKey[] = [
  'hall.wall.open',
  'hall.wall.title',
  'hall.wall.sub',
  'hall.wall.close',
  'hall.wall.drawer',
  'hall.photo.title',
  'hall.photo.empty',
  'hall.photo.taken',
  'hall.photo.label',
  'hall.egg.title',
  'hall.egg.caption',
  'n4.fin.note.rewrite',
];

describe('图鉴墙文本', () => {
  it('四套都有字、占位符都填上（大厅用到的结局短句也一样）', () => {
    for (const ctx of COMBOS) {
      for (const key of GALLERY_KEYS) {
        const text = resolveText(key, ctx, { count: 3, total: 24, floor: 'B3', title: 'x' });
        expect(text.trim(), `${ctx.locale}/${ctx.skin} ${key}`).not.toBe('');
        expect(text, `${ctx.locale}/${ctx.skin} ${key}`).not.toMatch(/\{[a-z]+\}/);
      }
      for (const night of NIGHT_IDS) {
        for (const id of NIGHT_ENDINGS[night]) {
          const caption = resolveText(`ending.${id}.caption` as TextKey, ctx, {
            over: NIGHT2_PROBE_BUDGET + 1,
            channel: resolveText('n4.wall.channel', ctx),
          });
          expect(caption, `${ctx.locale}/${ctx.skin} ${id}`).not.toMatch(/\{[a-z]+\}/);
        }
      }
    }
  });

  it('科技馆不串深夜值班的叫法；彩蛋两种皮肤都说回声「只会学」，与第四夜设定一致', () => {
    const museumZh = GALLERY_KEYS.map((k) => resolveText(k, { locale: 'zh-CN', skin: 'museum' })).join('\n');
    expect(museumZh).not.toMatch(/机房|值班员|死亡|机柜|守则|交班|档案柜/);
    const museumEn = GALLERY_KEYS.map((k) => resolveText(k, { locale: 'en', skin: 'museum' })).join('\n');
    expect(museumEn).not.toMatch(/death|cabinet|duty officer|handover|hand over/i);
    expect(resolveText('hall.egg.caption', { locale: 'zh-CN', skin: 'night-shift' })).toContain('学不会交班');
    expect(resolveText('hall.egg.caption', { locale: 'zh-CN', skin: 'museum' })).toContain('回音');
    expect(resolveText('hall.egg.caption', { locale: 'en', skin: 'museum' })).toContain('copycat echo');
  });

  it('第 1024 台的「空柜」与第二夜、第四夜的设定同一个编号', () => {
    const ledger = readFileSync(new URL('../.duet/LORE_LEDGER.md', import.meta.url), 'utf8');
    expect(ledger).toContain('第 1024 台是一只接在每一条线上的空柜');
    expect(resolveText('hall.egg.title', { locale: 'zh-CN', skin: 'night-shift' })).toContain('1024');
  });
});
