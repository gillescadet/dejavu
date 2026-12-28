const GRID_MS = 6000;
const TICK_MS = 250;
const FINISH = 100; // how long the track is
const STEP = 6; // for a right answer
const SLIDE = 3; // backwards, for a wrong one: picking at random must not pay
const STALL_MS = 1500;
const BOOST_EVERY = 4; // right answers
const BOOST_MS = 3000;
const BOOST_GRACE_MS = 1200;
const TAPS_FOR_ONE = 4;
const BEST_BOOST = 9;
const HIT = 8; // what an asteroid costs
const HIT_STALL_MS = 3500;
const PRIZES = [200, 150, 120, 100, 80, 60, 40, 20];
const WHISPERS = [2, 6, 10]; // the questions, counted from 0, whose wrong answer is removed for a Whisper
const AT_LEAST_MS = 5000; // the race goes on after the first arrival, so that others can finish

// The finale. Everyone gets the same questions, each at their own pace, and the rockets follow on
// the TV. One tick runs everything, so that pausing the game pauses the race.
export class Race {
  #table;
  #questions;
  #rockets = new Map();
  #step = 'grid';
  #clock = 0;
  #arrivals = 0;
  #endsAt;

  constructor(table, { questions }) {
    this.#table = table;
    this.#questions = questions;
    this.#endsAt = table.settings.raceMs;
    for (const { id } of table.here()) this.#join(id);
  }

  #join(id) {
    // An asteroid finds its victim somewhere in the first half of the race.
    const hitAt = this.#table.tricksOn(id).includes('asteroid') ? (0.22 + this.#table.random() * 0.25) * this.#table.settings.raceMs : null;
    this.#rockets.set(id, { at: 0, number: 0, right: 0, stalled: 0, boostFrom: null, boosted: false, hitAt, hits: 0, arrived: null, last: null });
  }

  open() {
    this.#table.moment('grid', { racers: this.#rockets.size });
    this.#table.after(GRID_MS, () => {
      this.#step = 'run';
      this.#table.moment('go', {});
      this.#tick();
    });
  }

  hurry() {} // nobody waits for anybody in a race

  act(id, { number, option, boost }) {
    if (!this.#rockets.has(id)) this.#join(id); // came back in the middle of the race
    const rocket = this.#rockets.get(id);
    if (this.#step !== 'run') return this.#step === 'grid' ? 'Wait for the start!' : null;
    if (rocket.arrived !== null) return null;
    if (boost !== undefined) {
      if (rocket.boostFrom === null || rocket.boosted || !Number.isFinite(boost)) return null;
      rocket.boosted = true;
      rocket.boostFrom = null;
      this.#move(id, Math.min(BEST_BOOST, Math.max(0, Math.floor(boost)) / TAPS_FOR_ONE));
      this.#table.changed();
      return null;
    }
    if (number !== rocket.number || ![0, 1].includes(option) || this.#clock < rocket.stalled || rocket.boostFrom !== null) return null;
    const question = this.#questionOf(rocket);
    const helped = this.#removed(id, rocket) !== null;
    rocket.number += 1;
    rocket.last = { number, right: option === question.right };
    if (option === question.right) {
      rocket.right += 1;
      this.#move(id, helped ? STEP / 2 : STEP);
      if (rocket.right % BOOST_EVERY === 0 && rocket.arrived === null) {
        rocket.boostFrom = this.#clock;
        rocket.boosted = false;
      }
    } else {
      rocket.stalled = this.#clock + STALL_MS;
      this.#move(id, -SLIDE);
    }
    this.#table.changed();
    return null;
  }

  #questionOf({ number }) {
    return this.#questions[number % this.#questions.length];
  }

  #removed(id, rocket) {
    return this.#table.whispers(id) && WHISPERS.includes(rocket.number) ? 1 - this.#questionOf(rocket).right : null;
  }

  #move(id, distance) {
    const rocket = this.#rockets.get(id);
    rocket.at = Math.max(0, Math.min(FINISH, rocket.at + distance));
    if (rocket.at < FINISH || rocket.arrived !== null) return;
    this.#arrivals += 1;
    rocket.arrived = this.#arrivals;
    this.#table.moment('arrival', { name: this.#table.name(id), place: this.#arrivals });
    const racing = this.#table.here().filter((player) => this.#rockets.get(player.id)?.arrived === null).length;
    if (!racing) this.#endsAt = Math.min(this.#endsAt, this.#clock + 1200);
    else if (this.#arrivals >= 3) this.#endsAt = Math.min(this.#endsAt, this.#clock + AT_LEAST_MS); // the podium is full
  }

  #tick() {
    const left = this.#endsAt - this.#clock;
    if (left <= 0) return this.finish();
    let changed = false;
    for (const [id, rocket] of this.#rockets) {
      if (rocket.arrived !== null) continue;
      if (rocket.hitAt !== null && this.#clock >= rocket.hitAt) {
        rocket.hitAt = null;
        rocket.hits += 1;
        rocket.stalled = this.#clock + HIT_STALL_MS;
        rocket.boostFrom = null;
        this.#move(id, -HIT);
        this.#table.moment('hit', { name: this.#table.name(id) });
        changed = true;
      }
      if (rocket.boostFrom !== null && this.#clock >= rocket.boostFrom + BOOST_MS + BOOST_GRACE_MS) {
        rocket.boostFrom = null; // the taps never came
        changed = true;
      }
    }
    const step = Math.min(TICK_MS, left);
    this.#table.after(step, () => {
      this.#clock += step;
      this.#tick();
    }, { tail: left - step, total: this.#table.settings.raceMs });
    if (changed) this.#table.changed();
  }

  #standings() {
    return [...this.#rockets].map(([id, rocket]) => ({ id, name: this.#table.name(id), ...rocket }))
      .sort((a, b) => (a.arrived ?? Infinity) - (b.arrived ?? Infinity) || b.at - a.at || b.right - a.right);
  }

  finish() {
    this.#step = 'over';
    const order = this.#standings();
    const same = (a, b) => a.arrived === b.arrived && a.at === b.at && a.right === b.right;
    const ranked = order.map((rocket) => ({ ...rocket, rank: order.findIndex((other) => same(other, rocket)) + 1 }));
    const finders = ranked.filter(({ right }) => right).map(({ id, name, rank }) => ({ id, name, rank, ...this.#table.win(id, PRIZES[rank - 1] ?? PRIZES.at(-1)) }));
    this.#table.finish({
      answer: ranked[0]?.right ? ranked[0].name : 'Nobody', finders,
      race: { ranking: ranked.map(({ id, name, rank, at, right }) => ({ id, name, rank, at: Math.round(at), right })) },
    }, { foundBy: this.#arrivals, players: ranked.length });
  }

  tvView() {
    return { step: this.#step, finish: FINISH, rockets: [...this.#rockets].map(([id, { at, right, arrived, hits, boostFrom, stalled }]) => ({ id, at, right, arrived, hits, boosting: boostFrom !== null, stalled: stalled > this.#clock })) };
  }

  // The next question is sent along, so that a phone can show it before the server has answered.
  phoneView(id) {
    const rocket = this.#rockets.get(id);
    if (!rocket) return { step: this.#step, waiting: true };
    const ask = (number) => {
      const { text, options } = this.#questions[number % this.#questions.length];
      return { number, text, options };
    };
    return {
      step: this.#step, at: rocket.at, finish: FINISH, place: this.#standings().findIndex((one) => one.id === id) + 1, racers: this.#rockets.size,
      question: { ...ask(rocket.number), removed: this.#removed(id, rocket) }, next: ask(rocket.number + 1),
      last: rocket.last, stall: Math.max(0, rocket.stalled - this.#clock), hits: rocket.hits,
      boost: rocket.boostFrom === null ? null : { ms: BOOST_MS, id: rocket.right }, arrived: rocket.arrived,
    };
  }
}
