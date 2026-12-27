/**
 * 四夜主控大厅与本地存档（纯逻辑，不触碰 DOM）。
 *
 * - 楼层表：B2–B5 对应第一至第四夜；`built` 表示这一夜已经施工完成、可以下去
 * - 存档 v1：每夜是否交班过、最快用时、档案柜里收过的结局（按夜分组），皮肤偏好与扬声器开关；
 *   WO-10C 起加语言偏好与收音机（BGM）开关，老档缺这两个字段时按默认（中文、收音机开）。
 *   一局之内的现场（开关、导线、读数）不存。
 * - 容错：读不出、被篡改、版本不对一律当新档；存储不可用时退回内存存档
 * - 路由：无参数 = 大厅；`?night=1` 或带 `?seed=` = 直达第一夜；未开放的夜回落到大厅
 */
import { ENDING_IDS, parseLocale, parseSkin, type EndingId, type GameState, type Locale, type NightId, type Skin } from './gameState';
import { NIGHT2_ENDING_IDS, type Night2EndingId } from './night2';
import { NIGHT3_ENDING_IDS, type Night3EndingId } from './night3';
import { NIGHT4_ENDING_IDS, type Night4EndingId } from './night4';
import type { Finale } from './wrapUp';

// ─────────────────────────── 楼层表 ───────────────────────────

export interface NightFloor {
  readonly id: NightId;
  /** 第几夜（1–4）。 */
  readonly number: 1 | 2 | 3 | 4;
  /** 这一夜是否已经施工完成。第二至四夜随各自封版工单翻转为 true。 */
  readonly built: boolean;
  /**
   * 施工预览（WO-10）：电梯面板照旧写「线路检修中」、大厅下不去，
   * 只有直达链接 `?night=N` 能下去看施工进度。封版时删掉此标记、把 built 翻成 true。
   */
  readonly preview?: boolean;
}

export const NIGHTS: readonly NightFloor[] = [
  { id: 'night-1', number: 1, built: true },
  { id: 'night-2', number: 2, built: true }, // WO-13 第二夜封版：B3 从大厅开放
  { id: 'night-3', number: 3, built: true }, // WO-20 第三夜封版：交完 B3 即可坐电梯下 B4
  { id: 'night-4', number: 4, built: true }, // WO-25 第四夜施工完成：交完 B4 即可坐电梯下 B5
];

export const NIGHT_IDS: readonly NightId[] = NIGHTS.map((n) => n.id);

/** 每夜 6 个坏结局，编号四夜连续：第一夜 BE-01–06，第二夜 BE-07–12…… */
export const ENDINGS_PER_NIGHT = 6;

function endingRange(night: number): readonly string[] {
  return Array.from({ length: ENDINGS_PER_NIGHT }, (_, i) => `BE-${String((night - 1) * ENDINGS_PER_NIGHT + i + 1).padStart(2, '0')}`);
}

export const NIGHT_ENDINGS: Readonly<Record<NightId, readonly string[]>> = {
  'night-1': ENDING_IDS,
  'night-2': endingRange(2),
  'night-3': endingRange(3),
  'night-4': endingRange(4),
};

export const TOTAL_ENDINGS = NIGHTS.length * ENDINGS_PER_NIGHT;

// ─────────────────────────── 存档 ───────────────────────────

export const SAVE_KEY = 'sector0.save.v1';
export const SAVE_VERSION = 1;

export interface NightRecord {
  /** 是否交过这一夜的班（通关过一次即为 true，不会被后来的失败抹掉）。 */
  readonly cleared: boolean;
  /** 最快一次交班用掉的计时（毫秒）；没交过班为 null。 */
  readonly bestMs: number | null;
  /** 档案柜里收过的结局，按该夜编号顺序、去重。 */
  readonly collected: readonly string[];
}

export interface SaveData {
  readonly version: typeof SAVE_VERSION;
  /** 玩家亲手拨过的氛围；从没拨过为 null。 */
  readonly skin: Skin | null;
  readonly muted: boolean;
  /** 玩家亲手拨过的语言；从没拨过为 null（WO-10C）。 */
  readonly locale: Locale | null;
  /** 收音机（BGM）开关，默认开（WO-10C）。 */
  readonly music: boolean;
  readonly nights: Readonly<Record<NightId, NightRecord>>;
  /** 终章（WO-25）：走过哪几种拉法，「上楼」时留给 021 的纸条。老档没有这一项按空读出。 */
  readonly epilogue: Epilogue;
}

/** 给 021 的纸条：你定的格数（1–9）与写出来的五个方框字（字形序号）。 */
export interface Note021 {
  readonly count: number;
  readonly glyphs: readonly number[];
}

export interface Epilogue {
  /** 交班时走过的拉法，按「封线、上楼」排、去重。 */
  readonly finales: readonly Finale[];
  readonly note: Note021 | null;
}

export const FINALE_ORDER: readonly Finale[] = ['seal', 'stairs'];
const EMPTY_EPILOGUE: Epilogue = { finales: [], note: null };

const EMPTY_NIGHT: NightRecord = { cleared: false, bestMs: null, collected: [] };

export function emptySave(): SaveData {
  return {
    version: SAVE_VERSION,
    skin: null,
    muted: false,
    locale: null,
    music: true,
    nights: { 'night-1': EMPTY_NIGHT, 'night-2': EMPTY_NIGHT, 'night-3': EMPTY_NIGHT, 'night-4': EMPTY_NIGHT },
    epilogue: EMPTY_EPILOGUE,
  };
}

/** 纸条：格数 1–9 的整数，五个字形序号 0–9；任何不对劲都当没写过。 */
function cleanNote(raw: unknown): Note021 | null {
  if (!isRecord(raw)) return null;
  const count = raw.count;
  const glyphs = raw.glyphs;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 9) return null;
  if (!Array.isArray(glyphs) || glyphs.length !== 5) return null;
  if (!glyphs.every((g) => typeof g === 'number' && Number.isInteger(g) && g >= 0 && g <= 9)) return null;
  return { count, glyphs: [...glyphs] as number[] };
}

function cleanEpilogue(raw: unknown): Epilogue {
  if (!isRecord(raw)) return EMPTY_EPILOGUE;
  const list = Array.isArray(raw.finales) ? raw.finales : [];
  const finales = FINALE_ORDER.filter((f) => list.includes(f));
  const note = cleanNote(raw.note);
  return finales.length === 0 && note === null ? EMPTY_EPILOGUE : { finales, note };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function cleanCollected(night: NightId, raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set(raw.filter((x): x is string => typeof x === 'string'));
  return NIGHT_ENDINGS[night].filter((id) => set.has(id));
}

function cleanNight(night: NightId, raw: unknown): NightRecord {
  if (!isRecord(raw)) return EMPTY_NIGHT;
  const cleared = raw.cleared === true;
  const best = raw.bestMs;
  const bestMs = cleared && typeof best === 'number' && Number.isFinite(best) && best >= 0 ? Math.round(best) : null;
  return { cleared, bestMs, collected: cleanCollected(night, raw.collected) };
}

/** 从存储里的字符串还原存档；任何不认识的内容都当作新档，绝不抛错。 */
export function parseSave(raw: string | null | undefined): SaveData {
  if (typeof raw !== 'string' || raw.trim() === '') return emptySave();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return emptySave();
  }
  if (!isRecord(data) || data.version !== SAVE_VERSION) return emptySave();
  const nightsRaw = isRecord(data.nights) ? data.nights : {};
  const nights = Object.fromEntries(NIGHT_IDS.map((id) => [id, cleanNight(id, nightsRaw[id])])) as Record<
    NightId,
    NightRecord
  >;
  return {
    version: SAVE_VERSION,
    skin: typeof data.skin === 'string' ? parseSkin(data.skin) : null,
    muted: data.muted === true,
    locale: typeof data.locale === 'string' ? parseLocale(data.locale) : null,
    music: data.music !== false,
    nights,
    epilogue: cleanEpilogue(data.epilogue),
  };
}

export function serializeSave(save: SaveData): string {
  return JSON.stringify(save);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export interface NightResult {
  readonly collected: readonly string[];
  readonly cleared: boolean;
  /** 本局用掉的计时（毫秒），只在 cleared 时有意义。 */
  readonly usedMs: number;
}

/**
 * 把一局的结果并入存档：档案只增不减、交班记录不会被抹掉、最快用时取较小值。
 * 幂等：同一结果并入多少次都一样；没有变化时返回原对象。
 */
export function recordNight(save: SaveData, night: NightId, result: NightResult): SaveData {
  const prev = save.nights[night];
  const collected = cleanCollected(night, [...prev.collected, ...result.collected]);
  const cleared = prev.cleared || result.cleared;
  const used = Number.isFinite(result.usedMs) ? Math.max(0, Math.round(result.usedMs)) : null;
  const bestMs =
    result.cleared && used !== null ? (prev.bestMs === null ? used : Math.min(prev.bestMs, used)) : prev.bestMs;
  if (cleared === prev.cleared && bestMs === prev.bestMs && sameList(collected, prev.collected)) return save;
  return { ...save, nights: { ...save.nights, [night]: { cleared, bestMs, collected } } };
}

/** 第一夜一局的结果（从引擎总状态读出）。 */
export function night1Result(game: GameState, cleared: boolean): NightResult {
  return { collected: game.collected, cleared, usedMs: game.oxygen.totalMs - game.oxygen.remainingMs };
}

export function setSkinPref(save: SaveData, skin: Skin): SaveData {
  return save.skin === skin ? save : { ...save, skin };
}

export function setMutedPref(save: SaveData, muted: boolean): SaveData {
  return save.muted === muted ? save : { ...save, muted };
}

export function setLocalePref(save: SaveData, locale: Locale): SaveData {
  return save.locale === locale ? save : { ...save, locale };
}

export function setMusicPref(save: SaveData, music: boolean): SaveData {
  return save.music === music ? save : { ...save, music };
}

/**
 * 第二夜一局的结果（WO-10）：档案柜里的结局由控制台累计（含存档里原有的），
 * 用时 = 开局冷却余量 − 交班时剩下的冷却余量。
 */
export function night2Result(collected: readonly string[], cleared: boolean, usedMs: number): NightResult {
  return { collected: cleanCollected('night-2', collected), cleared, usedMs };
}

/** 进入第二夜时放进档案柜的结局。 */
export function night2Collected(save: SaveData): readonly Night2EndingId[] {
  const set = new Set(save.nights['night-2'].collected);
  return NIGHT2_ENDING_IDS.filter((id) => set.has(id));
}

/**
 * 第三夜一局的结果（WO-20）：档案柜里的结局由控制台累计（含存档里原有的）；
 * 第三夜没有供氧或冷却余量，用时记「在岗时间」——开机后台面在走、没在盖章、页面没隐藏时累加。
 */
export function night3Result(collected: readonly string[], cleared: boolean, usedMs: number): NightResult {
  return { collected: cleanCollected('night-3', collected), cleared, usedMs };
}

/** 进入第三夜时放进档案柜的结局。 */
export function night3Collected(save: SaveData): readonly Night3EndingId[] {
  const set = new Set(save.nights['night-3'].collected);
  return NIGHT3_ENDING_IDS.filter((id) => set.has(id));
}

/** 第四夜的一局结果（WO-23 起出事入柜，WO-24 起交班；走的哪一种拉法与纸条另由 `recordFinale` / `recordNote` 记）。 */
export function night4Result(collected: readonly string[], cleared: boolean, usedMs: number): NightResult {
  return { collected: cleanCollected('night-4', collected), cleared, usedMs };
}

/** 交班走了哪一种拉法（WO-25）：只增不减；没有变化返回原对象。 */
export function recordFinale(save: SaveData, finale: Finale): SaveData {
  if (save.epilogue.finales.includes(finale)) return save;
  const finales = FINALE_ORDER.filter((f) => f === finale || save.epilogue.finales.includes(f));
  return { ...save, epilogue: { ...save.epilogue, finales } };
}

/** 「上楼」时写给 021 的纸条（WO-25）：新写的一张换下旧的；坏纸条不收。 */
export function recordNote(save: SaveData, note: Note021): SaveData {
  const clean = cleanNote(note);
  if (!clean) return save;
  const old = save.epilogue.note;
  if (old && old.count === clean.count && old.glyphs.every((g, i) => g === clean.glyphs[i])) return save;
  return { ...save, epilogue: { ...save.epilogue, note: clean } };
}

/** 进入第四夜时放进档案柜的结局。 */
export function night4Collected(save: SaveData): readonly Night4EndingId[] {
  const set = new Set(save.nights['night-4'].collected);
  return NIGHT4_ENDING_IDS.filter((id) => set.has(id));
}

/** 进入第一夜时放进档案柜的结局（档案柜跨局保留）。 */
export function night1Collected(save: SaveData): readonly EndingId[] {
  const set = new Set(save.nights['night-1'].collected);
  return ENDING_IDS.filter((id) => set.has(id));
}

// ─────────────────────────── 大厅 ───────────────────────────

/** 楼层按钮的四种状态：已交班 / 可接班 / 上一层没交班 / 还没施工完。 */
export type FloorStatus = 'cleared' | 'open' | 'locked' | 'building';

export function floorStatus(save: SaveData, night: NightId, nights: readonly NightFloor[] = NIGHTS): FloorStatus {
  const i = nights.findIndex((n) => n.id === night);
  if (i < 0) throw new Error(`未知的夜：${night}`);
  const floor = nights[i]!;
  if (save.nights[night].cleared && floor.built) return 'cleared';
  const prevCleared = i === 0 || save.nights[nights[i - 1]!.id].cleared;
  if (!prevCleared) return 'locked';
  return floor.built ? 'open' : 'building';
}

/** 能不能下到这一层（已交班的楼层可以重玩）。 */
export function canEnter(save: SaveData, night: NightId, nights: readonly NightFloor[] = NIGHTS): boolean {
  const s = floorStatus(save, night, nights);
  return s === 'open' || s === 'cleared';
}

export interface HallTally {
  readonly count: number;
  readonly total: number;
  readonly perNight: Readonly<Record<NightId, number>>;
}

/** 档案柜总表：四夜合计 x/24，以及每层收了几份。 */
export function hallTally(save: SaveData): HallTally {
  const perNight = Object.fromEntries(NIGHT_IDS.map((id) => [id, save.nights[id].collected.length])) as Record<
    NightId,
    number
  >;
  return { count: NIGHT_IDS.reduce((sum, id) => sum + perNight[id], 0), total: TOTAL_ENDINGS, perNight };
}

// ─────────────────────────── 总图鉴墙（WO-27） ───────────────────────────

export interface GallerySlot {
  readonly id: string;
  readonly filed: boolean;
}

export interface GalleryDrawer {
  readonly night: NightId;
  readonly slots: readonly GallerySlot[];
  readonly count: number;
}

/** 签退合影：一种拉法都没走过不挂相框；走过一种挂空相框；两种都走过才有照片（规格 night-04 §7）。 */
export type GalleryPhoto = 'hidden' | 'empty' | 'taken';

export interface Gallery {
  readonly drawers: readonly GalleryDrawer[];
  readonly count: number;
  readonly total: number;
  readonly photo: GalleryPhoto;
  /** 隐藏彩蛋：24 份档案全部收齐，总柜最底下多出第 1024 台那一格。 */
  readonly egg: boolean;
}

/** 大厅总图鉴墙：四层档案柜按楼层抽出来排成一面墙，只读存档、不改存档。 */
export function galleryWall(save: SaveData): Gallery {
  const drawers = NIGHT_IDS.map((night) => {
    const have = new Set(save.nights[night].collected);
    const slots = NIGHT_ENDINGS[night].map((id) => ({ id, filed: have.has(id) }));
    return { night, slots, count: slots.filter((x) => x.filed).length };
  });
  const count = drawers.reduce((sum, d) => sum + d.count, 0);
  const walked = save.epilogue.finales.length;
  const photo: GalleryPhoto = walked >= FINALE_ORDER.length ? 'taken' : walked > 0 ? 'empty' : 'hidden';
  return { drawers, count, total: TOTAL_ENDINGS, photo, egg: count === TOTAL_ENDINGS };
}

// ─────────────────────────── 路由与开局 ───────────────────────────

export type Route = { readonly view: 'hall' } | { readonly view: 'night'; readonly night: NightId };

function parseNightParam(raw: string | null): NightId | null {
  const v = (raw ?? '').trim().toLowerCase();
  const n = v.startsWith('night-') ? v.slice(6) : v;
  const hit = NIGHTS.find((f) => String(f.number) === n);
  return hit ? hit.id : null;
}

/**
 * 地址 → 去哪儿。`?night=N` 直达第 N 夜（只认已施工完成或施工预览中的夜，第一夜永远可直达，
 * 方便老师收藏课堂链接）；带 `?seed=` 视为第一夜（种子只在一局里有意义，旧链接照常可用）。
 * 其余一律进大厅。
 */
export function parseRoute(search: string, nights: readonly NightFloor[] = NIGHTS): Route {
  const params = new URLSearchParams(search);
  const night = parseNightParam(params.get('night'));
  if (night) {
    const floor = nights.find((n) => n.id === night);
    return floor && (floor.built || floor.preview) ? { view: 'night', night } : { view: 'hall' };
  }
  if ((params.get('seed') ?? '').trim() !== '') return { view: 'night', night: 'night-1' };
  return { view: 'hall' };
}

/** 开局皮肤：地址栏 `?skin=` → 存档里玩家拨过的氛围 → 默认深夜值班。 */
export function startSkin(urlSkin: Skin | null, save: SaveData): Skin {
  return urlSkin ?? save.skin ?? 'night-shift';
}

/** 开局语言（WO-10C）：地址栏 `?lang=` → 存档里玩家拨过的语言 → 默认中文。 */
export function startLocale(urlLocale: Locale | null, save: SaveData): Locale {
  return urlLocale ?? save.locale ?? 'zh-CN';
}

/** 从当前地址算出下到某一夜的地址（保留 `skin=` 与 `lang=`，去掉 `seed=`）。 */
export function nightSearch(search: string, night: NightId): string {
  const params = new URLSearchParams(search);
  params.delete('seed');
  params.set('night', String(NIGHTS.find((n) => n.id === night)!.number));
  return `?${params.toString()}`;
}

/** 从当前地址算出回大厅的地址（保留 `skin=` 与 `lang=`，去掉 `night=` 与 `seed=`）。 */
export function hallSearch(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('seed');
  params.delete('night');
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}

// ─────────────────────────── 存储 ───────────────────────────

/** `localStorage` 的最小子集，方便单测注入。 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SaveStore {
  load(): SaveData;
  save(data: SaveData): void;
  clear(): SaveData;
  /** 存档是否真能留到下次（false = 只在这一页里有效）。 */
  readonly durable: boolean;
}

/**
 * 包一层存储：任何读写异常（隐私模式、配额已满、被禁用）都不抛出，
 * 退回到只在这一页里有效的内存存档。
 */
export function createSaveStore(storage: KeyValueStorage | null | undefined): SaveStore {
  let memory: string | null = null;
  let durable = false;
  /** 最近一次写入失败时，以内存里的为准，免得读回旧档。 */
  let stale = false;
  if (storage) {
    try {
      const probe = `${SAVE_KEY}.probe`;
      storage.setItem(probe, '1');
      storage.removeItem(probe);
      durable = true;
    } catch {
      durable = false;
    }
  }
  const read = (): string | null => {
    if (!durable || stale) return memory;
    try {
      return storage!.getItem(SAVE_KEY);
    } catch {
      return memory;
    }
  };
  const write = (text: string | null): void => {
    memory = text;
    if (!durable) return;
    try {
      if (text === null) storage!.removeItem(SAVE_KEY);
      else storage!.setItem(SAVE_KEY, text);
      stale = false;
    } catch {
      stale = true; // 写不进去就留在内存里
    }
  };
  return {
    durable,
    load: () => parseSave(read()),
    save: (data) => write(serializeSave(data)),
    clear: () => {
      write(null);
      return emptySave();
    },
  };
}
