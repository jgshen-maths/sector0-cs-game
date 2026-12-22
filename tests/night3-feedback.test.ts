/**
 * WO-19 · 第三夜反馈层（`src/engine/night3Feedback.ts`）：
 *
 * - 机器与纸带的声音：收报、夹上、拿起、撕、修孔、补发、送译、交班、出事、倒带；**真段、假段、重复、附言掉进托盘一模一样**；
 * - 档案柜 · B4：6 格、只露编号；层头复述预警条；
 * - 交班四拍的时刻；
 * - 《异常复盘档案 #03》：本局真实数据（译文、撕重复、补发、假段的账、修过的孔格、跳闸互等、照没照附言做），
 *   四种语境完整渲染、八节齐全、只列在册的结局；游玩正文键（交班卡、对讲机、档案柜）0 术语。
 */
import { describe, expect, it } from 'vitest';

import { CUE_IDS, CUE_RECIPES, MAX_CUE_MS, MAX_LAYER_GAIN, cueLength, type CueId } from '../src/engine/feedback';
import { SKINS, TEXT_KEYS, resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';
import {
  GRIDLOCK_MS,
  MACHINE_NEEDS,
  NIGHT3_ENDING_IDS,
  createNight3,
  night3Discard,
  night3Lift,
  night3Patch,
  night3Place,
  night3Send,
  pressKey,
  pullLever,
  rewindNight3,
  ringBell,
  tickNight3,
  type MachineId,
  type Night3State,
} from '../src/engine/night3';
import {
  DEBRIEF03_KEYS,
  DEBRIEF03_SECTIONS,
  N3_SHOW,
  debrief03Facts,
  deriveNight3Cues,
  gridlockPercent,
  night3Wall,
  patchedCellMatches,
  renderDebrief03,
  showBeat,
} from '../src/engine/night3Feedback';
import { TAPE_COLS, TAPE_ROWS, TELEGRAM_PLAN, forgedReveal, oddCols, oddRows } from '../src/engine/telegraph';
import { bellSeqs, faceSig, stripFace, type StripFace } from '../src/ui/night3';

const BANNED_ZH = /二进制|逻辑门|真值表|布尔|比特|算法|数据包|校验|奇偶|序列号|死锁|调度|优先级|进程|协议|信道|重传|字节/;
const BANNED_EN =
  /binary|truth table|logic gate|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|packet|checksum|parity|sequence number|deadlock|schedul|priority|process|protocol|byte|retransmi/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|调度|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;
const CJK = /[\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/;
const LOCALES: readonly Locale[] = ['zh-CN', 'en'];
const say = (key: TextKey, locale: Locale, skin: Skin, params?: Record<string, string | number>) => resolveText(key, { locale, skin }, params);
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// ─────────────────────────── 只凭纸带的「面」值班、同时记下每一帧的声音 ───────────────────────────

interface Heard {
  readonly cues: CueId[];
  /** 每一次收报帧：掉进托盘的那张的来历与该帧的声音。 */
  readonly drops: { origin: string; cues: CueId[] }[];
}

function make(seed: string | number): { s: Night3State; heard: Heard } {
  return { s: createNight3(seed), heard: { cues: [], drops: [] } };
}

type Run = ReturnType<typeof make>;

function go(run: Run, next: Night3State): void {
  const prev = run.s;
  const cues = deriveNight3Cues(prev, next);
  run.heard.cues.push(...cues);
  if (next.tape.tray.length > prev.tape.tray.length && next.tape.incoming.length < prev.tape.incoming.length && next.tape.stage === prev.tape.stage) {
    const id = next.tape.tray.find((x) => !prev.tape.tray.includes(x))!;
    run.heard.drops.push({ origin: next.tape.strips[id]!.origin, cues });
  }
  run.s = next;
}

function pullUp(run: Run, m: MachineId): void {
  MACHINE_NEEDS[m].forEach((_, i) => {
    if (!run.s.levers[m][i]) go(run, pullLever(run.s, m, i));
  });
}

function dropAll(run: Run, m: MachineId): void {
  MACHINE_NEEDS[m].forEach((_, i) => {
    if (run.s.levers[m][i]) go(run, pullLever(run.s, m, i));
  });
}

function receiveAll(run: Run): void {
  if (run.s.tape.incoming.length === 0) return;
  pullUp(run, 'receiver');
  for (let i = 0; i < 400 && run.s.tape.incoming.length > 0; i++) go(run, tickNight3(run.s, 400));
}

function countOdd(f: StripFace): { rows: number[]; cols: number[] } {
  const rows: number[] = [];
  const cols: number[] = [];
  for (let r = 0; r < TAPE_ROWS; r++) if (f.holes[r]!.filter(Boolean).length % 2) rows.push(r);
  for (let c = 0; c < TAPE_COLS; c++) {
    let n = 0;
    for (let r = 0; r < TAPE_ROWS; r++) if (f.holes[r]![c]) n++;
    if (n % 2) cols.push(c);
  }
  return { rows, cols };
}

/** 理一份：只读纸带的面（与 night3-console.test.ts 的玩家同一套做法）。`keepDuplicate` = 重复的那张不撕、留在托盘里。 */
function workOne(run: Run, opts: { keepDuplicate?: boolean } = {}): void {
  const telegram = run.s.tape.stage + 1;
  receiveAll(run);
  for (let guard = 0; guard < 6; guard++) {
    const have = new Set(
      run.s.tape.tray.map((id) => stripFace(run.s.tape.strips[id]!)).filter((f) => f.kind === 'segment' && f.telegram === telegram).map((f) => f.seq),
    );
    const missing = bellSeqs(run.s).filter((q) => !have.has(q));
    if (missing.length === 0) break;
    pullUp(run, 'bell');
    go(run, ringBell(run.s, missing[0]!));
    receiveAll(run);
  }
  const mine = run.s.tape.tray.map((id) => stripFace(run.s.tape.strips[id]!)).filter((f) => f.kind === 'segment' && f.telegram === telegram);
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
  for (const g of groups) {
    for (const f of g.all) {
      if (f.id === pick.get(g.seq)!.id) continue;
      if (opts.keepDuplicate && g.distinct.length === 1) continue;
      go(run, night3Discard(run.s, f.id));
    }
  }
  for (const f of pick.values()) {
    const odd = countOdd(f);
    if (odd.rows.length === 0) continue;
    pullUp(run, 'patcher');
    go(run, night3Patch(run.s, f.id, odd.rows[0]!, odd.cols[0]!));
  }
  dropAll(run, 'patcher');
  for (const [seq, f] of pick) go(run, night3Place(run.s, f.id, seq - 1));
  pullUp(run, 'decoder');
  go(run, night3Send(run.s));
}

function fullNight(seed: string | number, opts: { keepDuplicate?: boolean } = {}): Run {
  const run = make(seed);
  for (let k = 0; k < 3; k++) workOne(run, opts);
  expect(run.s.status).toBe('cleared');
  return run;
}

// ─────────────────────────── 声音 ───────────────────────────

const N3_CUES: CueId[] = CUE_IDS.filter((id) => id.startsWith('n3.') || /^ending\.BE-1[3-8]$/.test(id));

describe('WO-19 · 第三夜机器与纸带的声音', () => {
  it('新配方都在 3 秒内、单层增益不超过上限；6 个结局各有专属一层', () => {
    for (const id of N3_CUES) {
      expect(cueLength(id), id).toBeLessThanOrEqual(MAX_CUE_MS);
      for (const layer of CUE_RECIPES[id]) expect(layer.gain, id).toBeLessThanOrEqual(MAX_LAYER_GAIN);
      expect(CUE_RECIPES[id].length, id).toBeGreaterThan(0);
    }
    for (const id of NIGHT3_ENDING_IDS) expect(CUE_IDS).toContain(`ending.${id}`);
    // 收报那一串音簧不吵：每层 ≤ 0.3
    for (const layer of CUE_RECIPES['n3.strip']) expect(layer.gain).toBeLessThanOrEqual(0.3);
  });

  it('200 个种子：每一次收报帧都只有一声 n3.strip——真段、假段、重复、补发、附言掉下来一模一样', () => {
    const origins = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      const run = fullNight(seed);
      expect(run.heard.drops.length).toBeGreaterThan(15);
      for (const d of run.heard.drops) {
        expect(d.cues, `${seed} ${d.origin}`).toEqual(['n3.strip']);
        origins.add(d.origin);
      }
    }
    expect([...origins].sort()).toEqual(['duplicate', 'forged', 'line', 'note', 'resent']);
  });

  it('推导函数从不看纸带本身（来历、原孔格、原词、假段）', () => {
    const src = deriveNight3Cues.toString();
    expect(/origin|\.sent\b|\.word\b|forged|tail/.test(src)).toBe(false);
  });

  it('夹上 / 拿起 / 撕 / 修孔 / 补发 / 送译 / 交班各推出对应声音', () => {
    const run = fullNight('wo19-cues');
    for (const cue of ['n3.strip', 'n3.clip', 'n3.tear', 'n3.punch', 'n3.bell', 'n3.decode', 'clear'] as CueId[]) {
      expect(run.heard.cues, cue).toContain(cue);
    }
    expect(run.heard.cues.filter((c) => c === 'n3.decode')).toHaveLength(3);
    expect(run.heard.cues.filter((c) => c === 'clear')).toHaveLength(1);

    // 拿起
    let s = createNight3('wo19-lift');
    const r2 = { s, heard: { cues: [] as CueId[], drops: [] } };
    receiveAll(r2);
    s = r2.s;
    const id = s.tape.tray[0]!;
    const placed = night3Place(s, id, 0);
    expect(deriveNight3Cues(s, placed)).toEqual(['n3.clip']);
    expect(deriveNight3Cues(placed, night3Lift(placed, 0))).toEqual(['n3.lift']);
    // 只给提示的拒绝不响
    const refused = night3Lift(s, 0);
    expect(deriveNight3Cues(s, refused)).toEqual([]);
  });

  it('出事：盖章 + 该结局专属一层；倒带一声倒带；盖章期间不再推别的声音', () => {
    const s0 = createNight3('wo19-fault');
    const keyed = pressKey(s0);
    expect(deriveNight3Cues(s0, keyed)).toEqual(['stamp', 'ending.BE-18']);
    expect(deriveNight3Cues(keyed, keyed)).toEqual([]);
    const back = rewindNight3(keyed);
    expect(deriveNight3Cues(keyed, back)).toEqual(['rewind']);
    // 空拼接台送译（拉齐译码机）→ 缺段成文
    let s = s0;
    MACHINE_NEEDS.decoder.forEach((_, i) => (s = pullLever(s, 'decoder', i)));
    const sent = night3Send(s);
    if (sent.status === 'fault') expect(deriveNight3Cues(s, sent)[0]).toBe('stamp');
  });
});

// ─────────────────────────── 档案柜 · B4、交班四拍 ───────────────────────────

describe('WO-19 · 档案柜 · B4 与交班四拍', () => {
  it('6 格按编号排，没收过的只露编号', () => {
    const wall = night3Wall(['BE-18', 'BE-14']);
    expect(wall.map((w) => w.id)).toEqual([...NIGHT3_ENDING_IDS]);
    expect(wall.filter((w) => w.filed).map((w) => w.id)).toEqual(['BE-14', 'BE-18']);
    expect(wall[0]!.title).toBe('ending.BE-13');
    expect(wall[0]!.caption).toBe('ending.BE-13.caption');
  });

  it('层头复述预警条：0–100%，不超界', () => {
    expect(gridlockPercent(0)).toBe(0);
    expect(gridlockPercent(GRIDLOCK_MS / 2)).toBe(50);
    expect(gridlockPercent(GRIDLOCK_MS * 3)).toBe(100);
    expect(gridlockPercent(-5)).toBe(0);
  });

  it('四拍按先后：附言 → 对讲机亮 → 灭 → 打印机，全部在 4 秒内', () => {
    expect(N3_SHOW.lastNote).toBeLessThan(N3_SHOW.radio);
    expect(N3_SHOW.radio).toBeLessThan(N3_SHOW.radioOff);
    expect(N3_SHOW.radioOff).toBeLessThan(N3_SHOW.printer);
    expect(N3_SHOW.printer).toBeLessThanOrEqual(4000);
    expect([0, 999, 1000, 2400, 3300, 3600, 9999].map(showBeat)).toEqual([0, 0, 1, 2, 3, 4, 4]);
  });
});

// ─────────────────────────── 《异常复盘档案 #03》 ───────────────────────────

describe('WO-19 · 《异常复盘档案 #03》用本局真实数据', () => {
  it('100 个种子整夜交班：译文 4 / 6 / 7 段、补发那一段、假段的账、修过的孔格都对得上', () => {
    for (let seed = 0; seed < 100; seed++) {
      const run = fullNight(`wo19-${seed}`);
      const f = debrief03Facts(run.s);
      expect(f.printouts.map((w) => w.length)).toEqual(TELEGRAM_PLAN.map((p) => p.segments));
      expect(f.segments).toEqual([4, 6, 7]);
      expect(f.dupTelegram).toBe(2);
      expect(f.dupTorn).toBe(1);
      expect(f.resends).toBeGreaterThanOrEqual(1);
      expect(f.resentSeq).toBeGreaterThanOrEqual(1);
      expect(f.resentSeq).toBeLessThanOrEqual(7);
      expect(f.reveal).toEqual(forgedReveal(run.s.tape));
      expect(f.reveal!.seq).toBe(f.resentSeq);
      expect(f.reveal!.withForged).not.toBe(f.reveal!.fullCount);
      expect(f.patches).toBe(2);
      const p = f.patched!;
      expect(p.telegram).toBe(2);
      expect(oddRows(p.before)).toEqual([p.row]);
      expect(oddCols(p.before)).toEqual([p.col]);
      expect(patchedCellMatches(p)).toBe(true);
      expect(f.trips).toBe(0);
      expect(f.gridlocks).toBe(0);
    }
  });

  it('不撕重复、只是不夹：第二节换一种写法', () => {
    const run = fullNight('wo19-keep', { keepDuplicate: true });
    expect(debrief03Facts(run.s).dupTorn).toBe(0);
    const doc = renderDebrief03(run.s, { locale: 'zh-CN', skin: 'night-shift', fell: [], collected: [] });
    expect(doc.sections.find((x) => x.id === 'order')!.scene).toContain('留在托盘里');
  });

  it('四种语境完整渲染：八节齐全、无未替换占位符、译文三行、孔格 5 × 6', () => {
    const run = fullNight('wo19-doc');
    for (const locale of LOCALES) {
      for (const skin of SKINS) {
        const doc = renderDebrief03(run.s, { locale, skin, fell: ['BE-18', 'BE-14', 'BE-18'], collected: ['BE-14', 'BE-18'] });
        expect(doc.sections.map((x) => x.id)).toEqual([...DEBRIEF03_SECTIONS]);
        const all = [doc.title, doc.sub, doc.stats, ...doc.sections.flatMap((x) => [x.heading, x.scene, ...x.notes, ...(x.lines ?? [])]), ...doc.tail, doc.next];
        for (const text of all) expect(text, `${locale}/${skin}`).not.toMatch(/\{\w+\}/);
        const packets = doc.sections.find((x) => x.id === 'packets')!;
        expect(packets.lines).toHaveLength(3);
        expect(packets.lines![2]).toContain('□□□□□');
        const grid = doc.sections.find((x) => x.id === 'parity')!.grid!;
        expect(grid.holes).toHaveLength(TAPE_ROWS);
        for (const row of grid.holes) expect(row).toHaveLength(TAPE_COLS);
        expect(doc.lessons.map((l) => l.id)).toEqual(['BE-14', 'BE-18']);
        expect(doc.stats).toContain('3');
        // 照附言做：两次按电键都算
        expect(doc.sections.find((x) => x.id === 'notes')!.scene).toContain('2');
        if (locale === 'en') for (const text of all) expect(CJK.test(text), text).toBe(false);
      }
    }
  });

  it('一次没出事：七节写「一张也没照做」，第八节写柜里还空着；统计行与规格一致', () => {
    const run = fullNight('wo19-clean');
    const doc = renderDebrief03(run.s, { locale: 'zh-CN', skin: 'night-shift', fell: [], collected: [] });
    expect(doc.title).toBe('异常复盘档案 #03');
    expect(doc.sub).toBe('第三夜《被污染的电报》 · 值班员 020 · 事后复盘');
    expect(doc.stats).toMatch(/^收报 3 份 · 按补发铃 \d+ 次 · 修孔 2 个 · 出事 0 次 · 档案柜 B4 0\/6$/);
    expect(doc.sections.find((x) => x.id === 'notes')!.scene).toContain('一张也没照做');
    expect(doc.sections.find((x) => x.id === 'lanes')!.scene).toContain('一次没跳');
    expect(doc.lessons).toEqual([]);
    expect(doc.noLessons).toContain('还没有卡片');
    expect(doc.tail).toEqual([
      'B4 电报室：三份电报全部译出。第三份最后一组不在码本里。',
      'B5 对讲室：对讲机开机了。频道里有人在用 019 的声音说话。',
      '收报登记表 · 019 · 备注：我回了一个字。',
    ]);
    expect(doc.next).toBe('第四夜《对讲机里的同事》 · 待接班');
    const museum = renderDebrief03(run.s, { locale: 'zh-CN', skin: 'museum', fell: [], collected: [] });
    expect(museum.next).toBe('第四夜《对讲机里的伙伴》 · 等你来值守');
    expect(museum.tail[2]).toBe('值守登记表 · 019 · 备注：我按了发报按钮。');
  });

  it('跳过闸、互等过：第六节如实写次数', () => {
    let s = createNight3('wo19-trip');
    // 拉满总闸再多拉一格 → 跳闸；倒带
    s = pullLever(s, 'patcher', 0);
    MACHINE_NEEDS.receiver.forEach((_, i) => (s = pullLever(s, 'receiver', i)));
    MACHINE_NEEDS.decoder.forEach((_, i) => (s = pullLever(s, 'decoder', i)));
    expect(s.status).toBe('fault');
    s = rewindNight3(s);
    expect(s.trips).toBe(1);
    const run = make('x');
    run.s = s;
    for (let k = 0; k < 3; k++) workOne(run);
    const doc = renderDebrief03(run.s, { locale: 'zh-CN', skin: 'night-shift', fell: ['BE-17'], collected: ['BE-17'] });
    expect(doc.sections.find((x) => x.id === 'lanes')!.scene).toContain('总闸跳了 1 次');
  });
});

// ─────────────────────────── 字典 ───────────────────────────

describe('WO-19 · 字典（中英 × 两皮肤）', () => {
  const PLAY_KEYS = TEXT_KEYS.filter((k) => /^n3\.(wall|radio|show|printer)\./.test(k));
  const DEBRIEF_KEYS = TEXT_KEYS.filter((k) => k.startsWith('debrief.03.'));

  it('新键都在、档案用到的键都在字典里', () => {
    expect(PLAY_KEYS.length).toBeGreaterThanOrEqual(9);
    for (const key of DEBRIEF03_KEYS) expect(TEXT_KEYS, key).toContain(key);
    for (const key of DEBRIEF_KEYS) expect(DEBRIEF03_KEYS, key).toContain(key);
  });

  it('占位符中英、两皮肤逐键一致；英文没有汉字', () => {
    for (const key of [...PLAY_KEYS, ...DEBRIEF_KEYS]) {
      const base = placeholders(say(key, 'zh-CN', 'night-shift'));
      for (const locale of LOCALES) {
        for (const skin of SKINS) {
          expect(placeholders(say(key, locale, skin)), `${locale}/${skin}/${key}`).toEqual(base);
          if (locale === 'en') expect(CJK.test(say(key, locale, skin)), `${skin}/${key}`).toBe(false);
        }
      }
    }
  });

  it('游玩正文（交班卡、对讲机、档案柜、打印机）0 术语；科技馆不串深夜值班叫法', () => {
    for (const key of PLAY_KEYS) {
      for (const skin of SKINS) {
        expect(say(key, 'zh-CN', skin), key).not.toMatch(BANNED_ZH);
        expect(say(key, 'en', skin), key).not.toMatch(BANNED_EN);
      }
      expect(say(key, 'zh-CN', 'museum'), key).not.toMatch(NIGHT_ONLY_ZH);
      expect(say(key, 'en', 'museum'), key).not.toMatch(NIGHT_ONLY_EN);
    }
  });

  it('科技馆复盘档案的现场句、标题与附页不串深夜值班叫法', () => {
    const run = fullNight('wo19-museum');
    for (const locale of LOCALES) {
      const doc = renderDebrief03(run.s, { locale, skin: 'museum', fell: ['BE-16'], collected: ['BE-16'] });
      const scenes = [doc.sub, doc.stats, ...doc.sections.flatMap((x) => [x.heading, x.scene, ...(x.lines ?? [])]), doc.lessonsHeading, doc.noLessons, ...doc.tail, doc.next];
      for (const text of scenes) expect(text).not.toMatch(locale === 'en' ? NIGHT_ONLY_EN : NIGHT_ONLY_ZH);
    }
  });

  it('规格 §7 的附言与对讲机原文', () => {
    expect(say('n3.show.lastNote' as TextKey, 'zh-CN', 'night-shift')).toBe('你一个字都没回。');
    expect(say('n3.wall.title' as TextKey, 'zh-CN', 'night-shift')).toBe('异常死亡档案柜 · B4');
    expect(say('n3.wall.title' as TextKey, 'zh-CN', 'museum')).toBe('探险失误记录墙 · 地下四层');
    expect(say('n3.show.radio' as TextKey, 'zh-CN', 'night-shift')).toContain('沙——');
  });
});
