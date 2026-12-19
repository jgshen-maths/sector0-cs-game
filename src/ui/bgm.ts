/**
 * 值班台上的旧收音机（WO-10C，UI 层）：把 `engine/bgm.ts` 每一小节的事件翻译成 Web Audio 节点。
 *
 * - 零音频文件：振荡器 + 运行时生成的噪声 + 滤波 + 一条短混响（延迟 + 反馈）。
 * - 自带一个 AudioContext，只在第一次点击 / 按键（`unlock`）里创建；和音效的「扬声器」互不影响。
 * - 0.2 秒一次的预排程：始终提前排好下一小节；页面隐藏时不排新的小节。
 * - 情绪 `hush`（盖章那 3 秒）立刻压到无声，离开后 0.4 秒回来。
 * - 设备不支持 Web Audio 时整层静默降级，不抛错。
 */
import { BGM_BAR_MS, bgmBar, type BgmEvent, type BgmMood } from '../engine/bgm';
import type { Seed, Skin } from '../engine/gameState';

/** 总线增益：收音机比音效轻一截。 */
const BUS_GAIN = 0.5;
const LOOKAHEAD_S = 0.8;
const SCHEDULE_MS = 200;
const FLOOR = 0.0001;

export type BgmStatus = 'locked' | 'on' | 'off' | 'none';

export interface BgmPlayer {
  /** 在用户手势里调用：创建并恢复 AudioContext。 */
  unlock(): void;
  setEnabled(enabled: boolean): void;
  setMood(mood: BgmMood): void;
  setSkin(skin: Skin): void;
  readonly enabled: boolean;
  readonly mood: BgmMood;
  readonly status: BgmStatus;
}

type Ctor = typeof AudioContext;

function audioCtor(): Ctor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function createBgm(seed: Seed, options: { enabled?: boolean; skin?: Skin } = {}): BgmPlayer {
  const Ctx = audioCtor();
  let ctx: AudioContext | null = null;
  let bus: GainNode | null = null;
  let moodGain: GainNode | null = null;
  let send: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let enabled = options.enabled ?? true;
  let skin: Skin = options.skin ?? 'night-shift';
  let mood: BgmMood = 'calm';
  let bar = 0;
  let nextBarAt = 0;

  function ensure(): AudioContext | null {
    if (ctx || !Ctx) return ctx;
    try {
      ctx = new Ctx();
    } catch {
      ctx = null;
      return null;
    }
    bus = ctx.createGain();
    bus.gain.value = enabled ? BUS_GAIN : 0;
    bus.connect(ctx.destination);
    moodGain = ctx.createGain();
    moodGain.gain.value = mood === 'hush' ? 0 : 1;
    moodGain.connect(bus);

    // 短混响：机房的回声
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.42;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.32;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1800;
    send = ctx.createGain();
    send.gain.value = 0.35;
    send.connect(delay);
    delay.connect(tone);
    tone.connect(feedback);
    feedback.connect(delay);
    tone.connect(moodGain);

    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    nextBarAt = ctx.currentTime + 0.1;
    // 定时器跟着页面走：整页跳转时随页面释放
    window.setInterval(schedule, SCHEDULE_MS);
    return ctx;
  }

  function schedule(): void {
    if (!ctx || !moodGain || ctx.state !== 'running' || !enabled) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = ctx.currentTime;
    if (nextBarAt < now) nextBarAt = now + 0.05; // 挂起 / 隐藏回来：从现在接着放
    while (nextBarAt < now + LOOKAHEAD_S) {
      for (const ev of bgmBar(seed, bar, mood, skin)) play(ev, nextBarAt + ev.at / 1000);
      bar += 1;
      nextBarAt += BGM_BAR_MS / 1000;
    }
  }

  function envelope(g: GainNode, start: number, ev: BgmEvent, attackS: number): number {
    const end = start + ev.dur / 1000;
    const peak = Math.max(FLOOR, ev.gain);
    g.gain.setValueAtTime(FLOOR, start);
    g.gain.linearRampToValueAtTime(peak, start + attackS);
    if (ev.voice === 'drone') {
      g.gain.setValueAtTime(peak, Math.max(start + attackS, end - 1.5));
      g.gain.linearRampToValueAtTime(FLOOR, end);
    } else {
      g.gain.exponentialRampToValueAtTime(FLOOR, end);
    }
    return end;
  }

  function osc(type: OscillatorType, freq: number, start: number, end: number, out: AudioNode, level = 1, to?: number): void {
    const o = ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    if (to) o.frequency.exponentialRampToValueAtTime(to, end);
    let head: AudioNode = o;
    if (level !== 1) {
      const lv = ctx!.createGain();
      lv.gain.value = level;
      o.connect(lv);
      head = lv;
    }
    head.connect(out);
    o.start(start);
    o.stop(end + 0.05);
    o.onended = () => head.disconnect();
  }

  function play(ev: BgmEvent, start: number): void {
    const c = ctx!;
    const g = c.createGain();
    g.connect(moodGain!);
    switch (ev.voice) {
      case 'drone': {
        const end = envelope(g, start, ev, 1.8);
        const f = c.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(180, start);
        f.frequency.linearRampToValueAtTime(520, start + (end - start) / 2);
        f.frequency.linearRampToValueAtTime(200, end);
        f.connect(g);
        osc('sawtooth', ev.freq, start, end, f, 0.6, ev.toFreq);
        osc('triangle', ev.freq * 1.003, start, end, f);
        break;
      }
      case 'bell': {
        const end = envelope(g, start, ev, 0.005);
        g.connect(send!);
        osc('sine', ev.freq, start, end, g);
        osc('sine', ev.freq * 2.76, start, end, g, 0.35);
        osc('sine', ev.freq * 5.4, start, end, g, 0.12);
        break;
      }
      case 'pulse': {
        const end = envelope(g, start, ev, 0.01);
        osc('sine', ev.freq, start, end, g, 1, ev.toFreq);
        break;
      }
      case 'clank':
      case 'air': {
        if (!noise) return;
        const end = envelope(g, start, ev, ev.voice === 'clank' ? 0.004 : (ev.dur / 1000) * 0.45);
        const src = c.createBufferSource();
        src.buffer = noise;
        src.loop = true;
        const f = c.createBiquadFilter();
        f.type = ev.voice === 'clank' ? 'bandpass' : 'lowpass';
        if (ev.voice === 'clank') f.Q.value = 9;
        f.frequency.setValueAtTime(ev.freq, start);
        if (ev.toFreq) f.frequency.linearRampToValueAtTime(ev.toFreq, end);
        src.connect(f);
        f.connect(g);
        if (ev.voice === 'clank') g.connect(send!);
        src.start(start, Math.random());
        src.stop(end + 0.05);
        src.onended = () => g.disconnect();
        return;
      }
    }
    window.setTimeout(() => g.disconnect(), ev.dur + 400 + Math.max(0, (start - c.currentTime) * 1000));
  }

  function applyMood(): void {
    if (!ctx || !moodGain) return;
    const now = ctx.currentTime;
    moodGain.gain.cancelScheduledValues(now);
    moodGain.gain.setTargetAtTime(mood === 'hush' ? 0 : 1, now, mood === 'hush' ? 0.05 : 0.4 / 3);
  }

  return {
    unlock(): void {
      const c = ensure();
      if (c && c.state === 'suspended') void c.resume().catch(() => undefined);
    },
    setEnabled(next: boolean): void {
      if (next === enabled) return;
      enabled = next;
      if (ctx && bus) {
        bus.gain.cancelScheduledValues(ctx.currentTime);
        bus.gain.setTargetAtTime(enabled ? BUS_GAIN : 0, ctx.currentTime, 0.08);
        if (enabled) nextBarAt = ctx.currentTime + 0.1;
      }
    },
    setMood(next: BgmMood): void {
      if (next === mood) return;
      mood = next;
      applyMood();
    },
    setSkin(next: Skin): void {
      skin = next;
    },
    get enabled() {
      return enabled;
    },
    get mood() {
      return mood;
    },
    get status(): BgmStatus {
      if (!Ctx) return 'none';
      if (!ctx) return 'locked';
      return enabled ? 'on' : 'off';
    },
  };
}
