import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isAvatar } from '../public/shared/faces.js';

export const MAX_NAME = 16;
const MAX_SELFIE_BYTES = 2_000_000;

export class InvalidPlayer extends Error {}

// Guests, kept on disk so that they and their scores survive a restart and later games.
// `id` is public. `token` is the secret in the QR code: whoever holds it is that player.
export class PlayerStore {
  #file;
  #selfies;
  #players = new Map();

  constructor(dataDir) {
    this.#file = path.join(dataDir, 'players.json');
    this.#selfies = path.join(dataDir, 'selfies');
    mkdirSync(this.#selfies, { recursive: true });
    if (existsSync(this.#file)) {
      for (const player of JSON.parse(readFileSync(this.#file, 'utf8'))) this.#players.set(player.id, player);
    }
  }

  all() {
    return [...this.#players.values()];
  }

  get(id) {
    return this.#players.get(id);
  }

  byToken(token) {
    return this.all().find((player) => player.token === token);
  }

  selfiePath(id) {
    return path.join(this.#selfies, `${id}.jpg`);
  }

  add({ name, selfie, avatar }) {
    const cleanName = this.#checkName(name);
    const photo = readFace({ selfie, avatar });
    const player = {
      id: randomUUID(),
      token: randomBytes(12).toString('base64url'),
      name: cleanName,
      hasSelfie: Boolean(photo),
      avatar: photo ? null : avatar,
      faceVersion: 1,
      score: 0,
      createdAt: new Date().toISOString(),
    };
    if (photo) writeFileSync(this.selfiePath(player.id), photo);
    this.#players.set(player.id, player);
    this.save();
    return player;
  }

  // A new photo or drawing for the same guest: their code and score stay.
  changeFace(player, { selfie, avatar }) {
    const photo = readFace({ selfie, avatar });
    if (photo) writeFileSync(this.selfiePath(player.id), photo);
    else rmSync(this.selfiePath(player.id), { force: true });
    player.hasSelfie = Boolean(photo);
    player.avatar = photo ? null : avatar;
    player.faceVersion = (player.faceVersion ?? 1) + 1;
    this.save();
  }

  // The name must be typed exactly, so that nobody is deleted by a stray click.
  remove(player, typedName) {
    if (typeof typedName !== 'string' || typedName.normalize('NFC').trim() !== player.name) {
      throw new InvalidPlayer(`Type ${player.name} exactly to delete this player.`);
    }
    this.#players.delete(player.id);
    rmSync(this.selfiePath(player.id), { force: true });
    this.save();
  }

  save() {
    // Write then rename, so a crash never leaves a half-written file.
    const temporary = `${this.#file}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.all(), null, 2));
    renameSync(temporary, this.#file);
  }

  #checkName(name) {
    const clean = typeof name === 'string' ? name.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
    if (!clean) throw new InvalidPlayer('Type your name first.');
    if ([...clean].length > MAX_NAME) throw new InvalidPlayer(`Keep the name to ${MAX_NAME} letters or fewer.`);
    const taken = this.all().find((player) => sameName(player.name, clean));
    if (taken) throw new InvalidPlayer(`${taken.name} is already playing. Add a letter to tell you apart.`);
    return clean;
  }
}

export function sameName(a, b) {
  return a.localeCompare(b, 'fr', { sensitivity: 'accent' }) === 0;
}

// Returns the bytes of a photo, or null for a drawn avatar.
function readFace({ selfie, avatar }) {
  if (selfie) return decodeJpeg(selfie);
  if (!isAvatar(avatar)) throw new InvalidPlayer('Take a photo or pick a drawing first.');
  return null;
}

function decodeJpeg(dataUrl) {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) throw new InvalidPlayer('That photo could not be read. Take it again.');
  const bytes = Buffer.from(dataUrl.slice(prefix.length), 'base64');
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isJpeg || bytes.length > MAX_SELFIE_BYTES) throw new InvalidPlayer('That photo could not be read. Take it again.');
  return bytes;
}
