import { hasAnswered, MAX_QUESTIONS } from './interviewer.js';

const BEAT_MS = 5000;
const MISSED_BEATS = 3; // on a busy Wi-Fi a phone can be silent for ten seconds and still be there
const KEYS_KEPT = 50;
const SCREEN = Symbol('screen');

// Live connections. A player may have several sockets open (a second phone, or a stale one
// that has not timed out yet); they count as connected while at least one is alive.
export class Hub {
  #players;
  #game;
  #phones = new Map(); // player id -> Set of sockets
  #screens = new Set(); // Register and TV windows on this Mac
  #timer;
  #refreshing = false;
  #extras;
  #isMuted;
  #theme;
  #log;
  #received = new Map(); // player id, or SCREEN -> keys of the last messages, because phones send again when in doubt
  #left = new Map(); // player id -> when their last phone went away

  // `extras(player)` adds what the game itself does not know: admin rights, the interview.
  constructor({ players, game, extras, isMuted, theme, log = () => {}, beatMs = BEAT_MS }) {
    this.#theme = theme;
    this.#log = log;
    this.#extras = extras;
    this.#isMuted = isMuted;
    this.#players = players;
    this.#game = game;
    this.#timer = setInterval(() => this.#beat(), beatMs);
    this.#timer.unref();
    game.on('change', () => this.refresh());
  }

  addScreen(socket, onMessage) {
    this.#screens.add(socket);
    this.#watch(socket, SCREEN, onMessage, () => this.#screens.delete(socket));
    send(socket, this.#roster());
    send(socket, this.#tvState());
  }

  // `slept` is true when the phone was locked, or showed another page, since it was last connected.
  addPhone(socket, player, onMessage, { slept = false } = {}) {
    const sockets = this.#phones.get(player.id) ?? new Set();
    this.#phones.set(player.id, sockets.add(socket));
    const left = this.#left.get(player.id);
    this.#left.delete(player.id);
    this.#log(`${player.name}: phone connected${left !== undefined ? `, ${Math.round((Date.now() - left) / 1000)} s after leaving` : ''}${slept ? ' (it was locked or on another page)' : ''}`);
    this.#watch(socket, player.id, onMessage, (code) => {
      sockets.delete(socket);
      if (sockets.size === 0 && this.#phones.get(player.id) === sockets) {
        this.#left.set(player.id, Date.now());
        this.#log(`${player.name}: phone gone, ${socket.missed >= MISSED_BEATS ? 'it stopped answering' : `closed (${code})`}`);
      }
      this.updateRoster();
      this.#game.connectionsChanged();
    });
    send(socket, this.#phoneState(player.id));
    this.#game.join(player.id);
    this.#game.connectionsChanged();
    this.updateRoster();
  }

  // Tells a deleted player's phones that their code no longer works.
  dropPhone(id, code) {
    const sockets = this.#phones.get(id) ?? [];
    this.#phones.delete(id);
    this.#received.delete(id);
    this.#left.delete(id);
    for (const socket of sockets) {
      send(socket, { type: 'unknown' });
      socket.close(code);
    }
  }

  #isRepeat(id, key) {
    const keys = this.#received.get(id) ?? new Set();
    this.#received.set(id, keys);
    if (keys.has(key)) return true;
    keys.add(key);
    if (keys.size > KEYS_KEPT) keys.delete(keys.values().next().value);
    return false;
  }

  isConnected(id) {
    return (this.#phones.get(id)?.size ?? 0) > 0;
  }

  // One action can change the game several times; the screens get only the final result.
  refresh() {
    if (this.#refreshing) return;
    this.#refreshing = true;
    setImmediate(() => {
      this.#refreshing = false;
      this.toScreens(this.#tvState());
      for (const id of this.#phones.keys()) this.toPhone(id, this.#phoneState(id));
    });
  }

  updateRoster() {
    this.toScreens(this.#roster());
  }

  toScreens(message) {
    for (const socket of this.#screens) send(socket, message);
  }

  toPhone(id, message) {
    for (const socket of this.#phones.get(id) ?? []) send(socket, message);
  }

  close() {
    clearInterval(this.#timer);
    for (const socket of this.#sockets()) socket.terminate();
  }

  #tvState() {
    return { type: 'tv', view: { ...this.#game.tvView(), muted: this.#isMuted(), theme: this.#theme } };
  }

  #phoneState(id) {
    return { type: 'phone', theme: this.#theme, ...this.#extras(this.#players.get(id)), view: this.#game.phoneView(id) };
  }

  // Tokens never go out here: the roster is for display, and codes are fetched one at a time.
  #roster() {
    return {
      type: 'players',
      players: this.#players.all().map((player) => {
        const { id, name, score, avatar, hasSelfie, faceVersion, stories } = player;
        return { id, name, score, avatar, hasSelfie, faceVersion, connected: this.isConnected(id), interviewed: hasAnswered(player), answers: stories?.turns.length ?? 0, questions: MAX_QUESTIONS };
      }),
    };
  }

  *#sockets() {
    yield* this.#screens;
    for (const sockets of this.#phones.values()) yield* sockets;
  }

  #watch(socket, sender, onMessage, onGone) {
    socket.missed = 0;
    socket.on('pong', () => { socket.missed = 0; });
    socket.on('error', () => socket.terminate());
    socket.on('close', onGone);
    socket.on('message', (data) => {
      socket.missed = 0;
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (!message || typeof message !== 'object') return;
      if (typeof message.key === 'string') {
        send(socket, { type: 'got', key: message.key });
        if (this.#isRepeat(sender, message.key)) return;
      }
      onMessage(message);
    });
  }

  // The ping lets us notice a sleeping phone. The message lets the phone notice us:
  // browsers do not expose pings to the page.
  #beat() {
    for (const socket of [...this.#sockets()]) {
      if (socket.missed >= MISSED_BEATS) {
        socket.terminate();
        continue;
      }
      socket.missed += 1;
      socket.ping();
      send(socket, { type: 'beat' });
    }
  }
}

export function send(socket, message) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}
