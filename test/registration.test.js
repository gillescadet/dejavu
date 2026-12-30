import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { WebSocket } from 'ws';
import { namesIn } from '../public/shared/names.js';
import { placeGlasses } from '../server/eyes.js';
import { startServer, UNKNOWN_PLAYER } from '../server/index.js';
import { loadSettings } from '../server/settings.js';

const avatar = { disc: 0, hair: 1, skin: 2, long: true };
const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`;
let dataDir;
let game;

const offline = async () => { throw new Error('offline in tests'); };
const start = (port = 0, env = {}) => startServer({ port, dataDir, address: () => '192.168.1.50', settings: loadSettings({ ADMIN_NAME: 'Gilles', ...env }), ask: offline, paint: offline, speak: voice(), eyes: async () => ({ x: 50, y: 40, gap: 20, tilt: 0 }) });
// A voice that says nothing, but can be chosen.
const voice = () => {
  let current = 'one';
  return Object.assign(async () => null, {
    list: () => ({ voices: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }], current }),
    choose: async (id) => { current = id; return { file: '/nowhere/two.mp3', spare: false }; },
  });
};

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'dejavu-'));
  game = await start();
});

afterEach(async () => {
  await game.close();
  rmSync(dataDir, { recursive: true });
});

// node:http rather than fetch, so that a test can pretend to be another device through Host.
function call(method, url, { body, headers } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: game.port, method, path: url, headers: { Host: `localhost:${game.port}`, ...headers } }, async (res) => {
      const chunks = await res.toArray();
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({ status: res.statusCode, text, json: () => JSON.parse(text) });
    });
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
  });
}

async function register(name, face = { avatar }) {
  const response = await call('POST', '/api/players', { body: { name, ...face } });
  assert.equal(response.status, 201, response.text);
  const { id } = response.json();
  const code = (await call('GET', `/api/players/${id}/code`)).json();
  return { id, url: code.url, svg: code.svg, token: code.url.split('/p/')[1] };
}

// Opens a socket and collects its messages, so none is missed between awaits.
function listen(query = '') {
  const socket = new WebSocket(`ws://localhost:${game.port}/ws${query}`);
  const messages = [];
  socket.on('message', (data) => messages.push(JSON.parse(data)));
  socket.on('error', () => {});
  return {
    socket,
    last: (check) => messages.findLast(check),
    async until(check) {
      for (let i = 0; i < 100; i += 1) {
        const found = messages.find(check);
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail(`Never received the expected message. Got: ${JSON.stringify(messages)}`);
    },
  };
}

test('a guest gets a code that points at the current network address', async () => {
  const { url, svg } = await register('Léa', { selfie: jpeg });
  assert.match(url, new RegExp(`^http://192\\.168\\.1\\.50:${game.port}/p/[\\w-]{16}$`));
  assert.match(svg, /^<svg/);
});

test('names must be present, short and unique', async () => {
  await register('Tom');
  for (const name of ['', '   ', 'x'.repeat(17), 'tom', ' TOM ', undefined]) {
    const response = await call('POST', '/api/players', { body: { name, avatar } });
    assert.equal(response.status, 422, `accepted ${JSON.stringify(name)}`);
  }
  await register('Zoe');
  await register('Zoé'); // an accent is a real difference
});

test('a guest needs a readable photo or a valid drawing', async () => {
  const faces = [{}, { avatar: { ...avatar, hair: 99 } }, { selfie: 'data:image/jpeg;base64,AAAA' }, { selfie: 'nope' }];
  for (const face of faces) {
    const response = await call('POST', '/api/players', { body: { name: 'Hugo', ...face } });
    assert.equal(response.status, 422, `accepted ${JSON.stringify(face)}`);
  }
});

test('scanning the code connects that phone as that player', async () => {
  const lea = await register('Léa');
  await register('Tom');
  const screen = listen();
  const phone = listen(`?token=${lea.token}`);
  const { view } = await phone.until(({ type }) => type === 'phone');
  assert.deepEqual(view.player, { id: lea.id, name: 'Léa', score: 0, avatar });

  const roster = await screen.until(({ players }) => players?.some(({ connected }) => connected));
  assert.deepEqual(roster.players.map(({ name, connected }) => [name, connected]), [['Léa', true], ['Tom', false]]);
  assert.ok(!JSON.stringify(roster).includes(lea.token), 'the roster leaks a code');

  phone.socket.close();
  await once(phone.socket, 'close');
  const again = listen();
  await again.until(({ players }) => players?.every(({ connected }) => !connected));
});

test('guests and their codes survive a restart', async () => {
  const lea = await register('Léa', { selfie: jpeg });
  const { port } = game;
  await game.close();
  game = await start(port);
  const phone = listen(`?token=${lea.token}`);
  assert.equal((await phone.until(({ type }) => type === 'phone')).view.player.name, 'Léa');
  assert.equal((await call('GET', `/api/players/${lea.id}/code`)).json().url, lea.url);
  assert.equal((await call('GET', `/api/players/${lea.id}/selfie`)).status, 200);
});

test('an unknown code is refused for good', async () => {
  const phone = listen('?token=doesnotexist');
  const [code] = await once(phone.socket, 'close');
  assert.equal(code, UNKNOWN_PLAYER);
});

test('other devices cannot register guests or see faces and codes', async () => {
  const lea = await register('Léa', { selfie: jpeg });
  const headers = { Host: `192.168.1.50:${game.port}` };
  assert.equal((await call('POST', '/api/players', { body: { name: 'Eve', avatar }, headers })).status, 403);
  assert.equal((await call('GET', `/api/players/${lea.id}/code`, { headers })).status, 403);
  assert.equal((await call('GET', `/api/players/${lea.id}/selfie`, { headers })).status, 403);
  assert.equal((await call('GET', `/api/players/${lea.id}/eyes`, { headers })).status, 403);
  assert.equal((await call('GET', `/p/${lea.token}`, { headers })).status, 200);

  const socket = new WebSocket(`ws://127.0.0.1:${game.port}/ws`, { headers });
  const [error] = await once(socket, 'error');
  assert.match(error.message, /403/);
});

test('another web page cannot register guests or listen in', async () => {
  const headers = { Origin: 'https://example.com' };
  assert.equal((await call('POST', '/api/players', { body: { name: 'Eve', avatar }, headers })).status, 403);
  const socket = new WebSocket(`ws://localhost:${game.port}/ws`, { headers });
  const [error] = await once(socket, 'error');
  assert.match(error.message, /403/);
});

test('files outside the public folder are out of reach', async () => {
  for (const url of ['/../.env', '/%2e%2e/.env', '/%2e%2e/package.json', '/..%2fserver/index.js', '/%', '/missing.js']) {
    const { status } = await call('GET', url);
    assert.ok(status === 400 || status === 404, `${url} gave ${status}`);
  }
});

test('every page is told the theme of the party', async () => {
  for (const page of ['/', '/tv', '/p/anything']) assert.match((await call('GET', page)).text, /<html data-theme="newyear"/, page);
  await game.close();
  game = await start(0, { THEME: 'christmas' });
  assert.match((await call('GET', '/tv')).text, /<html data-theme="christmas"/);
});

test('a new photo keeps the same code and score', async () => {
  const lea = await register('Léa', { selfie: jpeg });
  const { status } = await call('POST', `/api/players/${lea.id}/face`, { body: { avatar } });
  assert.equal(status, 200);
  assert.equal((await call('GET', `/api/players/${lea.id}/code`)).json().url, lea.url);
  assert.equal((await call('GET', `/api/players/${lea.id}/selfie`)).status, 404, 'the old photo is gone');
  assert.equal((await call('POST', `/api/players/${lea.id}/face`, { body: {} })).status, 422);
});

test('deleting a player needs their exact name, and ends their code', async () => {
  const lea = await register('Léa', { selfie: jpeg });
  const phone = listen(`?token=${lea.token}`);
  await phone.until(({ type }) => type === 'phone');
  for (const name of ['', 'Lea', 'léa', undefined]) {
    assert.equal((await call('POST', `/api/players/${lea.id}/delete`, { body: { name } })).status, 422, `accepted ${name}`);
  }
  const closed = once(phone.socket, 'close');
  assert.equal((await call('POST', `/api/players/${lea.id}/delete`, { body: { name: 'Léa' } })).status, 200);
  assert.equal((await closed)[0], UNKNOWN_PLAYER);
  assert.equal((await call('GET', `/api/players/${lea.id}/code`)).status, 404);
  await register('Léa'); // the name is free again
});

test('the host sees how many questions each guest has answered, but never the answers', async (t) => {
  t.mock.method(console, 'error', () => {}); // the AI is offline here, so spare questions step in
  const admin = listen(`?token=${(await register('Gilles')).token}`);
  const lea = listen(`?token=${(await register('Léa')).token}`);
  const laptop = listen();
  const progress = (answers, interviewed) => ({ players }) => players?.some((player) => player.name === 'Léa' && player.answers === answers && player.interviewed === interviewed);
  const say = (message) => lea.socket.send(JSON.stringify({ type: 'interview', ...message }));
  await lea.until(({ type }) => type === 'phone');
  say({ action: 'start' });
  for (let i = 1; i <= 3; i += 1) {
    await lea.until(({ interview }) => interview?.number === i && interview.question);
    say({ action: 'answer', text: 'my yellow boots' });
    await laptop.until(progress(i, true));
  }
  const { guests } = await admin.until((message) => message.guests?.some(({ answers }) => answers === 3));
  assert.deepEqual(guests, [{ name: 'Gilles', answers: 0, of: 3, ready: false }, { name: 'Léa', answers: 3, of: 3, ready: true }]);
  assert.equal((await lea.until(({ type }) => type === 'phone')).guests, null);
  assert.equal(JSON.stringify([await laptop.until(progress(3, true)), guests]).includes('boots'), false);
});

test('only the admin can run the game from a phone, and players in a game cannot be deleted', async () => {
  const gilles = await register('Gilles');
  const tom = await register('Tom');
  const admin = listen(`?token=${gilles.token}`);
  const guest = listen(`?token=${tom.token}`);
  assert.equal((await admin.until(({ type }) => type === 'phone')).admin, true);
  assert.equal((await guest.until(({ type }) => type === 'phone')).admin, false);

  const screen = listen();
  await screen.until(({ view }) => view?.players.length === 2);
  guest.socket.send(JSON.stringify({ type: 'host', action: 'start' }));
  guest.socket.send(JSON.stringify({ type: 'guess', text: 'too early' }));
  await guest.until(({ type }) => type === 'refused'); // so the start before it was handled too
  assert.equal((await call('POST', `/api/players/${tom.id}/delete`, { body: { name: 'wrong' } })).status, 422, 'still in the lobby');

  guest.socket.send(JSON.stringify({ type: 'voice', voice: 'two' }));
  assert.equal((await guest.until(({ type }) => type === 'phone')).voices, null, 'only the admin sees the voices');
  admin.socket.send(JSON.stringify({ type: 'voice', voice: 'two' }));
  const sample = await screen.until(({ type }) => type === 'sample');
  assert.deepEqual([sample.name, sample.url.startsWith('/media/')], ['Two', true]);
  assert.equal((await admin.until(({ voices }) => voices?.current === 'two')).voices.current, 'two');

  guest.socket.send(JSON.stringify({ type: 'interview', action: 'start' }));
  guest.socket.send(JSON.stringify({ type: 'interview', action: 'answer', text: 'a goat' }));
  await admin.until(({ guests }) => guests?.some(({ answers }) => answers === 1));
  guest.socket.send(JSON.stringify({ type: 'host', action: 'questions' }));
  guest.socket.send(JSON.stringify({ type: 'guess', text: 'too early' }));
  await guest.until(({ type }) => type === 'refused');
  const step = () => guest.last(({ interview }) => interview).interview.step;
  assert.equal(step(), 'asking', 'a guest cannot erase the answers');
  admin.socket.send(JSON.stringify({ type: 'host', action: 'questions' }));
  for (let i = 0; i < 100 && step() !== 'invite'; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(step(), 'invite');

  admin.socket.send(JSON.stringify({ type: 'host', action: 'start' }));
  await screen.until(({ view }) => view && view.phase !== 'lobby');
  assert.equal((await call('POST', `/api/players/${tom.id}/delete`, { body: { name: 'Tom' } })).status, 409);
});

test('the TV learns where the sunglasses go', async () => {
  const lea = await register('Léa', { selfie: jpeg });
  assert.deepEqual((await call('GET', `/api/players/${lea.id}/eyes`)).json(), { x: 50, y: 40, gap: 20, tilt: 0 });
  const tom = await register('Tom');
  assert.equal((await call('GET', `/api/players/${tom.id}/eyes`)).status, 404, 'a drawn face has no photo to look at');
  // The TV cuts the photo to a square: 28 points go at the top and at the bottom. Eyes come in any order.
  assert.deepEqual(placeGlasses({ width: 400, height: 456, eyes: [[240, 228], [160, 228]] }), { x: 50, y: 50, gap: 20, tilt: 0 });
  assert.equal(placeGlasses({ width: 400, height: 400, eyes: [[100, 100], [200, 200]] }).tilt, 45);
});

test('the host wakes the right photos', () => {
  const players = [{ id: 'a', name: 'Max' }, { id: 'b', name: 'Léa' }, { id: 'c', name: 'Anne' }];
  assert.deepEqual(namesIn('Léa and Max, stand up!', players).map(({ id }) => id), ['b', 'a']);
  assert.deepEqual(namesIn('Maximum points for Anne-Marie, not for Léandre', players), []);
  assert.deepEqual(namesIn('Bravo Max', players), [{ id: 'a', at: 6 / 9 }]);
});
