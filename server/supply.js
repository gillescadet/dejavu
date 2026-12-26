import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PICTURES } from './archive.js';
import { CLASSICS, PUZZLES, SPOILED } from './categories.js';

const PATIENCE_MS = 150_000; // after this, a round that cannot start is replaced by a saved one
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const shuffle = (list) => list.map((item) => [Math.random(), item]).sort(([a], [b]) => a - b).map(([, item]) => item);

// Hands rounds to the game. The AI writes and paints each one live, five pictures in parallel,
// or a single one for a round about a guest. Every finished round is saved, and saved rounds step in when the AI is slow or fails.
export class Supply {
  #write;
  #paint;
  #archive;
  #media;
  #patience;
  #used = new Set(); // answers handed out since the server started
  #twists = [];
  #asked = []; // the questions seen in "Who said that?"
  #next = []; // the categories of the next rounds
  #puzzles = []; // those that have not come up since the last time they all had
  // Set while the AI does not deliver: { left: saved rounds nobody has seen, stuck: no saved round at all }.
  trouble = null;

  constructor({ write, paint, archive, media, patienceMs = PATIENCE_MS }) {
    this.#write = write;
    this.#paint = paint;
    this.#archive = archive;
    this.#media = media;
    this.#patience = patienceMs;
  }

  // Returns at once with an empty round, then fills it in and calls onProgress each time.
  prepare(number, context, onProgress) {
    const round = {
      answer: null, category: null, twist: null, subjectId: context.subject?.id ?? null,
      pictures: Array(context.subject ? 1 : PICTURES).fill(null),
    };
    const report = () => { if (!round.replaced) onProgress(); };
    const playable = () => round.pictures.slice(0, 2).every(Boolean);
    const rescue = (reason) => {
      if (round.replaced || playable()) return;
      console.error(`Round ${number}: ${reason}. Using a saved round.`);
      const stuck = !this.#replace(round);
      if (stuck) console.error('There is no saved round. End the game or wait.');
      this.trouble = { left: this.#unseen().length, stuck };
      onProgress();
    };
    const timer = setTimeout(() => rescue(`not ready after ${this.#patience / 1000} s`), this.#patience);
    timer.unref();

    this.#create(number, round, context, report, playable)
      .catch((error) => rescue(error.message))
      .finally(() => clearTimeout(timer));
    return round;
  }

  async #create(number, round, context, report, playable) {
    const started = Date.now();
    const elapsed = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
    const { subject } = context;
    if (this.#twists.length >= 6) this.#twists = this.#twists.slice(-2);
    const avoid = [...new Set([...this.#archive.all().map(({ answer }) => answer), ...this.#used, ...SPOILED])];
    const brief = { ...context, avoid, asked: this.#asked, usedTwists: this.#twists, category: subject ? 'player' : this.#nextCategory(number) };
    const text = await this.#write(brief).catch((error) => {
      console.error(`Round ${number}: the writer failed (${error.message}). Trying once more.`);
      return this.#write(brief);
    });
    if (round.replaced) return;
    console.log(`Round ${number}: written in ${elapsed()}`); // never log the answer: the host plays too

    const { prompts, possible, ...rest } = text;
    if (rest.twist) this.#twists.push(rest.twist);
    if (rest.question) this.#asked.push(rest.question);
    this.#used.add(rest.answer);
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
      this.#archive.complete(folder, { ...rest, twist: null, prompts, possible, guest: Boolean(subject), seen: new Date().toISOString() });
      return;
    }
    if (painted.filter(Boolean).length < Math.min(3, prompts.length)) throw new Error('too many pictures failed');
    // One or two are missing: show a neighbour again rather than losing the round.
    round.pictures = round.pictures.map((url, index, all) => url ?? all.slice(0, index).findLast(Boolean) ?? all.find(Boolean));
    report();
  }

  // Out of every five rounds, four different puzzles and one classic. A game opens with the classic,
  // so that everyone can get used to the rules first.
  #nextCategory(number) {
    if (number === 1) this.#next = [];
    if (!this.#next.length) {
      const puzzles = [];
      while (puzzles.length < 4) {
        if (!this.#puzzles.length) this.#puzzles = shuffle(PUZZLES).sort((a, b) => puzzles.includes(a) - puzzles.includes(b));
        puzzles.push(this.#puzzles.shift());
      }
      const classic = pick(CLASSICS);
      this.#next = number === 1 ? [classic, ...puzzles] : shuffle([classic, ...puzzles]);
    }
    return this.#next.shift();
  }

  #unseen() {
    return this.#archive.all().filter(({ answer, seen }) => !seen && !this.#used.has(answer));
  }

  // Prefers a round this table has not seen, and among those the ones whose pictures are true clues
  // (`possible`): older ones began with a false trail. When none is left, repeats the one seen longest ago.
  #replace(round) {
    const fresh = this.#unseen();
    const clear = fresh.filter(({ possible }) => possible);
    const unseen = clear.length ? clear : fresh;
    const oldest = () => this.#archive.all().sort((a, b) => (a.seen ?? '').localeCompare(b.seen ?? ''))[0];
    const choice = unseen.length ? pick(unseen) : oldest();
    if (!choice) return false;
    const { folder, files, prompts, possible, guest, twist, seen, ...text } = choice;
    this.#archive.markSeen(folder);
    this.#used.add(text.answer);
    Object.assign(round, text, { replaced: true, subjectId: null, twist: round.twist, pictures: files.map((file) => this.#media.publish(file)) });
    return true;
  }
}
