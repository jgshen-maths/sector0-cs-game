/**
 * WO-24A · 全层手动翻页剧情简报 + B4 过场 Demo 与常驻步骤条。
 *
 * - 简报：三页手动翻页，不再定时自动消失（源码里四层都没有 BOOT_MS 定时器）；跳过；Enter / 空格；
 * - Demo：四拍推进、演完停在「再看一遍 / 开始」、重看、跳过；气泡避开高亮框；
 * - 步骤条：只凭桌面可见状态四态切换，500 个种子整夜照着走到交班；翻阅停表；
 * - 示意孔格：唯一单数行、唯一单数列，交叉的那个孔点掉后横竖全双数；
 * - 字典：四层简报、B1 背景卡、Demo、步骤条四套键齐、占位符一致、0 术语、科技馆不串台；
 * - 源码纪律：`briefing.ts` 不碰任何引擎判定。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { DICTIONARY, TEXT_KEYS, isPlayTextKey, isTextKey, resolveText, type Locale, type Skin, type TextKey } from '../src/engine/gameState';
import {
  MACHINE_NEEDS,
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
import { TAPE_COLS, TAPE_ROWS } from '../src/engine/telegraph';
import {
  BRIEF_NIGHTS,
  BRIEF_PAGES,
  briefKeyAction,
  briefKeys,
  briefLast,
  briefNext,
  briefSkip,
  createBrief,
  createDemo,
  demoAgain,
  demoFinish,
  demoNext,
  demoSkip,
  pickBubbleSide,
  rectsOverlap,
  unionBox,
} from '../src/ui/briefing';
import { DEMO_CROSS, DEMO_HOLES, bellSeqs, demoCounts, faceSig, night3Pause, night3Step, stripFace, type StripFace } from '../src/ui/night3';

const SKINS: Skin[] = ['night-shift', 'museum'];
const LOCALES: Locale[] = ['zh-CN', 'en'];
const say = (key: TextKey, locale: Locale, skin: Skin) => resolveText(key, { locale, skin });
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const BANNED_ZH =
  /二进制|逻辑|真值表|布尔|比特|算法|奇偶|校验|死锁|哈希|协议|调度|进程|信道|重传|字节|加密|解密|密钥|密码|认证|口令|数据包/;
const BANNED_EN =
  /binary|truth table|logic|boolean|\bbits?\b|\bcpu\b|algorithm|\bnode\b|\binput\b|\boutput\b|\bcode\b|parity|checksum|deadlock|\bhash|protocol|schedul|byte|packet|encrypt|decrypt|cipher|password|authenticat/i;
const NIGHT_ONLY_ZH = /机房|值班员|供氧|氧气|防爆门|隔离门|死亡|机柜|同事|伪声|门禁对讲|焦味/;
const NIGHT_ONLY_EN = /oxygen|duty officer|blast door|isolation door|death|cabinet|coworker|false voice|dispatch|intercom|burnt smell/i;

const NEW_KEYS = TEXT_KEYS.filter((k) => /^(brief\.|hall\.story\.|n3\.demo\.|n3\.step\.)/.test(k) || k === 'n3.gridlock.book');

// ─────────────────────────── 简报 ───────────────────────────

describe('WO-24A · 手动翻页简报', () => {
  it('三页：不点就一直停在当前页；第三页再按才进入本层', () => {
    let b = createBrief();
    expect(b).toEqual({ page: 0, total: BRIEF_PAGES, done: false, skipped: false });
    b = briefNext(b);
    expect(b.page).toBe(1);
    expect(briefLast(b)).toBe(false);
    b = briefNext(b);
    expect(b.page).toBe(2);
    expect(briefLast(b)).toBe(true);
    expect(b.done).toBe(false);
    b = briefNext(b);
    expect(b.done).toBe(true);
    expect(b.skipped).toBe(false);
    expect(briefNext(b)).toBe(b);
  });

  it('跳过简报：任一页都能直接进入本层，跳过后再按不变', () => {
    for (let page = 0; page < BRIEF_PAGES; page++) {
      let b = createBrief();
      for (let i = 0; i < page; i++) b = briefNext(b);
      const skipped = briefSkip(b);
      expect(skipped.done).toBe(true);
      expect(skipped.skipped).toBe(true);
      expect(briefSkip(skipped)).toBe(skipped);
    }
  });

  it('只有 Enter / 空格翻页；任意键不再跳过（旧开机字幕按任意键就没了）', () => {
    expect(briefKeyAction('Enter')).toBe('next');
    expect(briefKeyAction(' ')).toBe('next');
    expect(briefKeyAction('Spacebar')).toBe('next');
    for (const k of ['a', 'Escape', 'ArrowRight', 'Tab', '1']) expect(briefKeyAction(k)).toBeNull();
  });

  it('四层的键：三页正文 + 三个小标题 + 标题；B4 最后一页是「开始演练」，其余「进入本层」', () => {
    for (const n of BRIEF_NIGHTS) {
      const k = briefKeys(n);
      expect(k.pages.length).toBe(BRIEF_PAGES);
      expect(k.heads.length).toBe(BRIEF_PAGES);
      for (const key of [k.title, k.go, ...k.pages, ...k.heads]) expect(isTextKey(key), key).toBe(true);
      expect(k.go).toBe(n === 3 ? 'brief.drill' : 'brief.enter');
    }
    expect(say('brief.drill', 'zh-CN', 'night-shift')).toBe('开始演练');
    expect(say('brief.enter', 'zh-CN', 'night-shift')).toBe('进入本层');
  });

  it('剧情明线逐层交代（直白、不剧透终章）', () => {
    const zh = (k: string) => say(k as TextKey, 'zh-CN', 'night-shift');
    expect(zh('hall.story.1')).toContain('019 失联');
    expect(zh('hall.story.2')).toContain('020');
    expect(zh('brief.n1.3')).toContain('三台设备全亮绿');
    expect(zh('brief.n2.3')).toContain('8 台试手校准');
    expect(zh('brief.n2.3')).toContain('11 钳');
    expect(zh('brief.n3.1')).toContain('三份求救电报');
    expect(zh('brief.n3.3')).toContain('不许碰电键');
    expect(zh('brief.n4.1')).toContain('都说自己是 019');
    expect(zh('brief.n4.3')).toContain('最终交班');
    expect(say('hall.story.1', 'zh-CN', 'museum')).toContain('老守馆员 019');
    // 终章的事不在简报里说（隔音门后面、封线 / 上楼留给守则与 WO-25）
    for (const n of BRIEF_NIGHTS) for (const key of briefKeys(n).pages) for (const skin of SKINS) expect(say(key, 'zh-CN', skin)).not.toMatch(/隔音门后面|封线|上楼/);
  });

  it('每页至多两句大白话', () => {
    for (const n of BRIEF_NIGHTS) {
      for (const key of briefKeys(n).pages) {
        for (const skin of SKINS) {
          const zh = say(key, 'zh-CN', skin);
          expect(zh.split('。').filter((x) => x.trim()).length, `${skin}/${key}: ${zh}`).toBeLessThanOrEqual(3);
          expect(zh.length, `${skin}/${key}`).toBeLessThanOrEqual(72);
        }
      }
    }
  });
});

// ─────────────────────────── Demo ───────────────────────────

describe('WO-24A · B4 过场 Demo（外壳状态机）', () => {
  it('四拍推进：第 4 拍再按停在「再看一遍 / 开始」，不自己关掉', () => {
    let d = createDemo(4);
    expect(d).toMatchObject({ beat: 0, status: 'playing', round: 1 });
    for (let i = 1; i < 4; i++) {
      d = demoNext(d);
      expect(d.beat).toBe(i);
    }
    d = demoNext(d);
    expect(d.status).toBe('end');
    expect(d.beat).toBe(3);
    expect(demoNext(d)).toBe(d);
  });

  it('再看一遍：回到第 1 拍、遍数加一；我懂了 / 跳过：关上', () => {
    let d = createDemo(4);
    for (let i = 0; i < 4; i++) d = demoNext(d);
    const again = demoAgain(d);
    expect(again).toMatchObject({ beat: 0, status: 'playing', round: 2 });
    expect(demoFinish(d)).toMatchObject({ status: 'done', skipped: false });
    const skipped = demoSkip(createDemo(4));
    expect(skipped).toMatchObject({ status: 'done', skipped: true });
    expect(demoAgain(skipped)).toBe(skipped);
  });

  it('气泡避开高亮框：手机固定在底部；宽屏框在下半屏放上面，框在上半屏放下面', () => {
    const top = { top: 80, left: 100, width: 300, height: 60 };
    const low = { top: 640, left: 100, width: 300, height: 60 };
    expect(pickBubbleSide(top, 900, false)).toBe('bottom');
    expect(pickBubbleSide(low, 900, false)).toBe('top');
    expect(pickBubbleSide(low, 844, true)).toBe('bottom');
    expect(pickBubbleSide(null, 900, false)).toBe('bottom');
    expect(rectsOverlap(top, low)).toBe(false);
    expect(rectsOverlap(top, { top: 120, left: 380, width: 40, height: 40 })).toBe(true);
    expect(unionBox([top, low])).toEqual({ top: 80, left: 100, width: 300, height: 620 });
    expect(unionBox([])).toBeNull();
  });

  it('示意孔格：5 × 6，只有一横行、一竖列是单数，交在 DEMO_CROSS；点掉它横竖全双数', () => {
    expect(DEMO_HOLES.length).toBe(TAPE_ROWS);
    for (const row of DEMO_HOLES) expect(row.length).toBe(TAPE_COLS);
    const { rows, cols } = demoCounts(DEMO_HOLES);
    const oddRows = rows.flatMap((n, i) => (n % 2 === 1 ? [i] : []));
    const oddCols = cols.flatMap((n, i) => (n % 2 === 1 ? [i] : []));
    expect([oddRows, oddCols]).toEqual([[DEMO_CROSS[0]], [DEMO_CROSS[1]]]);
    const fixed = DEMO_HOLES.map((row, r) => row.map((h, c) => (r === DEMO_CROSS[0] && c === DEMO_CROSS[1] ? !h : h)));
    const after = demoCounts(fixed);
    expect([...after.rows, ...after.cols].every((n) => n % 2 === 0)).toBe(true);
  });
});

// ─────────────────────────── 步骤条与翻阅停表 ───────────────────────────

function pullUp(s: Night3State, m: MachineId): Night3State {
  MACHINE_NEEDS[m].forEach((_, i) => {
    if (!s.levers[m][i]) s = pullLever(s, m, i);
  });
  return s;
}

function dropAll(s: Night3State, m: MachineId): Night3State {
  MACHINE_NEEDS[m].forEach((_, i) => {
    if (s.levers[m][i]) s = pullLever(s, m, i);
  });
  return s;
}

function receiveAll(s: Night3State): Night3State {
  if (s.tape.incoming.length === 0) return s;
  s = pullUp(s, 'receiver');
  for (let i = 0; i < 400 && s.tape.incoming.length > 0; i++) s = tickNight3(s, 400);
  return s;
}

function oddOf(f: StripFace): { rows: number[]; cols: number[] } {
  const rows: number[] = [];
  const cols: number[] = [];
  for (let r = 0; r < TAPE_ROWS; r++) if (f.holes[r]!.filter(Boolean).length % 2 === 1) rows.push(r);
  for (let c = 0; c < TAPE_COLS; c++) if (f.holes.filter((row) => row[c]).length % 2 === 1) cols.push(c);
  return { rows, cols };
}

/** 照步骤条的顺序理一份：收 → 排（撕附言、撕重复、补缺段、认真段）→ 夹满 → 修孔 → 拉译码机 → 送译。每一拍查步骤条。 */
function workWithSteps(s: Night3State, seen: number[]): Night3State {
  const telegram = s.tape.stage + 1;
  expect(night3Step(s)).toBe(1);
  seen.push(1);
  s = receiveAll(s);
  expect(night3Step(s)).toBe(2);
  seen.push(2);
  for (let guard = 0; guard < 6; guard++) {
    const have = new Set(s.tape.tray.map((id) => stripFace(s.tape.strips[id]!)).filter((f) => f.kind === 'segment' && f.telegram === telegram).map((f) => f.seq));
    const missing = bellSeqs(s).filter((q) => !have.has(q));
    if (missing.length === 0) break;
    s = pullUp(s, 'bell');
    s = ringBell(s, missing[0]!);
    s = receiveAll(s);
    expect(night3Step(s)).toBe(2);
  }
  const mine = s.tape.tray.map((id) => stripFace(s.tape.strips[id]!)).filter((f) => f.kind === 'segment' && f.telegram === telegram);
  const full = mine[0]!.fullCount;
  const bySeq = new Map<number, StripFace[]>();
  for (const f of mine) bySeq.set(f.seq, [...(bySeq.get(f.seq) ?? []), f]);
  const groups = [...bySeq.entries()].map(([seq, fs]) => {
    const distinct: StripFace[] = [];
    for (const f of fs) if (!distinct.some((d) => faceSig(d) === faceSig(f))) distinct.push(f);
    return { seq, all: fs, distinct };
  });
  const fixedSum = groups.filter((g) => g.distinct.length === 1).reduce((a, g) => a + g.distinct[0]!.tail, 0);
  const pick = new Map<number, StripFace>();
  for (const g of groups) pick.set(g.seq, g.distinct.length === 1 ? g.distinct[0]! : g.distinct.find((f) => fixedSum + f.tail === full)!);
  for (const [seq, f] of pick) s = night3Place(s, f.id, seq - 1);
  // 拼接台夹满、还没修孔、没拉译码机 → 第 3 步（托盘里剩下的撕不撕都一样）
  expect(night3Step(s)).toBe(3);
  seen.push(3);
  for (const id of [...s.tape.tray]) s = night3Discard(s, id);
  expect(night3Step(s)).toBe(3);
  let patched = false;
  for (const f of pick.values()) {
    const odd = oddOf(f);
    if (odd.rows.length === 0) continue;
    s = pullUp(s, 'patcher');
    s = night3Patch(s, f.id, odd.rows[0]!, odd.cols[0]!);
    patched = true;
  }
  if (patched) {
    expect(night3Step(s)).toBe(4); // 玩家自己修过孔
    seen.push(4);
  }
  s = dropAll(s, 'patcher');
  s = pullUp(s, 'decoder');
  expect(night3Step(s)).toBe(4);
  if (!patched) seen.push(4);
  return night3Send(s);
}

describe('WO-24A · B4 常驻步骤条只看桌面', () => {
  it('500 个种子：照步骤条走完三份交班，每份 1 → 2 → 3 → 4，交班后步骤条收起', () => {
    for (let seed = 0; seed < 500; seed++) {
      let s = createNight3(seed);
      const seen: number[] = [];
      for (let k = 0; k < 3; k++) s = workWithSteps(s, seen);
      expect(s.status, `seed ${seed}`).toBe('cleared');
      expect(night3Step(s)).toBeNull();
      expect(seen).toEqual([1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4]);
    }
  });

  it('托盘空、电报机不响、拼接台没夹满（缺段要补发）→ 第 2 步', () => {
    let s = receiveAll(createNight3('gap'));
    for (const id of [...s.tape.tray]) s = night3Discard(s, id);
    expect(s.tape.tray.length).toBe(0);
    expect(s.tape.incoming.length).toBe(0);
    expect(night3Step(s)).toBe(2);
  });

  it('步骤条文案四套：B4 四步齐、带「步骤 n/4」、提到电键', () => {
    for (const n of [1, 2, 3, 4]) {
      expect(say(`n3.step.${n}` as TextKey, 'zh-CN', 'night-shift')).toMatch(new RegExp(`^步骤 ${n}/4 · `));
      expect(say(`n3.step.${n}` as TextKey, 'en', 'night-shift')).toMatch(new RegExp(`^Step ${n}/4 · `));
    }
    expect(say('n3.step.4', 'zh-CN', 'night-shift')).toContain('切勿碰电键');
    expect(say('n3.step.4', 'zh-CN', 'museum')).toContain('发报按钮');
  });

  it('翻阅停表：开工前与演示中 idle；手机看抽屉、桌面看守则 book；回到台面恢复', () => {
    const base = { booted: true, demo: false, narrow: false, folderOpen: false, bookHold: false };
    expect(night3Pause({ ...base, booted: false })).toBe('idle');
    expect(night3Pause({ ...base, demo: true })).toBe('idle');
    expect(night3Pause({ ...base, bookHold: true })).toBe('book');
    expect(night3Pause({ ...base, folderOpen: true })).toBeNull(); // 桌面守则夹一直摊着，光摊着不停
    expect(night3Pause({ ...base, narrow: true, folderOpen: true })).toBe('book');
    expect(night3Pause({ ...base, narrow: true, bookHold: true })).toBeNull();
    expect(night3Pause(base)).toBeNull();
  });
});

// ─────────────────────────── 字典 ───────────────────────────

describe('WO-24A · 新文案四套（中英 × 两皮肤）', () => {
  it('新键都在：四层简报 15 个、B1 背景卡 3 个、Demo、步骤条 4 个与停表一句', () => {
    expect(NEW_KEYS.filter((k) => k.startsWith('hall.story.')).length).toBe(3);
    expect(NEW_KEYS.filter((k) => k.startsWith('n3.step.')).length).toBe(4);
    expect(NEW_KEYS.filter((k) => /^brief\.n\d\./.test(k)).length).toBe(16);
    expect(NEW_KEYS.length).toBeGreaterThan(50);
    for (const key of NEW_KEYS) expect(isPlayTextKey(key), key).toBe(true);
  });

  it('占位符中英、两皮肤逐键一致；英文不漏汉字', () => {
    for (const key of NEW_KEYS) {
      const base = placeholders(say(key, 'zh-CN', 'night-shift'));
      for (const locale of LOCALES) for (const skin of SKINS) expect(placeholders(say(key, locale, skin)), `${locale}/${skin}/${key}`).toEqual(base);
      for (const skin of SKINS) expect(/[\u3400-\u9fff]/.test(say(key, 'en', skin)), `${skin}/${key}`).toBe(false);
    }
  });

  it('0 术语（isPlayTextKey 全是游玩正文）', () => {
    for (const key of NEW_KEYS) {
      for (const skin of SKINS) {
        expect(say(key, 'zh-CN', skin), `${skin}/${key}`).not.toMatch(BANNED_ZH);
        expect(say(key, 'en', skin).replace(/\{\w+\}/g, ''), `${skin}/${key}`).not.toMatch(BANNED_EN);
      }
    }
  });

  it('科技馆不串深夜值班的叫法；换了叫法的键中英科技馆都覆盖了', () => {
    for (const key of NEW_KEYS) {
      expect(say(key, 'zh-CN', 'museum'), key).not.toMatch(NIGHT_ONLY_ZH);
      expect(say(key, 'en', 'museum'), key).not.toMatch(NIGHT_ONLY_EN);
    }
    const zhM = Object.keys(DICTIONARY['zh-CN'].museum ?? {}).filter((k) => NEW_KEYS.includes(k as TextKey)).sort();
    const enM = Object.keys(DICTIONARY.en.museum ?? {}).filter((k) => NEW_KEYS.includes(k as TextKey)).sort();
    expect(enM).toEqual(zhM);
    expect(zhM.length).toBeGreaterThan(30);
  });

  it('旧开机字幕的键已删干净', () => {
    expect(TEXT_KEYS.filter((k) => /\.boot\.(1|2|3|skip)$/.test(k))).toEqual([]);
  });
});

// ─────────────────────────── 源码纪律 ───────────────────────────

describe('WO-24A · 源码纪律', () => {
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('四层都不再有定时自动消失的开机字幕', () => {
    for (const file of ['src/ui/console.ts', 'src/ui/night2.ts', 'src/ui/night3.ts', 'src/ui/night4.ts']) {
      const code = strip(readFileSync(file, 'utf8'));
      expect(code, file).not.toMatch(/BOOT_MS/);
      expect(code, file).not.toMatch(/setTimeout\(endBoot/);
      expect(code, file).toMatch(/mountBriefing\(/);
    }
  });

  it('简报外壳不设定时翻页 / 定时关闭，也不碰任何引擎判定', () => {
    const code = strip(readFileSync('src/ui/briefing.ts', 'utf8'));
    // 唯一的定时器是淡出后把节点摘掉
    expect(code.match(/setTimeout\(/g)?.length ?? 0).toBe(1);
    expect(code).toMatch(/setTimeout\(\(\) => node\.remove\(\), 400\)/);
    expect(code).not.toMatch(/from '\.\.\/engine\/(?!gameState)/);
  });

  it('第三夜：步骤条与 Demo 不读判孔 / 互等的内部判定', () => {
    const code = strip(readFileSync('src/ui/night3.ts', 'utf8'));
    for (const name of ['parityOk', 'oddRows', 'oddCols', 'pollutedCell', 'waitsOn', 'gridlocked', 'missingSeq', 'forgedFirst']) {
      expect(new RegExp(`\\b${name}\\b`).test(code), name).toBe(false);
    }
  });
});
