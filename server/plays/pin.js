import { distance } from '../places.js';

const LAST_LOOK_MS = 3000;
const PRIZES = [100, 60, 40];

// Everyone puts one pin on a map of the world, and may move it until the end. The closest win.
export class Pin {
  #table;
  #place;
  #picture;
  #pins = new Map(); // player id -> { lat, lon }
  #hurried = false;

  constructor(table, { place, pictures }) {
    this.#table = table;
    this.#place = place;
    this.#picture = pictures[0] ?? null;
  }

  open() {
    this.#table.after(this.#table.settings.pinMs, () => this.finish());
    this.#table.moment('where', { name: this.#place.name });
  }

  act(id, { lat, lon }) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return 'Tap somewhere on the map.';
    this.#pins.set(id, { lat, lon });
    this.#table.changed();
    this.hurry();
    return null;
  }

  // Once everyone has a pin on the map, a last look is enough.
  hurry() {
    const here = this.#table.here();
    if (this.#hurried || !here.length || !here.every(({ id }) => this.#pins.has(id))) return;
    this.#hurried = true;
    this.#table.shorten(LAST_LOOK_MS);
  }

  finish() {
    const { name, lat, lon } = this.#place;
    const pins = [...this.#pins].map(([id, pin]) => ({ id, name: this.#table.name(id), ...pin, km: Math.round(distance(pin, this.#place)) })).sort((a, b) => a.km - b.km);
    for (const { id, km } of pins) this.#table.near(id, km);
    const finders = pins.filter((pin) => pins.findIndex(({ km }) => km === pin.km) < PRIZES.length)
      .map((pin) => ({ id: pin.id, name: pin.name, km: pin.km, ...this.#table.win(pin.id, PRIZES[pins.findIndex(({ km }) => km === pin.km)] / (this.#table.whispers(pin.id) ? 2 : 1)) }));
    this.#table.finish({ answer: name, picture: this.#picture, finders, pin: { target: { lat, lon }, pins } }, { foundBy: finders.length, players: pins.length });
  }

  tvView() {
    return { question: `Where is ${lower(this.#place.name)}?`, picture: this.#picture, placed: [...this.#pins.keys()] };
  }

  phoneView(id) {
    return { question: `Where is ${lower(this.#place.name)}?`, mine: this.#pins.get(id) ?? null, continent: this.#table.whispers(id) ? this.#place.continent : null };
  }
}

const lower = (name) => name.replace(/^The /, 'the ');
