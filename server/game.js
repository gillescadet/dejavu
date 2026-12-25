import { EventEmitter } from 'node:events';
import { TWISTS } from './twists.js';

const MAX_GUESS = 40;
const FAST = 0.6; // the "fast" twist shortens each picture to this share
const BOUNTY = 20;
const WARM_GIFT = 10;

// The rules of the game and nothing else: no network, no AI, no files.
//
// `supply.prepare(number, context, onProgress)` returns a round that fills in over time:
//   { answer, kind, accept: { en, fr }, whispers, hint, twist, subjectId, pictures: [5 URLs or null] }
// `judge({ round, text, frenchOnly })` resolves to correct, warm, wrong or french (right, wrong language).
//
// Phases: lobby -> waiting -> intro -> playing -> reveal -> leaderboard -> (waiting | intro) ... -> podium
//
// Emits "change" whenever a screen may need redrawing, "moment" for the host voice, and
// "progress" with what must be saved to continue after a restart (null when there is nothing).
export class Game extends EventEmitter {
  #players;
  #settings;
  #supply;
  #judge;
  #random;
  #isConnected;

  #present = new Set(); // players whose phone has connected since the server started
  #jokers = new Map(); // player id -> { double, whisper, sabotage }: available, armed or used
  #featured = new Set(); // guests who have already been an answer
  #history = [];
  #ranks = new Map(); // player id -> rank on the previous leaderboard

  #queue = []; // rounds being prepared, the next one first
  #requested = 0; // the latest round asked for
  #resumable; // what an interrupted game left behind
  #guesses = [];
  #guessCount = 0;
  #blocked = new Map(); // sabotaged player id -> { frame, by }
  #whispered = new Map(); // player id -> their private clue
  #hinted = new Set();
  #gains = new Map(); // points won and lost this round
  #result = null;
  #leaderboard = [];
  #ready = new Set(); // who has tapped Ready on this leaderboard
  #drying = false; // the time is up but the next picture is not painted yet
  #closing = false; // the last picture is over; only verdicts are awaited
  #timer = null;

  phase = 'lobby';
  paused = false;
  number = 0;
  round = null;
  frame = 0;

  constructor({ players, settings, supply, judge, isConnected = () => true, random = Math.random, saved = null }) {
    super();
    this.#players = players;
    this.#settings = settings;
    this.#supply = supply;
    this.#judge = judge;
    this.#random = random;
    this.#isConnected = isConnected;
    this.#resumable = saved?.number < settings.rounds ? saved : null;
  }

  // ---- Host controls

  start() {
    if (!['lobby', 'podium'].includes(this.phase) || this.#present.size === 0) return false;
    for (const player of this.#players.all()) player.score = 0;
    this.#players.save();
    this.#begin({ number: 0, jokers: [], featured: [], history: [] });
    this.emit('progress', null);
    return true;
  }

  // Picks up a game that a restart interrupted. Scores were kept with the players.
  continue() {
    if (this.phase !== 'lobby' || !this.#resumable || this.#present.size === 0) return false;
    this.#begin(this.#resumable);
    return true;
  }

  #begin({ number, jokers, featured, history }) {
    this.#resumable = null;
    this.#jokers = new Map(jokers);
    this.#featured = new Set(featured);
    this.#history = history;
    this.#ranks.clear();
    this.#leaderboard = [];
    this.#result = null;
    this.#queue = [];
    this.#requested = number;
    this.round = null;
    this.number = number;
    this.paused = false;
    this.phase = 'starting';
    this.#fill();
    this.#moment('start', { number });
    this.#advance();
  }

  pause() {
    if (this.paused || ['lobby', 'podium'].includes(this.phase)) return;
    if (this.#timer) {
      this.#timer.remaining = this.#left();
      clearTimeout(this.#timer.handle);
    }
    this.paused = true;
    this.#changed();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.#run();
    if (this.phase === 'playing') this.#settle();
    this.#goIfReady();
    this.#changed();
  }

  skip() {
    if (this.paused) this.resume();
    if (this.phase === 'playing') return this.#reveal(null);
    if (this.phase === 'leaderboard') return this.#advance();
    if (!this.#timer) return;
    const { action, handle } = this.#timer;
    clearTimeout(handle);
    this.#timer = null;
    action();
  }

  finish() {
    if (['lobby', 'podium'].includes(this.phase)) return;
    this.paused = false;
    this.#podium();
  }

  stop() {
    clearTimeout(this.#timer?.handle);
    this.#timer = null;
  }

  // ---- Player actions. Each returns null, or the reason it was refused.

  join(id) {
    if (this.#present.has(id)) return;
    this.#present.add(id);
    this.#changed();
  }

  // Whether deleting this player would leave a hole in the running game.
  needs(id) {
    return this.#present.has(id) && !['lobby', 'podium'].includes(this.phase);
  }

  forget(id) {
    this.#present.delete(id);
    this.#jokers.delete(id);
    this.#featured.delete(id);
    this.#ranks.delete(id);
    this.#changed();
  }

  // A phone came or went. Someone who left must not hold up the table.
  connectionsChanged() {
    this.#changed();
    this.#goIfReady();
  }

  ready(id) {
    if (this.phase !== 'leaderboard' || this.#isLastRound) return 'Nothing to get ready for right now.';
    this.#ready.add(id);
    this.#changed();
    this.#goIfReady();
    return null;
  }

  guess(id, text) {
    const refusal = this.#whyNoGuess(id);
    if (refusal) return refusal;
    const clean = typeof text === 'string' ? [...text.replace(/\s+/g, ' ').trim()].slice(0, MAX_GUESS).join('') : '';
    if (!clean) return 'Type a guess first.';

    const guess = {
      id: (this.#guessCount += 1),
      playerId: id,
      text: clean,
      frame: this.frame,
      verdict: null,
      decoy: id === this.round.subjectId,
      shown: id !== this.round.subjectId,
    };
    this.#guesses.push(guess);
    this.#changed();
    this.#rule(guess);
    return null;
  }

  double(id) {
    if (!['waiting', 'intro', 'leaderboard'].includes(this.phase)) return 'Double is for between rounds.';
    if (this.phase === 'leaderboard' && this.#isLastRound) return 'That was the last round.';
    if (this.#jokersOf(id).double !== 'available') return 'You have already played your Double.';
    this.#jokersOf(id).double = 'armed';
    this.#changed();
    return null;
  }

  whisper(id) {
    if (this.phase !== 'playing' || this.#closing || this.paused) return 'Wait for the next picture.';
    if (id === this.round.subjectId) return 'You are the answer. No clue needed!';
    if (this.#jokersOf(id).whisper !== 'available') return 'You have already played your Whisper.';
    this.#jokersOf(id).whisper = 'used';
    this.#whispered.set(id, this.round.whispers[this.frame]);
    this.#changed();
    return null;
  }

  sabotage(id, targetId) {
    if (this.phase !== 'playing' || this.#closing || this.paused) return 'Wait for the next picture.';
    if (this.#jokersOf(id).sabotage !== 'available') return 'You have already played your Sabotage.';
    if (this.frame === this.#lastFrame) return 'Too late: there is no picture left to block.';
    if (targetId === id || !this.#present.has(targetId)) return 'Pick someone who is playing.';
    if (this.#blocked.get(targetId)?.frame === this.frame + 1) return 'Someone was faster. Pick another victim.';
    this.#jokersOf(id).sabotage = 'used';
    this.#blocked.set(targetId, { frame: this.frame + 1, by: id });
    this.#moment('sabotage', { by: this.#name(id), target: this.#name(targetId) });
    this.#changed();
    return null;
  }

  // ---- What each screen may know. Nothing here reveals the answer before the reveal.

  tvView() {
    const { phase, round } = this;
    const twist = round?.twist && { id: round.twist, ...TWISTS[round.twist] };
    const view = {
      phase,
      paused: this.paused,
      number: this.number,
      total: this.#settings.rounds,
      final: this.#isLastRound,
      remaining: this.#left(),
      duration: this.#timer?.duration ?? 0,
      painted: this.#queue[0]?.pictures.filter(Boolean).length ?? 0,
      players: this.#standings().map((player) => this.#card(player)),
    };
    if (phase === 'lobby' && this.#resumable) view.resumeAt = this.#resumable.number + 1;
    if (phase === 'intro') Object.assign(view, { kind: round.kind, twist });
    if (phase === 'playing') {
      Object.assign(view, {
        kind: round.kind,
        twist,
        frame: this.frame,
        frames: this.#settings.values.length,
        picture: round.pictures[this.frame],
        value: this.#value(this.frame),
        nextValue: this.frame < this.#lastFrame ? this.#value(this.frame + 1) : null,
        drying: this.#drying,
        balloons: this.#guesses.filter(({ shown }) => shown).map((guess) => ({
          id: guess.id,
          playerId: guess.playerId,
          name: this.#name(guess.playerId),
          text: round.twist === 'secret' ? '???' : guess.text,
          popped: guess.verdict !== null && guess.verdict !== 'correct',
        })),
        blocked: [...this.#blocked].filter(([, { frame }]) => frame === this.frame).map(([id]) => id),
      });
    }
    if (phase === 'reveal') view.result = this.#result;
    if (phase === 'leaderboard' || phase === 'podium') view.leaderboard = this.#leaderboard;
    if (phase === 'leaderboard') {
      const here = this.#here();
      view.ready = here.filter(({ id }) => this.#ready.has(id)).map(({ id }) => id);
      view.missing = here.filter(({ id }) => !this.#ready.has(id)).map(({ name }) => name);
    }
    return view;
  }

  phoneView(id) {
    const player = this.#players.get(id);
    const standings = this.#standings();
    const view = {
      phase: this.phase,
      paused: this.paused,
      number: this.number,
      total: this.#settings.rounds,
      resumeAt: this.phase === 'lobby' && this.#resumable ? this.#resumable.number + 1 : null,
      remaining: this.#left(),
      duration: this.#timer?.duration ?? 0,
      player: { id, name: player.name, score: player.score, avatar: player.avatar },
      rank: standings.filter(({ score }) => score > player.score).length + 1, // equal scores share a rank
      playing: standings.length,
      jokers: { ...this.#jokersOf(id) },
    };
    const { round } = this;
    if (this.phase === 'intro' || this.phase === 'playing') {
      view.kind = round.kind;
      view.twist = round.twist && { id: round.twist, ...TWISTS[round.twist] };
      view.subject = round.subjectId === id;
      view.hint = this.#hinted.has(id) ? round.hint : null;
      view.french = this.#mustSpeakFrench(id);
    }
    if (this.phase === 'playing') {
      const mine = this.#guesses.filter((guess) => guess.playerId === id);
      const latest = mine.at(-1);
      const block = this.#blocked.get(id);
      Object.assign(view, {
        frame: this.frame,
        frames: this.#settings.values.length,
        value: this.#value(this.frame),
        nextValue: this.frame < this.#lastFrame ? this.#value(this.frame + 1) : null,
        subjectShare: view.subject ? this.#subjectShare(this.frame) : null,
        refusal: this.#whyNoGuess(id),
        guess: latest && { text: latest.text, verdict: latest.verdict, current: latest.frame === this.frame },
        whisper: this.#whispered.get(id) ?? null,
        sabotagedBy: block?.frame === this.frame ? this.#name(block.by) : null,
        targets: standings.filter((other) => other.id !== id).map((other) => ({ id: other.id, name: other.name })),
      });
    }
    if (this.phase === 'reveal') {
      const { answer, winner, subject } = this.#result;
      view.result = { answer, winner: winner?.name ?? null, won: winner?.id === id, subject: subject?.id === id, gain: this.#gains.get(id) ?? 0 };
    }
    if (this.phase === 'leaderboard') Object.assign(view, { ready: this.#ready.has(id), final: this.#isLastRound });
    return view;
  }

  // ---- Rounds

  // Round N is asked for as soon as the result of round N-2 is known and the painter is free.
  // That is early enough to keep waits short, and late enough to follow how the table is doing.
  #fill() {
    const painterIsFree = () => this.#queue.at(-1)?.pictures.every(Boolean) ?? true;
    while (this.#requested < this.#settings.rounds && this.#requested < this.#history.length + 2 && painterIsFree()) {
      this.#prepare(this.#requested + 1);
    }
  }

  #prepare(number) {
    this.#requested = number;
    const subject = number === 1 ? null : this.#pickSubject(number);
    if (subject) this.#featured.add(subject.id);
    const { twistEvery, rounds } = this.#settings;
    const context = {
      subject,
      final: number === rounds,
      twist: twistEvery > 0 && number > 1 && number % twistEvery === 0,
      history: this.#history,
      others: subject ? this.#players.all().filter(({ id }) => id !== subject.id).map(({ name }) => name) : [],
      players: this.#standings().length,
    };
    const round = this.#supply.prepare(number, context, () => {
      // A saved round took the place of this guest's round: they are still owed one.
      if (subject && !round.subjectId) this.#featured.delete(subject.id);
      this.#onProgress(round);
    });
    this.#queue.push(round);
  }

  // Everyone who has answered the questions gets one round, spread over what is left of the game.
  #pickSubject(number) {
    const waiting = this.#standings().filter(({ id, interview }) => interview?.done && !this.#featured.has(id));
    const roundsLeft = this.#settings.rounds - number + 1;
    if (this.#random() >= waiting.length / roundsLeft) return null;
    return waiting[Math.floor(this.#random() * waiting.length)];
  }

  #onProgress(round) {
    if (round !== this.round && !this.#queue.includes(round)) return; // left over from an earlier game
    this.#fill();
    if (round === this.#queue[0] && this.phase === 'waiting') return this.#advance();
    if (round === this.round && this.#drying && round.pictures[this.frame + 1]) return this.#show(this.frame + 1);
    this.#changed();
  }

  #advance() {
    if (this.#isLastRound) return this.#podium();
    const next = this.#queue[0];
    if (next.answer && next.pictures[0] && next.pictures[1]) return this.#intro();
    if (this.phase !== 'waiting') {
      this.phase = 'waiting';
      this.#moment('waiting', { number: this.number + 1 });
    }
    this.#changed();
  }

  #intro() {
    this.round = this.#queue.shift();
    this.number += 1;
    this.#fill();
    this.#guesses = [];
    this.#blocked.clear();
    this.#whispered.clear();
    this.#hinted.clear();
    this.#gains.clear();
    this.#result = null;
    this.#drying = false;
    this.#closing = false;
    this.phase = 'intro';
    this.#moment('intro', { number: this.number, final: this.#isLastRound, twist: TWISTS[this.round.twist] });
    this.#after(this.round.twist ? this.#settings.twistMs : this.#settings.introMs, () => this.#play());
    this.#changed();
  }

  #play() {
    this.phase = 'playing';
    // The two lowest scores get a hint, once there is a real gap to close.
    const standings = this.#standings().filter(({ id }) => id !== this.round.subjectId);
    const lead = standings[0]?.score ?? 0;
    if (standings.length >= 4) {
      for (const player of standings.slice(-2)) if (player.score < lead) this.#hinted.add(player.id);
    }
    this.#show(0);
  }

  #show(frame) {
    this.frame = frame;
    this.#drying = false;
    const speed = this.round.twist === 'fast' ? FAST : 1;
    this.#after(this.#settings.pictureMs * speed, () => this.#endFrame());
    this.#moment('picture', { frame, value: this.#value(frame) });
    this.#changed();
  }

  #endFrame() {
    if (this.frame === this.#lastFrame) {
      this.#closing = true;
      this.#settle();
    } else if (this.round.pictures[this.frame + 1]) {
      this.#show(this.frame + 1);
    } else {
      this.#drying = true;
    }
    this.#changed();
  }

  async #rule(guess) {
    const { round } = this;
    let verdict;
    try {
      verdict = await this.#judge({ round, text: guess.text, frenchOnly: this.#mustSpeakFrench(guess.playerId) });
    } catch (error) {
      console.error('The judge failed:', error.message);
      verdict = 'void'; // costs nothing
    }
    if (round !== this.round || this.phase !== 'playing') return;

    if (guess.decoy) {
      // A decoy that names the answer would spoil the round, so it never reaches the TV.
      guess.verdict = verdict === 'correct' || verdict === 'french' ? 'tooTrue' : 'decoy';
      guess.shown = guess.verdict === 'decoy';
      if (guess.shown) this.#moment('miss', { name: this.#name(guess.playerId), text: round.twist === 'secret' ? null : guess.text });
      this.#changed();
      return;
    }
    guess.verdict = verdict;
    // The host teases every miss alike, or the voice would give near misses away.
    if (verdict !== 'correct') this.#moment('miss', { name: this.#name(guess.playerId), text: round.twist === 'secret' ? null : guess.text });
    if (verdict === 'wrong') {
      const cost = { free: 0, risky: 2 }[round.twist] ?? 1;
      this.#award(guess.playerId, -this.#settings.wrongCost * cost);
    }
    if (verdict === 'warm' && round.twist === 'warmth') this.#award(guess.playerId, WARM_GIFT);
    this.#settle();
    this.#changed();
  }

  // The first right guess to arrive wins, even if a later one was judged sooner:
  // a right guess has to wait for every earlier guess that is still being judged.
  #settle() {
    if (this.paused || this.phase !== 'playing') return;
    const first = this.#guesses.find(({ decoy, verdict }) => !decoy && (verdict === null || verdict === 'correct'));
    if (first?.verdict === 'correct') this.#reveal(first);
    else if (this.#closing && !first) this.#reveal(null);
  }

  #reveal(win) {
    const { round } = this;
    const { subjectId } = round;
    const result = {
      answer: round.answer,
      kind: round.kind,
      picture: round.pictures[4] ?? round.pictures.findLast(Boolean),
      winner: null,
      subject: subjectId ? { id: subjectId, name: this.#name(subjectId), points: 0 } : null,
      robbed: null,
    };
    if (win) {
      const leader = this.#standings()[0];
      let points = this.#value(win.frame);
      if (this.#jokersOf(win.playerId).double === 'armed') points *= 2;
      if (this.#whispered.has(win.playerId)) points /= 2;
      this.#award(win.playerId, points);
      result.winner = { id: win.playerId, name: this.#name(win.playerId), text: win.text, guessId: win.id, points, frame: win.frame };
      if (round.twist === 'bounty' && leader.id !== win.playerId) {
        const taken = -this.#award(leader.id, -BOUNTY);
        this.#award(win.playerId, taken);
        result.winner.points += taken;
        result.robbed = { name: leader.name, points: taken };
      }
      if (subjectId) {
        result.subject.points = this.#subjectShare(win.frame);
        this.#award(subjectId, result.subject.points);
      }
    }
    // A Double is spent on the round it was played for, win or lose. The guest who turned out
    // to be the answer could not have used it, so they keep it for the next round.
    for (const [id, jokers] of this.#jokers) if (jokers.double === 'armed' && id !== subjectId) jokers.double = 'used';

    this.#history.push({
      answer: round.answer,
      kind: round.kind,
      guest: Boolean(subjectId),
      solvedOnPicture: win ? win.frame + 1 : null,
      wrongGuesses: this.#guesses.filter(({ verdict }) => verdict === 'wrong').length,
    });
    this.#players.save();
    this.emit('progress', { number: this.number, jokers: [...this.#jokers], featured: this.#playedGuests(), history: this.#history });
    this.#fill();
    this.#result = result;
    this.phase = 'reveal';
    this.#moment('reveal', result);
    this.#after(this.#settings.revealMs, () => this.#showLeaderboard());
    this.#changed();
  }

  #showLeaderboard() {
    this.#rank();
    this.phase = 'leaderboard';
    this.#ready.clear();
    this.#moment('leaderboard', { rows: this.#leaderboard, final: this.#isLastRound });
    if (this.#isLastRound) this.#after(this.#settings.lastLeaderboardMs, () => this.#podium());
    else this.#after(this.#settings.leaderboardMs, () => this.#goIfReady());
    this.#changed();
  }

  // The next round starts once every connected player has tapped Ready, and the board has had
  // time to be seen. The host can always skip.
  #goIfReady() {
    if (this.phase !== 'leaderboard' || this.#isLastRound || this.paused || this.#timer) return;
    const here = this.#here();
    if (here.length && here.every(({ id }) => this.#ready.has(id))) this.#advance();
  }

  #podium() {
    this.stop();
    this.#rank();
    this.phase = 'podium';
    this.#queue = [];
    this.emit('progress', null);
    this.#moment('podium', { rows: this.#leaderboard });
    this.#changed();
  }

  // Guests whose round has been played. One still in the queue is not, and must come back after a restart.
  #playedGuests() {
    const queued = this.#queue.map(({ subjectId }) => subjectId);
    return [...this.#featured].filter((id) => !queued.includes(id));
  }

  #rank() {
    this.#leaderboard = this.#standings().map((player, index) => ({
      ...this.#card(player),
      rank: index + 1,
      previousRank: this.#ranks.get(player.id) ?? null,
      gain: this.#gains.get(player.id) ?? 0,
      guessed: this.#guesses.some(({ playerId }) => playerId === player.id),
    }));
    this.#ranks = new Map(this.#leaderboard.map(({ id, rank }) => [id, rank]));
  }

  // ---- Small rules

  get #isLastRound() {
    return this.number === this.#settings.rounds;
  }

  get #lastFrame() {
    return this.#settings.values.length - 1;
  }

  #value(frame) {
    const jackpot = this.round.twist === 'jackpot' && frame === 0 ? 2 : 1;
    const final = this.#isLastRound ? 2 : 1;
    return this.#settings.values[frame] * jackpot * final;
  }

  // The guest who is the answer earns what the winner left of the 100 points.
  #subjectShare(frame) {
    const final = this.#isLastRound ? 2 : 1;
    return (100 - this.#settings.values[frame]) * final;
  }

  #whyNoGuess(id) {
    if (this.phase !== 'playing' || this.#closing) return 'Wait for the next picture.';
    if (this.paused) return 'The game is paused.';
    if (this.#blocked.get(id)?.frame === this.frame) return 'You are sabotaged for this picture.';
    if (this.#guesses.some(({ playerId, frame }) => playerId === id && frame === this.frame)) return 'One guess per picture.';
    return null;
  }

  #mustSpeakFrench(id) {
    if (this.round.twist !== 'french') return false;
    return this.#standings().slice(0, 2).some((player) => player.id === id);
  }

  // Returns what really changed: a score never goes below zero.
  #award(id, points) {
    const player = this.#players.get(id);
    const before = player.score;
    player.score = Math.max(0, before + points);
    const change = player.score - before;
    this.#gains.set(id, (this.#gains.get(id) ?? 0) + change);
    return change;
  }

  #jokersOf(id) {
    if (!this.#jokers.has(id)) this.#jokers.set(id, { double: 'available', whisper: 'available', sabotage: 'available' });
    return this.#jokers.get(id);
  }

  #standings() {
    return this.#players.all().filter(({ id }) => this.#present.has(id)).sort((a, b) => b.score - a.score);
  }

  #here() {
    return this.#standings().filter(({ id }) => this.#isConnected(id));
  }

  #card({ id, name, score, avatar, hasSelfie, faceVersion }) {
    return { id, name, score, avatar, hasSelfie, faceVersion };
  }

  #name(id) {
    return this.#players.get(id).name;
  }

  // ---- Time. One timer runs the whole game, so pausing it pauses everything.

  #after(ms, action) {
    clearTimeout(this.#timer?.handle);
    this.#timer = { action, duration: ms, remaining: ms, startedAt: null, handle: null };
    if (!this.paused) this.#run();
  }

  #run() {
    const timer = this.#timer;
    if (!timer) return;
    timer.startedAt = Date.now();
    timer.handle = setTimeout(() => {
      this.#timer = null;
      timer.action();
    }, timer.remaining);
  }

  #left() {
    const timer = this.#timer;
    if (!timer) return 0;
    if (this.paused || timer.startedAt === null) return timer.remaining;
    return Math.max(0, timer.remaining - (Date.now() - timer.startedAt));
  }

  #changed() {
    this.emit('change');
  }

  #moment(type, details = {}) {
    this.emit('moment', { type, ...details });
  }
}
