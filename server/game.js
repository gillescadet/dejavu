import { EventEmitter } from 'node:events';
import { announce } from './categories.js';
import { TWISTS } from './twists.js';

const MAX_GUESS = 40;
const FAST = 0.6; // the "fast" twist shortens each picture to this share
const WARM_GIFT = 10;
const POP_FROM = 0.8; // wrong balloons pop in the last part of each picture: 3 s of 15, too short to copy one
const ROUNDS_PER_PLAYER = 2; // one about each guest, and as many about anything else
const MIN_ROUNDS = 6;
const FACES_MS = 2500; // a round about a player is introduced for longer: everyone looks around the table
const MIN_FLIGHT_MS = 1200; // long enough to read a balloon before it pops
const LAST_VERDICTS_MS = 4000; // how long the end of a picture waits for the judge
const WRONG = new Set(['wrong', 'warm', 'decoy']);
const UNUSED = new Set(['void', 'french', 'tooTrue']); // verdicts that leave the player their guess

// The rules of the game and nothing else: no network, no AI, no files.
//
// `supply.prepare(number, context, onProgress)` returns a round that fills in over time:
//   { answer, category, accept: { en, fr }, whispers, hint, twist, subjectId, pictures: [5 URLs or null] }
// `judge({ round, text, frenchOnly })` resolves to correct, warm, wrong or french (right, wrong language).
// `jury({ answer, guesses })` ranks the wrong guesses for the funniest and silliest prizes.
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
  #jury;
  #random;
  #isConnected;

  #present = new Set(); // players whose phone has connected since the server started
  #jokers = new Map(); // player id -> { double, whisper, sabotage }: available, armed or used
  #featured = new Set(); // guests who have already been an answer
  #history = [];
  #ranks = new Map(); // player id -> rank on the previous leaderboard

  #queue = []; // rounds being prepared, the next one first
  #requested = 0; // the latest round asked for
  #total = 0; // how many rounds this game has
  #held = false; // round 1 waits for the rules to be explained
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
  #closing = false; // the picture's time is up; the last verdicts are awaited
  #prizesDue = false; // the jury is still out
  #timer = null;

  phase = 'lobby';
  paused = false;
  number = 0;
  round = null;
  frame = 0;

  constructor({ players, settings, supply, judge, jury, isConnected = () => true, random = Math.random, saved = null }) {
    super();
    this.#players = players;
    this.#settings = settings;
    this.#supply = supply;
    this.#judge = judge;
    this.#jury = jury;
    this.#random = random;
    this.#isConnected = isConnected;
    this.#resumable = saved?.number < (saved?.total ?? settings.rounds) ? saved : null;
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

  #begin({ number, jokers, featured, history, total = this.#planned }) {
    this.#resumable = null;
    this.#total = total;
    this.#held = false;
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

  // The host voice holds round 1 while it explains the rules. Skip cuts it short.
  hold() {
    this.#held = true;
  }

  release() {
    if (!this.#held) return;
    this.#held = false;
    if (this.phase === 'waiting') this.#advance();
  }

  pause() {
    if (this.paused || ['lobby', 'podium'].includes(this.phase)) return;
    if (this.#timer) {
      this.#timer.remaining = this.#left() - this.#timer.tail;
      clearTimeout(this.#timer.handle);
    }
    this.paused = true;
    this.#changed();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.#run();
    this.#conclude();
    this.#goIfReady();
    this.#changed();
  }

  skip() {
    const { phase } = this;
    if (this.paused) this.resume();
    if (this.phase !== phase) return; // resuming was enough to move on
    if (this.#held) return this.release();
    if (this.phase === 'playing') return this.#reveal();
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
    this.#held = false;
    if (this.phase === 'playing') this.#score(); // whoever has found it keeps their points
    this.#podium();
  }

  // Back to the welcome page, as if nothing had been played. Guests keep their code, photo and
  // answers. Verdicts and paintings still under way belong to a round that is no longer here.
  reset() {
    if (this.phase === 'lobby') return;
    this.stop();
    for (const player of this.#players.all()) player.score = 0;
    this.#players.save();
    this.#queue = [];
    this.#guesses = [];
    this.#leaderboard = [];
    this.#result = null;
    this.#prizesDue = false;
    this.#held = false;
    this.#closing = false;
    this.#drying = false;
    this.round = null;
    this.number = 0;
    this.paused = false;
    this.phase = 'lobby';
    this.emit('progress', null);
    this.#moment('reset');
    this.#changed();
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

    const decoy = id === this.round.subjectId;
    const guess = {
      id: (this.#guessCount += 1),
      playerId: id,
      text: clean,
      frame: this.frame,
      sentAt: Date.now(),
      verdict: null,
      decoy,
      // Every guess flies at once, right or wrong. These two wait for the judge, because
      // they may name the answer without counting as right.
      shown: !decoy && !this.#mustSpeakFrench(id),
      popped: false,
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
      total: this.phase === 'lobby' ? this.#planned : this.#total,
      briefing: this.#held,
      final: this.#isLastRound,
      remaining: this.#left(),
      duration: this.#timer?.duration ?? 0,
      painted: this.#queue[0]?.pictures.filter(Boolean).length ?? 0,
      players: this.#standings().map((player) => this.#card(player)),
    };
    if (phase === 'lobby' && this.#resumable) view.resumeAt = this.#resumable.number + 1;
    if (phase === 'intro') Object.assign(view, { category: this.#category, twist });
    if (phase === 'playing') {
      Object.assign(view, {
        category: this.#category,
        twist,
        frame: this.frame,
        frames: this.#settings.values.length,
        picture: round.pictures[this.frame],
        value: this.#value(this.frame),
        nextValue: this.frame < this.#lastFrame ? this.#value(this.frame + 1) : null,
        drying: this.#drying,
        closing: this.#closing,
        balloons: this.#guesses.filter(({ shown }) => shown).map((guess) => ({
          id: guess.id,
          playerId: guess.playerId,
          name: this.#name(guess.playerId),
          text: guess.text,
          popped: guess.popped, // nothing here says who is right until the wrong ones have popped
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
      total: this.phase === 'lobby' ? this.#planned : this.#total,
      briefing: this.#held,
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
      view.category = this.#category;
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
        guess: latest && { text: latest.text, verdict: latest.popped || latest.decoy || UNUSED.has(latest.verdict) ? latest.verdict : null, current: latest.frame === this.frame },
        closing: this.#closing,
        whisper: this.#whispered.get(id) ?? null,
        sabotagedBy: block?.frame === this.frame ? this.#name(block.by) : null,
        targets: standings.filter((other) => other.id !== id).map((other) => ({ id: other.id, name: other.name })),
      });
    }
    if (this.phase === 'reveal') {
      const { answer, winner, finders, funniest, silliest, subject } = this.#result;
      const prize = winner?.id === id ? 'first' : finders.some((finder) => finder.id === id) ? 'right' : funniest?.id === id ? 'funniest' : silliest?.id === id ? 'silliest' : null;
      view.result = { answer, winner: winner?.name ?? null, prize, text: { funniest, silliest }[prize]?.text ?? null, subject: subject?.id === id, gain: this.#gains.get(id) ?? 0 };
    }
    if (this.phase === 'leaderboard') Object.assign(view, { ready: this.#ready.has(id), final: this.#isLastRound });
    return view;
  }

  // ---- Rounds

  // Round N is asked for as soon as the result of round N-2 is known and the painter is free.
  // That is early enough to keep waits short, and late enough to follow how the table is doing.
  #fill() {
    const painterIsFree = () => this.#queue.at(-1)?.pictures.every(Boolean) ?? true;
    while (this.#requested < this.#total && this.#requested < this.#history.length + 2 && painterIsFree()) {
      this.#prepare(this.#requested + 1);
    }
  }

  #prepare(number) {
    this.#requested = number;
    const subject = number === 1 ? null : this.#pickSubject(number);
    if (subject) this.#featured.add(subject.id);
    const { twistEvery } = this.#settings;
    const context = {
      subject,
      final: number === this.#total,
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
    const roundsLeft = this.#total - number + 1;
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
    if (!this.#held && next.answer && next.pictures[0] && next.pictures[1]) return this.#intro();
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
    this.#moment('intro', { number: this.number, final: this.#isLastRound, twist: TWISTS[this.round.twist], category: this.#category });
    this.#after((this.round.twist ? this.#settings.twistMs : this.#settings.introMs) + (this.round.subjectId ? FACES_MS : 0), () => this.#play());
    this.#changed();
  }

  // Everyone may know that the round is about a player, but never which one.
  get #category() {
    return announce(this.round.subjectId ? 'player' : this.round.category);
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
    this.#closing = false;
    const total = this.#settings.pictureMs * (this.round.twist === 'fast' ? FAST : 1);
    const tail = Math.round(total * (1 - POP_FROM));
    this.#after(total - tail, () => this.#popOldest(tail, total), { tail, total });
    this.#moment('picture', { frame, value: this.#value(frame) });
    this.#changed();
  }

  // Pops the wrong balloons one by one, oldest first, spread over what is left of the picture.
  #popOldest(left, total) {
    const wrong = this.#guesses.filter(({ verdict, popped, sentAt }) => WRONG.has(verdict) && !popped && Date.now() - sentAt >= MIN_FLIGHT_MS);
    if (wrong.length) {
      this.#pop(wrong[0]);
      this.#changed();
    }
    const pace = wrong.length ? Math.round(Math.min(900, Math.max(100, left / wrong.length))) : 250;
    if (pace >= left) this.#after(left, () => this.#endFrame(), { total });
    else this.#after(pace, () => this.#popOldest(left - pace, total), { tail: left - pace, total });
  }

  #pop(guess) {
    guess.popped = true;
    if (guess.verdict === 'warm' && this.round.twist === 'warmth') this.#award(guess.playerId, WARM_GIFT);
    // The host teases every miss alike, or the voice would give near misses away.
    if (guess.shown) this.#moment('miss', { name: this.#name(guess.playerId), text: guess.text });
  }

  #endFrame() {
    this.#closing = true;
    this.#after(LAST_VERDICTS_MS, () => {
      for (const guess of this.#guesses) if (guess.verdict === null) Object.assign(guess, { verdict: 'void', shown: false });
      this.#conclude();
      this.#changed();
    });
    this.#conclude();
    this.#changed();
  }

  // Once every verdict is in, the balloons still flying are right and the round is over.
  // If there are none, the next picture comes.
  #conclude() {
    if (this.paused || this.phase !== 'playing' || !this.#closing || this.#drying) return;
    if (this.#guesses.some(({ decoy, verdict }) => !decoy && verdict === null)) return;
    for (const guess of this.#guesses) if (WRONG.has(guess.verdict) && !guess.popped) this.#pop(guess);
    if (this.#finds.length || this.frame === this.#lastFrame) return this.#reveal();
    if (this.round.pictures[this.frame + 1]) return this.#show(this.frame + 1);
    this.stop();
    this.#drying = true;
  }

  async #rule(guess) {
    const { round } = this;
    let verdict;
    try {
      verdict = await this.#judge({ round, text: guess.text, frenchOnly: this.#mustSpeakFrench(guess.playerId) });
    } catch (error) {
      console.error('The judge failed:', error.message);
      verdict = 'void';
    }
    if (round !== this.round || this.phase !== 'playing' || guess.verdict !== null) return;

    if (guess.decoy) verdict = verdict === 'correct' || verdict === 'french' ? 'tooTrue' : 'decoy';
    guess.verdict = verdict;
    // A guess that may be the answer but does not count must not stay on the TV, and must not pop
    // either: that would tell everyone it is wrong. A decoy judged too late is dropped.
    guess.shown = !UNUSED.has(verdict) && !(guess.decoy && guess.frame !== this.frame);
    this.#conclude();
    this.#changed();
  }

  #reveal() {
    this.#result = this.#score();
    this.#fill();
    this.phase = 'reveal';
    this.#moment('reveal', this.#result);
    this.#after(this.#settings.revealMs, () => this.#showLeaderboard());
    this.#callJury();
    this.#changed();
  }

  // Hands out the points for finding the answer. The first right guess to arrive counts as
  // first, even if a later one was judged sooner.
  #score() {
    const { round } = this;
    const { subjectId } = round;
    const finds = this.#finds;
    const [first] = finds;
    const result = {
      answer: round.answer,
      picture: round.pictures[4] ?? round.pictures.findLast(Boolean),
      finders: finds.map((guess) => {
        let points = this.#value(guess.frame);
        if (guess !== first && round.twist !== 'generous') points /= 2;
        if (this.#whispered.has(guess.playerId)) points /= 2;
        return { id: guess.playerId, name: this.#name(guess.playerId), guessId: guess.id, frame: guess.frame, points: this.#win(guess.playerId, points) };
      }),
      winner: null,
      funniest: null,
      silliest: null,
      subject: subjectId ? { id: subjectId, name: this.#name(subjectId), points: 0 } : null,
    };
    if (first) {
      result.winner = { ...result.finders[0], text: first.text };
      if (subjectId) {
        result.subject.points = this.#subjectShare(first.frame);
        this.#award(subjectId, result.subject.points);
      }
    }
    this.#history.push({
      answer: round.answer,
      category: round.category,
      guest: Boolean(subjectId),
      solvedOnPicture: first ? first.frame + 1 : null,
      foundBy: finds.length,
      players: this.#standings().filter(({ id }) => id !== subjectId).length,
      wrongGuesses: this.#guesses.filter(({ verdict }) => verdict === 'wrong').length,
    });
    this.#players.save();
    this.emit('progress', { number: this.number, total: this.#total, jokers: this.#jokersAfterRound(), featured: this.#playedGuests(), history: this.#history });
    return result;
  }

  // Who may win funniest or silliest: anyone who has not already won something this round.
  #contenders() {
    const { finders, subject } = this.#result;
    const winners = new Set([...finders.map(({ id }) => id), subject?.id]);
    return this.#guesses.filter(({ playerId, verdict }) => (verdict === 'wrong' || verdict === 'warm') && !winners.has(playerId));
  }

  async #callJury() {
    const { round } = this;
    this.#prizesDue = true;
    const guesses = this.#contenders().map(({ id, text }) => ({ id, text }));
    if (!guesses.length) return this.#closeJury();
    try {
      const ranking = await this.#jury({ answer: round.answer, guesses });
      if (round === this.round && this.#prizesDue) this.#givePrizes(ranking);
    } catch (error) {
      console.error('The jury failed:', error.message);
      if (round === this.round) this.#closeJury();
    }
  }

  // When the jury fails or the host skips ahead, chance decides: a promised prize is always given.
  #closeJury() {
    if (!this.#prizesDue) return;
    const ids = this.#contenders().map(({ id }) => id).sort(() => this.#random() - 0.5);
    this.#givePrizes({ funniest: ids, silliest: ids });
  }

  #givePrizes(ranking) {
    this.#prizesDue = false;
    const contenders = this.#contenders();
    const value = this.#value(this.frame);
    const give = (ids, points, taken) => {
      const guess = ids.map((id) => contenders.find((contender) => contender.id === id)).find((found) => found && found.playerId !== taken);
      return guess ? { id: guess.playerId, name: this.#name(guess.playerId), text: guess.text, points: this.#win(guess.playerId, points) } : null;
    };
    const funniest = give(ranking.funniest, this.round.twist === 'comedy' ? value : value / 4);
    const silliest = give(ranking.silliest, value / 4, funniest?.id);
    Object.assign(this.#result, { funniest, silliest });
    // A Double is spent on the round it was played for, win or lose. The guest who turned out
    // to be the answer could not have used it, so they keep it for the next round.
    this.#jokers = new Map(this.#jokersAfterRound());
    this.#players.save();
    if (funniest || silliest) this.#moment('prizes', { funniest, silliest });
    this.#changed();
  }

  #jokersAfterRound() {
    return [...this.#jokers].map(([id, jokers]) => [id, { ...jokers, double: jokers.double === 'armed' && id !== this.round.subjectId ? 'used' : jokers.double }]);
  }

  // Points won, twice as many with a Double.
  #win(id, points) {
    return this.#award(id, this.#jokersOf(id).double === 'armed' ? points * 2 : points);
  }

  #showLeaderboard() {
    this.#closeJury();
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
    this.#closeJury();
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

  get #planned() {
    return this.#settings.rounds || Math.max(MIN_ROUNDS, this.#standings().length * ROUNDS_PER_PLAYER);
  }

  get #isLastRound() {
    return this.phase !== 'lobby' && this.number === this.#total;
  }

  get #lastFrame() {
    return this.#settings.values.length - 1;
  }

  // Right guesses in the order they arrived, which is the order that counts.
  get #finds() {
    return this.#guesses.filter(({ verdict }) => verdict === 'correct');
  }

  #value(frame) {
    const jackpot = this.round.twist === 'jackpot' && frame === 0 ? 2 : 1;
    const final = this.#isLastRound ? 2 : 1;
    return this.#settings.values[frame] * jackpot * final;
  }

  // The guest who is the answer earns what the first finder left of the 100 points.
  #subjectShare(frame) {
    const final = this.#isLastRound ? 2 : 1;
    return (100 - this.#settings.values[frame]) * final;
  }

  #whyNoGuess(id) {
    if (this.phase !== 'playing' || this.#closing) return 'Wait for the next picture.';
    if (this.paused) return 'The game is paused.';
    if (this.#blocked.get(id)?.frame === this.frame) return 'You are sabotaged for this picture.';
    if (this.#guesses.some(({ playerId, frame, verdict }) => playerId === id && frame === this.frame && !UNUSED.has(verdict))) return 'One guess per picture.';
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

  // A step may be part of a longer countdown on screen: `tail` is what comes after it, `total` the whole.
  #after(ms, action, { tail = 0, total = ms } = {}) {
    clearTimeout(this.#timer?.handle);
    this.#timer = { action, tail, duration: total, remaining: ms, startedAt: null, handle: null };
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
    if (this.paused || timer.startedAt === null) return timer.remaining + timer.tail;
    return Math.max(0, timer.remaining - (Date.now() - timer.startedAt)) + timer.tail;
  }

  #changed() {
    this.emit('change');
  }

  #moment(type, details = {}) {
    this.emit('moment', { type, ...details });
  }
}
