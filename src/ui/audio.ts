/**
 * 工业音效合成器（UI 层）：把 `engine/feedback.ts` 的声音配方翻译成 Web Audio 节点。
 *
 * - 零音频文件：振荡器 + 一段运行时生成的白噪声 + 滤波 + 增益包络。
 * - 浏览器只允许在用户手势之后发声：`unlock()` 在第一次点击 / 按键里创建 AudioContext，之前什么都不做。
 * - 50Hz 变压器底噪常驻，强弱由 `humLevel` 决定，平滑过渡。
 * - 设备不支持 Web Audio 时整层静默降级，不抛错。
 */
import { CUE_RECIPES, type CueId, type NoiseLayer, type SoundLayer, type ToneLayer } from '../engine/feedback';

const MASTER_GAIN = 0.8;
/** 底噪基准增益：手机外放也能隐约听到泛音，但不抢戏。 */
const HUM_BASE = 0.035;
const HUM_GLIDE_S = 0.25;
/** 指数包络不能落到 0。 */
const FLOOR = 0.0001;

export interface SoundDeck {
  /** 在用户手势里调用：创建并恢复 AudioContext。 */
  unlock(): void;
  play(cue: CueId, delayMs?: number): void;
  setHum(level: number): void;
  setMuted(muted: boolean): void;
  readonly muted: boolean;
  /** 'locked'：还没有手势；'on' / 'off'：已解锁且未静音 / 静音；'none'：设备不支持。 */
  readonly status: 'locked' | 'on' | 'off' | 'none';
}

type Ctor = typeof AudioContext;

function audioCtor(): Ctor | null {
  const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function createSoundDeck(): SoundDeck {
  const Ctx = audioCtor();
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let humGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let muted = false;
  let humTarget = 0;

  function ensure(): AudioContext | null {
    if (ctx || !Ctx) return ctx;
    try {
      ctx = new Ctx();
    } catch {
      ctx = null;
      return null;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER_GAIN;
    master.connect(ctx.destination);

    // 1 秒白噪声，所有噪声层共用
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    buildHum(ctx, master);
    return ctx;
  }

  /** 50Hz 正弦 + 100 / 150Hz 泛音 + 一条压暗的锯齿「嗡」。 */
  function buildHum(c: AudioContext, out: AudioNode): void {
    humGain = c.createGain();
    humGain.gain.value = 0;
    humGain.connect(out);
    const parts: Array<[OscillatorType, number, number]> = [
      ['sine', 50, 1],
      ['sine', 100, 0.55],
      ['sine', 150, 0.3],
      ['sawtooth', 50, 0.18],
    ];
    const lowpass = c.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 380;
    lowpass.connect(humGain);
    for (const [type, freq, level] of parts) {
      const osc = c.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const g = c.createGain();
      g.gain.value = level;
      osc.connect(g);
      g.connect(type === 'sawtooth' ? lowpass : humGain);
      osc.start();
    }
    applyHum();
  }

  function applyHum(): void {
    if (!ctx || !humGain) return;
    const now = ctx.currentTime;
    humGain.gain.cancelScheduledValues(now);
    humGain.gain.setTargetAtTime(humTarget * HUM_BASE, now, HUM_GLIDE_S / 3);
  }

  function envelope(g: GainNode, start: number, layer: SoundLayer): number {
    const attack = Math.max(0.001, layer.attack / 1000);
    const end = start + Math.max(layer.dur, layer.attack + 1) / 1000;
    g.gain.setValueAtTime(FLOOR, start);
    g.gain.exponentialRampToValueAtTime(Math.max(FLOOR, layer.gain), start + attack);
    g.gain.exponentialRampToValueAtTime(FLOOR, end);
    return end;
  }

  function playTone(c: AudioContext, out: AudioNode, layer: ToneLayer, start: number): void {
    const osc = c.createOscillator();
    osc.type = layer.wave;
    osc.frequency.setValueAtTime(layer.freq, start);
    const g = c.createGain();
    const end = envelope(g, start, layer);
    if (layer.toFreq) osc.frequency.exponentialRampToValueAtTime(layer.toFreq, end);
    let head: AudioNode = osc;
    if (layer.cutoff) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = layer.cutoff;
      osc.connect(f);
      head = f;
    }
    head.connect(g);
    g.connect(out);
    osc.start(start);
    osc.stop(end + 0.02);
    osc.onended = () => g.disconnect();
  }

  function playNoise(c: AudioContext, out: AudioNode, layer: NoiseLayer, start: number): void {
    if (!noiseBuffer) return;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = layer.filter;
    f.frequency.setValueAtTime(layer.freq, start);
    if (layer.q) f.Q.value = layer.q;
    const g = c.createGain();
    const end = envelope(g, start, layer);
    if (layer.toFreq) f.frequency.exponentialRampToValueAtTime(layer.toFreq, end);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(start, Math.random() * 0.5);
    src.stop(end + 0.02);
    src.onended = () => g.disconnect();
  }

  return {
    unlock(): void {
      const c = ensure();
      if (c && c.state === 'suspended') void c.resume().catch(() => undefined);
    },
    play(cue: CueId, delayMs = 0): void {
      if (!ctx || !master || muted || ctx.state !== 'running') return;
      const base = ctx.currentTime + Math.max(0, delayMs) / 1000 + 0.005;
      for (const layer of CUE_RECIPES[cue]) {
        const start = base + layer.at / 1000;
        if (layer.kind === 'tone') playTone(ctx, master, layer, start);
        else playNoise(ctx, master, layer, start);
      }
    },
    setHum(level: number): void {
      if (level === humTarget) return;
      humTarget = level;
      applyHum();
    },
    setMuted(next: boolean): void {
      muted = next;
      if (ctx && master) master.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, ctx.currentTime, 0.03);
    },
    get muted() {
      return muted;
    },
    get status() {
      if (!Ctx) return 'none';
      if (!ctx) return 'locked';
      return muted ? 'off' : 'on';
    },
  };
}
