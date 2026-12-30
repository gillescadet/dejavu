import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Archive } from '../server/archive.js';
import { CATEGORIES, FAMILIES, OPENINGS } from '../server/categories.js';
import { Host } from '../server/host.js';
import { createJury } from '../server/jury.js';
import { Interviewer, MAX_QUESTIONS, QUESTIONS } from '../server/interviewer.js';
import { Media } from '../server/media.js';
import { Supply } from '../server/supply.js';
import { createVoice } from '../server/voice.js';
import { createWriter } from '../server/writer.js';

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (check) => { for (let i = 0; i < 200; i += 1) { if (check()) return; await tick(); } throw new Error('timed out'); };
const context = { kind: 'pictures', guests: [], picker: null, twist: false, history: [] };
const vote = { ...context, kind: 'vote', guests: [{ id: 'x', name: 'Tom' }] };
const guestRound = (name) => ({ answer: name, subjectId: 'x', category: 'player', question: 'What?', quote: 'Cheese', prompts: ['1'] });
const written = (answer) => ({ answer, category: 'animal', accept: { en: [answer], fr: [] }, prompts: ['1', '2', '3', '4', '5'], whispers: ['a', 'b', 'c', 'd'], hint: 'h', twist: null });

function supplyWith(t, { write, paint, patienceMs, pickMs }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dejavu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const archive = new Archive(dir);
  const save = (answer) => {
    const folder = archive.newFolder(answer);
    for (let i = 1; i <= 5; i += 1) writeFileSync(path.join(folder, `${i}.jpg`), 'x');
    archive.complete(folder, { ...written(answer), guest: false });
  };
  return { archive, save, supply: new Supply({ write, paint, archive, media: new Media(), patienceMs, pickMs }) };
}
const paintFile = async (_, file) => writeFileSync(file, 'x');

test('a round is written, painted and saved, and its picture addresses give nothing away', async (t) => {
  const { supply, archive } = supplyWith(t, { write: async () => written('A snail'), paint: paintFile });
  const round = supply.prepare(1, context, () => {});
  await until(() => archive.all().length === 1);
  assert.equal(round.answer, 'A snail');
  assert.ok(round.pictures.every((url) => /^\/media\/[\w-]+\.jpg$/.test(url)));
  assert.equal('prompts' in round, false);
});

test('one failed painting is tried again, and one that fails twice is covered by a neighbour', async (t) => {
  const tries = {};
  const paint = async (prompt, file) => {
    tries[prompt] = (tries[prompt] ?? 0) + 1;
    if (prompt === '3' || (prompt === '2' && tries[prompt] === 1)) throw new Error('busy');
    writeFileSync(file, 'x');
  };
  const { supply, archive } = supplyWith(t, { write: async () => written('A snail'), paint });
  const round = supply.prepare(1, context, () => {});
  await until(() => round.pictures.every(Boolean));
  assert.deepEqual([tries[2], tries[3]], [2, 2]);
  assert.equal(round.pictures[2], round.pictures[1]);
  assert.equal(archive.all().length, 0, 'an incomplete round is not saved');
});

test('movies, places, brands, famous people, animals and stories take turns, and a game opens with something simple', async (t) => {
  const asked = [];
  const { supply } = supplyWith(t, { write: async ({ category }) => { asked.push(category); return written(`answer ${asked.length}`); }, paint: paintFile });
  for (let i = 1; i <= 25; i += 1) supply.prepare(i, context, () => {});
  await until(() => asked.length === 25);
  assert.ok(OPENINGS.includes(asked[0]));
  for (let i = 1; i < 25; i += FAMILIES.length) {
    const families = asked.slice(i, i + FAMILIES.length).map((one) => FAMILIES.findIndex((family) => family.includes(one)));
    assert.equal(new Set(families).size, FAMILIES.length, 'one of each family');
  }
  for (const one of [...FAMILIES.flat(), ...OPENINGS]) assert.ok(CATEGORIES[one].themes.length, `${one} exists`);
});

test('the answer a player picks is what gets written, and without one in time the round is like any other', async (t) => {
  const briefs = [];
  const { supply } = supplyWith(t, { write: async (brief) => { briefs.push(brief); return written('A cat'); }, paint: paintFile, pickMs: 30 });
  const picked = supply.prepare(2, { ...context, kind: 'pick', picker: { id: 'x', name: 'Tom', choice: Promise.resolve({ topic: 'animal', answer: 'a cat' }) } }, () => {});
  await until(() => picked.answer);
  assert.deepEqual([briefs[0].category, briefs[0].chosen, picked.kind, picked.pickerId, picked.chosen], ['animal', 'a cat', 'pick', 'x', undefined]);
  const keepAlive = setInterval(() => {}, 5);
  const late = supply.prepare(3, { ...context, kind: 'pick', picker: { id: 'x', name: 'Tom', choice: new Promise(() => {}) } }, () => {});
  await until(() => late.answer);
  clearInterval(keepAlive);
  assert.deepEqual([late.kind, late.pickerId, briefs[1].chosen], ['pictures', null, undefined]);
});

test('the race and the map always have what they need, even without the AI', async (t) => {
  const { supply } = supplyWith(t, { write: async () => { throw new Error('down'); }, paint: paintFile });
  const race = supply.prepare(2, { ...context, kind: 'race' }, () => {});
  await until(() => race.questions);
  assert.ok(race.questions.length >= 50 && race.questions.every(({ text, options, right }) => text && options.length === 2 && [0, 1].includes(right)));
  const pin = supply.prepare(3, { ...context, kind: 'pin' }, () => {});
  await until(() => pin.place);
  assert.deepEqual([pin.pictures, typeof pin.place.lat], [[], 'number']);
});

test('a number is checked before it is painted: a doubtful fact means another try, and a second one gives up', async () => {
  const reply = (value) => ({ question: 'Which year?', value, answer: `${value}, a year`, unit: 'year', pictures: ['1', '2', '3', '4', '5'], facts: ['a', 'b', 'c', 'd'], whispers: ['a', 'b', 'c', 'd'], hint: 'h' });
  const prompts = [];
  const writerWith = (verdicts) => {
    let year = 1968;
    return createWriter({ model: 'w', checker: 'c', ask: async ({ model, prompt }) => {
      if (model === 'c') return { wrong: verdicts.shift(), why: 'It was the year after.' };
      prompts.push(prompt);
      return reply(year += 1);
    } });
  };
  const brief = { kind: 'number', type: 'year', twist: false, avoid: [], spoiled: [7] };
  const round = await writerWith([[1], []])(brief);
  assert.deepEqual([round.value, round.margin, round.rule, round.category], [1970, 5, 'Within 5 years is right', 'number']);
  assert.match(prompts[1], /refused.*It was the year after/s);
  await assert.rejects(writerWith([[1], [2]])(brief), /did not pass/);
});

test('the writer chooses among the answers of all the guests, and says whose it is', async () => {
  const guests = [{ id: 'a', name: 'Léa', stories: { turns: [{ question: 'Q1', answer: 'cheese' }] } }, { id: 'b', name: 'Tom', stories: { turns: [{ question: 'Q2', answer: 'a goat', detail: 'on the roof' }] } }];
  const round = await createWriter({ model: 'w', ask: async () => ({ number: 2, quote: '“A goat on the roof.”', description: 'A goat' }) })({ kind: 'vote', guests });
  assert.deepEqual([round.subjectId, round.answer, round.question, round.quote], ['b', 'Tom', 'Q2', 'A goat on the roof.']);
});

test('unseen saved rounds come first, then those seen longest ago, also after a restart', async (t) => {
  let down = true;
  const write = async () => { if (down) throw new Error('down'); return written('A snail'); };
  const { supply, save, archive } = supplyWith(t, { write, paint: paintFile });
  for (const answer of ['A piano', 'A giraffe', 'A waffle']) save(answer);
  const next = async (from) => { const round = from.prepare(2, context, () => {}); await until(() => round.pictures.every(Boolean)); await tick(); return round.answer; };

  const first = await next(supply);
  assert.deepEqual(supply.trouble, { left: 2, stuck: false });
  const restarted = new Supply({ write, paint: paintFile, archive, media: new Media() });
  const rest = [await next(restarted), await next(restarted)];
  assert.equal(new Set([first, ...rest]).size, 3, 'nothing repeats while something is unseen');
  assert.deepEqual(restarted.trouble, { left: 0, stuck: false });
  assert.equal(await next(restarted), first);
  assert.equal(await next(restarted), rest[0]);

  down = false;
  assert.equal(await next(restarted), 'A snail');
  assert.equal(restarted.trouble, null, 'the warning goes away once the AI delivers again');
});

test('rounds saved by the first version can still be played', async (t) => {
  const { supply, archive } = supplyWith(t, { write: async () => { throw new Error('down'); }, paint: paintFile });
  for (const [answer, old] of [['A piano', { kind: 'thing' }], ['Paris', { kind: 'place', category: undefined }], ['A waffle', {}]]) {
    const folder = archive.newFolder(answer);
    for (let i = 1; i <= 5; i += 1) writeFileSync(path.join(folder, `${i}.jpg`), 'x');
    archive.complete(folder, { ...written(answer), ...old });
  }
  for (let i = 0; i < 3; i += 1) {
    const round = supply.prepare(2, context, () => {});
    await until(() => round.pictures.every(Boolean));
    assert.equal(round.kind, 'pictures');
    assert.equal(round.category, round.answer === 'Paris' ? null : 'animal', 'never the subject of the round it replaces');
  }
});

test('with no saved round at all, the host is told', async (t) => {
  const { supply } = supplyWith(t, { write: async () => { throw new Error('down'); }, paint: paintFile });
  let calls = 0;
  supply.prepare(1, context, () => { calls += 1; });
  await until(() => calls);
  assert.deepEqual(supply.trouble, { left: 0, stuck: true });
});

test('a saved round steps in when the AI fails or is too slow, and a guest round is never saved for reuse', async (t) => {
  const broken = supplyWith(t, { write: async () => { throw new Error('down'); }, paint: paintFile });
  broken.save('A piano');
  const rescued = broken.supply.prepare(2, vote, () => {});
  await until(() => rescued.answer);
  assert.deepEqual([rescued.kind, rescued.answer, rescued.subjectId, rescued.pictures.filter(Boolean).length], ['pictures', 'A piano', null, 5]);

  const slow = supplyWith(t, { write: () => new Promise(() => {}), paint: paintFile, patienceMs: 20 });
  slow.save('A giraffe');
  let calls = 0;
  const late = slow.supply.prepare(1, context, () => { calls += 1; });
  const keepAlive = setInterval(() => {}, 5);
  await until(() => late.answer);
  clearInterval(keepAlive);
  assert.deepEqual([late.answer, calls], ['A giraffe', 1]);

  const guest = supplyWith(t, { write: async () => guestRound('Tom'), paint: paintFile });
  const round = guest.supply.prepare(2, vote, () => {});
  await until(() => round.pictures.every(Boolean));
  await tick(20);
  assert.equal(guest.archive.all().length, 0);
});

test('the questions differ between guests, a thin answer gets one follow-up, and a silent AI changes nothing', async (t) => {
  t.mock.method(console, 'error', () => {});
  let reply = 'OK';
  const ask = async () => { if (!reply) throw new Error('down'); return reply; };
  const guests = Array.from({ length: 6 }, (_, index) => ({ id: `${index}`, name: `Guest ${index}` }));
  const interviewer = new Interviewer({ ask, model: 'test', save() {}, changed() {}, everyone: () => guests });
  assert.equal(interviewer.view(guests[0]).step, 'invite');
  for (const guest of guests) interviewer.start(guest);
  assert.equal(new Set(guests.map(({ stories }) => stories.question)).size, 6);

  const [lea] = guests;
  const first = interviewer.view(lea).question;
  interviewer.swap(lea);
  assert.notEqual(interviewer.view(lea).question, first);
  await interviewer.answer(lea, '  ');
  assert.equal(interviewer.view(lea).number, 1, 'an empty answer does not count');
  reply = 'Which food, exactly?';
  await interviewer.answer(lea, 'food');
  assert.deepEqual([interviewer.view(lea).question, interviewer.view(lea).number], ['Which food, exactly?', 1]);
  await interviewer.answer(lea, 'my neighbour’s camembert');
  assert.deepEqual([lea.stories.turns[0].detail, interviewer.view(lea).number, interviewer.view(lea).mayStop], ['my neighbour’s camembert', 2, true]);
  await interviewer.answer(lea, 'travel');
  interviewer.swap(lea);
  assert.deepEqual([lea.stories.turns.length, interviewer.view(lea).number], [2, 3], 'the follow-up may be skipped');
  reply = null;
  await interviewer.answer(lea, 'a goat');
  assert.deepEqual([interviewer.view(lea).step, lea.stories.turns.length], ['done', MAX_QUESTIONS]);

  const [, tom] = guests;
  interviewer.stop(tom);
  assert.equal(interviewer.view(tom).step, 'asking', 'too early to stop');
  await interviewer.answer(tom, 'a goat');
  interviewer.stop(tom);
  assert.equal(interviewer.view(tom).step, 'done');
});

test('the host never knows the answer while a round is played, and a muted host only writes', async () => {
  const game = new EventEmitter();
  const prompts = [];
  const shown = [];
  let spoken = 0;
  const host = new Host({
    game, model: 'test', ask: async ({ prompt }) => { prompts.push(prompt); return 'What a line!'; },
    speak: async () => { spoken += 1; return { file: 'x.mp3', seconds: 0.01 }; }, show: (line) => shown.push(line),
  });
  host.muted = true;
  game.emit('moment', { type: 'miss', name: 'Tom', text: 'a sofa' });
  await until(() => shown.length === 1);
  assert.match(prompts[0], /Tom guessed: "a sofa"/);
  assert.deepEqual([spoken, shown[0].file], [0, null]);
});

test('new questions for everyone erase the answers, and nobody gets a question twice', async () => {
  const guests = [{ id: 'a', name: 'Léa' }, { id: 'b', name: 'Tom' }, { id: 'c', name: 'Zoé' }];
  let reply = async () => 'OK';
  const interviewer = new Interviewer({ ask: () => reply(), model: 'test', save() {}, changed() {}, everyone: () => guests });
  const [lea, tom] = guests;
  const seen = [];
  const games = Math.ceil(QUESTIONS.length / MAX_QUESTIONS) + 1;
  for (let game = 0; game < games; game += 1) {
    interviewer.start(lea);
    for (let i = 0; i < MAX_QUESTIONS; i += 1) { seen.push(interviewer.view(lea).question); await interviewer.answer(lea, 'a goat'); }
    interviewer.restart();
    assert.equal(interviewer.view(lea).step, 'invite');
  }
  assert.equal(new Set(seen.slice(0, QUESTIONS.length)).size, QUESTIONS.length, 'all of them before any comes back');
  assert.ok(seen.every(Boolean));

  // A reply of the AI about an answer that has just been erased changes nothing.
  let finish;
  reply = () => new Promise((resolve) => { finish = resolve; });
  interviewer.start(tom);
  const answering = interviewer.answer(tom, 'food');
  interviewer.restart();
  interviewer.start(tom);
  finish('Which food?');
  await answering;
  assert.deepEqual([tom.stories.turns.length, interviewer.view(tom).number, Boolean(interviewer.view(tom).question)], [0, 1, true]);
});

test('the jury may find nothing funny, and its numbers are checked', async () => {
  const guesses = [{ id: 11, text: 'a sofa' }, { id: 12, text: 'Mars' }];
  const juryWith = (reply) => createJury({ model: 'test', ask: async () => reply })({ answer: 'A snail', category: 'animal', guesses });
  assert.deepEqual(await juryWith('funniest: 2\nsilly: 1, 9'), { funniest: [12], silly: [11] });
  assert.deepEqual(await juryWith('**Funniest:** none\n**Silly:** 1, 2'), { funniest: [], silly: [11, 12] });
  assert.deepEqual(await juryWith('funniest: none\nsilly: none'), { funniest: [], silly: [] });
  await assert.rejects(juryWith('They are all lovely!'));
});

test('the chosen voice is remembered, and an unknown one is refused', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dejavu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => { asked.push(url); return new Response(Buffer.alloc(16_000)); });
  const options = { dataDir: dir, key: 'k', voiceId: 'default', model: 'm', macVoice: 'none' };
  const speak = createVoice(options);
  const { voices, current } = speak.list();
  assert.equal(current, 'default');
  assert.equal((await speak.choose(voices[3].id)).spare, false);
  assert.equal(await speak.choose('somebody else'), null);
  const restarted = createVoice(options);
  assert.equal(restarted.list().current, voices[3].id);
  assert.equal((await restarted('Hello')).seconds, 1);
  assert.ok(asked.every((url) => url.includes(voices[3].id)));
});
