/**
 * 入口：挂载值班控制台外壳。谜题工位在 WO-03 / WO-04 接入。
 */
import './ui/console.css';
import { createGame } from './engine/gameState';
import { mountConsole } from './ui/console';

const app = document.querySelector<HTMLDivElement>('#app');
if (app) mountConsole(app, createGame());
