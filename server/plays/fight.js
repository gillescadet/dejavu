import { sum } from '../trivia.js';

const BETS_MS = 14_000;
const LEAST_BETS_MS = 5000; // enough to see who fights, even if everyone has already bet
const READY_MS = 4500;
const SCORE_MS = 3500;
const GRACE_MS = 1500; // a phone on a slow Wi-Fi still gets its result in
const WIN = 50;
const BET = 20;
const DRAW = 25;
const FASTEST_MS = 90; // nobody reacts faster than this: it was luck, or a trick
const TAPS_PER_SECOND = 15;

export const DUELS = {
  reflex: { title: 'Quick draw', icon: '⚡', text: 'Wait for the flash on your phone, then tap. Too early, and you lose!', runMs: 9000 },
  taps: { title: 'Tug of war', icon: '💪', text: 'Tap as fast as you can for six seconds!', runMs: 6000 },
  sum: { title: 'Brain storm', icon: '🧠', text: 'Quick maths: the first right answer wins!', runMs: 10_000 },
};

// Two players, three duels, and everyone else bets. The phones measure reactions themselves, so a
// slow network changes nothing.
export class Fight {
  #table;
  #fighters;
  #order;
  #step = 'bets';
  #bets = new Map(); // player id -> the fighter they believe in
  #wins;
  #number = -1;
  #duel = null; // { id, go, question, reports: Map, taps: Map }
  #last = null; // how the latest duel ended

  constructor(table, { fighters }) {
    this.#table = table;
    this.#fighters = fighters;
    this.#wins = new Map(fighters.map((id) => [id, 0]));
    this.#order = Object.keys(DUELS).map((id) => [table.random(), id]).sort(([a], [b]) => a - b).map(([, id]) => id);
  }

  open() {
    this.#table.after(BETS_MS, () => this.#next());
    this.#table.moment('bets', { fighters: this.#fighters.map((id) => this.#table.name(id)) });
  }

  // Returns null, or the reason it was refused.
  act(id, { bet, taps, ms, option, duel }) {
    if (bet !== undefined) {
      if (this.#step !== 'bets') return 'The bets are closed.';
      if (this.#fighters.includes(id)) return 'Fighters cannot bet.';
      if (!this.#fighters.includes(bet)) return 'Pick one of the two.';
      this.#bets.set(id, bet);
      this.#table.changed();
      this.#hurry();
      return null;
    }
    if (this.#step !== 'duel' || duel !== this.#number || !this.#fighters.includes(id)) return null; // too late to matter
    const { reports } = this.#duel;
    if (this.#duel.id === 'taps') {
      if (!Number.isFinite(taps)) return null;
      const most = Math.ceil((this.#table.elapsed() / 1000 + 0.5) * TAPS_PER_SECOND);
      this.#duel.taps.set(id, Math.max(this.#duel.taps.get(id) ?? 0, Math.min(Math.floor(taps), most)));
      this.#table.changed();
      return null;
    }
    if (reports.has(id) || !Number.isFinite(ms)) return null;
    if (this.#duel.id === 'reflex') reports.set(id, { ms, ok: ms >= FASTEST_MS });
    else reports.set(id, { ms: Math.max(0, ms), ok: option === this.#duel.question.right });
    this.#table.changed();
    if (reports.size === this.#fighters.length) this.#judge();
    return null;
  }

  // Someone left, or came back.
  hurry() {
    this.#hurry();
  }

  #hurry() {
    if (this.#step !== 'bets') return;
    const others = this.#table.here().filter(({ id }) => !this.#fighters.includes(id));
    if (others.length && others.every(({ id }) => this.#bets.has(id))) this.#table.shorten(Math.max(1500, LEAST_BETS_MS - this.#table.elapsed()));
  }

  #next() {
    this.#number += 1;
    const id = this.#order[this.#number] ?? 'reflex'; // sudden death
    this.#duel = { id, go: null, question: null, reports: new Map(), taps: new Map() };
    if (id === 'reflex') this.#duel.go = 2000 + Math.round(this.#table.random() * 3500);
    if (id === 'sum') {
      const { text, right, wrong } = sum(this.#table.random);
      const value = Number(right);
      const options = [...new Set([right, wrong, String(value + 2), String(Math.max(1, value - 3)), String(value + 5)])].slice(0, 4).map((one) => [this.#table.random(), one]).sort(([a], [b]) => a - b).map(([, one]) => one);
      this.#duel.question = { text, options, right: options.indexOf(right) };
    }
    this.#step = 'ready';
    this.#table.moment('duel', { ...DUELS[id], number: this.#number + 1, sudden: this.#number >= this.#order.length });
    this.#table.after(READY_MS, () => this.#run());
    this.#table.changed();
  }

  #run() {
    this.#step = 'duel';
    const { runMs } = DUELS[this.#duel.id];
    this.#table.after(runMs, () => this.#table.after(GRACE_MS, () => this.#judge()));
    this.#table.changed();
  }

  #judge() {
    const { id, reports, taps } = this.#duel;
    const [a, b] = this.#fighters;
    let winner = null;
    if (id === 'taps') {
      const difference = (taps.get(a) ?? 0) - (taps.get(b) ?? 0);
      winner = difference > 0 ? a : difference < 0 ? b : null;
    } else {
      const good = this.#fighters.filter((one) => reports.get(one)?.ok).sort((x, y) => reports.get(x).ms - reports.get(y).ms);
      if (good.length === 2 && reports.get(good[0]).ms === reports.get(good[1]).ms) winner = null;
      else winner = good[0] ?? null;
      if (id === 'reflex') for (const one of good) this.#table.react(one, reports.get(one).ms);
    }
    if (winner) this.#wins.set(winner, this.#wins.get(winner) + 1);
    this.#last = {
      duel: id, winner,
      scores: this.#fighters.map((one) => (id === 'taps' ? `${taps.get(one) ?? 0} taps`
        : !reports.has(one) ? 'No answer' : !reports.get(one).ok ? (id === 'reflex' ? 'Too early!' : 'Wrong!') : `${(reports.get(one).ms / 1000).toFixed(id === 'reflex' ? 3 : 1)} s`)),
    };
    this.#step = 'score';
    this.#table.moment('duelOver', { winner: winner && this.#table.name(winner) });
    const [first, second] = this.#fighters.map((one) => this.#wins.get(one));
    const decided = Math.max(first, second) === 2 || (this.#number >= 2 && first !== second) || this.#number >= 3;
    this.#table.after(SCORE_MS, () => (decided ? this.finish() : this.#next()));
    this.#table.changed();
  }

  finish() {
    const [a, b] = this.#fighters;
    const difference = this.#wins.get(a) - this.#wins.get(b);
    const champion = difference > 0 ? a : difference < 0 ? b : null;
    const person = (id, points) => ({ id, name: this.#table.name(id), ...this.#table.win(id, points) });
    const paid = champion ? [person(champion, WIN)] : this.#fighters.map((id) => person(id, DRAW));
    const believers = champion ? [...this.#bets].filter(([, bet]) => bet === champion).map(([id]) => person(id, BET)) : [];
    this.#table.finish({
      answer: champion ? this.#table.name(champion) : 'A draw',
      finders: [...paid, ...believers],
      fight: { champion, fighters: this.#cards(), believers: believers.map(({ id }) => id), bets: [...this.#bets].map(([id, bet]) => ({ id, bet })) },
    }, { foundBy: believers.length, players: this.#bets.size });
  }

  #cards() {
    return this.#fighters.map((id) => ({ id, name: this.#table.name(id), wins: this.#wins.get(id) }));
  }

  // `go`, the moment of the flash, is for the fighters' phones only: the TV must not beat them to it.
  #duelView(secret = false) {
    if (!this.#duel) return null;
    const { id, go, question, taps } = this.#duel;
    const { title, icon, text } = DUELS[id];
    return {
      id, number: this.#number, title, icon, text, sudden: this.#number >= this.#order.length,
      question: this.#step === 'duel' && question ? { text: question.text, options: question.options } : null,
      taps: id === 'taps' ? this.#fighters.map((one) => taps.get(one) ?? 0) : null,
      ...(secret && { go }),
    };
  }

  tvView() {
    return { step: this.#step, fighters: this.#cards(), bets: [...this.#bets].map(([id, bet]) => ({ id, bet })), duel: this.#duelView(), last: this.#step === 'score' ? this.#last : null };
  }

  phoneView(id) {
    const fighting = this.#fighters.includes(id);
    return {
      step: this.#step, fighting, fighters: this.#cards(), bet: this.#bets.get(id) ?? null, duel: this.#duelView(fighting),
      done: fighting && Boolean(this.#duel?.reports.has(id)),
      last: this.#step === 'score' ? this.#last : null,
    };
  }
}
