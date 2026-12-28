// All sound is synthesised with WebAudio — no audio files, no network.
// The sheet has a voice: granite rumbling on pebbled ice, the broom's hiss
// when sweeping, the clean clack of a take-out, and a low club-room chime
// when an end is scored. Everything is created lazily on the first user
// gesture so the browser's autoplay rules are respected.

export class RinkAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.slideGain = null;
    this.sweepGain = null;
  }

  ensure() {
    if (this.ctx || typeof window === 'undefined') return;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(this.ctx.destination);
    this.slideGain = this.makeNoiseLoop(420, 0.9);
    this.sweepGain = this.makeNoiseLoop(2400, 0.6);
  }

  makeNoiseLoop(filterFreq, q) {
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28; // brown-ish rumble, not static
      data[i] = last * 1.8;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    return gain;
  }

  // Called every frame while a stone travels: speed drives the rumble,
  // sweeping adds the broom hiss on top.
  setSlide(speed, sweeping) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const slide = this.muted ? 0 : Math.min(0.34, speed * 0.055);
    this.slideGain.gain.setTargetAtTime(slide, t, 0.08);
    const hiss = this.muted || !sweeping ? 0 : 0.16;
    this.sweepGain.gain.setTargetAtTime(hiss, t, 0.05);
  }

  clack(impact) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const strength = Math.min(1, impact / 4);
    // Granite: a short filtered knock with a bright edge.
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1150 + strength * 500, t);
    osc.frequency.exponentialRampToValueAtTime(320, t + 0.09);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5 * strength + 0.05, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  release() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  chime(points) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const notes = points > 0 ? [523.25, 659.25, 783.99] : [392, 329.63];
    notes.forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.14;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.75);
    });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.setSlide(0, false);
    return this.muted;
  }
}
