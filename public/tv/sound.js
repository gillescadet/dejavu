// Every sound is synthesised here: no files to load and nothing to license.
const note = (semitones) => 440 * 2 ** (semitones / 12); // relative to A4
const C = -9; // C4

// A light music-box loop for the guessing: root and pattern per bar, in semitones from C4.
const BARS = [
  { bass: -12, tune: [0, 7, 12, 7, 16, 12, 7, 12] },
  { bass: -15, tune: [0, 9, 12, 9, 16, 12, 9, 4] },
  { bass: -19, tune: [5, 9, 12, 9, 17, 12, 9, 12] },
  { bass: -17, tune: [7, 11, 14, 11, 17, 14, 11, 7] },
];

export class Sound {
  #context = null;
  #effects;
  #music;
  #noise;
  #beat = 0;
  #nextBeat = 0;
  #tempo = 104;
  #musicOn = false;
  #voice = null;

  // Browsers allow sound only after a click, so nothing exists before this.
  unlock() {
    if (this.#context) return;
    const context = new AudioContext();
    this.#context = context;
    const master = context.createDynamicsCompressor();
    master.connect(context.destination);
    this.#effects = new GainNode(context, { gain: 0.5 });
    this.#music = new GainNode(context, { gain: 0 });
    this.#effects.connect(master);
    this.#music.connect(master);
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    this.#noise = buffer;
    setInterval(() => this.#schedule(), 60);
  }

  // Level 0 to 3 follows the pictures: each one plays a little faster.
  play(level) {
    this.#tempo = 104 + level * 10;
    if (!this.#context || this.#musicOn) return;
    this.#musicOn = true;
    this.#nextBeat = this.#context.currentTime + 0.1;
    this.#beat = 0;
    this.#level();
  }

  stop() {
    this.#musicOn = false;
    this.#level();
  }

  // Plays the host's recording and lowers the music under it. Resolves when it is over.
  async say(url) {
    if (!this.#context) return;
    this.hush();
    const audio = new Audio(url);
    this.#voice = audio;
    this.#level();
    try {
      await audio.play();
      await new Promise((resolve) => { audio.onended = resolve; audio.onpause = resolve; audio.onerror = resolve; });
    } finally {
      if (this.#voice === audio) this.#voice = null;
      this.#level();
    }
  }

  hush() {
    this.#voice?.pause();
  }

  pop() {
    this.#hiss({ length: 0.09, gain: 1.1, type: 'bandpass', from: 1800, to: 500 });
    this.#tone({ from: 420, to: 90, length: 0.1, gain: 0.8 });
  }

  join() {
    [0, 4, 7].forEach((step, i) => this.#tone({ from: note(C + 12 + step), at: i * 0.07, length: 0.22, gain: 0.35, type: 'triangle' }));
  }

  // A balloon turns out to be right: a bright ping, higher for each one.
  found(index = 0) {
    [0, 7, 12].forEach((step, i) => this.#tone({ from: note(C + 12 + Math.min(index, 8) * 2 + step), at: i * 0.06, length: 0.4, gain: 0.3, type: 'triangle' }));
    this.#hiss({ length: 0.5, gain: 0.12, type: 'highpass', from: 6000, to: 9000 });
  }

  prize() {
    [[0, 7], [0.1, 7], [0.2, 9], [0.32, 12], [0.44, 16]].forEach(([at, step]) => this.#tone({ from: note(C + 12 + step), at, length: 0.22, gain: 0.28, type: 'square', soft: true }));
  }

  inflate() {
    this.#tone({ from: 180, to: 620, length: 0.35, gain: 0.35, type: 'triangle' });
    this.#hiss({ length: 0.35, gain: 0.18, from: 600, to: 2600 });
  }

  picture() {
    this.#hiss({ length: 0.45, gain: 0.35, from: 300, to: 3200 });
    [12, 19, 24].forEach((step, i) => this.#tone({ from: note(C + step), at: 0.12 + i * 0.06, length: 0.5, gain: 0.25, type: 'triangle' }));
  }

  tick() {
    this.#tone({ from: 1250, length: 0.04, gain: 0.3, type: 'square' });
  }

  slam() {
    this.#tone({ from: 160, to: 45, length: 0.35, gain: 1 });
    this.#hiss({ length: 0.2, gain: 0.5, from: 900, to: 200 });
  }

  sabotage() {
    this.#tone({ from: 700, to: 110, length: 0.6, gain: 0.35, type: 'sawtooth' });
  }

  drumroll(seconds) {
    for (let at = 0; at < seconds; at += 0.045) this.#hiss({ at, length: 0.05, gain: 0.12 + 0.4 * (at / seconds), from: 260, to: 180 });
  }

  fanfare() {
    const tune = [[0, 0], [0.13, 0], [0.26, 0], [0.39, 4], [0.65, 0], [0.78, 7], [1.04, 12]];
    for (const [at, step] of tune) {
      const length = at > 1 ? 1.3 : 0.24;
      for (const voice of [0, 4, 7]) this.#tone({ from: note(C + step + voice), at, length, gain: 0.16, type: 'sawtooth', soft: true });
    }
    this.#hiss({ at: 1.04, length: 1.2, gain: 0.35, type: 'highpass', from: 5000, to: 5000 });
  }

  nobody() {
    [[0, 2], [0.32, 1], [0.64, 0], [0.96, -1]].forEach(([at, step], i) => {
      this.#tone({ from: note(C - 5 + step), to: i === 3 ? note(C - 7.5) : undefined, at, length: i === 3 ? 1 : 0.28, gain: 0.3, type: 'sawtooth', soft: true });
    });
  }

  leaderboard() {
    [0, 2, 4, 7, 9, 12, 14, 16].forEach((step, i) => this.#tone({ from: note(C + 12 + step), at: 0.4 + i * 0.11, length: 0.2, gain: 0.2, type: 'triangle' }));
  }

  #level() {
    if (!this.#context) return;
    const target = this.#musicOn ? (this.#voice ? 0.1 : 0.3) : 0;
    this.#music.gain.setTargetAtTime(target, this.#context.currentTime, 0.15);
  }

  #schedule() {
    if (!this.#musicOn) return;
    while (this.#nextBeat < this.#context.currentTime + 0.2) {
      const at = this.#nextBeat - this.#context.currentTime;
      const { bass, tune } = BARS[Math.floor(this.#beat / 8) % BARS.length];
      const step = this.#beat % 8;
      this.#tone({ from: note(C + 12 + tune[step]), at, length: 0.28, gain: 0.3, type: 'triangle', to: undefined, bus: this.#music });
      if (step % 4 === 0) this.#tone({ from: note(C + bass), at, length: 0.35, gain: 0.7, bus: this.#music });
      if (step % 2 === 1) this.#hiss({ at, length: 0.03, gain: 0.18, type: 'highpass', from: 7000, to: 7000, bus: this.#music });
      this.#nextBeat += 30 / this.#tempo;
      this.#beat += 1;
    }
  }

  #tone({ from, to = from, at = 0, length, gain, type = 'sine', soft = false, bus = this.#effects }) {
    if (!this.#context) return;
    const start = Math.max(this.#context.currentTime, this.#context.currentTime + at);
    const oscillator = new OscillatorNode(this.#context, { type, frequency: from });
    oscillator.frequency.exponentialRampToValueAtTime(to, start + length);
    this.#shape(oscillator, start, length, gain, soft && new BiquadFilterNode(this.#context, { type: 'lowpass', frequency: 1900 }), bus);
  }

  #hiss({ at = 0, length, gain, type = 'bandpass', from, to, bus = this.#effects }) {
    if (!this.#context) return;
    const start = Math.max(this.#context.currentTime, this.#context.currentTime + at);
    const source = new AudioBufferSourceNode(this.#context, { buffer: this.#noise, loop: true });
    const filter = new BiquadFilterNode(this.#context, { type, frequency: from, Q: 0.8 });
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + length);
    this.#shape(source, start, length, gain, filter, bus);
  }

  #shape(source, start, length, gain, filter, bus) {
    const envelope = new GainNode(this.#context, { gain: 0 });
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(gain, start + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + length);
    (filter ? source.connect(filter) : source).connect(envelope).connect(bus);
    source.start(start);
    source.stop(start + length + 0.05);
  }
}
