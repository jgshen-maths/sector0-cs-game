/**
 * 入口（WO-07 起）：按地址决定去 B1 主控大厅还是直接下到某一夜，并装上本地存档。
 *
 * - 无参数：主控大厅（值班电梯面板）
 * - `?night=1`：直达第一夜（老师可收藏课堂链接）；带 `?seed=…` 也视为第一夜，按该种子复现同一局
 * - `?night=2`：直达第二夜（WO-13 封版后大厅交完 B2 也能坐电梯下 B3），也认 `?seed=`
 * - `?night=3`：直达第三夜（WO-20 封版后大厅交完 B3 也能坐电梯下 B4），也认 `?seed=`
 * - `?night=4`：第四夜施工预览（WO-23 起；大厅仍写线路检修中，只有直链能下 B5），也认 `?seed=`
 * - `?skin=museum`：以「科技馆断电夜」开机；地址栏优先于存档里拨过的氛围，且不改写存档
 * - `?lang=en`：以英文开机（WO-10C），规则同 `?skin=`；玩家亲手拨了语言拨钮才写进存档
 * - 一页一台收音机（BGM，WO-10C）：入口创建，各界面只设情绪；开关偏好写进存档
 * - 大厅与各夜之间靠改地址切换（保留 `skin=`），每次都是干净开局
 */
import './ui/console.css';
import { createGame, isNightCleared, parseLocale, parseSkin, resolveText, type Locale } from './engine/gameState';
import {
  createSaveStore,
  hallSearch,
  night1Collected,
  night1Result,
  night2Collected,
  night2Result,
  night3Collected,
  night3Result,
  night4Collected,
  night4Result,
  recordFinale,
  recordNote,
  nightSearch,
  parseRoute,
  recordNight,
  setLocalePref,
  setMusicPref,
  setMutedPref,
  setSkinPref,
  startLocale,
  startSkin,
  type KeyValueStorage,
} from './engine/hub';
import { createNight2 } from './engine/night2';
import { createNight3 } from './engine/night3';
import { createNight4 } from './engine/night4';
import { mountConsole } from './ui/console';
import { mountNight2 } from './ui/night2';
import { mountNight3 } from './ui/night3';
import { mountNight4 } from './ui/night4';
import { mountHall } from './ui/hub';
import { createBgm } from './ui/bgm';
import { applyDocumentLocale, syncSearchParam } from './ui/toolbar';

function localStore(): KeyValueStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // 某些嵌入环境连读 localStorage 都会抛错
  }
}

function go(search: string): void {
  const url = new URL(window.location.href);
  url.search = search;
  window.location.assign(url.toString());
}

const app = document.querySelector<HTMLDivElement>('#app');
const store = createSaveStore(localStore());
let save = store.load();
const params = new URLSearchParams(window.location.search);
const urlSkin = parseSkin(params.get('skin'));
const skin = startSkin(urlSkin, save);
let locale: Locale = startLocale(parseLocale(params.get('lang')), save);
const route = parseRoute(window.location.search);
const bgm = createBgm(params.get('seed') ?? `${Date.now()}`, { enabled: save.music, skin });
applyDocumentLocale(locale, resolveText('ui.title', { locale, skin }));

function mountLobby(host: HTMLElement): void {
  mountHall(host, save, {
    skin,
    locale,
    bgm,
    durable: store.durable,
    onEnter: (night) => go(nightSearch(window.location.search, night)),
    onReset: () => {
      save = store.clear();
      return save;
    },
    onLocale: (next) => {
      locale = next;
      saveIfChanged(setLocalePref(save, next));
      syncSearchParam('lang', next);
      applyDocumentLocale(next, resolveText('ui.title', { locale: next, skin }));
      mountLobby(host);
      host.querySelector<HTMLElement>('[data-testid="lang-switch"]')?.focus();
    },
    onMusic: (on) => saveIfChanged(setMusicPref(save, on)),
  });
}

if (app && route.view === 'hall') {
  mountLobby(app);
} else if (app) {
  const fixed = params.get('seed');
  const seed = fixed && fixed.trim() !== '' ? fixed.trim() : `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  if (route.view === 'night' && route.night === 'night-2') mountB3(app, seed);
  else if (route.view === 'night' && route.night === 'night-3') mountB4(app, seed);
  else if (route.view === 'night' && route.night === 'night-4') mountB5(app, seed);
  else mountB2(app, seed);
}

function saveIfChanged(next: typeof save): void {
  if (next !== save) {
    save = next;
    store.save(save);
  }
}

function mountB3(host: HTMLElement, seed: string): void {
  let lastSkin = skin;
  mountNight2(host, createNight2(seed), {
    skin,
    locale,
    bgm,
    muted: save.muted,
    onPrefs: (p) => {
      let next = setMutedPref(setMusicPref(save, p.music), p.muted);
      if (p.locale !== locale) next = setLocalePref(next, p.locale);
      // 和第一夜一样：只有玩家亲手拨过氛围拨杆才写入偏好（带 ?skin= 的课堂链接不改写学生自己的设置，WO-13）
      if (p.skin !== lastSkin) next = setSkinPref(next, p.skin);
      lastSkin = p.skin;
      locale = p.locale;
      saveIfChanged(next);
    },
    collected: night2Collected(save),
    onSave: (r) => saveIfChanged(recordNight(save, 'night-2', night2Result(r.collected, r.cleared, r.usedMs))),
    onExit: () => go(hallSearch(window.location.search)),
  });
}

/** 第三夜 B4 电报室（WO-20 封版）：出事入柜与交班经 `night3Result` 写进存档；另写语言 / 氛围 / 收音机 / 扬声器偏好（静音偏好三夜共用）。 */
function mountB4(host: HTMLElement, seed: string): void {
  let lastSkin = skin;
  mountNight3(host, createNight3(seed), {
    skin,
    locale,
    bgm,
    muted: save.muted,
    onPrefs: (p) => {
      let next = setMutedPref(setMusicPref(save, p.music), p.muted);
      if (p.locale !== locale) next = setLocalePref(next, p.locale);
      if (p.skin !== lastSkin) next = setSkinPref(next, p.skin);
      lastSkin = p.skin;
      locale = p.locale;
      saveIfChanged(next);
    },
    collected: night3Collected(save),
    onSave: (r) => saveIfChanged(recordNight(save, 'night-3', night3Result(r.collected, r.cleared, r.usedMs))),
    onExit: () => go(hallSearch(window.location.search)),
  });
}

/**
 * 第四夜 B5 对讲室（WO-25 起从大厅开放）：出事入柜与交班经 `night4Result` 写进存档；交班走的拉法与「上楼」时
 * 留给 021 的纸条经 `recordFinale` / `recordNote` 记进存档（大厅 B5 与电梯厅便签处读它）；另写语言 / 氛围 /
 * 收音机 / 扬声器偏好（静音偏好四夜共用）。
 */
function mountB5(host: HTMLElement, seed: string): void {
  let lastSkin = skin;
  mountNight4(host, createNight4(seed), {
    skin,
    locale,
    bgm,
    muted: save.muted,
    onPrefs: (p) => {
      let next = setMutedPref(setMusicPref(save, p.music), p.muted);
      if (p.locale !== locale) next = setLocalePref(next, p.locale);
      if (p.skin !== lastSkin) next = setSkinPref(next, p.skin);
      lastSkin = p.skin;
      locale = p.locale;
      saveIfChanged(next);
    },
    collected: night4Collected(save),
    onSave: (r) => {
      let next = recordNight(save, 'night-4', night4Result(r.collected, r.cleared, r.usedMs));
      if (r.finale) next = recordFinale(next, r.finale);
      if (r.note) next = recordNote(next, r.note);
      saveIfChanged(next);
    },
    onExit: () => go(hallSearch(window.location.search)),
  });
}

function mountB2(app: HTMLElement, seed: string): void {
  let lastSkin = skin;
  mountConsole(app, createGame({ seed, skin, locale, collected: night1Collected(save) }), {
    muted: save.muted,
    bgm,
    onSave: (game, prefs) => {
      let next = recordNight(save, 'night-1', night1Result(game, isNightCleared(game)));
      // 只有玩家亲手拨过氛围拨杆才写入偏好（带 ?skin= 的课堂链接不改写学生自己的设置）
      if (game.skin !== lastSkin) next = setSkinPref(next, game.skin);
      lastSkin = game.skin;
      // 语言同理：拨了拨钮才写（WO-10C）
      if (game.locale !== locale) next = setLocalePref(next, game.locale);
      locale = game.locale;
      next = setMutedPref(next, prefs.muted);
      next = setMusicPref(next, prefs.music);
      saveIfChanged(next);
    },
    onExit: () => go(hallSearch(window.location.search)),
  });
}
