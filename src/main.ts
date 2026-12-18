/**
 * 入口（WO-07 起）：按地址决定去 B1 主控大厅还是直接下到某一夜，并装上本地存档。
 *
 * - 无参数：主控大厅（值班电梯面板）
 * - `?night=1`：直达第一夜（老师可收藏课堂链接）；带 `?seed=…` 也视为第一夜，按该种子复现同一局
 * - `?night=2`：第二夜施工预览（WO-10 起；电梯还不停 B3，只有直达链接能下去），也认 `?seed=`
 * - `?skin=museum`：以「科技馆断电夜」开机；地址栏优先于存档里拨过的氛围，且不改写存档
 * - 大厅与各夜之间靠改地址切换（保留 `skin=`），每次都是干净开局
 */
import './ui/console.css';
import { createGame, isNightCleared, parseSkin } from './engine/gameState';
import {
  createSaveStore,
  hallSearch,
  night1Collected,
  night1Result,
  night2Collected,
  night2Result,
  nightSearch,
  parseRoute,
  recordNight,
  setMutedPref,
  setSkinPref,
  startSkin,
  type KeyValueStorage,
} from './engine/hub';
import { createNight2 } from './engine/night2';
import { mountConsole } from './ui/console';
import { mountNight2 } from './ui/night2';
import { mountHall } from './ui/hub';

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
const route = parseRoute(window.location.search);

if (app && route.view === 'hall') {
  mountHall(app, save, {
    skin,
    durable: store.durable,
    onEnter: (night) => go(nightSearch(window.location.search, night)),
    onReset: () => {
      save = store.clear();
      return save;
    },
  });
} else if (app) {
  const fixed = params.get('seed');
  const seed = fixed && fixed.trim() !== '' ? fixed.trim() : `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  if (route.view === 'night' && route.night === 'night-2') mountB3(app, seed);
  else mountB2(app, seed);
}

function saveIfChanged(next: typeof save): void {
  if (next !== save) {
    save = next;
    store.save(save);
  }
}

function mountB3(host: HTMLElement, seed: string): void {
  mountNight2(host, createNight2(seed), {
    skin,
    collected: night2Collected(save),
    onSave: (r) => saveIfChanged(recordNight(save, 'night-2', night2Result(r.collected, r.cleared, r.usedMs))),
    onExit: () => go(hallSearch(window.location.search)),
  });
}

function mountB2(app: HTMLElement, seed: string): void {
  let lastSkin = skin;
  mountConsole(app, createGame({ seed, skin, collected: night1Collected(save) }), {
    muted: save.muted,
    onSave: (game, prefs) => {
      let next = recordNight(save, 'night-1', night1Result(game, isNightCleared(game)));
      // 只有玩家亲手拨过氛围拨杆才写入偏好（带 ?skin= 的课堂链接不改写学生自己的设置）
      if (game.skin !== lastSkin) next = setSkinPref(next, game.skin);
      lastSkin = game.skin;
      next = setMutedPref(next, prefs.muted);
      saveIfChanged(next);
    },
    onExit: () => go(hallSearch(window.location.search)),
  });
}
