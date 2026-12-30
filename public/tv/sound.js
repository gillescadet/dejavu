// Every sound is synthesised here: no files to load and nothing to license.
const note = (semitones) => 440 * 2 ** ((semitones - 9) / 12); // relative to middle C
const SHORT = 0.012;
const LIPS_PER_SECOND = 50;

// Each mood of the evening has its own music, written as sixteen steps per bar. `chords` are one
// per bar, in semitones from C; `tune` picks notes of the chord, '.' is a silence. Drums: x is a hit.
const MINOR = [0, 3, 7, 10, 12, 15, 19, 22];
const MAJOR = [0, 4, 7, 11, 12, 16, 19, 23];
const MOODS = {
  // The lobby and the leaderboard: warm, slow, a little dreamy.
  float: { gain: 0.6, tempo: 92, chords: [[-3, MINOR], [-7, MAJOR], [0, MAJOR], [-5, MAJOR]], tune: '0.2.4.5.4.2.4.2.', lead: 'pluck', pad: 0.5, bass: 'x.....x...x.....', kick: '', hat: '..x...x...x...x.', clap: '' },
  // Looking at a painting. It gets faster and fuller with each picture.
  guess: { tempo: 108, chords: [[-3, MINOR], [-3, MINOR], [-7, MAJOR], [-5, MAJOR]], tune: '0.4.2.4.0.4.5.4.', lead: 'pluck', pad: 0.3, bass: 'x...x...x...x.x.', kick: 'x.......x.......', hat: '..x...x...x...x.', clap: '' },
  // "Who said that?": on tiptoe.
  sneak: { tempo: 100, chords: [[-3, MINOR], [-4, MAJOR], [-3, MINOR], [-5, MAJOR]], tune: '0..2..4...3..2..', lead: 'pizz', pad: 0.18, bass: 'x.....x.x.......', kick: '', hat: '....x.......x...', clap: '' },
  // A fight, or four answers and little time.
  fight: { tempo: 142, chords: [[-3, MINOR], [-3, MINOR], [-1, MAJOR], [-5, MAJOR]], tune: '0.0.4.0.0.5.4.2.', lead: 'saw', pad: 0.2, bass: 'x.xxx.xxx.xxx.xx', kick: 'x...x...x...x...', hat: '..x...x...x...xx', clap: '....x.......x...' },
  // The map of the world: a trip.
  travel: { tempo: 116, chords: [[0, MAJOR], [-3, MINOR], [-7, MAJOR], [-5, MAJOR]], tune: '4.2.0.2.4.5.7.5.', lead: 'bell', pad: 0.35, bass: 'x..x..x.x..x..x.', kick: 'x.....x.x.......', hat: 'x.x.x.x.x.x.x.x.', clap: '....x.......x...' },
  // The Great Race.
  race: { tempo: 160, chords: [[-3, MINOR], [-7, MAJOR], [0, MAJOR], [-5, MAJOR]], tune: '0.2.4.5.7.5.4.2.', lead: 'saw', pad: 0.3, bass: 'x.x.x.x.x.x.x.x.', kick: 'x...x...x...x...', hat: '..x...x...x...x.', clap: '....x.......x...' },
  // Midnight, the winners.
  party: { tempo: 126, chords: [[0, MAJOR], [-5, MAJOR], [-3, MINOR], [-7, MAJOR]], tune: '7.5.4.5.7.7.5.4.', lead: 'bell', pad: 0.45, bass: 'x..x..x.x..x..x.', kick: 'x...x...x...x...', hat: '..x...x...x...x.', clap: '....x.......x...' },
};

export class Sound {
  #context = null;
  #effects;
  #music;
  #echo; // a large room, for whatever should sound far away
  #noise;
  #step = 0;
  #nextStep = 0;
  #mood = null;
  #level = 0; // 0 to 3, how far the round has gone
  #voice = null;
  #lips = null; // how loud the voice is, moment after moment
  #lastBurst = 0;
  #wanted = true;

  // Browsers allow sound only after a click, so nothing exists before this.
  unlock() {
    if (this.#context) return;
    const context = new AudioContext();
    this.#context = context;
    const master = new DynamicsCompressorNode(context, { threshold: -14, ratio: 5 });
    master.connect(context.destination);
    this.#effects = new GainNode(context, { gain: 0.5 });
    this.#music = new GainNode(context, { gain: 0 });
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    this.#noise = buffer;
    // The echo of a hall is noise that dies away.
    const hall = context.createBuffer(2, context.sampleRate * 2.6, context.sampleRate);
    for (const channel of [0, 1]) {
      const wave = hall.getChannelData(channel);
      for (let i = 0; i < wave.length; i += 1) wave[i] = (Math.random() * 2 - 1) * (1 - i / wave.length) ** 3.2;
    }
    this.#echo = new ConvolverNode(context, { buffer: hall });
    this.#effects.connect(master);
    this.#music.connect(master);
    this.#echo.connect(new GainNode(context, { gain: 0.32 })).connect(master);
    this.#music.connect(new GainNode(context, { gain: 0.35 })).connect(this.#echo);
    setInterval(() => this.#schedule(), 50);
  }

  // The music of a moment. `level` from 0 to 3 makes it more pressing.
  play(mood, level = 0) {
    this.#level = level;
    if (!this.#context || this.#mood === mood) return;
    this.#mood = mood;
    this.#step = 0;
    this.#nextStep = this.#context.currentTime + 0.12;
    this.#volume();
  }

  // Some would rather talk.
  get withMusic() { return this.#wanted; }
  set withMusic(value) { this.#wanted = value; this.#volume(); }

  stop() {
    this.#mood = null;
    this.#volume();
  }

  // Plays the host's recording and lowers the music under it. Resolves when it is over.
  async say(url) {
    if (!this.#context) return;
    this.hush();
    const audio = new Audio(url);
    this.#voice = audio;
    this.#lips = null;
    this.#read(url).then((lips) => { if (this.#voice === audio) this.#lips = lips; }, () => {}); // without it the mouth improvises
    this.#volume();
    try {
      await audio.play();
      await new Promise((resolve) => { audio.onended = resolve; audio.onpause = resolve; audio.onerror = resolve; });
    } finally {
      if (this.#voice === audio) this.#voice = null;
      this.#volume();
    }
  }

  hush() {
    this.#voice?.pause();
  }

  // How much of the line has been said, from 0 to 1.
  heard() {
    if (!this.#voice) return 1;
    return this.#voice.duration ? this.#voice.currentTime / this.#voice.duration : 0;
  }

  // What the host's mouth needs, right now: `loud` opens it, `hiss` (s, f, i) makes it wide and flat.
  speech() {
    const voice = this.#voice;
    if (!voice || voice.paused || !voice.currentTime) return { loud: 0, hiss: 0 };
    if (!this.#lips) return { loud: 0.4 + 0.4 * Math.sin(voice.currentTime * 17) * Math.sin(voice.currentTime * 5), hiss: 0 };
    return this.#lips[Math.floor((voice.currentTime + 0.03) * LIPS_PER_SECOND)] ?? { loud: 0, hiss: 0 };
  }

  // Measured from the recording itself, apart from its playing: whatever goes wrong here, the voice is heard.
  async #read(url) {
    const recording = await this.#context.decodeAudioData(await (await fetch(url)).arrayBuffer());
    const samples = recording.getChannelData(0);
    const size = Math.floor(recording.sampleRate / LIPS_PER_SECOND);
    const lips = [];
    for (let start = 0; start + size <= samples.length; start += size) {
      let power = 0;
      let turns = 0;
      for (let i = start + 1; i < start + size; i += 1) {
        power += samples[i] ** 2;
        if (samples[i] * samples[i - 1] < 0) turns += 1;
      }
      lips.push({ loud: Math.sqrt(power / size), hiss: Math.min(1, Math.max(0, (turns * LIPS_PER_SECOND - 2500) / 5000)) });
    }
    const strong = [...lips].map(({ loud }) => loud).sort((a, b) => a - b)[Math.floor(lips.length * 0.93)] || 1;
    for (const one of lips) one.loud = Math.min(1, Math.max(0, one.loud / strong - 0.08) ** 0.8);
    return lips;
  }

  // ---- Little sounds

  pop() {
    this.#hiss({ length: 0.09, gain: 1.1, from: 1800, to: 500 });
    this.#tone({ from: 420, to: 90, length: 0.1, gain: 0.8 });
  }

  join() {
    [0, 4, 7].forEach((step, i) => this.#tone({ from: note(12 + step), at: i * 0.07, length: 0.3, gain: 0.3, type: 'triangle', far: true }));
  }

  // A balloon turns out to be right: a bright ping, higher for each one.
  found(index = 0) {
    [0, 7, 12].forEach((step, i) => this.#tone({ from: note(12 + Math.min(index, 8) * 2 + step), at: i * 0.06, length: 0.5, gain: 0.3, type: 'triangle', far: true }));
    this.#hiss({ length: 0.5, gain: 0.12, type: 'highpass', from: 6000, to: 9000 });
  }

  prize() {
    [[0, 7], [0.1, 7], [0.2, 9], [0.32, 12], [0.44, 16]].forEach(([at, step]) => this.#tone({ from: note(12 + step), at, length: 0.22, gain: 0.28, type: 'square', soft: true, far: true }));
  }

  inflate() {
    this.#tone({ from: 180, to: 620, length: 0.35, gain: 0.35, type: 'triangle' });
    this.#hiss({ length: 0.35, gain: 0.18, from: 600, to: 2600 });
  }

  picture() {
    this.#hiss({ length: 0.6, gain: 0.35, from: 300, to: 4200 });
    [12, 19, 24, 28].forEach((step, i) => this.#tone({ from: note(step), at: 0.12 + i * 0.06, length: 0.7, gain: 0.2, type: 'triangle', far: true }));
  }

  tick(high = false) {
    this.#tone({ from: high ? 1900 : 1250, length: 0.04, gain: 0.3, type: 'square' });
  }

  slam() {
    this.#tone({ from: 160, to: 45, length: 0.4, gain: 1, far: true });
    this.#hiss({ length: 0.2, gain: 0.5, from: 900, to: 200 });
  }

  sabotage() {
    this.#tone({ from: 700, to: 110, length: 0.6, gain: 0.35, type: 'sawtooth', soft: true });
  }

  drumroll(seconds) {
    for (let at = 0; at < seconds; at += 0.045) this.#hiss({ at, length: 0.05, gain: 0.12 + 0.4 * (at / seconds), from: 260, to: 180 });
  }

  fanfare() {
    const tune = [[0, 0], [0.13, 0], [0.26, 0], [0.39, 4], [0.65, 0], [0.78, 7], [1.04, 12]];
    for (const [at, step] of tune) {
      const length = at > 1 ? 1.5 : 0.24;
      for (const voice of [0, 4, 7]) this.#tone({ from: note(step + voice), at, length, gain: 0.15, type: 'sawtooth', soft: true, far: true });
    }
    this.#hiss({ at: 1.04, length: 1.4, gain: 0.35, type: 'highpass', from: 5000, to: 5000 });
  }

  nobody() {
    [[0, 2], [0.32, 1], [0.64, 0], [0.96, -1]].forEach(([at, step], i) => {
      this.#tone({ from: note(step - 5), to: i === 3 ? note(-7.5) : undefined, at, length: i === 3 ? 1 : 0.28, gain: 0.3, type: 'sawtooth', soft: true });
    });
  }

  leaderboard() {
    [0, 2, 4, 7, 9, 12, 14, 16].forEach((step, i) => this.#tone({ from: note(12 + step), at: 0.4 + i * 0.11, length: 0.3, gain: 0.18, type: 'triangle', far: true }));
  }

  // ---- Space

  // Leaving for another planet: a deep engine, and air rushing past.
  warp(seconds = 2.2) {
    this.#tone({ from: 42, to: 150, length: seconds, gain: 0.55, type: 'sawtooth', soft: true, rise: seconds * 0.6 });
    this.#hiss({ length: seconds, gain: 0.55, from: 240, to: 3800, rise: seconds * 0.62, far: true });
    this.#tone({ from: 300, to: 1500, length: seconds, gain: 0.07, type: 'triangle', rise: seconds * 0.7, far: true });
  }

  arrive() {
    this.#tone({ from: 90, to: 40, length: 0.9, gain: 0.8, far: true });
    [0, 7, 12, 16].forEach((step, i) => this.#tone({ from: note(step), at: i * 0.03, length: 1.4, gain: 0.13, type: 'triangle', far: true }));
  }

  // The ring stops on a card.
  land() {
    this.slam();
    [0, 4, 7, 12].forEach((step, i) => this.#tone({ from: note(12 + step), at: 0.04 + i * 0.05, length: 0.9, gain: 0.24, type: 'square', soft: true, far: true }));
    this.#hiss({ length: 0.9, gain: 0.25, type: 'highpass', from: 5000, to: 8000, far: true });
  }

  rocket() {
    this.#tone({ from: 500, to: 1500, length: 0.7, gain: 0.1, type: 'sine', far: true });
    this.#hiss({ length: 0.7, gain: 0.1, from: 900, to: 2400 });
  }

  // A firework. A sky full of them must not become a wall of noise.
  burst(size = 1) {
    if (!this.#context || this.#context.currentTime - this.#lastBurst < 0.07) return;
    this.#lastBurst = this.#context.currentTime;
    const pitch = 0.8 + Math.random() * 0.5;
    this.#tone({ from: 130 * pitch, to: 38, length: 0.5, gain: 0.6 * size, far: true });
    this.#hiss({ length: 0.5, gain: 0.45 * size, type: 'lowpass', from: 2400 * pitch, to: 160, far: true });
    for (let i = 0; i < 9; i += 1) this.#hiss({ at: 0.35 + Math.random() * 0.8, length: 0.03, gain: 0.16, type: 'highpass', from: 4000 + Math.random() * 4000, to: 5000, far: true });
  }

  // The last ten seconds of the year.
  second(left) {
    this.#tone({ from: note(left <= 3 ? 12 : 0), length: 0.35, gain: 0.5, type: 'square', soft: true, far: true });
    this.#tone({ from: 70, to: 45, length: 0.3, gain: 0.8 });
  }

  bell() {
    for (const [ratio, gain] of [[1, 0.5], [2.01, 0.3], [2.99, 0.2], [4.2, 0.12], [5.43, 0.08]]) this.#tone({ from: note(-12) * ratio, length: 4 / ratio ** 0.4, gain, far: true });
  }

  bump() {
    this.#tone({ from: 210, to: 70, length: 0.16, gain: 0.7 });
  }

  // ---- The band

  #volume() {
    if (!this.#context) return;
    const target = this.#mood && this.#wanted ? (this.#voice ? 0.1 : 0.34) * (MOODS[this.#mood].gain ?? 1) : 0;
    this.#music.gain.setTargetAtTime(target, this.#context.currentTime, 0.18);
  }

  #schedule() {
    const mood = MOODS[this.#mood];
    if (!mood || this.#context.state !== 'running') return;
    // After a pause of the machine, start again from now instead of playing everything that was missed.
    if (this.#nextStep < this.#context.currentTime - 0.3) this.#nextStep = this.#context.currentTime + 0.05;
    while (this.#nextStep < this.#context.currentTime + 0.22) {
      this.#bar(mood, this.#step, this.#nextStep - this.#context.currentTime);
      this.#nextStep += 15 / (mood.tempo + this.#level * 7);
      this.#step += 1;
    }
  }

  #bar(mood, count, at) {
    const step = count % 16;
    const bar = Math.floor(count / 16);
    const [root, scale] = mood.chords[bar % mood.chords.length];
    const bus = this.#music;
    const beat = 15 / (mood.tempo + this.#level * 7);
    if (step === 0 && mood.pad) {
      for (const degree of [0, 1, 2, 3]) {
        for (const drift of [-4, 4]) this.#tone({ from: note(root + scale[degree]), at, length: beat * 17, gain: 0.05 * mood.pad * 2, type: 'sawtooth', cut: 900 + this.#level * 260, rise: beat * 4, detune: drift, bus });
      }
    }
    if (mood.bass[step] === 'x') this.#tone({ from: note(root - 24 + (step === 14 ? 7 : 0)), at, length: beat * 1.8, gain: 0.42, type: 'sawtooth', cut: 420, bus });
    const degree = mood.tune[(step + (bar % 2) * 2) % 16];
    if (degree !== '.' && !(this.#level === 0 && bar % 4 === 3 && step > 8)) {
      const pitch = note(root + scale[Number(degree)] + 12);
      if (mood.lead === 'pluck') this.#tone({ from: pitch, at, length: 0.3, gain: 0.2, type: 'triangle', bus });
      if (mood.lead === 'pizz') this.#tone({ from: pitch / 2, at, length: 0.13, gain: 0.42, type: 'triangle', bus });
      if (mood.lead === 'saw') this.#tone({ from: pitch, at, length: 0.16, gain: 0.12, type: 'sawtooth', cut: 2600, bus });
      if (mood.lead === 'bell') { this.#tone({ from: pitch, at, length: 0.5, gain: 0.16, bus }); this.#tone({ from: pitch * 3, at, length: 0.2, gain: 0.05, bus }); }
    }
    // The drums come in with the second picture of a round.
    const kick = mood.kick[step] === 'x' || (this.#level >= 2 && step % 4 === 0);
    if (kick) this.#tone({ from: 135, to: 42, at, length: 0.2, gain: 0.75, bus });
    if (mood.clap[step] === 'x' || (this.#level >= 1 && mood.kick && step % 8 === 4)) this.#hiss({ at, length: 0.13, gain: 0.32, from: 1500, to: 1100, bus });
    if (mood.hat[step] === 'x' || (this.#level >= 3 && step % 2)) this.#hiss({ at, length: 0.035, gain: 0.14, type: 'highpass', from: 7500, to: 7500, bus });
  }

  // ---- The instruments

  #tone({ from, to = from, at = 0, length, gain, type = 'sine', soft = false, cut = soft ? 1900 : 0, rise = SHORT, detune = 0, far = false, bus = this.#effects }) {
    if (!this.#context) return;
    const start = this.#context.currentTime + Math.max(0, at);
    const oscillator = new OscillatorNode(this.#context, { type, frequency: from, detune });
    if (to !== from) oscillator.frequency.exponentialRampToValueAtTime(to, start + length);
    this.#shape(oscillator, start, length, gain, cut && new BiquadFilterNode(this.#context, { type: 'lowpass', frequency: cut }), { bus, rise, far });
  }

  #hiss({ at = 0, length, gain, type = 'bandpass', from, to, rise = SHORT, far = false, bus = this.#effects }) {
    if (!this.#context) return;
    const start = this.#context.currentTime + Math.max(0, at);
    const source = new AudioBufferSourceNode(this.#context, { buffer: this.#noise, loop: true });
    const filter = new BiquadFilterNode(this.#context, { type, frequency: from, Q: 0.8 });
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + length);
    this.#shape(source, start, length, gain, filter, { bus, rise, far });
  }

  #shape(source, start, length, gain, filter, { bus, rise, far }) {
    const envelope = new GainNode(this.#context, { gain: 0 });
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.linearRampToValueAtTime(gain, start + Math.min(rise, length * 0.8));
    envelope.gain.exponentialRampToValueAtTime(0.0008, start + length);
    (filter ? source.connect(filter) : source).connect(envelope).connect(bus);
    if (far) envelope.connect(this.#echo);
    source.start(start);
    source.stop(start + length + 0.05);
  }
}
