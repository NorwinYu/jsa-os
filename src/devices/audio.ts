export interface ToneRequest {
  frequency: number;
  durationMs: number;
  gain?: number;
  type?: 'sine' | 'square' | 'sawtooth' | 'triangle';
  /** Delay from "now" in milliseconds, used to schedule sequences. */
  atMs?: number;
}

const TYPES = new Set(['sine', 'square', 'sawtooth', 'triangle']);

/**
 * The audio device. Applications never touch WebAudio directly: they call
 * `sys.audio.tone` and the kernel drives the host audio output for them.
 */
export class AudioDevice {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private scheduled = 0;
  private level = 0.8;

  private ensure(): AudioContext | null {
    if (this.context) return this.context;
    const Ctor =
      typeof AudioContext === 'undefined'
        ? undefined
        : AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.context = new Ctor();
      this.master = this.context.createGain();
      this.master.gain.value = this.level;
      this.master.connect(this.context.destination);
    } catch {
      this.context = null;
      this.master = null;
    }
    return this.context;
  }

  /** Master volume, applied live to whatever is already playing. */
  setGain(value: number): number {
    this.level = Math.min(Math.max(value, 0), 1);
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(this.level, this.context.currentTime, 0.02);
    }
    return this.level;
  }

  get gain(): number {
    return this.level;
  }

  play(tone: ToneRequest): boolean {
    const context = this.ensure();
    if (!context || !this.master) return false;
    const frequency = Math.min(Math.max(tone.frequency, 20), 20000);
    const duration = Math.min(Math.max(tone.durationMs, 10), 60000) / 1000;
    const gain = Math.min(Math.max(tone.gain ?? 0.5, 0), 1);
    const type = tone.type && TYPES.has(tone.type) ? tone.type : 'sine';
    const start = context.currentTime + Math.min(Math.max(tone.atMs ?? 0, 0), 60000) / 1000;

    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(gain, start + 0.015);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(this.master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
    oscillator.onended = () => {
      this.scheduled = Math.max(0, this.scheduled - 1);
      if (this.scheduled === 0) this.master?.gain.setValueAtTime(0.9, context.currentTime);
    };
    this.scheduled += 1;
    return true;
  }

  /** Stop everything: scheduled notes are dropped with the context. */
  stop(): void {
    if (!this.context) return;
    try {
      void this.context.close();
    } catch {
      // Closing an already closed context is fine.
    }
    this.context = null;
    this.master = null;
    this.scheduled = 0;
  }

  get pending(): number {
    return this.scheduled;
  }
}
