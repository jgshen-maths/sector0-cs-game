/**
 * 顶部工具条上三个界面共用的两只小开关（WO-10C，UI 层）：
 *
 * - 语言拨钮 `[data-testid="lang-switch"]`：两档刻着「中文」「EN」，档名不随当前语言变，找得到回去的路；
 *   长得和氛围拨杆一样（复用 `.skin-switch` 样式），`aria-checked` = 英文。
 * - 收音机 `[data-testid="music"]`：值班台上的旧收音机（BGM），和音效的「扬声器」互不影响。
 *
 * 另有 `applyDocumentLocale`（`<html lang>` 与标签页标题）与 `syncSearchParam`（改地址栏不跳转）。
 */
import { LOCALES, type Locale, type TextKey } from '../engine/gameState';
import type { BgmPlayer } from './bgm';

type T = (key: TextKey, params?: Record<string, string | number>) => string;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

export interface LangSwitch {
  readonly node: HTMLButtonElement;
  paint(locale: Locale, t: T, locked: boolean): void;
}

export function createLangSwitch(): LangSwitch {
  const node = el('button', 'skin-switch lang-switch');
  node.type = 'button';
  node.dataset.testid = 'lang-switch';
  node.setAttribute('role', 'switch');
  const label = el('span', 'skin-label');
  const track = el('span', 'skin-track');
  const opts = LOCALES.map((id) => {
    const opt = el('span', 'skin-opt');
    opt.dataset.locale = id;
    opt.lang = id;
    return opt;
  });
  const knob = el('i', 'skin-knob');
  knob.setAttribute('aria-hidden', 'true');
  track.append(...opts, knob);
  node.append(label, track);
  return {
    node,
    paint(locale, t, locked) {
      node.dataset.locale = locale;
      node.setAttribute('aria-checked', String(locale === 'en'));
      node.setAttribute('aria-label', t('ui.lang.switch', { name: t(`ui.lang.${locale}`) }));
      node.setAttribute('aria-disabled', String(locked));
      label.textContent = t('ui.lang.label');
      for (const opt of opts) {
        const id = opt.dataset.locale as Locale;
        opt.textContent = t(`ui.lang.${id}`);
        opt.dataset.on = String(id === locale);
      }
    },
  };
}

export interface MusicButton {
  readonly node: HTMLButtonElement;
  paint(player: BgmPlayer, t: T): void;
}

export function createMusicButton(): MusicButton {
  const node = el('button', 'speaker music');
  node.type = 'button';
  node.dataset.testid = 'music';
  return {
    node,
    paint(player, t) {
      node.hidden = player.status === 'none';
      node.textContent = t(player.enabled ? 'music.on' : 'music.off');
      node.title = t('music.title');
      node.setAttribute('aria-pressed', String(player.enabled));
    },
  };
}

/** `<html lang>` 与标签页标题跟着语言走（读屏按正确的语言念）。 */
export function applyDocumentLocale(locale: Locale, title: string): void {
  document.documentElement.lang = locale;
  document.title = title;
}

/** 改地址栏里的一个参数：刷新后仍是这个设置；不跳转、不留历史。 */
export function syncSearchParam(name: string, value: string): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set(name, value);
    window.history.replaceState(window.history.state, '', url);
  } catch {
    /* 某些嵌入环境不允许改地址，忽略 */
  }
}
