import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { Game } from '../server/game.js';
import { matches } from '../server/match.js';
import { closest, judgeNumber, marginOf } from '../server/numbers.js';
import { makePlan } from '../server/plan.js';
import { KINDS } from '../public/shared/kinds.js';
import { loadSettings } from '../server/settings.js';

const now = { double: 1, whisper: 1, sabotage: 1 }; // every joker is there from the start, unless a test says otherwise
const settings = { ...loadSettings({}), rounds: 3, twistEvery: 0, jokerRounds: now };
const { pictureMs, introMs, revealMs, leaderboardMs, voteMs, giftMs, actMs, rulesMs, choiceMs, pinMs, raceMs, awardMs, midnight } = settings;
const facesMs = 2500; // a round about a player is introduced for longer
const popMs = pictureMs * 0.8; // when the first wrong balloon pops

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
});

const flush = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
// In small steps, because one timer often starts the next.
const pass = async (ms) => {
  for (let i = 1; i <= ms; i += 1) {
    mock.timers.tick(1);
    if (i % 25 === 0) await flush();
  }
  await flush();
};

// A table of players named after their ids, with rounds and verdicts under the test's control.
// The kind of each round is the one of `rounds`, or "pictures".
function table(names, { rounds = {}, overrides = {}, random = () => 0.99, isConnected, saved, plan } = {}) {
  const list = names.map((id) => ({ id, name: id, score: 0, avatar: null, hasSelfie: true }));
  const players = { all: () => list, get: (id) => list.find((player) => player.id === id), save() {} };
  const requests = [];
  const supply = {
    prepare(number, context, onProgress) {
      const round = {
        kind: context.kind, pickerId: context.picker?.id ?? null, answer: 'croissant', category: 'dish', accept: { en: ['croissant'], fr: ['croissant'] }, hint: 'low hint',
        whispers: ['w1', 'w2', 'w3', 'w4'], twist: null, subjectId: context.guests[0]?.id ?? null,
        pictures: ['p1', 'p2', 'p3', 'p4', 'p5'], ...rounds[number],
      };
      if (round.kind === 'pin') Object.assign(round, { place: { name: 'Rome', lat: 41.9, lon: 12.5, continent: 'Europe' }, pictures: ['p1'] });
      if (round.kind === 'race') Object.assign(round, { questions: Array.from({ length: 60 }, (_, index) => ({ text: `Q${index}`, options: ['yes', 'no'], right: index % 2 })), pictures: [] });
      if (round.subjectId) Object.assign(round, { answer: round.subjectId, category: 'player', question: 'What would you be arrested for?', quote: 'Stealing cheese', pictures: ['p1'], ...rounds[number] });
      requests.push({ number, context, round, onProgress });
      return round;
    },
  };
  const slow = new Map(); // guess text -> function that delivers its verdict
  const judged = [];
  const judge = ({ text, tricks, language }) => {
    judged.push({ text, tricks, language });
    if (language && text === 'croissant') return Promise.resolve('language');
    if (text.startsWith('slow')) return new Promise((resolve) => slow.set(text, resolve));
    if (text === 'crash') return Promise.reject(new Error('no answer'));
    return Promise.resolve({ croissant: 'correct', bread: 'warm' }[text] ?? 'wrong');
  };
  const jury = async ({ guesses }) => {
    juries.push(guesses);
    if (guesses.some(({ text }) => text === 'jury down')) throw new Error('no jury');
    const rank = (word) => guesses.filter(({ text }) => text.includes(word)).map(({ id }) => id);
    return { funniest: rank('funny'), silly: rank('silly') };
  };
  const juries = [];
  const kinds = ({ total }) => Array.from({ length: total }, (_, index) => rounds[index + 1]?.kind ?? (rounds[index + 1]?.subjectId ? 'vote' : 'pictures'));
  const game = new Game({ players, settings: { ...settings, ...overrides }, supply, judge, jury, random, isConnected, saved, plan: plan ?? kinds });
  for (const [number, { subjectId }] of Object.entries(rounds)) if (subjectId) players.get(subjectId).stories = { turns: [{}] };
  for (const id of names) game.join(id);
  const score = (id) => players.get(id).score;
  // From wherever the round is to the leaderboard, then on to the next round.
  const toBoard = async () => { while (game.phase !== 'leaderboard') { game.skip(); await flush(); } };
  const nextRound = async () => { for (const id of names) game.ready(id); await pass(leaderboardMs); };
  return { game, players, requests, slow, score, juries, judged, toBoard, nextRound, async toRound() { game.start(); await pass(introMs + (game.round?.subjectId ? facesMs : 0) + (KINDS[game.round.kind].rules ? rulesMs : 0)); } };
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

test('everyone who is right on the same picture wins the same, and the round ends with the picture', async () => {
  const { game, score, toRound } = table(['Léa', 'Tom', 'Zoé']);
  await toRound();
  await pass(pictureMs);
  assert.equal(game.guess('Léa', ' croissant '), null);
  await pass(pictureMs - 1000);
  assert.equal(game.guess('Tom', 'croissant'), null, 'guessing stays open until the end of the picture');
  await flush();
  assert.equal(game.phase, 'playing');
  await pass(1000);
  assert.equal(game.phase, 'reveal');
  assert.deepEqual([score('Léa'), score('Tom'), score('Zoé')], [80, 80, 0]);
  const { winner, finders } = game.tvView().result;
  assert.deepEqual([winner.id, finders.map(({ id, points }) => [id, points])], ['Léa', [['Léa', 80], ['Tom', 80]]]);
  assert.equal(game.guess('Zoé', 'croissant'), 'Wait for the next picture.');
});

test('nothing shows who is right until the wrong balloons pop, one by one and oldest first', async () => {
  const { game, toRound } = table(['Léa', 'Tom', 'Zoé', 'Max']);
  await toRound();
  game.guess('Tom', 'sand');
  game.guess('Léa', 'croissant');
  game.guess('Zoé', 'bread');
  await flush();
  await pass(popMs - 1);
  const popped = () => game.tvView().balloons.filter((balloon) => balloon.popped).map(({ text }) => text);
  assert.deepEqual(game.tvView().balloons.map(({ text }) => text), ['sand', 'croissant', 'bread']);
  assert.deepEqual(popped(), []);
  assert.deepEqual(['Léa', 'Tom', 'Zoé'].map((id) => game.phoneView(id).guess.verdict), [null, null, null]);
  assert.equal(game.tvView().remaining, pictureMs - popMs + 1, 'the clock counts the whole picture');
  await pass(1);
  assert.deepEqual(popped(), ['sand']);
  assert.deepEqual(['Léa', 'Tom', 'Zoé'].map((id) => game.phoneView(id).guess.verdict), [null, 'wrong', null]);
  await pass(900);
  assert.deepEqual(popped(), ['sand', 'bread']);
  assert.equal(game.phoneView('Zoé').guess.verdict, 'warm');
  assert.equal(game.guess('Max', 'mountain'), null);
  await pass(pictureMs - popMs - 900);
  assert.equal(game.phase, 'reveal');
});

test('a really funny guess wins a quarter, every silly one costs 10, and an honest one is free', async () => {
  const { game, juries, players, score, toRound } = table(['Léa', 'Tom', 'Zoé', 'Max', 'Ana', 'Bob']);
  await toRound();
  for (const player of players.all()) player.score = 50;
  players.get('Bob').score = 4;
  game.guess('Léa', 'very funny'); // Léa finds the answer later, so this joke cannot win
  game.guess('Tom', 'funny and silly');
  game.guess('Zoé', 'silly');
  game.guess('Bob', 'so silly');
  await pass(pictureMs);
  game.guess('Léa', 'croissant');
  game.guess('Zoé', 'silly again');
  game.guess('Ana', 'sand');
  await pass(pictureMs);
  await flush();
  assert.equal(juries[0].length, 6);
  const { funniest, silly } = game.tvView().result;
  assert.deepEqual([funniest.id, silly.map(({ id, points }) => [id, points])], ['Tom', [['Zoé', -10], ['Bob', -4], ['Zoé', -10]]], 'the funniest one is forgiven, and no score goes below zero');
  assert.deepEqual(['Léa', 'Tom', 'Zoé', 'Max', 'Ana', 'Bob'].map(score), [130, 70, 30, 50, 50, 0]);
  assert.deepEqual(['Léa', 'Tom', 'Zoé'].map((id) => game.phoneView(id).result.prize), ['first', 'funniest', null]);
  assert.deepEqual(game.phoneView('Zoé').result.silly, ['silly', 'silly again']);
});

test('without a jury, or when nothing is funny, nobody wins and nobody loses', async () => {
  for (const guess of ['jury down', 'sand']) {
    const { game, score, toRound } = table(['Léa', 'Tom']);
    await toRound();
    game.guess('Léa', guess);
    for (let i = 0; i < 4; i += 1) await pass(pictureMs);
    await flush();
    assert.deepEqual([game.phase, game.tvView().result.funniest, game.tvView().result.silly, score('Léa')], ['reveal', null, [], 0]);
  }
});

test('arrival order decides who is first, not the speed of the judge', async () => {
  const { game, slow, score, toRound } = table(['Léa', 'Tom']);
  await toRound();
  game.guess('Léa', 'slow croissant');
  game.guess('Tom', 'croissant');
  await pass(pictureMs);
  assert.equal(game.phase, 'playing', 'the end of the picture waits for the last verdict');
  slow.get('slow croissant')('correct');
  await flush();
  assert.equal(game.tvView().result.winner.id, 'Léa');
  assert.deepEqual([score('Léa'), score('Tom')], [100, 100]);
});

test('a judge that never answers does not hold up the game', async () => {
  const { game, toRound } = table(['Léa', 'Tom']);
  await toRound();
  game.guess('Léa', 'slow');
  await pass(pictureMs);
  assert.deepEqual([game.frame, game.tvView().closing], [0, true]);
  await pass(4000);
  assert.deepEqual([game.frame, game.tvView().closing, game.tvView().balloons.length], [1, false, 0]);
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

test('wrong guesses are free, and one the judge could not read may be sent again', async () => {
  const { game, players, score, toRound } = table(['Léa', 'Tom', 'Zoé']);
  await toRound();
  for (const player of players.all()) player.score = 50;
  game.guess('Léa', 'sand');
  game.guess('Tom', 'bread');
  game.guess('Zoé', 'crash');
  await flush();
  assert.equal(game.guess('Léa', 'croissant'), 'One guess per picture.');
  assert.equal(game.phoneView('Zoé').guess.verdict, 'void');
  assert.equal(game.tvView().balloons.length, 2, 'it may have been right, so it neither stays nor pops');
  assert.equal(game.guess('Zoé', 'sand'), null);
  await pass(pictureMs);
  assert.deepEqual(['Léa', 'Tom', 'Zoé'].map(score), [50, 50, 50], 'a near miss is paid at the reveal, so that it does not tell');
  game.skip();
  assert.deepEqual(['Léa', 'Tom', 'Zoé'].map(score), [50, 70, 50]);
  assert.deepEqual(['Léa', 'Tom'].map((id) => game.phoneView(id).result.prize), [null, 'near']);
});

test('a near miss is private: the TV shows it like a wrong guess', async () => {
  const { game, toRound } = table(['Léa', 'Tom']);
  await toRound();
  game.guess('Léa', 'bread');
  game.guess('Tom', 'sand');
  await pass(popMs); await pass(1500);
  const [warm, wrong] = game.tvView().balloons;
  assert.deepEqual(Object.keys(warm), Object.keys(wrong));
  assert.deepEqual([warm.popped, wrong.popped], [true, true]);
  assert.equal(game.phoneView('Léa').guess.verdict, 'warm');
  assert.equal(game.phoneView('Tom').guess.verdict, 'wrong');
});

test('no screen knows the answer before the reveal', async () => {
  const { game, toRound } = table(['Léa', 'Tom'], { rounds: { 1: { answer: 'SECRET', accept: { en: ['SECRET'], fr: [] } } } });
  await toRound();
  assert.ok(!JSON.stringify([game.tvView(), game.phoneView('Léa')]).includes('SECRET'));
});

test('in "Who said that?" the right votes win 50, and the guest wins 10 for each person fooled', async () => {
  const { game, score, toRound } = table(['Léa', 'Tom', 'Zoé', 'Max', 'Ana'], { rounds: { 1: { subjectId: 'Tom' } } });
  await toRound();
  const { vote } = game.tvView();
  assert.deepEqual([vote.question, vote.quote, vote.faces.length], ['What would you be arrested for?', null, 4]);
  assert.ok(vote.faces.some(({ id }) => id === 'Tom'));
  assert.equal(game.guess('Léa', 'Tom'), 'Wait for the next picture.');
  assert.equal(game.vote('Tom', 'Tom'), 'You cannot pick yourself.');
  assert.equal(game.vote('Léa', 'nobody'), 'Pick one of the faces.');
  const other = vote.faces.find(({ id }) => id !== 'Tom' && id !== 'Léa').id;
  game.vote('Léa', other);
  assert.equal(game.vote('Léa', 'Tom'), null, 'a vote may change');
  const wrong = (id) => vote.faces.find((face) => face.id !== 'Tom' && face.id !== id).id;
  game.vote('Zoé', wrong('Zoé'));
  game.vote('Max', wrong('Max'));
  game.vote('Tom', wrong('Tom'));
  await pass(voteMs * 0.4);
  assert.equal(game.tvView().vote.quote, 'Stealing cheese', 'the words come after the painting');
  assert.equal(game.phase, 'playing', 'Ana has not voted');
  await pass(voteMs * 0.6);
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(['Léa', 'Tom', 'Zoé', 'Max', 'Ana'].map(score), [50, 20, 0, 0, 0]);
  const { subject, finders, vote: result } = game.tvView().result;
  assert.deepEqual([subject.fooled, finders.length, result.votes.length], [2, 1, 3], 'the guest’s own vote never counts');
  assert.deepEqual(['Léa', 'Tom', 'Zoé'].map((id) => game.phoneView(id).result.prize), ['right', null, null]);
});

test('the vote ends early once everyone else has picked, after a last look at the words', async () => {
  const { game, toRound } = table(['Léa', 'Tom', 'Zoé'], { rounds: { 1: { subjectId: 'Tom' } } });
  await toRound();
  game.vote('Léa', 'Tom');
  game.vote('Zoé', 'Léa');
  assert.equal(game.tvView().vote.quote, 'Stealing cheese');
  await pass(4999);
  assert.equal(game.phase, 'playing');
  await pass(1);
  assert.equal(game.phase, 'reveal');
});


test('jokers are played on the leaderboard, before Ready, and count for the next round', async () => {
  const { game, score, toRound, toBoard } = table(['Léa', 'Tom'], { overrides: { rounds: 2 } });
  await toRound();
  assert.equal(game.double('Léa'), 'Jokers are played on the leaderboard, before a round.');
  await toBoard();
  assert.equal(game.whisper('Léa'), null);
  assert.equal(game.double('Tom'), null);
  assert.equal(game.double('Tom'), 'One joker per round. Keep the others!');
  assert.equal(game.sabotage('Tom', 'Léa', 'mouse'), 'One joker per round. Keep the others!');
  assert.equal(game.phoneView('Tom').jokers.double, 'armed');
  game.ready('Léa');
  assert.equal(game.double('Léa'), 'You are ready: too late for a joker.');
  game.ready('Tom');
  await pass(leaderboardMs);
  assert.deepEqual([game.phase, game.tvView().act.joker, game.tvView().act.players.map(({ id }) => id)], ['show', 'double', ['Tom']]);
  await pass(actMs);
  assert.equal(game.tvView().act.joker, 'whisper');
  await pass(actMs + introMs);
  assert.deepEqual([game.phase, game.phoneView('Léa').whisper, game.phoneView('Tom').whisper], ['playing', 'w1', null]);
  game.guess('Léa', 'croissant');
  game.guess('Tom', 'croissant');
  await pass(pictureMs);
  assert.deepEqual([score('Léa'), score('Tom')], [100, 400], '100 in the final round is 200: halved by Whisper, doubled by Double');
  assert.deepEqual([game.phoneView('Léa').jokers.whisper, game.phoneView('Tom').jokers.double], ['used', 'used']);
});

// A game on the leaderboard after round 1, where everybody may use every trick.
async function mischief(names, tricks, options) {
  const t = table(names, options);
  await t.toRound();
  await t.toBoard();
  await pass(leaderboardMs); // the ring has stopped, and the phones show the tricks
  for (const [by, trick, target] of tricks) assert.equal(t.game.sabotage(by, target, trick), null, `${by} plays ${trick}`);
  return { ...t, async play() { for (const id of names) t.game.ready(id); await flush(); t.acts = []; while (t.game.phase === 'show') { t.acts.push(t.game.tvView().act); await pass(actMs * (t.acts.at(-1).bounced ? 1.6 : 1)); } await pass(introMs); return t.acts; } };
}

test('tricks pile up on a victim in the order they were played', async () => {
  // With this random, everyone is offered mouse, mirror, emoji and Spanish.
  const { game, judged, play } = await mischief(['Léa', 'Tom', 'Zoé', 'Max', 'Ana'], [['Léa', 'mouse', 'Tom'], ['Zoé', 'mirror', 'Tom'], ['Max', 'mirror', 'Ana'], ['Ana', 'mouse', 'Zoé']]);
  assert.equal(game.sabotage('Tom', 'Tom', 'mouse'), 'Pick someone who is playing.');
  assert.equal(game.sabotage('Tom', 'Ana', 'bomb'), 'Pick a trick first.', 'only what this Sabotage offers');
  assert.equal(game.sabotage('Tom', 'Ana', 'mirror'), 'Someone has already played this on Ana. Pick another trick.');
  assert.ok(!JSON.stringify(game.phoneView('Tom')).includes('Hungry'), 'the victim knows nothing yet');
  const acts = await play();
  assert.deepEqual(acts.map(({ by, aim, trick }) => [by.id, trick, aim.id]), [['Léa', 'mouse', 'Tom'], ['Zoé', 'mirror', 'Tom'], ['Max', 'mirror', 'Ana'], ['Ana', 'mouse', 'Zoé']]);
  assert.deepEqual(game.phoneView('Tom').pranks.map(({ id, by }) => [id, by]), [['mouse', 'Léa'], ['mirror', 'Zoé']]);
  game.guess('Tom', 'the lion');
  assert.deepEqual([judged.at(-1).text, game.tvView().balloons[0].text, game.tvView().balloons[0].pranks], ['et ol', 'et ol', '🐭🪞']);
  assert.equal(game.phoneView('Léa').jokers.sabotage, 'used');
});

test('a shield sends back whatever comes after it, and only that', async () => {
  const { game, play } = await mischief(['Léa', 'Tom', 'Zoé'], [['Léa', 'mouse', 'Tom'], ['Tom', 'shield'], ['Zoé', 'mirror', 'Tom']]);
  const acts = await play();
  assert.deepEqual(acts.map(({ joker, bounced }) => [joker, bounced]), [['trick', false], ['shield', undefined], ['trick', true]]);
  assert.deepEqual(['Tom', 'Zoé'].map((id) => game.phoneView(id).pranks.map((prank) => prank.id)), [['mouse'], ['mirror']]);
});

test('emojis only, one language only, and one guess for the round', async () => {
  const { game, play } = await mischief(['Léa', 'Tom', 'Zoé', 'Max'], [['Léa', 'emoji', 'Tom'], ['Zoé', 'spanish', 'Max']]);
  await play();
  assert.equal(game.guess('Tom', 'croissant'), 'Emojis only this round!');
  assert.equal(game.guess('Tom', '🥐'), null);
  assert.equal(game.guess('Max', 'croissant'), null);
  assert.equal(game.tvView().balloons.length, 1, 'words in the wrong language wait for the judge');
  await flush();
  assert.deepEqual([game.phoneView('Max').guess.verdict, game.phoneView('Max').language, game.tvView().balloons.length], ['language', 'Spanish', 1]);
  assert.equal(game.guess('Max', 'cruasán'), null, 'and may be said again');

  let turn = 0; // makes the hand start with the last tricks of the list
  const late = await mischief(['Léa', 'Tom'], [['Léa', 'arrow', 'Tom']], { random: () => 1 - (turn += 1) / 1000 });
  await late.play();
  late.game.guess('Tom', 'sand');
  await pass(pictureMs);
  assert.equal(late.game.guess('Tom', 'croissant'), 'You had one arrow, and it has flown.');
});

test('a bomb makes wrong answers cost what a right one would win, and a thief takes half', async () => {
  const backwards = () => { let turn = 0; return () => 1 - (turn += 1) / 1000; };
  const bomb = await mischief(['Léa', 'Tom'], [], { random: backwards() });
  const offered = bomb.game.phoneView('Léa').hand;
  assert.deepEqual(offered, ['bat', 'thief', 'arrow', 'bomb']);

  const { game, players, score, play } = await mischief(['Léa', 'Tom', 'Zoé'], [['Léa', 'thief', 'Tom']], { random: backwards() });
  await play();
  game.guess('Tom', 'croissant');
  game.guess('Zoé', 'croissant');
  await pass(pictureMs);
  assert.deepEqual([score('Léa'), score('Tom'), score('Zoé')], [50, 50, 100]);
  assert.equal(game.tvView().result.finders[0].thief, 'Léa');

  // The bomb is the seventh trick: draw it first in every hand.
  let calls = 0;
  const blast = await mischief(['Léa', 'Tom'], [], { random: () => ((calls += 1) % 10 === 7 ? 0 : 0.99) });
  calls = 0; // hands are drawn when they are first looked at, ten tricks each
  const [by, victim] = ['Léa', 'Tom'];
  assert.equal(blast.game.phoneView(by).hand[0], 'bomb');
  assert.equal(blast.game.sabotage(by, victim, 'bomb'), null);
  await blast.play();
  blast.players.get(victim).score = 150;
  blast.game.guess(victim, 'sand');
  assert.equal(blast.score(victim), 150, 'not before the balloon pops');
  await pass(pictureMs);
  assert.deepEqual([blast.score(victim), blast.game.phoneView(victim).guess.cost], [50, 100]);
  assert.equal(players.all().length, 3);
});

test('before "Who said that?" a Whisper removes a wrong name, and only the tricks that make sense are offered', async () => {
  const { game, players, score, toRound, toBoard, nextRound } = table(['Léa', 'Tom', 'Zoé', 'Max', 'Ana'], { rounds: { 2: { subjectId: 'Tom' } } });
  await toRound();
  await toBoard();
  await pass(leaderboardMs);
  assert.deepEqual(game.phoneView('Léa').hand, ['bomb', 'thief', 'bat']);
  assert.equal(game.sabotage('Zoé', 'Max', 'mouse'), 'Pick a trick first.');
  assert.equal(game.sabotage('Zoé', 'Max', 'bomb'), null);
  assert.equal(game.whisper('Léa'), null);
  await nextRound();
  for (let i = 0; i < 9 && game.phase !== 'playing'; i += 1) { game.skip(); await flush(); }
  const { removed, faces } = game.phoneView('Léa').vote;
  assert.ok(faces.some(({ id }) => id === removed) && !['Tom', 'Léa'].includes(removed));
  assert.equal(game.phoneView('Max').vote.removed, null);
  assert.match(game.vote('Léa', removed), /not them/);
  players.get('Max').score = 80;
  game.vote('Léa', 'Tom');
  game.vote('Max', faces.find(({ id }) => id !== 'Tom' && id !== 'Max').id);
  await pass(voteMs);
  assert.deepEqual([score('Léa'), score('Max')], [25, 30], 'half with a Whisper, and a bomb costs what a right vote wins');
});

test('every other round everyone but the top three gets the used jokers back, but never before a fight', async () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const { game, players, toRound, toBoard, nextRound } = table(names, { overrides: { rounds: 12 }, rounds: { 7: { kind: 'fight' } } });
  const gifts = [];
  game.on('moment', ({ type, names: lucky }) => { if (type === 'gift') gifts.push([game.number + 1, lucky.join('')]); });
  await toRound();
  for (const [index, player] of players.all().entries()) player.score = 100 - index * 10;
  for (let round = 1; round <= 9; round += 1) {
    await toBoard();
    for (const id of names) game.double(id);
    await nextRound();
    for (let i = 0; i < 9 && game.phase !== 'playing'; i += 1) { game.skip(); await flush(); }
  }
  assert.deepEqual(gifts, [[5, 'DEFG'], [8, 'DEFG'], [10, 'DEFG']]);
});

test('jokers arrive one at a time, and the lowest scores get theirs back later', async () => {
  const names = ['A', 'B', 'C', 'D', 'E'];
  const { game, players, toRound, toBoard, nextRound } = table(names, { overrides: { rounds: 12, jokerRounds: { double: 2, whisper: 3, sabotage: 4 } }, rounds: { 3: { kind: 'fight' } } });
  const gifts = [];
  game.on('moment', ({ type, joker, names: lucky }) => { if (type === 'gift') gifts.push([game.number + 1, joker, lucky]); });
  await toRound();
  assert.deepEqual(game.phoneView('A').jokers, {});
  for (let round = 1; round <= 6; round += 1) {
    if (round === 5) {
      for (const [index, player] of players.all().entries()) player.score = 100 - index * 10;
    }
    await toBoard();
    if (round === 3) for (const id of ['A', 'D', 'E']) assert.equal(game.whisper(id), null);
    await nextRound();
    for (let i = 0; i < 9 && game.phase !== 'playing'; i += 1) { game.skip(); await flush(); }
  }
  assert.deepEqual(gifts, [[2, 'double', []], [4, 'whisper', []], [5, 'sabotage', []], [6, null, ['D', 'E']]], 'Whisper waits for a round with something to whisper');
  assert.deepEqual(['A', 'D'].map((id) => game.phoneView(id).jokers.whisper), ['used', 'available']);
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
  assert.equal(game.guess('Léa', 'sand'), 'Wait for the next picture.');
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
  const first = table(['Léa', 'Tom'], { overrides: { rounds: 4 }, rounds: {} });
  let saved;
  first.game.on('progress', (progress) => { saved = progress && JSON.parse(JSON.stringify(progress)); });
  await first.toRound();
  await first.toBoard();
  first.game.whisper('Léa');
  await first.nextRound();
  await pass(actMs + introMs);
  first.game.guess('Léa', 'croissant');
  await pass(pictureMs);
  first.game.stop();

  const second = table(['Léa', 'Tom'], { overrides: { rounds: 4 }, saved });
  second.players.get('Léa').score = first.score('Léa');
  assert.equal(second.game.tvView().resumeAt, 3);
  assert.equal(second.game.continue(), true);
  assert.deepEqual([second.game.phase, second.game.number, second.score('Léa')], ['intro', 3, 50]);
  assert.deepEqual(second.game.phoneView('Léa').jokers, { double: 'available', whisper: 'used', sabotage: 'available' });
  assert.deepEqual(second.requests.map(({ number }) => number), [3, 4]);

  second.game.finish();
  assert.equal(second.game.continue(), false, 'a finished game cannot be continued');
});

test('a reset at any moment leads back to a clean lobby, and nothing left over reaches the next game', async () => {
  const { game, slow, score, requests, toRound } = table(['Léa', 'Tom', 'Zoé']);
  const saved = [];
  game.on('progress', (progress) => saved.push(progress));
  await toRound();
  game.guess('Léa', 'croissant');
  game.guess('Tom', 'funny hat');
  game.guess('Zoé', 'slow one');
  await pass(pictureMs);
  game.reset(); // while a verdict is awaited
  slow.get('slow one')('correct');
  requests[0].onProgress();
  await pass(pictureMs * 6);
  assert.deepEqual([game.phase, game.number, game.tvView().resumeAt, score('Zoé')], ['lobby', 0, undefined, 0]);
  assert.equal(saved.at(-1), null, 'there is nothing to continue');

  await toRound();
  game.guess('Léa', 'croissant');
  game.guess('Tom', 'funny hat');
  await pass(pictureMs);
  assert.equal(game.phase, 'reveal');
  assert.equal(score('Léa'), 100);
  game.reset(); // during the reveal, with points already given
  assert.deepEqual([game.phase, score('Léa'), score('Tom')], ['lobby', 0, 0]);
  assert.equal(game.phoneView('Léa').phase, 'lobby');

  game.start();
  game.forget('Zoé');
  game.finish(); // before the first picture
  game.join('Zoé');
  assert.deepEqual([game.phase, game.phoneView('Tom').played, game.phoneView('Zoé').played], ['podium', true, false], 'whoever joins after the end has not won');
  game.reset(); // from the podium
  assert.equal(game.phase, 'lobby');
  await toRound();
  game.pause();
  game.reset();
  assert.deepEqual([game.phase, game.paused], ['lobby', false]);
});

test('a game has three rounds per player, at least six, and keeps that number after a restart', async () => {
  const names = ['A', 'B', 'C', 'D', 'E'];
  const big = table(names, { overrides: { rounds: 0 } });
  assert.equal(big.game.tvView().total, 15, 'the lobby says how many are planned');
  let saved;
  big.game.on('progress', (progress) => { saved = progress; });
  await big.toRound();
  big.game.join('late');
  assert.equal(big.game.tvView().total, 15, 'it does not change during a game');
  for (let i = 0; i < 4; i += 1) await pass(pictureMs);
  assert.equal(saved.total, 15);
  const again = table(['A', 'B'], { overrides: { rounds: 0 }, saved });
  again.game.continue();
  assert.equal(again.game.tvView().total, 15);

  const small = table(['A', 'B'], { overrides: { rounds: 0 } });
  small.game.start();
  assert.equal(small.game.tvView().total, 6);
});

test('round 1 waits while the rules are explained, until they end or the host skips', async () => {
  for (const cutShort of ['release', 'skip']) {
    const { game } = table(['Léa', 'Tom']);
    game.on('moment', ({ type }) => { if (type === 'start') game.hold(); });
    game.start();
    await pass(introMs * 5);
    assert.deepEqual([game.phase, game.tvView().briefing, game.phoneView('Léa').briefing], ['waiting', true, true]);
    game[cutShort]();
    assert.deepEqual([game.phase, game.tvView().briefing], ['intro', false]);
  }
});

test('pausing stops the clock and the guesses, and the picture ends only after resuming', async () => {
  const { game, slow, toRound } = table(['Léa', 'Tom']);
  await toRound();
  await pass(8000);
  game.guess('Léa', 'slow');
  game.pause();
  await pass(60_000);
  slow.get('slow')('correct');
  await flush();
  assert.deepEqual([game.phase, game.frame, game.tvView().remaining], ['playing', 0, pictureMs - 8000]);
  assert.equal(game.guess('Tom', 'x'), 'The game is paused.');
  game.resume();
  assert.equal(game.phase, 'playing');
  await pass(pictureMs - 8000);
  assert.equal(game.phase, 'reveal');
});

test('a full game: four guests at most are asked about, each once, and the others get to pick', async () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const { game, players, requests } = table(names, { overrides: { rounds: 0 }, random: Math.random, plan: makePlan });
  for (const player of players.all()) player.stories = { turns: [{}], done: true };
  const told = [];
  game.on('moment', ({ type, kind, rules }) => { if (type === 'intro' && rules) told.push(kind); });
  game.start();
  for (let i = 0; i < 400 && game.phase !== 'podium'; i += 1) {
    if (game.phase === 'intro') await pass(introMs + rulesMs + facesMs); else game.skip();
    for (const id of names) if (game.phoneView(id).pick) game.pick(id, 'animal', 'a cat');
    await flush();
  }
  assert.equal(game.phase, 'podium');
  const subjects = requests.map(({ round }) => round.subjectId).filter(Boolean);
  const pickers = requests.map(({ context }) => context.picker?.id).filter(Boolean);
  assert.deepEqual([subjects.length, pickers.length], [4, 4]);
  assert.deepEqual([...subjects, ...pickers].sort(), names, 'everyone has a moment');
  assert.equal(requests[0].context.kind, 'pictures', 'the first round is a simple one');
  assert.equal(new Set(told).size, told.length, 'the rules of a kind of round are told once');
  assert.ok(['number', 'fight', 'pin', 'pick', 'race'].every((kind) => told.includes(kind)));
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
  await play('warmth', async ({ game, score }) => {
    game.guess('Léa', 'bread');
    await flush();
    await pass(pictureMs);
    assert.equal(score('Léa'), 0, 'a higher score would tell before the reveal');
    game.skip();
    assert.equal(score('Léa'), 50);
  });
  await play('jackpot', async ({ game, score }) => { game.guess('Léa', 'croissant'); await pass(pictureMs); assert.equal(score('Léa'), 200); });
  await play('generous', async ({ game, score }) => { await pass(pictureMs); assert.equal(game.tvView().value, 100); game.guess('Zoé', 'croissant'); await pass(pictureMs); assert.equal(score('Zoé'), 100); });
  await play('comedy', async ({ game, score }) => { game.guess('Léa', 'croissant'); game.guess('Zoé', 'funny'); await pass(pictureMs); assert.deepEqual([score('Léa'), score('Zoé')], [100, 100]); });
  await play('french', async ({ game }) => {
    game.guess('Tom', 'bread');
    assert.equal(game.tvView().balloons.length, 0, 'the top two may be right in the wrong language, so their words wait for the judge');
    await flush();
    assert.equal(game.tvView().balloons.length, 1);
  });
  await play('fast', async ({ game }) => { assert.equal(game.tvView().duration, pictureMs * 0.6); });
});

test('clear matches are recognised without the AI, doubtful ones are not', () => {
  const right = [['Un croissant', 'croissant'], ['CROISANT', 'croissant'], ['the eiffel tower', 'Eiffel Tower'], ["l'œuf", 'oeuf'], ['Zoé', 'Zoe'], ["c'est la tour eiffel", 'Tour Eiffel']];
  const doubtful = [['house', 'mouse'], ['bread', 'croissant'], ['', 'croissant'], ['the', 'croissant'], ['Austria', 'Australia'], ['Slovenia', 'Slovakia'], ['Iraq', 'Iran'], ['cat', 'car']];
  for (const [guess, answer] of right) assert.ok(matches(guess, [answer]), `${guess} should match ${answer}`);
  for (const [guess, answer] of doubtful) assert.ok(!matches(guess, [answer]), `${guess} should not match ${answer}`);
});

test('a guest whose round is replaced by a saved one may still be asked about later', async () => {
  const { game, players, requests, toRound } = table(['Léa', 'Tom'], { overrides: { rounds: 4 }, rounds: { 2: { kind: 'vote', pictures: [null] }, 3: { kind: 'vote' } } });
  players.get('Tom').stories = { turns: [{}], question: null, done: true };
  await toRound();
  assert.deepEqual(requests[1].context.guests.map(({ id }) => id), ['Tom']);
  Object.assign(requests[1].round, { kind: 'pictures', subjectId: null, answer: 'x', pictures: ['p1', 'p2', 'p3', 'p4', 'p5'] });
  requests[1].onProgress();
  game.skip();
  assert.equal(requests[2].context.kind, 'vote');
});

test('everyone is told what to look for, and that a round is about a player, but never which one', async () => {
  const plain = table(['Léa', 'Tom']);
  await plain.toRound();
  assert.equal(plain.game.tvView().category.title, 'It’s something to eat!');
  assert.equal(plain.game.phoneView('Tom').category.question, 'Which food is it?');

  // Whoever it is about, the TV and the other phones must receive exactly the same.
  const [zoe, lea] = ['Zoé', 'Léa'].map((name) => table(['Léa', 'Tom', 'Zoé', 'Max'], { rounds: { 1: { subjectId: name } } }).game);
  zoe.start();
  lea.start();
  for (const phase of ['intro', 'playing']) {
    assert.deepEqual([zoe.phase, zoe.tvView().category.title, zoe.phoneView('Tom').category.id], [phase, 'Who said that?', 'player']);
    assert.deepEqual(zoe.tvView(), lea.tvView());
    assert.deepEqual(zoe.phoneView('Tom'), lea.phoneView('Tom'));
    if (phase === 'playing') for (const game of [zoe, lea]) game.vote('Zoé', 'Tom'); // the guest votes like anyone else
    assert.deepEqual(zoe.tvView(), lea.tvView());
    assert.deepEqual([zoe.phoneView('Zoé').subject, zoe.phoneView('Tom').subject], [true, false]);
    await pass(introMs + facesMs);
  }
});

test('the plan of a game for eight has the agreed mix, and any size of table gets a sensible one', () => {
  for (let i = 0; i < 40; i += 1) {
    const plan = makePlan({ total: 24, guests: 8, players: 8 });
    const count = (kind) => plan.filter((one) => one === kind).length;
    assert.deepEqual(['pictures', 'number', 'pick', 'vote', 'fight', 'pin', 'race'].map(count), [6, 4, 4, 4, 3, 2, 1]);
    assert.deepEqual([plan[0], plan.at(-1)], ['pictures', 'race']);
    assert.ok(plan.lastIndexOf('vote') < plan.indexOf('pick'), 'whoever picks was not chosen for a vote: nobody may guess from that');
    assert.notEqual(plan[2], 'fight', 'Whisper arrives before round 3');
  }
  for (const [total, players, guests] of [[6, 2, 2], [9, 3, 1], [12, 4, 0], [60, 20, 20], [3, 2, 0]]) {
    const plan = makePlan({ total, players, guests });
    assert.equal(plan.length, total);
    assert.ok(plan.filter((one) => one === 'vote').length <= guests);
  }
});

test('numbers: a margin, near misses, and the closest guess wins when nobody has it', async () => {
  assert.deepEqual(['1969', '1 966', '1975', '1980', 'a lot'].map((text) => judgeNumber({ value: 1969, margin: marginOf({ type: 'year', value: 1969 }) }, text)), ['correct', 'correct', 'warm', 'wrong', 'void']);
  assert.deepEqual([marginOf({ type: 'year', value: 1789 }), marginOf({ type: 'temperature', value: 100 }), marginOf({ type: 'measure', value: 330 }), marginOf({ type: 'count', value: 12 })], [25, 5, 33, 0]);
  assert.deepEqual(closest(330, [{ text: '100' }, { text: '400' }, { text: '260' }]).map(({ text }) => text), ['400', '260']);

  const round = { kind: 'number', answer: '330 metres', question: 'How tall is it, in metres?', type: 'measure', value: 330, margin: 33, rule: 'Within 10% is right', unit: 'metres' };
  const { game, score, juries, toRound, toBoard, nextRound } = table(['Léa', 'Tom', 'Zoé'], { rounds: { 1: round, 2: { ...round } } });
  await toRound();
  assert.deepEqual([game.tvView().category.question, game.tvView().category.rule], [round.question, round.rule]);
  assert.equal(game.guess('Léa', 'very tall'), 'Type a number.');
  game.guess('Léa', '300');
  game.guess('Tom', '360 m');
  game.guess('Zoé', '270');
  await pass(pictureMs);
  assert.deepEqual([score('Léa'), score('Tom'), score('Zoé')], [100, 100, 20]);
  assert.equal(juries.length, 0, 'there is no joke in a number');
  await toBoard();
  await nextRound();
  await pass(introMs);
  assert.equal(game.phoneView('Léa').rules ?? null, null, 'the rules are told once');
  game.guess('Léa', '100');
  game.guess('Tom', '500');
  await pass(pictureMs);
  game.skip();
  assert.deepEqual(game.tvView().result.best.map(({ id, points, text }) => [id, points, text]), [['Tom', 40, '500']]);
  assert.equal(game.phoneView('Tom').result.prize, 'closest');
});

test('your pick: only the one who picks knows, and they win 20 for each person who finds it', async () => {
  const { game, score, requests, toRound, toBoard, nextRound } = table(['Léa', 'Tom', 'Zoé'], { rounds: { 2: { kind: 'pick' } } });
  game.start();
  const pickers = ['Léa', 'Tom', 'Zoé'].filter((id) => game.phoneView(id).pick);
  assert.equal(pickers.length, 1);
  const [picker] = pickers;
  const others = ['Léa', 'Tom', 'Zoé'].filter((id) => id !== picker);
  assert.equal(game.pick(others[0], 'animal', 'cat'), 'It is not your turn to pick.');
  assert.equal(game.pick(picker, 'weather', 'rain'), 'Pick a topic first.');
  assert.equal(game.pick(picker, 'dish', ' '), 'Type the answer they must find.');
  assert.equal(game.pick(picker, 'dish', ' croissant '), null);
  await pass(introMs);
  assert.equal(requests[1].context.picker.id, picker);
  assert.deepEqual(await requests[1].context.picker.choice, { topic: 'dish', answer: 'croissant' });
  assert.ok(!JSON.stringify([game.tvView(), ...others.map((id) => game.phoneView(id))]).includes('croissant'), 'nobody else hears of it');
  await toBoard();
  await pass(leaderboardMs);
  assert.deepEqual([game.tvView().next.kind, game.tvView().next.picker.id], ['pick', picker], 'the ring says who');
  assert.match(game.double(picker), /not guessing/);
  assert.match(game.sabotage(others[0], picker, 'mouse'), /not guessing/);
  assert.ok(!game.phoneView(others[0]).targets.some(({ id }) => id === picker));
  await nextRound();
  await pass(introMs + rulesMs);
  assert.match(game.guess(picker, 'croissant'), /You chose the answer/);
  for (const id of others) game.guess(id, 'croissant');
  await pass(pictureMs);
  assert.deepEqual([score(picker), ...others.map(score)], [40, 100, 100]);
  assert.equal(game.phoneView(picker).result.picker, true);
});

test('hard subjects get four answers on the phones once two pictures have not been enough', async () => {
  const hard = { choices: ['bagel', 'donut', 'pretzel'] };
  const { game, score, toRound } = table(['Léa', 'Tom', 'Zoé'], { rounds: { 1: hard } });
  await toRound();
  assert.equal(game.tvView().choice, null);
  await pass(pictureMs);
  assert.deepEqual([game.frame, game.tvView().nextValue, game.tvView().choiceNext], [1, 50, true]);
  game.guess('Zoé', 'bread');
  await pass(pictureMs);
  const { choice } = game.phoneView('Léa');
  assert.equal(choice.options.length, 4);
  assert.ok(!JSON.stringify([game.tvView(), game.phoneView('Léa')]).includes('right'), 'nothing says which one is right');
  assert.equal(game.guess('Léa', 'croissant'), 'Wait for the next picture.');
  const option = (text) => choice.options.find((one) => one.text === text).id;
  assert.equal(game.choose('Léa', option('bagel')), null);
  assert.equal(game.choose('Léa', option('croissant')), null, 'a choice may change');
  game.choose('Tom', option('donut'));
  assert.deepEqual(game.tvView().choice.chosen, ['Léa', 'Tom'], 'the TV says who has chosen, not what');
  assert.equal(game.tvView().choice.picks, undefined);
  await pass(choiceMs);
  assert.equal(game.phase, 'reveal');
  assert.deepEqual([score('Léa'), score('Tom'), score('Zoé')], [50, 0, 20]);

  const found = table(['Léa', 'Tom'], { rounds: { 1: hard } });
  await found.toRound();
  found.game.guess('Léa', 'croissant');
  await pass(pictureMs);
  assert.equal(found.game.phase, 'reveal', 'no choice when someone has found it');
});

test('a fight: bets, duels, and points for the winner and those who believed in them', async () => {
  const names = ['Léa', 'Tom', 'Zoé', 'Max'];
  const { game, score, toRound } = table(names, { rounds: { 1: { kind: 'fight' } } });
  await toRound();
  const { play } = game.tvView();
  assert.equal(play.step, 'bets');
  const [a, b] = play.fighters.map(({ id }) => id);
  const [fan, doubter] = names.filter((id) => ![a, b].includes(id));
  assert.equal(game.play(a, { bet: a }), 'Fighters cannot bet.');
  game.play(fan, { bet: a });
  game.play(doubter, { bet: b });
  await pass(5000);
  for (let guard = 0; game.phase === 'playing' && guard < 5; guard += 1) {
    await pass(4500);
    const { duel, step } = game.tvView().play;
    assert.equal(step, 'duel');
    assert.equal(duel.go, undefined, 'the TV must not beat the fighters to the flash');
    const mine = game.phoneView(a).play.duel;
    const at = { duel: mine.number };
    if (mine.id === 'taps') { await pass(3000); game.play(a, { ...at, taps: 20 }); game.play(b, { ...at, taps: 500 }); assert.ok(game.tvView().play.duel.taps[1] < 60, 'nobody taps that fast'); }
    else if (mine.id === 'reflex') { game.play(a, { ...at, ms: 250 }); game.play(b, { ...at, ms: 20 }); }
    else { assert.equal(mine.question.right, undefined); const good = mine.question.options.findIndex((option) => option === solve(mine.question.text)); game.play(a, { ...at, ms: 1800, option: good }); game.play(b, { ...at, ms: 900, option: (good + 1) % 4 }); }
    while (game.phase === 'playing' && game.tvView().play.step === 'duel') await pass(100);
    await pass(3500);
  }
  assert.equal(game.phase, 'reveal');
  assert.deepEqual([a, b, fan, doubter].map(score), [50, 0, 20, 0]);
  assert.equal(game.tvView().result.fight.champion, a);
});
const solve = (text) => { const [, x, sign, y] = text.match(/(\d+)\s*(\D)\s*(\d+)/); return String({ '+': +x + +y, '−': x - y, '-': x - y, '×': x * y }[sign]); };

test('the map: the closest pins win, and a last look is enough once everyone has one', async () => {
  const names = ['Léa', 'Tom', 'Zoé', 'Max'];
  const { game, score, toRound } = table(names, { rounds: { 1: { kind: 'pin' } } });
  await toRound();
  assert.ok(!JSON.stringify([game.tvView(), game.phoneView('Léa')]).includes('41.9'), 'the place is not on the phones');
  game.play('Léa', { lat: 48.9, lon: 2.3 });
  game.play('Tom', { lat: 41, lon: 12 });
  game.play('Zoé', { lat: 0, lon: -60 });
  assert.equal(game.play('Max', { lat: 200, lon: 0 }), 'Tap somewhere on the map.');
  assert.equal(game.play('Max', { lat: -30, lon: 150 }), null);
  assert.deepEqual(game.tvView().play.placed, names, 'who has a pin, not where');
  assert.equal(game.tvView().play.pins, undefined);
  await pass(3000);
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(names.map(score), [60, 100, 40, 0]);
  const { pin } = game.tvView().result;
  assert.ok(pin.pins[0].id === 'Tom' && pin.pins[0].km < 150);
});

test('the race: right answers move a rocket, wrong ones slide it back, and the first across wins most', async () => {
  const { game, score, toRound } = table(['Léa', 'Tom', 'Zoé'], { overrides: { rounds: 1 }, rounds: { 1: { kind: 'race' } } });
  await toRound();
  assert.equal(game.play('Léa', { number: 0, option: 0 }), 'Wait for the start!');
  const sent = [];
  game.on('change', () => sent.push(game.tvView().play?.step));
  await pass(6000);
  assert.equal(sent.at(-1), 'run', 'the screens are told that the race has started');
  const answer = async (id, good) => {
    const { question, boost } = game.phoneView(id).play;
    assert.equal(question.right, undefined);
    if (boost) return game.play(id, { boost: 24 });
    const right = question.number % 2;
    return game.play(id, { number: question.number, option: good ? right : 1 - right });
  };
  await answer('Léa', true);
  assert.equal(game.phoneView('Léa').play.at, 6);
  await answer('Léa', false);
  assert.deepEqual([game.phoneView('Léa').play.at, game.phoneView('Léa').play.stall > 0], [3, true]);
  await answer('Léa', true);
  assert.equal(game.phoneView('Léa').play.at, 3, 'a rocket that has slid back waits a moment');
  await pass(2000);
  await answer('Tom', true);
  for (let i = 0; i < 40 && game.phoneView('Léa').play?.arrived === null; i += 1) { await answer('Léa', true); await pass(250); }
  assert.equal(game.phoneView('Léa').play.arrived, 1);
  game.pause();
  await pass(raceMs);
  assert.equal(game.phase, 'playing', 'a pause stops the race too');
  game.resume();
  await pass(raceMs);
  assert.equal(game.phase, 'reveal');
  assert.deepEqual([score('Léa'), score('Tom'), score('Zoé')], [200, 150, 0], 'the prizes of the race are not doubled, and a rocket that never moved wins nothing');
});

test('midnight strikes after a round, never during one, and the next round counts double', async () => {
  const { game, score, toRound, nextRound } = table(['Léa', 'Tom']);
  await toRound();
  game.setMidnight(Date.now() + 1000);
  await pass(5000);
  assert.equal(game.phase, 'playing');
  game.guess('Léa', 'croissant');
  await pass(pictureMs);
  await pass(revealMs);
  assert.deepEqual([game.phase, game.tvView().midnight.step], ['midnight', 'soon']);
  await pass(midnight.soonMs);
  assert.deepEqual([game.tvView().midnight.step, game.phoneView('Tom').midnight.step], ['count', 'count']);
  await pass(midnight.countMs + midnight.partyMs);
  assert.equal(game.phase, 'leaderboard');
  assert.equal(score('Léa'), 100);
  assert.deepEqual([game.tvView().played, game.tvView().midnightDone], [['pictures'], true], 'the TV lights the planets already visited');
  await nextRound();
  assert.ok(game.tvView().firstOfYear);
  await pass(introMs);
  assert.equal(game.tvView().value, 200);
  game.guess('Tom', 'croissant');
  await pass(pictureMs);
  assert.equal(score('Tom'), 200);
  await pass(revealMs);
  assert.equal(game.phase, 'leaderboard', 'midnight comes once');
});

test('awards come before the podium, for what people did and not for their points', async () => {
  const { game, toRound, toBoard } = table(['Léa', 'Tom'], { overrides: { rounds: 1 } });
  await toRound();
  game.guess('Léa', 'croissant');
  game.guess('Tom', 'silly thing');
  await pass(pictureMs);
  await toBoard();
  await pass(settings.lastLeaderboardMs);
  assert.deepEqual([game.phase, game.tvView().award.id, game.tvView().award.player.id, game.phoneView('Léa').award.mine], ['awards', 'eagle', 'Léa', true]);
  await pass(awardMs);
  assert.deepEqual([game.tvView().award.id, game.tvView().award.player.id], ['dud', 'Tom']);
  await pass(awardMs);
  assert.equal(game.phase, 'podium');
});
