const BEAT_MS = 5000;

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

  // `extras(player)` adds what the game itself does not know: admin rights, the interview.
  constructor({ players, game, extras, isMuted }) {
    this.#extras = extras;
    this.#isMuted = isMuted;
    this.#players = players;
    this.#game = game;
    this.#timer = setInterval(() => this.#beat(), BEAT_MS);
    this.#timer.unref();
    game.on('change', () => this.refresh());
  }

  addScreen(socket, onMessage) {
    this.#screens.add(socket);
    this.#watch(socket, onMessage, () => this.#screens.delete(socket));
    send(socket, this.#roster());
    send(socket, this.#tvState());
  }

  addPhone(socket, player, onMessage) {
    const sockets = this.#phones.get(player.id) ?? new Set();
    this.#phones.set(player.id, sockets.add(socket));
    this.#watch(socket, onMessage, () => {
      sockets.delete(socket);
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
    for (const socket of sockets) {
      send(socket, { type: 'unknown' });
      socket.close(code);
    }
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
    return { type: 'tv', view: { ...this.#game.tvView(), muted: this.#isMuted() } };
  }

  #phoneState(id) {
    return { type: 'phone', ...this.#extras(this.#players.get(id)), view: this.#game.phoneView(id) };
  }

  // Tokens never go out here: the roster is for display, and codes are fetched one at a time.
  #roster() {
    return {
      type: 'players',
      players: this.#players.all().map(({ id, name, score, avatar, hasSelfie, faceVersion, interview }) => ({
        id, name, score, avatar, hasSelfie, faceVersion, connected: this.isConnected(id), interviewed: Boolean(interview?.done), answers: interview?.turns.length ?? 0,
      })),
    };
  }

  *#sockets() {
    yield* this.#screens;
    for (const sockets of this.#phones.values()) yield* sockets;
  }

  #watch(socket, onMessage, onGone) {
    socket.alive = true;
    socket.on('pong', () => { socket.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', onGone);
    socket.on('message', (data) => {
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (message && typeof message === 'object') onMessage(message);
    });
  }

  // The ping lets us notice a sleeping phone. The message lets the phone notice us:
  // browsers do not expose pings to the page.
  #beat() {
    for (const socket of [...this.#sockets()]) {
      if (!socket.alive) {
        socket.terminate();
        continue;
      }
      socket.alive = false;
      socket.ping();
      send(socket, { type: 'beat' });
    }
  }
}

export function send(socket, message) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}
