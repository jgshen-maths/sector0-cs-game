/**
 * 入口：挂载值班控制台。每局随机种子；地址栏带 `?seed=…` 时按该种子复现同一局。
 */
import './ui/console.css';
import { createGame } from './engine/gameState';
import { mountConsole } from './ui/console';

const app = document.querySelector<HTMLDivElement>('#app');
const fixed = new URLSearchParams(window.location.search).get('seed');
const seed = fixed && fixed.trim() !== '' ? fixed.trim() : `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
if (app) mountConsole(app, createGame({ seed }));
