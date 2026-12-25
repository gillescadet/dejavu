import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJudge } from '../server/judge.js';

const croissant = { answer: 'A croissant', category: 'dish', subjectId: null, others: [], accept: { en: ['croissant'], fr: ['croissant'] } };
const judgeWith = (reply) => createJudge({ model: 'test', ask: async () => reply });

test('a single verdict counts with or without its number', async () => {
  for (const reply of ['1 warm', '1. warm', 'warm', ' Warm\n']) {
    assert.equal(await judgeWith(reply)({ round: croissant, text: 'bread' }), 'warm', reply);
  }
});

test('several verdicts are matched by number, and a missing one is an error', async () => {
  const judge = judgeWith('2 warm\n1 wrong');
  const verdicts = await Promise.all(['Mars', 'bread'].map((text) => judge({ round: croissant, text })));
  assert.deepEqual(verdicts, ['wrong', 'warm']);

  const silent = judgeWith('1 wrong');
  const results = await Promise.allSettled(['Mars', 'bread'].map((text) => silent({ round: croissant, text })));
  assert.deepEqual(results.map(({ status }) => status), ['fulfilled', 'rejected']);
});

test('in a guest round, the name of another guest is wrong even when it looks like a typo', async () => {
  const round = { answer: 'Alexandra', category: 'player', subjectId: 'a', others: ['Alexandre'], accept: { en: ['Alexandra'], fr: ['Alexandra'] } };
  const judge = judgeWith('1 correct');
  assert.equal(await judge({ round, text: 'alexandre' }), 'wrong');
  assert.equal(await judge({ round, text: 'alexandra' }), 'correct');
});
