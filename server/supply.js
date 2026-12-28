import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PICTURES } from './archive.js';
import { FAMILIES, OPENINGS, SPOILED } from './categories.js';
import { PLACES } from './places.js';
import { raceQuestions } from './trivia.js';

const PATIENCE_MS = 150_000; // after this, a round that cannot start is replaced by a saved one
const PICK_MS = 45_000; // how long a player who chooses the answer may keep the painter waiting
const SPOILED_NUMBERS = [7, 8, 102]; // the host has seen these as examples
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const shuffle = (list) => list.map((item) => [Math.random(), item]).sort(([a], [b]) => a - b).map(([, item]) => item);

// Hands rounds to the game. The AI writes and paints each one live, five pictures in parallel, or a
// single one for "Who said that?" and the map. Every finished round that may be played again is
// saved, and saved rounds step in when the AI is slow or fails.
export class Supply {
  #write;
  #paint;
  #archive;
  #media;
  #patience;
  #pickMs;
  #used = new Set(); // answers handed out since the server started
  #twists = [];
  #asked = []; // the questions seen in "Who said that?"
  #families = []; // those that have not come up since the last time they all had
  #topics = new Map(); // family -> its categories that have not come up yet
  #types = []; // the next kinds of numbers
  #places = [];
  // Set while the AI does not deliver: { left: saved rounds nobody has seen, stuck: no saved round at all }.
  trouble = null;

  constructor({ write, paint, archive, media, patienceMs = PATIENCE_MS, pickMs = PICK_MS }) {
    this.#write = write;
    this.#paint = paint;
    this.#archive = archive;
    this.#media = media;
    this.#patience = patienceMs;
    this.#pickMs = pickMs;
  }

  // Returns at once with an empty round, then fills it in and calls onProgress each time.
  prepare(number, context, onProgress) {
    const { kind = 'pictures', picker } = context;
    const single = kind === 'vote' || kind === 'pin';
    const round = {
      kind, answer: null, category: kind === 'pictures' ? this.#nextCategory(number) : null, twist: null, subjectId: null, pickerId: picker?.id ?? null,
      pictures: Array(kind === 'race' ? 0 : single ? 1 : PICTURES).fill(null),
    };
    const report = () => { if (!round.replaced) onProgress(); };
    if (kind === 'race') {
      this.#createRace(number, round, report);
      return round;
    }
    const playable = () => round.pictures.slice(0, 2).every(Boolean);
    const rescue = (reason) => {
      if (round.replaced || playable()) return;
      if (kind === 'pin') { // the map needs no painting
        console.error(`Round ${number}: ${reason}. Playing the map without a painting.`);
        round.place ??= this.#nextPlace();
        round.pictures = [];
        return report();
      }
      console.error(`Round ${number}: ${reason}. Using a saved round.`);
      const stuck = !this.#replace(round);
      if (stuck) console.error('There is no saved round. End the game or wait.');
      this.trouble = { left: this.#unseen().length, stuck };
      onProgress();
    };
    const timer = setTimeout(() => rescue(`not ready after ${this.#patience / 1000} s`), this.#patience + (picker ? this.#pickMs : 0));
    timer.unref();

    this.#create(number, round, context, report, playable)
      .catch((error) => rescue(error.message))
      .finally(() => clearTimeout(timer));
    return round;
  }

  // The race always has questions: those the AI has not delivered in time come from the reserve.
  async #createRace(number, round, report) {
    let written = [];
    try {
      ({ written } = await this.#write({ kind: 'race' }));
      console.log(`Round ${number}: ${written.length} questions for the race`);
    } catch (error) {
      console.error(`Round ${number}: ${error.message}. The race uses the reserve questions.`);
    }
    round.questions = raceQuestions(written);
    report();
  }

  async #create(number, round, context, report, playable) {
    const started = Date.now();
    const elapsed = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
    if (context.picker) await this.#waitForPick(number, round, context.picker, report);
    if (this.#twists.length >= 6) this.#twists = this.#twists.slice(-2);
    const { kind, category } = round;
    const isNumber = kind === 'number';
    const avoid = [...new Set([...this.#archive.all().filter((one) => (one.kind === 'number') === isNumber).map(({ answer }) => answer), ...this.#used, ...(isNumber ? [] : SPOILED)])];
    const brief = {
      ...context, kind, category, avoid, chosen: round.chosen, asked: this.#asked, usedTwists: this.#twists,
      ...(isNumber && { type: this.#nextType(), spoiled: SPOILED_NUMBERS }),
      ...(kind === 'pin' && { place: this.#nextPlace() }),
    };
    delete round.chosen;
    const text = await this.#write(brief).catch((error) => {
      console.error(`Round ${number}: the writer failed (${error.message}). Trying once more.`);
      return this.#write(brief);
    });
    if (round.replaced) return;
    console.log(`Round ${number}: written in ${elapsed()}`); // never log the answer: the host plays too

    const { prompts, possible, ...rest } = text;
    if (rest.twist) this.#twists.push(rest.twist);
    if (kind === 'vote') this.#asked.push(rest.question);
    else if (rest.answer) this.#used.add(rest.answer);
    Object.assign(round, rest);
    report();

    const folder = this.#archive.newFolder(randomUUID());
    const files = prompts.map((_, index) => path.join(folder, `${index + 1}.jpg`));
    const painted = await Promise.all(prompts.map(async (prompt, index) => {
      const begun = Date.now();
      try {
        await this.#paint(prompt, files[index]).catch((error) => {
          console.error(`Round ${number}, picture ${index + 1}: ${error.message}. Trying once more.`);
          return this.#paint(prompt, files[index]);
        });
      } catch (error) {
        console.error(`Round ${number}, picture ${index + 1} failed twice: ${error.message}`);
        return false;
      }
      if (round.replaced) return true;
      console.log(`Round ${number}, picture ${index + 1}: ${((Date.now() - begun) / 1000).toFixed(0)} s`);
      round.pictures[index] = this.#media.publish(files[index]);
      if (playable()) this.trouble = null;
      report();
      return true;
    }));
    console.log(`Round ${number}: ${painted.filter(Boolean).length} of ${prompts.length} pictures painted after ${elapsed()}`);

    if (painted.every(Boolean)) {
      // A round played by its answer can come back. One about a guest, or on the map, cannot.
      const again = kind !== 'vote' && kind !== 'pin';
      this.#archive.complete(folder, { ...rest, kind: kind === 'pick' ? 'pictures' : kind, twist: null, prompts, possible, guest: !again, seen: new Date().toISOString() });
      return;
    }
    if (painted.filter(Boolean).length < Math.min(3, prompts.length)) throw new Error('too many pictures failed');
    // One or two are missing: show a neighbour again rather than losing the round.
    round.pictures = round.pictures.map((url, index, all) => url ?? all.slice(0, index).findLast(Boolean) ?? all.find(Boolean));
    report();
  }

  // Whoever chooses has a while to do so. After that the round becomes one like the others, and they play it too.
  async #waitForPick(number, round, picker, report) {
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, this.#pickMs, null); timer.unref(); });
    const pick = await Promise.race([picker.choice, late]);
    clearTimeout(timer);
    if (round.replaced) return;
    if (pick) Object.assign(round, { category: pick.topic, chosen: pick.answer });
    else {
      console.log(`Round ${number}: nothing was picked in time, so the AI chooses`);
      Object.assign(round, { kind: 'pictures', pickerId: null, category: this.#nextCategory(number) });
    }
    report();
  }

  // One category from each family before any family comes back, and the same within a family.
  #nextCategory(number) {
    if (number === 1) return pick(OPENINGS);
    if (!this.#families.length) this.#families = shuffle(FAMILIES);
    const family = this.#families.shift();
    if (!this.#topics.get(family)?.length) this.#topics.set(family, shuffle(family));
    return this.#topics.get(family).shift();
  }

  // Half of the numbers are exact ones, and half are true facts where being close is enough.
  #nextType() {
    if (!this.#types.length) this.#types = shuffle(['count', pick(['year', 'year', 'measure', 'temperature'])]);
    return this.#types.shift();
  }

  #nextPlace() {
    if (!this.#places.length) this.#places = shuffle(PLACES);
    return this.#places.shift();
  }

  #unseen() {
    return this.#archive.all().filter(({ answer, seen }) => !seen && !this.#used.has(answer));
  }

  // Prefers a round this table has not seen, and among those the ones whose pictures are true clues
  // (`possible`): older ones began with a false trail. When none is left, repeats the one seen longest ago.
  #replace(round) {
    const isNumber = round.kind === 'number';
    const same = (list) => (list.some((one) => (one.kind === 'number') === isNumber) ? list.filter((one) => (one.kind === 'number') === isNumber) : list);
    const fresh = same(this.#unseen());
    const clear = fresh.filter(({ possible }) => possible);
    const unseen = clear.length ? clear : fresh;
    const oldest = () => same(this.#archive.all()).sort((a, b) => (a.seen ?? '').localeCompare(b.seen ?? ''))[0];
    const choice = unseen.length ? pick(unseen) : oldest();
    if (!choice) return false;
    const { folder, files, prompts, possible, guest, twist, seen, kind = 'pictures', ...text } = choice;
    this.#archive.markSeen(folder);
    this.#used.add(text.answer);
    delete round.chosen;
    Object.assign(round, text, { kind, replaced: true, subjectId: null, pickerId: null, twist: round.twist, pictures: files.map((file) => this.#media.publish(file)) });
    return true;
  }
}
