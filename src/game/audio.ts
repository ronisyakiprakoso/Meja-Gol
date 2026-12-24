import type { ArenaType } from './types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Ignore browser autoplay restrictions
      });
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 1.2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  private getReadyCtx(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  playClick(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  playPaddleHit(intensity: number, arena: ArenaType): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const clamped = Math.max(0.15, Math.min(1, intensity));

    if (arena === 'hockey') {
      // Crisp hard acrylic/mallet clack
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 260 + clamped * 220;
      osc.frequency.setValueAtTime(baseFreq * 1.6, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.065);
      gain.gain.setValueAtTime(0.14 + clamped * 0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } else {
      // Warm taut leather ball kick thud
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(175 + clamped * 85, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.09);
      gain.gain.setValueAtTime(0.2 + clamped * 0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    }

    // Subtle impact snap on hard hits
    if (this.noiseBuffer && clamped > 0.35) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = arena === 'hockey' ? 2400 : 1200;
      filter.Q.value = 1.4;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.07 * clamped, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      noise.connect(filter);
      filter.connect(ng);
      ng.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.045);
    }
  }

  playWallBounce(intensity: number, arena: ArenaType): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const clamped = Math.max(0.08, Math.min(1, intensity));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = arena === 'hockey' ? 'square' : 'triangle';
    const startFreq = arena === 'hockey' ? 210 + clamped * 120 : 135 + clamped * 60;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.055);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = arena === 'hockey' ? 950 : 620;
    gain.gain.setValueAtTime(0.04 + clamped * 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  playCountdown(isGo: boolean): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const freq = isGo ? 880 : 440;
    osc.frequency.setValueAtTime(freq, now);
    if (isGo) {
      osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.18);
    }
    const dur = isGo ? 0.28 : 0.12;
    gain.gain.setValueAtTime(isGo ? 0.14 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playGoal(isElimination = false): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Referee whistle chirp
    const whistle = ctx.createOscillator();
    const wGain = ctx.createGain();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(2150, now);
    whistle.frequency.setValueAtTime(2280, now + 0.04);
    whistle.frequency.exponentialRampToValueAtTime(1920, now + 0.26);
    wGain.gain.setValueAtTime(0.001, now);
    wGain.gain.linearRampToValueAtTime(0.08, now + 0.02);
    wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    whistle.connect(wGain);
    wGain.connect(ctx.destination);
    whistle.start(now);
    whistle.stop(now + 0.3);

    // Warm horn / stadium triad
    const freqs = isElimination ? [196, 233.08, 293.66] : [261.63, 329.63, 392.0, 523.25];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      const start = now + 0.05 + idx * 0.04;
      osc.frequency.setValueAtTime(f, start);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.045, start + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
      osc.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.58);
    });

    // Subtle crowd roar burst
    if (this.noiseBuffer) {
      const crowd = ctx.createBufferSource();
      crowd.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(680, now + 0.04);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.85);
      filter.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now + 0.04);
      g.gain.linearRampToValueAtTime(0.09, now + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      crowd.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);
      crowd.start(now + 0.04);
      crowd.stop(now + 0.92);
    }
  }

  playVictory(): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [392.0, 523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const start = now + i * 0.1;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      const dur = i === notes.length - 1 ? 0.65 : 0.24;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.04);
    });
  }
}
