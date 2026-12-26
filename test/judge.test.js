import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJudge } from '../server/judge.js';

const croissant = { answer: 'A croissant', category: 'dish', accept: { en: ['croissant'], fr: ['croissant'], es: ['cruasán'] } };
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

test('with one language only, the answer in another one does not count', async () => {
  const prompts = [];
  const judge = createJudge({ model: 'test', ask: async ({ prompt }) => { prompts.push(prompt); return '1 language'; } });
  assert.equal(await judge({ round: croissant, text: 'cruasan', language: 'Spanish' }), 'correct');
  assert.equal(await judge({ round: { ...croissant, accept: { en: ['cat'], fr: ['chat'], es: ['gato'] } }, text: 'cat', language: 'Spanish' }), 'language');
  assert.match(prompts[0], /"cat" \(only in Spanish\)/);
});

test('the judge is told when a trick has garbled the words', async () => {
  const prompts = [];
  const judge = createJudge({ model: 'test', ask: async ({ prompt }) => { prompts.push(prompt); return '1 wrong'; } });
  await judge({ round: croissant, text: 'cosat', tricks: ['mouse'] });
  await judge({ round: croissant, text: '🥐', tricks: ['emoji'] });
  assert.match(prompts.join('\n'), /"cosat" \(garbled\)[\s\S]*"🥐" \(emojis only\)/);
});
