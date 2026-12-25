import { randomBytes } from 'node:crypto';
import path from 'node:path';

// Gives files on disk a meaningless address, so that no URL ever hints at an answer.
export class Media {
  #files = new Map();
  #urls = new Map();

  publish(file) {
    if (!this.#urls.has(file)) {
      const url = `/media/${randomBytes(9).toString('base64url')}${path.extname(file)}`;
      this.#urls.set(file, url);
      this.#files.set(url, file);
    }
    return this.#urls.get(file);
  }

  find(url) {
    return this.#files.get(url);
  }
}
