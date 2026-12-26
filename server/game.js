import { EventEmitter } from 'node:events';
import { garble, isOnlyEmoji, SABOTAGES, SHIELD } from '../public/shared/sabotage.js';
import { announce } from './categories.js';
import { hasAnswered } from './interviewer.js';
import { TWISTS } from './twists.js';

const MAX_GUESS = 40;
const FAST = 0.6; // the "fast" twist shortens each picture to this share
const WARM_GIFT = 10;
const POP_FROM = 0.8; // wrong balloons pop in the last part of each picture: 3 s of 15, too short to copy one
const ROUNDS_PER_PLAYER = 3; // one about each guest, and twice as many about anything else, where every joker can be used
const MIN_ROUNDS = 6;
const LOOK_AROUND_MS = 2500; // a round about a player is introduced for longer: everyone looks around the table
const MIN_FLIGHT_MS = 1200; // long enough to read a balloon before it pops
const LAST_VERDICTS_MS = 4000; // how long the end of a picture waits for the judge
const WRONG = new Set(['wrong', 'warm']);
const UNUSED = new Set(['void', 'language']); // verdicts that leave the player their guess
const COAL = 10; // what each silly answer costs
const FACES = 4; // in "Who said that?", how many players the table chooses from
const RIGHT_VOTE = 50;
const FOOLED = 10; // what the guest earns for each person who picked someone else
const MOST_FOOLED = 100;
const QUOTE_FROM = 0.4; // the painting comes first, the guest's own words after this share of the vote
const JOKERS = ['double', 'whisper', 'sabotage']; // in the order they arrive
const REFILL_FROM = 5; // the first round before which the lowest scores may get their jokers back
const REFILL_EVERY = 2;
const TOO_GOOD = 3; // everyone gets them back but the first three
const HAND = 4; // how many tricks a Sabotage lets its owner choose from
const MOST_PRANKS = 3; // on the same victim, in one round
const SPOKEN = 6; // how many jokers the voice tells before a round; the TV plays them all

// The rules of the game and nothing else: no network, no AI, no files.
//
// `supply.prepare(number, context, onProgress)` returns a round that fills in over time:
//   { answer, category, accept: { en, fr }, whispers, hint, review, twist, subjectId, pictures: [5 URLs or null] }
// or, for a round about a guest, "Who said that?": { answer, question, quote, subjectId, pictures: [1 URL or null] }
// `judge({ round, text, tricks, language })` resolves to correct, warm, wrong or language (right, but not in the one imposed).
// `jury({ answer, category, guesses })` says which wrong guess is really funny, if any, and which are silly.
//
// Phases: lobby -> waiting -> intro -> playing -> reveal -> (gift) -> leaderboard -> (show) -> (waiting) -> intro ... -> podium
//
// Emits "change" whenever a screen may need redrawing, "moment" for the host voice, and
// "progress" with what must be saved to continue after a restart (null when there is nothing),
// and "played" with how each round went.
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
  #unlocked = new Set(); // the jokers that have arrived
  #gift = null; // the joker or the refill being announced
  #refillAt = REFILL_FROM;
  #lastTwist = 0;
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
  #played = []; // what was chosen on this leaderboard, in order: { joker, by, and for a trick: aim, victim, trick }
  #acts = []; // the same, as the show on the TV
  #act = 0;
  #hands = new Map(); // player id -> the tricks their Sabotage offers
  #pranks = new Map(); // victim id -> [{ by, trick }], in order, for the round being played
  #whispered = new Set(); // who hears the clues of this round
  #hinted = new Set();
  #faces = []; // the players to choose from in "Who said that?"
  #votes = new Map(); // player id -> the id of the player they picked
  #quoted = false; // the guest's words are on screen
  #allIn = false; // everyone has voted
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
    this.#begin({ number: 0, jokers: [], featured: [], history: [], unlocked: JOKERS.filter((joker) => this.#settings.jokerRounds[joker] <= 1) });
    this.emit('progress', null);
    return true;
  }

  // Picks up a game that a restart interrupted. Scores were kept with the players.
  continue() {
    if (this.phase !== 'lobby' || !this.#resumable || this.#present.size === 0) return false;
    this.#begin(this.#resumable);
    return true;
  }

  #begin({ number, jokers, featured, history, unlocked = [], refillAt = REFILL_FROM, total = this.#planned }) {
    this.#resumable = null;
    this.#total = total;
    this.#held = false;
    this.#jokers = new Map(jokers);
    this.#unlocked = new Set(unlocked);
    this.#refillAt = refillAt;
    this.#lastTwist = number;
    this.#featured = new Set(featured);
    this.#history = history;
    this.#ranks.clear();
    this.#leaderboard = [];
    this.#result = null;
    this.#queue = [];
    this.#played = [];
    this.#hands.clear();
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
    this.#countVotes();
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
    if (this.phase === 'show') this.#act = this.#acts.length; // the whole show, not one act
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
    if (this.phase === 'playing' && !this.#isVote) this.#score(); // whoever has found it keeps their points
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
    this.#countVotes();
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
    const tricks = this.#tricksOn(id);
    const typed = typeof text === 'string' ? [...text.replace(/\s+/g, ' ').trim()].slice(0, tricks.includes('mouse') ? 2 * MAX_GUESS : MAX_GUESS).join('') : '';
    if (!typed) return 'Type a guess first.';
    if (tricks.includes('emoji') && !isOnlyEmoji(typed)) return 'Emojis only this round!';

    const guess = {
      id: (this.#guessCount += 1),
      playerId: id,
      typed,
      text: garble(tricks, typed), // what flies, and what counts
      tricks,
      cost: 0,
      frame: this.frame,
      sentAt: Date.now(),
      verdict: null,
      // Every guess flies at once, right or wrong. Someone who must answer in one language waits
      // for the judge, because their words may name the answer without counting as right.
      shown: !this.#language(id),
      popped: false,
    };
    this.#guesses.push(guess);
    this.#changed();
    this.#rule(guess);
    return null;
  }

  // In "Who said that?", everyone picks one of the faces and may change their mind until the end.
  // The guest it is about votes too, so that nobody notices: that vote never counts.
  vote(id, faceId) {
    if (this.phase !== 'playing' || !this.#isVote) return 'There is nothing to vote for right now.';
    if (this.paused) return 'The game is paused.';
    if (id === faceId) return 'You cannot pick yourself.';
    if (!this.#faces.some((face) => face.id === faceId)) return 'Pick one of the faces.';
    this.#votes.set(id, faceId);
    this.#changed();
    this.#countVotes();
    return null;
  }

  // Jokers are chosen on the leaderboard, one each, before tapping Ready, and count for the next round.
  // What everyone has done stays secret until the show that follows.
  double(id) {
    return this.#whyNoJoker(id, 'double') ?? this.#playJoker({ joker: 'double', by: id });
  }

  whisper(id) {
    return this.#whyNoJoker(id, 'whisper') ?? this.#playJoker({ joker: 'whisper', by: id });
  }

  sabotage(id, targetId, trick) {
    const refusal = this.#whyNoJoker(id, 'sabotage');
    if (refusal) return refusal;
    if (trick === 'shield') return this.#playJoker({ joker: 'sabotage', by: id, trick });
    if (targetId === id || !this.#present.has(targetId)) return 'Pick someone who is playing.';
    if (!this.#handOf(id).includes(trick)) return 'Pick a trick first.';
    const earlier = this.#played.filter(({ aim }) => aim === targetId);
    if (earlier.length >= MOST_PRANKS) return `${this.#name(targetId)} has suffered enough. Pick someone else.`;
    if (earlier.some((one) => one.trick === trick)) return `Someone has already played this on ${this.#name(targetId)}. Pick another trick.`;
    // A shield sends back whatever comes after it. Its owner knows, and nobody else.
    const bounces = this.#played.some(({ by, trick: other }) => by === targetId && other === 'shield');
    return this.#playJoker({ joker: 'sabotage', by: id, aim: targetId, victim: bounces ? id : targetId, trick });
  }

  #playJoker(played) {
    this.#jokersOf(played.by)[played.joker] = 'armed';
    this.#played.push(played);
    this.#changed();
    return null;
  }

  #whyNoJoker(id, joker) {
    if (!this.#unlocked.has(joker)) return 'This joker has not arrived yet.';
    if (this.paused) return 'The game is paused.';
    if (this.phase !== 'leaderboard' || this.#isLastRound) return 'Jokers are played on the leaderboard, before a round.';
    if (this.#ready.has(id)) return 'You are ready: too late for a joker.';
    if (this.#played.some(({ by }) => by === id)) return 'One joker per round. Keep the others!';
    if (joker !== 'double' && this.#queue[0].subjectId) return 'The next round is “Who said that?”. Keep it for a round with pictures.';
    if (this.#jokersOf(id)[joker] !== 'available') return 'You have already played this joker.';
    return null;
  }

  #handOf(id) {
    if (!this.#hands.has(id)) this.#hands.set(id, Object.keys(SABOTAGES).map((trick) => [this.#random(), trick]).sort(([a], [b]) => a - b).slice(0, HAND).map(([, trick]) => trick));
    return this.#hands.get(id);
  }

  #tricksOn(id) {
    return (this.#pranks.get(id) ?? []).map(({ trick }) => trick);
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
      toPaint: this.#queue[0]?.pictures.length ?? 0,
      players: this.#standings().map((player) => this.#card(player)),
    };
    if (phase === 'lobby' && this.#resumable) view.resumeAt = this.#resumable.number + 1;
    if (phase === 'intro') Object.assign(view, { category: this.#category, twist });
    if (phase === 'gift') view.gift = this.#gift;
    if (phase === 'show') Object.assign(view, { act: { number: this.#act, ...this.#acts[this.#act] }, leaderboard: this.#leaderboard });
    if (phase === 'playing' && this.#isVote) Object.assign(view, { category: this.#category, picture: round.pictures[0], vote: this.#voteView });
    if (phase === 'playing' && !this.#isVote) {
      Object.assign(view, {
        category: this.#category,
        twist,
        review: round.review?.[this.frame] ?? null,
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
          pranks: guess.tricks.map((trick) => SABOTAGES[trick].icon).join(''),
          popped: guess.popped, // nothing here says who is right until the wrong ones have popped
        })),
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
      played: this.phase !== 'podium' || this.#leaderboard.some((one) => one.id === id), // or joined after the end
      jokers: Object.fromEntries(JOKERS.filter((joker) => this.#unlocked.has(joker)).map((joker) => [joker, this.#jokersOf(id)[joker]])),
    };
    const { round } = this;
    const pranks = ['intro', 'playing'].includes(this.phase) ? this.#pranks.get(id) ?? [] : [];
    view.pranks = pranks.map(({ by, trick }) => ({ id: trick, by: this.#name(by), own: by === id, ...SABOTAGES[trick] }));
    if (this.phase === 'leaderboard' && !this.#isLastRound) {
      view.nextIsVote = Boolean(this.#queue[0].subjectId); // only Double works there
      if (this.#unlocked.has('sabotage')) {
        view.hand = this.#handOf(id);
        view.shielded = this.#played.some(({ by, trick }) => by === id && trick === 'shield');
        view.targets = standings.filter((other) => other.id !== id).map((other) => ({ id: other.id, name: other.name }));
      }
    }
    if (this.phase === 'gift') view.gift = { joker: this.#gift.joker, mine: !this.#gift.joker && this.#gift.players.some((player) => player.id === id), names: this.#gift.players.map(({ name }) => name) };
    if (this.phase === 'intro' || this.phase === 'playing') {
      view.category = this.#category;
      view.twist = round.twist && { id: round.twist, ...TWISTS[round.twist] };
      view.subject = round.subjectId === id;
      view.hint = this.#hinted.has(id) ? round.hint : null;
      view.language = this.#isVote ? null : this.#language(id);
    }
    if (this.phase === 'playing' && this.#isVote) view.vote = { ...this.#voteView, mine: this.#votes.get(id) ?? null };
    if (this.phase === 'playing' && !this.#isVote) {
      const mine = this.#guesses.filter((guess) => guess.playerId === id);
      const latest = mine.at(-1);
      Object.assign(view, {
        frame: this.frame,
        frames: this.#settings.values.length,
        value: this.#value(this.frame),
        nextValue: this.frame < this.#lastFrame ? this.#value(this.frame + 1) : null,
        refusal: this.#whyNoGuess(id),
        guess: latest && { text: latest.text, verdict: latest.popped || UNUSED.has(latest.verdict) ? latest.verdict : null, cost: latest.cost, current: latest.frame === this.frame },
        closing: this.#closing,
        whisper: this.#whispered.has(id) ? round.whispers[this.frame] : null,
      });
    }
    if (this.phase === 'reveal') {
      const { answer, winner, finders, funniest, silly, subject, vote } = this.#result;
      const prize = winner?.id === id ? 'first' : finders.some((finder) => finder.id === id) ? 'right' : funniest?.id === id ? 'funniest' : null;
      view.result = {
        answer, prize,
        winner: winner?.name ?? null,
        text: prize === 'funniest' ? funniest.text : null,
        silly: silly.filter((guess) => guess.id === id).map(({ text }) => text),
        subject: subject?.id === id,
        fooled: subject?.fooled ?? null,
        vote: vote ? { quote: vote.quote, voted: vote.votes.some((one) => one.id === id) } : null,
        gain: this.#gains.get(id) ?? 0,
      };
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
    const twist = !subject && twistEvery > 0 && number > 1 && number - this.#lastTwist >= twistEvery;
    if (twist) this.#lastTwist = number;
    const context = { subject, twist, final: number === this.#total, history: this.#history };
    const round = this.#supply.prepare(number, context, () => {
      // A saved round took the place of this guest's round: they are still owed one.
      if (subject && !round.subjectId) this.#featured.delete(subject.id);
      this.#onProgress(round);
    });
    this.#queue.push(round);
  }

  // Everyone who has answered the questions gets one round, spread over what is left of the game.
  #pickSubject(number) {
    const waiting = this.#standings().filter((player) => hasAnswered(player) && !this.#featured.has(player.id));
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
    if (this.phase === 'leaderboard' && this.#played.length) return this.#openShow();
    const next = this.#queue[0];
    if (!this.#held && next.answer && next.pictures.slice(0, 2).every(Boolean)) return this.#intro();
    if (this.phase !== 'waiting') {
      this.phase = 'waiting';
      this.#moment('waiting', { number: this.number + 1 });
    }
    this.#changed();
  }

  // What Santa brings before the leaderboard: a new joker for everyone, explained as it arrives,
  // or every other round their old ones back, for everyone but the first three.
  #nextGift() {
    const next = this.number + 1;
    const joker = JOKERS.find((one) => !this.#unlocked.has(one));
    // Whisper and Sabotage arrive before a round in which they can be played.
    if (joker && next >= this.#settings.jokerRounds[joker] && (joker === 'double' || !this.#queue[0].subjectId)) return { joker, players: [] };
    if (next < this.#refillAt || this.#queue[0].subjectId) return null; // given when they can all be played at once
    const standings = this.#standings();
    const lowest = standings.slice(-Math.max(1, standings.length - TOO_GOOD));
    const players = lowest.filter(({ id, score }) => score < standings[0].score && JOKERS.some((one) => this.#jokersOf(id)[one] === 'used'));
    return players.length ? { joker: null, players: players.map((player) => this.#card(player)) } : null;
  }

  #give(gift) {
    this.#gift = gift;
    if (gift.joker) this.#unlocked.add(gift.joker);
    else this.#refillAt = this.number + 1 + REFILL_EVERY;
    for (const { id } of gift.players) {
      const jokers = this.#jokersOf(id);
      if (jokers.sabotage === 'used') this.#hands.delete(id); // new tricks to choose from
      for (const joker of JOKERS) if (jokers[joker] === 'used') jokers[joker] = 'available';
    }
    this.#saveProgress();
    this.phase = 'gift';
    this.#moment('gift', { joker: gift.joker, names: gift.players.map(({ name }) => name) });
    this.#after(this.#settings.giftMs, () => this.#showLeaderboard());
    this.#changed();
  }

  // Everyone sees and hears who has played what on whom, one act after the other: first those who
  // have helped themselves, then the tricks in the order they were played, because it matters.
  #openShow() {
    const card = (id) => this.#card(this.#players.get(id));
    const together = (joker) => {
      const players = this.#played.filter((one) => one.joker === joker).map(({ by }) => card(by));
      return players.length ? [{ joker, players }] : [];
    };
    const tricks = this.#played.filter(({ trick }) => trick).map(({ by, aim, victim, trick }) => (trick === 'shield'
      ? { joker: 'shield', players: [card(by)], ...SHIELD }
      : { joker: 'trick', trick, by: card(by), aim: card(aim), bounced: victim !== aim, ...SABOTAGES[trick] }));
    this.#acts = [...together('double'), ...together('whisper'), ...tricks];
    this.#act = -1;
    this.phase = 'show';
    this.#nextAct();
  }

  #nextAct() {
    this.#act += 1;
    const act = this.#acts[this.#act];
    if (!act) return this.#advance();
    const spoken = this.#act < SPOKEN;
    if (spoken) this.#moment('act', act);
    this.#after(this.#settings.actMs * (spoken ? act.bounced ? 1.6 : 1 : 0.6), () => this.#nextAct());
    this.#changed();
  }

  #intro() {
    this.round = this.#queue.shift();
    this.number += 1;
    this.#fill();
    this.#guesses = [];
    this.#whispered.clear();
    this.#pranks.clear();
    this.#useJokers();
    this.#hinted.clear();
    this.#gains.clear();
    this.#result = null;
    this.#drying = false;
    this.#closing = false;
    this.#faces = this.#isVote ? this.#drawFaces() : [];
    this.#votes.clear();
    this.#quoted = false;
    this.#allIn = false;
    this.phase = 'intro';
    this.#moment('intro', { number: this.number, final: this.#isLastRound, twist: TWISTS[this.round.twist], category: this.#category });
    this.#after((this.round.twist ? this.#settings.twistMs : this.#settings.introMs) + (this.#isVote ? LOOK_AROUND_MS : 0), () => (this.#isVote ? this.#openVote() : this.#play()));
    this.#changed();
  }

  // A Double stays armed until the round is over and its points are given.
  #useJokers() {
    for (const { joker, by, victim, trick } of this.#played) {
      if (joker !== 'double') this.#jokersOf(by)[joker] = 'used';
      if (joker === 'whisper') this.#whispered.add(by);
      if (victim) this.#pranks.set(victim, [...this.#pranks.get(victim) ?? [], { by, trick }]);
    }
    this.#played = [];
  }

  // Everyone may know that the round is about a player, but never which one.
  get #category() {
    return announce(this.#isVote ? 'player' : this.round.category);
  }

  // ---- "Who said that?"

  get #isVote() {
    return Boolean(this.round?.subjectId);
  }

  // The guest and a few others, by name: neither the choice nor the order may give anything away.
  #drawFaces() {
    const others = this.#standings().filter(({ id }) => id !== this.round.subjectId);
    const mixed = others.map((player) => [this.#random(), player]).sort(([a], [b]) => a - b).map(([, player]) => player);
    const drawn = mixed.sort((a, b) => this.#isConnected(b.id) - this.#isConnected(a.id)).slice(0, FACES - 1);
    return [this.#players.get(this.round.subjectId), ...drawn].map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  get #voteView() {
    return { question: this.round.question, quote: this.#quoted ? this.round.quote : null, faces: this.#faces };
  }

  #openVote() {
    this.phase = 'playing';
    this.frame = 0;
    const total = this.#settings.voteMs;
    const tail = Math.round(total * (1 - QUOTE_FROM));
    this.#moment('question', { question: this.round.question });
    this.#after(total - tail, () => {
      this.#quote();
      this.#after(tail, () => this.#reveal(), { total });
      this.#changed();
    }, { tail, total });
    this.#changed();
  }

  #quote() {
    if (this.#quoted) return;
    this.#quoted = true;
    this.#moment('quote', { quote: this.round.quote });
  }

  // No need to wait once everyone has picked, except for a last look at the guest's words.
  #countVotes() {
    if (this.phase !== 'playing' || !this.#isVote || this.paused || this.#allIn) return;
    const voters = this.#here().filter(({ id }) => id !== this.round.subjectId);
    if (!voters.length || !voters.every(({ id }) => this.#votes.has(id))) return;
    this.#allIn = true;
    const last = Math.min(this.#left(), this.#quoted ? 2000 : 5000);
    this.#quote();
    this.#after(last, () => this.#reveal());
    this.#changed();
  }

  #scoreVote() {
    const { answer, subjectId, pictures, question, quote } = this.round;
    const double = this.#isLastRound ? 2 : 1;
    const votes = [...this.#votes].filter(([id]) => id !== subjectId).map(([id, vote]) => ({ id, vote }));
    const right = votes.filter(({ vote }) => vote === subjectId);
    const fooled = votes.length - right.length;
    const points = Math.min(MOST_FOOLED, fooled * FOOLED) * double;
    this.#award(subjectId, points);
    const result = {
      answer,
      picture: pictures[0],
      vote: { question, quote, faces: this.#faces, votes },
      finders: right.map(({ id }) => ({ id, name: this.#name(id), points: this.#win(id, RIGHT_VOTE * double) })),
      winner: null,
      funniest: null,
      silly: [],
      subject: { id: subjectId, name: this.#name(subjectId), points, fooled },
    };
    this.#remember({ solvedOnPicture: null, foundBy: right.length, players: votes.length, wrongGuesses: fooled });
    this.#jokers = new Map(this.#jokersAfterRound());
    return result;
  }

  // ---- Guessing

  #play() {
    this.phase = 'playing';
    // The two lowest scores get a hint, once there is a real gap to close.
    const standings = this.#standings();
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
    this.#moment('picture', { frame, review: this.round.review?.[frame] ?? null });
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
    if (guess.tricks.includes('bomb')) guess.cost = -this.#award(guess.playerId, -this.#worth(guess));
    if (guess.verdict === 'warm' && this.round.twist === 'warmth') this.#award(guess.playerId, WARM_GIFT);
    // The host teases every miss alike, or the voice would give near misses away.
    this.#moment('miss', { name: this.#name(guess.playerId), text: guess.text });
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
    if (this.#guesses.some(({ verdict }) => verdict === null)) return;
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
      verdict = await this.#judge({ round, text: guess.text, tricks: guess.tricks, language: this.#language(guess.playerId) });
    } catch (error) {
      console.error('The judge failed:', error.message);
      verdict = 'void';
    }
    if (round !== this.round || this.phase !== 'playing' || guess.verdict !== null) return;

    guess.verdict = verdict;
    // A guess that may be the answer but does not count must not stay on the TV, and must not pop
    // either: that would tell everyone it is wrong.
    guess.shown = !UNUSED.has(verdict);
    this.#conclude();
    this.#changed();
  }

  #reveal() {
    const isVote = this.#isVote;
    this.#result = isVote ? this.#scoreVote() : this.#score();
    this.#fill();
    this.phase = 'reveal';
    this.#moment(isVote ? 'unmask' : 'reveal', this.#result);
    this.#after(this.#settings.revealMs, () => this.#afterReveal());
    if (!isVote) this.#callJury();
    this.#changed();
  }

  // Hands out the points for finding the answer: the same for everyone who found it on this
  // picture. The first right guess to arrive is named first, even if a later one was judged sooner.
  #score() {
    const { round } = this;
    const finds = this.#finds;
    const [first] = finds;
    const result = {
      answer: round.answer,
      picture: round.pictures[4] ?? round.pictures.findLast(Boolean),
      vote: null,
      finders: finds.map((guess) => {
        const thief = this.#pranks.get(guess.playerId)?.find(({ trick }) => trick === 'thief')?.by;
        const share = this.#worth(guess) / (thief ? 2 : 1);
        if (thief && thief !== guess.playerId) this.#award(thief, share);
        return { id: guess.playerId, name: this.#name(guess.playerId), guessId: guess.id, frame: guess.frame, points: this.#win(guess.playerId, share), thief: thief ? this.#name(thief) : null };
      }),
      winner: null,
      funniest: null,
      silly: [],
      subject: null,
    };
    if (first) result.winner = { ...result.finders[0], text: first.text };
    this.#remember({
      solvedOnPicture: first ? first.frame + 1 : null,
      foundBy: finds.length,
      players: this.#standings().length,
      wrongGuesses: this.#guesses.filter(({ verdict }) => verdict === 'wrong').length,
    });
    return result;
  }

  #remember(outcome) {
    const { answer, category, subjectId, twist, question = null } = this.round;
    this.#history.push({ answer, category, guest: Boolean(subjectId), ...outcome });
    this.#players.save();
    this.#saveProgress();
    this.emit('played', { round: this.number, of: this.#total, category, answer, question, twist, ...outcome });
  }

  #saveProgress() {
    this.emit('progress', {
      number: this.number, total: this.#total, jokers: this.#jokersAfterRound(), featured: this.#playedGuests(), history: this.#history,
      unlocked: [...this.#unlocked], refillAt: this.#refillAt,
    });
  }

  // The jury names the funniest wrong guess, if one is really funny, and every silly one: those
  // that were not a real try. Without a jury, nobody wins and nobody loses.
  async #callJury() {
    const { round } = this;
    this.#prizesDue = true;
    const guesses = this.#guesses.filter(({ verdict }) => verdict === 'wrong' || verdict === 'warm').map(({ id, typed }) => ({ id, text: typed }));
    if (!guesses.length) return this.#closeJury();
    try {
      const verdict = await this.#jury({ answer: round.answer, category: round.category, guesses });
      if (round === this.round && this.#prizesDue) this.#settle(verdict);
    } catch (error) {
      console.error('The jury failed:', error.message);
      if (round === this.round) this.#closeJury();
    }
  }

  #closeJury() {
    if (this.#prizesDue) this.#settle({ funniest: [], silly: [] });
  }

  #settle({ funniest, silly }) {
    this.#prizesDue = false;
    const finders = new Set(this.#result.finders.map(({ id }) => id));
    const named = (ids) => this.#guesses.filter(({ id }) => ids.includes(id));
    const prize = (guess, points) => ({ id: guess.playerId, name: this.#name(guess.playerId), text: guess.text, points });
    const funny = named(funniest).find(({ playerId }) => !finders.has(playerId)); // nobody wins twice in a round
    const value = this.#value(this.frame);
    if (funny) this.#result.funniest = prize(funny, this.#win(funny.playerId, this.round.twist === 'comedy' ? value : value / 4));
    // A joke is a gamble: it wins if it is the funniest, and costs points if it is only silly.
    // A victim of sabotage has suffered enough, and their words look silly through no fault of theirs.
    this.#result.silly = named(silly).filter((guess) => guess !== funny && guess.verdict === 'wrong' && !guess.tricks.length).map((guess) => prize(guess, this.#award(guess.playerId, -COAL)));
    // A Double is spent on the round it was played for, win or lose.
    this.#jokers = new Map(this.#jokersAfterRound());
    this.#players.save();
    if (funny || this.#result.silly.length) this.#moment('prizes', { funniest: this.#result.funniest, silly: this.#result.silly });
    this.#changed();
  }

  // The guest a vote was about could not have used their Double, so they keep it.
  #jokersAfterRound() {
    return [...this.#jokers].map(([id, jokers]) => [id, { ...jokers, double: jokers.double === 'armed' && id !== this.round.subjectId ? 'used' : jokers.double }]);
  }

  // Points won, twice as many with a Double.
  #win(id, points) {
    return this.#award(id, this.#jokersOf(id).double === 'armed' ? points * 2 : points);
  }

  #afterReveal() {
    this.#closeJury();
    const gift = this.#isLastRound ? null : this.#nextGift();
    if (gift) this.#give(gift);
    else this.#showLeaderboard();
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
      guessed: this.#votes.has(player.id) || this.#guesses.some(({ playerId }) => playerId === player.id),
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
    const { twist } = this.round;
    const final = this.#isLastRound ? 2 : 1;
    if (twist === 'generous') return this.#settings.values[0] * final;
    return this.#settings.values[frame] * (twist === 'jackpot' && frame === 0 ? 2 : 1) * final;
  }

  // What a right answer would win this player.
  #worth({ playerId, frame }) {
    return this.#value(frame) / (this.#whispered.has(playerId) ? 2 : 1);
  }

  #whyNoGuess(id) {
    if (this.phase !== 'playing' || this.#isVote || this.#closing) return 'Wait for the next picture.';
    if (this.paused) return 'The game is paused.';
    const mine = this.#guesses.filter(({ playerId, verdict }) => playerId === id && !UNUSED.has(verdict));
    if (mine.some(({ frame }) => frame === this.frame)) return 'One guess per picture.';
    if (mine.length && this.#tricksOn(id).includes('arrow')) return 'You had one arrow, and it has flown.';
    return null;
  }

  // The one language this player must answer in, if any: from a sabotage, or from the French twist.
  // Two languages take turns, one picture each. Emojis have none.
  #language(id) {
    const tricks = this.#tricksOn(id);
    if (tricks.includes('emoji')) return null;
    const languages = tricks.map((trick) => SABOTAGES[trick].language).filter(Boolean);
    if (languages.length) return languages[this.frame % languages.length];
    return this.round.twist === 'french' && this.#standings().slice(0, 2).some((player) => player.id === id) ? 'French' : null;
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
