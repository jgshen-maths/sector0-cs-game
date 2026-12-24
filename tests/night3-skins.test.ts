/**
 * WO-20 · 第三夜封版：两种皮肤 100% 共享第三夜引擎（整夜脚本），墙上面板的声音只有滴答换声，
 * 第三夜文本在两种皮肤下占位符逐键一致（切换不丢数字）、0 术语，复盘档案 #03 两皮肤结构一致，
 * 存档结算 `night3Result / night3Collected`，以及大厅 B4 开放、B5 仍在施工。
 */
import { describe, expect, it } from 'vitest';

import { SKINS, TEXT_KEYS, resolveText, type Locale, type TextKey } from '../src/engine/gameState';
import {
  NIGHTS,
  canEnter,
  emptySave,
  floorStatus,
  night3Collected,
  night3Result,
  parseRoute,
  recordNight,
} from '../src/engine/hub';
import {
  GRIDLOCK_MS,
  MACHINE_NEEDS,
  NIGHT3_ENDING_IDS,
  createNight3,
  night3Discard,
  night3Patch,
  night3Place,
  night3Send,
  pullLever,
  ringBell,
  tickNight3,
  type MachineId,
  type Night3State,
} from '../src/engine/night3';
import { type DebriefSection } from '../src/engine/feedback';
import { deriveNight3Cues, renderDebrief03 } from '../src/engine/night3Feedback';
import { TAPE_COLS, TAPE_ROWS } from '../src/engine/telegraph';
import { bellSeqs, faceSig, night3PanelCues, stripFace, type StripFace } from '../src/ui/night3';

const LOCALES: readonly Locale[] = ['zh-CN', 'en'];
const BANNED_ZH = /二进制|逻辑门|真值表|布尔|比特|算法|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|字节/;
const BANNED_EN = /binary|truth table|logic gate|boolean|\bbits?\b|algorithm|packet|checksum|parity|deadlock|schedul|priority|protocol|byte/i;
const placeholders = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
/** 第三夜玩家可见的键（复盘档案 `debrief.03.*` 另测）。 */
const N3_KEYS = TEXT_KEYS.filter((k) => k.startsWith('n3.') || k.startsWith('rb3.') || /^ending\.BE-1[3-8]/.test(k));

// ─────────────────────────── 只凭纸带的「面」理完整夜，记下每一帧 ───────────────────────────

function run(seed: string): Night3State[] {
  const frames: Night3State[] = [createNight3(seed)];
  const go = (next: Night3State) => frames.push(next);
  const s = () => frames.at(-1)!;
  const pullUp = (m: MachineId) => MACHINE_NEEDS[m].forEach((_, i) => !s().levers[m][i] && go(pullLever(s(), m, i)));
  const dropAll = (m: MachineId) => MACHINE_NEEDS[m].forEach((_, i) => s().levers[m][i] && go(pullLever(s(), m, i)));
  const receiveAll = () => {
    if (s().tape.incoming.length === 0) return;
    pullUp('receiver');
    for (let i = 0; i < 400 && s().tape.incoming.length > 0; i++) go(tickNight3(s(), 400));
  };
  const countOdd = (f: StripFace) => {
    const rows: number[] = [];
    const cols: number[] = [];
    for (let r = 0; r < TAPE_ROWS; r++) if (f.holes[r]!.filter(Boolean).length % 2) rows.push(r);
    for (let c = 0; c < TAPE_COLS; c++) if (Array.from({ length: TAPE_ROWS }, (_, r) => f.holes[r]![c]).filter(Boolean).length % 2) cols.push(c);
    return { rows, cols };
  };
  for (let k = 0; k < 3; k++) {
    const telegram = s().tape.stage + 1;
    receiveAll();
    const faces = () => s().tape.tray.map((id) => stripFace(s().tape.strips[id]!)).filter((f) => f.kind === 'segment' && f.telegram === telegram);
    for (let guard = 0; guard < 6; guard++) {
      const have = new Set(faces().map((f) => f.seq));
      const missing = bellSeqs(s()).filter((q) => !have.has(q));
      if (missing.length === 0) break;
      pullUp('bell');
      go(ringBell(s(), missing[0]!));
      receiveAll();
    }
    const mine = faces();
    const full = mine[0]!.fullCount;
    const bySeq = new Map<number, StripFace[]>();
    for (const f of mine) bySeq.set(f.seq, [...(bySeq.get(f.seq) ?? []), f]);
    const groups = [...bySeq.entries()].map(([seq, fs]) => {
      const distinct: StripFace[] = [];
      for (const f of fs) if (!distinct.some((d) => faceSig(d) === faceSig(f))) distinct.push(f);
      return { seq, all: fs, distinct };
    });
    const fixed = groups.filter((g) => g.distinct.length === 1).reduce((a, g) => a + g.distinct[0]!.tail, 0);
    const pick = new Map<number, StripFace>();
    for (const g of groups) pick.set(g.seq, g.distinct.length === 1 ? g.distinct[0]! : g.distinct.find((f) => fixed + f.tail === full)!);
    for (const g of groups) for (const f of g.all) if (f.id !== pick.get(g.seq)!.id) go(night3Discard(s(), f.id));
    for (const f of pick.values()) {
      const odd = countOdd(f);
      if (odd.rows.length === 0) continue;
      pullUp('patcher');
      go(night3Patch(s(), f.id, odd.rows[0]!, odd.cols[0]!));
    }
    dropAll('patcher');
    for (const [seq, f] of pick) go(night3Place(s(), f.id, seq - 1));
    pullUp('decoder');
    go(night3Send(s()));
  }
  return frames;
}

describe('第三夜整夜回归：两种皮肤 100% 共享引擎', () => {
  it('第三夜现场里没有皮肤：同一脚本走出同一串现场，并都能交班（20 个种子）', () => {
    for (let i = 0; i < 20; i++) {
      const frames = run(`wo20-skins-${i}`);
      const end = frames.at(-1)!;
      expect(end.status, `wo20-skins-${i}`).toBe('cleared');
      expect(Object.keys(end)).not.toContain('skin');
      expect(Object.keys(end.tape)).not.toContain('skin');
      // 再跑一遍逐帧相同：引擎只看种子与操作，和开局皮肤、中途拨不拨氛围都无关
      expect(run(`wo20-skins-${i}`)).toEqual(frames);
    }
  });

  it('机器与纸带的声音不收皮肤；墙上面板两种皮肤一致，只有预警滴答换声（铁片 / 木鱼）', () => {
    expect(deriveNight3Cues.length).toBe(2); // (prev, next)：没有皮肤参数
    const frames = run('wo20-cues');
    // 再造一段互等：预警条从 0 走到快满，前后各一帧
    const base = frames[0]!;
    frames.push({ ...base, gridlockMs: 0 }, { ...base, gridlockMs: GRIDLOCK_MS - 1 });
    let ticks = 0;
    for (let i = 1; i < frames.length; i++) {
      const a = night3PanelCues(frames[i - 1]!, frames[i]!, 'night-shift');
      const b = night3PanelCues(frames[i - 1]!, frames[i]!, 'museum').map((c) => (c === 'n3.tickSoft' ? 'n3.tick' : c));
      expect(b, `第 ${i} 帧`).toEqual(a);
      ticks += a.filter((c) => c === 'n3.tick').length;
    }
    expect(ticks).toBeGreaterThan(0);
  });

  it('复盘档案 #03：两种皮肤同样的八节、同样的译文行数、同一张孔格小图，只是措辞不同（中英各一遍）', () => {
    const end = run('wo20-debrief').at(-1)!;
    for (const locale of LOCALES) {
      const [a, b] = SKINS.map((skin) => renderDebrief03(end, { locale, skin, fell: ['BE-18'], collected: ['BE-18'] }));
      expect(b!.sections.map((x) => x.id)).toEqual(a!.sections.map((x) => x.id));
      expect(b!.sections.map((x) => x.lines?.length ?? 0)).toEqual(a!.sections.map((x) => x.lines?.length ?? 0));
      const grid = (x: DebriefSection) => (x.grid ? JSON.stringify([x.grid.holes, x.grid.row, x.grid.col]) : null); // 说明一行随皮肤换措辞
      expect(b!.sections.map(grid)).toEqual(a!.sections.map(grid));
      expect(b!.lessons.length).toBe(a!.lessons.length);
      expect(b!.title).not.toBe('');
    }
  });
});

describe('第三夜文本：两种皮肤 × 中英', () => {
  it(`${N3_KEYS.length} 个第三夜键：同一语言下两种皮肤的占位符逐键相同（拨氛围不丢数字）`, () => {
    expect(N3_KEYS.length).toBeGreaterThan(100);
    for (const locale of LOCALES) {
      for (const key of N3_KEYS) {
        const [a, b] = SKINS.map((skin) => resolveText(key as TextKey, { locale, skin }));
        expect(placeholders(b!), `${locale} ${key}`).toEqual(placeholders(a!));
      }
    }
  });

  it('游玩正文 0 术语（四套）', () => {
    for (const locale of LOCALES) {
      for (const skin of SKINS) {
        for (const key of N3_KEYS) {
          const text = resolveText(key as TextKey, { locale, skin });
          expect((locale === 'en' ? BANNED_EN : BANNED_ZH).test(text), `${locale}/${skin} ${key}：${text}`).toBe(false);
        }
      }
    }
  });

  it('第三夜切换纸条：四套各说「原样保留 / 都还在」，并带上切到的那种夜晚的名字', () => {
    for (const locale of LOCALES) {
      for (const skin of SKINS) {
        const name = resolveText(`ui.skin.${skin}` as TextKey, { locale, skin });
        const note = resolveText('n3.skin.switched', { locale, skin }, { name });
        expect(note, `${locale}/${skin}`).toContain(name);
        expect(note).not.toMatch(/\{name\}/);
      }
    }
  });
});

describe('第三夜封版：存档结算与大厅 B4', () => {
  it('前三夜施工完成，只有第四夜是施工预览（WO-23）；?night=3 照常直达，?night=4 是施工直链', () => {
    expect(NIGHTS.filter((n) => n.built).map((n) => n.id)).toEqual(['night-1', 'night-2', 'night-3']);
    expect(NIGHTS.filter((n) => n.preview).map((n) => n.id)).toEqual(['night-4']);
    expect(parseRoute('?night=3')).toEqual({ view: 'night', night: 'night-3' });
    expect(parseRoute('?night=4')).toEqual({ view: 'night', night: 'night-4' });
  });

  it('night3Result：只收第三夜的编号、按 BE-13→BE-18 排好；用时取整', () => {
    const r = night3Result(['BE-18', 'BE-01', 'BE-14', 'BE-14', 'oops', 'BE-19'], true, 123_456.7);
    expect(r).toEqual({ collected: ['BE-14', 'BE-18'], cleared: true, usedMs: 123_456.7 });
    const saved = recordNight(emptySave(), 'night-3', r);
    expect(saved.nights['night-3']).toEqual({ cleared: true, bestMs: 123_457, collected: ['BE-14', 'BE-18'] });
  });

  it('night3Collected：进门时把存档里第三夜收过的结局放进档案柜（坏档里的外夜编号不进来）', () => {
    let save = recordNight(emptySave(), 'night-3', night3Result(['BE-17'], false, 0));
    save = recordNight(save, 'night-3', night3Result(['BE-13', 'BE-17'], false, 0));
    expect(night3Collected(save)).toEqual(['BE-13', 'BE-17']);
    expect(night3Collected(emptySave())).toEqual([]);
    expect(NIGHT3_ENDING_IDS.every((id) => night3Collected(recordNight(emptySave(), 'night-3', night3Result([id], false, 0))).includes(id))).toBe(true);
  });

  it('出事入柜不算交班；交班后再出事不会撤销交班，最快用时取小', () => {
    let save = recordNight(emptySave(), 'night-3', night3Result(['BE-18'], false, 40_000));
    expect(save.nights['night-3'].cleared).toBe(false);
    expect(save.nights['night-3'].bestMs).toBeNull();
    save = recordNight(save, 'night-3', night3Result(['BE-18'], true, 300_000));
    save = recordNight(save, 'night-3', night3Result(['BE-18', 'BE-16'], false, 10_000));
    save = recordNight(save, 'night-3', night3Result(['BE-18', 'BE-16'], true, 250_000));
    save = recordNight(save, 'night-3', night3Result([], true, 400_000));
    expect(save.nights['night-3']).toEqual({ cleared: true, bestMs: 250_000, collected: ['BE-16', 'BE-18'] });
  });

  it('一层一层下：交过 B3 → B4 可接班；交过 B4 → 已交班、B5 线路检修中', () => {
    const b2 = recordNight(emptySave(), 'night-1', { collected: [], cleared: true, usedMs: 1000 });
    expect(floorStatus(b2, 'night-3')).toBe('locked');
    const b3 = recordNight(b2, 'night-2', { collected: [], cleared: true, usedMs: 2000 });
    expect(floorStatus(b3, 'night-3')).toBe('open');
    expect(canEnter(b3, 'night-3')).toBe(true);
    const b4 = recordNight(b3, 'night-3', night3Result(['BE-18'], true, 3000));
    expect(floorStatus(b4, 'night-3')).toBe('cleared');
    expect(canEnter(b4, 'night-3')).toBe(true); // 交过班的楼层可以重玩
    expect(floorStatus(b4, 'night-4')).toBe('building');
    expect(canEnter(b4, 'night-4')).toBe(false);
  });
});
