// A WebSocket that keeps itself alive. Phones sleep, change network and come back;
// the server sends a beat every 5 seconds, so silence means the connection is dead.
const SILENCE_MS = 12_000;
const CONNECT_MS = 3000;
const UNKNOWN_PLAYER = 4004;

export function connect({ token, onMessage, onStatus }) {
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

  function open() {
    clearTimeout(retryTimer);
    const target = new URL(url);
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
      onStatus?.(true);
    };
    current.onmessage = ({ data }) => {
      lastHeard = Date.now();
      const message = JSON.parse(data);
      if (message.spare) spare = message.spare;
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
      retryIn = Math.min(retryIn * 2, 2000);
    };
  }

  function reopenIfDead() {
    if (stopped) return;
    const silent = Date.now() - lastHeard > SILENCE_MS;
    if (socket.readyState === WebSocket.CLOSED || silent) {
      const old = socket;
      onStatus?.(false);
      open();
      old.close();
    }
  }

  open();
  setInterval(reopenIfDead, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reopenIfDead(); });
  window.addEventListener('online', reopenIfDead);
  window.addEventListener('pageshow', reopenIfDead);

  return {
    send(message) {
      if (socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
  };
}
