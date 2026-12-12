/**
 * WO-01 占位入口：只证明引擎可被打包。控制台外壳在 WO-02 实现。
 */
import { archiveBadge, createGame, resolveText } from './engine/gameState';

const game = createGame();
const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  app.textContent = `${resolveText('ui.skin.night-shift', game)} · ${archiveBadge(game)}`;
}
