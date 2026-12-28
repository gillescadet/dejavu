import { EventEmitter } from 'node:events';
import { KINDS, TOPICS } from '../public/shared/kinds.js';
import { garble, isOnlyEmoji, SABOTAGES, SHIELD } from '../public/shared/sabotage.js';
import { awards, noStats } from './awards.js';
import { announce } from './categories.js';
import { hasAnswered } from './interviewer.js';
import { closest, judgeNumber, parseNumber } from './numbers.js';
import { makePlan } from './plan.js';
import { Fight } from './plays/fight.js';
import { Pin } from './plays/pin.js';
import { Race } from './plays/race.js';
import { TWISTS } from './twists.js';

const MAX_GUESS = 40;
const FAST = 0.6; // the "fast" twist shortens each picture to this share
const NEAR = 20; // for being close without finding it, paid at the reveal so that nothing leaks
const VERY_NEAR = 50; // the same, with the "warmth" twist
const CLOSEST = 40; // the best guess at a number that nobody has found
const CHOICE = 50; // for the right one of four answers
const CHOICE_FROM = 2; // on hard subjects, the third picture comes with four answers to choose from
const LAST_CHOICE_MS = 2500;
const FOUND_PICK = 20; // what the player who chose the answer earns for each person who finds it
const MOST_PICK = 100;
const PICK_AHEAD = 4; // how many rounds before theirs a player is asked for an answer
const POP_FROM = 0.8; // wrong balloons pop in the last part of each picture: 3 s of 15, too short to copy one
const ROUNDS_PER_PLAYER = 3;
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
const PLAYS = { fight: Fight, pin: Pin, race: Race }; // kinds of rounds that run by themselves
const JOKERS = ['double', 'whisper', 'sabotage']; // in the order they arrive
const REFILL_FROM = 5; // the first round before which the lowest scores may get their jokers back
const REFILL_EVERY = 2;
const TOO_GOOD = 3; // everyone gets them back but the first three
const HAND = 4; // how many tricks a Sabotage lets its owner choose from
const MOST_PRANKS = 3; // on the same victim, in one round
const SPOKEN = 6; // how many jokers the voice tells before a round; the TV plays them all

// The rules of the game and nothing else: no network, no AI, no files.
//
// `supply.prepare(number, { kind, ... }, onProgress)` returns a round that fills in over time:
//   { kind, answer, category, accept: { en, fr }, choices, whispers, hint, review, twist, pictures: [5 URLs or null] }
// or, for the other kinds (see public/shared/kinds.js):
//   number  the same, with { question, type, value, margin, unit }
//   pick    the same, with { pickerId }: the player who chose the answer
//   vote    { answer, question, quote, subjectId, pictures: [1 URL or null] }
//   pin     { place: { name, lat, lon, continent }, pictures: [1 URL or null] }
//   race    { questions }
// `judge({ round, text, tricks, language })` resolves to correct, warm, wrong or language (right, but not in the one imposed).
// `jury({ answer, category, guesses })` says which wrong guess is really funny, if any, and which are silly.
//
// Phases: lobby -> waiting -> intro -> playing -> reveal -> (midnight) -> (gift) -> leaderboard, with the
// ring -> (show) -> (waiting) -> intro ... -> leaderboard -> awards -> podium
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
  #plan = []; // the kind of every round
  #makePlan;
  #featured = new Set(); // guests who have already been an answer
  #orders = new Map(); // round number -> { playerId, topic, answer, promise, resolve }: what a player wants the others to guess
  #pickers = new Set(); // who has had their pick
  #fights = new Map(); // player id -> how many fights they have had
  #explained = new Set(); // the kinds whose rules have been told
  #stats = new Map(); // player id -> what the awards count
  #awards = [];
  #midnight = { at: null, now: false, done: false }; // the countdown, at the first leaderboard after `at`
  #newYear = null; // the round after midnight, which counts double
  #step = null; // where the midnight show is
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
  #play = null; // the fight, map or race being played
  #choice = null; // { options, picks: Map }, once four answers are on the phones
  #landed = false; // the ring has stopped, and the phones know what comes next
  #faces = []; // the players to choose from in "Who said that?"
  #removed = new Map(); // player id -> the wrong name a Whisper has taken away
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

  constructor({ players, settings, supply, judge, jury, isConnected = () => true, random = Math.random, saved = null, plan = makePlan }) {
    super();
    this.#players = players;
    this.#settings = settings;
    this.#supply = supply;
    this.#judge = judge;
    this.#jury = jury;
    this.#random = random;
    this.#makePlan = plan;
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

  #begin({ number, jokers, featured, history, unlocked = [], refillAt = REFILL_FROM, total = this.#planned, plan, pickers = [], explained = [], stats = [], midnightDone = false, newYear = null }) {
    this.#resumable = null;
    this.#total = total;
    const standings = this.#standings();
    this.#plan = plan ?? this.#makePlan({ total, guests: standings.filter(hasAnswered).length, players: standings.length, random: this.#random });
    this.#orders.clear();
    this.#pickers = new Set(pickers);
    this.#fights.clear();
    this.#explained = new Set(explained);
    this.#stats = new Map(stats);
    this.#awards = [];
    this.#midnight = { ...this.#midnight, now: false, done: midnightDone };
    this.#newYear = newYear;
    this.#play = null;
    this.#choice = null;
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
    this.#play?.hurry();
    this.#goIfReady();
    this.#changed();
  }

  // The host sets a time for the countdown (null for none), or asks for it at the next leaderboard.
  setMidnight(at) {
    this.#midnight = { at, now: false, done: this.#midnight.done && at === this.#midnight.at };
    this.#changed();
  }

  midnightNow() {
    if (['lobby', 'podium'].includes(this.phase)) return;
    this.#midnight = { ...this.#midnight, now: !this.#midnight.now };
    this.#changed();
  }

  get midnight() {
    return { at: this.#midnight.at, soon: this.#midnight.now, done: this.#midnight.done };
  }

  skip() {
    const { phase } = this;
    if (this.paused) this.resume();
    if (this.phase !== phase) return; // resuming was enough to move on
    if (this.#held) return this.release();
    if (this.phase === 'playing') return this.#play ? this.#play.finish() : this.#reveal();
    if (this.phase === 'midnight') return this.#afterMidnight();
    if (this.phase === 'leaderboard') return this.#isLastRound ? this.#openAwards() : this.#advance();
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
    if (this.phase === 'playing' && this.#isTyped) this.#score(); // whoever has found it keeps their points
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
    this.#play = null;
    this.#choice = null;
    this.#orders.clear();
    this.#midnight = { ...this.#midnight, now: false, done: false };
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
    this.#stats.delete(id);
    this.#changed();
  }

  // A phone came or went. Someone who left must not hold up the table.
  connectionsChanged() {
    this.#changed();
    this.#countVotes();
    if (this.phase === 'playing' && !this.paused) this.#play?.hurry();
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
    if (this.round.kind === 'number' && parseNumber(typed) === null) return 'Type a number.';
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
    if (this.#removed.get(id) === faceId) return 'Your Whisper says it is not them.';
    if (this.paused) return 'The game is paused.';
    if (id === faceId) return 'You cannot pick yourself.';
    if (!this.#faces.some((face) => face.id === faceId)) return 'Pick one of the faces.';
    this.#votes.set(id, faceId);
    this.#changed();
    this.#countVotes();
    return null;
  }

  // One of the four answers. It may change until the end, like a vote.
  choose(id, option) {
    if (this.phase !== 'playing' || !this.#choice) return 'There is nothing to choose right now.';
    if (this.paused) return 'The game is paused.';
    const refusal = this.#whyNoChoice(id);
    if (refusal) return refusal;
    if (!this.#choice.options.some((one) => one.id === option)) return 'Pick one of the four.';
    this.#choice.picks.set(id, option);
    this.#changed();
    this.#countVotes();
    return null;
  }

  #whyNoChoice(id) {
    if (this.round.pickerId === id) return 'You chose the answer. Let the others look for it.';
    if (this.#isSpent(id)) return 'You had one arrow, and it has flown.';
    return null;
  }

  // What this player does in a fight, on the map or in the race.
  play(id, message) {
    if (this.phase !== 'playing' || !this.#play) return 'Wait for the next round.';
    if (this.paused) return 'The game is paused.';
    return this.#play.act(id, message);
  }

  // The answer a player wants the others to look for. Asked a few rounds ahead, because it must be painted.
  pick(id, topic, answer) {
    const [, order] = this.#orderOf(id) ?? [];
    if (!order || order.answer) return 'It is not your turn to pick.';
    const text = typeof answer === 'string' ? answer.replace(/\s+/g, ' ').trim().slice(0, MAX_GUESS) : '';
    if (!Object.hasOwn(TOPICS, topic)) return 'Pick a topic first.';
    if (!text) return 'Type the answer they must find.';
    Object.assign(order, { topic, answer: text });
    order.resolve({ topic, answer: text });
    this.#changed();
    return null;
  }

  #orderOf(id) {
    return [...this.#orders].find(([number, { playerId }]) => playerId === id && number > this.number);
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
    if (this.#queue[0].pickerId === targetId) return `${this.#name(targetId)} chose the answer and is not guessing. Pick someone else.`;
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
    if (this.#queue[0].pickerId === id) return 'You chose the answer, so you are not guessing. Keep your jokers!';
    if (joker === 'whisper' && !KINDS[this.#queue[0].kind].whisper) return 'There is nothing to whisper in a fight. Keep it!';
    if (this.#jokersOf(id)[joker] !== 'available') return 'You have already played this joker.';
    return null;
  }

  // Four tricks drawn for each player when there are words to spoil; elsewhere, the few that make sense.
  #handOf(id) {
    const { tricks } = KINDS[this.#queue[0]?.kind ?? 'pictures'];
    if (tricks.length <= HAND) return tricks;
    if (!this.#hands.has(id)) this.#hands.set(id, tricks.map((trick) => [this.#random(), trick]).sort(([a], [b]) => a - b).slice(0, HAND).map(([, trick]) => trick));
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
      kind: round?.kind ?? null,
      firstOfYear: this.number === this.#newYear && phase !== 'lobby' ? this.#year : null,
      painted: this.#queue[0]?.pictures.filter(Boolean).length ?? 0,
      toPaint: this.#queue[0]?.pictures.length ?? 0,
      played: this.#history.map(({ kind }) => kind ?? 'pictures'), // the planets already visited
      midnightDone: this.#midnight.done,
      players: this.#standings().map((player) => this.#card(player)),
    };
    if (phase === 'lobby' && this.#resumable) view.resumeAt = this.#resumable.number + 1;
    if (phase === 'intro') Object.assign(view, { category: this.#category, twist, rules: this.#rules, ...this.#cast(round) });
    if (phase === 'playing' && this.#play) Object.assign(view, { category: this.#category, play: this.#play.tvView() });
    if (phase === 'midnight') view.midnight = { step: this.#step, year: this.#year };
    if (phase === 'awards') view.award = this.#awards[this.#act];
    if (phase === 'gift') view.gift = this.#gift;
    if (phase === 'show') Object.assign(view, { act: { number: this.#act, ...this.#acts[this.#act] }, leaderboard: this.#leaderboard });
    if (phase === 'playing' && this.#isVote) Object.assign(view, { category: this.#category, picture: round.pictures[0], vote: this.#voteView });
    if (phase === 'playing' && this.#isTyped) {
      Object.assign(view, {
        category: this.#category,
        twist,
        ...this.#cast(round),
        choice: this.#choice && { options: this.#choice.options.map(({ id, text }) => ({ id, text })), chosen: [...this.#choice.picks.keys()] },
        review: round.review?.[this.frame] ?? null,
        frame: this.frame,
        frames: this.#settings.values.length,
        picture: round.pictures[this.frame],
        value: this.#value(this.frame),
        nextValue: this.#nextValue,
        choiceNext: this.#choiceIsNext,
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
      view.landed = this.#landed;
      view.next = this.#next;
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
      kind: this.round?.kind ?? null,
      firstOfYear: this.number === this.#newYear && this.phase !== 'lobby' ? this.#year : null,
      pick: this.#pickView(id),
      jokers: Object.fromEntries(JOKERS.filter((joker) => this.#unlocked.has(joker)).map((joker) => [joker, this.#jokersOf(id)[joker]])),
    };
    const { round } = this;
    const pranks = ['intro', 'playing'].includes(this.phase) ? this.#pranks.get(id) ?? [] : [];
    view.pranks = pranks.map(({ by, trick }) => ({ id: trick, by: this.#name(by), own: by === id, ...SABOTAGES[trick] }));
    if (this.phase === 'leaderboard') view.landed = this.#landed;
    if (this.phase === 'leaderboard' && !this.#isLastRound && this.#landed) {
      view.next = this.#next;
      view.noJoker = this.#queue[0].pickerId === id;
      if (this.#unlocked.has('sabotage')) {
        view.hand = this.#handOf(id);
        view.shielded = this.#played.some(({ by, trick }) => by === id && trick === 'shield');
        view.targets = standings.filter((other) => other.id !== id && other.id !== this.#queue[0].pickerId).map((other) => ({ id: other.id, name: other.name }));
      }
    }
    if (this.phase === 'gift') view.gift = { joker: this.#gift.joker, mine: !this.#gift.joker && this.#gift.players.some((player) => player.id === id), names: this.#gift.players.map(({ name }) => name) };
    if (this.phase === 'intro' || this.phase === 'playing') {
      view.category = this.#category;
      view.twist = round.twist && { id: round.twist, ...TWISTS[round.twist] };
      view.rules = this.#rules;
      view.subject = round.subjectId === id;
      view.picker = round.pickerId ? { name: this.#name(round.pickerId), mine: round.pickerId === id } : null;
      view.fighting = round.fighters?.includes(id) ?? false;
      view.hint = this.#hinted.has(id) ? round.hint : null;
      view.language = this.#isTyped ? this.#language(id) : null;
    }
    if (this.phase === 'playing' && this.#play) view.play = this.#play.phoneView(id);
    if (this.phase === 'midnight') view.midnight = { step: this.#step, year: this.#year };
    if (this.phase === 'awards') view.award = { ...this.#awards[this.#act], mine: this.#awards[this.#act].player.id === id };
    if (this.phase === 'playing' && this.#isVote) view.vote = { ...this.#voteView, mine: this.#votes.get(id) ?? null, removed: this.#removed.get(id) ?? null };
    if (this.phase === 'playing' && this.#isTyped) {
      const mine = this.#guesses.filter((guess) => guess.playerId === id);
      const latest = mine.at(-1);
      Object.assign(view, {
        frame: this.frame,
        frames: this.#settings.values.length,
        value: this.#value(this.frame),
        nextValue: this.#nextValue,
        choiceNext: this.#choiceIsNext,
        choice: this.#choice && { options: this.#choice.options.map(({ id: option, text }) => ({ id: option, text })), mine: this.#choice.picks.get(id) ?? null, refusal: this.#whyNoChoice(id), value: this.#choiceValue(id) },
        refusal: this.#whyNoGuess(id),
        guess: latest && { text: latest.text, verdict: latest.popped || UNUSED.has(latest.verdict) ? latest.verdict : null, cost: latest.cost, current: latest.frame === this.frame },
        closing: this.#closing,
        whisper: this.#whispered.has(id) ? round.whispers?.[this.frame] ?? null : null,
      });
    }
    if (this.phase === 'reveal') {
      const { answer, winner, finders, funniest, silly, near, best, subject, vote, choice, picker, fight, pin, race } = this.#result;
      const has = (list) => list.some((one) => one.id === id);
      const prize = winner?.id === id ? 'first' : has(finders) ? 'right' : funniest?.id === id ? 'funniest' : has(best) ? 'closest' : has(near) ? 'near' : null;
      const mine = race?.ranking.find((one) => one.id === id);
      view.result = {
        kind: round.kind, answer, prize,
        winner: winner?.name ?? null,
        found: finders.length,
        text: prize === 'funniest' ? funniest.text : null,
        silly: silly.filter((guess) => guess.id === id).map(({ text }) => text),
        subject: subject?.id === id,
        fooled: subject?.fooled ?? null,
        vote: vote ? { quote: vote.quote, voted: vote.votes.some((one) => one.id === id) } : null,
        chose: choice ? choice.picks.some((one) => one.id === id) : null,
        picker: picker?.id === id,
        fight: fight ? { fought: has(fight.fighters), bet: has(fight.bets), draw: !fight.champion, champion: fight.champion === id } : null,
        km: pin?.pins.find((one) => one.id === id)?.km ?? null,
        rank: mine ? mine.rank : null,
        gain: this.#gains.get(id) ?? 0,
      };
    }
    if (this.phase === 'leaderboard') Object.assign(view, { ready: this.#ready.has(id), final: this.#isLastRound });
    return view;
  }

  // ---- Rounds

  // Round N is asked for as soon as the result of round N-2 is known and the painter is free.
  // That is early enough to keep waits short, and late enough to follow how the table is doing.
  // Rounds that need no painting do not count, so the painter works ahead while they are played.
  #fill() {
    this.#callPickers();
    const isPainted = ({ pictures }) => pictures.every(Boolean);
    const ahead = () => 2 + this.#queue.filter(({ pictures }) => !pictures.length).length;
    while (this.#requested < this.#total && this.#requested < this.#history.length + ahead() && this.#queue.every(isPainted)) this.#prepare(this.#requested + 1);
  }

  #prepare(number) {
    this.#requested = number;
    let kind = this.#plan[number - 1] ?? 'pictures';
    const guests = this.#standings().filter((player) => hasAnswered(player) && !this.#featured.has(player.id));
    const order = this.#orders.get(number);
    if (kind === 'vote' && !guests.length) kind = 'pictures';
    if (kind === 'pick' && !order) kind = 'pictures';
    if (kind === 'fight' && this.#standings().length < 2) kind = 'number';
    const { twistEvery } = this.#settings;
    const twist = Boolean(KINDS[kind].typed) && twistEvery > 0 && number > 1 && number - this.#lastTwist >= twistEvery;
    if (twist) this.#lastTwist = number;
    if (kind === 'fight') {
      this.#queue.push({ kind, answer: null, category: null, pictures: [], fighters: null });
      return;
    }
    const context = {
      kind, twist, final: number === this.#total, history: this.#history,
      guests: kind === 'vote' ? guests : [],
      picker: kind === 'pick' ? { id: order.playerId, name: this.#name(order.playerId), choice: order.promise } : null,
    };
    let round = null;
    let subject = null;
    // The writer chooses the guest. If a saved round has to step in, that guest may still be chosen later.
    const known = () => {
      if (!round || round.subjectId === subject) return;
      this.#featured.delete(subject);
      subject = round.subjectId;
      if (subject) this.#featured.add(subject);
    };
    round = this.#supply.prepare(number, context, () => { known(); this.#onProgress(round); });
    known();
    this.#queue.push(round);
  }

  // Whoever chooses an answer is asked a few rounds ahead, once every guest of "Who said that?" is
  // known: each player gets one or the other. Only their own phone says so.
  #callPickers() {
    const pending = this.#plan.some((kind, index) => kind === 'vote' && index >= this.#requested) || this.#queue.some(({ kind, subjectId }) => kind === 'vote' && !subjectId);
    if (pending) return;
    const last = Math.min(this.#total, this.number + PICK_AHEAD);
    for (let number = Math.max(this.number, this.#requested) + 1; number <= last; number += 1) {
      if (this.#plan[number - 1] !== 'pick' || this.#orders.has(number)) continue;
      const here = this.#here();
      const waiting = here.filter(({ id }) => !this.#pickers.has(id));
      const choice = [waiting.filter(({ id }) => !this.#featured.has(id)), waiting, here].find(({ length }) => length);
      if (!choice) return;
      const { id } = choice[Math.floor(this.#random() * choice.length)];
      this.#pickers.add(id);
      this.#orders.set(number, { playerId: id, topic: null, answer: null, ...Promise.withResolvers() });
    }
  }

  // For the one who chooses, and nobody else.
  #pickView(id) {
    const [number, order] = this.#orderOf(id) ?? [];
    if (!order) return null;
    const round = this.#queue.find((one) => one.pickerId === id);
    if (number <= this.#requested && !round) return null; // too late: the AI chose for them
    return { topic: order.topic, answer: order.answer, final: round?.answer ?? null, soon: number - this.number };
  }

  #onProgress(round) {
    if (round !== this.round && !this.#queue.includes(round)) return; // left over from an earlier game
    this.#fill();
    if (round === this.#queue[0] && this.phase === 'waiting') return this.#advance();
    if (round === this.round && this.#drying && round.pictures[this.frame + 1]) return this.#nextFrame();
    this.#changed();
  }

  #advance() {
    if (this.#isLastRound) return this.#openAwards();
    if (this.phase === 'leaderboard' && this.#played.length) return this.#openShow();
    if (!this.#held && this.#isPlayable(this.#queue[0])) return this.#intro();
    if (this.phase !== 'waiting') {
      this.phase = 'waiting';
      this.#moment('waiting', { number: this.number + 1 });
    }
    this.#changed();
  }

  #isPlayable({ kind, answer, place, questions, pictures }) {
    if (kind === 'fight') return true;
    if (kind === 'race') return Boolean(questions);
    if (kind === 'pin') return Boolean(place) && pictures.every(Boolean);
    return Boolean(answer) && pictures.slice(0, 2).every(Boolean);
  }

  // What the ring stops on: what everyone may know of the next round before choosing a joker.
  get #next() {
    const round = this.#queue[0];
    if (!round) return null;
    const { title, icon } = this.#categoryOf(round);
    return { kind: round.kind, title, icon, ...this.#cast(round) };
  }

  // The players a round puts in the spotlight.
  #cast({ fighters, pickerId }) {
    const card = (id) => this.#card(this.#players.get(id));
    return { fighters: fighters?.map(card) ?? null, picker: pickerId ? card(pickerId) : null };
  }

  // Those who have fought the least come first, and never twice the same two if it can be helped.
  #drawFighters() {
    const pool = this.#here().length >= 2 ? this.#here() : this.#standings();
    const drawn = pool.map(({ id }) => ({ id, order: (this.#fights.get(id) ?? 0) + this.#random() * 0.99 })).sort((a, b) => a.order - b.order).slice(0, 2).map(({ id }) => id);
    for (const id of drawn) this.#fights.set(id, (this.#fights.get(id) ?? 0) + 1);
    return drawn;
  }

  // What the stars bring before the leaderboard: a new joker for everyone, explained as it arrives,
  // or every other round their old ones back, for everyone but the first three.
  #nextGift() {
    const next = this.number + 1;
    const joker = JOKERS.find((one) => !this.#unlocked.has(one));
    const canWhisper = Boolean(KINDS[this.#queue[0].kind].whisper);
    if (joker && next >= this.#settings.jokerRounds[joker] && (joker !== 'whisper' || canWhisper)) return { joker, players: [] };
    if (next < this.#refillAt || !canWhisper) return null; // given when they can all be played at once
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
    this.#play = null;
    this.#choice = null;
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
    this.#removed.clear();
    if (this.#isVote) for (const id of this.#whispered) this.#removeName(id);
    this.#quoted = false;
    this.#allIn = false;
    this.phase = 'intro';
    // The rules of a new kind of round are told the first time it comes up.
    const { kind, twist, pickerId } = this.round;
    if (kind === 'fight') this.round.fighters ??= this.#drawFighters(); // no ring has drawn them, in round 1 or after a restart
    const rules = this.#rules;
    this.#moment('intro', {
      number: this.number, final: this.#isLastRound, kind, rules, twist: TWISTS[twist], category: this.#category,
      firstOfYear: this.number === this.#newYear ? this.#year : null,
      picker: pickerId ? this.#name(pickerId) : null, fighters: this.round.fighters?.map((id) => this.#name(id)) ?? null,
    });
    const { introMs, twistMs, rulesMs } = this.#settings;
    this.#after((twist ? twistMs : introMs) + (rules ? rulesMs : 0) + (this.#isVote ? LOOK_AROUND_MS : 0), () => {
      this.#explained.add(kind);
      this.#open();
    });
    this.#changed();
  }

  get #rules() {
    const { kind } = this.round;
    return this.#explained.has(kind) ? null : KINDS[kind].rules ?? null;
  }

  #open() {
    if (this.#isVote) return this.#openVote();
    if (this.#isTyped) return this.#openGuessing();
    this.phase = 'playing';
    this.#play = new PLAYS[this.round.kind](this.#table, this.round);
    this.#play.open();
    this.#changed();
  }

  // What a fight, a map or a race may do with the game. They keep no clock and no score of their own.
  get #table() {
    const { round } = this;
    const mine = (action) => (...values) => { if (round === this.round && this.phase === 'playing') action(...values); };
    return {
      settings: this.#settings,
      random: this.#random,
      here: () => this.#here().map(({ id, name }) => ({ id, name })),
      name: (id) => this.#name(id),
      whispers: (id) => this.#whispered.has(id),
      tricksOn: (id) => this.#tricksOn(id),
      after: mine((ms, action, options) => this.#after(ms, action, options)),
      shorten: mine((ms) => this.#shorten(ms)),
      elapsed: () => (this.#timer ? this.#timer.duration - this.#left() : 0),
      changed: () => this.#changed(),
      moment: (type, details) => this.#moment(type, details),
      win: (id, points) => {
        const thief = this.#thiefOf(id);
        return { points: this.#win(id, points * this.#factor), thief: thief ? this.#name(thief) : null };
      },
      react: (id, ms) => { const stats = this.#statsOf(id); stats.reaction = Math.min(stats.reaction ?? Infinity, Math.round(ms)); },
      near: (id, km) => { const stats = this.#statsOf(id); stats.pin = Math.min(stats.pin ?? Infinity, km); },
      finish: mine((result, outcome) => this.#closePlay(result, outcome)),
    };
  }

  #closePlay(result, outcome) {
    this.#result = { ...this.#noResult, picture: null, ...result };
    this.#play = null;
    this.#remember({ solvedOnPicture: null, wrongGuesses: 0, ...outcome });
    this.#jokers = new Map(this.#jokersAfterRound());
    this.#fill();
    this.phase = 'reveal';
    this.#moment('over', { kind: this.round.kind, result: this.#result });
    this.#after(this.#settings.revealMs, () => this.#afterReveal());
    this.#changed();
  }

  // What every result has, whatever the round was.
  get #noResult() {
    return { kind: this.round.kind, answer: null, picture: null, winner: null, finders: [], funniest: null, silly: [], near: [], best: [], subject: null, vote: null, choice: null, picker: null, fight: null, pin: null, race: null };
  }

  // A Double stays armed until the round is over and its points are given.
  #useJokers() {
    for (const { joker, by, victim, trick } of this.#played) {
      if (joker !== 'double') this.#jokersOf(by)[joker] = 'used';
      if (joker === 'whisper') this.#whispered.add(by);
      if (!victim) continue;
      this.#pranks.set(victim, [...this.#pranks.get(victim) ?? [], { by, trick }]);
      this.#statsOf(victim).suffered += 1;
    }
    this.#played = [];
  }

  get #category() {
    return this.#categoryOf(this.round);
  }

  // Everyone may know that the round is about a player, but never which one.
  #categoryOf({ kind, category, question, rule, unit }) {
    if (kind === 'vote') return announce('player');
    if (kind === 'number') return { id: 'number', icon: KINDS.number.icon, title: question ?? KINDS.number.title, question: question ?? 'Which number?', rule: rule ?? null, unit: unit ?? null };
    if (kind === 'pictures' || kind === 'pick') return announce(category);
    const { title, icon } = KINDS[kind];
    return { id: kind, title, icon, question: title };
  }

  // Rounds in which everyone types what they see.
  get #isTyped() {
    return Boolean(this.round && KINDS[this.round.kind].typed);
  }

  // ---- "Who said that?"

  get #isVote() {
    return this.round?.kind === 'vote';
  }

  #removeName(id) {
    const wrong = this.#faces.filter((face) => face.id !== id && face.id !== this.round.subjectId);
    if (wrong.length) this.#removed.set(id, wrong[Math.floor(this.#random() * wrong.length)].id);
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
    if (this.#choice) return this.#countChoices();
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
    const votes = [...this.#votes].filter(([id]) => id !== subjectId).map(([id, vote]) => ({ id, vote }));
    const right = votes.filter(({ vote }) => vote === subjectId);
    const fooled = votes.length - right.length;
    const points = this.#award(subjectId, Math.min(MOST_FOOLED, fooled * FOOLED) * this.#factor);
    this.#statsOf(subjectId).fooled += fooled;
    const worth = (id) => (RIGHT_VOTE * this.#factor) / (this.#whispered.has(id) ? 2 : 1);
    const result = {
      ...this.#noResult,
      answer,
      picture: pictures[0],
      vote: { question, quote, faces: this.#faces, votes },
      finders: right.map(({ id }) => this.#prize(id, worth(id))),
      subject: { id: subjectId, name: this.#name(subjectId), points, fooled },
    };
    for (const { id, vote } of votes) if (vote !== subjectId && this.#tricksOn(id).includes('bomb')) this.#award(id, -worth(id));
    this.#remember({ solvedOnPicture: null, foundBy: right.length, players: votes.length, wrongGuesses: fooled });
    this.#jokers = new Map(this.#jokersAfterRound());
    return result;
  }

  // ---- Guessing

  #openGuessing() {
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

  // Hard subjects come with four answers from the third picture on, so that more people find them.
  get #hasChoices() {
    return this.round.kind !== 'number' && (this.round.choices?.length ?? 0) > 0;
  }

  get #choiceIsNext() {
    return this.#hasChoices && !this.#choice && this.frame + 1 === CHOICE_FROM;
  }

  get #nextValue() {
    if (this.#choice || this.frame >= this.#lastFrame) return null;
    return this.#choiceIsNext ? CHOICE * this.#factor : this.#value(this.frame + 1);
  }

  #nextFrame() {
    if (this.#choiceIsNext) this.#openChoice();
    else this.#show(this.frame + 1);
  }

  #openChoice() {
    this.frame = CHOICE_FROM;
    this.#drying = false;
    this.#closing = false;
    this.#allIn = false;
    const texts = [{ text: this.round.answer, right: true }, ...this.round.choices.map((text) => ({ text, right: false }))];
    const mixed = texts.map((one) => [this.#random(), one]).sort(([a], [b]) => a - b).map(([, one], id) => ({ id, ...one }));
    this.#choice = { options: mixed, picks: new Map() };
    this.#moment('choice', { options: mixed.map(({ text }) => text) });
    this.#after(this.#settings.choiceMs, () => this.#reveal());
    this.#changed();
  }

  #choiceValue(id) {
    return (CHOICE * this.#factor) / (this.#whispered.has(id) ? 2 : 1);
  }

  #countChoices() {
    if (this.phase !== 'playing' || this.paused || this.#allIn) return;
    const choosing = this.#here().filter(({ id }) => !this.#whyNoChoice(id));
    if (!choosing.length || !choosing.every(({ id }) => this.#choice.picks.has(id))) return;
    this.#allIn = true;
    this.#shorten(LAST_CHOICE_MS);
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
    if (this.paused || this.phase !== 'playing' || !this.#closing || this.#drying || this.#choice) return;
    if (this.#guesses.some(({ verdict }) => verdict === null)) return;
    for (const guess of this.#guesses) if (WRONG.has(guess.verdict) && !guess.popped) this.#pop(guess);
    if (this.#finds.length || this.frame === this.#lastFrame) return this.#reveal();
    if (this.round.pictures[this.frame + 1]) return this.#nextFrame();
    this.stop();
    this.#drying = true;
  }

  async #rule(guess) {
    const { round } = this;
    let verdict;
    try {
      verdict = round.kind === 'number' ? judgeNumber(round, guess.text) : await this.#judge({ round, text: guess.text, tricks: guess.tricks, language: this.#language(guess.playerId) });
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
    if (!isVote && this.round.kind !== 'number') this.#callJury(); // there is no joke in a number
    this.#changed();
  }

  // Hands out the points for finding the answer: the same for everyone who found it on this
  // picture. The first right guess to arrive is named first, even if a later one was judged sooner.
  #score() {
    const { round } = this;
    const finds = this.#finds;
    const [first] = finds;
    const chosen = this.#choice ? [...this.#choice.picks].map(([id, option]) => ({ id, option })) : [];
    const rightOption = this.#choice?.options.find(({ right }) => right).id;
    const lucky = chosen.filter(({ option }) => option === rightOption);
    const finders = this.#choice
      ? lucky.map(({ id }) => this.#prize(id, this.#choiceValue(id)))
      : finds.map((guess) => ({ ...this.#prize(guess.playerId, this.#worth(guess)), guessId: guess.id, frame: guess.frame }));
    for (const { id, option } of chosen) if (option !== rightOption && this.#tricksOn(id).includes('bomb')) this.#award(id, -this.#choiceValue(id));
    for (const { playerId, frame } of finds) if (frame === 0) this.#statsOf(playerId).eagle += 1;

    // Nobody has the number: the nearest guess wins. Then everyone who was close gets a little something.
    const found = new Set(finders.map(({ id }) => id));
    const nearest = round.kind === 'number' && !finders.length ? closest(round.value, this.#guesses.filter(({ verdict }) => WRONG.has(verdict))) : [];
    const best = nearest.filter((guess, index) => nearest.findIndex(({ playerId }) => playerId === guess.playerId) === index)
      .map((guess) => ({ ...this.#prize(guess.playerId, CLOSEST * this.#factor), text: guess.text }));
    for (const { id } of best) found.add(id);
    const warm = [...new Set(this.#guesses.filter(({ verdict, playerId }) => verdict === 'warm' && !found.has(playerId)).map(({ playerId }) => playerId))];
    const near = warm.map((id) => this.#prize(id, (round.twist === 'warmth' ? VERY_NEAR : NEAR) * this.#factor));

    const { pickerId } = round;
    const result = {
      ...this.#noResult,
      answer: round.answer,
      picture: round.pictures[4] ?? round.pictures.findLast(Boolean),
      finders, near, best,
      choice: this.#choice && { options: this.#choice.options.map(({ id, text }) => ({ id, text })), right: rightOption, picks: chosen },
      picker: pickerId ? { id: pickerId, name: this.#name(pickerId), points: this.#award(pickerId, Math.min(MOST_PICK, finders.length * FOUND_PICK) * this.#factor) } : null,
    };
    if (first) result.winner = { ...finders[0], text: first.text };
    this.#remember({
      solvedOnPicture: first ? first.frame + 1 : lucky.length ? CHOICE_FROM + 1 : null,
      foundBy: finders.length,
      players: this.#standings().length - (pickerId ? 1 : 0),
      wrongGuesses: this.#guesses.filter(({ verdict }) => verdict === 'wrong').length,
      ...(this.#choice && { chosen: true }),
    });
    this.#players.save();
    return result;
  }

  // Points for one player, with the raccoon that may be on their back.
  #prize(id, points) {
    const thief = this.#thiefOf(id);
    return { id, name: this.#name(id), points: this.#win(id, points), thief: thief && thief !== id ? this.#name(thief) : null };
  }

  #thiefOf(id) {
    return this.#pranks.get(id)?.find(({ trick }) => trick === 'thief')?.by ?? null;
  }

  #remember(outcome) {
    const { kind, category, twist, question = null, place } = this.round;
    const answer = this.round.answer ?? place?.name ?? this.#result?.answer ?? null;
    this.#history.push({ kind, answer, category, ...outcome });
    this.#players.save();
    this.#saveProgress();
    this.emit('played', { round: this.number, of: this.#total, kind, category, answer, question, twist, ...outcome });
  }

  #saveProgress() {
    this.emit('progress', {
      number: this.number, total: this.#total, jokers: this.#jokersAfterRound(), featured: this.#playedGuests(), history: this.#history,
      unlocked: [...this.#unlocked], refillAt: this.#refillAt, plan: this.#plan, pickers: this.#playedPickers(), explained: [...this.#explained],
      stats: [...this.#stats], midnightDone: this.#midnight.done, newYear: this.#newYear,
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
    if (funny) {
      this.#result.funniest = prize(funny, this.#win(funny.playerId, this.round.twist === 'comedy' ? value : value / 4));
      this.#statsOf(funny.playerId).funniest += 1;
    }
    // A joke is a gamble: it wins if it is the funniest, and costs points if it is only silly.
    // A victim of sabotage has suffered enough, and their words look silly through no fault of theirs.
    this.#result.silly = named(silly).filter((guess) => guess !== funny && guess.verdict === 'wrong' && !guess.tricks.length).map((guess) => prize(guess, this.#award(guess.playerId, -COAL)));
    for (const { id } of this.#result.silly) this.#statsOf(id).duds += 1;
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

  // Points won, twice as many with a Double. A raccoon takes its half before.
  #win(id, points) {
    const thief = this.#thiefOf(id);
    const share = points / (thief ? 2 : 1);
    if (thief && thief !== id) this.#award(thief, share);
    return this.#award(id, this.#jokersOf(id).double === 'armed' ? share * 2 : share);
  }

  #afterReveal() {
    this.#closeJury();
    const { at, now, done } = this.#midnight;
    if (!done && !this.#isLastRound && (now || (at !== null && Date.now() >= at))) return this.#openMidnight();
    this.#afterMidnight();
  }

  // The countdown of the host, whatever the real time is. It never cuts a round, and the next one counts double.
  #openMidnight() {
    this.#midnight = { ...this.#midnight, now: false, done: true };
    this.#newYear = this.number + 1;
    this.phase = 'midnight';
    const { soonMs, countMs, partyMs } = this.#settings.midnight;
    const stage = (step, ms, next) => {
      this.#step = step;
      this.#moment('midnight', { step, year: this.#year });
      this.#after(ms, next);
      this.#changed();
    };
    stage('soon', soonMs, () => stage('count', countMs, () => stage('party', partyMs, () => this.#afterMidnight())));
  }

  // The year that begins at the next midnight of December 31.
  get #year() {
    const today = new Date();
    return today.getFullYear() + (today.getMonth() >= 9 ? 1 : 0);
  }

  #afterMidnight() {
    this.#step = null;
    const gift = this.#isLastRound ? null : this.#nextGift();
    if (gift) this.#give(gift);
    else this.#showLeaderboard();
  }

  #showLeaderboard() {
    this.#rank();
    this.phase = 'leaderboard';
    this.#ready.clear();
    this.#landed = false;
    const next = this.#queue[0];
    if (next?.kind === 'fight') next.fighters ??= this.#drawFighters();
    this.#moment('leaderboard', { rows: this.#leaderboard, final: this.#isLastRound });
    if (this.#isLastRound) this.#after(this.#settings.lastLeaderboardMs, () => this.#openAwards());
    else {
      // First the scores, then the ring stops on what comes next, and the phones may play their jokers.
      this.#after(this.#settings.leaderboardMs, () => {
        this.#landed = true;
        this.#moment('ring', this.#next);
        this.#changed();
        this.#goIfReady();
      });
    }
    this.#changed();
  }

  // Small honours before the podium. They give no points.
  #openAwards() {
    this.#awards = awards(this.#stats).filter(({ player }) => this.#present.has(player)).map((award) => ({ ...award, player: this.#card(this.#players.get(award.player)) }));
    this.#act = -1;
    this.#nextAward();
  }

  #nextAward() {
    this.#act += 1;
    const award = this.#awards[this.#act];
    if (!award) return this.#podium();
    this.phase = 'awards';
    this.#moment('award', { ...award, number: this.#act, of: this.#awards.length });
    this.#after(this.#settings.awardMs, () => this.#nextAward());
    this.#changed();
  }

  // The next round starts once every connected player has tapped Ready, and the ring has stopped.
  // The host can always skip.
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

  #playedPickers() {
    const waiting = [...this.#orders].filter(([number]) => number > this.number).map(([, { playerId }]) => playerId);
    return [...this.#pickers].filter((id) => !waiting.includes(id));
  }

  #statsOf(id) {
    if (!this.#stats.has(id)) this.#stats.set(id, noStats());
    return this.#stats.get(id);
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

  // Everything counts double in the first round of the year, and in the last one, except that the
  // race has big prizes of its own.
  get #factor() {
    return (this.number === this.#newYear ? 2 : 1) * (this.#isLastRound && this.round.kind !== 'race' ? 2 : 1);
  }

  #value(frame) {
    const { twist } = this.round;
    if (twist === 'generous') return this.#settings.values[0] * this.#factor;
    return this.#settings.values[frame] * (twist === 'jackpot' && frame === 0 ? 2 : 1) * this.#factor;
  }

  // What a right answer would win this player.
  #worth({ playerId, frame }) {
    return this.#value(frame) / (this.#whispered.has(playerId) ? 2 : 1);
  }

  #isSpent(id) {
    return this.#tricksOn(id).includes('arrow') && this.#guesses.some(({ playerId, verdict }) => playerId === id && !UNUSED.has(verdict));
  }

  #whyNoGuess(id) {
    if (this.phase !== 'playing' || !this.#isTyped || this.#closing || this.#choice) return 'Wait for the next picture.';
    if (this.paused) return 'The game is paused.';
    if (this.round.pickerId === id) return 'You chose the answer. Let the others look for it.';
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

  // Returns what really changed: a score never goes below zero, and has no halves.
  #award(id, points) {
    const player = this.#players.get(id);
    const before = player.score;
    player.score = Math.max(0, before + Math.round(points));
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

  // Ends the current step sooner, never later.
  #shorten(ms) {
    if (!this.#timer || this.#left() <= ms) return;
    const { action } = this.#timer;
    this.#after(ms, action);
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
