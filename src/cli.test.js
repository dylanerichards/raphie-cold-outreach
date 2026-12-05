import { test } from 'node:test';
import assert from 'node:assert/strict';

import { collectInput } from './cli.js';

// Build a fake `ask` that returns queued answers in order and records the
// prompts it was given, so we can assert on both the result and the questions.
function fakeAsker(answers) {
  const prompts = [];
  let i = 0;
  const ask = async (question) => {
    prompts.push(question);
    return answers[i++];
  };
  return { ask, prompts };
}

test('collects recipient, company, description, and tone', async () => {
  const { ask } = fakeAsker([
    'Alex Gould',
    'Big Bet Sports',
    'A sportsbook operator with high withdrawal volume',
    'direct',
  ]);

  const result = await collectInput({ ask });

  assert.deepEqual(result, {
    name: 'Alex Gould',
    company: 'Big Bet Sports',
    description: 'A sportsbook operator with high withdrawal volume',
    tone: 'direct',
  });
});

test('trims surrounding whitespace from answers', async () => {
  const { ask } = fakeAsker([
    '  Alex Gould  ',
    '  Big Bet Sports ',
    ' A sportsbook operator ',
    ' warm ',
  ]);

  const result = await collectInput({ ask });

  assert.equal(result.name, 'Alex Gould');
  assert.equal(result.company, 'Big Bet Sports');
  assert.equal(result.description, 'A sportsbook operator');
  assert.equal(result.tone, 'warm');
});

test('re-prompts until tone is "direct" or "warm"', async () => {
  const { ask, prompts } = fakeAsker([
    'Alex Gould',
    'Big Bet Sports',
    'A sportsbook operator',
    'friendly', // invalid
    'DIRECT', // valid, case-insensitive
  ]);

  const result = await collectInput({ ask });

  assert.equal(result.tone, 'direct');
  // Tone was asked twice: once rejected, once accepted.
  assert.equal(prompts.filter((p) => /tone/i.test(p)).length, 2);
});
