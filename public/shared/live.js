// A WebSocket that keeps itself alive. Phones sleep, change network and come back;
// the server sends a beat every 5 seconds, so silence means the connection is dead.
const SILENCE_MS = 12_000;
const CONNECT_MS = 5000;
const ANSWER_MS = 3000; // the server confirms every message at once
const KEEP_MS = 10_000; // how long a message waits for the connection to come back
const UNKNOWN_PLAYER = 4004;

export function connect({ token, onMessage, onStatus, onLost }) {
  const url = new URL('/ws', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (token) url.searchParams.set('token', token);

  let socket;
  let lastHeard = 0;
  let retryIn = 500;
  let retryTimer;
  let stopped = false;
  let failures = 0;
  let spare = null; // another address for the same game, for when the Mac's address has changed
  let slept = document.hidden; // tells the server's log a locked phone from a bad network

  // Messages the server has not confirmed yet. They are sent again after a reconnection, and
  // their key lets the server ignore one it had already received.
  const waiting = new Map();
  const page = Math.random().toString(36).slice(2, 10);
  let count = 0;

  function open() {
    clearTimeout(retryTimer);
    const target = new URL(url);
    if (slept) target.searchParams.set('slept', '1');
    // A restart is far more likely than a new address, so the known address gets the first tries.
    if (spare && failures >= 4 && failures % 2 === 0) target.host = spare;
    const current = new WebSocket(target);
    socket = current;
    // An address that never answers would otherwise hold up the next try.
    setTimeout(() => { if (current.readyState === WebSocket.CONNECTING) current.close(); }, CONNECT_MS);
    lastHeard = Date.now();
    current.onopen = () => {
      retryIn = 500;
      failures = 0;
      slept = document.hidden;
      onStatus?.(true);
      for (const { text } of waiting.values()) current.send(text);
    };
    current.onmessage = ({ data }) => {
      if (current !== socket) return; // already replaced
      lastHeard = Date.now();
      const message = JSON.parse(data);
      if (message.spare) spare = message.spare;
      if (message.type === 'got') return confirm(message.key);
      if (message.type !== 'beat') onMessage(message);
    };
    current.onclose = ({ code }) => {
      if (current !== socket) return; // already replaced
      if (code === UNKNOWN_PLAYER) {
        stopped = true;
        return;
      }
      onStatus?.(false);
      failures += 1;
      retryTimer = setTimeout(open, retryIn);
      retryIn = Math.min(retryIn * 2, 1000);
    };
  }

  function reopen() {
    const old = socket;
    onStatus?.(false);
    open();
    old.close();
  }

  function reopenIfDead() {
    if (stopped) return;
    if (socket.readyState === WebSocket.CLOSED || Date.now() - lastHeard > SILENCE_MS) reopen();
  }

  function confirm(key) {
    clearTimeout(waiting.get(key)?.timer);
    waiting.delete(key);
  }

  open();
  setInterval(reopenIfDead, 3000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) slept = true;
    else reopenIfDead();
  });
  window.addEventListener('online', reopenIfDead);
  window.addEventListener('pageshow', reopenIfDead);

  return {
    // Delivers the message, across a short disconnection if need be. `onLost` gets it back otherwise.
    send(message) {
      const key = `${page}-${count += 1}`;
      const text = JSON.stringify({ ...message, key });
      const timer = setTimeout(() => {
        waiting.delete(key);
        onLost?.(message);
      }, KEEP_MS);
      waiting.set(key, { text, timer });

      const current = socket;
      if (current.readyState === WebSocket.OPEN) {
        current.send(text);
        // A phone that lost the network still believes it is connected. No answer means it is not.
        setTimeout(() => { if (waiting.has(key) && current === socket && !stopped) reopen(); }, ANSWER_MS);
      } else if (current.readyState === WebSocket.CLOSED && !stopped) {
        reopen(); // no need to wait for the next try
      }
    },
  };
}
