/**
 * 第四夜《对讲机里的同事》· 整夜状态机（WO-22）：包住对讲机（radio.ts）与收台把手（wrapUp.ts）。
 *
 * 今晚两件事（守则第一条）：
 *   1. 对讲机：对出格数、问那句话、拆穿回声、让 019 认出你 → 接通（radio.ts，#BE-19～#BE-21）；
 *   2. 接通以后 019 说四句话（规格 §6，玩家按「听」一句一句往下走，不计时），听完收台面板才上电；
 *      按守则第 5 页拉好四只把手、按「执行」（wrapUp.ts，#BE-22～#BE-24 或交班「封线」/「上楼」）。
 * 没接通 019、或他的四句没听完时，碰把手 / 划红笔 / 执行只给提示 panelOff，不出事。
 *
 * 倒带：对讲机的事按 radio.rewindRadio（收台那一半不动）；收台的事按 wrapUp.rewindWrapUp（对讲机那一半不动）。
 *
 * 规格：.duet/specs/night-04.md §1、§4、§6、§8.1。本文件不含玩家可见文本，也不碰 DOM。
 */
import { type Seed } from './gameState';
import {
  accuse,
  ask,
  createRadio,
  isRadioLinked,
  RADIO_FAULT_ENDING,
  reply,
  rewindRadio,
  turnRing,
  type ChannelId,
  type RadioFault,
  type RadioNotice,
  type RadioState,
} from './radio';
import {
  createWrapUp,
  executeWrapUp,
  rewindWrapUp,
  strikeLine,
  toggleHandle,
  WRAPUP_FAULT_ENDING,
  type Finale,
  type HandleId,
  type WrapUpFault,
  type WrapUpNotice,
  type WrapUpState,
} from './wrapUp';

/** 第四夜 6 个结局（与 hub.NIGHT_ENDINGS['night-4'] 逐项相同）。 */
export const NIGHT4_ENDING_IDS = ['BE-19', 'BE-20', 'BE-21', 'BE-22', 'BE-23', 'BE-24'] as const;
export type Night4EndingId = (typeof NIGHT4_ENDING_IDS)[number];

export type Night4Fault = RadioFault | WrapUpFault;
export const NIGHT4_FAULT_ENDING: Readonly<Record<Night4Fault, Night4EndingId>> = {
  ...RADIO_FAULT_ENDING,
  ...WRAPUP_FAULT_ENDING,
};

/** 接通以后 019 说几句（规格 §6）。 */
export const LINKED_LINES = 4;

/**
 * 整夜层面的提示（不出事）：
 * - panelOff：没接通 019、或他的四句没听完，收台面板没上电；
 * - nothingToHear：没接通就按「听」，或四句已经听完；
 * - notWorking：出事期间或交班后。
 */
export type Night4OwnNotice = 'panelOff' | 'nothingToHear' | 'notWorking';
export type Night4Notice = Night4OwnNotice | RadioNotice | WrapUpNotice;

export type Night4Status = 'working' | 'fault' | 'cleared';
/** 今晚走到哪一步：对讲机 → 听 019 说话 → 收台 → 交班。 */
export type Night4Phase = 'radio' | 'briefing' | 'wrapUp' | 'cleared';

export interface Night4State {
  readonly radio: RadioState;
  readonly wrap: WrapUpState;
  /** 接通后 019 的四句听到第几句（0–4）。 */
  readonly heard: number;
  readonly status: Night4Status;
  readonly fault: Night4Fault | null;
  readonly notice: Night4Notice | null;
}

export function createNight4(seed: Seed): Night4State {
  return {
    radio: createRadio(seed),
    wrap: createWrapUp(seed),
    heard: 0,
    status: 'working',
    fault: null,
    notice: null,
  };
}

// ─────────────────────────── 查询 ───────────────────────────

/** 收台面板上电：接通了 019，并且听完了他的四句。 */
export function isPanelPowered(s: Night4State): boolean {
  return isRadioLinked(s.radio) && s.heard >= LINKED_LINES;
}

export function night4Phase(s: Night4State): Night4Phase {
  if (s.status === 'cleared') return 'cleared';
  if (!isRadioLinked(s.radio)) return 'radio';
  return s.heard < LINKED_LINES ? 'briefing' : 'wrapUp';
}

export function night4Ending(s: Night4State): Night4EndingId | null {
  return s.status === 'fault' && s.fault ? NIGHT4_FAULT_ENDING[s.fault] : null;
}

export function isNight4Cleared(s: Night4State): boolean {
  return s.status === 'cleared';
}

/** 交班走的是哪一种拉法（没交班为 null）。 */
export function night4Finale(s: Night4State): Finale | null {
  return s.status === 'cleared' ? s.wrap.finale : null;
}

// ─────────────────────────── 动作 ───────────────────────────

function notice(s: Night4State, n: Night4Notice): Night4State {
  return s.notice === n ? s : { ...s, notice: n };
}

/** 把对讲机的新状态并回整夜：出事就盖章，否则带上它的提示。 */
function withRadio(s: Night4State, radio: RadioState): Night4State {
  if (radio.status === 'fault' && radio.fault) {
    return { ...s, radio, status: 'fault', fault: radio.fault, notice: null };
  }
  return { ...s, radio, notice: radio.notice };
}

function withWrap(s: Night4State, wrap: WrapUpState): Night4State {
  if (wrap.status === 'fault' && wrap.fault) return { ...s, wrap, status: 'fault', fault: wrap.fault, notice: null };
  if (wrap.status === 'done') return { ...s, wrap, status: 'cleared', notice: null };
  return { ...s, wrap, notice: wrap.notice };
}

function radioAction(s: Night4State, act: (r: RadioState) => RadioState): Night4State {
  if (s.status !== 'working') return notice(s, 'notWorking');
  return withRadio(s, act(s.radio));
}

function panelAction(s: Night4State, act: (w: WrapUpState) => WrapUpState): Night4State {
  if (s.status !== 'working') return notice(s, 'notWorking');
  if (!isPanelPowered(s)) return notice(s, 'panelOff');
  return withWrap(s, act(s.wrap));
}

export function night4TurnRing(s: Night4State, delta: number): Night4State {
  return radioAction(s, (r) => turnRing(r, delta));
}

export function night4Ask(s: Night4State, n: number): Night4State {
  return radioAction(s, (r) => ask(r, n));
}

export function night4Accuse(s: Night4State, channel: ChannelId, round: number): Night4State {
  return radioAction(s, (r) => accuse(r, channel, round));
}

export function night4Reply(s: Night4State, digit: number): Night4State {
  return radioAction(s, (r) => reply(r, digit));
}

/** 按「听」：接通以后 019 往下说一句。 */
export function night4Listen(s: Night4State): Night4State {
  if (s.status !== 'working') return notice(s, 'notWorking');
  if (!isRadioLinked(s.radio) || s.heard >= LINKED_LINES) return notice(s, 'nothingToHear');
  return { ...s, heard: s.heard + 1, notice: null };
}

export function night4Toggle(s: Night4State, h: HandleId): Night4State {
  return panelAction(s, (w) => toggleHandle(w, h));
}

export function night4Strike(s: Night4State, index: number): Night4State {
  return panelAction(s, (w) => strikeLine(w, index));
}

export function night4Execute(s: Night4State): Night4State {
  return panelAction(s, (w) => executeWrapUp(w));
}

/** 倒带：对讲机的事交给 rewindRadio，收台的事交给 rewindWrapUp；另一半原样。 */
export function rewindNight4(s: Night4State): Night4State {
  if (s.status !== 'fault' || !s.fault) return s;
  const base = { ...s, status: 'working' as const, fault: null, notice: null };
  if (s.radio.status === 'fault') return { ...base, radio: rewindRadio(s.radio) };
  return { ...base, wrap: rewindWrapUp(s.wrap) };
}
