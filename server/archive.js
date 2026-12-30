import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const PICTURES = 5;

// Every round ever painted, one folder each: round.json and 1.jpg to 5.jpg.
// They are the safety net when the AI is slow or fails during a game.
export class Archive {
  #dir;

  constructor(dataDir) {
    this.#dir = path.join(dataDir, 'rounds');
    mkdirSync(this.#dir, { recursive: true });
  }

  newFolder(id) {
    const folder = path.join(this.#dir, id);
    mkdirSync(folder, { recursive: true });
    return folder;
  }

  // Written last, once all pictures exist: a folder without it is an unfinished round.
  complete(folder, text) {
    writeFileSync(path.join(folder, 'round.json'), JSON.stringify(text, null, 2));
  }

  // Remembers that the table has had this round, also after a restart.
  markSeen(folder) {
    const file = path.join(folder, 'round.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), seen: new Date().toISOString() }, null, 2));
  }

  // Complete rounds about things, places and famous people. Guests are never reused.
  all() {
    return readdirSync(this.#dir)
      .map((id) => path.join(this.#dir, id))
      .filter((folder) => existsSync(path.join(folder, 'round.json')))
      .map((folder) => ({ folder, ...JSON.parse(readFileSync(path.join(folder, 'round.json'), 'utf8')) }))
      .map(({ folder, kind, category = null, ...text }) => ({
        ...text,
        folder,
        category,
        kind: kind === 'number' ? 'number' : 'pictures', // the first version had other names, or none
        files: Array.from({ length: PICTURES }, (_, index) => path.join(folder, `${index + 1}.jpg`)),
      }))
      .filter(({ guest, files }) => !guest && files.every(existsSync));
  }
}
