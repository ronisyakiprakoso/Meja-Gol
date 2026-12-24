import type { ArenaType, GameScreen } from './types';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface ChordDef {
  bass: number;
  notes: number[];
}

// Warm upbeat stadium Latin/pop groove: Dm7 - Gm7 - C7 - Fmaj7
const SOCCER_CHORDS: ChordDef[] = [
  { bass: 38, notes: [57, 60, 62, 65] }, // Dm7
  { bass: 43, notes: [58, 62, 65, 67] }, // Gm7
  { bass: 36, notes: [55, 58, 60, 64] }, // C7
  { bass: 41, notes: [57, 60, 64, 65] }, // Fmaj7
];

// Upbeat marimba/brass stadium chant motif (MIDI, 0 = rest) across 64 16th steps
const SOCCER_MELODY: number[] = [
  // Bar 1 (Dm7)
  69, 0, 72, 0, 74, 0, 72, 69, 65, 0, 69, 0, 72, 0, 0, 0,
  // Bar 2 (Gm7)
  70, 0, 74, 0, 77, 0, 74, 70, 67, 0, 70, 0, 74, 0, 0, 0,
  // Bar 3 (C7)
  72, 0, 76, 0, 79, 0, 76, 72, 70, 0, 67, 0, 64, 0, 67, 0,
  // Bar 4 (Fmaj7)
  69, 0, 72, 0, 77, 0, 76, 74, 72, 0, 69, 0, 65, 0, 0, 0,
];

// Driving rink-arcade hockey organ groove: Am - F - C - G
const HOCKEY_CHORDS: ChordDef[] = [
  { bass: 45, notes: [57, 60, 64] }, // Am
  { bass: 41, notes: [57, 60, 65] }, // F
  { bass: 36, notes: [55, 60, 64] }, // C
  { bass: 43, notes: [55, 59, 62] }, // G
];

// Energetic retro organ/synth riff across 64 16th steps
const HOCKEY_MELODY: number[] = [
  // Bar 1 (Am)
  69, 0, 72, 76, 0, 76, 74, 72, 69, 0, 0, 72, 76, 0, 74, 0,
  // Bar 2 (F)
  65, 0, 69, 72, 0, 72, 70, 69, 65, 0, 69, 0, 72, 74, 72, 0,
  // Bar 3 (C)
  72, 0, 76, 79, 0, 79, 76, 72, 74, 0, 76, 0, 79, 0, 76, 0,
  // Bar 4 (G)
  71, 0, 74, 79, 0, 74, 71, 67, 69, 71, 74, 0, 79, 0, 0, 0,
];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicGain: GainNode | null = null;

  private muted = false;
  private musicMuted = false;
  private arena: ArenaType = 'soccer';
  private screen: GameScreen = 'TITLE';

  // Lookahead sequencer state
  private schedulerId: number | null = null;
  private nextStepTime = 0;
  private currentStep = 0;
  private duckUntil = 0;

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.updateMusicMix();
  }

  setMusicMuted(musicMuted: boolean): void {
    this.musicMuted = musicMuted;
    this.updateMusicMix();
  }

  isMuted(): boolean {
    return this.muted;
  }

  isMusicMuted(): boolean {
    return this.musicMuted;
  }

  setMusicContext(arena: ArenaType, screen: GameScreen): void {
    this.arena = arena;
    this.screen = screen;
    this.updateMusicMix();
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
      this.initMusicBus();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().then(() => {
        this.startMusicLoop();
        this.updateMusicMix();
      }).catch(() => {
        // Ignore browser autoplay restrictions
      });
    } else if (this.ctx.state === 'running') {
      this.startMusicLoop();
      this.updateMusicMix();
    }
  }

  destroy(): void {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {
        // Ignore close errors
      });
      this.ctx = null;
    }
    this.musicFilter = null;
    this.musicGain = null;
  }

  private initMusicBus(): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    filter.Q.value = 0.8;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;

    filter.connect(gain);
    gain.connect(this.ctx.destination);
    this.musicFilter = filter;
    this.musicGain = gain;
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

  private startMusicLoop(): void {
    if (!this.ctx || this.schedulerId !== null) return;
    this.nextStepTime = this.ctx.currentTime + 0.06;
    this.schedulerId = window.setInterval(() => this.scheduleMusic(), 25);
  }

  private updateMusicMix(): void {
    if (!this.ctx || !this.musicGain || !this.musicFilter) return;
    const now = this.ctx.currentTime;
    const isSilent = this.muted || this.musicMuted;
    const isDucking = now < this.duckUntil;

    let targetGain = 0.0001;
    let targetCutoff = 1800;

    if (!isSilent) {
      if (this.screen === 'PLAYING') {
        targetGain = isDucking ? 0.1 : 0.34;
        targetCutoff = isDucking ? 900 : 6200;
      } else if (this.screen === 'TITLE') {
        targetGain = 0.22;
        targetCutoff = 2200;
      } else if (this.screen === 'PAUSED') {
        targetGain = 0.11;
        targetCutoff = 420;
      } else if (this.screen === 'GAME_OVER') {
        targetGain = isDucking ? 0.08 : 0.18;
        targetCutoff = 2400;
      }
    }

    this.musicGain.gain.setTargetAtTime(targetGain, now, 0.08);
    this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.12);
  }

  private duckMusic(durationSec: number): void {
    if (!this.ctx) return;
    this.duckUntil = Math.max(this.duckUntil, this.ctx.currentTime + durationSec);
    this.updateMusicMix();
    window.setTimeout(() => {
      this.updateMusicMix();
    }, Math.round(durationSec * 1000) + 40);
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.musicFilter) return;

    const bpm = this.arena === 'hockey' ? 132 : 120;
    const stepDur = 60 / bpm / 4; // 16th note duration
    const lookAhead = 0.13;

    // Catch up cleanly if tab was backgrounded
    if (this.nextStepTime < ctx.currentTime - 0.2) {
      this.nextStepTime = ctx.currentTime + 0.04;
    }

    while (this.nextStepTime < ctx.currentTime + lookAhead) {
      if (!this.muted && !this.musicMuted) {
        this.triggerMusicStep(this.currentStep, this.nextStepTime, stepDur);
      }
      this.currentStep = (this.currentStep + 1) % 64;
      this.nextStepTime += stepDur;
    }
  }

  private triggerMusicStep(step: number, time: number, stepDur: number): void {
    const ctx = this.ctx;
    const out = this.musicFilter;
    if (!ctx || !out) return;

    const bar = Math.floor(step / 16);
    const beatStep = step % 16;
    const isHockey = this.arena === 'hockey';
    const chord = (isHockey ? HOCKEY_CHORDS : SOCCER_CHORDS)[bar];
    const isFullPlay = this.screen === 'PLAYING';

    // 1. Kick drum
    const playKick = isHockey
      ? beatStep % 4 === 0
      : beatStep === 0 || beatStep === 4 || beatStep === 8 || beatStep === 12 || (bar % 2 === 1 && beatStep === 14);
    if (playKick) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isHockey ? 148 : 132, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);
      const vol = isFullPlay ? (isHockey ? 0.26 : 0.24) : 0.15;
      g.gain.setValueAtTime(vol, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
      osc.connect(g);
      g.connect(out);
      osc.start(time);
      osc.stop(time + 0.17);
    }

    // 2. Crisp clap / rim / hi-hat percussion
    if (this.noiseBuffer) {
      // Snare / Clap on beats 2 & 4 during play
      if (isFullPlay && (beatStep === 4 || beatStep === 12)) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = isHockey ? 1950 : 1550;
        filter.Q.value = 1.1;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.11, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + 0.085);
        src.connect(filter);
        filter.connect(g);
        g.connect(out);
        src.start(time);
        src.stop(time + 0.09);
      }

      // Offbeat shaker / closed hi-hat
      const playHat = isFullPlay
        ? isHockey
          ? beatStep % 2 === 0 || beatStep === 15
          : beatStep % 2 === 1 || beatStep === 0 || beatStep === 8
        : beatStep % 4 === 2;
      if (playHat) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = isHockey ? 6800 : 5200;
        const g = ctx.createGain();
        const isOpen = isFullPlay && beatStep === 14 && isHockey;
        g.gain.setValueAtTime(beatStep % 4 === 2 ? 0.048 : 0.026, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + (isOpen ? 0.09 : 0.038));
        src.connect(filter);
        filter.connect(g);
        g.connect(out);
        src.start(time);
        src.stop(time + (isOpen ? 0.1 : 0.042));
      }
    }

    // 3. Bassline
    let bassMidi: number | null = null;
    if (isHockey) {
      if (beatStep % 2 === 0) {
        bassMidi = beatStep % 4 === 2 ? chord.bass + 12 : chord.bass;
      }
    } else {
      if (beatStep === 0 || beatStep === 6 || beatStep === 10 || beatStep === 14) {
        bassMidi = beatStep === 10 ? chord.bass + 7 : chord.bass;
      }
    }
    if (bassMidi !== null) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = isHockey ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(bassMidi), time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isHockey ? 620 : 480, time);
      filter.frequency.exponentialRampToValueAtTime(220, time + stepDur * 1.8);
      const dur = stepDur * (isHockey ? 1.5 : 2.3);
      g.gain.setValueAtTime(isHockey ? 0.12 : 0.18, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + dur);
      osc.connect(filter);
      filter.connect(g);
      g.connect(out);
      osc.start(time);
      osc.stop(time + dur + 0.02);
    }

    // 4. Warm Chord Stabs
    const playChord = isHockey
      ? beatStep === 0 || beatStep === 6 || beatStep === 12
      : beatStep === 2 || beatStep === 6 || beatStep === 10 || beatStep === 14;
    if (playChord && this.screen !== 'PAUSED') {
      const dur = isHockey ? stepDur * 2.2 : stepDur * 1.65;
      chord.notes.forEach((midi) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = isHockey ? 'square' : 'triangle';
        osc.frequency.setValueAtTime(midiToFreq(midi), time);
        const vol = isHockey ? 0.022 : 0.038;
        g.gain.setValueAtTime(0.001, time);
        g.gain.linearRampToValueAtTime(vol, time + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, time + dur);
        osc.connect(g);
        g.connect(out);
        osc.start(time);
        osc.stop(time + dur + 0.02);
      });
    }

    // 5. Lead melody (active during gameplay for upbeat arena momentum)
    if (isFullPlay) {
      const note = (isHockey ? HOCKEY_MELODY : SOCCER_MELODY)[step];
      if (note > 0) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = isHockey ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(midiToFreq(note), time);
        const dur = stepDur * 1.85;
        g.gain.setValueAtTime(0.001, time);
        g.gain.linearRampToValueAtTime(isHockey ? 0.068 : 0.082, time + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, time + dur);
        osc.connect(g);
        g.connect(out);
        osc.start(time);
        osc.stop(time + dur + 0.02);

        // Subtle warm overtone for marimba / organ shimmer
        const over = ctx.createOscillator();
        const og = ctx.createGain();
        over.type = 'sine';
        over.frequency.setValueAtTime(midiToFreq(note + 12), time);
        og.gain.setValueAtTime(0.022, time);
        og.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 0.85);
        over.connect(og);
        og.connect(out);
        over.start(time);
        over.stop(time + stepDur);
      }
    }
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
    this.duckMusic(1.05);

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
    this.duckMusic(1.3);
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
