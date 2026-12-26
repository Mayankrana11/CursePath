import type { PowerUpKind } from './types';

// D Phrygian / Dark Minor scale frequencies for adaptive symphony & ascending chimes
const CHIME_SCALE_HZ = [
  587.33, // D5
  622.25, // Eb5
  698.46, // F5
  783.99, // G5
  880.0,  // A5
  932.33, // Bb5
  1046.5, // C6
  1174.66, // D6
  1396.91, // F6
  1567.98, // G6
  1760.0, // A6
];

const BASS_OSTINATO_HZ = [
  73.42, // D2
  73.42, // D2
  77.78, // Eb2
  73.42, // D2
  87.31, // F2
  73.42, // D2
  110.0, // A2
  98.0,  // G2
];

const SURGE_ARP_HZ = [
  293.66, // D4
  349.23, // F4
  440.0,  // A4
  466.16, // Bb4
  587.33, // D5
  466.16, // Bb4
  440.0,  // A4
  349.23, // F4
];

const PAD_CHORDS_HZ: number[][] = [
  [146.83, 174.61, 220.0, 293.66], // Dm
  [155.56, 196.0, 233.08, 311.13], // EbMaj (Phrygian bII)
  [130.81, 164.81, 196.0, 261.63], // Cm/C dark
  [110.0, 146.83, 174.61, 233.08], // A / Bb tension
];

/**
 * Multi-layered Web Audio API synthesizer & adaptive dark-symphony mixer.
 * Works 100% offline/out-of-the-box with zero external CORS failures,
 * handles iOS/Android AudioContext unlock on first user gesture, and
 * dynamically scales BPM, harmonic layers, and SFX pitch with gameplay state.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;

  // Persistent ambient layers
  private rainGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private padGain: GainNode | null = null;
  private padOscs: OscillatorNode[] = [];
  private noiseBuffer: AudioBuffer | null = null;

  // Sequencer state
  private schedulerId: number | null = null;
  private nextStepTime = 0;
  private currentStep = 0;
  private chordIndex = 0;

  // Live gameplay telemetry fed by engine
  private muted = false;
  private playing = false;
  private intensity = 0; // 0..1 based on runner speed
  private surgeActive = false;
  private threatProximity = 0;
  private lastRumbleTime = 0;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.85, now, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Must be called inside a user gesture handler (touchstart / click / keydown)
   * to unlock AudioContext on iOS Safari and Android Chrome.
   */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.buildMixerGraph();
      this.startAmbientLayers();
      this.startSequencer();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setPlaybackState(options: {
    playing: boolean;
    intensity: number;
    surgeActive: boolean;
    threatProximity: number;
  }): void {
    this.playing = options.playing;
    this.intensity = Math.max(0, Math.min(1, options.intensity));
    this.surgeActive = options.surgeActive;
    this.threatProximity = Math.max(0, Math.min(1, options.threatProximity));

    if (!this.ctx || !this.droneFilter || !this.droneGain || !this.padGain || !this.rainGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const targetCutoff = this.surgeActive
      ? 920
      : this.playing
        ? 180 + this.intensity * 420
        : 140;
    this.droneFilter.frequency.setTargetAtTime(targetCutoff, now, 0.25);

    this.droneGain.gain.setTargetAtTime(this.playing ? 0.24 : 0.14, now, 0.3);
    this.padGain.gain.setTargetAtTime(
      this.playing ? 0.055 + this.intensity * 0.07 + (this.surgeActive ? 0.05 : 0) : 0.045,
      now,
      0.4
    );
    this.rainGain.gain.setTargetAtTime(this.playing ? 0.12 : 0.08, now, 0.35);

    // Subtle ominous rumble pulse when shadowy curse entity creeps close
    if (this.playing && this.threatProximity > 0.45 && now - this.lastRumbleTime > 1.35) {
      this.lastRumbleTime = now;
      this.playThreatRumble(this.threatProximity);
    }
  }

  public dispose(): void {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  // ---------------------------------------------------------------------------
  // SFX Methods
  // ---------------------------------------------------------------------------

  public playFootstep(speedRatio: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // Wet cobblestone splash burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950 + Math.random() * 550 + speedRatio * 300;
    filter.Q.value = 2.4;

    const gain = this.ctx.createGain();
    const vol = 0.075 + speedRatio * 0.035;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);

    src.start(now, Math.random() * 1.2, 0.08);

    // Tiny low stone heel tap
    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(115 + Math.random() * 25, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.045);

    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.06, now);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    thud.connect(thudGain);
    thudGain.connect(this.sfxGain);
    thud.start(now);
    thud.stop(now + 0.055);
  }

  public playEnergyPickup(streak: number): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const idx = Math.min(CHIME_SCALE_HZ.length - 1, Math.max(0, streak % CHIME_SCALE_HZ.length));
    const baseHz = CHIME_SCALE_HZ[idx] * (streak >= CHIME_SCALE_HZ.length ? 1.122 : 1);

    // Crystalline bell + harmonic overtone
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseHz, now);
    osc1.frequency.exponentialRampToValueAtTime(baseHz * 1.015, now + 0.18);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseHz * 2, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    const gain2 = this.ctx.createGain();
    gain2.gain.setValueAtTime(0.0001, now);
    gain2.gain.linearRampToValueAtTime(0.055, now + 0.008);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc1.connect(gain);
    osc2.connect(gain2);
    gain.connect(this.sfxGain);
    gain2.connect(this.sfxGain);
    if (this.reverbSend) {
      gain.connect(this.reverbSend);
    }

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.3);
    osc2.stop(now + 0.18);
  }

  public playLaneSwitch(direction: -1 | 1): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(direction > 0 ? 480 : 880, now);
    filter.frequency.exponentialRampToValueAtTime(direction > 0 ? 1450 : 420, now + 0.11);
    filter.Q.value = 2.0;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.15, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    src.connect(filter);
    filter.connect(gain);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(direction * 0.45, now);
      gain.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      gain.connect(this.sfxGain);
    }

    src.start(now, Math.random(), 0.15);
  }

  public playJump(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.16);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.21);

    // Subtle cloak whoosh
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.exponentialRampToValueAtTime(1800, now + 0.16);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.11, now + 0.03);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.sfxGain);
      src.start(now, Math.random(), 0.2);
    }
  }

  public playSlide(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1500, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.34);
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now, Math.random(), 0.38);
  }

  public playPowerUp(kind: PowerUpKind): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes =
      kind === 'shield'
        ? [392.0, 493.88, 587.33, 783.99]
        : kind === 'magnet'
          ? [329.63, 440.0, 587.33, 659.25]
          : [440.0, 554.37, 659.25, 880.0];

    notes.forEach((hz, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);

      osc.connect(gain);
      gain.connect(this.sfxGain);
      if (this.reverbSend) gain.connect(this.reverbSend);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }

  public playSurgeActivate(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Sub boom
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.55);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.32, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);

    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.65);

    // Rising violet curse chord shimmer
    [293.66, 440.0, 587.33, 880.0].forEach((hz, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz * 0.75, now + idx * 0.03);
      osc.frequency.exponentialRampToValueAtTime(hz * 1.5, now + 0.45);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(600, now);
      filter.frequency.exponentialRampToValueAtTime(3400, now + 0.45);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.07, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);

      osc.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      if (this.reverbSend) g.connect(this.reverbSend);
      osc.start(now + idx * 0.03);
      osc.stop(now + 0.7);
    });
  }

  public playThreatRumble(proximity: number): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(44 + proximity * 14, now);
    osc.frequency.linearRampToValueAtTime(36, now + 0.65);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 110 + proximity * 90;

    const gain = this.ctx.createGain();
    const peak = 0.06 + proximity * 0.14;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  public playStumble(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(130, now);
    thud.frequency.exponentialRampToValueAtTime(42, now + 0.22);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

    thud.connect(gain);
    gain.connect(this.sfxGain);
    thud.start(now);
    thud.stop(now + 0.26);

    this.playThreatRumble(0.95);
  }

  public playCollision(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Deep impact slam
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.45);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + 0.45);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.38, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    if (this.reverbSend) gain.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + 0.55);

    // Debris crunch burst
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const nFilter = this.ctx.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.setValueAtTime(750, now);
      nFilter.Q.value = 0.8;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.28, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      src.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(this.sfxGain);
      src.start(now, 0, 0.4);
    }
  }

  public playUiTap(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.055);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playEquipSkin(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [440, 659.25].forEach((hz, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.05;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      if (this.reverbSend) gain.connect(this.reverbSend);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  public playPurchaseSuccess(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Arcane royal unlock fanfare (D minor -> resonant fifth + bright octave shimmer)
    const notes = [293.66, 440.0, 587.33, 698.46, 880.0, 1174.66];
    notes.forEach((hz, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(hz, t);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);

      osc.connect(gain);
      gain.connect(this.sfxGain);
      if (this.reverbSend) gain.connect(this.reverbSend);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  public playInsufficientFunds(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [175, 130].forEach((hz, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.08;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz, t);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.12);
    });
  }

  // ---------------------------------------------------------------------------
  // Internal Graph & Adaptive Symphony Sequencer
  // ---------------------------------------------------------------------------

  private buildMixerGraph(): void {
    if (!this.ctx) return;

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.18;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0.0001 : 0.85;

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.72;

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.92;

    // Alley stone reverb convolver
    this.reverbNode = this.ctx.createConvolver();
    this.reverbNode.buffer = this.createAlleyImpulseResponse(1.65, 2.8);
    this.reverbSend = this.ctx.createGain();
    this.reverbSend.gain.value = 0.34;

    this.musicGain.connect(compressor);
    this.sfxGain.connect(compressor);
    this.reverbSend.connect(this.reverbNode);
    this.reverbNode.connect(compressor);

    compressor.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // Pre-generate shared noise buffer (3 seconds)
    this.noiseBuffer = this.createNoiseBuffer(3.0);
  }

  private startAmbientLayers(): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;

    // Layer 1: Wet Alley Rain Ambience
    const rainSource = this.ctx.createBufferSource();
    rainSource.buffer = this.noiseBuffer;
    rainSource.loop = true;

    const rainHighpass = this.ctx.createBiquadFilter();
    rainHighpass.type = 'highpass';
    rainHighpass.frequency.value = 1100;

    const rainLowpass = this.ctx.createBiquadFilter();
    rainLowpass.type = 'lowpass';
    rainLowpass.frequency.value = 4600;

    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0.08;

    rainSource.connect(rainHighpass);
    rainHighpass.connect(rainLowpass);
    rainLowpass.connect(this.rainGain);
    this.rainGain.connect(this.musicGain);
    rainSource.start();

    // Layer 2: Deep Dark Drone (D1 + A1 + D2 detuned)
    this.droneFilter = this.ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 160;
    this.droneFilter.Q.value = 2.2;

    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0.14;

    const droneFreqs = [36.71, 55.0, 73.42, 73.85];
    droneFreqs.forEach((hz, idx) => {
      if (!this.ctx || !this.droneFilter) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'sawtooth';
      osc.frequency.value = hz;
      const subG = this.ctx.createGain();
      subG.gain.value = idx === 0 ? 0.5 : 0.18;
      osc.connect(subG);
      subG.connect(this.droneFilter);
      osc.start();
    });

    // Slow LFO breathing on drone filter
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.09;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 45;
    lfo.connect(lfoGain);
    lfoGain.connect(this.droneFilter.frequency);
    lfo.start();

    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.musicGain);

    // Layer 3: Eerie String / Pad Swell Choir
    const padFilter = this.ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 820;

    this.padGain = this.ctx.createGain();
    this.padGain.gain.value = 0.045;

    const initialChord = PAD_CHORDS_HZ[0];
    this.padOscs = initialChord.map((hz, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = i % 2 === 0 ? 'triangle' : 'sawtooth';
      osc.frequency.value = hz;
      osc.detune.value = (i - 1.5) * 6;
      const voiceG = this.ctx!.createGain();
      voiceG.gain.value = 0.22;
      osc.connect(voiceG);
      voiceG.connect(padFilter);
      osc.start();
      return osc;
    });

    padFilter.connect(this.padGain);
    this.padGain.connect(this.musicGain);
    if (this.reverbSend) {
      this.padGain.connect(this.reverbSend);
    }
  }

  private startSequencer(): void {
    if (!this.ctx) return;
    this.nextStepTime = this.ctx.currentTime + 0.08;
    this.schedulerId = window.setInterval(() => this.scheduleLoop(), 45);
  }

  private scheduleLoop(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;

    // Adaptive BPM scales smoothly with runner speed & Curse Surge
    const bpm = 98 + this.intensity * 44 + (this.surgeActive ? 14 : 0);
    const sixteenthSec = 60 / bpm / 4;

    while (this.nextStepTime < this.ctx.currentTime + 0.14) {
      this.triggerStep(this.currentStep, this.nextStepTime);
      this.nextStepTime += sixteenthSec;
      this.currentStep = (this.currentStep + 1) % 32;
    }
  }

  private triggerStep(step: number, time: number): void {
    if (!this.ctx || !this.musicGain) return;

    // Shift eerie string pad harmony every 2 bars (32 sixteenths)
    if (step === 0) {
      this.chordIndex = (this.chordIndex + 1) % PAD_CHORDS_HZ.length;
      const chord = PAD_CHORDS_HZ[this.chordIndex];
      this.padOscs.forEach((osc, i) => {
        osc.frequency.setTargetAtTime(chord[i % chord.length], time, 0.55);
      });
    }

    if (!this.playing) return;

    const barStep = step % 16;

    // Dark pulse kick (steps 0, 6, 8, 14)
    if (barStep === 0 || barStep === 8 || (this.intensity > 0.25 && (barStep === 6 || barStep === 14))) {
      this.scheduleKick(time, barStep === 0 ? 0.24 : 0.16);
    }

    // Metallic noir rim/percussion on beats 4 & 12 when speed rises
    if (this.intensity > 0.18 && (barStep === 4 || barStep === 12)) {
      this.scheduleAlleyPerc(time, 0.06 + this.intensity * 0.08);
    }

    // Driving dark bass ostinato on 8th notes
    if (barStep % 2 === 0 && (this.intensity > 0.1 || this.surgeActive)) {
      const note = BASS_OSTINATO_HZ[(barStep / 2) % BASS_OSTINATO_HZ.length];
      this.scheduleBassPulse(time, note, 0.09 + this.intensity * 0.1);
    }

    // Shimmering Curse Surge harmonic arpeggio layer
    if (this.surgeActive || this.intensity > 0.65) {
      const note = SURGE_ARP_HZ[barStep % SURGE_ARP_HZ.length];
      const vol = this.surgeActive ? 0.075 : (this.intensity - 0.65) * 0.09;
      if (vol > 0.005) {
        this.scheduleSurgeArp(time, note * (this.surgeActive ? 1.5 : 1), vol);
      }
    }
  }

  private scheduleKick(time: number, level: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, time);
    osc.frequency.exponentialRampToValueAtTime(36, time + 0.13);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.19);

    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.21);
  }

  private scheduleAlleyPerc(time: number, level: number): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2600;
    filter.Q.value = 3.5;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.075);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    if (this.reverbSend) gain.connect(this.reverbSend);
    src.start(time, Math.random(), 0.09);
  }

  private scheduleBassPulse(time: number, freq: number, level: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(this.surgeActive ? 780 : 320 + this.intensity * 300, time);
    filter.frequency.exponentialRampToValueAtTime(110, time + 0.16);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  private scheduleSurgeArp(time: number, freq: number, level: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);

    osc.connect(gain);
    gain.connect(this.musicGain);
    if (this.reverbSend) gain.connect(this.reverbSend);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  private createNoiseBuffer(seconds: number): AudioBuffer {
    const sampleRate = this.ctx!.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx!.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      // Softened pink-ish noise so rain sounds silky, not harsh
      data[i] = (lastOut + 0.18 * white) / 1.18;
      lastOut = data[i];
    }
    return buffer;
  }

  private createAlleyImpulseResponse(duration: number, decay: number): AudioBuffer {
    const sampleRate = this.ctx!.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const impulse = this.ctx!.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const channelData = impulse.getChannelData(ch);
      for (let i = 0; i < length; i += 1) {
        const env = Math.pow(1 - i / length, decay);
        channelData[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }
}
