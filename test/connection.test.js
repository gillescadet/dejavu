import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { Hub } from '../server/hub.js';

class Phone extends EventEmitter {
  OPEN = 1;
  readyState = 1;
  sent = [];
  answers = true;
  send(text) { this.sent.push(JSON.parse(text)); }
  ping() { if (this.answers) this.emit('pong'); }
  terminate() { this.close(1006); }
  close(code) { if (this.readyState === 1) { this.readyState = 3; this.emit('close', code); } }
  says(message) { this.emit('message', JSON.stringify(message)); }
}

function table(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const lines = [];
  const nina = { id: 'n1', name: 'Nina', score: 0 };
  const game = Object.assign(new EventEmitter(), { join() {}, connectionsChanged() {}, phoneView: () => ({}), tvView: () => ({}) });
  const hub = new Hub({ players: { all: () => [nina], get: () => nina }, game, extras: () => ({}), isMuted: () => false, log: (line) => lines.push(line) });
  t.after(() => hub.close());
  const heard = [];
  const join = (options) => {
    const phone = new Phone();
    hub.addPhone(phone, nina, (message) => heard.push(message.text), options);
    return phone;
  };
  return { hub, join, heard, lines, wait: (seconds) => { for (let i = 0; i < seconds; i += 1) t.mock.timers.tick(1000); } };
}

test('a phone that is silent for ten seconds is still there, and one silent for twenty is gone', (t) => {
  const { hub, join, wait, lines } = table(t);
  const phone = join();
  phone.answers = false;
  wait(11);
  assert.equal(hub.isConnected('n1'), true);
  phone.answers = true;
  wait(30);
  assert.equal(hub.isConnected('n1'), true, 'answering again clears the slate');
  phone.answers = false;
  wait(21);
  assert.equal(hub.isConnected('n1'), false);
  assert.match(lines.at(-1), /Nina: phone gone, it stopped answering/);
});

test('a message sent again after a reconnection counts once', (t) => {
  const { join, heard } = table(t);
  const before = join();
  before.says({ type: 'guess', text: 'a cat', key: 'p-1' });
  before.close(1006);
  const after = join();
  after.says({ type: 'guess', text: 'a cat', key: 'p-1' });
  after.says({ type: 'guess', text: 'a dog', key: 'p-2' });
  assert.deepEqual(heard, ['a cat', 'a dog']);
  assert.deepEqual(after.sent.filter(({ type }) => type === 'got').map(({ key }) => key), ['p-1', 'p-2'], 'both are confirmed, or the phone would send them for ever');
});

test('the TV page gets its messages confirmed too', (t) => {
  const { hub } = table(t);
  const screen = new Phone();
  const heard = [];
  hub.addScreen(screen, ({ action }) => heard.push(action));
  screen.says({ type: 'host', action: 'pause', key: 's-1' });
  screen.says({ type: 'host', action: 'pause', key: 's-1' });
  assert.deepEqual(heard, ['pause']);
  assert.equal(screen.sent.filter(({ type }) => type === 'got').length, 2);
});

test('the log says how long a phone was away, and whether it was locked', (t) => {
  const { join, wait, lines } = table(t);
  join().close(1001);
  wait(12);
  join({ slept: true });
  assert.deepEqual(lines, ['Nina: phone connected', 'Nina: phone gone, closed (1001)', 'Nina: phone connected, 12 s after leaving (it was locked or on another page)']);
});
