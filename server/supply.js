import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PICTURES } from './archive.js';
import { EXTRAS, FAVOURITES } from './categories.js';

const PATIENCE_MS = 150_000; // after this, a round that cannot start is replaced by a saved one
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Hands rounds to the game. The AI writes and paints each one live, five pictures in parallel.
// Every finished round is saved, and saved rounds step in when the AI is slow or fails.
export class Supply {
  #write;
  #paint;
  #archive;
  #media;
  #patience;
  #used = new Set(); // answers handed out since the server started
  #twists = [];
  #groups = []; // what the next rounds are about, as lists of categories
  #extra = 'things';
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
      answer: null, category: null, accept: { en: [], fr: [] }, whispers: [], hint: null, twist: null,
      subjectId: context.subject?.id ?? null, others: context.others, pictures: Array(PICTURES).fill(null),
    };
    const report = () => { if (!round.replaced) onProgress(); };
    const playable = () => round.pictures[0] && round.pictures[1];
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

    this.#create(number, round, context, report)
      .catch((error) => rescue(error.message))
      .finally(() => clearTimeout(timer));
    return round;
  }

  async #create(number, round, context, report) {
    const started = Date.now();
    const elapsed = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
    const { subject } = context;
    if (this.#twists.length >= 6) this.#twists = this.#twists.slice(-2);
    const avoid = [...new Set([...this.#archive.all().map(({ answer }) => answer), ...this.#used])];
    const brief = { ...context, avoid, usedTwists: this.#twists, category: subject ? 'player' : this.#nextCategory() };
    const text = await this.#write(brief).catch((error) => {
      console.error(`Round ${number}: the writer failed (${error.message}). Trying once more.`);
      return this.#write(brief);
    });
    if (round.replaced) return;
    console.log(`Round ${number}: written in ${elapsed()}`); // never log the answer: the host plays too

    const { prompts, ...rest } = text;
    if (rest.twist) this.#twists.push(rest.twist);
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
      if (round.pictures[0] && round.pictures[1]) this.trouble = null;
      report();
      return true;
    }));
    console.log(`Round ${number}: ${painted.filter(Boolean).length} of ${PICTURES} pictures painted after ${elapsed()}`);

    if (painted.every(Boolean)) {
      this.#archive.complete(folder, { ...rest, twist: null, prompts, guest: Boolean(subject), seen: new Date().toISOString() });
      return;
    }
    if (painted.filter(Boolean).length < 3) throw new Error('too many pictures failed');
    // One or two are missing: show a neighbour again rather than losing the round.
    round.pictures = round.pictures.map((url, index, all) => url ?? all.slice(0, index).findLast(Boolean) ?? all.find(Boolean));
    report();
  }

  // Every five rounds: each favourite once, then a famous person or a thing, in turn.
  #nextCategory() {
    if (!this.#groups.length) {
      this.#extra = this.#extra === 'people' ? 'things' : 'people';
      this.#groups = [...Object.values(FAVOURITES), EXTRAS[this.#extra]].sort(() => Math.random() - 0.5);
    }
    return pick(this.#groups.pop());
  }

  #unseen() {
    return this.#archive.all().filter(({ answer, seen }) => !seen && !this.#used.has(answer));
  }

  // Prefers a round this table has not seen. When none is left, repeats the one seen longest ago.
  #replace(round) {
    const unseen = this.#unseen();
    const oldest = () => this.#archive.all().sort((a, b) => (a.seen ?? '').localeCompare(b.seen ?? ''))[0];
    const choice = unseen.length ? pick(unseen) : oldest();
    if (!choice) return false;
    const { folder, files, prompts, guest, twist, seen, ...text } = choice;
    this.#archive.markSeen(folder);
    this.#used.add(text.answer);
    Object.assign(round, text, { replaced: true, subjectId: null, twist: round.twist, pictures: files.map((file) => this.#media.publish(file)) });
    return true;
  }
}
