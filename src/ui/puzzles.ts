/**
 * 第一夜谜题工位（UI 层）：B2 通风阀、隔离门监控。
 *
 * 只负责把引擎状态画出来、把玩家的动作交回给控制台；
 * 能不能拨、能不能拉、举证对不对，一律由 `engine/shift.ts` 判定。
 * DOM 只建一次，之后每次刷新只改属性；日志只在换场景（或换皮肤）时重建。
 */
import { SWITCH_WEIGHTS } from '../engine/binaryValve';
import { ASSISTANT_SCRIPT, DUTY_RULES, renderLine } from '../engine/contradiction';
import type { TextKey } from '../engine/gameState';
import {
  canEngageAssistant,
  canFlip,
  canPull,
  isMonitorPowered,
  valveReadback,
  type ShiftState,
} from '../engine/shift';

export type ShiftAction =
  | { readonly type: 'flip'; readonly index: number }
  | { readonly type: 'pull' }
  | { readonly type: 'present'; readonly lineId: string }
  | { readonly type: 'trust' };

export interface BayContext {
  t(key: TextKey, params?: Record<string, string | number>): string;
  dispatch(action: ShiftAction): void;
}

export interface BayView {
  paint(s: ShiftState): void;
}

/** 剩余拨动次数不多于此值时计数变红。 */
const RELAY_WARN_LEFT = 5;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string): HTMLButtonElement {
  const b = el('button', className);
  b.type = 'button';
  return b;
}

// ─────────────────────────── 谜题一 · 通风阀 ───────────────────────────

export function mountValveBay(screen: HTMLElement, ctx: BayContext): BayView {
  const root = el('div', 'valve');
  root.dataset.testid = 'valve';
  const order = el('p', 'valve-order');
  const bank = el('div', 'valve-bank');
  const toggles = SWITCH_WEIGHTS.map((weight, index) => {
    const b = button('toggle');
    b.dataset.index = String(index);
    const lamp = el('span', 'toggle-lamp', String(weight));
    const track = el('span', 'toggle-track');
    track.append(el('span', 'toggle-knob'));
    b.append(lamp, track);
    b.addEventListener('click', () => ctx.dispatch({ type: 'flip', index }));
    bank.append(b);
    return b;
  });
  const foot = el('div', 'valve-foot');
  const relay = el('p', 'valve-relay');
  const lever = button('valve-lever');
  const leverLabel = el('span', 'valve-lever-label');
  lever.append(el('span', 'valve-lever-grip'), leverLabel);
  lever.addEventListener('click', () => ctx.dispatch({ type: 'pull' }));
  foot.append(relay, lever);
  const readback = el('p', 'valve-readback');
  readback.setAttribute('role', 'status');
  root.append(order, bank, foot, readback);
  screen.replaceChildren(root);

  return {
    paint(s) {
      const v = s.valve;
      const locked = !canFlip(s);
      order.textContent = ctx.t('valve.prompt', { target: v.target });
      order.dataset.target = String(v.target);
      toggles.forEach((b, i) => {
        const on = v.switches[i] === true;
        b.setAttribute('aria-pressed', String(on));
        b.setAttribute('aria-label', ctx.t('valve.switch', { weight: SWITCH_WEIGHTS[i]! }));
        b.disabled = locked;
      });
      const left = v.flipBudget - v.flips;
      relay.textContent = ctx.t('valve.relay', { count: v.flips, limit: v.flipBudget });
      relay.dataset.warn = String(v.status === 'adjusting' && left <= RELAY_WARN_LEFT);
      leverLabel.textContent = ctx.t('valve.pull');
      lever.disabled = !canPull(s);
      root.dataset.status = v.status;
      const value = valveReadback(s);
      readback.textContent = value === null ? '' : ctx.t('valve.gauge', { value });
    },
  };
}

// ─────────────────────────── 谜题二 · 伪声助手 ───────────────────────────

export function mountLogBay(screen: HTMLElement, ctx: BayContext): BayView {
  const offline = el('p', 'bay-offline');

  const court = el('div', 'court');
  court.dataset.testid = 'court';

  const voice = el('section', 'voice');
  const voiceLabel = el('p', 'voice-label');
  const voiceLines = ASSISTANT_SCRIPT.map((key, i) => {
    const p = el('p', 'voice-line');
    p.dataset.key = key;
    p.style.setProperty('--i', String(i));
    return p;
  });
  const glitch = el('p', 'voice-glitch');
  const cut = el('p', 'voice-cut');
  voice.append(voiceLabel, ...voiceLines, glitch, cut);

  const monitor = el('section', 'monitor');
  const monitorTitle = el('p', 'monitor-title');
  const list = el('ol', 'log-lines');
  const hint = el('p', 'log-hint');
  hint.setAttribute('role', 'status');
  const actions = el('div', 'court-actions');
  const objection = button('objection');
  const trust = button('trust');
  actions.append(objection, trust);
  monitor.append(monitorTitle, list, hint, actions);
  court.append(voice, monitor);

  let selected: string | null = null;
  let builtFor = '';
  let lineButtons: HTMLButtonElement[] = [];
  let last: ShiftState | null = null;

  objection.addEventListener('click', () => {
    if (selected) ctx.dispatch({ type: 'present', lineId: selected });
  });
  trust.addEventListener('click', () => ctx.dispatch({ type: 'trust' }));

  function select(id: string): void {
    selected = id;
    for (const b of lineButtons) b.setAttribute('aria-pressed', String(b.dataset.lineId === id));
    if (last) paint(last); // 圈中一行后「举证驳回」才可拍
  }

  function buildLines(s: ShiftState): void {
    const ctxSkin = { locale: s.game.locale, skin: s.game.skin };
    lineButtons = s.assistant.scenario.lines.map((line, i) => {
      const b = button('log-line');
      b.dataset.lineId = line.id;
      b.dataset.zone = line.zone;
      b.style.setProperty('--i', String(i));
      b.setAttribute('aria-pressed', 'false');
      b.textContent = renderLine(line, ctxSkin);
      b.addEventListener('click', () => select(line.id));
      return b;
    });
    list.replaceChildren(
      ...lineButtons.map((b) => {
        const li = el('li');
        li.append(b);
        return li;
      }),
    );
    selected = null;
  }

  function paint(s: ShiftState): void {
    last = s;
    const powered = isMonitorPowered(s);
    if (!powered) {
      offline.textContent = ctx.t('console.bay.offline');
      if (screen.firstChild !== offline) screen.replaceChildren(offline);
      return;
    }
    if (screen.firstChild !== court) screen.replaceChildren(court);

    const a = s.assistant;
    const key = `${a.round}|${s.game.skin}|${s.game.locale}`;
    if (key !== builtFor) {
      buildLines(s);
      builtFor = key;
    }
    const live = canEngageAssistant(s);
    court.dataset.status = a.status;

    voiceLabel.textContent = ctx.t('assistant.speaker');
    for (const p of voiceLines) p.textContent = ctx.t(p.dataset.key as TextKey);
    glitch.textContent = ctx.t('assistant.glitch');
    cut.textContent = ctx.t('assistant.cut');
    monitorTitle.textContent = ctx.t('log.title');

    for (const b of lineButtons) {
      b.disabled = !live;
      b.classList.toggle('refuted', b.dataset.lineId === a.refutedLine);
    }
    objection.textContent = ctx.t('assistant.objection');
    trust.textContent = ctx.t('assistant.trust');
    objection.disabled = !live || selected === null;
    trust.disabled = !live;

    if (a.status === 'refuted') {
      const rules = a.rules
        .map((id) => DUTY_RULES.find((r) => r.id === id))
        .filter((r) => r !== undefined)
        .map((r) => ctx.t(r.textKey));
      hint.textContent = `${ctx.t('assistant.refuted', { rule: rules.join(' ') })} ${ctx.t('log.solved')}`;
    } else {
      hint.textContent = ctx.t('log.pick');
    }
  }

  return { paint };
}
