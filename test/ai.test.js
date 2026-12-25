import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Archive } from '../server/archive.js';
import { CATEGORIES, EXTRAS, FAVOURITES } from '../server/categories.js';
import { Host } from '../server/host.js';
import { createJury } from '../server/jury.js';
import { ENOUGH, Interviewer, MAX_QUESTIONS } from '../server/interviewer.js';
import { Media } from '../server/media.js';
import { Supply } from '../server/supply.js';
import { createVoice } from '../server/voice.js';

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (check) => { for (let i = 0; i < 200; i += 1) { if (check()) return; await tick(); } throw new Error('timed out'); };
const context = { subject: null, others: [], twist: false, history: [] };
const written = (answer) => ({ answer, category: 'animal', accept: { en: [answer], fr: [] }, prompts: ['1', '2', '3', '4', '5'], whispers: ['a', 'b', 'c', 'd'], hint: 'h', twist: null });

function supplyWith(t, { write, paint, patienceMs }) {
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
  return { archive, save, supply: new Supply({ write, paint, archive, media: new Media(), patienceMs }) };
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

test('animals, places, food and movies come up in every five rounds, apart from the rounds about guests', async (t) => {
  const asked = [];
  const { supply } = supplyWith(t, { write: async ({ category, subject }) => { if (subject) assert.equal(category, 'player'); else asked.push(category); return written(`answer ${asked.length}`); }, paint: paintFile });
  for (let i = 1; i <= 20; i += 1) {
    supply.prepare(i, context, () => {});
    supply.prepare(i, { ...context, subject: { id: 'x', name: 'Tom' } }, () => {});
  }
  await until(() => asked.length === 20);
  const count = (list, categories) => list.filter((one) => categories.includes(one)).length;
  for (let i = 0; i < 20; i += 5) for (const group of Object.values(FAVOURITES)) assert.equal(count(asked.slice(i, i + 5), group), 1);
  for (const group of Object.values(EXTRAS)) assert.equal(count(asked, group), 2);
  for (const one of asked) assert.ok(CATEGORIES[one].themes.length, `${one} exists`);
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
  const rescued = broken.supply.prepare(2, { ...context, subject: { id: 'x', name: 'Tom' } }, () => {});
  await until(() => rescued.answer);
  assert.deepEqual([rescued.answer, rescued.subjectId, rescued.pictures.filter(Boolean).length], ['A piano', null, 5]);

  const slow = supplyWith(t, { write: () => new Promise(() => {}), paint: paintFile, patienceMs: 20 });
  slow.save('A giraffe');
  let calls = 0;
  const late = slow.supply.prepare(1, context, () => { calls += 1; });
  const keepAlive = setInterval(() => {}, 5);
  await until(() => late.answer);
  clearInterval(keepAlive);
  assert.deepEqual([late.answer, calls], ['A giraffe', 1]);

  const guest = supplyWith(t, { write: async () => written('Tom'), paint: paintFile });
  const round = guest.supply.prepare(2, { ...context, subject: { id: 'x', name: 'Tom' } }, () => {});
  await until(() => round.pictures.every(Boolean));
  await tick(20);
  assert.equal(guest.archive.all().length, 0);
});

test('the interview adapts, survives a silent AI, and may stop after enough answers', async (t) => {
  t.mock.method(console, 'error', () => {});
  let fail = false;
  const ask = async ({ prompt }) => { if (fail) throw new Error('down'); return `More about ${prompt.match(/Guest: (.*)\n\nAsk/)[1]}?`; };
  const interviewer = new Interviewer({ ask, model: 'test', save() {}, changed() {} });
  const player = { id: 'a', name: 'Léa' };
  assert.equal(interviewer.view(player).step, 'invite');
  interviewer.start(player);
  await interviewer.answer(player, '  ');
  assert.equal(interviewer.view(player).number, 1, 'an empty answer does not count');
  await interviewer.answer(player, 'boots');
  assert.equal(interviewer.view(player).question, 'More about boots?');
  interviewer.stop(player);
  assert.equal(interviewer.view(player).step, 'asking', 'too early to stop');
  fail = true;
  for (let i = 1; i < ENOUGH; i += 1) await interviewer.answer(player, 'a goat');
  const view = interviewer.view(player);
  assert.deepEqual([view.step, view.mayStop, Boolean(view.question)], ['asking', true, true]);
  for (let i = ENOUGH; i < MAX_QUESTIONS; i += 1) await interviewer.answer(player, 'snow');
  assert.equal(interviewer.view(player).step, 'done');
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

test('the jury ranks guesses by number, ignoring numbers that do not exist', async () => {
  const guesses = [{ id: 11, text: 'a sofa' }, { id: 12, text: 'Mars' }];
  const juryWith = (reply) => createJury({ model: 'test', ask: async () => reply });
  assert.deepEqual(await juryWith('funniest: 2, 9, 1\nsilliest: 1')({ answer: 'A snail', guesses }), { funniest: [12, 11], silliest: [11] });
  assert.deepEqual(await juryWith('**Funniest:** 1\n**Silliest:**')({ answer: 'A snail', guesses }), { funniest: [11], silliest: [] });
  await assert.rejects(juryWith('They are all lovely!')({ answer: 'A snail', guesses }));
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
