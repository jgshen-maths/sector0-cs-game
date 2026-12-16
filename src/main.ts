/**
 * 入口：挂载值班控制台。每局随机种子；地址栏带 `?seed=…` 时按该种子复现同一局。
 * 地址栏带 `?skin=museum` 时以「科技馆断电夜」开机（课堂大屏可直接收藏这个链接），
 * 不认识的值回落到默认的「深夜值班」。
 */
import './ui/console.css';
import { createGame, parseSkin } from './engine/gameState';
import { mountConsole } from './ui/console';

const app = document.querySelector<HTMLDivElement>('#app');
const params = new URLSearchParams(window.location.search);
const fixed = params.get('seed');
const seed = fixed && fixed.trim() !== '' ? fixed.trim() : `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const skin = parseSkin(params.get('skin')) ?? undefined;
if (app) mountConsole(app, createGame({ seed, skin }));
