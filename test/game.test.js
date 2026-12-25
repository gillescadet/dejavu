import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { Game } from '../server/game.js';
import { matches } from '../server/match.js';
import { loadSettings } from '../server/settings.js';

const settings = { ...loadSettings({}), rounds: 3, twistEvery: 0 };
const { pictureMs, introMs, revealMs, leaderboardMs } = settings;

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
});

const flush = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
const pass = async (ms) => { mock.timers.tick(ms); await flush(); };

// A table of players named after their ids, with rounds and verdicts under the test's control.
function table(names, { rounds = {}, overrides = {}, random = () => 0.99, isConnected, saved } = {}) {
  const list = names.map((id) => ({ id, name: id, score: 0, avatar: null, hasSelfie: true }));
  const players = { all: () => list, get: (id) => list.find((player) => player.id === id), save() {} };
  const requests = [];
  const supply = {
    prepare(number, context, onProgress) {
      const round = {
        answer: 'croissant', kind: 'thing', accept: { en: ['croissant'], fr: ['croissant'] }, hint: 'low hint',
        whispers: ['w1', 'w2', 'w3', 'w4'], twist: null, subjectId: context.subject?.id ?? null,
        pictures: ['p1', 'p2', 'p3', 'p4', 'p5'], ...rounds[number],
      };
      requests.push({ number, context, round, onProgress });
      return round;
    },
  };
  const slow = new Map(); // guess text -> function that delivers its verdict
  const judge = ({ text }) => {
    if (text.startsWith('slow')) return new Promise((resolve) => slow.set(text, resolve));
    if (text === 'crash') return Promise.reject(new Error('no answer'));
    return Promise.resolve({ croissant: 'correct', bread: 'warm' }[text] ?? 'wrong');
  };
  const game = new Game({ players, settings: { ...settings, ...overrides }, supply, judge, random, isConnected, saved });
  for (const id of names) game.join(id);
  const score = (id) => players.get(id).score;
  return { game, players, requests, slow, score, async toRound() { game.start(); await pass(introMs); } };
}

test('a round shows four pictures, then the reveal, then the leaderboard', async () => {
  const { game, toRound } = table(['Léa', 'Tom']);
  await toRound();
  for (const [frame, value] of [100, 80, 60, 40].entries()) {
    const view = game.tvView();
    assert.deepEqual([view.phase, view.frame, view.value, view.picture], ['playing', frame, value, `p${frame + 1}`]);
    await pass(pictureMs);
  }
  assert.equal(game.phase, 'reveal');
  assert.deepEqual([game.tvView().result.answer, game.tvView().result.winner, game.tvView().result.picture], ['croissant', null, 'p5']);
  await pass(revealMs);
  assert.equal(game.phase, 'leaderboard');
  game.ready('Léa');
  await pass(leaderboardMs * 10);
  assert.deepEqual([game.phase, game.tvView().missing], ['leaderboard', ['Tom']], 'the table waits for Tom');
  game.ready('Tom');
  assert.deepEqual([game.phase, game.number], ['intro', 2]);
});

test('the leaderboard stays up for a moment, and waits only for connected players', async () => {
  const connected = new Set(['Léa', 'Tom', 'Zoé']);
  const { game, toRound } = table(['Léa', 'Tom', 'Zoé'], { isConnected: (id) => connected.has(id) });
  await toRound();
  game.skip();
  await pass(revealMs);
  connected.delete('Zoé');
  game.ready('Léa');
  game.ready('Tom');
  assert.equal(game.phase, 'leaderboard', 'the board needs time to be seen');
  await pass(leaderboardMs);
  assert.deepEqual([game.phase, game.number], ['intro', 2]);

  game.skip(); // intro
  game.skip(); // round
  await pass(revealMs);
  await pass(leaderboardMs);
  game.ready('Léa');
  assert.equal(game.phase, 'leaderboard');
  connected.delete('Tom');
  game.connectionsChanged();
  assert.equal(game.phase, 'intro', 'a player who leaves does not block the table');
});

test('the first right guess wins the value of its picture and ends the round', async () => {
  const { game, score, toRound } = table(['Léa', 'Tom']);
  await toRound();
  await pass(pictureMs);
  assert.equal(game.guess('Léa', ' croissant '), null);
  await flush();
  assert.equal(game.phase, 'reveal');
  assert.equal(score('Léa'), 80);
  assert.equal(game.guess('Tom', 'croissant'), 'Wait for the next picture.');
});

test('arrival order decides the winner, not the speed of the judge', async () => {
  const { game, slow, score, toRound } = table(['Léa', 'Tom']);
  await toRound();
  game.guess('Léa', 'slow croissant');
  game.guess('Tom', 'croissant');
  await flush();
  assert.equal(game.phase, 'playing', 'Tom must wait for the verdict on the earlier guess');
  await pass(pictureMs); // the picture changes while the judge thinks
  slow.get('slow croissant')('correct');
  await flush();
  assert.equal(game.tvView().result.winner.id, 'Léa');
  assert.deepEqual([score('Léa'), score('Tom')], [100, 0]);
});

test('the last picture waits for verdicts before the reveal', async () => {
  const { game, slow, score, toRound } = table(['Léa', 'Tom']);
  await toRound();
  await pass(pictureMs); await pass(pictureMs); await pass(pictureMs);
  game.guess('Léa', 'slow');
  await pass(pictureMs);
  assert.equal(game.phase, 'playing');
  assert.equal(game.guess('Tom', 'croissant'), 'Wait for the next picture.');
  slow.get('slow')('correct');
  await flush();
  assert.deepEqual([game.phase, score('Léa')], ['reveal', 40]);
});

test('a wrong guess costs 10, never below zero; near misses and judge failures are free', async () => {
  const { game, players, score, toRound } = table(['Léa', 'Tom', 'Zoé', 'Max']);
  await toRound();
  players.get('Léa').score = 50;
  players.get('Tom').score = 5;
  players.get('Zoé').score = 50;
  players.get('Max').score = 50;
  game.guess('Léa', 'sand');
  game.guess('Tom', 'sand');
  game.guess('Zoé', 'bread');
  game.guess('Max', 'crash');
  await flush();
  assert.deepEqual(['Léa', 'Tom', 'Zoé', 'Max'].map(score), [40, 0, 50, 50]);
  assert.equal(game.guess('Léa', 'croissant'), 'One guess per picture.');
});

test('a near miss is private: the TV shows it like a wrong guess', async () => {
  const { game, toRound } = table(['Léa', 'Tom']);
  await toRound();
  game.guess('Léa', 'bread');
  game.guess('Tom', 'sand');
  await flush();
  const [warm, wrong] = game.tvView().balloons;
  assert.deepEqual(Object.keys(warm), Object.keys(wrong));
  assert.deepEqual([warm.popped, wrong.popped], [true, true]);
  assert.equal(game.phoneView('Léa').guess.verdict, 'warm');
  assert.equal(game.phoneView('Tom').guess.verdict, 'wrong');
});

test('no screen knows the answer or the subject before the reveal', async () => {
  const { game, toRound } = table(['Léa', 'Tom'], { rounds: { 1: { answer: 'SECRET', subjectId: 'Tom', accept: { en: ['SECRET'], fr: [] } } } });
  await toRound();
  const before = JSON.stringify([game.tvView(), game.phoneView('Léa')]);
  assert.ok(!before.includes('SECRET'));
  assert.ok(!/subjectId/.test(before));
  assert.equal(game.phoneView('Léa').subject, false);
  assert.equal(game.phoneView('Tom').subject, true);
});

test('the guest who is the answer earns what the winner left, and nothing if nobody finds them', async () => {
  const found = table(['Léa', 'Tom'], { rounds: { 1: { subjectId: 'Tom' } } });
  await found.toRound();
  await pass(pictureMs); await pass(pictureMs);
  found.game.guess('Léa', 'croissant');
  await flush();
  assert.deepEqual([found.score('Léa'), found.score('Tom')], [60, 40]);

  const missed = table(['Léa', 'Tom'], { rounds: { 1: { subjectId: 'Tom' } } });
  await missed.toRound();
  for (let i = 0; i < 4; i += 1) await pass(pictureMs);
  assert.deepEqual([missed.game.phase, missed.score('Tom')], ['reveal', 0]);
});

test('decoys are free and look real, but naming the answer never reaches the TV', async () => {
  const { game, players, score, toRound } = table(['Léa', 'Tom'], { rounds: { 1: { subjectId: 'Tom' } } });
  await toRound();
  players.get('Tom').score = 50;
  game.guess('Tom', 'sand');
  await flush();
  assert.deepEqual(game.tvView().balloons.map(({ text, popped }) => [text, popped]), [['sand', true]]);
  await pass(pictureMs);
  game.guess('Tom', 'croissant');
  await flush();
  assert.equal(game.phase, 'playing');
  assert.equal(game.tvView().balloons.length, 1);
  assert.equal(game.phoneView('Tom').guess.verdict, 'tooTrue');
  assert.equal(score('Tom'), 50);
});

test('Double, Whisper and the last round change the points', async () => {
  const { game, score, toRound } = table(['Léa', 'Tom'], { overrides: { rounds: 2 } });
  await toRound();
  assert.equal(game.double('Léa'), 'Double is for between rounds.');
  assert.equal(game.whisper('Léa'), null);
  assert.equal(game.phoneView('Léa').whisper, 'w1');
  assert.equal(game.phoneView('Tom').whisper, null);
  game.guess('Léa', 'croissant');
  await flush();
  assert.equal(score('Léa'), 50);

  await pass(revealMs);
  assert.equal(game.double('Tom'), null);
  assert.equal(game.double('Tom'), 'You have already played your Double.');
  await pass(leaderboardMs);
  game.ready('Léa');
  game.ready('Tom');
  await pass(introMs);
  assert.equal(game.whisper('Léa'), 'You have already played your Whisper.');
  game.guess('Tom', 'croissant');
  await flush();
  assert.equal(score('Tom'), 400); // 100, final round, doubled
  assert.equal(game.phoneView('Tom').jokers.double, 'used');
});

test('Sabotage blocks one player on the next picture only', async () => {
  const { game, toRound } = table(['Léa', 'Tom']);
  await toRound();
  assert.equal(game.sabotage('Léa', 'Léa'), 'Pick someone who is playing.');
  assert.equal(game.sabotage('Léa', 'Tom'), null);
  assert.equal(game.phoneView('Tom').refusal, null);
  await pass(pictureMs);
  assert.equal(game.phoneView('Tom').sabotagedBy, 'Léa');
  assert.equal(game.guess('Tom', 'croissant'), 'You are sabotaged for this picture.');
  await pass(pictureMs);
  assert.equal(game.guess('Tom', 'croissant'), null);
});

test('only the two lowest scores get the hint', async () => {
  const { game, players } = table(['A', 'B', 'C', 'D', 'E']);
  game.start();
  [40, 30, 20, 10, 0].forEach((points, index) => { players.all()[index].score = points; });
  await pass(introMs);
  assert.deepEqual(['A', 'B', 'C', 'D', 'E'].map((id) => game.phoneView(id).hint), [null, null, null, 'low hint', 'low hint']);
});

test('the game waits for the first two pictures, and holds a picture until the next is painted', async () => {
  const { game, requests } = table(['Léa', 'Tom'], { rounds: { 1: { answer: null, pictures: [null, null, null, null, null] } } });
  game.start();
  assert.equal(game.phase, 'waiting');
  const { round, onProgress } = requests[0];
  round.answer = 'croissant';
  round.pictures[0] = 'p1';
  onProgress();
  assert.deepEqual([game.phase, game.tvView().painted], ['waiting', 1]);
  round.pictures[1] = 'p2';
  onProgress();
  assert.equal(game.phase, 'intro');
  await pass(introMs); await pass(pictureMs); await pass(pictureMs);
  assert.deepEqual([game.frame, game.tvView().drying], [1, true]);
  assert.equal(game.guess('Léa', 'sand'), null, 'guessing stays open while the paint dries');
  round.pictures[2] = 'p3';
  onProgress();
  assert.deepEqual([game.frame, game.tvView().drying], [2, false]);
});

test('a round is asked for once the result two rounds earlier is known and the painter is free', async () => {
  const unpainted = { pictures: ['p1', 'p2', 'p3', 'p4', null] };
  const { game, requests, toRound } = table(['Léa', 'Tom'], { overrides: { rounds: 5 }, rounds: { 2: { ...unpainted } } });
  const numbers = () => requests.map(({ number }) => number);
  await toRound();
  assert.deepEqual(numbers(), [1, 2]);
  game.skip();
  assert.deepEqual(numbers(), [1, 2], 'the painter is still busy with round 2');
  requests[1].round.pictures = ['p1', 'p2', 'p3', 'p4', 'p5'];
  requests[1].onProgress();
  assert.deepEqual(numbers(), [1, 2, 3]);
  assert.equal(requests[2].context.history.length, 1, 'round 3 follows how round 1 went');
});

test('an interrupted game continues at the next round with scores, jokers and guests intact', async () => {
  const first = table(['Léa', 'Tom'], { overrides: { rounds: 4 }, rounds: { 1: { subjectId: 'Tom' } } });
  let saved;
  first.game.on('progress', (progress) => { saved = progress && JSON.parse(JSON.stringify(progress)); });
  await first.toRound();
  first.game.whisper('Léa');
  first.game.guess('Léa', 'croissant');
  await flush();
  first.game.stop();

  const second = table(['Léa', 'Tom'], { overrides: { rounds: 4 }, saved });
  second.players.get('Léa').score = first.score('Léa');
  assert.equal(second.game.tvView().resumeAt, 2);
  assert.equal(second.game.continue(), true);
  assert.deepEqual([second.game.phase, second.game.number, second.score('Léa')], ['intro', 2, 50]);
  assert.equal(second.game.phoneView('Léa').jokers.whisper, 'used');
  assert.deepEqual(second.requests.map(({ number }) => number), [2, 3]);

  second.game.finish();
  assert.equal(second.game.continue(), false, 'a finished game cannot be continued');
});

test('pausing stops the clock and the guesses, and a win waits for the game to resume', async () => {
  const { game, slow, toRound } = table(['Léa', 'Tom']);
  await toRound();
  await pass(4000);
  game.guess('Léa', 'slow');
  game.pause();
  await pass(60_000);
  slow.get('slow')('correct');
  await flush();
  assert.deepEqual([game.phase, game.frame, game.tvView().remaining], ['playing', 0, pictureMs - 4000]);
  assert.equal(game.guess('Tom', 'x'), 'The game is paused.');
  game.resume();
  assert.equal(game.phase, 'reveal');
});

test('every guest who answered the questions is the answer exactly once', async () => {
  const names = ['A', 'B', 'C', 'D'];
  const { game, players, requests } = table(names, { overrides: { rounds: 9 }, random: Math.random });
  for (const player of players.all()) player.interview = { done: player.id !== 'D' };
  game.start();
  for (let i = 0; i < 200 && game.phase !== 'podium'; i += 1) { game.skip(); await flush(); }
  assert.equal(game.phase, 'podium');
  const subjects = requests.map(({ context }) => context.subject?.id).filter(Boolean);
  assert.deepEqual(subjects.sort(), ['A', 'B', 'C']);
  assert.equal(requests[0].context.subject, null, 'the first round is not a guest');
});

test('twists change the rules they announce', async () => {
  const play = async (twist, act) => {
    const t = table(['Léa', 'Tom', 'Zoé'], { rounds: { 1: { twist } } });
    t.game.start();
    assert.ok(t.game.tvView().twist.title);
    t.players.get('Tom').score = 100;
    await pass(settings.twistMs);
    await act(t);
  };
  await play('free', async ({ game, score }) => { game.guess('Tom', 'x'); await flush(); assert.equal(score('Tom'), 100); });
  await play('risky', async ({ game, score }) => { game.guess('Tom', 'x'); await flush(); assert.equal(score('Tom'), 80); });
  await play('warmth', async ({ game, score }) => { game.guess('Léa', 'bread'); await flush(); assert.equal(score('Léa'), 10); });
  await play('jackpot', async ({ game, score }) => { game.guess('Léa', 'croissant'); await flush(); assert.equal(score('Léa'), 200); });
  await play('bounty', async ({ game, score }) => { game.guess('Léa', 'croissant'); await flush(); assert.deepEqual([score('Léa'), score('Tom')], [120, 80]); });
  await play('secret', async ({ game }) => { game.guess('Léa', 'bread'); assert.equal(game.tvView().balloons[0].text, '???'); });
  await play('fast', async ({ game }) => { assert.equal(game.tvView().duration, pictureMs * 0.6); });
});

test('clear matches are recognised without the AI, doubtful ones are not', () => {
  const right = [['Un croissant', 'croissant'], ['CROISANT', 'croissant'], ['the eiffel tower', 'Eiffel Tower'], ["l'œuf", 'oeuf'], ['Zoé', 'Zoe'], ["c'est la tour eiffel", 'Tour Eiffel']];
  const doubtful = [['house', 'mouse'], ['bread', 'croissant'], ['', 'croissant'], ['the', 'croissant'], ['Austria', 'Australia'], ['Slovenia', 'Slovakia'], ['Iraq', 'Iran'], ['cat', 'car']];
  for (const [guess, answer] of right) assert.ok(matches(guess, [answer]), `${guess} should match ${answer}`);
  for (const [guess, answer] of doubtful) assert.ok(!matches(guess, [answer]), `${guess} should not match ${answer}`);
});

test('a guest whose round is replaced by a saved one gets another round later', async () => {
  const { game, players, requests, toRound } = table(['Léa', 'Tom'], { overrides: { rounds: 4 }, random: () => 0, rounds: { 2: { pictures: [null, null, null, null, null] } } });
  players.get('Tom').interview = { turns: [], question: null, done: true };
  await toRound();
  assert.equal(requests[1].context.subject?.id, 'Tom');
  Object.assign(requests[1].round, { subjectId: null, pictures: ['p1', 'p2', 'p3', 'p4', 'p5'] });
  requests[1].onProgress();
  game.skip();
  assert.equal(requests[2].context.subject?.id, 'Tom');
});
